import { Request, Response } from 'express';
import { couponsService, packagesService, paymentsService, subscriptionsService } from '../services/billing.service';
import { created, ok } from '../utils/respond';
import { storeFile } from '../utils/upload';
import { ListQuery } from '../validators/schemas';

export const packagesController = {
  listPublic: async (_req: Request, res: Response) => ok(res, await packagesService.list(true)),
  listAdmin: async (_req: Request, res: Response) => ok(res, await packagesService.list(false)),
  create: async (req: Request, res: Response) => created(res, await packagesService.create(req.body)),
  update: async (req: Request, res: Response) => ok(res, await packagesService.update(req.params.id, req.body)),
  remove: async (req: Request, res: Response) => ok(res, await packagesService.remove(req.params.id)),
};

export const couponsController = {
  list: async (_req: Request, res: Response) => ok(res, await couponsService.list()),
  create: async (req: Request, res: Response) => created(res, await couponsService.create(req.body)),
  update: async (req: Request, res: Response) => ok(res, await couponsService.update(req.params.id, req.body)),
  remove: async (req: Request, res: Response) => ok(res, await couponsService.remove(req.params.id)),
  validate: async (req: Request, res: Response) => ok(res, await couponsService.validate(req.body.code, req.body.amount)),
};

export const subscriptionsController = {
  create: async (req: Request, res: Response) => created(res, await subscriptionsService.create(req.user!, req.body)),
  list: async (req: Request, res: Response) =>
    ok(res, await subscriptionsService.list(req.user!, req.query as unknown as ListQuery)),
  cancel: async (req: Request, res: Response) => ok(res, await subscriptionsService.cancel(req.user!, req.params.id, req.body)),
  switchPlan: async (req: Request, res: Response) =>
    ok(res, await subscriptionsService.switchPlan(req.user!, req.params.id, req.body)),
  applyCoupon: async (req: Request, res: Response) =>
    ok(res, await subscriptionsService.applyCoupon(req.user!, req.params.id, req.body)),
};

export const paymentsController = {
  list: async (req: Request, res: Response) =>
    ok(res, await paymentsService.list(req.user!, req.query as unknown as ListQuery)),
  confirm: async (req: Request, res: Response) =>
    ok(res, await paymentsService.confirm(req.user!, req.params.id, req.body)),
  reject: async (req: Request, res: Response) =>
    ok(res, await paymentsService.reject(req.user!, req.params.id, req.body.reason)),
  uploadProof: async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ success: false, error: 'لم يتم رفع أي ملف' });
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const url = await storeFile(req.file, baseUrl);
    return ok(res, await paymentsService.uploadProof(req.user!, req.params.id, url, req.body?.method));
  },
};
