import { Request, Response } from 'express';
import { contactService, conversationsService, notificationsService } from '../services/comms.service';
import { created, ok } from '../utils/respond';

export const conversationsController = {
  list: async (req: Request, res: Response) => ok(res, await conversationsService.list(req.user!)),
  create: async (req: Request, res: Response) => created(res, await conversationsService.create(req.user!, req.body)),
  messages: async (req: Request, res: Response) =>
    ok(res, await conversationsService.messages(req.user!, req.params.id)),
  send: async (req: Request, res: Response) =>
    created(res, await conversationsService.send(req.user!, req.params.id, req.body)),
};

export const notificationsController = {
  list: async (req: Request, res: Response) => ok(res, await notificationsService.list(req.user!.id)),
  unreadCount: async (req: Request, res: Response) => ok(res, await notificationsService.unreadCount(req.user!.id)),
  create: async (req: Request, res: Response) => created(res, await notificationsService.create(req.body)),
  broadcast: async (req: Request, res: Response) => created(res, await notificationsService.broadcast(req.body)),
  remove: async (req: Request, res: Response) => ok(res, await notificationsService.remove(req.user!, req.params.id)),
  markRead: async (req: Request, res: Response) =>
    ok(res, await notificationsService.markRead(req.user!.id, req.params.id)),
  markAllRead: async (req: Request, res: Response) => ok(res, await notificationsService.markAllRead(req.user!.id)),
};

export const contactController = {
  create: async (req: Request, res: Response) => created(res, await contactService.create(req.body)),
  list: async (_req: Request, res: Response) => ok(res, await contactService.list()),
  markRead: async (req: Request, res: Response) => ok(res, await contactService.markRead(req.params.id)),
  remove: async (req: Request, res: Response) => ok(res, await contactService.remove(req.params.id)),
};
