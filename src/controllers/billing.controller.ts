import { Request, Response } from 'express';
import { couponsService, packagesService, paymentsService, subscriptionsService } from '../services/billing.service';
import { created, ok } from '../utils/respond';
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
  cancel: async (req: Request, res: Response) => ok(res, await subscriptionsService.cancel(req.user!, req.params.id)),
};

export const paymentsController = {
  list: async (req: Request, res: Response) =>
    ok(res, await paymentsService.list(req.user!, req.query as unknown as ListQuery)),
  confirm: async (req: Request, res: Response) =>
    ok(res, await paymentsService.confirm(req.user!, req.params.id, req.body)),
};
