import { prisma } from '../config/prisma';
import { slugify } from '../utils/calc';
import { notFound } from '../utils/errors';
import { AuthUser, STAFF_ROLES } from '../utils/types';
import { pageResult, paginate } from '../utils/helpers';
import { ListQuery } from '../validators/schemas';

export const blogService = {
  async listPublic(query: ListQuery) {
    const where: any = { isPublished: true };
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
    return prisma.traineeAchievement.findMany({
      where: { traineeId: userId },
      include: { achievement: true },
      orderBy: { earnedAt: 'desc' },
    });
  },
  async award(traineeId: string, achievementId: string) {
    // A missing trainee/achievement used to surface as a 500 (Prisma FK
    // failure inside the upsert) — validate first for a clean 404.
    const [trainee, achievement] = await Promise.all([
      prisma.user.findUnique({ where: { id: traineeId }, select: { id: true, role: true } }),
      prisma.achievement.findUnique({ where: { id: achievementId }, select: { id: true } }),
    ]);
    if (!trainee || trainee.role !== 'TRAINEE') throw notFound('المتدرب غير موجود');
    if (!achievement) throw notFound('الإنجاز غير موجود');
    return prisma.traineeAchievement.upsert({
      where: { traineeId_achievementId: { traineeId, achievementId } },
      create: { traineeId, achievementId },
      update: {},
      include: { achievement: true },
    });
  },
  /** Earned achievements of one trainee, for staff (coach/admin) views. */
  async forTrainee(traineeId: string) {
    const trainee = await prisma.user.findUnique({ where: { id: traineeId }, select: { id: true, role: true } });
    if (!trainee || trainee.role !== 'TRAINEE') throw notFound('المتدرب غير موجود');
    return prisma.traineeAchievement.findMany({
      where: { traineeId },
      include: { achievement: true },
      orderBy: { earnedAt: 'desc' },
    });
  },
};

export const settingsService = {
  async getAll() {
    const rows = await prisma.platformSetting.findMany();
    const out: Record<string, unknown> = {};
    for (const r of rows) out[r.key] = r.value;
    return out;
  },
  async get(key: string) {
    const row = await prisma.platformSetting.findUnique({ where: { key } });
    return row ? { key: row.key, value: row.value } : { key, value: null };
  },
  async setMany(values: Record<string, unknown>) {
    for (const [key, value] of Object.entries(values)) {
      await prisma.platformSetting.upsert({
        where: { key },
        create: { key, value: value as any },
        update: { value: value as any },
      });
    }
    return this.getAll();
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

    // Monthly revenue series (last 6 months, confirmed payments only)
    const monthlyRevenue: { month: string; revenue: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const agg = await prisma.payment.aggregate({
        where: { status: 'CONFIRMED', createdAt: { gte: start, lt: end } },
        _sum: { amount: true },
      });
      monthlyRevenue.push({
        month: start.toLocaleDateString('ar-EG', { month: 'long' }),
        revenue: agg._sum.amount || 0,
      });
    }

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
