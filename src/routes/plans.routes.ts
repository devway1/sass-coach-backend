import { Router } from 'express';
import { nutritionPlansController, workoutPlansController } from '../controllers/plans.controller';
import { checkInsController, progressPhotosController } from '../controllers/progress.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { asyncHandler } from '../middlewares/error';
import { validate } from '../middlewares/validate';
import { upload } from '../utils/upload';
import { STAFF_ROLES } from '../utils/types';
import {
  checkInFeedbackSchema,
  duplicatePlanSchema,
  checkInSchema,
  nutritionPlanPatchSchema,
  nutritionPlanSchema,
  progressPhotoSchema,
  workoutPlanPatchSchema,
  workoutPlanSchema,
} from '../validators/schemas';

const router = Router();

// Workout plans
router.get('/workout-plans', authenticate, asyncHandler(workoutPlansController.list));
router.get('/workout-plans/:id', authenticate, asyncHandler(workoutPlansController.getById));
router.post('/workout-plans', authenticate, authorize(...STAFF_ROLES), validate(workoutPlanSchema), asyncHandler(workoutPlansController.create));
router.patch('/workout-plans/:id', authenticate, authorize(...STAFF_ROLES), validate(workoutPlanPatchSchema), asyncHandler(workoutPlansController.update));
router.post('/workout-plans/:id/duplicate', authenticate, authorize(...STAFF_ROLES), validate(duplicatePlanSchema), asyncHandler(workoutPlansController.duplicate));
router.delete('/workout-plans/:id', authenticate, authorize(...STAFF_ROLES), asyncHandler(workoutPlansController.remove));

// Nutrition plans
router.get('/nutrition-plans', authenticate, asyncHandler(nutritionPlansController.list));
router.get('/nutrition-plans/:id', authenticate, asyncHandler(nutritionPlansController.getById));
router.post('/nutrition-plans', authenticate, authorize(...STAFF_ROLES), validate(nutritionPlanSchema), asyncHandler(nutritionPlansController.create));
router.patch('/nutrition-plans/:id', authenticate, authorize(...STAFF_ROLES), validate(nutritionPlanPatchSchema), asyncHandler(nutritionPlansController.update));
router.post('/nutrition-plans/:id/duplicate', authenticate, authorize(...STAFF_ROLES), validate(duplicatePlanSchema), asyncHandler(nutritionPlansController.duplicate));
router.delete('/nutrition-plans/:id', authenticate, authorize(...STAFF_ROLES), asyncHandler(nutritionPlansController.remove));

// Check-ins
router.get('/check-ins/eligibility', authenticate, authorize('TRAINEE'), asyncHandler(checkInsController.eligibility));
router.get('/check-ins', authenticate, asyncHandler(checkInsController.list));
router.post('/check-ins', authenticate, authorize('TRAINEE'), validate(checkInSchema), asyncHandler(checkInsController.create));
router.post('/check-ins/:id/feedback', authenticate, authorize(...STAFF_ROLES), validate(checkInFeedbackSchema), asyncHandler(checkInsController.feedback));
router.delete('/check-ins/:id', authenticate, asyncHandler(checkInsController.remove));

// Progress photos
router.get('/progress-photos', authenticate, asyncHandler(progressPhotosController.list));
router.post('/progress-photos', authenticate, authorize('TRAINEE'), validate(progressPhotoSchema), asyncHandler(progressPhotosController.create));
router.post('/progress-photos/upload', authenticate, authorize('TRAINEE'), upload.single('photo'), asyncHandler(progressPhotosController.upload));
router.delete('/progress-photos/:id', authenticate, asyncHandler(progressPhotosController.remove));

export default router;
