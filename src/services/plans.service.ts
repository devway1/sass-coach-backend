import { prisma } from '../config/prisma';
import { notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { assertCanAuthorPlan, assertTraineeAccess, isAdmin } from '../utils/helpers';

const workoutInclude = {
  days: {
    orderBy: [{ weekNumber: 'asc' as const }, { dayNumber: 'asc' as const }],
    include: {
      exercises: {
        orderBy: { sortOrder: 'asc' as const },
        include: {
          libraryExercise: {
            select: { id: true, nameAr: true, nameEn: true, imageStartUrl: true, imageEndUrl: true, videoUrl: true },
          },
        },
      },
    },
  },
  trainee: { select: { id: true, fullName: true, email: true } },
  coach: { select: { id: true, fullName: true, email: true } },
};

/**
 * Legacy plan exercises (written before the shared library existed) carry no
 * imageUrl and no libraryExerciseId — the trainee training page showed them
 * imageless (fixes round item 2a). On READ we resolve an image for them,
 * without mutating any stored data:
 *   1. the linked library exercise's image (libraryExerciseId), else
 *   2. an exact normalized name match against the library (nameAr / nameEn),
 *      else
 *   3. a curated alias from Egyptian gym slang (what coaches actually type,
 *      e.g. «بنش برس») to the canonical library English name.
 * Only library rows WITH an image are indexed, and an exercise's own stored
 * imageUrl always wins. Unmatched names (مشاية، يوغا، سوبر سيت…) stay
 * imageless — a missing image is better than a wrong one.
 */
const AR_EXERCISE_ALIASES: Record<string, string[]> = {
  'بنش برس': ['Bench Press'],
  'بنش برس بالبار': ['Bench Press'],
  'ضغط صدر بالبار': ['Bench Press'],
  'بنش دمبل': ['Benchpress Dumbbells'],
  'ضغط دمبل': ['Benchpress Dumbbells'],
  'ضغط مائل دمبل': ['Incline Bench Press - Dumbbell'],
  'ضغط مائل بالدمبل': ['Incline Bench Press - Dumbbell'],
  'ضغط دمبل مائل': ['Incline Bench Press - Dumbbell'],
  'ضغط صدر دمبل مائل': ['Incline Bench Press - Dumbbell'],
  'سكوات': ['Barbell Full Squat', 'Smith machine squat'],
  'سكوات بالبار': ['Barbell Full Squat', 'Smith machine squat'],
  'فرونت سكوات': ['Front Squats', 'Dumbbell Front Squat'],
  'سكوات بكاس الدمبل': ['Dumbbell Goblet Squat'],
  'ديدليفت': ['Deadlifts'],
  'ديدليفت روماني': ['Romanian Deadlift', 'Dumbbell Romanian Deadlift'],
  'ديدليفت دمبل خفيف': ['Dumbbell Romanian Deadlift'],
  'لات بول داون': ['Modified pulldown'],
  'سحب علوي واسع': ['Modified pulldown'],
  'لات بول داون قبضه ضيقه': ['Close-grip Lat Pull Down'],
  'بلانك': ['Plank'],
  'كرانش': ['Crunches'],
  'لنجز': ['Lunges'],
  'لنجز ثابت': ['Lunges'],
  'لنجز بالمشي': ['Dumbbell Lunges Walking', 'Lunges'],
  'لنجز بلغاري': ['Bulgarian split squats left', 'Bulgarian Squat with Dumbbells'],
  'هيب ثرست': ['Dumbbell Hip Thrust'],
  'ليج بريس': ['Leg Press'],
  'ليج كيرل': ['Leg Curl', 'Leg Curls (laying)'],
  'ليج اكستنشن': ['Leg Extension'],
  'عقله': ['Pull-ups'],
  'عقله واسعه': ['Pull-ups'],
  'عقله مرجحه': ['Pull-ups'],
  'ديبس': ['Dips'],
  'ديبس مرجح': ['Dips'],
  'تجديف': ['Bent Over Rowing'],
  'تجديف بالبار': ['Bent Over Rowing'],
  'تجديف بالدمبل': ['Bent Over Dumbbell Rows (Single Arm)', 'One Arm Bent Row'],
  'تجديف دمبل بيد واحده': ['One Arm Bent Row', 'Bent Over Dumbbell Rows (Single Arm)'],
  'تجديف كيبل': ['Seated Cable Row'],
  'تجديف بالكيبل جالس': ['Seated Cable Row'],
  'تجديف t-bar': ['Rowing, T-bar'],
  'باي بالبار': ['Biceps Curls With Barbell'],
  'بايسبس دمبل': ['Biceps Curls With Dumbbell'],
  'باي بالدمبل متناوب': ['Alternating Biceps Curls With Dumbbell', 'Alternating bicep curls'],
  'باي بالمطرقه': ['Hammer Curls'],
  'بريتشر كيرل': ['Preacher Curls'],
  'تراي بالحبل': ['Tricep Rope Pushdowns'],
  'ترايسبس بالحبل': ['Tricep Rope Pushdowns'],
  'ضغط كتف': ['Shoulder Press, Dumbbells', 'Shoulder Press, on Machine'],
  'ضغط كتف بالبار': ['Shoulder Press, Barbell'],
  'ضغط كتف بالدمبل جالس': ['Shoulder Press, Dumbbells'],
  'ضغط كتف واقفه': ['Shoulder Press, Barbell'],
  'ضغط عسكري': ['Shoulder Press, Barbell'],
  'ضغط كتف عسكري': ['Shoulder Press, Barbell'],
  'رفرفه جانبيه': ['Lateral Raises'],
  'رفرفه خلفيه': ['Rear Delt Raises', 'Cable Rear Delt Fly'],
  'فيس بول': ['TRX/Rings Face Pull', 'Face pulls with yellow/green band'],
  'سمانه': ['Calf Press Using Leg Press Machine'],
  'سمانه واقف': ['Calf Press Using Leg Press Machine'],
  'سمانه جالس وواقف': ['Calf Press Using Leg Press Machine'],
  'بطن معلق': ['Leg raises pull up bar'],
  'ستيب': ['Step-ups'],
  'ستيب اب': ['Step-ups'],
};

function normalizeExerciseName(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u0623\u0625\u0622]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/\s+/g, ' ')
    .trim();
}

