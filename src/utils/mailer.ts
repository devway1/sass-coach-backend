import nodemailer from 'nodemailer';
import { config, hasSmtp } from '../config/env';
import { logger } from './logger';
import { getSettingsMap } from './settings';

/**
 * SMTP resolution order (admin «البريد» tab → env → console):
 * 1. Platform settings saved from the admin settings page (smtp_* keys).
 * 2. Environment variables (SMTP_HOST/SMTP_USER/…).
 * 3. Console fallback — the mail is logged, never silently dropped.
 * The settings are re-read (cached ~15 s by utils/settings), so saving new
 * SMTP values in the dashboard takes effect without a restart.
 */
type SmtpConfig = { host: string; port: number; user: string; pass: string; from: string; via: 'settings' | 'env' };

let transporterCache: { key: string; transporter: nodemailer.Transporter } | null = null;

async function resolveSmtp(): Promise<SmtpConfig | null> {
  const s = await getSettingsMap().catch(() => ({}) as Record<string, unknown>);
  const host = String(s.smtp_host || '').trim();
  const user = String(s.smtp_user || '').trim();
  if (host && user) {
    return {
      host,
      port: Number(s.smtp_port) || 587,
      user,
      pass: String(s.smtp_pass || ''),
      from: String(s.smtp_from || '').trim() || `SASS-Coach <${user}>`,
      via: 'settings',
    };
  }
  if (hasSmtp) {
    return { host: config.smtp.host, port: config.smtp.port, user: config.smtp.user, pass: config.smtp.pass, from: config.smtp.from, via: 'env' };
  }
  return null;
}

async function getTransporter(smtp: SmtpConfig) {
  const key = `${smtp.via}|${smtp.host}|${smtp.port}|${smtp.user}|${smtp.pass ? 'p' : ''}`;
  if (transporterCache?.key === key) return transporterCache.transporter;
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.pass },
  });
  transporterCache = { key, transporter };
  return transporter;
}

export async function mailerStatus() {
  const smtp = await resolveSmtp();
  return smtp
    ? { configured: true, via: smtp.via, host: smtp.host, port: smtp.port, from: smtp.from }
    : { configured: false, via: 'console' as const };
}

/** Sends an email via the resolved SMTP config; otherwise logs it (dev fallback). Never throws. */
export async function sendMail(to: string, subject: string, html: string) {
  const smtp = await resolveSmtp();
  if (!smtp) {
    logger.info(`[mail:console-fallback] to=${to} subject="${subject}"\n${html}`);
    return { delivered: false, via: 'console' as const };
  }
  try {
    const transporter = await getTransporter(smtp);
    await transporter.sendMail({ from: smtp.from, to, subject, html });
    return { delivered: true, via: smtp.via };
  } catch (err) {
    logger.error('sendMail failed', err);
    return { delivered: false, via: smtp.via };
  }
}

export const passwordResetEmail = (name: string, link: string) => ({
  subject: 'إعادة تعيين كلمة المرور — SASS-Coach',
  html: `<div dir="rtl" style="font-family:sans-serif">
    <h2>مرحباً ${name}</h2>
    <p>طلبت إعادة تعيين كلمة المرور. الرابط صالح لمدة ساعة واحدة:</p>
    <p><a href="${link}">${link}</a></p>
    <p>إذا لم تطلب ذلك، تجاهل هذه الرسالة.</p>
  </div>`,
});

export const welcomeEmail = (name: string) => ({
  subject: 'مرحباً بك في SASS-Coach',
  html: `<div dir="rtl" style="font-family:sans-serif"><h2>أهلاً ${name} 👋</h2><p>تم إنشاء حسابك بنجاح. رحلتك تبدأ الآن!</p></div>`,
});

export const verifyEmailMail = (name: string, link: string) => ({
  subject: 'تأكيد البريد الإلكتروني — SASS-Coach',
  html: `<div dir="rtl" style="font-family:sans-serif">
    <h2>مرحباً ${name}</h2>
    <p>أكّد بريدك الإلكتروني لإكمال إنشاء حسابك. الرابط صالح لمدة 24 ساعة:</p>
    <p><a href="${link}">${link}</a></p>
    <p>إذا لم تنشئ هذا الحساب، تجاهل هذه الرسالة.</p>
  </div>`,
});

export const otpEmail = (name: string, code: string) => ({
  subject: 'رمز التحقق لتسجيل الدخول — SASS-Coach',
  html: `<div dir="rtl" style="font-family:sans-serif">
    <h2>مرحباً ${name}</h2>
    <p>رمز التحقق الخاص بك هو:</p>
    <p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>
    <p>الرمز صالح لمدة 10 دقائق. إذا لم تحاول تسجيل الدخول، تجاهل هذه الرسالة.</p>
  </div>`,
});
