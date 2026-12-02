import { Request, Response } from 'express';
import { nutritionPlansService, workoutPlansService } from '../services/plans.service';
import { created, ok } from '../utils/respond';

export const workoutPlansController = {
  list: async (req: Request, res: Response) =>
    ok(res, await workoutPlansService.list(req.user!, req.query.traineeId as string | undefined)),
  getById: async (req: Request, res: Response) => ok(res, await workoutPlansService.getById(req.user!, req.params.id)),
  create: async (req: Request, res: Response) => created(res, await workoutPlansService.create(req.user!, req.body)),
  update: async (req: Request, res: Response) => ok(res, await workoutPlansService.update(req.user!, req.params.id, req.body)),
  duplicate: async (req: Request, res: Response) =>
    created(res, await workoutPlansService.duplicate(req.user!, req.params.id, req.body.traineeId)),
  remove: async (req: Request, res: Response) => ok(res, await workoutPlansService.remove(req.user!, req.params.id)),
};

export const nutritionPlansController = {
  list: async (req: Request, res: Response) =>
    ok(res, await nutritionPlansService.list(req.user!, req.query.traineeId as string | undefined)),
  getById: async (req: Request, res: Response) => ok(res, await nutritionPlansService.getById(req.user!, req.params.id)),
  create: async (req: Request, res: Response) => created(res, await nutritionPlansService.create(req.user!, req.body)),
  update: async (req: Request, res: Response) => ok(res, await nutritionPlansService.update(req.user!, req.params.id, req.body)),
  duplicate: async (req: Request, res: Response) =>
    created(res, await nutritionPlansService.duplicate(req.user!, req.params.id, req.body.traineeId)),
  remove: async (req: Request, res: Response) => ok(res, await nutritionPlansService.remove(req.user!, req.params.id)),
};
