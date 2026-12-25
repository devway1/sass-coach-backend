import { z } from 'zod';

export const ROLES = ['SUPER_ADMIN', 'ADMIN', 'COACH', 'TRAINEE'] as const;
export const GENDERS = ['MALE', 'FEMALE'] as const;
export const GOALS = ['MUSCLE_GAIN', 'FAT_LOSS', 'BODY_RECOMPOSITION', 'FITNESS', 'COMPETITION'] as const;
export const ACTIVITY = ['SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE', 'VERY_ACTIVE'] as const;

const optionalNumber = z.coerce.number().optional();
const optionalString = z.string().trim().optional().or(z.literal('').transform(() => undefined));

export const registerSchema = z.object({
  email: z.string().email('بريد إلكتروني غير صحيح'),
  password: z.string().min(8, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل'),
  fullName: z.string().min(2, 'الاسم مطلوب'),
  phone: optionalString,
  // Trainee profile (6-step registration form)
  age: optionalNumber,
  gender: z.enum(GENDERS).optional(),
  country: optionalString,
  city: optionalString,
  currentWeight: optionalNumber,
  targetWeight: optionalNumber,
  height: optionalNumber,
  bodyFatPercentage: optionalNumber,
  goal: z.enum(GOALS).optional(),
  activityLevel: z.enum(ACTIVITY).optional(),
  chronicDiseases: optionalString,
  injuries: optionalString,
  surgeries: optionalString,
  medications: optionalString,
  foodAllergies: optionalString,
  workplace: optionalString,
  sleepHours: optionalNumber,
  mealsPerDay: z.coerce.number().int().optional(),
  waterLiters: optionalNumber,
  stressLevel: optionalString,
  currentlyTraining: z.boolean().optional(),
  trainingYears: optionalNumber,
  trainingLocation: optionalString,
  availableEquipment: z.array(z.string()).optional(),
  packageId: optionalString,
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const verifyEmailSchema = z.object({ token: z.string().min(10) });

export const verifyOtpSchema = z.object({
  userId: z.string().min(1),
  code: z.string().min(4).max(10),
});

export const refreshSchema = z.object({ refreshToken: z.string().optional() }).passthrough();

export const forgotPasswordSchema = z.object({ email: z.string().email() });

export const resetPasswordSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(8),
});

export const notificationPrefsSchema = z.object({
  email: z.boolean().optional(),
  workoutReminders: z.boolean().optional(),
  nutritionReminders: z.boolean().optional(),
  coachMessages: z.boolean().optional(),
  achievements: z.boolean().optional(),
  weeklyReport: z.boolean().optional(),
  offers: z.boolean().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

export const updateMeSchema = z.object({
  fullName: z.string().min(2).optional(),
  phone: optionalString,
  avatarUrl: optionalString,
  // trainee profile fields (optional patch)
  age: optionalNumber,
  gender: z.enum(GENDERS).optional(),
  country: optionalString,
  city: optionalString,
  currentWeight: optionalNumber,
  targetWeight: optionalNumber,
  height: optionalNumber,
  bodyFatPercentage: optionalNumber,
  goal: z.enum(GOALS).optional(),
  activityLevel: z.enum(ACTIVITY).optional(),
  chronicDiseases: optionalString,
  injuries: optionalString,
  surgeries: optionalString,
  medications: optionalString,
  foodAllergies: optionalString,
  workplace: optionalString,
  sleepHours: optionalNumber,
  mealsPerDay: z.coerce.number().int().optional(),
  waterLiters: optionalNumber,
  stressLevel: optionalString,
  currentlyTraining: z.boolean().optional(),
  trainingYears: optionalNumber,
  trainingLocation: optionalString,
  availableEquipment: z.array(z.string()).optional(),
});

export const adminCreateUserSchema = registerSchema.extend({
  role: z.enum(ROLES).default('TRAINEE'),
  coachId: optionalString.nullable(),
  bio: optionalString,
  specializations: z.array(z.string()).optional(),
  certifications: z.array(z.string()).optional(),
  experienceYears: z.coerce.number().int().optional(),
});

export const adminUpdateUserSchema = z.object({
  fullName: z.string().min(2).optional(),
  phone: optionalString,
  role: z.enum(ROLES).optional(),
  isActive: z.boolean().optional(),
  coachId: optionalString.nullable(),
  // Trainee profile fields (incl. lifestyle) — persisted via a profile upsert
  // in usersService.update so the admin clients edit dialog is fully real.
  age: optionalNumber,
  gender: z.enum(GENDERS).optional(),
  country: optionalString,
  city: optionalString,
  currentWeight: optionalNumber,
  targetWeight: optionalNumber,
  height: optionalNumber,
  bodyFatPercentage: optionalNumber,
  goal: z.enum(GOALS).optional(),
  activityLevel: z.enum(ACTIVITY).optional(),
  chronicDiseases: optionalString,
  injuries: optionalString,
  surgeries: optionalString,
  medications: optionalString,
  foodAllergies: optionalString,
  workplace: optionalString,
  sleepHours: optionalNumber,
  mealsPerDay: z.coerce.number().int().optional(),
  waterLiters: optionalNumber,
  stressLevel: optionalString,
  currentlyTraining: z.boolean().optional(),
  trainingYears: optionalNumber,
  trainingLocation: optionalString,
  availableEquipment: z.array(z.string()).optional(),
});

export const coachProfileSchema = z.object({
  bio: optionalString,
  specializations: z.array(z.string()).optional(),
  certifications: z.array(z.string()).optional(),
  experienceYears: z.coerce.number().int().min(0).optional(),
  isAcceptingClients: z.boolean().optional(),
  // «تطوير المكتبة» permission — honoured only on the admin route; the
  // coach self-service route strips it (a coach cannot grant it to himself).
  canDevelopLibrary: z.boolean().optional(),
});

export const assignCoachSchema = z.object({ coachId: z.string().min(1) });
export const assignTraineeSchema = z.object({ traineeId: z.string().min(1) });

export const packageSchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2).optional(),
  description: optionalString,
  price: z.coerce.number().min(0),
  currency: z.string().default('EGP'),
  durationMonths: z.coerce.number().int().min(1).default(1),
  features: z.array(z.string()).default([]),
  isPopular: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().default(0),
});
export const packagePatchSchema = packageSchema.partial();

