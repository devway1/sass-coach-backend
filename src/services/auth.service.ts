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
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../utils/errors';
import { toPublicUser } from '../utils/helpers';
import { mergeNotifPrefs } from '../utils/profile';
import { sendMail, passwordResetEmail, welcomeEmail, verifyEmailMail, otpEmail } from '../utils/mailer';
import { getBoolSetting, getSetting } from '../utils/settings';
import { logActivity } from '../utils/activity';
import { logger } from '../utils/logger';

const REFRESH_COOKIE = 'sass_refresh';

/** Session lifetime: the admin security tab's «عمر الجلسة» (hours) wins;
 *  otherwise the REFRESH_TOKEN_DAYS env default applies. */
async function sessionLifetimeMs(): Promise<number> {
  const hours = Number(await getSetting('sessionLifetimeHours', 0)) || 0;
  if (hours > 0) return hours * 60 * 60 * 1000;
  return config.jwt.refreshDays * 24 * 60 * 60 * 1000;
}

async function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    maxAge: await sessionLifetimeMs(),
    path: '/api/auth',
  });
}

async function issueTokens(user: { id: string; email: string; role: any }, res: Response) {
  const jti = randomToken(16);
  const refreshToken = signRefreshToken({ sub: user.id, jti });
  const expiresAt = new Date(Date.now() + (await sessionLifetimeMs()));
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: sha256(refreshToken), expiresAt },
  });
  await setRefreshCookie(res, refreshToken);
  const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { accessToken, refreshToken };
}

export const authService = {
  async register(input: any, res: Response) {
    // «السماح بتسجيل عملاء جدد» (admin settings → users tab) gates this.
    if (!(await getBoolSetting('registrationEnabled', true))) {
      throw forbidden('التسجيل مغلق حالياً من إدارة المنصة');
    }
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw conflict('هذا البريد الإلكتروني مسجل من قبل');

    // «طلب تأكيد البريد الإلكتروني»: when ON, the account starts unverified,
    // a confirmation link is emailed, and NO session is issued until the
    // address is confirmed. When OFF, accounts are verified at creation.
    const verificationRequired = await getBoolSetting('emailVerificationRequired', false);
    const verifyToken = verificationRequired ? randomToken(32) : null;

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
        emailVerified: !verificationRequired,
        ...(verifyToken
          ? { verifyTokenHash: sha256(verifyToken), verifyTokenExpiry: new Date(Date.now() + 24 * 60 * 60 * 1000) }
          : {}),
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

    if (verificationRequired && verifyToken) {
      const link = `${config.appUrl}/auth/verify-email?token=${verifyToken}`;
      const mail = verifyEmailMail(user.fullName, link);
      await sendMail(user.email, mail.subject, mail.html);
      if (config.nodeEnv !== 'production') logger.info(`[dev] verify link for ${user.email}: ${link}`);
      return { requiresVerification: true, email: user.email };
    }

    const mail = welcomeEmail(user.fullName);
    await sendMail(user.email, mail.subject, mail.html);
    const tokens = await issueTokens(user, res);
    return { user: toPublicUser(user), profile: user.traineeProfile, ...tokens };
  },

  async verifyEmail(token: string) {
    const user = await prisma.user.findFirst({
      where: { verifyTokenHash: sha256(token), verifyTokenExpiry: { gt: new Date() } },
    });
    if (!user) throw badRequest('رابط التأكيد غير صالح أو منتهي الصلاحية');
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, verifyTokenHash: null, verifyTokenExpiry: null },
    });
    const mail = welcomeEmail(user.fullName);
    await sendMail(user.email, mail.subject, mail.html);
    return { verified: true };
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
    // Email-confirmation gate (only bites accounts created while the
    // setting was ON — enabling it grandfathers existing accounts).
    if ((await getBoolSetting('emailVerificationRequired', false)) && !user.emailVerified) {
      throw forbidden('حسابك غير مؤكد بعد — فعّل بريدك الإلكتروني من رابط التأكيد المرسل إليك ثم سجّل الدخول');
    }
    // «مصادقة ثنائية» for admin accounts: email a one-time code; the
    // session is issued only after POST /auth/verify-otp succeeds.
    const isAdminRole = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    if (isAdminRole && (await getBoolSetting('adminTwoFactor', false))) {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      await prisma.user.update({
        where: { id: user.id },
        data: { otpHash: sha256(`${user.id}:${code}`), otpExpiry: new Date(Date.now() + 10 * 60 * 1000) },
      });
      const mail = otpEmail(user.fullName, code);
      await sendMail(user.email, mail.subject, mail.html);
      if (config.nodeEnv !== 'production') logger.info(`[dev] login OTP for ${user.email}: ${code}`);
      return { requiresOtp: true, userId: user.id, email: user.email };
    }
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await logActivity({ id: user.id, fullName: user.fullName }, 'auth.login');
    const tokens = await issueTokens(user, res);
    return {
      user: toPublicUser(user),
      profile: user.traineeProfile ?? user.coachProfile ?? null,
      ...tokens,
    };
  },

  async verifyOtp(userId: string, code: string, res: Response) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { traineeProfile: true, coachProfile: true },
    });
    if (!user || !user.otpHash || !user.otpExpiry || user.otpExpiry < new Date()) {
      throw badRequest('انتهت صلاحية رمز التحقق — سجّل الدخول من جديد لطلب رمز آخر');
    }
    if (sha256(`${user.id}:${String(code).trim()}`) !== user.otpHash) {
      throw badRequest('رمز التحقق غير صحيح');
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { otpHash: null, otpExpiry: null, lastLoginAt: new Date() },
    });
    await logActivity({ id: user.id, fullName: user.fullName }, 'auth.login.otp');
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
