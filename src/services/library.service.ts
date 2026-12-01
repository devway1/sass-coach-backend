import { prisma } from '../config/prisma';
import { forbidden, notFound } from '../utils/errors';
import { AuthUser } from '../utils/types';
import { isAdmin } from '../utils/helpers';

/**
 * The single-reference exercise library (spec item 18), imported from wger.
 * Read: any authenticated user. Write: the owner (admin) — or a coach the
 * owner granted the revocable «تطوير المكتبة» permission
 * (CoachProfile.canDevelopLibrary). No per-coach copies exist by design.
 */
export async function canDevelopLibrary(caller: AuthUser): Promise<boolean> {
  if (isAdmin(caller)) return true;
  if (caller.role !== 'COACH') return false;
  const profile = await prisma.coachProfile.findUnique({ where: { userId: caller.id } });
  return !!profile?.canDevelopLibrary;
}

async function assertCanDevelop(caller: AuthUser) {
  if (!(await canDevelopLibrary(caller))) {
    throw forbidden('تطوير المكتبة متاح للإدارة أو للمدربين الممنوحين صلاحية «تطوير المكتبة» فقط');
  }
}

export const libraryService = {
  async list(caller: AuthUser, query: { search?: string; muscleGroup?: string; all?: string }) {
    const manager = await canDevelopLibrary(caller);
    const where: any = {};
    if (!manager || query.all !== '1') where.isActive = true;
    if (query.muscleGroup) where.muscleGroup = query.muscleGroup;
    // Search is filtered in JS: Prisma's `mode: 'insensitive'` is unsupported
    // on the SQLite mirror, and the library is small (≤ ~1k rows).
    const rows = await prisma.libraryExercise.findMany({
      where,
      orderBy: [{ muscleGroup: 'asc' }, { nameEn: 'asc' }],
      take: 2000,
    });
    const q = (query.search || '').trim().toLowerCase();
    const items = (q
      ? rows.filter(
          (r) => r.nameAr.toLowerCase().includes(q) || r.nameEn.toLowerCase().includes(q)
        )
      : rows
    ).slice(0, 500);
    return { items, canManage: manager, total: items.length };
  },

  async create(caller: AuthUser, input: any) {
    await assertCanDevelop(caller);
    return prisma.libraryExercise.create({ data: input });
  },

  async update(caller: AuthUser, id: string, input: any) {
    await assertCanDevelop(caller);
    const existing = await prisma.libraryExercise.findUnique({ where: { id } });
    if (!existing) throw notFound('التمرين غير موجود');
    return prisma.libraryExercise.update({ where: { id }, data: input });
  },

  async remove(caller: AuthUser, id: string) {
    await assertCanDevelop(caller);
    const existing = await prisma.libraryExercise.findUnique({ where: { id } });
    if (!existing) throw notFound('التمرين غير موجود');
    // Soft-delete: plan exercises keep their copied name/image; the library
    // entry simply leaves the picker.
    await prisma.libraryExercise.update({ where: { id }, data: { isActive: false } });
    return { deleted: true };
  },
};
