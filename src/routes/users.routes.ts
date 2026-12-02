import { Router } from 'express';
import { coachesController, traineesController, usersController } from '../controllers/users.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { asyncHandler } from '../middlewares/error';
import { validate } from '../middlewares/validate';
import { ADMIN_ROLES, STAFF_ROLES } from '../utils/types';
import {
  adminCreateUserSchema,
  adminUpdateUserSchema,
  assignTraineeSchema,
  coachProfileSchema,
  listQuerySchema,
} from '../validators/schemas';

const router = Router();

// ---- Users (admin) ----
router.get('/users', authenticate, authorize(...ADMIN_ROLES), validate(listQuerySchema, 'query'), asyncHandler(usersController.list));
router.post('/users', authenticate, authorize(...ADMIN_ROLES), validate(adminCreateUserSchema), asyncHandler(usersController.create));
router.get('/users/:id', authenticate, asyncHandler(usersController.getById));
router.patch('/users/:id', authenticate, authorize(...ADMIN_ROLES), validate(adminUpdateUserSchema), asyncHandler(usersController.update));
router.delete('/users/:id', authenticate, authorize('SUPER_ADMIN', 'ADMIN'), asyncHandler(usersController.remove));

// ---- Coaches ----
router.get('/coaches', asyncHandler(coachesController.listPublic));
router.get('/coaches/:id/public', asyncHandler(coachesController.getPublic));
router.get('/coaches/:id/stories', asyncHandler(coachesController.publicStories));
router.get('/coaches/me/trainees', authenticate, authorize('COACH'), asyncHandler(coachesController.myTrainees));
router.get('/coaches/me/trainees/:id', authenticate, authorize('COACH'), asyncHandler(coachesController.myTraineeDetail));
router.patch('/coaches/me/profile', authenticate, authorize('COACH'), validate(coachProfileSchema), asyncHandler(coachesController.updateMyProfile));
router.post('/coaches/me/assign', authenticate, authorize('COACH'), validate(assignTraineeSchema), asyncHandler(coachesController.assignToMe));
router.get('/coaches/:id/trainees', authenticate, authorize(...ADMIN_ROLES), asyncHandler(coachesController.traineesOf));
router.patch('/coaches/:id/profile', authenticate, authorize(...ADMIN_ROLES), validate(coachProfileSchema), asyncHandler(coachesController.updateProfile));
router.post('/coaches/:id/assign', authenticate, authorize(...STAFF_ROLES), validate(assignTraineeSchema), asyncHandler(coachesController.assignTrainee));

// ---- Trainees ----
router.get('/trainees/me/completeness', authenticate, authorize('TRAINEE'), asyncHandler(traineesController.myCompleteness));
router.patch('/trainees/me/pledge', authenticate, authorize('TRAINEE'), asyncHandler(traineesController.pledge));
router.get('/trainees/me/progress', authenticate, authorize('TRAINEE'), asyncHandler(traineesController.myProgress));
router.get('/trainees/:id/progress', authenticate, authorize(...STAFF_ROLES, 'TRAINEE'), asyncHandler(traineesController.progress));

export default router;
