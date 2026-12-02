import { Router } from 'express';
import { planChangeRequestsController } from '../controllers/plan-changes.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { asyncHandler } from '../middlewares/error';
import { validate } from '../middlewares/validate';
import {
  planChangeRequestCreateSchema,
  planChangeRequestResolveSchema,
} from '../validators/schemas';

const router = Router();

// Plan change requests («طلب تعديل») — trainee asks, his coach resolves.
router.post(
  '/plan-change-requests',
  authenticate,
  authorize('TRAINEE'),
  validate(planChangeRequestCreateSchema),
  asyncHandler(planChangeRequestsController.create)
);
router.get(
  '/plan-change-requests/mine',
  authenticate,
  authorize('TRAINEE'),
  asyncHandler(planChangeRequestsController.mine)
);
router.get(
  '/plan-change-requests',
  authenticate,
  authorize('COACH'),
  asyncHandler(planChangeRequestsController.list)
);
router.patch(
  '/plan-change-requests/:id',
  authenticate,
  authorize('COACH'),
  validate(planChangeRequestResolveSchema),
  asyncHandler(planChangeRequestsController.resolve)
);
router.delete(
  '/plan-change-requests/:id',
  authenticate,
  authorize('TRAINEE'),
  asyncHandler(planChangeRequestsController.cancel)
);

export default router;
