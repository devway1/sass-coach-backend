import { prisma } from '../config/prisma';
import { conflict, forbidden, notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { assertTraineeAccess, notify } from '../utils/helpers';
import { packageAllowsWeeklyFollowUp } from '../utils/profile';
import { cairoWeekMonday } from '../utils/time';
import { achievementsService } from './content.service';

/**
 * Weekly follow-up eligibility (spec items 19/21): the trainee needs an
 * ACTIVE subscription whose package carries the weeklyFollowUp feature.
 * Returns the subscription when eligible; throws a clear Arabic error else.
 */
export async function assertWeeklyFollowUpAllowed(traineeId: string) {
  const sub = await prisma.subscription.findFirst({
    where: { traineeId, status: 'ACTIVE' },
    include: { package: true },
    orderBy: { createdAt: 'desc' },
  });
  if (!sub || (sub.endDate && sub.endDate < new Date())) {
    throw forbidden('تسجيل المتابعة الأسبوعية يتطلب اشتراكاً نشطاً — فعّل اشتراكك أولاً');
  }
  if (!packageAllowsWeeklyFollowUp(sub.package)) {
    throw forbidden('خطتك الحالية لا تشمل المتابعة الأسبوعية — رقِّ خطتك لتفعيلها');
  }
  return sub;
}

/**
 * The trainee's check-in in the CURRENT Africa/Cairo week, if any. Compares
 * Cairo week Mondays per row (offset-safe across Egypt's DST switches)
 * instead of trusting a UTC createdAt range.
 */
export async function findCheckInThisWeek(traineeId: string) {
  const now = new Date();
  const monday = cairoWeekMonday(now);
  const recent = await prisma.checkIn.findMany({
    where: { traineeId, createdAt: { gte: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000) } },
    orderBy: { createdAt: 'desc' },
    include: { photos: true },
  });
  return recent.find((c) => cairoWeekMonday(c.createdAt) === monday) ?? null;
}

