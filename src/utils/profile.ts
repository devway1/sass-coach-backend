/**
 * Trainee profile completeness + notification preferences.
 *
 * Completeness drives the subscription data gate (spec item 7):
 * ESSENTIAL fields must all be present before subscribing (a pledge never
 * bypasses them). Non-essential fields may be pledged instead. Health fields
 * count as filled when they hold any non-empty text — the registration /
 * profile UI writes «لا يوجد» when the trainee explicitly answers "none",
 * so an explicit "none" is a complete answer, an empty one is not.
 */

export const ESSENTIAL_FIELDS = [
  'age',
  'gender',
  'currentWeight',
  'targetWeight',
  'height',
  'goal',
  'activityLevel',
  'chronicDiseases',
  'injuries',
  'surgeries',
  'medications',
  'foodAllergies',
  'currentlyTraining',
] as const;

export const OTHER_FIELDS = [
  'country',
  'city',
  'bodyFatPercentage',
  'workplace',
  'sleepHours',
  'mealsPerDay',
  'waterLiters',
  'stressLevel',
  'trainingYears',
  'trainingLocation',
  'availableEquipment',
] as const;

export const FIELD_LABELS_AR: Record<string, string> = {
  age: 'العمر',
  gender: 'الجنس',
  currentWeight: 'الوزن الحالي',
  targetWeight: 'الوزن المستهدف',
  height: 'الطول',
  goal: 'الهدف',
  activityLevel: 'مستوى النشاط',
  chronicDiseases: 'الأمراض المزمنة',
  injuries: 'الإصابات',
  surgeries: 'العمليات الجراحية',
  medications: 'الأدوية',
  foodAllergies: 'حساسية الطعام',
  currentlyTraining: 'هل تتدرب حالياً',
  country: 'الدولة',
  city: 'المدينة',
  bodyFatPercentage: 'نسبة الدهون',
  workplace: 'طبيعة العمل',
  sleepHours: 'ساعات النوم',
  mealsPerDay: 'عدد الوجبات',
  waterLiters: 'شرب الماء (لتر)',
  stressLevel: 'مستوى التوتر',
  trainingYears: 'سنوات التدريب',
  trainingLocation: 'مكان التدريب',
  availableEquipment: 'المعدات المتاحة',
};

function isFilled(profile: any, field: string): boolean {
  if (!profile) return false;
  const v = profile[field];
  if (field === 'availableEquipment') return Array.isArray(v) && v.length > 0;
  if (typeof v === 'string') return v.trim().length > 0;
  if (typeof v === 'boolean') return true; // currentlyTraining: default false is itself an answer
  return v !== null && v !== undefined;
}

export interface Completeness {
  percent: number;
  isComplete: boolean;
  essentialsComplete: boolean;
  missingEssential: string[];
  missingOther: string[];
  pledged: boolean;
}

export function profileCompleteness(profile: any): Completeness {
  const missingEssential = ESSENTIAL_FIELDS.filter((f) => !isFilled(profile, f));
  const missingOther = OTHER_FIELDS.filter((f) => !isFilled(profile, f));
  const total = ESSENTIAL_FIELDS.length + OTHER_FIELDS.length;
  const filled = total - missingEssential.length - missingOther.length;
  return {
    percent: Math.round((filled / total) * 100),
    isComplete: missingEssential.length === 0 && missingOther.length === 0,
    essentialsComplete: missingEssential.length === 0,
    missingEssential: [...missingEssential],
    missingOther: [...missingOther],
    pledged: !!profile?.dataPledge,
  };
}

// ---------------------------------------------------------------------------
// Notification preferences (stored on User.notificationPrefs as Json).
// Categories gate delivery in notify(); 'system' and 'payment' are always
// delivered — a user must never be able to mute payment/subscription facts.
// ---------------------------------------------------------------------------

export interface NotificationPrefs {
  email: boolean;
  workoutReminders: boolean;
  nutritionReminders: boolean;
  coachMessages: boolean;
  achievements: boolean;
  weeklyReport: boolean;
  offers: boolean;
}

export const NOTIF_PREF_DEFAULTS: NotificationPrefs = {
  email: true,
  workoutReminders: true,
  nutritionReminders: true,
  coachMessages: true,
  achievements: true,
  weeklyReport: true,
  offers: true,
};

export type NotificationCategory =
  | 'system'
  | 'payment'
  | 'messages'
  | 'achievements'
  | 'campaigns'
  | 'workout'
  | 'nutrition'
  | 'weekly_report';

const CATEGORY_PREF_KEY: Partial<Record<NotificationCategory, keyof NotificationPrefs>> = {
  messages: 'coachMessages',
  achievements: 'achievements',
  campaigns: 'offers',
  workout: 'workoutReminders',
  nutrition: 'nutritionReminders',
  weekly_report: 'weeklyReport',
};

export const ALWAYS_DELIVERED: NotificationCategory[] = ['system', 'payment'];

export function mergeNotifPrefs(raw: unknown): NotificationPrefs {
  const out = { ...NOTIF_PREF_DEFAULTS };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(NOTIF_PREF_DEFAULTS) as (keyof NotificationPrefs)[]) {
      if (typeof (raw as any)[k] === 'boolean') out[k] = (raw as any)[k];
    }
  }
  return out;
}

/** True when a notification of this category may be delivered to a user with these prefs. */
export function categoryAllowed(category: string | undefined, prefs: NotificationPrefs): boolean {
  const cat = (category || 'system') as NotificationCategory;
  if (ALWAYS_DELIVERED.includes(cat)) return true;
  const key = CATEGORY_PREF_KEY[cat];
  if (!key) return true;
  return prefs[key] !== false;
}

/**
 * Package weekly-follow-up feature. Package.features stays a string list
 * (rendered as bullets everywhere); the flag rides as the reserved marker
 * 'weeklyFollowUp' inside that list, and as features.weeklyFollowUp when the
 * features payload is an object.
 */
export const WEEKLY_FOLLOWUP_MARKER = 'weeklyFollowUp';

export function packageAllowsWeeklyFollowUp(pkg: { features?: unknown } | null | undefined): boolean {
  const f: any = pkg?.features;
  if (!f) return false;
  if (Array.isArray(f)) return f.includes(WEEKLY_FOLLOWUP_MARKER);
  if (typeof f === 'object') return f.weeklyFollowUp === true;
  return false;
}
