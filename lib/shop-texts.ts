import type { CSSProperties } from 'react';

/**
 * ข้อความบนหน้าร้านที่ร้านแก้เองได้ (เก็บในคอลัมน์ otp_tenants.texts) — ช่องที่ว่าง = ใช้ข้อความเดิมของระบบ
 * ใช้ทั้งฝั่ง server (บันทึก) และหน้าเว็บ (แสดง/placeholder ในหลังบ้าน)
 */
export const SHOP_TEXTS = [
  { key: 'tagline', label: 'ข้อความใต้ชื่อร้าน', def: 'กดรับ otp เองได้ ตลอด 24 ชั่วโมง' },
  { key: 'apps_title', label: 'หัวข้อหน้าหลัก (เลือกแอป)', def: 'เลือกแอปที่ต้องการรับรหัสยืนยัน' },
  { key: 'search_title', label: 'หัวข้อหน้ากรอกอีเมล', def: 'ค้นหารหัสผ่านทางอีเมล' },
  { key: 'search_sub', label: 'คำอธิบายใต้หัวข้อหน้ากรอกอีเมล', def: '' }, // ว่าง = ข้อความตามแพ็กเกจ (มี/ไม่มีรหัส 4 หลัก)
  { key: 'button', label: 'ข้อความปุ่มค้นหา', def: 'ค้นหารหัสยืนยัน (OTP)' },
] as const;

export type TextKey = (typeof SHOP_TEXTS)[number]['key'];
export type ShopTexts = Partial<Record<TextKey, string>>;
export const TEXT_MAX = 120;

/** เก็บเฉพาะคีย์ที่รู้จักและไม่ว่าง (ตัดช่องว่าง/ความยาวเกิน) */
export function cleanTexts(raw: unknown): ShopTexts {
  const out: ShopTexts = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const { key } of SHOP_TEXTS) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === 'string' && v.trim()) out[key] = v.trim().slice(0, TEXT_MAX);
  }
  return out;
}

/** สไตล์พื้นหลังหน้าร้าน — รูปต้องเป็น https (กันใส่ค่าแปลก ๆ ลง CSS) */
export function shopBackground(type: string, value: string): CSSProperties | undefined {
  if (type === 'image' && /^https:\/\/[^\s"'()\\]+$/.test(value)) {
    return { background: `#fff url("${value}") center / cover no-repeat fixed` };
  }
  if (type === 'color' && /^#[0-9a-fA-F]{6}$/.test(value) && value.toLowerCase() !== '#ffffff') return { background: value };
  return undefined;
}
