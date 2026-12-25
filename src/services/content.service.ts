import { prisma } from '../config/prisma';
import { slugify } from '../utils/calc';
import { notFound } from '../utils/errors';
import { AuthUser, STAFF_ROLES } from '../utils/types';
import { assertTraineeAccess, notify, pageResult, paginate } from '../utils/helpers';
import { cairoWeekMonday } from '../utils/time';
import { ListQuery } from '../validators/schemas';

export const blogService = {
  async listPublic(query: ListQuery) {
    const where: any = { isPublished: true };
    // Category filter for the public blog page's category buttons
    // (full-sweep 2026-12-02 — the buttons existed but filtered nothing).
    if ((query as any).category) where.category = (query as any).category;
    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: 'insensitive' } },
        { category: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const { skip, take } = paginate(query.page, query.limit);
    const [total, items] = await Promise.all([
      prisma.blogPost.count({ where }),
      prisma.blogPost.findMany({
        where, skip, take, orderBy: { publishedAt: 'desc' },
        include: { author: { select: { id: true, fullName: true } } },
      }),
    ]);
    return pageResult(items, total, query.page, query.limit);
  },
  async listAdmin(query: ListQuery) {
    const { skip, take } = paginate(query.page, query.limit);
    const [total, items] = await Promise.all([
      prisma.blogPost.count(),
      prisma.blogPost.findMany({
        skip, take, orderBy: { createdAt: 'desc' },
        include: { author: { select: { id: true, fullName: true } } },
      }),
    ]);
    return pageResult(items, total, query.page, query.limit);
  },
  // Public slug read: unpublished (draft) posts are visible to staff only.
  // Previously any unpublished post was readable by direct URL (and its view
  // counter incremented) even though the public list correctly hid it.
  async getBySlug(slug: string, caller?: AuthUser | null) {
    const existing = await prisma.blogPost.findUnique({ where: { slug } });
    if (!existing) throw notFound('المقال غير موجود');
    const isStaff = !!caller && STAFF_ROLES.includes(caller.role);
    if (!existing.isPublished && !isStaff) throw notFound('المقال غير موجود');
    const post = await prisma.blogPost.update({
      where: { slug },
      data: { views: { increment: 1 } },
      include: { author: { select: { id: true, fullName: true } } },
    });
    return post;
  },
  async create(authorId: string, input: any) {
    return prisma.blogPost.create({
      data: {
        ...input,
        slug: input.slug || slugify(input.title),
        tags: input.tags ?? [],
        authorId,
        publishedAt: input.isPublished ? new Date() : undefined,
      },
    });
  },
  async update(id: string, input: any) {
    const data: any = { ...input };
    if (input.isPublished === true) data.publishedAt = new Date();
    return prisma.blogPost.update({ where: { id }, data });
  },
  async remove(id: string) {
    await prisma.blogPost.delete({ where: { id } });
    return { deleted: true };
  },
};

export const storiesService = {
  async listPublic() {
    return prisma.successStory.findMany({
      where: { isPublished: true },
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
    });
  },
  async listAdmin() {
    return prisma.successStory.findMany({ orderBy: { createdAt: 'desc' } });
  },
  async create(input: any) {
    return prisma.successStory.create({ data: input });
  },
  async update(id: string, input: any) {
    return prisma.successStory.update({ where: { id }, data: input });
  },
  async remove(id: string) {
    await prisma.successStory.delete({ where: { id } });
    return { deleted: true };
  },
};

