import { NextFunction, Request, Response } from 'express';
import { ZodSchema } from 'zod';
import { AppError } from '../utils/errors';

export const validate =
  (schema: ZodSchema, source: 'body' | 'query' | 'params' = 'body') =>
  (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const first = result.error.issues[0];
      return next(
        new AppError(400, first ? `${first.path.join('.')}: ${first.message}` : 'بيانات غير صالحة', 'VALIDATION_ERROR')
      );
    }
    (req as any)[source] = result.data;
    return next();
  };
