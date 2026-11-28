import { User } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AuthUser, ADMIN_ROLES } from './types';
import { forbidden, notFound } from './errors';

export type PublicUser = Omit<User, 'passwordHash' | 'verifyTokenHash' | 'resetTokenHash'>;

export function toPublicUser(user: User): PublicUser {
  const { passwordHash, verifyTokenHash, resetTokenHash, ...rest } = user;
  return rest;
}

export const isAdmin = (user: AuthUser) => ADMIN_ROLES.includes(user.role);
export const isStaff = (user: AuthUser) => user.role !== 'TRAINEE';

export function paginate(page = 1, limit = 20) {
  return { skip: (page - 1) * limit, take: limit };
}

export function pageResult<T>(items: T[], total: number, page: number, limit: number) {
  return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

/** Loads a trainee user and verifies the caller may access them. */
export async function assertTraineeAccess(caller: AuthUser, traineeId: string) {
  if (caller.id === traineeId) return;
  if (isAdmin(caller)) return;
  if (caller.role === 'COACH') {
    const profile = await prisma.traineeProfile.findUnique({ where: { userId: traineeId } });
    if (profile?.coachId === caller.id) return;
  }
  throw forbidden('لا يمكنك الوصول إلى بيانات متدرب آخر');
}

export async function getUserOr404(id: string) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw notFound('المستخدم غير موجود');
  return user;
}

/** Coach may only manage plans for his own trainees; admin for anyone. */
export async function assertCanAuthorPlan(caller: AuthUser, traineeId: string) {
  if (isAdmin(caller)) return;
  if (caller.role === 'COACH') {
    const profile = await prisma.traineeProfile.findUnique({ where: { userId: traineeId } });
    if (profile?.coachId === caller.id) return;
    throw forbidden('يمكنك إنشاء خطط لمتدربيك فقط');
  }
  throw forbidden();
}

export async function notify(userId: string, title: string, message: string, type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR' = 'INFO', actionUrl?: string) {
  try {
    await prisma.notification.create({ data: { userId, title, message, type, actionUrl } });
  } catch {
    /* notifications are best-effort */
  }
}
