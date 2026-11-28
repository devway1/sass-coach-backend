import { prisma } from '../config/prisma';
import { forbidden, notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { assertTraineeAccess, notify } from '../utils/helpers';

export const checkInsService = {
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
      await notify(profile.coachId, 'متابعة أسبوعية جديدة', 'أضاف أحد متدربيك متابعة أسبوعية جديدة', 'INFO', '/coach/dashboard');
    }
    return checkIn;
  },

  async feedback(caller: AuthUser, id: string, coachFeedback: string) {
    const checkIn = await prisma.checkIn.findUnique({ where: { id } });
    if (!checkIn) throw notFound('المتابعة غير موجودة');
    await assertTraineeAccess(caller, checkIn.traineeId);
    if (caller.role === 'TRAINEE') throw forbidden('المدرب فقط يمكنه إضافة رد');
    const updated = await prisma.checkIn.update({ where: { id }, data: { coachFeedback } });
    await notify(checkIn.traineeId, 'رد المدرب على متابعتك', 'أضاف مدربك رداً على متابعتك الأسبوعية', 'SUCCESS', '/dashboard/progress');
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
    return prisma.progressPhoto.create({ data: { ...input, traineeId: caller.id } });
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
