import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { cleanGuide } from '@/lib/otp-guides';
import { LOCKED_MSG, mailLimitOf } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

const schema = z.object({ appId: z.string().uuid(), guide: z.unknown().nullable() });

/**
 * บันทึกหน้าแยกปัญหาของแอป (การ์ด + ขั้นตอนวิธีแก้) → otp_tenants.texts.guides[appId]
 * guide = null → ลบของแอปนั้น (กลับเป็นหน้ากรอกอีเมลแบบเดิม)
 */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  if (mailLimitOf(t)) return NextResponse.json({ error: LOCKED_MSG }, { status: 403 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const db = admin();
  const { data: app } = await db.from('otp_apps').select('id').eq('id', p.data.appId).eq('tenant_id', t.id).maybeSingle();
  if (!app) return NextResponse.json({ error: 'ไม่พบแอปนี้' }, { status: 404 });

  const { data, error } = await db.from('otp_tenants').select('texts').eq('id', t.id).maybeSingle();
  if (error) return NextResponse.json({ error: 'ยังบันทึกไม่ได้ — ต้องรัน 0007_shop_texts.sql ก่อน' }, { status: 500 });
  const texts = { ...((data?.texts as Record<string, unknown> | null) ?? {}) };
  const guides = { ...((texts.guides as Record<string, unknown> | undefined) ?? {}) };
  const clean = p.data.guide === null ? null : cleanGuide(p.data.guide);
  if (clean) guides[p.data.appId] = clean; else delete guides[p.data.appId];
  texts.guides = guides;
  const { error: upErr } = await db.from('otp_tenants').update({ texts }).eq('id', t.id);
  if (upErr) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true, guide: clean });
}
