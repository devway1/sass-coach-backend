import { Request, Response } from 'express';
import { planChangeRequestsService } from '../services/plan-changes.service';
import { created, ok } from '../utils/respond';

export const planChangeRequestsController = {
  create: async (req: Request, res: Response) =>
    created(res, await planChangeRequestsService.create(req.user!, req.body)),
  mine: async (req: Request, res: Response) =>
    ok(res, await planChangeRequestsService.listMine(req.user!)),
  list: async (req: Request, res: Response) =>
    ok(
      res,
      await planChangeRequestsService.listForCoach(req.user!, {
        traineeId: req.query.traineeId as string | undefined,
        status: req.query.status as string | undefined,
      })
    ),
  resolve: async (req: Request, res: Response) =>
    ok(res, await planChangeRequestsService.resolve(req.user!, req.params.id, req.body)),
  cancel: async (req: Request, res: Response) =>
    ok(res, await planChangeRequestsService.cancel(req.user!, req.params.id)),
};
