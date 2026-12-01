import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authController } from '../controllers/auth.controller';
import { authenticate } from '../middlewares/auth';
import { asyncHandler } from '../middlewares/error';
import { validate } from '../middlewares/validate';
import { upload } from '../utils/upload';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  notificationPrefsSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  updateMeSchema,
  verifyEmailSchema,
  verifyOtpSchema,
} from '../validators/schemas';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'محاولات كثيرة جداً، حاول لاحقاً' },
});

router.post('/register', authLimiter, validate(registerSchema), asyncHandler(authController.register));
router.post('/login', authLimiter, validate(loginSchema), asyncHandler(authController.login));
router.post('/verify-email', authLimiter, validate(verifyEmailSchema), asyncHandler(authController.verifyEmail));
router.post('/verify-otp', authLimiter, validate(verifyOtpSchema), asyncHandler(authController.verifyOtp));
router.post('/refresh', validate(refreshSchema), asyncHandler(authController.refresh));
router.post('/logout', asyncHandler(authController.logout));
router.post('/forgot-password', authLimiter, validate(forgotPasswordSchema), asyncHandler(authController.forgotPassword));
router.post('/reset-password', authLimiter, validate(resetPasswordSchema), asyncHandler(authController.resetPassword));
router.post('/change-password', authenticate, validate(changePasswordSchema), asyncHandler(authController.changePassword));
router.get('/me', authenticate, asyncHandler(authController.me));
router.get('/me/notification-prefs', authenticate, asyncHandler(authController.getNotificationPrefs));
router.patch('/me/notification-prefs', authenticate, validate(notificationPrefsSchema), asyncHandler(authController.updateNotificationPrefs));
router.patch('/me', authenticate, validate(updateMeSchema), asyncHandler(authController.updateMe));
router.post('/me/avatar', authenticate, upload.single('avatar'), asyncHandler(authController.uploadAvatar));

export default router;