type LibraryImageRow = { id: string; nameAr: string; nameEn: string; imageStartUrl: string | null; imageEndUrl: string | null; videoUrl: string | null };
let libraryIndexCache: { at: number; byEn: Map<string, LibraryImageRow>; byAr: Map<string, LibraryImageRow> } | null = null;

async function getLibraryImageIndex() {
  if (libraryIndexCache && Date.now() - libraryIndexCache.at < 5 * 60 * 1000) return libraryIndexCache;
  const rows = await prisma.libraryExercise.findMany({
    where: { isActive: true, imageStartUrl: { not: null } },
    select: { id: true, nameAr: true, nameEn: true, imageStartUrl: true, imageEndUrl: true, videoUrl: true },
  });
  const byEn = new Map<string, LibraryImageRow>();
  const byAr = new Map<string, LibraryImageRow>();
  for (const r of rows as LibraryImageRow[]) {
    const en = normalizeExerciseName(r.nameEn);
    if (en && !byEn.has(en)) byEn.set(en, r);
    const ar = normalizeExerciseName(r.nameAr);
    if (ar && !byAr.has(ar)) byAr.set(ar, r);
  }
  libraryIndexCache = { at: Date.now(), byEn, byAr };
  return libraryIndexCache;
}

/** Response-level enrichment only — never writes to the database. */
async function enrichWorkoutPlanImages<T extends { days?: any[] }>(plans: T[]): Promise<T[]> {
  let needed = false;
  for (const p of plans) {
    for (const d of p?.days || []) {
      for (const e of d.exercises || []) {
        if (!e.imageUrl && !e.libraryExercise?.imageStartUrl) needed = true;
      }
    }
  }
  if (!needed) return plans;
  const idx = await getLibraryImageIndex();
  for (const p of plans) {
    for (const d of p?.days || []) {
      for (const e of d.exercises || []) {
        if (e.imageUrl) continue;
        if (e.libraryExercise?.imageStartUrl) {
          e.imageUrl = e.libraryExercise.imageStartUrl;
          continue;
        }
        const key = normalizeExerciseName(e.name);
        let hit = idx.byAr.get(key) || idx.byEn.get(key);
        if (!hit) {
          const candidates = AR_EXERCISE_ALIASES[key];
          if (candidates) {
            for (const c of candidates) {
              const h = idx.byEn.get(normalizeExerciseName(c));
              if (h) { hit = h; break; }
            }
          }
        }
        if (hit) {
          e.imageUrl = hit.imageStartUrl;
          if (!e.libraryExerciseId) e.libraryExerciseId = hit.id;
          if (!e.libraryExercise) e.libraryExercise = hit;
        }
      }
    }
  }
  return plans;
}

