import { Response } from 'express';

export const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ success: true, data });

export const created = (res: Response, data: unknown) => ok(res, data, 201);
