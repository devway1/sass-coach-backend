import { prisma } from '../config/prisma';
import { hashPassword } from '../utils/crypto';
import { conflict, forbidden, notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { assertTraineeAccess, getUserOr404, pageResult, paginate, toPublicUser } from '../utils/helpers';
import { profileCompleteness } from '../utils/profile';
import { getBoolSetting } from '../utils/settings';
import { logActivity } from '../utils/activity';
import { ListQuery } from '../validators/schemas';

const TRAINEE_PROFILE_FIELDS = [
  'age', 'gender', 'country', 'city', 'currentWeight', 'targetWeight', 'height',
  'bodyFatPercentage', 'goal', 'activityLevel', 'chronicDiseases', 'injuries',
  'surgeries', 'medications', 'foodAllergies', 'workplace', 'sleepHours',
  'mealsPerDay', 'waterLiters', 'stressLevel', 'currentlyTraining',
  'trainingYears', 'trainingLocation', 'availableEquipment',
] as const;

export const usersService = {
  async list(query: ListQuery) {
    const where: any = {};
    if (query.role) where.role = query.role;
    if (query.status === 'active') where.isActive = true;
    if (query.status === 'inactive') where.isActive = false;
    if (query.search) {
      where.OR = [
        { fullName: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search } },
      ];
    }
    const { skip, take } = paginate(query.page, query.limit);
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where, skip, take, orderBy: { createdAt: 'desc' },
        include: { traineeProfile: true, coachProfile: true },
      }),
    ]);
    return pageResult(
      users.map((u) => ({ ...toPublicUser(u), traineeProfile: u.traineeProfile, coachProfile: u.coachProfile })),
      total, query.page, query.limit
    );
  },

  async getById(caller: AuthUser, id: string) {
    const user = await prisma.user.findUnique({
      where: { id },
      include: { traineeProfile: true, coachProfile: true },
    });
    if (!user) throw notFound('المستخدم غير موجود');
    if (caller.role === 'TRAINEE' && caller.id !== id) await assertTraineeAccess(caller, id);
    if (caller.role === 'COACH' && caller.id !== id) await assertTraineeAccess(caller, id);
    return { ...toPublicUser(user), traineeProfile: user.traineeProfile, coachProfile: user.coachProfile };
  },

  async create(input: any, actor?: AuthUser | null) {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw conflict('هذا البريد الإلكتروني مسجل من قبل');
    const role = input.role || 'TRAINEE';
    // «السماح بإضافة مدربين جدد» (admin settings → users tab): while OFF,
    // coach onboarding is closed platform-wide, including this endpoint.
    if (role === 'COACH' && !(await getBoolSetting('coachCreationEnabled', true))) {
      throw forbidden('إضافة مدربين جدد موقوفة حالياً من إعدادات المنصة');
    }
    const passwordHash = await hashPassword(input.password);
    const user = await prisma.user.create({
      data: {
        email: input.email, fullName: input.fullName, phone: input.phone, passwordHash, role,
        ...(role === 'TRAINEE'
          ? {
              traineeProfile: {
                create: {
                  age: input.age, gender: input.gender, country: input.country, city: input.city,
                  currentWeight: input.currentWeight, targetWeight: input.targetWeight,
                  height: input.height, goal: input.goal, activityLevel: input.activityLevel,
                  bodyFatPercentage: input.bodyFatPercentage,
                  chronicDiseases: input.chronicDiseases, injuries: input.injuries,
                  surgeries: input.surgeries, medications: input.medications,
                  foodAllergies: input.foodAllergies, workplace: input.workplace,
                  sleepHours: input.sleepHours, mealsPerDay: input.mealsPerDay,
                  waterLiters: input.waterLiters, stressLevel: input.stressLevel,
                  currentlyTraining: input.currentlyTraining,
                  trainingYears: input.trainingYears, trainingLocation: input.trainingLocation,
                  availableEquipment: input.availableEquipment ?? undefined,
                  coachId: input.coachId ?? undefined,
                  startDate: new Date(),
                },
              },
            }
          : {}),
        ...(role === 'COACH'
          ? {
              coachProfile: {
                create: {
                  bio: input.bio,
                  specializations: input.specializations ?? undefined,
                  certifications: input.certifications ?? undefined,
                  experienceYears: input.experienceYears ?? 0,
                },
              },
            }
          : {}),
      },
      include: { traineeProfile: true, coachProfile: true },
    });
    if (actor) {
      await logActivity({ id: actor.id, fullName: (actor as any).fullName ?? null }, 'user.create', { userId: user.id, role });
    }
    return { ...toPublicUser(user), traineeProfile: user.traineeProfile, coachProfile: user.coachProfile };
  },

  async update(caller: AuthUser, id: string, input: any) {
    await getUserOr404(id);
    const data: any = {};
    if (input.fullName !== undefined) data.fullName = input.fullName;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.isActive !== undefined) data.isActive = input.isActive;
    if (input.role !== undefined) {
      if (caller.role !== 'SUPER_ADMIN') throw forbidden('تغيير الصلاحيات متاح للمدير الأعلى فقط');
      data.role = input.role;
    }
    const user = await prisma.user.update({
      where: { id }, data,
      include: { traineeProfile: true, coachProfile: true },
    });
    // Trainee profile fields (incl. lifestyle) persist through the same call.
    const profileData: Record<string, unknown> = {};
    for (const f of TRAINEE_PROFILE_FIELDS) {
      if (input[f] !== undefined) profileData[f] = input[f];
    }
    if (input.coachId !== undefined) profileData.coachId = input.coachId;
    let traineeProfile = user.traineeProfile;
    if (Object.keys(profileData).length > 0 && user.role === 'TRAINEE') {
      traineeProfile = await prisma.traineeProfile.upsert({
        where: { userId: id },
        create: { userId: id, ...(profileData as any) },
        update: profileData as any,
      });
    }
    await logActivity(
      { id: caller.id, fullName: (caller as any).fullName ?? null },
      'user.update',
      { userId: id, fields: Object.keys({ ...data, ...profileData }) },
    );
    return { ...toPublicUser(user), traineeProfile, coachProfile: user.coachProfile };
  },

  async remove(caller: AuthUser, id: string) {
    if (caller.id === id) throw forbidden('لا يمكنك حذف حسابك');
    await getUserOr404(id);
    await prisma.user.delete({ where: { id } });
    await logActivity(
      { id: caller.id, fullName: (caller as any).fullName ?? null },
      'user.delete',
      { userId: id },
    );
    return { deleted: true };
  },
};

