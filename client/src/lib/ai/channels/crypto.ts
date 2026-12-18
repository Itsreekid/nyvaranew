/**
 * Page access tokens are stored encrypted (AES-256-GCM). The key comes from
 * AI_TOKEN_ENCRYPTION_KEY (any long random string; it is hashed to 32 bytes).
 * Without the key no Meta account can be connected.
 */
import crypto from 'node:crypto';

const key = () => {
  const raw = process.env.AI_TOKEN_ENCRYPTION_KEY ?? '';
  if (raw.trim().length < 16) throw new Error('AI_TOKEN_ENCRYPTION_KEY is not set (16+ characters).');
  return crypto.createHash('sha256').update(raw.trim()).digest();
};

export const encryptionConfigured = () => (process.env.AI_TOKEN_ENCRYPTION_KEY ?? '').trim().length >= 16;

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

export function decryptSecret(value: string): string {
  const [version, iv, tag, data] = value.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unreadable encrypted token');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}
