import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';

export const dynamic = 'force-dynamic';

/** สีการ์ดแอป: #RRGGBB หรือ transparent = ไม่มีสี (ร้านกดเอาสีพื้น/เส้นขอบออก) */
const COLOR = /^(#[0-9a-fA-F]{6}|transparent)$/;
const addSchema = z.object({
  name: z.string().trim().min(1).max(40),
  code: z.string().trim().max(6).optional(),
  keywords: z.string().trim().max(120),
  bg_color: z.string().regex(COLOR).optional(),
  border_color: z.string().regex(COLOR).optional(),
});

/** เพิ่มแอป/บริการใหม่ */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = addSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'กรอกชื่อและคำค้น (keywords)' }, { status: 400 });

  const db = admin();
  const { count } = await db.from('otp_apps').select('id', { count: 'exact', head: true }).eq('tenant_id', t.id);
  if ((count ?? 0) >= 50) return NextResponse.json({ error: 'เพิ่มได้สูงสุด 50 บริการ' }, { status: 400 });

  const { data, error } = await db.from('otp_apps').insert({
    tenant_id: t.id, name: parsed.data.name, code: parsed.data.code || null,
    keywords: parsed.data.keywords, sort: (count ?? 0) + 1,
    ...(parsed.data.bg_color ? { bg_color: parsed.data.bg_color } : {}),
    ...(parsed.data.border_color ? { border_color: parsed.data.border_color } : {}),
  }).select('id, name, code, keywords, logo_path, bg_color, border_color, active').single();
  if (error) return NextResponse.json({ error: 'เพิ่มไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true, app: data });
}

const editSchema = z.object({
  id: z.string().regex(/^[0-9a-f-]{36}$/i),
  name: z.string().trim().min(1).max(40).optional(),
  code: z.string().trim().max(6).nullable().optional(),
  keywords: z.string().trim().max(120).optional(),
  bg_color: z.string().regex(COLOR).optional(),
  border_color: z.string().regex(COLOR).optional(),
  active: z.boolean().optional(),
});

/** แก้ไขบริการ: ชื่อ/โค้ด/คำค้น/สีพื้น/สีขอบ/เปิด-ปิด */
export async function PATCH(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = editSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const { id, ...fields } = parsed.data;
  if (fields.code === '') fields.code = null;
  if (Object.keys(fields).length === 0) return NextResponse.json({ error: 'ไม่มีข้อมูลให้แก้ไข' }, { status: 400 });

  const { data, error } = await admin().from('otp_apps').update(fields)
    .eq('id', id).eq('tenant_id', t.id)
    .select('id, name, code, keywords, logo_path, bg_color, border_color, active').single();
  if (error) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true, app: data });
}

/** ลบบริการ */
export async function DELETE(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'ไม่พบบริการ' }, { status: 400 });
  const { error } = await admin().from('otp_apps').delete().eq('id', id).eq('tenant_id', t.id);
  if (error) return NextResponse.json({ error: 'ลบไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
