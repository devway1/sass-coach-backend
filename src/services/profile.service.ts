import { prisma } from '../config/prisma';
import { notFound } from '../utils/errors';
import { profileCompleteness } from '../utils/profile';

export const profileService = {
  /** Completeness of the caller's own trainee profile (subscription data gate). */
  async myCompleteness(userId: string) {
    const profile = await prisma.traineeProfile.findUnique({ where: { userId } });
    if (!profile) throw notFound('ملف المتدرب غير موجود');
    return { ...profileCompleteness(profile), profile };
  },

  /** Pledge to complete the remaining (non-essential) data later. */
  async pledge(userId: string) {
    const profile = await prisma.traineeProfile.findUnique({ where: { userId } });
    if (!profile) throw notFound('ملف المتدرب غير موجود');
    const updated = await prisma.traineeProfile.update({
      where: { userId },
      data: { dataPledge: true },
    });
    return { ...profileCompleteness(updated), profile: updated };
  },
};