export const achievementsService = {
  async list() {
    return prisma.achievement.findMany({ orderBy: { points: 'asc' } });
  },
  async create(input: any) {
    return prisma.achievement.create({ data: input });
  },
  async update(id: string, input: any) {
    return prisma.achievement.update({ where: { id }, data: input });
  },
  async remove(id: string) {
    await prisma.achievement.delete({ where: { id } });
    return { deleted: true };
  },
  async myAchievements(userId: string) {
    // Auto-earn first so the list (and points) reflect the trainee's real
    // check-in data, then return earned rows + every definition with its
    // earned state and progress toward the criterion.
    const state = await this.evaluate(userId);
    const earned = await prisma.traineeAchievement.findMany({
      where: { traineeId: userId },
      include: { achievement: true },
      orderBy: { earnedAt: 'desc' },
    });
    return {
      earned,
      totalPoints: state.totalPoints,
      definitions: state.definitions,
      newlyEarned: state.newlyEarned,
    };
  },

  /**
   * Auto-earn evaluation (spec item 20). Criteria are interpreted from
   * Achievement.type + conditionValue against the trainee's REAL data:
   *   first_week      → at least 1 check-in
   *   weight_loss_kg  → first→latest check-in weight drop ≥ value (FAT_LOSS / BODY_RECOMPOSITION)
   *   weight_gain_kg  → first→latest check-in weight gain ≥ value (MUSCLE_GAIN)
   *   checkin_streak  → ≥ value consecutive Africa/Cairo weeks with check-ins
   *   checkins_total  → ≥ value check-ins in total
   * Any other type stays manual-award only (coach award endpoint). Newly
   * earned rows are created here and notified (category 'achievements').
   */
  async evaluate(traineeId: string) {
    const [definitions, earnedRows, checkIns, profile] = await Promise.all([
      prisma.achievement.findMany({ orderBy: { points: 'asc' } }),
      prisma.traineeAchievement.findMany({ where: { traineeId }, include: { achievement: true } }),
      prisma.checkIn.findMany({ where: { traineeId }, orderBy: { createdAt: 'asc' } }),
      prisma.traineeProfile.findUnique({ where: { userId: traineeId } }),
    ]);
    const earnedIds = new Set(earnedRows.map((r) => r.achievementId));

    const firstWeight = checkIns.length ? checkIns[0].weight : profile?.currentWeight ?? null;
    const lastWeight = checkIns.length ? checkIns[checkIns.length - 1].weight : profile?.currentWeight ?? null;
    const weightDelta =
      firstWeight != null && lastWeight != null ? lastWeight - firstWeight : 0;

    // Longest run of consecutive Cairo weeks that contain a check-in.
    const mondays = [...new Set(checkIns.map((c) => cairoWeekMonday(c.createdAt)))].sort((a, b) => a - b);
    let streak = 0;
    let run = 0;
    let prev: number | null = null;
    for (const m of mondays) {
      run = prev !== null && m - prev === 7 * 24 * 60 * 60 * 1000 ? run + 1 : 1;
      streak = Math.max(streak, run);
      prev = m;
    }

    const goal = profile?.goal;
    const progressOf = (def: any): { current: number; target: number; met: boolean } => {
      const target = def.conditionValue || 0;
      switch (def.type) {
        case 'first_week': {
          const current = checkIns.length > 0 ? 1 : 0;
          return { current, target: 1, met: current >= 1 };
        }
        case 'weight_loss_kg': {
          const current = goal === 'FAT_LOSS' || goal === 'BODY_RECOMPOSITION' ? Math.max(0, -weightDelta) : 0;
          return { current: Math.round(current * 10) / 10, target, met: current >= target && target > 0 };
        }
        case 'weight_gain_kg': {
          const current = goal === 'MUSCLE_GAIN' ? Math.max(0, weightDelta) : 0;
          return { current: Math.round(current * 10) / 10, target, met: current >= target && target > 0 };
        }
        case 'checkin_streak':
          return { current: streak, target, met: streak >= target && target > 0 };
        case 'checkins_total':
          return { current: checkIns.length, target, met: checkIns.length >= target && target > 0 };
        default:
          return { current: 0, target, met: false };
      }
    };

    const newlyEarned: any[] = [];
    for (const def of definitions) {
      if (earnedIds.has(def.id)) continue;
      if (!progressOf(def).met) continue;
      const row = await prisma.traineeAchievement.upsert({
        where: { traineeId_achievementId: { traineeId, achievementId: def.id } },
        create: { traineeId, achievementId: def.id },
        update: {},
        include: { achievement: true },
      });
      newlyEarned.push(row);
      earnedIds.add(def.id);
      await notify(
        traineeId,
        'إنجاز جديد 🏆',
        `حصلت على إنجاز «${def.title}» (+${def.points} نقطة)`,
        'SUCCESS',
        '/dashboard/achievements',
        'achievements'
      );
    }

    const allEarned = await prisma.traineeAchievement.findMany({
      where: { traineeId },
      include: { achievement: true },
    });
    const totalPoints = allEarned.reduce((s, r) => s + (r.achievement?.points || 0), 0);
    const earnedAtById = new Map(allEarned.map((r) => [r.achievementId, r.earnedAt]));
    return {
      totalPoints,
      newlyEarned,
      definitions: definitions.map((def) => ({
        ...def,
        earned: earnedIds.has(def.id),
        earnedAt: earnedAtById.get(def.id) ?? null,
        progress: progressOf(def),
      })),
    };
  },
  async award(caller: AuthUser, traineeId: string, achievementId: string) {
    // RBAC (coach audit): a coach may award only HIS OWN trainees — the
    // route's STAFF_ROLES gate alone let any coach award any trainee.
    // Admins are unrestricted (assertTraineeAccess handles both).
    await assertTraineeAccess(caller, traineeId);
    // A missing trainee/achievement used to surface as a 500 (Prisma FK
    // failure inside the upsert) — validate first for a clean 404.
    const [trainee, achievement] = await Promise.all([
      prisma.user.findUnique({ where: { id: traineeId }, select: { id: true, role: true } }),
      prisma.achievement.findUnique({ where: { id: achievementId }, select: { id: true } }),
    ]);
    if (!trainee || trainee.role !== 'TRAINEE') throw notFound('المتدرب غير موجود');
    if (!achievement) throw notFound('الإنجاز غير موجود');
    const already = await prisma.traineeAchievement.findUnique({
      where: { traineeId_achievementId: { traineeId, achievementId } },
    });
    const row = await prisma.traineeAchievement.upsert({
      where: { traineeId_achievementId: { traineeId, achievementId } },
      create: { traineeId, achievementId },
      update: {},
      include: { achievement: true },
    });
    if (!already) {
      await notify(
        traineeId,
        'إنجاز جديد 🏆',
        `منحك مدربك إنجاز «${row.achievement.title}» (+${row.achievement.points} نقطة)`,
        'SUCCESS',
        '/dashboard/achievements',
        'achievements'
      );
    }
    return row;
  },
  /** Earned achievements of one trainee, for staff (coach/admin) views. */
  async forTrainee(caller: AuthUser, traineeId: string) {
    // Same RBAC as award(): coaches see only their own trainees.
    await assertTraineeAccess(caller, traineeId);
    const trainee = await prisma.user.findUnique({ where: { id: traineeId }, select: { id: true, role: true } });
    if (!trainee || trainee.role !== 'TRAINEE') throw notFound('المتدرب غير موجود');
    return prisma.traineeAchievement.findMany({
      where: { traineeId },
      include: { achievement: true },
      orderBy: { earnedAt: 'desc' },
    });
  },
};