const nutritionInclude = {
  meals: {
    orderBy: { sortOrder: 'asc' as const },
    include: { foods: { orderBy: { sortOrder: 'asc' as const } } },
  },
  trainee: { select: { id: true, fullName: true, email: true } },
  coach: { select: { id: true, fullName: true, email: true } },
};

async function assertPlanAccess(caller: AuthUser, plan: { traineeId: string; coachId: string }) {
  if (isAdmin(caller)) return;
  if (caller.id === plan.traineeId) return;
  if (caller.role === 'COACH' && caller.id === plan.coachId) return;
  await assertTraineeAccess(caller, plan.traineeId);
}

/**
 * Nutrition totals are derived from the foods, never trusted from the client:
 * meal totals = sum of its foods, plan totals = sum of its meals. Applied on
 * read (fixes older plans whose stored totals drifted from their foods) and
 * on write (prevents new drift). Numbers shown anywhere in the product
 * therefore always agree with the food list.
 */
function sumFoods(foods: any[]) {
  const totals = { calories: 0, proteinG: 0, carbsG: 0, fatsG: 0 };
  for (const f of foods || []) {
    totals.calories += Number(f?.calories) || 0;
    totals.proteinG += Number(f?.proteinG) || 0;
    totals.carbsG += Number(f?.carbsG) || 0;
    totals.fatsG += Number(f?.fatsG) || 0;
  }
  return totals;
}

function normalizeNutritionPlan(plan: any) {
  if (!plan || !Array.isArray(plan.meals)) return plan;
  const meals = plan.meals.map((m: any) => ({ ...m, ...sumFoods(m.foods) }));
  const totals = meals.reduce(
    (acc: any, m: any) => ({
      calories: acc.calories + (Number(m.calories) || 0),
      proteinG: acc.proteinG + (Number(m.proteinG) || 0),
      carbsG: acc.carbsG + (Number(m.carbsG) || 0),
      fatsG: acc.fatsG + (Number(m.fatsG) || 0),
    }),
    { calories: 0, proteinG: 0, carbsG: 0, fatsG: 0 }
  );
  return {
    ...plan,
    meals,
    totalCalories: totals.calories,
    proteinG: totals.proteinG,
    carbsG: totals.carbsG,
    fatsG: totals.fatsG,
  };
}

/** Same derivation for a meals payload about to be written (create/update). */
function normalizeMealsInput(meals: any[]) {
  return (meals || []).map((m: any) => {
    const { foods, ...meal } = m;
    // Food order inside a meal = array order (drag-reorder in the builder).
    const orderedFoods = (foods || []).map((f: any, fi: number) => ({ ...f, sortOrder: fi }));
    return { ...meal, ...sumFoods(orderedFoods), foods: { create: orderedFoods } };
  });
}

function nutritionTotalsOf(meals: any[]) {
  const totals = { totalCalories: 0, proteinG: 0, carbsG: 0, fatsG: 0 };
  for (const m of meals || []) {
    const t = sumFoods(m.foods);
    totals.totalCalories += t.calories;
    totals.proteinG += t.proteinG;
    totals.carbsG += t.carbsG;
    totals.fatsG += t.fatsG;
  }
  return totals;
}

