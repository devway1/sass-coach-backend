import { prisma } from '../config/prisma';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { notify } from '../utils/helpers';
import { AuthUser } from '../utils/types';

/**
 * Plan change requests («طلب تعديل»): a trainee with an ACTIVE subscription and
 * an existing plan asks his coach to change that plan; the coach resolves the
 * request from his per-trainee review page. The coachId is derived server-side
 * from the trainee's ACTIVE subscription — never trusted from the client.
 */

const PLAN_TYPE_LABELS: Record<string, string> = {
  NUTRITION: 'الخطة الغذائية',
  WORKOUT: 'البرنامج التدريبي',
};

const TRAINEE_PAGE: Record<string, string> = {
  NUTRITION: '/dashboard/nutrition',
  WORKOUT: '/dashboard/training',
};

type PlanType = 'NUTRITION' | 'WORKOUT';

/** Minimal structural view of a plan delegate (both plan models share these). */
type PlanLookup = {
  findUnique: (args: { where: { id: string } }) => Promise<any>;
  findFirst: (args: Record<string, unknown>) => Promise<any>;
  findMany: (args: Record<string, unknown>) => Promise<any[]>;
};

function planDelegate(planType: PlanType): PlanLookup {
  return (planType === 'NUTRITION' ? prisma.nutritionPlan : prisma.workoutPlan) as unknown as PlanLookup;
}

/** Best-effort plan titles for a batch of requests (a deleted plan just has none). */
async function attachPlanTitles<T extends { planType: string; planId: string }>(rows: T[]) {
  const idsByType: Record<string, Set<string>> = { NUTRITION: new Set(), WORKOUT: new Set() };
  for (const r of rows) idsByType[r.planType]?.add(r.planId);
  const titles = new Map<string, string>();
  for (const type of ['NUTRITION', 'WORKOUT'] as PlanType[]) {
    const ids = [...idsByType[type]];
    if (ids.length === 0) continue;
    const plans = await planDelegate(type).findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true },
    });
    for (const p of plans) titles.set(p.id, p.title);
  }
  return rows.map((r) => ({ ...r, planTitle: titles.get(r.planId) ?? null }));
}

