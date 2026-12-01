import { Request, Response } from 'express';
import { created } from '../utils/respond';
import { storeFile } from '../utils/upload';

/**
 * Generic image upload for staff (admins & coaches) — e.g. blog cover images.
 * The file is stored via storeFile() (Cloudinary when configured, local
 * /uploads otherwise) and only its public URL is returned; the caller saves
 * that URL on the owning record (BlogPost.coverImage, Exercise.imageUrl, ...).
 */
export const uploadsController = {
  image: async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ success: false, error: 'لم يتم رفع أي ملف' });
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const url = await storeFile(req.file, baseUrl);
    return created(res, { url });
  },

  /**
   * Generic authenticated document upload (image or PDF): plan PDFs from
   * coaches, payment proofs, library exercise images. The caller saves the
   * returned URL on the owning record. Purpose-specific endpoints (payment
   * proof, progress photos) keep their own stricter flows; this one exists
   * so plan-PDF upload does not need a staff-only workaround.
   */
  document: async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ success: false, error: 'لم يتم رفع أي ملف' });
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const url = await storeFile(req.file, baseUrl);
    return created(res, { url });
  },
};
