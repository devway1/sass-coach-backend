import { prisma } from '../config/prisma';
import { addMonths, calcDiscount, slugify } from '../utils/calc';
import { badRequest, conflict, notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { isAdmin, notify, pageResult, paginate } from '../utils/helpers';
import { logActivity } from '../utils/activity';
import { ListQuery } from '../validators/schemas';

export const packagesService = {
  async list(activeOnly: boolean) {
    return prisma.package.findMany({
      where: activeOnly ? { isActive: true } : {},
      orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
    });
  },
  async create(input: any) {
    const slug = input.slug || slugify(input.name);
    return prisma.package.create({ data: { ...input, slug, features: input.features ?? [] } });
  },
  async update(id: string, input: any) {
    return prisma.package.update({ where: { id }, data: input });
  },
  async remove(id: string) {
    // Deleting a package with subscriptions/payments used to hit the FK
    // constraint and surface as a bare 500 INTERNAL_ERROR.
    const [subs, pays] = await Promise.all([
      prisma.subscription.count({ where: { packageId: id } }),
      prisma.payment.count({ where: { subscription: { packageId: id } } }),
    ]);
    if (subs > 0 || pays > 0)
      throw conflict('لا يمكن حذف الباقة — توجد اشتراكات أو مدفوعات مرتبطة بها. أوقف الباقة بدلاً من حذفها');
    await prisma.package.delete({ where: { id } });
    return { deleted: true };
  },
};

export const couponsService = {
  async list() {
    return prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } });
  },
  async create(input: any) {
    return prisma.coupon.create({
      data: { ...input, expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined },
    });
  },
  async update(id: string, input: any) {
    return prisma.coupon.update({
      where: { id },
      data: { ...input, expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined },
    });
  },
  async remove(id: string) {
    // Same FK-guard as packages: a coupon referenced by subscriptions or
    // payments must fail with a clear 409, not a 500.
    const [subs, pays] = await Promise.all([
      prisma.subscription.count({ where: { couponId: id } }),
      prisma.payment.count({ where: { couponId: id } }),
    ]);
    if (subs > 0 || pays > 0)
      throw conflict('لا يمكن حذف الكوبون — توجد اشتراكات أو مدفوعات مرتبطة به. أوقف الكوبون بدلاً من حذفه');
    await prisma.coupon.delete({ where: { id } });
    return { deleted: true };
    return { deleted: true };
  },
  async validate(code: string, amount: number) {
    const coupon = await prisma.coupon.findUnique({ where: { code: code.toUpperCase() } });
    if (!coupon || !coupon.isActive) return { valid: false, reason: 'INVALID_CODE' };
    if (coupon.expiresAt && coupon.expiresAt < new Date()) return { valid: false, reason: 'EXPIRED' };
    if (coupon.maxUses != null && coupon.usedCount >= coupon.maxUses) {
      return { valid: false, reason: 'MAX_USES_REACHED' };
    }
    const result = calcDiscount(amount, coupon);
    if (!result.applied) return { valid: false, reason: result.reason || 'NOT_APPLICABLE' };
    return { valid: true, coupon: { id: coupon.id, code: coupon.code, type: coupon.type, value: coupon.value }, ...result };
  },
};