export const planChangeRequestsService = {
  /** Trainee creates a request for his current plan of the given type. */
  async create(actor: AuthUser, body: { planType: PlanType; planId?: string; message: string }) {
    const subscription = await prisma.subscription.findFirst({
      where: { traineeId: actor.id, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
    });
    if (!subscription) throw forbidden('طلب التعديل متاح فقط عند وجود اشتراك نشط');

    const delegate = planDelegate(body.planType);
    let plan: { id: string; title: string } | null = null;
    if (body.planId) {
      const found = await delegate.findUnique({ where: { id: body.planId } });
      if (!found || found.traineeId !== actor.id) {
        throw badRequest('الخطة المحددة غير موجودة أو لا تخصك');
      }
      plan = found;
    } else {
      plan =
        (await delegate.findFirst({
          where: { traineeId: actor.id, status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
        })) ??
        (await delegate.findFirst({
          where: { traineeId: actor.id },
          orderBy: { createdAt: 'desc' },
        }));
    }
    if (!plan) {
      throw badRequest(
        body.planType === 'NUTRITION'
          ? 'لا توجد خطة غذائية حالية لطلب تعديلها'
          : 'لا يوجد برنامج تدريبي حالي لطلب تعديله'
      );
    }

    // Coach derivation — server-side only, never from the client. Primary
    // source is the ACTIVE subscription's coach; the platform also assigns
    // coaches on the trainee profile (the source check-ins and chat use), and
    // seeded/legacy subscriptions may carry no coachId at all — so fall back
    // to the profile's coach, then to the coach who authored the plan itself.
    let coachId = subscription.coachId;
    if (!coachId) {
      const profile = await prisma.traineeProfile.findUnique({
        where: { userId: actor.id },
        select: { coachId: true },
      });
      coachId = profile?.coachId ?? null;
    }
    if (!coachId) coachId = (plan as any).coachId ?? null;
    if (!coachId) throw badRequest('لا يوجد مدرب مرتبط باشتراكك الحالي');

    const pending = await prisma.planChangeRequest.findFirst({
      where: { traineeId: actor.id, planType: body.planType, status: 'PENDING' },
    });
    if (pending) throw conflict('لديك طلب تعديل قيد المراجعة لهذه الخطة بالفعل');

    const created = await prisma.planChangeRequest.create({
      data: {
        traineeId: actor.id,
        coachId,
        planType: body.planType,
        planId: plan.id,
        message: body.message,
      },
    });

    const trainee = await prisma.user.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    });
    await notify(
      coachId,
      'طلب تعديل جديد',
      `${trainee?.fullName || 'أحد متدربيك'} طلب تعديلاً على ${PLAN_TYPE_LABELS[body.planType]}: «${body.message.slice(0, 120)}»`,
      'INFO',
      `/coach/dashboard/check-ins?traineeId=${actor.id}`,
      'system'
    );

    return { ...created, planTitle: plan.title ?? null };
  },

  /** Trainee lists his own requests, newest first. */
  async listMine(actor: AuthUser) {
    const rows = await prisma.planChangeRequest.findMany({
      where: { traineeId: actor.id },
      orderBy: { createdAt: 'desc' },
      include: { coach: { select: { id: true, fullName: true } } },
    });
    return attachPlanTitles(rows);
  },

  /** Coach lists requests from HIS trainees, with optional filters. */
  async listForCoach(actor: AuthUser, filters: { traineeId?: string; status?: string }) {
    const where: Record<string, unknown> = { coachId: actor.id };
    if (filters.traineeId) where.traineeId = filters.traineeId;
    if (filters.status && ['PENDING', 'DONE', 'DISMISSED'].includes(filters.status)) {
      where.status = filters.status;
    }
    const rows = await prisma.planChangeRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        trainee: { select: { id: true, fullName: true, email: true, avatarUrl: true } },
      },
    });
    return attachPlanTitles(rows);
  },

  /** Coach resolves (DONE) or dismisses (DISMISSED) one of his trainees' requests. */
  async resolve(actor: AuthUser, id: string, body: { status: 'DONE' | 'DISMISSED'; coachResponse?: string }) {
    const row = await prisma.planChangeRequest.findUnique({ where: { id } });
    if (!row) throw notFound('طلب التعديل غير موجود');
    if (row.coachId !== actor.id) throw forbidden('هذا الطلب ليس من متدربيك');
    if (row.status !== 'PENDING') throw conflict('تمت معالجة هذا الطلب من قبل');

    const updated = await prisma.planChangeRequest.update({
      where: { id },
      data: {
        status: body.status,
        coachResponse: body.coachResponse?.trim() ? body.coachResponse.trim() : null,
        resolvedAt: new Date(),
      },
    });

    const label = PLAN_TYPE_LABELS[row.planType];
    const done = body.status === 'DONE';
    await notify(
      row.traineeId,
      done ? 'تم تنفيذ طلب التعديل' : 'تم رفض طلب التعديل',
      (done
        ? `نفّذ مدربك طلب تعديل ${label}.`
        : `راجع مدربك طلب تعديل ${label} وقرر عدم تنفيذه حالياً.`) +
        (updated.coachResponse ? ` ملاحظة المدرب: ${updated.coachResponse}` : ''),
      done ? 'SUCCESS' : 'WARNING',
      TRAINEE_PAGE[row.planType],
      'system'
    );

    const [withTitle] = await attachPlanTitles([updated]);
    return withTitle;
  },

  /** Trainee cancels his own still-PENDING request. */
  async cancel(actor: AuthUser, id: string) {
    const row = await prisma.planChangeRequest.findUnique({ where: { id } });
    if (!row) throw notFound('طلب التعديل غير موجود');
    if (row.traineeId !== actor.id) throw forbidden('هذا الطلب لا يخصك');
    if (row.status !== 'PENDING') throw conflict('لا يمكن إلغاء طلب تمت معالجته');
    await prisma.planChangeRequest.delete({ where: { id } });
    return { deleted: true, id };
  },
};