export const checkInsService = {
  /** Frontend gate state: can this trainee record a check-in right now, and why not. */
  async eligibility(caller: AuthUser) {
    const sub = await prisma.subscription.findFirst({
      where: { traineeId: caller.id, status: 'ACTIVE' },
      include: { package: true },
      orderBy: { createdAt: 'desc' },
    });
    const hasActiveSubscription = !!sub && !(sub.endDate && sub.endDate < new Date());
    const allows = hasActiveSubscription && packageAllowsWeeklyFollowUp(sub!.package);
    const thisWeek = await findCheckInThisWeek(caller.id);
    const blockedReason = !hasActiveSubscription
      ? 'تسجيل المتابعة الأسبوعية يتطلب اشتراكاً نشطاً — فعّل اشتراكك أولاً'
      : !allows
        ? 'خطتك الحالية لا تشمل المتابعة الأسبوعية — رقِّ خطتك لتفعيلها'
        : null;
    return {
      allowed: !blockedReason && !thisWeek,
      hasActiveSubscription,
      packageAllowsWeeklyFollowUp: allows,
      alreadyCheckedInThisWeek: !!thisWeek,
      thisWeekCheckInId: thisWeek?.id ?? null,
      reason: blockedReason || (thisWeek ? 'تم تسجيل متابعة هذا الأسبوع بالفعل' : null),
    };
  },

  async list(caller: AuthUser, traineeId?: string) {
    const target = caller.role === 'TRAINEE' ? caller.id : traineeId || caller.id;
    if (target !== caller.id) await assertTraineeAccess(caller, target);
    return prisma.checkIn.findMany({
      where: { traineeId: target },
      include: { photos: true },
      orderBy: { createdAt: 'desc' },
    });
  },

  async create(caller: AuthUser, input: any) {
    if (caller.role !== 'TRAINEE') throw forbidden('المتدرب فقط يمكنه إضافة متابعة');
    // Gate 1: active subscription on a weekly-follow-up package.
    await assertWeeklyFollowUpAllowed(caller.id);
    // Gate 2: ONE check-in per Africa/Cairo calendar week — enforced here in
    // the backend, not by hiding a button (spec item 19).
    const existing = await findCheckInThisWeek(caller.id);
    if (existing) {
      throw conflict('تم تسجيل متابعة هذا الأسبوع بالفعل — يمكنك تسجيل المتابعة التالية مع بداية الأسبوع القادم');
    }
    const profile = await prisma.traineeProfile.findUnique({ where: { userId: caller.id } });
    const checkIn = await prisma.checkIn.create({
      data: {
        traineeId: caller.id,
        coachId: profile?.coachId,
        weekNumber: input.weekNumber,
        weight: input.weight,
        bodyFat: input.bodyFat,
        measurements: input.measurements ?? undefined,
        notes: input.notes,
      },
      include: { photos: true },
    });
    if (profile?.coachId) {
      await notify(profile.coachId, 'متابعة أسبوعية جديدة', 'أضاف أحد متدربيك متابعة أسبوعية جديدة', 'INFO', '/coach/dashboard/check-ins', 'workout');
    }
    // A new check-in may complete achievement criteria — evaluate now so the
    // trainee earns them immediately (spec item 20).
    await achievementsService.evaluate(caller.id).catch(() => undefined);
    return checkIn;
  },

  async feedback(caller: AuthUser, id: string, coachFeedback: string) {
    const checkIn = await prisma.checkIn.findUnique({ where: { id } });
    if (!checkIn) throw notFound('المتابعة غير موجودة');
    await assertTraineeAccess(caller, checkIn.traineeId);
    if (caller.role === 'TRAINEE') throw forbidden('المدرب فقط يمكنه إضافة رد');
    const updated = await prisma.checkIn.update({ where: { id }, data: { coachFeedback } });
    await notify(checkIn.traineeId, 'رد المدرب على متابعتك', 'أضاف مدربك رداً على متابعتك الأسبوعية', 'SUCCESS', '/dashboard/progress', 'messages');
    return updated;
  },

  async remove(caller: AuthUser, id: string) {
    const checkIn = await prisma.checkIn.findUnique({ where: { id } });
    if (!checkIn) throw notFound('المتابعة غير موجودة');
    if (caller.role === 'TRAINEE' && checkIn.traineeId !== caller.id) throw forbidden();
    if (caller.role === 'COACH') await assertTraineeAccess(caller, checkIn.traineeId);
    await prisma.checkIn.delete({ where: { id } });
    return { deleted: true };
  },
};

export const progressPhotosService = {
  async list(caller: AuthUser, traineeId?: string) {
    const target = caller.role === 'TRAINEE' ? caller.id : traineeId || caller.id;
    if (target !== caller.id) await assertTraineeAccess(caller, target);
    return prisma.progressPhoto.findMany({ where: { traineeId: target }, orderBy: { createdAt: 'desc' } });
  },
  async create(caller: AuthUser, input: any) {
    if (caller.role !== 'TRAINEE') throw forbidden('المتدرب فقط يمكنه رفع صور التقدم');
    // Photo unification (spec item 19): a photo uploaded WITHOUT an explicit
    // check-in attaches to this week's check-in when one exists, so it shows
    // up in the coach's check-in review. With no check-in this week it stays
    // a standalone photo — the trainee's starting/current set — which the
    // coach review also loads (GET /progress-photos?traineeId=).
    let checkInId: string | null = input.checkInId ?? null;
    if (!checkInId) {
      const thisWeek = await findCheckInThisWeek(caller.id);
      if (thisWeek) checkInId = thisWeek.id;
    }
    return prisma.progressPhoto.create({ data: { ...input, checkInId, traineeId: caller.id } });
  },
  async remove(caller: AuthUser, id: string) {
    const photo = await prisma.progressPhoto.findUnique({ where: { id } });
    if (!photo) throw notFound('الصورة غير موجودة');
    if (caller.role === 'TRAINEE' && photo.traineeId !== caller.id) throw forbidden();
    if (caller.role === 'COACH') await assertTraineeAccess(caller, photo.traineeId);
    await prisma.progressPhoto.delete({ where: { id } });
    return { deleted: true };
  },
};