export const subscriptionsService = {
  /**
   * Creates a subscription + a PENDING payment.
   * IMPORTANT: nothing here marks a payment as paid — that only happens via
   * confirmPayment() (admin manual confirmation today, gateway webhook later).
   */
  async create(caller: AuthUser, input: any) {
    const traineeId = caller.role === 'TRAINEE' ? caller.id : input.traineeId || caller.id;
    // Coach choice is MANDATORY in the trainee self-service flow (Ahmed's
    // fixes round, item 4): a trainee cannot subscribe without picking his
    // coach. Admin-created subscriptions keep the coach optional.
    if (caller.role === 'TRAINEE' && !input.coachId) {
      throw badRequest('اختيار المدرب إلزامي — اختر مدربك قبل إتمام الاشتراك');
    }
    const pkg = await prisma.package.findUnique({ where: { id: input.packageId } });
    if (!pkg || !pkg.isActive) throw notFound('الباقة غير موجودة أو غير مفعّلة');

    // The trainee chooses his coach during subscription (spec item 14/15).
    // The coach must exist, be a COACH, be active, and be accepting clients.
    let coachId: string | undefined;
    if (input.coachId) {
      const coach = await prisma.user.findUnique({
        where: { id: input.coachId },
        include: { coachProfile: true },
      });
      if (!coach || coach.role !== 'COACH' || !coach.isActive) throw notFound('المدرب غير موجود');
      if (coach.coachProfile && !coach.coachProfile.isAcceptingClients) {
        throw badRequest('هذا المدرب لا يستقبل عملاء جدد حالياً');
      }
      coachId = coach.id;
    }

    let coupon: any = null;
    let discount = 0;
    if (input.couponCode) {
      const v = await couponsService.validate(input.couponCode, pkg.price);
      if (!v.valid) throw badRequest('كوبون الخصم غير صالح');
      coupon = await prisma.coupon.findUnique({ where: { code: input.couponCode.toUpperCase() } });
      discount = (v as any).discount;
    }

    const subscription = await prisma.subscription.create({
      data: { traineeId, packageId: pkg.id, couponId: coupon?.id, coachId, status: 'PENDING' },
      include: { package: true, coach: { select: { id: true, fullName: true, avatarUrl: true } } },
    });
    const payment = await prisma.payment.create({
      data: {
        traineeId, subscriptionId: subscription.id, couponId: coupon?.id,
        amount: pkg.price - discount, discountAmount: discount, currency: pkg.currency,
        status: 'PENDING', method: input.method,
      },
    });
    return { subscription, payment };
  },

  /**
   * Switch the package/coach of a PENDING subscription. Allowed only while
   * no payment proof is under review: once a proof is uploaded (payment
   * PENDING with proofImageUrl) the choice is locked until the owner
   * rejects it — a rejection frees the switch again (spec item 14).
   */
  async switchPlan(caller: AuthUser, id: string, input: any) {
    const sub = await prisma.subscription.findUnique({
      where: { id },
      include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!sub) throw notFound('الاشتراك غير موجود');
    if (!isAdmin(caller) && sub.traineeId !== caller.id) throw notFound('الاشتراك غير موجود');
    if (sub.status !== 'PENDING') throw badRequest('لا يمكن تغيير خطة اشتراك مفعّل');
    const payment = sub.payments[0];
    if (payment?.proofImageUrl && payment.status === 'PENDING') {
      throw conflict('لا يمكنك تغيير الخطة بعد رفع إثبات الدفع — انتظر مراجعة الإدارة أو اطلب إلغاء الطلب');
    }

    // Coach choice is MANDATORY for the trainee himself (fixes round item 4):
    // the «بدون اختيار مدرب الآن» path is gone — a switch that would leave the
    // subscription coach-less is rejected. Admins keep the old flexibility.
    if (!isAdmin(caller)) {
      if (input.coachId === null) {
        throw badRequest('اختيار المدرب إلزامي — لا يمكن إتمام الاشتراك بدون مدرب');
      }
      const effectiveCoachId = input.coachId !== undefined ? input.coachId : sub.coachId;
      if (!effectiveCoachId) {
        throw badRequest('اختيار المدرب إلزامي — اختر مدربك قبل حفظ التغيير');
      }
    }

    const data: any = {};
    let pkg: any = null;
    if (input.packageId) {
      pkg = await prisma.package.findUnique({ where: { id: input.packageId } });
      if (!pkg || !pkg.isActive) throw notFound('الباقة غير موجودة أو غير مفعّلة');
      data.packageId = pkg.id;
    }
    if (input.coachId !== undefined) {
      if (input.coachId === null) {
        data.coachId = null;
      } else {
        const coach = await prisma.user.findUnique({
          where: { id: input.coachId },
          include: { coachProfile: true },
        });
        if (!coach || coach.role !== 'COACH' || !coach.isActive) throw notFound('المدرب غير موجود');
        if (coach.coachProfile && !coach.coachProfile.isAcceptingClients) {
          throw badRequest('هذا المدرب لا يستقبل عملاء جدد حالياً');
        }
        data.coachId = coach.id;
      }
    }
    const updated = await prisma.subscription.update({
      where: { id },
      data,
      include: { package: true, coach: { select: { id: true, fullName: true, avatarUrl: true } }, payments: true },
    });
    if (pkg && payment) {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { amount: Math.max(0, pkg.price - payment.discountAmount), currency: pkg.currency },
      });
    }
    return updated;
  },

  async list(caller: AuthUser, query: ListQuery) {
    const where: any = {};
    if (caller.role === 'TRAINEE') where.traineeId = caller.id;
    else if (query.search) where.traineeId = query.search;
    if (query.status) where.status = query.status;
    const { skip, take } = paginate(query.page, query.limit);
    const [total, items] = await Promise.all([
      prisma.subscription.count({ where }),
      prisma.subscription.findMany({
        where, skip, take, orderBy: { createdAt: 'desc' },
        include: {
          package: true, trainee: true, payments: true,
          coach: { select: { id: true, fullName: true, avatarUrl: true } },
        },
      }),
    ]);
    return pageResult(
      items.map((s) => ({ ...s, trainee: { id: s.trainee.id, fullName: s.trainee.fullName, email: s.trainee.email } })),
      total, query.page, query.limit
    );
  },

  async cancel(caller: AuthUser, id: string) {
    const sub = await prisma.subscription.findUnique({ where: { id } });
    if (!sub) throw notFound('الاشتراك غير موجود');
    if (!isAdmin(caller) && sub.traineeId !== caller.id) throw notFound('الاشتراك غير موجود');
    return prisma.subscription.update({ where: { id }, data: { status: 'CANCELLED' } });
  },
};

