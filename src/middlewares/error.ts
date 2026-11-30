import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

/** Central error handler — never leaks internal details to clients. */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ success: false, error: err.message, code: err.code });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({ success: false, error: 'بيانات غير صالحة', code: 'VALIDATION_ERROR' });
  }
  if ((err as any)?.code === 'P2002') {
    return res.status(409).json({ success: false, error: 'القيمة مستخدمة من قبل', code: 'UNIQUE_CONFLICT' });
  }
  if ((err as any)?.code === 'P2025') {
    return res.status(404).json({ success: false, error: 'العنصر غير موجود', code: 'NOT_FOUND' });
  }
  if ((err as any)?.name === 'MulterError') {
    if ((err as any).code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ success: false, error: 'الملف كبير جداً — الحد الأقصى 10MB', code: 'FILE_TOO_LARGE' });
    }
    return res.status(400).json({ success: false, error: 'خطأ في رفع الملف', code: 'UPLOAD_ERROR' });
  }
  logger.error('Unhandled error', err);
  return res.status(500).json({ success: false, error: 'حدث خطأ داخلي في الخادم', code: 'INTERNAL_ERROR' });
}

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ success: false, error: 'المسار غير موجود', code: 'NOT_FOUND' });
}

/** Wraps async handlers so rejections reach the error handler. */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);
