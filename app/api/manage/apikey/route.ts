import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { cleanToken, cloudRunUrlOk } from '@/lib/otp-sources';
import { maskToken } from '@/lib/mask';

export const dynamic = 'force-dynamic';

const base = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(['maily', 'cloud_run', 'custom']).default('maily'),
  token: z.string().trim().min(1).max(400),
});
// Cloud Run: ช่อง token คือ URL — รับเฉพาะ https://*.run.app (กันให้เซิร์ฟเวอร์ไปเรียก URL ภายในเครือข่าย)
const cloudOk = (d: z.infer<typeof base>) => d.type !== 'cloud_run' || cloudRunUrlOk(d.token);
const CLOUD_MSG = { message: 'Cloud Run ต้องใส่ URL แบบ https://....run.app', path: ['token'] };
const addSchema = base.refine(cloudOk, CLOUD_MSG);
// แก้ไข: token ว่าง = ใช้ค่าเดิม (หน้าเว็บไม่มีคีย์เต็ม)
const editSchema = base.extend({ id: z.string().regex(/^[0-9a-f-]{36}$/i), token: z.string().trim().max(400).default('') })
  .refine((d) => !d.token || cloudOk(d), CLOUD_MSG);
const masked = <T extends { token: string }>(it: T) => ({ ...it, token: maskToken(it.token) });
// Maily: ร้านมักวางมาพร้อมคำว่า "Bearer " → เก็บเฉพาะตัว token
const norm = <T extends z.infer<typeof base>>(d: T): T => d.type === 'maily' ? { ...d, token: cleanToken(d.token) } : d;
const tokenErr = (e: z.ZodError) => e.issues.find((i) => i.path[0] === 'token')?.message;

/** เพิ่ม API Key (เก็บ token ของผู้ให้บริการ OTP ภายนอก) */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = addSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tokenErr(parsed.error) ?? 'กรอกชื่อและ token ให้ครบ' }, { status: 400 });
  const { data, error } = await admin().from('otp_api_providers')
    .insert({ tenant_id: t.id, ...norm(parsed.data) })
    .select('id, name, type, token').single();
  if (error) {
    const schemaErr = error.code === '42P01' || /does not exist|schema cache/i.test(error.message);
    return NextResponse.json({ error: schemaErr ? 'ยังไม่ได้สร้างตาราง (รัน 0005_api_providers.sql)' : 'เพิ่มไม่สำเร็จ' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, item: masked(data) });
}

/** แก้ไข API Key */
export async function PATCH(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = editSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tokenErr(parsed.error) ?? 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const { id, token, ...rest } = norm(parsed.data);
  if (!token) {
    // ไม่ได้ใส่คีย์ใหม่ = ใช้คีย์เดิม · เปลี่ยนประเภทต้องใส่คีย์ใหม่ (คีย์ Maily ใช้เป็น URL Cloud Run ไม่ได้)
    const { data: old } = await admin().from('otp_api_providers').select('type').eq('id', id).eq('tenant_id', t.id).maybeSingle();
    if (!old) return NextResponse.json({ error: 'ไม่พบ API Key นี้' }, { status: 404 });
    if (old.type !== rest.type) return NextResponse.json({ error: 'เปลี่ยนประเภท API ต้องใส่ Key / URL ใหม่ด้วย' }, { status: 400 });
  }
  const { data, error } = await admin().from('otp_api_providers').update(token ? { ...rest, token } : rest)
    .eq('id', id).eq('tenant_id', t.id).select('id, name, type, token').single();
  if (error) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true, item: masked(data) });
}

/** ลบ API Key */
export async function DELETE(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'ไม่พบ' }, { status: 400 });
  const { error } = await admin().from('otp_api_providers').delete().eq('id', id).eq('tenant_id', t.id);
  if (error) return NextResponse.json({ error: 'ลบไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