/**
 * Whitelist serializer for UNAUTHENTICATED coach exposure (full-sweep audit
 * 2026-12-02): the public list/detail endpoints previously returned the full
 * user record minus password — leaking coach emails, phone numbers, OTP/reset
 * internals and activity timestamps to anyone. Only display fields leave.
 */
function toPublicCoach(c: any) {
  const p = c.coachProfile;
  return {
    id: c.id,
    fullName: c.fullName,
    avatarUrl: c.avatarUrl,
    role: c.role,
    createdAt: c.createdAt,
    coachProfile: p
      ? {
          bio: p.bio,
          specializations: p.specializations,
          certifications: p.certifications,
          experienceYears: p.experienceYears,
          rating: p.rating,
          isAcceptingClients: p.isAcceptingClients,
        }
      : null,
  };
}

export const coachesService = {
  async listPublic() {
    const coaches = await prisma.user.findMany({
      where: { role: 'COACH', isActive: true },
      include: { coachProfile: true },
      orderBy: { createdAt: 'asc' },
    });
    return coaches.map(toPublicCoach);
  },

  /** Public coach detail for the coach-choice details page (spec item 15). */
  async getPublicById(coachId: string) {
    const coach = await prisma.user.findUnique({
      where: { id: coachId },
      include: { coachProfile: true },
    });
    if (!coach || coach.role !== 'COACH' || !coach.isActive) throw notFound('المدرب غير موجود');
    const traineesCount = await prisma.traineeProfile.count({ where: { coachId } });
    // Public page: whitelist only — never the coach's email/phone or internals.
    return { ...toPublicCoach(coach), traineesCount };
  },

  /**
   * Published success stories of trainees assigned to this coach — the only
   * «people he trained» a choosing trainee may see (spec item 15).
   */
  async publicStories(coachId: string) {
    const coach = await prisma.user.findUnique({ where: { id: coachId }, select: { id: true, role: true } });
    if (!coach || coach.role !== 'COACH') throw notFound('المدرب غير موجود');
    const profiles = await prisma.traineeProfile.findMany({ where: { coachId }, select: { userId: true } });
    const ids = profiles.map((p) => p.userId);
    if (!ids.length) return [];
    return prisma.successStory.findMany({
      where: { isPublished: true, traineeId: { in: ids } },
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
    });
  },

  async updateProfile(coachId: string, input: any) {
    const data: any = { ...input };
    const profile = await prisma.coachProfile.upsert({
      where: { userId: coachId },
      create: { userId: coachId, ...data },
      update: data,
    });
    return profile;
  },

  async myTrainees(coachId: string) {
    const profiles = await prisma.traineeProfile.findMany({
      where: { coachId },
      include: { user: true },
      orderBy: { createdAt: 'desc' },
    });
    const ids = profiles.map((p) => p.userId);
    // Directory aggregates (trainee directory page): each trainee's current
    // subscription, latest plan of each kind, and last check-in — batched,
    // first-per-trainee wins (lists are createdAt-desc).
    const [subs, wps, nps, cis] = ids.length
      ? await Promise.all([
          prisma.subscription.findMany({
            where: { traineeId: { in: ids } },
            include: { package: { select: { name: true } } },
            orderBy: { createdAt: 'desc' },
          }),
          prisma.workoutPlan.findMany({
            where: { traineeId: { in: ids } },
            select: { id: true, traineeId: true, status: true },
            orderBy: { createdAt: 'desc' },
          }),
          prisma.nutritionPlan.findMany({
            where: { traineeId: { in: ids } },
            select: { id: true, traineeId: true, status: true },
            orderBy: { createdAt: 'desc' },
          }),
          prisma.checkIn.findMany({
            where: { traineeId: { in: ids } },
            select: { traineeId: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
          }),
        ])
      : [[], [], [], []];
    const firstBy = <T extends { traineeId: string }>(rows: T[]) => {
      const m = new Map<string, T>();
      for (const r of rows) if (!m.has(r.traineeId)) m.set(r.traineeId, r);
      return m;
    };
    const subBy = firstBy(subs);
    const wpBy = firstBy(wps);
    const npBy = firstBy(nps);
    const ciBy = firstBy(cis);
    // «بيانات ناقصة» flag: the coach sees which trainees still owe profile
    // data (completeness < 100%) so he can chase it (spec item 7).
    return profiles.map((p) => {
      const sub = subBy.get(p.userId);
      const wp = wpBy.get(p.userId);
      const np = npBy.get(p.userId);
      const ci = ciBy.get(p.userId);
      return {
        ...toPublicUser(p.user),
        traineeProfile: p,
        dataCompleteness: profileCompleteness(p),
        currentSubscription: sub
          ? {
              id: sub.id,
              status: sub.status,
              packageName: sub.package?.name ?? null,
              startDate: sub.startDate,
              endDate: sub.endDate,
            }
          : null,
        workoutPlan: wp ? { id: wp.id, status: wp.status } : null,
        nutritionPlan: np ? { id: np.id, status: np.status } : null,
        lastCheckInAt: ci?.createdAt ?? null,
      };
    });
  },

  /**
   * One trainee's full file for the coach's trainee-details page: profile,
   * subscription history (with cancellation provenance), all plans, and
   * activity counters. Access: the trainee is (or was) HIS — assigned via
   * profile or named him on a subscription; anyone else is a 404.
   */
  async myTraineeDetail(coachId: string, traineeId: string) {
    const trainee = await prisma.user.findUnique({
      where: { id: traineeId },
      include: { traineeProfile: true },
    });
    if (!trainee || trainee.role !== 'TRAINEE') throw notFound('المتدرب غير موجود');
    const isHis =
      trainee.traineeProfile?.coachId === coachId ||
      (await prisma.subscription.findFirst({
        where: { traineeId, coachId },
        select: { id: true },
      })) !== null;
    if (!isHis) throw notFound('المتدرب غير موجود');

    const [subscriptions, workoutPlans, nutritionPlans, checkInsCount, lastCheckIn, photosCount, pendingRequests] =
      await Promise.all([
        prisma.subscription.findMany({
          where: { traineeId },
          include: {
            package: { select: { name: true, price: true, currency: true } },
            coach: { select: { fullName: true } },
            cancelledBy: { select: { fullName: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.workoutPlan.findMany({
          where: { traineeId },
          select: {
            id: true, title: true, status: true, startDate: true, endDate: true,
            pdfUrl: true, createdAt: true, _count: { select: { days: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.nutritionPlan.findMany({
          where: { traineeId },
          select: {
            id: true, title: true, status: true, startDate: true, endDate: true,
            pdfUrl: true, createdAt: true, _count: { select: { meals: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.checkIn.count({ where: { traineeId } }),
        prisma.checkIn.findFirst({
          where: { traineeId },
          orderBy: { createdAt: 'desc' },
          select: { id: true, createdAt: true, weekNumber: true },
        }),
        prisma.progressPhoto.count({ where: { traineeId } }),
        prisma.planChangeRequest.count({ where: { traineeId, status: 'PENDING' } }),
      ]);

    return {
      ...toPublicUser(trainee),
      traineeProfile: trainee.traineeProfile,
      dataCompleteness: trainee.traineeProfile ? profileCompleteness(trainee.traineeProfile) : 0,
      subscriptions: subscriptions.map((sub) => ({
        id: sub.id,
        status: sub.status,
        packageName: sub.package?.name ?? null,
        price: sub.package?.price ?? null,
        currency: sub.package?.currency ?? null,
        coachName: sub.coach?.fullName ?? null,
        isMySubscription: sub.coachId === coachId,
        startDate: sub.startDate,
        endDate: sub.endDate,
        createdAt: sub.createdAt,
        cancelledAt: sub.cancelledAt,
        cancelledByRole: sub.cancelledByRole,
        cancelledByName: sub.cancelledBy?.fullName ?? null,
        cancellationReason: sub.cancellationReason,
      })),
      workoutPlans,
      nutritionPlans,
      stats: {
        checkInsCount,
        lastCheckIn,
        progressPhotosCount: photosCount,
        pendingChangeRequests: pendingRequests,
      },
    };
  },

  async assignTrainee(coachId: string, traineeId: string) {
    const trainee = await getUserOr404(traineeId);
    if (trainee.role !== 'TRAINEE') throw notFound('المتدرب غير موجود');
    const profile = await prisma.traineeProfile.upsert({
      where: { userId: traineeId },
      create: { userId: traineeId, coachId },
      update: { coachId },
    });
    return profile;
  },

  /**
   * Coach self-assign (POST /coaches/me/assign) — guarded (coach audit):
   * assignment follows the platform model (the trainee CHOOSES his coach
   * at subscription; the owner confirms payment). A coach may therefore
   * only claim a trainee who already chose him — a subscription naming
   * him in PENDING or ACTIVE status — or one already assigned to him
   * (idempotent). Anything else is a cross-coach steal and is refused.
   * The admin path (assignTrainee above) stays unrestricted.
   */
  async assignToMe(caller: AuthUser, traineeId: string) {
    const trainee = await getUserOr404(traineeId);
    if (trainee.role !== 'TRAINEE') throw notFound('المتدرب غير موجود');
    const profile = await prisma.traineeProfile.findUnique({ where: { userId: traineeId } });
    if (profile?.coachId === caller.id) return profile;
    const chosen = await prisma.subscription.findFirst({
      where: { traineeId, coachId: caller.id, status: { in: ['PENDING', 'ACTIVE'] } },
      select: { id: true },
    });
    if (!chosen) {
      throw forbidden('لا يمكنك إسناد متدرب لم يخترْك في اشتراكه — الإسناد يتم باختيار المتدرب وتأكيد الإدارة');
    }
    return this.assignTrainee(caller.id, traineeId);
  },
};

export const traineesService = {
  async progress(caller: AuthUser, traineeId: string) {
    await assertTraineeAccess(caller, traineeId);
    const [profile, checkIns, photos, subscriptions] = await Promise.all([
      prisma.traineeProfile.findUnique({ where: { userId: traineeId } }),
      prisma.checkIn.findMany({ where: { traineeId }, orderBy: { createdAt: 'asc' } }),
      prisma.progressPhoto.findMany({ where: { traineeId }, orderBy: { createdAt: 'desc' } }),
      prisma.subscription.findMany({
        where: { traineeId },
        include: {
          package: true,
          coach: { select: { id: true, fullName: true } },
          cancelledBy: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const weights = checkIns.map((c) => ({ date: c.createdAt, week: c.weekNumber, weight: c.weight, bodyFat: c.bodyFat }));
    const first = checkIns[0];
    const last = checkIns[checkIns.length - 1];
    return {
      profile,
      checkIns,
      photos,
      subscriptions,
      weightSeries: weights,
      summary: {
        checkInsCount: checkIns.length,
        startWeight: first?.weight ?? profile?.currentWeight ?? null,
        currentWeight: last?.weight ?? profile?.currentWeight ?? null,
        weightChange: first && last ? last.weight - first.weight : 0,
      },
    };
  },
};
