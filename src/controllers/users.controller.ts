import { Request, Response } from 'express';
import { coachesService, traineesService, usersService } from '../services/users.service';
import { profileService } from '../services/profile.service';
import { created, ok } from '../utils/respond';
import { ListQuery } from '../validators/schemas';

export const usersController = {
  list: async (req: Request, res: Response) => ok(res, await usersService.list(req.query as unknown as ListQuery)),
  getById: async (req: Request, res: Response) => ok(res, await usersService.getById(req.user!, req.params.id)),
  create: async (req: Request, res: Response) => created(res, await usersService.create(req.body, req.user ?? null)),
  update: async (req: Request, res: Response) => ok(res, await usersService.update(req.user!, req.params.id, req.body)),
  remove: async (req: Request, res: Response) => ok(res, await usersService.remove(req.user!, req.params.id)),
};

export const coachesController = {
  listPublic: async (_req: Request, res: Response) => ok(res, await coachesService.listPublic()),
  getPublic: async (req: Request, res: Response) => ok(res, await coachesService.getPublicById(req.params.id)),
  publicStories: async (req: Request, res: Response) => ok(res, await coachesService.publicStories(req.params.id)),
  updateMyProfile: async (req: Request, res: Response) => {
    // A coach must never grant himself the «تطوير المكتبة» permission.
    const { canDevelopLibrary: _stripped, ...safe } = req.body || {};
    return ok(res, await coachesService.updateProfile(req.user!.id, safe));
  },
  updateProfile: async (req: Request, res: Response) =>
    ok(res, await coachesService.updateProfile(req.params.id, req.body)),
  myTrainees: async (req: Request, res: Response) => ok(res, await coachesService.myTrainees(req.user!.id)),
  myTraineeDetail: async (req: Request, res: Response) => ok(res, await coachesService.myTraineeDetail(req.user!.id, req.params.id)),
  traineesOf: async (req: Request, res: Response) => ok(res, await coachesService.myTrainees(req.params.id)),
  assignTrainee: async (req: Request, res: Response) =>
    ok(res, await coachesService.assignTrainee(req.params.id, req.body.traineeId)),
  assignToMe: async (req: Request, res: Response) =>
    ok(res, await coachesService.assignToMe(req.user!, req.body.traineeId)),
};

export const traineesController = {
  progress: async (req: Request, res: Response) =>
    ok(res, await traineesService.progress(req.user!, req.params.id)),
  myProgress: async (req: Request, res: Response) =>
    ok(res, await traineesService.progress(req.user!, req.user!.id)),
  myCompleteness: async (req: Request, res: Response) =>
    ok(res, await profileService.myCompleteness(req.user!.id)),
  pledge: async (req: Request, res: Response) => ok(res, await profileService.pledge(req.user!.id)),
};
