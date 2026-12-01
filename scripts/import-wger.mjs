/**
 * Imports the wger exercise library into the platform's single-reference
 * LibraryExercise table via the admin API (POST /exercises-library).
 *
 * - Source: https://wger.de/api/v2/exerciseinfo (CC-licensed community data)
 * - Category map → our 6 muscle groups:
 *     Chest 11 → chest · Back 12 → back · Arms 8 → arms
 *     Legs 9 + Calves 14 → legs (calves fold into legs, per spec)
 *     Shoulders 13 → shoulders · Abs 10 → abs
 *     Cardio 15 → SKIPPED (no matching group) and counted in the report.
 * - nameEn: English translation (language 2). nameAr: Arabic translation
 *   (language 17) when wger has one; otherwise nameEn (counted as missingAr).
 * - Images: wger image list (main first) → imageStartUrl / imageEndUrl.
 * - Idempotent: exercises whose wgerId already exists are skipped.
 *
 * Usage:
 *   API_URL=https://sass-coach-backend.vercel.app/api \
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/import-wger.mjs
 */
const API = process.env.API_URL || 'http://localhost:4000/api';
const EMAIL = process.env.ADMIN_EMAIL;
const PASS = process.env.ADMIN_PASSWORD;
if (!EMAIL || !PASS) {
  console.error('ADMIN_EMAIL / ADMIN_PASSWORD env vars are required');
  process.exit(1);
}

const CATEGORY_MAP = { 11: 'chest', 12: 'back', 8: 'arms', 9: 'legs', 14: 'legs', 13: 'shoulders', 10: 'abs' };

async function jfetch(url, opts = {}) {
  const r = await fetch(url, opts);
  const t = await r.text();
  let j = null;
  try { j = JSON.parse(t); } catch {}
  return { status: r.status, json: j };
}

const login = await jfetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASS }),
});
const token = login.json?.data?.accessToken;
if (!token) { console.error('login failed', login.status); process.exit(1); }
const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

// Existing wgerIds (idempotency) — fetched per muscle group because the
// list endpoint caps at 500 items per response.
const existingIds = new Set();
for (const g of Object.values(CATEGORY_MAP)) {
  const page = await jfetch(`${API}/exercises-library?all=1&muscleGroup=${g}`, { headers: auth });
  for (const i of page.json?.data?.items || []) if (i.wgerId) existingIds.add(i.wgerId);
}
console.log(`existing library rows: ${existingIds.size}`);

// Pull all of wger
let url = 'https://wger.de/api/v2/exerciseinfo/?limit=100';
const all = [];
while (url) {
  const r = await fetch(url);
  const j = await r.json();
  all.push(...j.results);
  url = j.next;
}
console.log(`wger exercises fetched: ${all.length}`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** POST one exercise; on 429 (rate limit) back off and retry. */
async function createWithRetry(payload) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await jfetch(`${API}/exercises-library`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify(payload),
    });
    if (res.status !== 429) return res;
    await sleep(20000 * (attempt + 1));
  }
  return { status: 429, json: null };
}

const report = { created: 0, skippedExisting: 0, skippedCardio: 0, missingAr: 0, withImages: 0, failed: 0, perGroup: {} };
for (const ex of all) {
  const group = CATEGORY_MAP[ex.category?.id];
  if (!group) { report.skippedCardio++; continue; }
  if (existingIds.has(ex.id)) { report.skippedExisting++; continue; }
  const en = ex.translations?.find((t) => t.language === 2);
  if (!en?.name) continue;
  const ar = ex.translations?.find((t) => t.language === 17);
  const nameAr = ar?.name || en.name;
  if (!ar?.name) report.missingAr++;
  const images = [...(ex.images || [])].sort((a, b) => Number(b.is_main) - Number(a.is_main));
  const imageStartUrl = images[0]?.image || null;
  const imageEndUrl = images[1]?.image || null;
  if (imageStartUrl) report.withImages++;
  const res = await createWithRetry({ nameAr, nameEn: en.name, muscleGroup: group, imageStartUrl, imageEndUrl, wgerId: ex.id });
  if (res.status === 201) {
    report.created++;
    report.perGroup[group] = (report.perGroup[group] || 0) + 1;
  } else {
    report.failed++;
    console.error('create failed for wger', ex.id, res.status, JSON.stringify(res.json)?.slice(0, 160));
  }
  await sleep(120); // pace under the API rate limit
}
console.log('IMPORT REPORT:', JSON.stringify(report, null, 2));
