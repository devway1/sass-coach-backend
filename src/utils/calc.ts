/** Coupon discount calculation (pure, unit-tested). */
export function calcDiscount(
  amount: number,
  coupon: { type: string; value: number; minAmount?: number | null } | null | undefined
): { discount: number; total: number; applied: boolean; reason?: string } {
  if (!coupon) return { discount: 0, total: amount, applied: false };
  if (coupon.minAmount != null && amount < coupon.minAmount) {
    return { discount: 0, total: amount, applied: false, reason: 'MIN_AMOUNT_NOT_REACHED' };
  }
  const raw = coupon.type === 'PERCENTAGE' ? (amount * coupon.value) / 100 : coupon.value;
  const discount = Math.min(Math.max(raw, 0), amount);
  return { discount, total: amount - discount, applied: discount > 0 };
}

export type ActivityKey = 'SEDENTARY' | 'LIGHT' | 'MODERATE' | 'ACTIVE' | 'VERY_ACTIVE';

const ACTIVITY_FACTORS: Record<ActivityKey, number> = {
  SEDENTARY: 1.2,
  LIGHT: 1.375,
  MODERATE: 1.55,
  ACTIVE: 1.725,
  VERY_ACTIVE: 1.9,
};

/** Mifflin-St Jeor BMR + TDEE + goal calories (pure, unit-tested). */
export function calcCalories(input: {
  age: number;
  weightKg: number;
  heightCm: number;
  gender: 'MALE' | 'FEMALE';
  activity: ActivityKey;
  goal?: string;
}) {
  const base = 10 * input.weightKg + 6.25 * input.heightCm - 5 * input.age;
  const bmr = Math.round(input.gender === 'MALE' ? base + 5 : base - 161);
  const tdee = Math.round(bmr * (ACTIVITY_FACTORS[input.activity] || 1.55));
  const goalAdjustment =
    input.goal === 'FAT_LOSS' ? -500 : input.goal === 'MUSCLE_GAIN' ? 300 : 0;
  const targetCalories = Math.max(1200, tdee + goalAdjustment);
  const proteinG = Math.round(input.weightKg * 2);
  const fatsG = Math.round((targetCalories * 0.25) / 9);
  const carbsG = Math.max(0, Math.round((targetCalories - proteinG * 4 - fatsG * 9) / 4));
  return { bmr, tdee, targetCalories, proteinG, carbsG, fatsG };
}

export const slugify = (text: string) =>
  text
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '') || `item-${Date.now()}`;

export const addMonths = (date: Date, months: number) => {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
};
