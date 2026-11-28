import nodemailer from 'nodemailer';
import { config, hasSmtp } from '../config/env';
import { logger } from './logger';

const transporter = hasSmtp
  ? nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: { user: config.smtp.user, pass: config.smtp.pass },
    })
  : null;

/** Sends an email via SMTP when configured; otherwise logs it (dev fallback). Never throws. */
export async function sendMail(to: string, subject: string, html: string) {
  if (!transporter) {
    logger.info(`[mail:console-fallback] to=${to} subject="${subject}"\n${html}`);
    return { delivered: false, via: 'console' as const };
  }
  try {
    await transporter.sendMail({ from: config.smtp.from, to, subject, html });
    return { delivered: true, via: 'smtp' as const };
  } catch (err) {
    logger.error('sendMail failed', err);
    return { delivered: false, via: 'smtp' as const };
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