/** Keys safe to expose publicly: owner payment numbers (subscription page)
 *  + the general platform identity/contact values the public footer and
 *  contact page render + the public behaviour flags those pages honour. */
export const PUBLIC_SETTING_KEYS = [
  'payment_vodafone_number', 'payment_instapay_number',
  // Account holder name shown next to the transfer number so the trainee
  // can verify he is sending to the right person (owner-editable, may be empty).
  'payment_account_name',
  'siteName', 'platformName', 'supportEmail', 'supportPhone', 'phone',
  'city', 'address', 'description', 'platformDescription',
  'maintenanceMode', 'registrationEnabled',
  // Social links (full-sweep 2026-12-02 + owner site edits): owner-set in
  // admin settings → عام; the footer and contact page render real links only
  // for networks the owner filled — empty means the icon never appears.
  'socialInstagram', 'socialTwitter', 'socialWhatsapp',
  'socialFacebook', 'socialYoutube', 'socialLinkedin',
  // Working hours shown on the contact page — owner-editable, never hardcoded.
  'workingHours',
];

/** Keys that must never leave the server in a settings response. */
const SECRET_SETTING_KEYS = ['smtp_pass'];

export const settingsService = {
  /** Full map for admins (secrets masked); the public subset for everyone
   *  else — GET /settings used to return everything to anonymous callers. */
  async getAll(caller?: AuthUser | null) {
    const isAdminCaller = !!caller && (caller.role === 'ADMIN' || caller.role === 'SUPER_ADMIN');
    if (!isAdminCaller) return this.getPublic();
    const rows = await prisma.platformSetting.findMany();
    const out: Record<string, unknown> = {};
    for (const r of rows) out[r.key] = r.value;
    if (typeof out.smtp_pass === 'string' && out.smtp_pass) {
      out.smtp_pass_set = true;
      out.smtp_pass = '';
    }
    return out;
  },
  /** Public subset: ONLY the whitelisted keys above — never the full settings map. */
  async getPublic() {
    const rows = await prisma.platformSetting.findMany({ where: { key: { in: PUBLIC_SETTING_KEYS } } });
    const out: Record<string, unknown> = {};
    for (const k of PUBLIC_SETTING_KEYS) out[k] = null;
    for (const r of rows) out[r.key] = r.value;
    return out;
  },
  async get(key: string, caller?: AuthUser | null) {
    const isAdminCaller = !!caller && (caller.role === 'ADMIN' || caller.role === 'SUPER_ADMIN');
    if (!isAdminCaller && !PUBLIC_SETTING_KEYS.includes(key)) return { key, value: null };
    if (SECRET_SETTING_KEYS.includes(key)) return { key, value: null };
    const row = await prisma.platformSetting.findUnique({ where: { key } });
    return row ? { key: row.key, value: row.value } : { key, value: null };
  },
  async setMany(values: Record<string, unknown>, actor?: AuthUser | null) {
    // Turning «طلب تأكيد البريد» ON applies to NEW registrations only:
    // existing accounts are grandfathered as verified so nobody is locked out.
    if (values.emailVerificationRequired === true || values.emailVerificationRequired === 'true') {
      const prev = await prisma.platformSetting.findUnique({ where: { key: 'emailVerificationRequired' } });
      if (prev?.value !== true && prev?.value !== 'true') {
        await prisma.user.updateMany({ where: { emailVerified: false }, data: { emailVerified: true } });
      }
    }
    // An empty smtp_pass in the payload means "keep the stored one" (the GET
    // masks it), so only overwrite when a real value was typed.
    const entries = Object.entries(values).filter(
      ([k, v]) => !(k === 'smtp_pass' && (v === '' || v === null || v === undefined)),
    );
    for (const [key, value] of entries) {
      await prisma.platformSetting.upsert({
        where: { key },
        create: { key, value: value as any },
        update: { value: value as any },
      });
    }
    const { invalidateSettingsCache } = await import('../utils/settings');
    invalidateSettingsCache();
    if (actor) {
      const { logActivity } = await import('../utils/activity');
      await logActivity(
        { id: actor.id, fullName: (actor as any).fullName ?? null },
        'settings.update',
        { keys: entries.map(([k]) => k) },
      );
    }
    return this.getAll(actor);
  },
};

