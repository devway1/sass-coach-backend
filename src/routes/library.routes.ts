import { Router } from 'express';
import { libraryController } from '../controllers/library.controller';
import { authenticate } from '../middlewares/auth';
import { asyncHandler } from '../middlewares/error';
import { validate } from '../middlewares/validate';
import { libraryExercisePatchSchema, libraryExerciseSchema } from '../validators/schemas';

const router = Router();

// Exercise library — read for any authenticated user; writes are gated in
// the service (admin, or coach with the «تطوير المكتبة» permission).
router.get('/exercises-library', authenticate, asyncHandler(libraryController.list));
router.post('/exercises-library', authenticate, validate(libraryExerciseSchema), asyncHandler(libraryController.create));
router.patch('/exercises-library/:id', authenticate, validate(libraryExercisePatchSchema), asyncHandler(libraryController.update));
router.delete('/exercises-library/:id', authenticate, asyncHandler(libraryController.remove));

export default router;
