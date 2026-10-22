import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { encryptSecret } from '@/lib/crypto';

export const dynamic = 'force-dynamic';

const schema = z.object({
  client_id: z.string().trim().regex(/^[0-9a-f-]{36}$/i, 'Client ID ต้องเป็นรูปแบบ xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'),
  client_secret: z.string().trim().max(200).optional(), // เว้นว่าง = ใช้ค่าเดิม
});

/** บันทึก Microsoft App ของร้าน (Azure App Registration) — secret เข้ารหัสก่อนเก็บ และไม่ส่งกลับไปหน้าเว็บ */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });

  const db = admin();
  const update: Record<string, string> = { ms_client_id: parsed.data.client_id };
  if (parsed.data.client_secret) update.ms_client_secret_enc = encryptSecret(parsed.data.client_secret);
  else {
    const { data } = await db.from('otp_tenants').select('ms_client_secret_enc').eq('id', t.id).maybeSingle();
    if (!data?.ms_client_secret_enc) return NextResponse.json({ error: 'กรุณากรอก Client Secret' }, { status: 400 });
  }
  const { error } = await db.from('otp_tenants').update(update).eq('id', t.id);
  if (error) {
    const schemaErr = /does not exist|schema cache/i.test(error.message);
    return NextResponse.json({ error: schemaErr ? 'ยังไม่ได้อัปเดตฐานข้อมูล (รัน 0006_customer_accounts.sql)' : 'บันทึกไม่สำเร็จ' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

/** ลบ Microsoft App ของร้าน (กลับไปใช้ตัวกลางของ SysRent ถ้ามี) */
export async function DELETE() {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const { error } = await admin().from('otp_tenants').update({ ms_client_id: null, ms_client_secret_enc: null }).eq('id', t.id);
  if (error) return NextResponse.json({ error: 'ลบไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
