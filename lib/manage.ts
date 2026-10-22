import 'server-only';
import { cookies } from 'next/headers';
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { admin } from '@/lib/supabase';
import { selectTenant, type Tenant } from '@/lib/tenant';

/** รหัสเข้าหน้าจัดการร้าน เก็บเป็น sha256 (ไม่เก็บ plain) */
export function hashKey(key: string): string {
  return createHash('sha256').update(key.trim()).digest('hex');
}

function secret() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'dev-secret';
}

/** token ในคุกกี้: เซ็นด้วย service key ปลอมไม่ได้ ผูกกับร้าน + hash รหัสปัจจุบัน */
export function signSession(tenantId: string, keyHash: string): string {
  return createHmac('sha256', secret()).update(`${tenantId}.${keyHash}`).digest('hex');
}

function safeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a), bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export const cookieName = (tenantId: string) => `mg_${tenantId.slice(0, 8)}`;

/** ตรวจว่าผู้ใช้ผ่านการยืนยันรหัสจัดการของร้านนี้แล้วหรือยัง */
export async function isManager(t: Pick<Tenant, 'id'> & { manage_key_hash?: string | null }): Promise<boolean> {
  if (!t.manage_key_hash) return false;
  const c = (await cookies()).get(cookieName(t.id))?.value;
  return !!c && safeEq(c, signSession(t.id, t.manage_key_hash));
}

/** โหลดร้านพร้อม hash รหัสจัดการ (ใช้เฉพาะฝั่ง server) */
export async function tenantWithKey(slug: string) {
  return selectTenant<Tenant & { manage_key_hash: string | null; admin_username: string | null }>(
    'id, slug, shop_name, logo_path, theme_color, bg_type, bg_value, expires_at, active, manage_key_hash, admin_username', slug);
}