export const paymentsService = {
  async list(caller: AuthUser, query: ListQuery) {
    const where: any = {};
    if (caller.role === 'TRAINEE') where.traineeId = caller.id;
    if (caller.role === 'COACH') {
      const trainees = await prisma.traineeProfile.findMany({ where: { coachId: caller.id }, select: { userId: true } });
      where.traineeId = { in: trainees.map((t) => t.userId) };
    }
    if (query.status) where.status = query.status;
    const { skip, take } = paginate(query.page, query.limit);
    const [total, items] = await Promise.all([
      prisma.payment.count({ where }),
      prisma.payment.findMany({
        where, skip, take, orderBy: { createdAt: 'desc' },
        include: {
          trainee: true, coupon: true,
          subscription: {
            include: {
              package: true,
              coach: { select: { id: true, fullName: true, avatarUrl: true } },
            },
          },
        },
      }),
    ]);
    return pageResult(
      items.map((p) => ({ ...p, trainee: { id: p.trainee.id, fullName: p.trainee.fullName, email: p.trainee.email } })),
      total, query.page, query.limit
    );
  },

  /**
   * Admin manual confirmation (e.g. bank transfer verified by staff).
   * This is the ONLY path that activates a subscription without a gateway.
   */
  async confirm(caller: AuthUser, paymentId: string, input: any) {
    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { subscription: { include: { package: true } } },
    });
    if (!payment) throw notFound('عملية الدفع غير موجودة');
    if (payment.status === 'CONFIRMED') throw badRequest('تم تأكيد هذه العملية من قبل');

    const updated = await prisma.payment.update({
      where: { id: paymentId },
      data: {
        status: 'CONFIRMED', confirmedAt: new Date(),
        method: input.method ?? payment.method, providerRef: input.providerRef,
        notes: input.notes, provider: payment.provider || 'manual',
      },
    });

    if (payment.subscriptionId && payment.subscription) {
      const start = new Date();
      const end = addMonths(start, payment.subscription.package.durationMonths);
      await prisma.subscription.update({
        where: { id: payment.subscriptionId },
        data: { status: 'ACTIVE', startDate: start, endDate: end },
      });
      // Confirmation is what assigns the chosen coach to the trainee — and
      // therefore what unlocks trainee↔coach chat (spec item 14).
      if (payment.subscription.coachId) {
        await prisma.traineeProfile.upsert({
          where: { userId: payment.traineeId },
          create: { userId: payment.traineeId, coachId: payment.subscription.coachId },
          update: { coachId: payment.subscription.coachId },
        });
      }
      if (payment.couponId) {
        await prisma.coupon.update({
          where: { id: payment.couponId },
          data: { usedCount: { increment: 1 } },
        });
      }
      await notify(payment.traineeId, 'تم تفعيل اشتراكك', 'تم تأكيد الدفع وتفعيل اشتراكك بنجاح', 'SUCCESS', '/dashboard/subscription', 'payment');
    }
    await logActivity({ id: caller.id, fullName: (caller as any).fullName ?? null }, 'payment.confirm', { paymentId, amount: payment.amount });
    return updated;
  },

  /**
   * Trainee uploads the payment proof (Vodafone Cash / InstaPay screenshot).
   * Allowed while the payment is PENDING, and again after a rejection
   * (FAILED) — re-uploading clears the rejection and re-opens the review.
   * This never confirms anything; only the owner confirms.
   */
  async uploadProof(caller: AuthUser, paymentId: string, proofImageUrl: string, method?: string) {
    const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw notFound('عملية الدفع غير موجودة');
    if (!isAdmin(caller) && payment.traineeId !== caller.id) throw notFound('عملية الدفع غير موجودة');
    if (payment.status === 'CONFIRMED') throw badRequest('تم تأكيد هذه العملية من قبل');
    if (method && !['VODAFONE_CASH', 'INSTAPAY'].includes(method)) {
      throw badRequest('طريقة دفع غير مدعومة');
    }
    return prisma.payment.update({
      where: { id: paymentId },
      data: {
        proofImageUrl,
        status: 'PENDING',
        rejectionReason: null,
        ...(method ? { method } : {}),
      },
    });
  },

  /**
   * Owner rejection — REQUIRES a reason, which the trainee sees in his
   * subscription section. The payment becomes FAILED; the subscription
   * STAYS PENDING so the trainee can re-upload a corrected proof (or
   * switch plans) without starting over (documented choice, spec item 14).
   */
  async reject(caller: AuthUser, paymentId: string, reason: string) {
    const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw notFound('عملية الدفع غير موجودة');
    if (payment.status === 'CONFIRMED') throw badRequest('لا يمكن رفض عملية دفع مؤكدة');
    if (payment.status !== 'PENDING') throw badRequest('هذه العملية ليست بانتظار المراجعة');
    const updated = await prisma.payment.update({
      where: { id: paymentId },
      data: { status: 'FAILED', rejectionReason: reason },
    });
    await notify(
      payment.traineeId,
      'تم رفض إثبات الدفع',
      `راجع سبب الرفض وأعد رفع الإثبات: ${reason}`,
      'ERROR',
      '/dashboard/subscription',
      'payment'
    );
    await logActivity({ id: caller.id, fullName: (caller as any).fullName ?? null }, 'payment.reject', { paymentId, amount: payment.amount });
    return updated;
  },
};
