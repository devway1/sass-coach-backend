import { prisma } from '../config/prisma';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { isAdmin } from '../utils/helpers';

async function assertParticipant(caller: AuthUser, conversationId: string) {
  const conv = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conv) throw notFound('المحادثة غير موجودة');
  if (isAdmin(caller)) return conv;
  if (conv.traineeId !== caller.id && conv.coachId !== caller.id) throw forbidden();
  return conv;
}

export const conversationsService = {
  async list(caller: AuthUser) {
    const where =
      caller.role === 'TRAINEE'
        ? { traineeId: caller.id }
        : caller.role === 'COACH'
          ? { coachId: caller.id }
          : {};
    const convs = await prisma.conversation.findMany({
      where,
      orderBy: { lastMessageAt: 'desc' },
      include: {
        trainee: { select: { id: true, fullName: true, avatarUrl: true } },
        coach: { select: { id: true, fullName: true, avatarUrl: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    const withUnread = await Promise.all(
      convs.map(async (c) => ({
        ...c,
        unreadCount: await prisma.message.count({
          where: { conversationId: c.id, isRead: false, senderId: { not: caller.id } },
        }),
      }))
    );
    return withUnread;
  },

  async create(caller: AuthUser, input: any) {
    let traineeId = input.traineeId;
    let coachId = input.coachId;
    if (caller.role === 'TRAINEE') {
      traineeId = caller.id;
      if (!coachId) {
        const profile = await prisma.traineeProfile.findUnique({ where: { userId: caller.id } });
        coachId = profile?.coachId;
      }
    }
    if (caller.role === 'COACH') coachId = caller.id;
    if (!traineeId || !coachId) throw badRequest('يجب تحديد المتدرب والمدرب');
    const conv = await prisma.conversation.upsert({
      where: { traineeId_coachId: { traineeId, coachId } },
      create: { traineeId, coachId },
      update: {},
      include: {
        trainee: { select: { id: true, fullName: true, avatarUrl: true } },
        coach: { select: { id: true, fullName: true, avatarUrl: true } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    return conv;
  },

  async messages(caller: AuthUser, conversationId: string) {
    const conv = await assertParticipant(caller, conversationId);
    const messages = await prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    await prisma.message.updateMany({
      where: { conversationId, isRead: false, senderId: { not: caller.id } },
      data: { isRead: true },
    });
    return { conversation: conv, messages };
  },

  async send(caller: AuthUser, conversationId: string, input: any) {
    const conv = await assertParticipant(caller, conversationId);
    const message = await prisma.message.create({
      data: {
        conversationId, senderId: caller.id,
        content: input.content, type: input.type, fileUrl: input.fileUrl,
      },
    });
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: new Date() },
    });
    const otherId = conv.traineeId === caller.id ? conv.coachId : conv.traineeId;
    await prisma.notification.create({
      data: { userId: otherId, title: 'رسالة جديدة', message: 'لديك رسالة جديدة', type: 'INFO', actionUrl: '/dashboard/messages' },
    }).catch(() => undefined);
    return message;
  },
};

export const notificationsService = {
  async list(userId: string) {
    const items = await prisma.notification.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 100,
    });
    const unread = items.filter((n) => !n.isRead).length;
    return { items, unread };
  },
  async markRead(userId: string, id: string) {
    const n = await prisma.notification.findUnique({ where: { id } });
    if (!n || n.userId !== userId) throw notFound('الإشعار غير موجود');
    return prisma.notification.update({ where: { id }, data: { isRead: true } });
  },
  async markAllRead(userId: string) {
    await prisma.notification.updateMany({ where: { userId, isRead: false }, data: { isRead: true } });
    return { ok: true };
  },
  async create(input: any) {
    return prisma.notification.create({ data: input });
  },
};

export const contactService = {
  async create(input: any) {
    return prisma.contactMessage.create({ data: input });
  },
  async list() {
    return prisma.contactMessage.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  },
  async markRead(id: string) {
    return prisma.contactMessage.update({ where: { id }, data: { isRead: true } });
  },
  async remove(id: string) {
    await prisma.contactMessage.delete({ where: { id } });
    return { deleted: true };
  },
};
