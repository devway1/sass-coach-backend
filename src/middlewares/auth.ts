import { NextFunction, Request, Response } from 'express';
import { Role } from '../utils/types';
import { verifyAccessToken } from '../utils/crypto';
import { forbidden, unauthorized } from '../utils/errors';

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return next(unauthorized());
  try {
    const payload = verifyAccessToken(header.slice(7));
    req.user = { id: payload.sub, email: payload.email, role: payload.role as Role };
    return next();
  } catch {
    return next(unauthorized('انتهت الجلسة أو رمز الدخول غير صالح'));
  }
}

/** Optional auth: attaches req.user when a valid token is present, never rejects. */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      const payload = verifyAccessToken(header.slice(7));
      req.user = { id: payload.sub, email: payload.email, role: payload.role as Role };
    } catch {
      /* ignore */
    }
  }
  next();
}

export const authorize =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    return next();
  };
