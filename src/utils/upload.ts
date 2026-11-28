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

export const uploadDir = path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '');
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\//.test(file.mimetype) || file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('نوع الملف غير مدعوم'));
  },
});

/** Returns a public URL for an uploaded file: Cloudinary when configured, else local static path. */
export async function storeFile(file: Express.Multer.File, baseUrl: string): Promise<string> {
  if (hasCloudinary) {
    try {
      const res = await cloudinary.uploader.upload(file.path, { folder: 'sass-coach' });
      fs.unlink(file.path, () => undefined);
      return res.secure_url;
    } catch (err) {
      logger.error('Cloudinary upload failed, falling back to local storage', err);
    }
  }
  return `${baseUrl}/uploads/${path.basename(file.path)}`;
}