export const couponSchema = z.object({
  code: z.string().min(3).transform((s) => s.toUpperCase()),
  type: z.enum(['PERCENTAGE', 'FIXED']).default('PERCENTAGE'),
  value: z.coerce.number().min(0),
  maxUses: z.coerce.number().int().min(1).optional(),
  minAmount: optionalNumber,
  isActive: z.boolean().default(true),
  expiresAt: z.string().datetime().optional(),
});
export const couponPatchSchema = couponSchema.partial();
export const validateCouponSchema = z.object({
  code: z.string().min(1),
  amount: z.coerce.number().min(0),
});

export const createSubscriptionSchema = z.object({
  traineeId: z.string().optional(), // defaults to the caller when TRAINEE
  packageId: z.string().min(1),
  coachId: optionalString, // the coach the trainee chose during subscription
  couponCode: optionalString,
  method: z.enum(['VODAFONE_CASH', 'INSTAPAY']).optional(),
});

export const switchSubscriptionSchema = z.object({
  packageId: z.string().min(1).optional(),
  coachId: optionalString.nullable(),
});

// Apply (or clear, with null/empty) a discount coupon on a PENDING
// subscription's payment — the trainee types the code in the payment step.
export const applyCouponSchema = z.object({
  couponCode: optionalString.nullable(),
});

export const confirmPaymentSchema = z.object({
  method: optionalString,
  providerRef: optionalString,
  notes: optionalString,
});

