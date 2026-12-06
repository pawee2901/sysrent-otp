import { NextResponse } from 'next/server';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { cleanFilters } from '@/lib/otp-filters';
import { LOCKED_MSG, mailLimitOf } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

/**
 * บันทึกตัวกรองอีเมล (ตัวกรองของร้าน + แอปไหนใช้ตัวกรองไหน) → otp_tenants.texts.filters
 * ส่งมาทั้งชุด { custom, apps } · แอปที่ไม่ใช่ของร้านถูกตัดทิ้ง
 */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  if (mailLimitOf(t)) return NextResponse.json({ error: LOCKED_MSG }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const next = cleanFilters(body);

  const db = admin();
  const appIds = Object.keys(next.apps);
  if (appIds.length) {
    const { data: own } = await db.from('otp_apps').select('id').eq('tenant_id', t.id).in('id', appIds);
    const mine = new Set((own ?? []).map((a) => a.id as string));
    for (const id of appIds) if (!mine.has(id)) delete next.apps[id];
  }

  const { data, error } = await db.from('otp_tenants').select('texts').eq('id', t.id).maybeSingle();
  if (error) return NextResponse.json({ error: 'ยังบันทึกไม่ได้ — ต้องรัน 0007_shop_texts.sql ก่อน' }, { status: 500 });
  const texts = { ...((data?.texts as Record<string, unknown> | null) ?? {}), filters: next };
  const { error: upErr } = await db.from('otp_tenants').update({ texts }).eq('id', t.id);
  if (upErr) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true, filters: next });
}
