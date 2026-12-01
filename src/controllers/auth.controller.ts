import { Request, Response } from 'express';
import { authService } from '../services/auth.service';
import { created, ok } from '../utils/respond';
import { storeFile } from '../utils/upload';
import { prisma } from '../config/prisma';

export const authController = {
  register: async (req: Request, res: Response) => created(res, await authService.register(req.body, res)),
  login: async (req: Request, res: Response) => ok(res, await authService.login(req.body.email, req.body.password, res)),
  verifyEmail: async (req: Request, res: Response) => ok(res, await authService.verifyEmail(req.body.token)),
  verifyOtp: async (req: Request, res: Response) =>
    ok(res, await authService.verifyOtp(req.body.userId, req.body.code, res)),
  refresh: async (req: Request, res: Response) => ok(res, await authService.refresh(req, res)),
  logout: async (req: Request, res: Response) => ok(res, await authService.logout(req, res)),
  forgotPassword: async (req: Request, res: Response) => ok(res, await authService.forgotPassword(req.body.email)),
  resetPassword: async (req: Request, res: Response) =>
    ok(res, await authService.resetPassword(req.body.token, req.body.password)),
  changePassword: async (req: Request, res: Response) =>
    ok(res, await authService.changePassword(req.user!.id, req.body.currentPassword, req.body.newPassword)),
  me: async (req: Request, res: Response) => ok(res, await authService.me(req.user!.id)),
  getNotificationPrefs: async (req: Request, res: Response) =>
    ok(res, await authService.getNotificationPrefs(req.user!.id)),
  updateNotificationPrefs: async (req: Request, res: Response) =>
    ok(res, await authService.updateNotificationPrefs(req.user!.id, req.body)),
  updateMe: async (req: Request, res: Response) => ok(res, await authService.updateMe(req.user!.id, req.body)),
  uploadAvatar: async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ success: false, error: 'لم يتم رفع أي ملف' });
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const url = await storeFile(req.file, baseUrl);
    await prisma.user.update({ where: { id: req.user!.id }, data: { avatarUrl: url } });
    return ok(res, { avatarUrl: url });
  },
};
