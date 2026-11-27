import 'server-only';
import { headers } from 'next/headers';
import { cache } from 'react';
import { admin } from '@/lib/supabase';

export type Tenant = {
  id: string; slug: string; shop_name: string; logo_path: string | null;
  theme_color: string; bg_type: string; bg_value: string;
  expires_at: string | null; active: boolean; plan?: string | null; mail_limit?: number | null;
};

/**
 * แพ็กเกจร้าน: 'standard' = เว็บ OTP ปกติ (กรอกอีเมลอย่างเดียว) · 'agent' = เว็บ OTP สำหรับตัวแทน (ใส่รหัส 4 หลักเฉพาะเมล)
 * ฐานข้อมูลที่ยังไม่มีคอลัมน์ plan (ยังไม่รัน 0013 ของ SysRent) = standard
 * ตอนพัฒนาในเครื่อง ตั้ง DEV_TENANT_PLAN=agent เพื่อทดสอบหน้าตัวแทนได้ (ใช้เฉพาะเมื่อร้านยังไม่มีค่า plan)
 */
export type Plan = 'standard' | 'agent';
export function planOf(t: { plan?: string | null }): Plan {
  const p = t.plan ?? (process.env.NODE_ENV !== 'production' ? process.env.DEV_TENANT_PLAN : undefined);
  return p === 'agent' ? 'agent' : 'standard';
}

/**
 * แพ็กเกจจำกัดจำนวนเมล: จำนวนกล่องเมลที่ร้านซื้อไว้ (null = ไม่จำกัด แพ็กเกจ 259 บาท)
 * แพ็กเกจนี้ไม่มีหมวดแอป และแก้พื้นหลัง/ข้อความหน้าร้านไม่ได้
 */
export function mailLimitOf(t: { mail_limit?: number | null }): number | null {
  const n = t.mail_limit;
  return typeof n === 'number' && n > 0 ? n : null;
}

export const LOCKED_MSG = 'แพ็กเกจจำกัดเมลเปลี่ยนพื้นหลัง/ข้อความหน้าร้านไม่ได้ — อัปเกรดเป็นแพ็กเกจไม่จำกัดที่เว็บ SysRent';
export const mailLimitMsg = (limit: number) =>
  `แพ็กเกจของร้านใช้ได้ ${limit} เมล (ครบแล้ว) — ซื้อเมลเพิ่มได้ที่เว็บ SysRent`;

/** แพ็กเกจจำกัดเมล: ยังเพิ่มกล่องเมลได้ไหม (นับทุกกล่อง รวมที่ปิดไว้) — ไม่จำกัด = ได้เสมอ */
export async function canAddMailbox(t: { id: string; mail_limit?: number | null }): Promise<boolean> {
  const limit = mailLimitOf(t);
  if (!limit) return true;
  const { count } = await admin().from('otp_mailboxes').select('id', { count: 'exact', head: true }).eq('tenant_id', t.id);
  return (count ?? 0) < limit;
}

/**
 * ต้องกรอกรหัสยืนยันเฉพาะเมล (รหัส 4 หลัก / ชื่อยูส / อีเมลตัวแทน) ไหม:
 * เว็บตัวแทน หรือเว็บที่ซื้อฟังก์ชันเสริม "ตั้งรหัส PIN" ที่ SysRent (tenant_addons kind 'pin' ที่ยังไม่หมดอายุ — ขายให้เว็บเริ่มต้น)
 */
/** ร้านปิดการกรอกรหัส 4 หลักก่อนค้นหาไว้ (สวิตช์ในแท็บอีเมล · เก็บใน otp_tenants.texts.pin_off) */
export async function pinTurnedOff(tenantId: string): Promise<boolean> {
  const { data } = await admin().from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  return (data?.texts as Record<string, unknown> | null)?.pin_off === '1';
}