export const workoutPlansService = {
  async list(caller: AuthUser, traineeId?: string) {
    const where: any = {};
    if (caller.role === 'TRAINEE') { where.traineeId = caller.id; where.status = 'ACTIVE'; }
    else if (caller.role === 'COACH' && !traineeId) where.coachId = caller.id;
    if (traineeId) {
      await assertTraineeAccess(caller, traineeId);
      where.traineeId = traineeId;
    }
    const plans = await prisma.workoutPlan.findMany({ where, include: workoutInclude, orderBy: { createdAt: 'desc' } });
    return enrichWorkoutPlanImages(plans);
  },

  async getById(caller: AuthUser, id: string) {
    const plan = await prisma.workoutPlan.findUnique({ where: { id }, include: workoutInclude });
    if (!plan) throw notFound('الخطة التدريبية غير موجودة');
    // Drafts are invisible to trainees — a copied plan appears only when
    // the coach publishes it («إظهار الخطة للمتدرب»).
    if (caller.role === 'TRAINEE' && plan.status !== 'ACTIVE') throw notFound('الخطة التدريبية غير موجودة');
    await assertPlanAccess(caller, plan);
    const [enriched] = await enrichWorkoutPlanImages([plan]);
    return enriched;
  },

  async create(caller: AuthUser, input: any) {
    await assertCanAuthorPlan(caller, input.traineeId);
    const { days, ...rest } = input;
    const created = await prisma.workoutPlan.create({
      data: {
        ...rest,
        coachId: caller.role === 'COACH' ? caller.id : input.coachId || caller.id,
        startDate: rest.startDate ? new Date(rest.startDate) : undefined,
        endDate: rest.endDate ? new Date(rest.endDate) : undefined,
        days: {
          create: (days || []).map((d: any) => ({
            dayNumber: d.dayNumber, weekNumber: d.weekNumber, name: d.name, focus: d.focus,
            exercises: {
              create: (d.exercises || []).map((e: any) => ({ ...e, muscleGroups: e.muscleGroups ?? [] })),
            },
          })),
        },
      },
      include: workoutInclude,
    });
    const [enriched] = await enrichWorkoutPlanImages([created]);
    return enriched;
  },

  async update(caller: AuthUser, id: string, input: any) {
    const existing = await prisma.workoutPlan.findUnique({ where: { id } });
    if (!existing) throw notFound('الخطة التدريبية غير موجودة');
    await assertPlanAccess(caller, existing);
    const { days, ...rest } = input;
    const data: any = { ...rest };
    if (rest.startDate) data.startDate = new Date(rest.startDate);
    if (rest.endDate) data.endDate = new Date(rest.endDate);
    if (days) {
      // Replace the whole day/exercise tree (simplest consistent semantics).
      await prisma.workoutDay.deleteMany({ where: { planId: id } });
      data.days = {
        create: days.map((d: any) => ({
          dayNumber: d.dayNumber, weekNumber: d.weekNumber, name: d.name, focus: d.focus,
          exercises: { create: (d.exercises || []).map((e: any) => ({ ...e, muscleGroups: e.muscleGroups ?? [] })) },
        })),
      };
    }
    const updated = await prisma.workoutPlan.update({ where: { id }, data, include: workoutInclude });
    const [enriched] = await enrichWorkoutPlanImages([updated]);
    return enriched;
  },

  /**
   * Duplicate a plan for ANOTHER trainee (owner request): the copy keeps
   * every day/exercise, is assigned to the target trainee and is born
   * DRAFT — invisible to him until the coach publishes it from the
   * builder («إظهار الخطة للمتدرب»). Dates are NOT copied (fresh plan).
   */
  async duplicate(caller: AuthUser, id: string, traineeId: string) {
    const source = await prisma.workoutPlan.findUnique({ where: { id }, include: workoutInclude });
    if (!source) throw notFound('الخطة التدريبية غير موجودة');
    await assertPlanAccess(caller, source);
    await assertCanAuthorPlan(caller, traineeId);
    const created = await prisma.workoutPlan.create({
      data: {
        traineeId,
        coachId: source.coachId,
        title: source.title,
        description: source.description,
        pdfUrl: source.pdfUrl,
        status: 'DRAFT',
        daysPerWeek: source.daysPerWeek,
        days: {
          create: (source.days || []).map((d: any) => ({
            dayNumber: d.dayNumber,
            weekNumber: d.weekNumber,
            name: d.name,
            focus: d.focus,
            exercises: {
              create: (d.exercises || []).map((e: any) => ({
                libraryExerciseId: e.libraryExerciseId,
                name: e.name,
                sets: e.sets,
                reps: e.reps,
                restSeconds: e.restSeconds,
                notes: e.notes,
                videoUrl: e.videoUrl,
                imageUrl: e.imageUrl,
                muscleGroups: e.muscleGroups ?? [],
                sortOrder: e.sortOrder,
              })),
            },
          })),
        },
      },
      include: workoutInclude,
    });
    const [enriched] = await enrichWorkoutPlanImages([created]);
    return enriched;
  },

  async remove(caller: AuthUser, id: string) {
    const existing = await prisma.workoutPlan.findUnique({ where: { id } });
    if (!existing) throw notFound('الخطة التدريبية غير موجودة');
    await assertPlanAccess(caller, existing);
    await prisma.workoutPlan.delete({ where: { id } });
    return { deleted: true };
  },
};

