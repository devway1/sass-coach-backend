import { Router } from 'express';
import { couponsController, packagesController, paymentsController, subscriptionsController } from '../controllers/billing.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { asyncHandler } from '../middlewares/error';
import { validate } from '../middlewares/validate';
import { ADMIN_ROLES } from '../utils/types';
import {
  confirmPaymentSchema,
  couponPatchSchema,
  couponSchema,
  createSubscriptionSchema,
  listQuerySchema,
  packagePatchSchema,
  packageSchema,
  validateCouponSchema,
} from '../validators/schemas';

const router = Router();

// Packages
router.get('/packages', asyncHandler(packagesController.listPublic));
router.get('/packages/all', authenticate, authorize(...ADMIN_ROLES), asyncHandler(packagesController.listAdmin));
router.post('/packages', authenticate, authorize(...ADMIN_ROLES), validate(packageSchema), asyncHandler(packagesController.create));
router.patch('/packages/:id', authenticate, authorize(...ADMIN_ROLES), validate(packagePatchSchema), asyncHandler(packagesController.update));
router.delete('/packages/:id', authenticate, authorize(...ADMIN_ROLES), asyncHandler(packagesController.remove));

// Coupons
router.get('/coupons', authenticate, authorize(...ADMIN_ROLES), asyncHandler(couponsController.list));
router.post('/coupons', authenticate, authorize(...ADMIN_ROLES), validate(couponSchema), asyncHandler(couponsController.create));
router.patch('/coupons/:id', authenticate, authorize(...ADMIN_ROLES), validate(couponPatchSchema), asyncHandler(couponsController.update));
router.delete('/coupons/:id', authenticate, authorize(...ADMIN_ROLES), asyncHandler(couponsController.remove));
router.post('/coupons/validate', authenticate, validate(validateCouponSchema), asyncHandler(couponsController.validate));

// Subscriptions — creation only ever produces PENDING payments.
router.post('/subscriptions', authenticate, validate(createSubscriptionSchema), asyncHandler(subscriptionsController.create));
router.get('/subscriptions', authenticate, validate(listQuerySchema, 'query'), asyncHandler(subscriptionsController.list));
router.post('/subscriptions/:id/cancel', authenticate, asyncHandler(subscriptionsController.cancel));

// Payments
router.get('/payments', authenticate, validate(listQuerySchema, 'query'), asyncHandler(paymentsController.list));
router.post('/payments/:id/confirm', authenticate, authorize(...ADMIN_ROLES), validate(confirmPaymentSchema), asyncHandler(paymentsController.confirm));

export default router;
