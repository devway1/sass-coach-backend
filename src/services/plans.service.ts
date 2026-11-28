import { prisma } from '../config/prisma';
import { notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { assertCanAuthorPlan, assertTraineeAccess, isAdmin } from '../utils/helpers';

const workoutInclude = {
  days: {
    orderBy: [{ weekNumber: 'asc' as const }, { dayNumber: 'asc' as const }],
    include: { exercises: { orderBy: { sortOrder: 'asc' as const } } },
  },
  trainee: { select: { id: true, fullName: true, email: true } },
  coach: { select: { id: true, fullName: true, email: true } },
};

const nutritionInclude = {
  meals: {
    orderBy: { sortOrder: 'asc' as const },
    include: { foods: true },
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

export const workoutPlansService = {
  async list(caller: AuthUser, traineeId?: string) {
    const where: any = {};
    if (caller.role === 'TRAINEE') where.traineeId = caller.id;
    else if (caller.role === 'COACH' && !traineeId) where.coachId = caller.id;
    if (traineeId) {
      await assertTraineeAccess(caller, traineeId);
      where.traineeId = traineeId;
    }
    return prisma.workoutPlan.findMany({ where, include: workoutInclude, orderBy: { createdAt: 'desc' } });
  },

  async getById(caller: AuthUser, id: string) {
    const plan = await prisma.workoutPlan.findUnique({ where: { id }, include: workoutInclude });
    if (!plan) throw notFound('الخطة التدريبية غير موجودة');
    await assertPlanAccess(caller, plan);
    return plan;
  },

  async create(caller: AuthUser, input: any) {
    await assertCanAuthorPlan(caller, input.traineeId);
    const { days, ...rest } = input;
    return prisma.workoutPlan.create({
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
    return prisma.workoutPlan.update({ where: { id }, data, include: workoutInclude });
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
    if (caller.role === 'TRAINEE') where.traineeId = caller.id;
    else if (caller.role === 'COACH' && !traineeId) where.coachId = caller.id;
    if (traineeId) {
      await assertTraineeAccess(caller, traineeId);
      where.traineeId = traineeId;
    }
    return prisma.nutritionPlan.findMany({ where, include: nutritionInclude, orderBy: { createdAt: 'desc' } });
  },

  async getById(caller: AuthUser, id: string) {
    const plan = await prisma.nutritionPlan.findUnique({ where: { id }, include: nutritionInclude });
    if (!plan) throw notFound('الخطة الغذائية غير موجودة');
    await assertPlanAccess(caller, plan);
    return plan;
  },

  async create(caller: AuthUser, input: any) {
    await assertCanAuthorPlan(caller, input.traineeId);
    const { meals, ...rest } = input;
    return prisma.nutritionPlan.create({
      data: {
        ...rest,
        coachId: caller.role === 'COACH' ? caller.id : input.coachId || caller.id,
        startDate: rest.startDate ? new Date(rest.startDate) : undefined,
        endDate: rest.endDate ? new Date(rest.endDate) : undefined,
        meals: {
          create: (meals || []).map((m: any) => {
            const { foods, ...meal } = m;
            return { ...meal, foods: { create: foods || [] } };
          }),
        },
      },
      include: nutritionInclude,
    });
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
      data.meals = {
        create: meals.map((m: any) => {
          const { foods, ...meal } = m;
          return { ...meal, foods: { create: foods || [] } };
        }),
      };
    }
    return prisma.nutritionPlan.update({ where: { id }, data, include: nutritionInclude });
  },

  async remove(caller: AuthUser, id: string) {
    const existing = await prisma.nutritionPlan.findUnique({ where: { id } });
    if (!existing) throw notFound('الخطة الغذائية غير موجودة');
    await assertPlanAccess(caller, existing);
    await prisma.nutritionPlan.delete({ where: { id } });
    return { deleted: true };
  },
};
