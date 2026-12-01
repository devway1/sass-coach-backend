import { Request, Response } from 'express';
import { libraryService } from '../services/library.service';
import { created, ok } from '../utils/respond';

export const libraryController = {
  list: async (req: Request, res: Response) =>
    ok(res, await libraryService.list(req.user!, req.query as any)),
  create: async (req: Request, res: Response) => created(res, await libraryService.create(req.user!, req.body)),
  update: async (req: Request, res: Response) => ok(res, await libraryService.update(req.user!, req.params.id, req.body)),
  remove: async (req: Request, res: Response) => ok(res, await libraryService.remove(req.user!, req.params.id)),
};
