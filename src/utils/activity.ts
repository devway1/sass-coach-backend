import { prisma } from '../config/prisma';
import { getBoolSetting } from './settings';
import { logger } from './logger';

/**
 * Writes a row to the security activity log — ONLY while the admin
 * «تسجيل الأنشطة» setting (activityLogging) is enabled. Never throws:
 * logging must never break the action it records.
 */
export async function logActivity(
  actor: { id?: string | null; fullName?: string | null } | null,
  action: string,
  meta?: Record<string, unknown>,
) {
  try {
    if (!(await getBoolSetting('activityLogging', false))) return;
    await prisma.activityLog.create({
      data: {
        actorId: actor?.id ?? null,
        actorName: actor?.fullName ?? null,
        action,
        meta: (meta as any) ?? undefined,
      },
    });
  } catch (err) {
    logger.error('logActivity failed', err);
  }
}
