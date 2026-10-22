import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';

/**
 * เข้ารหัส/ถอดรหัสรหัสผ่านกล่องอีเมลของร้าน ด้วย OTP_ENC_KEY (AES-256-GCM)
 * เก็บเป็น base64 ของ iv(12) + tag(16) + ciphertext — ไม่เก็บ plain ในฐานข้อมูล
 */
function key() {
  const k = process.env.OTP_ENC_KEY ?? '';
  if (k.length < 32) throw new Error('ยังไม่ได้ตั้ง OTP_ENC_KEY (อย่างน้อย 32 ตัว)');
  return createHash('sha256').update(k).digest(); // 32 bytes
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}

export function decryptSecret(blob: string): string {
  const raw = Buffer.from(blob, 'base64');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const d = createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}
