/**
 * Role is defined locally (not imported from @prisma/client) so the same code
 * compiles against both the PostgreSQL client (real enums) and the SQLite
 * smoke-test client (enums mirrored as strings).
 */
export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'COACH' | 'TRAINEE';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const ADMIN_ROLES: Role[] = ['SUPER_ADMIN', 'ADMIN'];
export const STAFF_ROLES: Role[] = ['SUPER_ADMIN', 'ADMIN', 'COACH'];
