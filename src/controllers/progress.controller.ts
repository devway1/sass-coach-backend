import { Request, Response } from 'express';
import { checkInsService, progressPhotosService } from '../services/progress.service';
import { created, ok } from '../utils/respond';
import { storeFile } from '../utils/upload';
import { progressPhotosService as photos } from '../services/progress.service';

export const checkInsController = {
  eligibility: async (req: Request, res: Response) => ok(res, await checkInsService.eligibility(req.user!)),
  list: async (req: Request, res: Response) =>
    ok(res, await checkInsService.list(req.user!, req.query.traineeId as string | undefined)),
  create: async (req: Request, res: Response) => created(res, await checkInsService.create(req.user!, req.body)),
  feedback: async (req: Request, res: Response) =>
    ok(res, await checkInsService.feedback(req.user!, req.params.id, req.body.coachFeedback)),
  remove: async (req: Request, res: Response) => ok(res, await checkInsService.remove(req.user!, req.params.id)),
};

export const progressPhotosController = {
  list: async (req: Request, res: Response) =>
    ok(res, await progressPhotosService.list(req.user!, req.query.traineeId as string | undefined)),
  create: async (req: Request, res: Response) => created(res, await progressPhotosService.create(req.user!, req.body)),
  upload: async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ success: false, error: 'لم يتم رفع أي ملف' });
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const url = await storeFile(req.file, baseUrl);
    const photo = await photos.create(req.user!, {
      url,
      type: (req.body.type as string) || 'FRONT',
      checkInId: req.body.checkInId,
      weight: req.body.weight ? Number(req.body.weight) : undefined,
      notes: req.body.notes,
    });
    return created(res, photo);
  },
  remove: async (req: Request, res: Response) => ok(res, await progressPhotosService.remove(req.user!, req.params.id)),
};