/** Month buckets for the last 6 calendar months (oldest → newest), keyed 'YYYY-MM'. */
function lastSixMonths(now: Date) {
  const months: { month: string; start: Date; end: Date }[] = [];
  for (let i = 5; i >= 0; i--) {
    const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    months.push({
      month: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`,
      start,
      end,
    });
  }
  return months;
}

export const platformStatsService = {
  /** Public, unauthenticated platform counters — real Prisma counts only. */
  async publicStats() {
    const [totalUsers, traineesCount, coachesCount, successStoriesCount, blogPostsCount, packagesCount] =
      await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { role: 'TRAINEE' } }),
        prisma.user.count({ where: { role: 'COACH' } }),
        prisma.successStory.count({ where: { isPublished: true } }),
        prisma.blogPost.count({ where: { isPublished: true } }),
        prisma.package.count({ where: { isActive: true } }),
      ]);
    return { totalUsers, traineesCount, coachesCount, successStoriesCount, blogPostsCount, packagesCount };
  },
};

export const adminService = {
  async stats() {
    const now = new Date();
    const [
      totalUsers, totalTrainees, totalCoaches, totalPackages,
      activeSubs, pendingSubs, expiredSubs, revenueAgg, recentUsers,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: 'TRAINEE' } }),
      prisma.user.count({ where: { role: 'COACH' } }),
      prisma.package.count({ where: { isActive: true } }),
      prisma.subscription.count({ where: { status: 'ACTIVE' } }),
      prisma.subscription.count({ where: { status: 'PENDING' } }),
      prisma.subscription.count({ where: { status: 'EXPIRED' } }),
      // Revenue counts CONFIRMED payments only — never pending ones.
      prisma.payment.aggregate({ where: { status: 'CONFIRMED' }, _sum: { amount: true }, _count: true }),
      prisma.user.findMany({
        orderBy: { createdAt: 'desc' }, take: 8,
        select: { id: true, fullName: true, email: true, role: true, avatarUrl: true, createdAt: true },
      }),
    ]);

    // Monthly revenue series (last 6 months, confirmed payments only).
    // Each payment is bucketed by the month it was CONFIRMED (confirmedAt),
    // falling back to its creation month for legacy rows without a
    // confirmation timestamp — revenue belongs to when it was confirmed,
    // not when the pending record happened to be created. Buckets are UTC
    // year-months so the series is identical on every host timezone, and
    // the six buckets always sum to the confirmed total inside the window.
    const monthKeys: string[] = [];
    const monthLabels: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      monthKeys.push(`${d.getUTCFullYear()}-${d.getUTCMonth()}`);
      monthLabels.push(d.toLocaleDateString('ar-EG', { month: 'long', timeZone: 'UTC' }));
    }
    const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
    const confirmedInWindow = await prisma.payment.findMany({
      where: {
        status: 'CONFIRMED',
        OR: [
          { confirmedAt: { gte: windowStart } },
          { confirmedAt: null, createdAt: { gte: windowStart } },
        ],
      },
      select: { amount: true, createdAt: true, confirmedAt: true },
    });
    const monthSums = new Map<string, number>();
    for (const p of confirmedInWindow) {
      const effective = p.confirmedAt ?? p.createdAt;
      const key = `${effective.getUTCFullYear()}-${effective.getUTCMonth()}`;
      monthSums.set(key, (monthSums.get(key) || 0) + p.amount);
    }
    const monthlyRevenue: { month: string; revenue: number }[] = monthKeys.map((key, idx) => ({
      month: monthLabels[idx],
      revenue: monthSums.get(key) || 0,
    }));

    const packageDistribution = await prisma.subscription.groupBy({
      by: ['packageId'],
      where: { status: 'ACTIVE' },
      _count: true,
    });
    const packages = await prisma.package.findMany({ select: { id: true, name: true } });
    const pkgName = new Map(packages.map((p) => [p.id, p.name]));

    return {
      totalUsers, totalTrainees, totalCoaches, totalPackages,
      subscriptions: { active: activeSubs, pending: pendingSubs, expired: expiredSubs },
      revenue: { total: revenueAgg._sum.amount || 0, confirmedPayments: revenueAgg._count },
      monthlyRevenue,
      packageDistribution: packageDistribution.map((d) => ({
        packageId: d.packageId, name: pkgName.get(d.packageId) || '—', count: d._count,
      })),
      recentUsers,
    };
  },

  async coachAnalytics(coach: AuthUser) {
    const trainees = await prisma.traineeProfile.findMany({
      where: { coachId: coach.id }, select: { userId: true },
    });
    const traineeIds = trainees.map((t) => t.userId);
    const [workoutPlans, nutritionPlans, checkInsCount] = await Promise.all([
      prisma.workoutPlan.count({ where: { coachId: coach.id } }),
      prisma.nutritionPlan.count({ where: { coachId: coach.id } }),
      prisma.checkIn.count({ where: { traineeId: { in: traineeIds } } }),
    ]);

    // Monthly series (last 6 months, zero-filled): new trainees assigned to
    // this coach per month + this coach's confirmed-payment revenue per month
    // (same scoping as coachRevenue: payments of this coach's trainees).
    const monthlySeries: { month: string; clients: number; revenue: number }[] = [];
    for (const m of lastSixMonths(new Date())) {
      const [clients, revAgg] = await Promise.all([
        prisma.traineeProfile.count({
          where: { coachId: coach.id, createdAt: { gte: m.start, lt: m.end } },
        }),
        prisma.payment.aggregate({
          where: {
            traineeId: { in: traineeIds }, status: 'CONFIRMED',
            createdAt: { gte: m.start, lt: m.end },
          },
          _sum: { amount: true },
        }),
      ]);
      monthlySeries.push({ month: m.month, clients, revenue: revAgg._sum.amount || 0 });
    }

    return { traineesCount: traineeIds.length, workoutPlans, nutritionPlans, checkInsCount, monthlySeries };
  },

  async coachRevenue(coach: AuthUser) {
    const trainees = await prisma.traineeProfile.findMany({
      where: { coachId: coach.id }, select: { userId: true },
    });
    const traineeIds = trainees.map((t) => t.userId);
    const agg = await prisma.payment.aggregate({
      where: { traineeId: { in: traineeIds }, status: 'CONFIRMED' },
      _sum: { amount: true }, _count: true,
    });
    const payments = await prisma.payment.findMany({
      where: { traineeId: { in: traineeIds } },
      orderBy: { createdAt: 'desc' }, take: 50,
      include: { subscription: { include: { package: true } } },
    });

    // Monthly series (last 6 months, zero-filled): this coach's CONFIRMED
    // payments grouped by month — same trainee scoping as the totals above.
    const monthlySeries: { month: string; revenue: number; payments: number }[] = [];
    for (const m of lastSixMonths(new Date())) {
      const monthAgg = await prisma.payment.aggregate({
        where: {
          traineeId: { in: traineeIds }, status: 'CONFIRMED',
          createdAt: { gte: m.start, lt: m.end },
        },
        _sum: { amount: true }, _count: true,
      });
      monthlySeries.push({ month: m.month, revenue: monthAgg._sum.amount || 0, payments: monthAgg._count });
    }

    return { totalRevenue: agg._sum.amount || 0, confirmedPayments: agg._count, payments, monthlySeries };
  },

  /** Per-coach performance for admins. No ratings model exists → rating is null. */
  async coachesPerformance() {
    const coaches = await prisma.user.findMany({
      where: { role: 'COACH' },
      select: { id: true, fullName: true, avatarUrl: true },
      orderBy: { fullName: 'asc' },
    });
    const result: {
      id: string;
      name: string;
      avatarUrl: string | null;
      traineesCount: number;
      confirmedRevenue: number;
      rating: null;
    }[] = [];
    for (const coach of coaches) {
      const trainees = await prisma.traineeProfile.findMany({
        where: { coachId: coach.id }, select: { userId: true },
      });
      const traineeIds = trainees.map((t) => t.userId);
      const agg = await prisma.payment.aggregate({
        where: { traineeId: { in: traineeIds }, status: 'CONFIRMED' },
        _sum: { amount: true },
      });
      result.push({
        id: coach.id,
        name: coach.fullName,
        avatarUrl: coach.avatarUrl,
        traineesCount: traineeIds.length,
        confirmedRevenue: agg._sum.amount || 0,
        rating: null,
      });
    }
    return result;
  },
};
