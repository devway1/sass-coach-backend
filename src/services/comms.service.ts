import { prisma } from '../config/prisma';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { isAdmin, notify } from '../utils/helpers';
import { categoryAllowed, mergeNotifPrefs } from '../utils/profile';

async function assertParticipant(caller: AuthUser, conversationId: string) {
  const conv = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conv) throw notFound('المحادثة غير موجودة');
  if (isAdmin(caller)) return conv;
  if (conv.traineeId !== caller.id && conv.coachId !== caller.id) throw forbidden();
  return conv;
}

/**
 * Chat with a coach unlocks only after the owner confirms the payment:
 * confirmation assigns the coach on the trainee profile (TraineeProfile.coachId).
 * Until then, neither side can open or write in the conversation.
 */
/** Non-throwing twin of assertChatUnlocked — flags conversations as locked
 *  in list/detail responses so the UI can disable the composer while the
 *  history stays readable. */
export async function isChatUnlocked(traineeId: string, coachId: string): Promise<boolean> {
  const profile = await prisma.traineeProfile.findUnique({ where: { userId: traineeId } });
  if (profile?.coachId === coachId) return true;
  const active = await prisma.subscription.findFirst({
    where: { traineeId, coachId, status: 'ACTIVE' },
  });
  return !!active;
}

export async function assertChatUnlocked(traineeId: string, coachId: string) {
  if (await isChatUnlocked(traineeId, coachId)) return;
  throw forbidden('التواصل مع المدرب يتاح بعد تأكيد الدفع وتفعيل اشتراكك');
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
        trainee: { select: { id: true, fullName: true, avatarUrl: true, lastSeenAt: true } },
        coach: { select: { id: true, fullName: true, avatarUrl: true, lastSeenAt: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    const withUnread = await Promise.all(
      convs.map(async (c) => ({
        ...c,
        unreadCount: await prisma.message.count({
          where: { conversationId: c.id, isRead: false, senderId: { not: caller.id } },
        }),
        // Locked = no active link to this coach (subscription cancelled /
        // never activated). History stays listed and readable; sending is
        // rejected by send() and the UI disables the composer.
        locked: !(await isChatUnlocked(c.traineeId, c.coachId)),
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
    if (!isAdmin(caller)) await assertChatUnlocked(traineeId, coachId);
    const conv = await prisma.conversation.upsert({
      where: { traineeId_coachId: { traineeId, coachId } },
      create: { traineeId, coachId },
      update: {},
      include: {
        trainee: { select: { id: true, fullName: true, avatarUrl: true, lastSeenAt: true } },
        coach: { select: { id: true, fullName: true, avatarUrl: true, lastSeenAt: true } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    return conv;
  },

  async messages(caller: AuthUser, conversationId: string) {
    const conv = await assertParticipant(caller, conversationId);
    // Include fresh lastSeenAt for both parties (chat header «آخر ظهور»).
    const [trainee, coach] = await Promise.all([
      prisma.user.findUnique({ where: { id: conv.traineeId }, select: { id: true, fullName: true, avatarUrl: true, lastSeenAt: true } }),
      prisma.user.findUnique({ where: { id: conv.coachId }, select: { id: true, fullName: true, avatarUrl: true, lastSeenAt: true } }),
    ]);
    const messages = await prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    await prisma.message.updateMany({
      where: { conversationId, isRead: false, senderId: { not: caller.id } },
      data: { isRead: true },
    });
    return { conversation: { ...conv, trainee, coach, locked: !(await isChatUnlocked(conv.traineeId, conv.coachId)) }, messages };
  },

  async send(caller: AuthUser, conversationId: string, input: any) {
    const conv = await assertParticipant(caller, conversationId);
    if (!isAdmin(caller)) await assertChatUnlocked(conv.traineeId, conv.coachId);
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
    const other = await prisma.user.findUnique({ where: { id: otherId }, select: { role: true } });
    const actionUrl = other?.role === 'COACH' ? '/coach/dashboard/messages' : '/dashboard/messages';
    await notify(otherId, 'رسالة جديدة', 'لديك رسالة جديدة', 'INFO', actionUrl, 'messages');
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
    // Admin-created notifications default to the campaigns category and
    // honour the recipient's preferences (offers/email toggles).
    const category: string = input.category || 'campaigns';
    const recipient = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { notificationPrefs: true },
    });
    if (!recipient) throw notFound('المستخدم غير موجود');
    if (!categoryAllowed(category, mergeNotifPrefs(recipient.notificationPrefs))) {
      return { skipped: true, reason: 'PREFS_DISABLED', category };
    }
    const created = await prisma.notification.create({ data: { ...input, category } });
    if (category === 'campaigns') {
      const prefs = mergeNotifPrefs(recipient.notificationPrefs);
      if (prefs.email) {
        const full = await prisma.user.findUnique({ where: { id: input.userId }, select: { email: true } });
        if (full) {
          const { sendMail } = await import('../utils/mailer');
          await sendMail(full.email, input.title, `<div dir="rtl" style="font-family:sans-serif"><h2>${input.title}</h2><p>${input.message}</p></div>`);
        }
      }
    }
    return created;
  },
  async unreadCount(userId: string) {
    const unread = await prisma.notification.count({ where: { userId, isRead: false } });
    return { unread };
  },
  /** Campaign composer: one call, server-side fan-out through create() so
   *  every recipient's notification preferences gate delivery per category. */
  async broadcast(input: any) {
    const where: any = { isActive: true };
    if (input.audience === 'trainees') where.role = 'TRAINEE';
    else if (input.audience === 'coaches') where.role = 'COACH';
    else if (input.audience === 'user') where.id = input.userId;
    const recipients = await prisma.user.findMany({ where, select: { id: true } });
    let sent = 0;
    let skipped = 0;
    for (const r of recipients) {
      const result: any = await this.create({
        userId: r.id,
        title: input.title,
        message: input.message,
        type: input.type || 'INFO',
        category: input.category || 'campaigns',
        actionUrl: input.actionUrl,
      });
      if (result?.skipped) skipped++;
      else sent++;
    }
    return { total: recipients.length, sent, skipped };
  },
  /** Delete a notification — its owner, or an admin cleaning the feed. */
  async remove(caller: AuthUser, id: string) {
    const n = await prisma.notification.findUnique({ where: { id } });
    if (!n) throw notFound('الإشعار غير موجود');
    if (n.userId !== caller.id && !isAdmin(caller)) throw forbidden();
    await prisma.notification.delete({ where: { id } });
    return { deleted: true };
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