/** หน้าลูกค้าต้องกรอกรหัสยืนยันก่อนค้นหาไหม = มีระบบ PIN และร้านไม่ได้ปิดไว้ */
export async function pinRequired(t: { id: string; plan?: string | null }): Promise<boolean> {
  const [need, off] = await Promise.all([needsPin(t), pinTurnedOff(t.id)]);
  return need && !off;
}

export async function needsPin(t: { id: string; plan?: string | null }): Promise<boolean> {
  if (planOf(t) === 'agent') return true;
  const { data } = await admin().from('tenant_addons').select('kind').eq('tenant_id', t.id).eq('kind', 'pin')
    .gt('expires_at', new Date().toISOString()).limit(1);
  return !!data?.length;
}

/** select ร้าน โดยลองดึงคอลัมน์ plan / mail_limit ก่อน ถ้าฐานข้อมูลยังไม่มีคอลัมน์ไหนให้ถอยทีละขั้น */
export async function selectTenant<T>(cols: string, slug: string): Promise<T | null> {
  const q = (c: string) => admin().from('otp_tenants').select(c).eq('slug', slug).maybeSingle();
  for (const extra of [', plan, mail_limit', ', plan']) {
    const r = await q(cols + extra);
    if (!r.error) return (r.data as T | null) ?? null;
  }
  return ((await q(cols)).data as T | null) ?? null;
}

/** หา slug ร้านจาก subdomain เช่น muotp.sysrent.shop → 'muotp' (ตอนรันในเครื่องใช้ DEV_TENANT_SLUG) */
export async function tenantSlug(): Promise<string | null> {
  const h = await headers();
  const host = (h.get('host') ?? '').split(':')[0].toLowerCase();
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? '').toLowerCase();

  if (host && root && host.endsWith('.' + root)) {
    const sub = host.slice(0, -(root.length + 1));
    if (sub && sub !== 'www') return sub;
  }
  // ใช้เฉพาะตอนรันในเครื่อง — บนเซิร์ฟเวอร์จริง โดเมนอื่น (เช่น ลิงก์ preview ของโฮสต์) ต้องไม่เปิดร้านใดเลย
  return process.env.NODE_ENV !== 'production' ? process.env.DEV_TENANT_SLUG || null : null;
}

const COLS = 'id, slug, shop_name, logo_path, theme_color, bg_type, bg_value, expires_at, active';

/** โหลดข้อมูลร้านจาก subdomain — คืน null ถ้าไม่พบหรือถูกปิด (ถามฐานข้อมูลครั้งเดียวต่อ request แม้เรียกจากหลายที่) */
export const getTenant = cache(loadTenant);
async function loadTenant(): Promise<Tenant | null> {
  const slug = await tenantSlug();
  if (!slug) return null;
  const db = admin();
  const data = await selectTenant<Tenant>(COLS, slug);
  if (data) return data;

  // ตอนพัฒนา (localhost): ถ้ายังไม่มีร้าน DEV_TENANT_SLUG ให้สร้างร้านทดสอบให้อัตโนมัติ
  if (process.env.NODE_ENV !== 'production' && slug === process.env.DEV_TENANT_SLUG) {
    const { data: made } = await db.from('otp_tenants')
      .insert({ slug, shop_name: 'ร้านทดสอบ' }).select(COLS).maybeSingle();
    return (made as Tenant | null) ?? null;
  }
  return null;
}

/** ร้านหมดอายุหรือยัง */
/** หมดอายุแล้วเว็บยังใช้ได้อีก 2 วัน (ให้เวลาเจ้าของต่ออายุ) จากนั้นระงับ — เก็บข้อมูลไว้ 30 วันแล้วระบบเว็บหลักลบทิ้ง */
export const GRACE_MS = 2 * 86_400_000;

export function isExpired(t: Tenant): boolean {
  return !t.active || (!!t.expires_at && new Date(t.expires_at).getTime() + GRACE_MS < Date.now());
}
