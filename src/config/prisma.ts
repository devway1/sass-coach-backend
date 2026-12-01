import { PrismaClient } from '@prisma/client';
import crypto from 'crypto';
import { config } from './env';

const basePrisma = new PrismaClient();

/**
 * «تشفير البيانات» (admin security tab → dataEncryption setting): while ON,
 * the trainee health free-text fields are stored AES-256-GCM-encrypted in
 * the database and decrypted transparently on every read. Values written
 * while the setting is OFF stay plaintext; reads only decrypt values that
 * carry the enc:v1: prefix, so toggling never corrupts existing data.
 */
const ENC_FIELDS = ['chronicDiseases', 'injuries', 'surgeries', 'medications', 'foodAllergies'] as const;
const ENC_PREFIX = 'enc:v1:';
const encKey = crypto
  .createHash('sha256')
  .update(process.env.DATA_ENCRYPTION_KEY || config.jwt.accessSecret)
  .digest();

function encryptValue(plain: string): string {
  if (plain.startsWith(ENC_PREFIX)) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${body.toString('base64')}`;
}

function decryptValue(value: string): string {
  if (!value.startsWith(ENC_PREFIX)) return value;
  try {
    const [ivB64, tagB64, bodyB64] = value.slice(ENC_PREFIX.length).split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(bodyB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return value; // unreadable ciphertext is returned as-is rather than crashing the request
  }
}

// The flag lives in PlatformSetting; read it through the BASE client (the
// extended one would recurse) with a short cache.
let encFlagCache: { value: boolean; expiresAt: number } = { value: false, expiresAt: 0 };
async function encryptionEnabled(): Promise<boolean> {
  if (encFlagCache.expiresAt > Date.now()) return encFlagCache.value;
  try {
    const row = await basePrisma.platformSetting.findUnique({ where: { key: 'dataEncryption' } });
    encFlagCache = { value: row?.value === true || row?.value === 'true', expiresAt: Date.now() + 15_000 };
  } catch {
    encFlagCache = { value: false, expiresAt: Date.now() + 15_000 };
  }
  return encFlagCache.value;
}

function encryptDataObject(data: any) {
  if (!data || typeof data !== 'object') return;
  for (const f of ENC_FIELDS) {
    if (typeof data[f] === 'string' && data[f]) data[f] = encryptValue(data[f]);
  }
}

function decryptRow(row: any) {
  if (!row || typeof row !== 'object') return;
  for (const f of ENC_FIELDS) {
    if (typeof row[f] === 'string') row[f] = decryptValue(row[f]);
  }
  if (row.traineeProfile) decryptRow(row.traineeProfile);
}

const extended = basePrisma.$extends({
  query: {
    traineeProfile: {
      async $allOperations({ operation, args, query }: any) {
        if (await encryptionEnabled()) {
          const a = args || {};
          if (a.data) {
            if (Array.isArray(a.data)) a.data.forEach(encryptDataObject);
            else encryptDataObject(a.data);
          }
          if (operation === 'upsert') {
            encryptDataObject(a.create);
            encryptDataObject(a.update);
          }
        }
        const result: any = await query(args);
        if (Array.isArray(result)) result.forEach(decryptRow);
        else decryptRow(result);
        return result;
      },
    },
    // Nested profile writes (register / admin create) and included-profile
    // reads travel through the user model — cover them here too.
    user: {
      async $allOperations({ args, query }: any) {
        if (await encryptionEnabled()) {
          const nested = (args as any)?.data?.traineeProfile;
          if (nested) {
            encryptDataObject(nested.create);
            encryptDataObject(nested.update);
            if (nested.upsert) {
              encryptDataObject(nested.upsert.create);
              encryptDataObject(nested.upsert.update);
            }
          }
        }
        const result: any = await query(args);
        if (Array.isArray(result)) result.forEach(decryptRow);
        else decryptRow(result);
        return result;
      },
    },
  },
});

export const prisma = extended as unknown as PrismaClient;
export { basePrisma };