export const nutritionPlansService = {
  async list(caller: AuthUser, traineeId?: string) {
    const where: any = {};
    if (caller.role === 'TRAINEE') { where.traineeId = caller.id; where.status = 'ACTIVE'; }
    else if (caller.role === 'COACH' && !traineeId) where.coachId = caller.id;
    if (traineeId) {
      await assertTraineeAccess(caller, traineeId);
      where.traineeId = traineeId;
    }
    const plans = await prisma.nutritionPlan.findMany({ where, include: nutritionInclude, orderBy: { createdAt: 'desc' } });
    return plans.map(normalizeNutritionPlan);
  },

  async getById(caller: AuthUser, id: string) {
    const plan = await prisma.nutritionPlan.findUnique({ where: { id }, include: nutritionInclude });
    if (!plan) throw notFound('الخطة الغذائية غير موجودة');
    if (caller.role === 'TRAINEE' && plan.status !== 'ACTIVE') throw notFound('الخطة الغذائية غير موجودة');
    await assertPlanAccess(caller, plan);
    return normalizeNutritionPlan(plan);
  },

  async create(caller: AuthUser, input: any) {
    await assertCanAuthorPlan(caller, input.traineeId);
    const { meals, ...rest } = input;
    const totals = nutritionTotalsOf(meals);
    const created = await prisma.nutritionPlan.create({
      data: {
        ...rest,
        ...totals,
        coachId: caller.role === 'COACH' ? caller.id : input.coachId || caller.id,
        startDate: rest.startDate ? new Date(rest.startDate) : undefined,
        endDate: rest.endDate ? new Date(rest.endDate) : undefined,
        meals: {
          create: normalizeMealsInput(meals),
        },
      },
      include: nutritionInclude,
    });
    return normalizeNutritionPlan(created);
  },

  async update(caller: AuthUser, id: string, input: any) {
    const existing = await prisma.nutritionPlan.findUnique({ where: { id } });
    if (!existing) throw notFound('الخطة الغذائية غير موجودة');
    await assertPlanAccess(caller, existing);
    const { meals, ...rest } = input;
    const data: any = { ...rest };
    if (rest.startDate) data.startDate = new Date(rest.startDate);
    if (rest.endDate) data.endDate = new Date(rest.endDate);
    if (meals) {
      await prisma.meal.deleteMany({ where: { planId: id } });
      Object.assign(data, nutritionTotalsOf(meals));
      data.meals = {
        create: normalizeMealsInput(meals),
      };
    }
    const updated = await prisma.nutritionPlan.update({ where: { id }, data, include: nutritionInclude });
    return normalizeNutritionPlan(updated);
  },

  /** Duplicate for another trainee — born DRAFT, same contract as workout. */
  async duplicate(caller: AuthUser, id: string, traineeId: string) {
    const source = await prisma.nutritionPlan.findUnique({ where: { id }, include: nutritionInclude });
    if (!source) throw notFound('الخطة الغذائية غير موجودة');
    await assertPlanAccess(caller, source);
    await assertCanAuthorPlan(caller, traineeId);
    const mealsInput = (source.meals || []).map((m: any) => ({
      name: m.name,
      time: m.time,
      sortOrder: m.sortOrder,
      foods: (m.foods || []).map((f: any) => ({
        name: f.name,
        quantity: f.quantity,
        unit: f.unit,
        calories: f.calories,
        proteinG: f.proteinG,
        carbsG: f.carbsG,
        fatsG: f.fatsG,
      })),
    }));
    const created = await prisma.nutritionPlan.create({
      data: {
        traineeId,
        coachId: source.coachId,
        title: source.title,
        description: source.description,
        pdfUrl: source.pdfUrl,
        status: 'DRAFT',
        meals: { create: normalizeMealsInput(mealsInput) },
      },
      include: nutritionInclude,
    });
    return normalizeNutritionPlan(created);
  },

  async remove(caller: AuthUser, id: string) {
    const existing = await prisma.nutritionPlan.findUnique({ where: { id } });
    if (!existing) throw notFound('الخطة الغذائية غير موجودة');
    await assertPlanAccess(caller, existing);
    await prisma.nutritionPlan.delete({ where: { id } });
    return { deleted: true };
  },
};
