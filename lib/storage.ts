import 'server-only';
import { admin } from '@/lib/supabase';
import { shrinkImage } from '@/lib/shrink-image';

const BUCKET = 'otp-assets';
const MAX = 8 * 1024 * 1024; // รับไฟล์ใหญ่ได้ เพราะระบบย่อ + แปลงเป็น WebP ให้ก่อนเก็บ
const TYPES: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
};

/** อัปโหลดรูปของร้าน (โลโก้ / พื้นหลัง / ไอคอนแอป) เข้าที่เก็บสาธารณะ คืน public URL */
export async function uploadImage(tenantId: string, kind: string, file: Blob): Promise<string> {
  if (file.size === 0) throw new Error('ไฟล์ว่าง');
  if (file.size > MAX) throw new Error('ไฟล์ใหญ่เกิน 8MB');
  const ext = TYPES[file.type];
  if (!ext) throw new Error('รองรับเฉพาะรูป png, jpg, webp, gif, svg');

  let buf: Buffer = Buffer.from(await file.arrayBuffer());
  let type = file.type, out = ext;
  if (ext !== 'svg') {
    // ย่อ + แปลงเป็น WebP: ไอคอนแอป/โลโก้ไม่ต้องใหญ่ · พื้นหลังกว้างได้ถึง 1920
    const s = await shrinkImage(buf, kind === 'app' ? 512 : kind === 'logo' || kind === 'guide' ? 800 : 1920);
    if (!s) throw new Error('ไฟล์รูปเสีย หรือไม่ใช่รูปที่รองรับ');
    buf = s.buf; type = s.type; out = s.ext;
  }
  const path = `${tenantId}/${kind}-${Date.now()}.${out}`;
  const { error } = await admin().storage.from(BUCKET).upload(path, buf, {
    contentType: type, upsert: true, cacheControl: '31536000',
  });
  if (error) throw new Error('อัปโหลดไม่สำเร็จ: ' + error.message);
  return admin().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
