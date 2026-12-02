import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { config, hasCloudinary } from '../config/env';
import { logger } from './logger';

if (hasCloudinary) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
  });
}

// On serverless (Vercel) the project filesystem is read-only — only /tmp is
// writable, and the directory must be created lazily (never at import time,
// which crashes the function on cold start). Locally, use server/uploads.
const isServerless = !!process.env.VERCEL;
export const uploadDir = isServerless
  ? path.join('/tmp', 'sass-coach-uploads')
  : path.join(__dirname, '..', '..', 'uploads');

export function ensureUploadDir(): void {
  try {
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
  } catch {
    // Non-fatal: Cloudinary path does not need the local dir; local storeFile
    // will surface a real error only if a local upload is actually attempted.
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadDir();
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '');
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  },
});

import { AppError } from './errors';

export const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\//.test(file.mimetype) || file.mimetype === 'application/pdf') cb(null, true);
    else cb(new AppError(400, 'نوع الملف غير مدعوم — الصور و PDF فقط', 'VALIDATION_ERROR'));
  },
});

/** Returns a public URL for an uploaded file: Cloudinary when configured, else local static path. */
export async function storeFile(file: Express.Multer.File, baseUrl: string): Promise<string> {
  if (hasCloudinary) {
    try {
      // PDFs MUST be stored as resource_type 'raw': Cloudinary blocks PDF
      // delivery through the image pipeline by default (HTTP 401 "deny or
      // ACL failure"), which made coach-uploaded plan PDFs unviewable.
      // Raw delivery serves them publicly as application/pdf — they render
      // inline in the trainee's viewer AND download. Images keep 'image'.
      const res = await cloudinary.uploader.upload(file.path, {
        folder: 'sass-coach',
        resource_type: file.mimetype === 'application/pdf' ? 'raw' : 'image',
      });
      fs.unlink(file.path, () => undefined);
      return res.secure_url;
    } catch (err) {
      logger.error('Cloudinary upload failed, falling back to local storage', err);
    }
  }
  return `${baseUrl}/uploads/${path.basename(file.path)}`;
}
