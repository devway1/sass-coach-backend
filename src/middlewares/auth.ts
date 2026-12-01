import { NextFunction, Request, Response } from 'express';
import { Role } from '../utils/types';
import { verifyAccessToken } from '../utils/crypto';
import { forbidden, unauthorized } from '../utils/errors';
import { prisma } from '../config/prisma';

// «آخر ظهور» (last seen) is driven by real authenticated activity, not just
// login. Touching the row on every request would hammer the DB, so updates
// are throttled per user per instance to at most one write every 2 minutes.
const LAST_SEEN_THROTTLE_MS = 2 * 60 * 1000;
const lastSeenWrites = new Map<string, number>();

function touchLastSeen(userId: string) {
  const now = Date.now();
  const last = lastSeenWrites.get(userId) || 0;
  if (now - last < LAST_SEEN_THROTTLE_MS) return;
  lastSeenWrites.set(userId, now);
  prisma.user
    .update({ where: { id: userId }, data: { lastSeenAt: new Date() } })
    .catch(() => undefined);
}

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return next(unauthorized());
  try {
    const payload = verifyAccessToken(header.slice(7));
    req.user = { id: payload.sub, email: payload.email, role: payload.role as Role };
    touchLastSeen(payload.sub);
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
