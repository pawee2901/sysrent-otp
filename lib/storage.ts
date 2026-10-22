import 'server-only';
import { admin } from '@/lib/supabase';

const BUCKET = 'otp-assets';
const MAX = 3 * 1024 * 1024;
const TYPES: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
};

/** อัปโหลดรูปของร้าน (โลโก้ / พื้นหลัง / ไอคอนแอป) เข้าที่เก็บสาธารณะ คืน public URL */
export async function uploadImage(tenantId: string, kind: string, file: Blob): Promise<string> {
  if (file.size === 0) throw new Error('ไฟล์ว่าง');
  if (file.size > MAX) throw new Error('ไฟล์ใหญ่เกิน 3MB');
  const ext = TYPES[file.type];
  if (!ext) throw new Error('รองรับเฉพาะรูป png, jpg, webp, gif, svg');

  const path = `${tenantId}/${kind}-${Date.now()}.${ext}`;
  const buf = Buffer.from(await file.arrayBuffer());
  const { error } = await admin().storage.from(BUCKET).upload(path, buf, {
    contentType: file.type, upsert: true, cacheControl: '3600',
  });
  if (error) throw new Error('อัปโหลดไม่สำเร็จ: ' + error.message);
  return admin().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
