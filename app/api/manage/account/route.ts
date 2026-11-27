import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { mailLimitOf } from '@/lib/tenant';
import { ACCESS_TYPES, accessProblem, normalizeAccess } from '@/lib/access';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f-]{36}$/i;
const COLS = 'id, email, access_pin, access_type, app_id, netflix_4digit, netflix_6digit_allowed, active';
// ค่าที่ลูกค้าต้องกรอก: รหัส 4 หลัก / ชื่อยูส / อีเมลตัวแทน — ตรวจคู่กับ access_type (ไม่ส่งชนิด = รหัส 4 หลักแบบเดิม)
const pin = z.string().trim().max(120);
const accessType = z.enum(ACCESS_TYPES);
/** จัดรูป + ตรวจค่าตามชนิด → ข้อความผิดพลาด หรือ null */
function fixAccess(d: { access_pin?: string; access_type?: (typeof ACCESS_TYPES)[number] }): string | null {
  if (d.access_pin === undefined) return d.access_type ? 'กรอกค่าที่ลูกค้าต้องใช้ยืนยันด้วย' : null;
  d.access_pin = normalizeAccess(d.access_type ?? 'pin', d.access_pin);
  return accessProblem(d.access_type ?? 'pin', d.access_pin);
}
const appId = z.string().regex(UUID).nullable();

function dbError(e: { code?: string; message: string }) {
  const schemaErr = e.code === '42P01' || /does not exist|schema cache/i.test(e.message);
  return NextResponse.json({ error: schemaErr ? 'ยังไม่ได้สร้างตาราง (รัน 0006_customer_accounts.sql)' : 'บันทึกไม่สำเร็จ' }, { status: 500 });
}

/** อีเมลแอปต้องเป็นของร้านนี้ */
async function appBelongs(tenantId: string, id: string | null | undefined) {
  if (!id) return true;
  const { data } = await admin().from('otp_apps').select('id').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
  return !!data;
}

const addSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  access_pin: pin.default(''),
  access_type: accessType.default('pin'),
  app_id: appId.optional(),
});

/** เพิ่มอีเมลลูกค้า (ถ้ามีอยู่แล้ว = อัปเดตรหัส/หมวด) */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = addSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const d = parsed.data;
  const bad = fixAccess(d);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  if (mailLimitOf(t)) d.app_id = null; // แพ็กเกจจำกัดเมลไม่มีหมวดแอป
  if (!(await appBelongs(t.id, d.app_id))) return NextResponse.json({ error: 'ไม่พบแอปนี้' }, { status: 400 });

  const db = admin();
  const { data: existing, error: e1 } = await db.from('otp_accounts').select('id, access_pin')
    .eq('tenant_id', t.id).eq('email', d.email).maybeSingle(); // เก็บเป็นตัวเล็กเสมอ
  if (e1) return dbError(e1);

  if (existing) {
    const { data, error } = await db.from('otp_accounts').update({
      ...(d.access_pin ? { access_pin: d.access_pin, access_type: d.access_type } : {}), app_id: d.app_id ?? null,
    }).eq('id', existing.id).select(COLS).single();
    if (error) return dbError(error);
    return NextResponse.json({ ok: true, item: data, updated: true });
  }

  const { count } = await db.from('otp_accounts').select('id', { count: 'exact', head: true }).eq('tenant_id', t.id);
  if ((count ?? 0) >= 5000) return NextResponse.json({ error: 'เพิ่มได้สูงสุด 5000 อีเมล' }, { status: 400 });

  const { data, error } = await db.from('otp_accounts').insert({
    tenant_id: t.id, email: d.email, access_pin: d.access_pin, access_type: d.access_type, app_id: d.app_id ?? null,
  }).select(COLS).single();
  if (error) return dbError(error);
  return NextResponse.json({ ok: true, item: data });
}

const editSchema = z.object({
  id: z.string().regex(UUID),
  access_pin: pin.optional(),
  access_type: accessType.optional(),
  app_id: appId.optional(),
  active: z.boolean().optional(),
  netflix_4digit: z.boolean().optional(),
  netflix_6digit_allowed: z.boolean().optional(),
  pin_off: z.boolean().optional(),   // ปิดการกรอกรหัสของอีเมลนี้ (0048)
});

/** แก้ไขทีละอีเมล: รหัส 4 หลัก / หมวดแอป / ล็อก / Netflix 4-6 */
export async function PATCH(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = editSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const { id, ...fields } = parsed.data;
  const bad = fixAccess(fields);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  if (Object.keys(fields).length === 0) return NextResponse.json({ error: 'ไม่มีข้อมูลให้แก้ไข' }, { status: 400 });
  if (fields.app_id !== undefined && mailLimitOf(t)) return NextResponse.json({ error: 'แพ็กเกจจำกัดเมลไม่มีหมวดแอป' }, { status: 403 });
  if (!(await appBelongs(t.id, fields.app_id))) return NextResponse.json({ error: 'ไม่พบแอปนี้' }, { status: 400 });

  const { data, error } = await admin().from('otp_accounts').update(fields)
    .eq('id', id).eq('tenant_id', t.id).select(COLS).single();
  if (error) {
    if (fields.pin_off !== undefined && (error.code === '42703' || /pin_off/i.test(error.message))) {
      return NextResponse.json({ error: 'ปิดรหัสแยกรายอีเมลยังใช้ไม่ได้ — แจ้งแอดมิน SysRent ให้รัน 0048_otp_pin_off.sql' }, { status: 500 });
    }
    return dbError(error);
  }
  return NextResponse.json({ ok: true, item: data });
}

const bulkSchema = z.object({ netflix_6digit_allowed: z.boolean().optional(), netflix_4digit: z.boolean().optional() })
  .refine((v) => v.netflix_6digit_allowed !== undefined || v.netflix_4digit !== undefined);

/** เปิด/ปิด รหัส Netflix 4 / 6 หลัก ทุกอีเมลพร้อมกัน (อีเมลร้านที่ยังไม่มีการตั้งค่า → สร้างให้ · เว็บปกติไม่มีรหัส 4 หลัก) */
export async function PUT(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = bulkSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const db = admin();
  const [{ data: boxes }, { data: have }] = await Promise.all([
    db.from('otp_mailboxes').select('email').eq('tenant_id', t.id),
    db.from('otp_accounts').select('email').eq('tenant_id', t.id),
  ]);
  const got = new Set((have ?? []).map((a) => String(a.email).toLowerCase()));
  const missing = [...new Set((boxes ?? []).map((b) => String(b.email).toLowerCase()))].filter((e) => !got.has(e));
  if (missing.length) {
    const { error: insErr } = await db.from('otp_accounts').insert(missing.map((email) => ({ tenant_id: t.id, email, access_pin: '' })));
    if (insErr) return dbError(insErr);
  }
  const { error } = await db.from('otp_accounts').update(parsed.data).eq('tenant_id', t.id);
  if (error) return dbError(error);
  const { data: items } = await db.from('otp_accounts').select(COLS).eq('tenant_id', t.id).order('created_at');
  return NextResponse.json({ ok: true, items });
}

/** ลบอีเมลลูกค้า */
export async function DELETE(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบ' }, { status: 400 });
  const { error } = await admin().from('otp_accounts').delete().eq('id', id).eq('tenant_id', t.id);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}
