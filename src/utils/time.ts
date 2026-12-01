/**
 * Africa/Cairo calendar-week helpers.
 *
 * Check-ins are limited to one per calendar week. The week is the ISO week
 * (Monday→Sunday) as observed in Africa/Cairo, computed from the Cairo
 * wall-clock date of each timestamp — never from UTC — so a check-in made
 * late Sunday night in Cairo cannot slip into "next week" early.
 */

const CAIRO_TZ = 'Africa/Cairo';

const cairoFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The Cairo calendar date (y/m/d) of an instant. */
export function cairoDateParts(date: Date): { y: number; m: number; d: number } {
  const parts = cairoFmt.formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  return { y: get('year'), m: get('month'), d: get('day') };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * UTC-midnight timestamp of the Monday of the Cairo week containing `date`.
 * Two instants are in the same Cairo week iff their Monday stamps are equal;
 * consecutive weeks differ by exactly 7 * DAY_MS.
 */
export function cairoWeekMonday(date: Date): number {
  const { y, m, d } = cairoDateParts(date);
  const dayUtc = Date.UTC(y, m - 1, d);
  const dow = new Date(dayUtc).getUTCDay(); // 0 = Sunday
  const mondayOffset = (dow + 6) % 7; // days since Monday
  return dayUtc - mondayOffset * DAY_MS;
}

export function sameCairoWeek(a: Date, b: Date): boolean {
  return cairoWeekMonday(a) === cairoWeekMonday(b);
}

/** Monday stamp of the week AFTER the Cairo week containing `date`. */
export function nextCairoWeekStart(date: Date): Date {
  return new Date(cairoWeekMonday(date) + 7 * DAY_MS);
}