export const rejectPaymentSchema = z.object({
  reason: z.string().trim().min(2, 'سبب الرفض مطلوب'),
});

export const MUSCLE_GROUPS = ['chest', 'back', 'arms', 'legs', 'shoulders', 'abs'] as const;

export const libraryExerciseSchema = z.object({
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
  muscleGroup: z.enum(MUSCLE_GROUPS),
  imageStartUrl: optionalString.nullable(),
  imageEndUrl: optionalString.nullable(),
  videoUrl: optionalString.nullable(),
  wgerId: z.coerce.number().int().optional().nullable(),
  isActive: z.boolean().optional(),
});
export const libraryExercisePatchSchema = libraryExerciseSchema.partial();

export const exerciseSchema = z.object({
  name: z.string().min(1),
  libraryExerciseId: optionalString.nullable(),
  sets: z.coerce.number().int().min(1).default(3),
  reps: z.string().default('10'),
  restSeconds: z.coerce.number().int().min(0).default(60),
  notes: optionalString,
  videoUrl: optionalString,
  imageUrl: optionalString,
  muscleGroups: z.array(z.string()).default([]),
  sortOrder: z.coerce.number().int().default(0),
});

export const workoutDaySchema = z.object({
  dayNumber: z.coerce.number().int().min(1),
  weekNumber: z.coerce.number().int().min(1).default(1),
  name: z.string().min(1),
  focus: optionalString,
  exercises: z.array(exerciseSchema).default([]),
});

export const duplicatePlanSchema = z.object({
  traineeId: z.string().min(1, 'اختر المتدرب'),
});

export const workoutPlanSchema = z.object({
  traineeId: z.string().min(1),
  title: z.string().min(2),
  description: optionalString,
  pdfUrl: optionalString.nullable(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).default('ACTIVE'),
  daysPerWeek: z.coerce.number().int().min(1).max(7).default(4),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  days: z.array(workoutDaySchema).default([]),
});
export const workoutPlanPatchSchema = workoutPlanSchema.partial().omit({ traineeId: true });

export const foodSchema = z.object({
  name: z.string().min(1),
  quantity: z.coerce.number().default(1),
  unit: z.string().default('g'),
  calories: z.coerce.number().int().default(0),
  proteinG: z.coerce.number().default(0),
  carbsG: z.coerce.number().default(0),
  fatsG: z.coerce.number().default(0),
  sortOrder: z.coerce.number().int().default(0),
});

export const mealSchema = z.object({
  name: z.string().min(1),
  time: optionalString,
  calories: z.coerce.number().int().default(0),
  proteinG: z.coerce.number().default(0),
  carbsG: z.coerce.number().default(0),
  fatsG: z.coerce.number().default(0),
  sortOrder: z.coerce.number().int().default(0),
  foods: z.array(foodSchema).default([]),
});

export const nutritionPlanSchema = z.object({
  traineeId: z.string().min(1),
  title: z.string().min(2),
  description: optionalString,
  pdfUrl: optionalString.nullable(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).default('ACTIVE'),
  totalCalories: z.coerce.number().int().default(0),
  proteinG: z.coerce.number().default(0),
  carbsG: z.coerce.number().default(0),
  fatsG: z.coerce.number().default(0),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  meals: z.array(mealSchema).default([]),
});
export const nutritionPlanPatchSchema = nutritionPlanSchema.partial().omit({ traineeId: true });

export const checkInSchema = z.object({
  weekNumber: z.coerce.number().int().min(1).default(1),
  weight: z.coerce.number().positive('الوزن مطلوب'),
  bodyFat: optionalNumber,
  measurements: z
    .object({
      chest: optionalNumber,
      waist: optionalNumber,
      hips: optionalNumber,
      arm: optionalNumber,
      thigh: optionalNumber,
    })
    .optional(),
  notes: optionalString,
});

