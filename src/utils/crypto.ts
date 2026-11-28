import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/env';

export const hashPassword = (plain: string) => bcrypt.hash(plain, 12);
export const comparePassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');

export interface AccessTokenPayload {
  sub: string;
  role: string;
  email: string;
}

export const signAccessToken = (payload: AccessTokenPayload) =>
  jwt.sign(payload, config.jwt.accessSecret, { expiresIn: config.jwt.accessExpiresIn as any });

export const verifyAccessToken = (token: string): AccessTokenPayload =>
  jwt.verify(token, config.jwt.accessSecret) as AccessTokenPayload;

export const signRefreshToken = (payload: { sub: string; jti: string }) =>
  jwt.sign(payload, config.jwt.refreshSecret, { expiresIn: `${config.jwt.refreshDays}d` });

export const verifyRefreshToken = (token: string): { sub: string; jti: string } =>
  jwt.verify(token, config.jwt.refreshSecret) as { sub: string; jti: string };
