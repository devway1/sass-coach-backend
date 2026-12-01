import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { config } from '../config/env';
import {
  comparePassword,
  hashPassword,
  randomToken,
  sha256,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/crypto';
import { badRequest, conflict, notFound, unauthorized } from '../utils/errors';
import { toPublicUser } from '../utils/helpers';
import { mergeNotifPrefs } from '../utils/profile';
import { sendMail, passwordResetEmail, welcomeEmail } from '../utils/mailer';
import { logger } from '../utils/logger';

const REFRESH_COOKIE = 'sass_refresh';

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    maxAge: config.jwt.refreshDays * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  });
}

async function issueTokens(user: { id: string; email: string; role: any }, res: Response) {
  const jti = randomToken(16);
  const refreshToken = signRefreshToken({ sub: user.id, jti });
  const expiresAt = new Date(Date.now() + config.jwt.refreshDays * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: sha256(refreshToken), expiresAt },
  });
  setRefreshCookie(res, refreshToken);
  const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { accessToken, refreshToken };
}

export const authService = {
  async register(input: any, res: Response) {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw conflict('هذا البريد الإلكتروني مسجل من قبل');

    const passwordHash = await hashPassword(input.password);
    const {
      password, packageId, availableEquipment,
      age, gender, country, city, currentWeight, targetWeight, height, bodyFatPercentage,
      goal, activityLevel, chronicDiseases, injuries, surgeries, medications, foodAllergies,
      workplace, sleepHours, mealsPerDay, waterLiters, stressLevel, currentlyTraining,
      trainingYears, trainingLocation, ...userFields
    } = input;

    const user = await prisma.user.create({
      data: {
        email: userFields.email,
        fullName: userFields.fullName,
        phone: userFields.phone,
        passwordHash,
        role: 'TRAINEE',
        traineeProfile: {
          create: {
            age, gender, country, city, currentWeight, targetWeight, height, bodyFatPercentage,
            goal, activityLevel, chronicDiseases, injuries, surgeries, medications, foodAllergies,
            workplace, sleepHours, mealsPerDay, waterLiters, stressLevel, currentlyTraining,
            trainingYears, trainingLocation,
            availableEquipment: availableEquipment ?? undefined,
            startDate: new Date(),
          },
        },
      },
      include: { traineeProfile: true },
    });

    // Optional: chosen package becomes a PENDING subscription (payment NOT confirmed).
    if (packageId) {
      const pkg = await prisma.package.findUnique({ where: { id: packageId } });
      if (pkg) {
        const sub = await prisma.subscription.create({
          data: { traineeId: user.id, packageId: pkg.id, status: 'PENDING' },
        });
        await prisma.payment.create({
          data: {
            traineeId: user.id, subscriptionId: sub.id, amount: pkg.price,
            currency: pkg.currency, status: 'PENDING',
          },
        });
      }
    }

    const mail = welcomeEmail(user.fullName);
    await sendMail(user.email, mail.subject, mail.html);
    const tokens = await issueTokens(user, res);
    return { user: toPublicUser(user), profile: user.traineeProfile, ...tokens };
  },

  async login(email: string, password: string, res: Response) {
    const user = await prisma.user.findUnique({
      where: { email },
      include: { traineeProfile: true, coachProfile: true },
    });
    if (!user || !(await comparePassword(password, user.passwordHash))) {
      throw unauthorized('البريد الإلكتروني أو كلمة المرور غير صحيحة');
    }
    if (!user.isActive) throw unauthorized('هذا الحساب معطّل، تواصل مع الإدارة');
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const tokens = await issueTokens(user, res);
    return {
      user: toPublicUser(user),
      profile: user.traineeProfile ?? user.coachProfile ?? null,
      ...tokens,
    };
  },

  async refresh(req: Request, res: Response) {
    const token: string | undefined =
      (req.cookies && req.cookies[REFRESH_COOKIE]) || (req.body && req.body.refreshToken);
    if (!token) throw unauthorized('لا يوجد رمز تحديث');
    let payload: { sub: string; jti: string };
    try {
      payload = verifyRefreshToken(token);
    } catch {
      throw unauthorized('رمز التحديث غير صالح');
    }
    const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!stored || stored.revoked || stored.expiresAt < new Date() || stored.userId !== payload.sub) {
      throw unauthorized('انتهت الجلسة، سجّل الدخول مجدداً');
    }
    // Rotation: revoke the used token, issue a fresh pair.
    await prisma.refreshToken.update({ where: { id: stored.id }, data: { revoked: true } });
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.isActive) throw unauthorized('الحساب غير متاح');
    const tokens = await issueTokens(user, res);
    return { user: toPublicUser(user), ...tokens };
  },

  async logout(req: Request, res: Response) {
    const token: string | undefined =
      (req.cookies && req.cookies[REFRESH_COOKIE]) || (req.body && req.body.refreshToken);
    if (token) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: sha256(token) },
        data: { revoked: true },
      });
    }
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    return { loggedOut: true };
  },

  async forgotPassword(email: string) {
    const user = await prisma.user.findUnique({ where: { email } });
    // Always respond the same way to avoid email enumeration.
    if (user) {
      const token = randomToken(32);
      await prisma.user.update({
        where: { id: user.id },
        data: { resetTokenHash: sha256(token), resetTokenExpiry: new Date(Date.now() + 60 * 60 * 1000) },
      });
      const link = `${config.appUrl}/auth/reset-password?token=${token}`;
      const mail = passwordResetEmail(user.fullName, link);
      await sendMail(user.email, mail.subject, mail.html);
      if (config.nodeEnv !== 'production') logger.info(`[dev] reset link for ${email}: ${link}`);
    }
    return { sent: true };
  },

  async resetPassword(token: string, newPassword: string) {
    const user = await prisma.user.findFirst({
      where: { resetTokenHash: sha256(token), resetTokenExpiry: { gt: new Date() } },
    });
    if (!user) throw badRequest('رابط إعادة التعيين غير صالح أو منتهي الصلاحية');
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(newPassword),
        resetTokenHash: null,
        resetTokenExpiry: null,
      },
    });
    await prisma.refreshToken.updateMany({ where: { userId: user.id }, data: { revoked: true } });
    return { reset: true };
  },

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw notFound('المستخدم غير موجود');
    if (!(await comparePassword(currentPassword, user.passwordHash))) {
      throw badRequest('كلمة المرور الحالية غير صحيحة');
    }
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(newPassword) },
    });
    return { changed: true };
  },

  async me(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { traineeProfile: true, coachProfile: true },
    });
    if (!user) throw notFound('المستخدم غير موجود');
    return {
      user: toPublicUser(user),
      profile: user.traineeProfile ?? user.coachProfile ?? null,
      traineeProfile: user.traineeProfile,
      coachProfile: user.coachProfile,
    };
  },

  /** Notification preferences (backend-persisted; gate delivery per category). */
  async getNotificationPrefs(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { notificationPrefs: true } });
    if (!user) throw notFound('المستخدم غير موجود');
    return mergeNotifPrefs(user.notificationPrefs);
  },

  async updateNotificationPrefs(userId: string, input: any) {
    const current = await this.getNotificationPrefs(userId);
    const next = mergeNotifPrefs({ ...current, ...input });
    await prisma.user.update({ where: { id: userId }, data: { notificationPrefs: next as any } });
    return next;
  },

  async updateMe(userId: string, input: any) {
    const { fullName, phone, avatarUrl, ...profileFields } = input;
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(fullName !== undefined ? { fullName } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(avatarUrl !== undefined ? { avatarUrl } : {}),
      },
      include: { traineeProfile: true, coachProfile: true },
    });
    let traineeProfile = user.traineeProfile;
    if (user.role === 'TRAINEE' && Object.keys(profileFields).length > 0) {
      const data = { ...profileFields };
      if (data.availableEquipment) data.availableEquipment = data.availableEquipment;
      traineeProfile = await prisma.traineeProfile.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      });
    }
    return { user: toPublicUser(user), traineeProfile, coachProfile: user.coachProfile };
  },
};