export const checkInFeedbackSchema = z.object({ coachFeedback: z.string().min(1) });

export const progressPhotoSchema = z.object({
  url: z.string().min(1),
  type: z.enum(['FRONT', 'SIDE', 'SIDE_LEFT', 'SIDE_RIGHT', 'BACK']).default('FRONT'),
  checkInId: optionalString,
  weight: optionalNumber,
  notes: optionalString,
});

export const conversationSchema = z.object({
  traineeId: z.string().optional(),
  coachId: z.string().optional(),
});

export const messageSchema = z.object({
  content: z.string().min(1),
  type: z.enum(['TEXT', 'IMAGE', 'FILE']).default('TEXT'),
  fileUrl: optionalString,
});

export const blogPostSchema = z.object({
  title: z.string().min(3),
  slug: z.string().min(2).optional(),
  excerpt: optionalString,
  content: z.string().min(1),
  category: optionalString,
  tags: z.array(z.string()).default([]),
  coverImage: optionalString,
  isPublished: z.boolean().default(false),
});
export const blogPostPatchSchema = blogPostSchema.partial();

export const successStorySchema = z.object({
  traineeId: optionalString,
  clientName: z.string().min(2),
  beforePhoto: optionalString,
  afterPhoto: optionalString,
  beforeWeight: optionalNumber,
  afterWeight: optionalNumber,
  beforeBodyFat: optionalNumber,
  afterBodyFat: optionalNumber,
  durationWeeks: z.coerce.number().int().optional(),
  story: z.string().min(1),
  goal: optionalString,
  isFeatured: z.boolean().default(false),
  isPublished: z.boolean().default(true),
});
export const successStoryPatchSchema = successStorySchema.partial();

export const achievementSchema = z.object({
  title: z.string().min(2),
  description: optionalString,
  icon: z.string().default('trophy'),
  type: z.string().default('milestone'),
  conditionValue: z.coerce.number().int().default(0),
  points: z.coerce.number().int().default(0),
});
export const achievementPatchSchema = achievementSchema.partial();
export const awardAchievementSchema = z.object({ traineeId: z.string().min(1) });

export const notificationSchema = z.object({
  userId: z.string().min(1),
  title: z.string().min(1),
  message: z.string().min(1),
  type: z.enum(['INFO', 'SUCCESS', 'WARNING', 'ERROR']).default('INFO'),
  category: z
    .enum(['system', 'payment', 'messages', 'achievements', 'campaigns', 'workout', 'nutrition', 'weekly_report'])
    .default('campaigns'),
  actionUrl: optionalString,
});

export const broadcastNotificationSchema = z.object({
  audience: z.enum(['all', 'trainees', 'coaches', 'user']),
  userId: optionalString,
  title: z.string().min(1),
  message: z.string().min(1),
  type: z.enum(['INFO', 'SUCCESS', 'WARNING', 'ERROR']).default('INFO'),
  category: z
    .enum(['system', 'payment', 'messages', 'achievements', 'campaigns', 'workout', 'nutrition', 'weekly_report'])
    .default('campaigns'),
  actionUrl: optionalString,
});

export const contactMessageSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: optionalString,
  subject: z.string().min(2),
  message: z.string().min(5),
});

export const settingsSchema = z.record(z.string(), z.unknown());

export const planChangeRequestCreateSchema = z.object({
  planType: z.enum(['NUTRITION', 'WORKOUT']),
  planId: optionalString,
  message: z.string().trim().min(3, 'اكتب ما تريد تعديله').max(1000),
});

export const planChangeRequestResolveSchema = z.object({
  status: z.enum(['DONE', 'DISMISSED']),
  coachResponse: z.string().trim().max(1000).optional(),
});

export const listQuerySchema = z.object({
  search: z.string().optional(),
  category: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: z.string().optional(),
  status: z.string().optional(),
});

export type ListQuery = z.infer<typeof listQuerySchema>;
