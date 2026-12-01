import { Request, Response } from 'express';
import { achievementsService, adminService, blogService, platformStatsService, settingsService, storiesService } from '../services/content.service';
import { created, ok } from '../utils/respond';
import { ListQuery } from '../validators/schemas';

export const blogController = {
  listPublic: async (req: Request, res: Response) =>
    ok(res, await blogService.listPublic(req.query as unknown as ListQuery)),
  listAdmin: async (req: Request, res: Response) =>
    ok(res, await blogService.listAdmin(req.query as unknown as ListQuery)),
  getBySlug: async (req: Request, res: Response) =>
    ok(res, await blogService.getBySlug(req.params.slug, (req as any).user ?? null)),
  create: async (req: Request, res: Response) => created(res, await blogService.create(req.user!.id, req.body)),
  update: async (req: Request, res: Response) => ok(res, await blogService.update(req.params.id, req.body)),
  remove: async (req: Request, res: Response) => ok(res, await blogService.remove(req.params.id)),
};

export const storiesController = {
  listPublic: async (_req: Request, res: Response) => ok(res, await storiesService.listPublic()),
  listAdmin: async (_req: Request, res: Response) => ok(res, await storiesService.listAdmin()),
  create: async (req: Request, res: Response) => created(res, await storiesService.create(req.body)),
  update: async (req: Request, res: Response) => ok(res, await storiesService.update(req.params.id, req.body)),
  remove: async (req: Request, res: Response) => ok(res, await storiesService.remove(req.params.id)),
};

export const achievementsController = {
  list: async (_req: Request, res: Response) => ok(res, await achievementsService.list()),
  create: async (req: Request, res: Response) => created(res, await achievementsService.create(req.body)),
  update: async (req: Request, res: Response) => ok(res, await achievementsService.update(req.params.id, req.body)),
  remove: async (req: Request, res: Response) => ok(res, await achievementsService.remove(req.params.id)),
  mine: async (req: Request, res: Response) => ok(res, await achievementsService.myAchievements(req.user!.id)),
  award: async (req: Request, res: Response) =>
    created(res, await achievementsService.award(req.body.traineeId, req.params.id)),
  forTrainee: async (req: Request, res: Response) =>
    ok(res, await achievementsService.forTrainee(req.params.traineeId)),
};

export const settingsController = {
  getAll: async (_req: Request, res: Response) => ok(res, await settingsService.getAll()),
  getPublic: async (_req: Request, res: Response) => ok(res, await settingsService.getPublic()),
  get: async (req: Request, res: Response) => ok(res, await settingsService.get(req.params.key)),
  setMany: async (req: Request, res: Response) => ok(res, await settingsService.setMany(req.body)),
};

export const platformController = {
  publicStats: async (_req: Request, res: Response) => ok(res, await platformStatsService.publicStats()),
};

export const adminController = {
  stats: async (_req: Request, res: Response) => ok(res, await adminService.stats()),
  coachAnalytics: async (req: Request, res: Response) => ok(res, await adminService.coachAnalytics(req.user!)),
  coachRevenue: async (req: Request, res: Response) => ok(res, await adminService.coachRevenue(req.user!)),
  coachesPerformance: async (_req: Request, res: Response) => ok(res, await adminService.coachesPerformance()),
};
