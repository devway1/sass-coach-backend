import { prisma } from '../config/prisma';
import { addMonths, calcDiscount, slugify } from '../utils/calc';
import { badRequest, conflict, notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { isAdmin, notify, pageResult, paginate } from '../utils/helpers';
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
    const pkg = await prisma.package.findUnique({ where: { id: input.packageId } });
    if (!pkg || !pkg.isActive) throw notFound('الباقة غير موجودة أو غير مفعّلة');

    let coupon: any = null;
    let discount = 0;
    if (input.couponCode) {
      const v = await couponsService.validate(input.couponCode, pkg.price);
      if (!v.valid) throw badRequest('كوبون الخصم غير صالح');
      coupon = await prisma.coupon.findUnique({ where: { code: input.couponCode.toUpperCase() } });
      discount = (v as any).discount;
    }

    const subscription = await prisma.subscription.create({
      data: { traineeId, packageId: pkg.id, couponId: coupon?.id, status: 'PENDING' },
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
        include: { package: true, trainee: true, payments: true },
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
        include: { trainee: true, subscription: { include: { package: true } }, coupon: true },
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
      if (payment.couponId) {
        await prisma.coupon.update({
          where: { id: payment.couponId },
          data: { usedCount: { increment: 1 } },
        });
      }
      await notify(payment.traineeId, 'تم تفعيل اشتراكك', 'تم تأكيد الدفع وتفعيل اشتراكك بنجاح', 'SUCCESS', '/dashboard');
    }
    return updated;
  },
};
