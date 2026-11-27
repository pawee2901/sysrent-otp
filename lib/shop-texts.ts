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
export type ShopTexts = Partial<Record<TextKey, string>> & { text_color?: string; pin_off?: '1' };   // pin_off = ปิดการกรอกรหัส 4 หลักก่อนค้นหา (เว็บตัวแทน / ซื้อ PIN)   // text_color = สีตัวหนังสือหน้าร้าน (#RRGGBB · ว่าง = ตามพื้นหลัง/ธีม)
export const TEXT_MAX = 120;

/** เก็บเฉพาะคีย์ที่รู้จักและไม่ว่าง (ตัดช่องว่าง/ความยาวเกิน) */
export function cleanTexts(raw: unknown): ShopTexts {
  const out: ShopTexts = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const { key } of SHOP_TEXTS) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === 'string' && v.trim()) out[key] = v.trim().slice(0, TEXT_MAX);
  }
  const ink = (raw as Record<string, unknown>).text_color;
  if (typeof ink === 'string' && /^#[0-9a-fA-F]{6}$/.test(ink)) out.text_color = ink.toLowerCase();
  if ((raw as Record<string, unknown>).pin_off === '1') out.pin_off = '1';
  return out;
}

/** สีตัวหนังสือหน้าร้าน → CSS vars (--ink + เงาตัวอักษรสีตรงข้าม ให้อ่านออกบนรูปพื้นหลัง) */
export function inkVars(color?: string): CSSProperties | undefined {
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) return undefined;
  const n = parseInt(color.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return { '--ink': color, '--ink-shadow': lum > 0.55 ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.7)' } as CSSProperties;
}

const BG_URL = /^https:\/\/[^\s"'()\\]+$/;

/**
 * รูปพื้นหลังเก็บใน bg_value เป็น "รูปแนวตั้ง [เว้นวรรค] รูปแนวนอน" (รูปแนวนอนไม่ใส่ก็ได้)
 * tall = มือถือ (แนะนำ 1080×1920) · wide = คอม/แท็บเล็ต/มือถือหมุนจอ (แนะนำ 1920×1080)
 */
export function bgImages(value: string): { tall: string; wide: string } {
  const [tall = '', wide = ''] = (value ?? '').trim().split(/\s+/);
  return { tall: BG_URL.test(tall) ? tall : '', wide: BG_URL.test(wide) ? wide : '' };
}
export const joinBgImages = (tall: string, wide: string) => [tall, wide].filter(Boolean).join(' ');

/** ชั้นรูปพื้นหลังเต็มจอ (ใช้กับ .shop-bg) — จอแนวนอนใช้รูปแนวนอนถ้ามี ไม่งั้นใช้รูปเดียวกัน */
export function shopBgLayer(type: string, value: string): CSSProperties | undefined {
  if (type !== 'image') return undefined;
  const { tall, wide } = bgImages(value);
  if (!tall && !wide) return undefined;
  return { '--bg-tall': `url("${tall || wide}")`, '--bg-wide': `url("${wide || tall}")` } as CSSProperties;
}

/** สีพื้นหลังหน้าร้าน (รูปใช้ shopBgLayer) */
export function shopBackground(type: string, value: string): CSSProperties | undefined {
  if (type === 'color' && /^#[0-9a-fA-F]{6}$/.test(value) && value.toLowerCase() !== '#ffffff') return { background: value };
  return undefined;
}
