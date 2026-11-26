import { createHash } from 'node:crypto';

/** รอบของตัววาดไอคอน — เปลี่ยนเมื่อแก้วิธีวาด ให้เครื่องที่จำไอคอนเก่าไว้โหลดใหม่ */
const ICON_REV = '2';

/**
 * ลิงก์ไอคอนแอป (app/api/pwa/icon) ผูกกับไฟล์โลโก้ — ร้านเปลี่ยนโลโก้ = ลิงก์ใหม่
 * กันมือถือ/เบราว์เซอร์ใช้ไอคอนเก่าที่จำไว้ (เช่นตัวอักษร ก่อนรองรับโลโก้ WebP) ตอนติดตั้งแอปใหม่
 */
export function pwaIcon(logo: string | null | undefined, size: number, maskable = false): string {
  const v = createHash('sha1').update(`${ICON_REV}|${logo ?? ''}`).digest('hex').slice(0, 10);
  return `/api/pwa/icon?s=${size}${maskable ? '&m=1' : ''}&v=${v}`;
}
