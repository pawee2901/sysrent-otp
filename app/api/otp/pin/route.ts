import { NextResponse } from 'next/server';
import { admin } from '@/lib/supabase';
import { getTenant, pinRequired } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

/**
 * หน้าลูกค้า: อีเมลนี้ต้องกรอกรหัสไหม (ร้านปิดรหัสรายอีเมลได้ · 0048) — ใช้ซ่อนช่องรหัส 4 หลักหลังพิมพ์อีเมล
 * ไม่รู้จักอีเมล / ยังไม่รัน 0048 = ต้องกรอกรหัส (ค่าเดิม) · เซิร์ฟเวอร์ /api/otp ยังตรวจรหัสเองทุกครั้ง
 */
export async function GET(req: Request) {
  const tenant = await getTenant();
  if (!tenant) return NextResponse.json({ pin: true });
  if (!(await pinRequired(tenant))) return NextResponse.json({ pin: false });
  const email = (new URL(req.url).searchParams.get('email') ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 120) return NextResponse.json({ pin: true });
  const { data, error } = await admin().from('otp_accounts').select('pin_off').eq('tenant_id', tenant.id).eq('email', email).maybeSingle();
  return NextResponse.json({ pin: error || !data ? true : data.pin_off !== true }, { headers: { 'Cache-Control': 'no-store' } });
}
