import { prisma } from '../config/prisma';

/**
 * Cached reader for PlatformSetting rows. Several runtime behaviours are
 * driven by admin settings (registration gate, maintenance mode, session
 * lifetime, SMTP config, security toggles) — they all read through here so
 * a settings save takes effect within seconds without a restart.
 */
let cache: { map: Record<string, unknown>; expiresAt: number } | null = null;
const TTL_MS = 15_000;

export async function getSettingsMap(): Promise<Record<string, unknown>> {
  if (cache && cache.expiresAt > Date.now()) return cache.map;
  const rows = await prisma.platformSetting.findMany();
  const map: Record<string, unknown> = {};
  for (const r of rows) map[r.key] = r.value;
  cache = { map, expiresAt: Date.now() + TTL_MS };
  return map;
}

export async function getSetting<T = unknown>(key: string, fallback: T): Promise<T> {
  const map = await getSettingsMap();
  const v = map[key];
  return (v === undefined || v === null ? fallback : (v as T));
}

export async function getBoolSetting(key: string, fallback = false): Promise<boolean> {
  const v = await getSetting<unknown>(key, fallback);
  return v === true || v === 'true';
}

export function invalidateSettingsCache() {
  cache = null;
}
