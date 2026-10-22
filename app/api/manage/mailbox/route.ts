import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { encryptSecret } from '@/lib/crypto';
import { planOf } from '@/lib/tenant';
import { isMailyEmail, MAILY_DOMAINS } from '@/lib/otp-sources';

export const dynamic = 'force-dynamic';

const PROVIDERS: Record<string, { host: string; port: number }> = {
  gmail: { host: 'imap.gmail.com', port: 993 },
  outlook: { host: 'outlook.office365.com', port: 993 },
};

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  provider: z.enum(['gmail', 'outlook', 'other', 'maily']),
  host: z.string().trim().max(120).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  password: z.string().max(200).optional(),  // App Password ของกล่องร้าน (Maily ไม่ต้องใช้ — อ่านด้วย token ในหน้า API)
  access_pin: z.string().trim().regex(/^(\d{4})?$/, 'รหัสผ่านลูกค้าต้องเป็นตัวเลข 4 หลัก').optional(),
  app_id: z.string().regex(/^[0-9a-f-]{36}$/i).nullable().optional(),
});

/**
 * เพิ่มกล่องอีเมลของร้าน (รหัสผ่านเก็บแบบเข้ารหัส) พร้อมรหัส 4 หลักที่ลูกค้าใช้ขอ OTP ของอีเมลนี้
 * รหัส 4 หลักเก็บในตาราง otp_accounts (คีย์ = อีเมล) ซึ่งหน้า OTP ใช้ตรวจอยู่แล้ว
 */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const pinErr = parsed.error.issues.find((i) => i.path[0] === 'access_pin');
    return NextResponse.json({ error: pinErr?.message ?? 'กรอกอีเมลและรหัสผ่าน (App Password) ให้ครบ' }, { status: 400 });
  }
  const d = parsed.data;
  const isMaily = d.provider === 'maily';
  const agent = planOf(t) === 'agent';
  if (agent && !d.access_pin) return NextResponse.json({ error: 'กรุณาตั้งรหัส 4 หลักให้อีเมลนี้' }, { status: 400 });
  if (!isMaily && (d.password ?? '').trim().length < 4) return NextResponse.json({ error: 'กรอก App Password ให้ครบ' }, { status: 400 });
  if (isMaily && !isMailyEmail(d.email)) return NextResponse.json({ error: `อีเมล Maily ต้องเป็นโดเมน ${MAILY_DOMAINS.map((x) => '@' + x).join(', ')}` }, { status: 400 });
  const db = admin();
  if (d.app_id) {
    const { data: app } = await db.from('otp_apps').select('id').eq('id', d.app_id).eq('tenant_id', t.id).maybeSingle();
    if (!app) return NextResponse.json({ error: 'ไม่พบแอปนี้' }, { status: 400 });
  }
  const { data: dup } = await db.from('otp_mailboxes').select('id').eq('tenant_id', t.id).eq('email', d.email).maybeSingle();
  if (dup) return NextResponse.json({ error: 'มีอีเมลนี้ในระบบแล้ว' }, { status: 409 });

  const preset = isMaily ? { host: 'api.maily.space', port: 443 } : PROVIDERS[d.provider];
  const host = preset?.host ?? (d.host || '').trim();
  const port = preset?.port ?? (d.port ?? 993);
  if (!host) return NextResponse.json({ error: 'กรุณาระบุ IMAP host' }, { status: 400 });

  let passEnc: string | null = null;
  if (!isMaily) {
    try { passEnc = encryptSecret(d.password!); }
    catch { return NextResponse.json({ error: 'ยังไม่ได้ตั้ง OTP_ENC_KEY ในไฟล์ .env (อย่างน้อย 32 ตัว) จึงบันทึก App Password ไม่ได้' }, { status: 500 }); }
  }

  const { data: row, error } = await db.from('otp_mailboxes').insert({
    tenant_id: t.id, email: d.email, host, port, pass_enc: passEnc,
    ...(isMaily ? { provider: 'maily' } : {}),
  }).select('id, email, host, active, provider').single();
  if (error) {
    console.error('[mailbox] insert failed', error.message);
    const schemaErr = error.code === '42P01' || /does not exist|schema cache/i.test(error.message);
    return NextResponse.json({ error: schemaErr ? 'ยังไม่ได้สร้างตาราง (รัน 0001_otp.sql)' : 'เพิ่มไม่สำเร็จ' }, { status: 500 });
  }

  // เว็บปกติไม่มีรหัส 4 หลัก → จบแค่เพิ่มกล่อง
  if (!agent) return NextResponse.json({ ok: true, box: row, account: null });

  // ดัชนี unique เป็น lower(email) จึง upsert ตรง ๆ ไม่ได้ → หาก่อนแล้วค่อยอัปเดต/เพิ่ม
  const COLS = 'id, email, access_pin, app_id, netflix_4digit, netflix_6digit_allowed, active';
  const fields = { access_pin: d.access_pin!, app_id: d.app_id ?? null };
  const { data: old } = await db.from('otp_accounts').select('id').eq('tenant_id', t.id).eq('email', d.email).maybeSingle();
  const { data: acc, error: accErr } = old
    ? await db.from('otp_accounts').update(fields).eq('id', old.id).select(COLS).single()
    : await db.from('otp_accounts').insert({ tenant_id: t.id, email: d.email, ...fields }).select(COLS).single();
  if (accErr) console.error('[mailbox] set pin failed', accErr.message);
  return NextResponse.json({ ok: true, box: row, account: acc ?? null });
}

const toggleSchema = z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/i), active: z.boolean() });

/** เปิด-ปิดการใช้งานกล่องอีเมล */
export async function PATCH(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = toggleSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const { error } = await admin().from('otp_mailboxes').update({ active: parsed.data.active })
    .eq('id', parsed.data.id).eq('tenant_id', t.id);
  if (error) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true });
}

/** ลบกล่องอีเมล (ลบรหัส 4 หลักของอีเมลนี้ด้วย ลูกค้าจะขอรหัสของอีเมลนี้ไม่ได้อีก) */
export async function DELETE(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'ไม่พบ' }, { status: 400 });
  const db = admin();
  const { data: box, error } = await db.from('otp_mailboxes').delete().eq('id', id).eq('tenant_id', t.id).select('email').maybeSingle();
  if (error) return NextResponse.json({ error: 'ลบไม่สำเร็จ' }, { status: 500 });
  if (box?.email) await db.from('otp_accounts').delete().eq('tenant_id', t.id).eq('email', box.email.toLowerCase());
  return NextResponse.json({ ok: true });
}
