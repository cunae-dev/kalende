import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const IV_BYTES = 12;
const TAG_BYTES = 16;

export function webhookKey(secret: string): Buffer | null {
  return secret.length < 32 ? null : Buffer.from(hkdfSync('sha256', secret, '', 'kalende/webhook/v1', 32));
}

export function sealSecret(key: Buffer, householdId: string, secret: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(householdId));
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

export function openSecret(key: Buffer | null, householdId: string, encrypted: Buffer | null): string | null {
  if (!encrypted) return null;
  if (!key) throw new Error('clé de signature non configurée');
  const decipher = createDecipheriv('aes-256-gcm', key, encrypted.subarray(0, IV_BYTES));
  decipher.setAAD(Buffer.from(householdId));
  decipher.setAuthTag(encrypted.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(encrypted.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
}
