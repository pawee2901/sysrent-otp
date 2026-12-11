import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { encryptSecret } from '@/lib/crypto';
import { ImapFlow } from 'imapflow';
import { canAddMailbox, mailLimitMsg, mailLimitOf, needsPin } from '@/lib/tenant';
import { isMailyEmail, MAILY_DOMAINS } from '@/lib/otp-sources';
import { ACCESS_TYPES, accessProblem, normalizeAccess } from '@/lib/access';
import { parseTotp, serializeTotp, totpNow } from '@/lib/totp';

export const dynamic = 'force-dynamic';

const PROVIDERS: Record<string, { host: string; port: number }> = {
  gmail: { host: 'imap.gmail.com', port: 993 },
  outlook: { host: 'outlook.office365.com', port: 993 },
};

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  provider: z.enum(['gmail', 'outlook', 'other', 'maily', 'totp']),
  host: z.string().trim().max(120).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  password: z.string().max(200).optional(),  // App Password ของกล่องร้าน (Maily ไม่ต้องใช้ — อ่านด้วย token ในหน้า API)
  access_pin: z.string().trim().max(120).optional(),   // รหัส 4 หลัก / ชื่อยูส / อีเมลตัวแทน (ตาม access_type)
  access_type: z.enum(ACCESS_TYPES).default('pin'),
  maily_pin: z.string().trim().regex(/^(\d{6})?$/, 'PIN กล่อง Maily ต้องเป็นตัวเลข 6 หลัก').optional(),  // PIN ของกล่องฝั่ง Maily (ถ้าตั้งไว้)
  totp: z.string().max(600).optional(),   // คีย์รหัส 2 ชั้น (Authenticator) หรือลิงก์ otpauth:// — บัญชีที่ไม่มีรหัสเข้ากล่องเมล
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
    const pinErr = parsed.error.issues.find((i) => i.path[0] === 'access_pin' || i.path[0] === 'maily_pin');
    return NextResponse.json({ error: pinErr?.message ?? 'กรอกอีเมลและรหัสผ่าน (App Password) ให้ครบ' }, { status: 400 });
  }
  const d = parsed.data;
  const limit = mailLimitOf(t);
  if (!(await canAddMailbox(t))) return NextResponse.json({ error: mailLimitMsg(limit!) }, { status: 403 });
  if (limit) d.app_id = null; // แพ็กเกจจำกัดเมลไม่มีหมวดแอป
  const isMaily = d.provider === 'maily';
  const isTotp = d.provider === 'totp';
  const totp = isTotp ? parseTotp(d.totp ?? '') : null;
  if (isTotp && !totp) return NextResponse.json({ error: TOTP_BAD }, { status: 400 });
  const agent = await needsPin(t);   // เว็บตัวแทน หรือซื้อฟังก์ชันตั้ง PIN
  d.access_pin = normalizeAccess(d.access_type, d.access_pin ?? '');
  if (agent && !d.access_pin) return NextResponse.json({ error: d.access_type === 'pin' ? 'กรุณาตั้งรหัส 4 หลักให้อีเมลนี้' : 'กรุณากรอกชื่อยูส / อีเมลตัวแทนของอีเมลนี้' }, { status: 400 });
  const accessErr = accessProblem(d.access_type, d.access_pin);
  if (agent && accessErr) return NextResponse.json({ error: accessErr }, { status: 400 });
  if (!isMaily && !isTotp && (d.password ?? '').trim().length < 4) return NextResponse.json({ error: 'กรอก App Password ให้ครบ' }, { status: 400 });
  if (isMaily && !isMailyEmail(d.email)) return NextResponse.json({ error: `อีเมล Maily ต้องเป็นโดเมน ${MAILY_DOMAINS.map((x) => '@' + x).join(', ')}` }, { status: 400 });
  const db = admin();
  if (d.app_id) {
    const { data: app } = await db.from('otp_apps').select('id').eq('id', d.app_id).eq('tenant_id', t.id).maybeSingle();
    if (!app) return NextResponse.json({ error: 'ไม่พบแอปนี้' }, { status: 400 });
  }
  const { data: dup } = await db.from('otp_mailboxes').select('id').eq('tenant_id', t.id).eq('email', d.email).maybeSingle();
  if (dup) return NextResponse.json({ error: 'มีอีเมลนี้ในระบบแล้ว' }, { status: 409 });

  const preset = isMaily ? { host: 'api.maily.space', port: 443 } : isTotp ? { host: 'totp', port: 443 } : PROVIDERS[d.provider];
  const host = preset?.host ?? (d.host || '').trim();
  const port = preset?.port ?? (d.port ?? 993);
  if (!host) return NextResponse.json({ error: 'กรุณาระบุ IMAP host' }, { status: 400 });

  // Maily: ช่อง pass_enc เก็บ PIN 6 หลักของกล่อง (ถ้ามี) · รหัส 2 ชั้น: เก็บคีย์ Authenticator · อย่างอื่นเก็บ App Password
  let passEnc: string | null = null;
  const secret = isMaily ? d.maily_pin || '' : totp ? serializeTotp(totp) : d.password!;
  if (secret) {
    try { passEnc = encryptSecret(secret); }
    catch { return NextResponse.json({ error: 'ยังไม่ได้ตั้ง OTP_ENC_KEY ในไฟล์ .env (อย่างน้อย 32 ตัว) จึงบันทึก App Password ไม่ได้' }, { status: 500 }); }
  }

  const { data: row, error } = await db.from('otp_mailboxes').insert({
    tenant_id: t.id, email: d.email, host, port, pass_enc: passEnc,
    ...(isMaily ? { provider: 'maily' } : isTotp ? { provider: 'totp' } : {}),
  }).select('id, email, host, active, provider, pass_enc').single();
  if (error) {
    console.error('[mailbox] insert failed', error.message);
    const schemaErr = error.code === '42P01' || /does not exist|schema cache/i.test(error.message);
    return NextResponse.json({ error: schemaErr ? 'ยังไม่ได้สร้างตาราง (รัน 0001_otp.sql)' : 'เพิ่มไม่สำเร็จ' }, { status: 500 });
  }

  const box = row && toClient(row);
  // รหัสตอนนี้ ให้แอดมินเทียบกับแอป Authenticator ว่าคีย์ถูก
  const now = totp ? totpNow(totp).code : undefined;
  // เว็บปกติไม่มีรหัส 4 หลัก → ถ้าไม่ได้เลือกหมวดแอป จบแค่เพิ่มกล่อง
  if (!agent && !d.app_id) return NextResponse.json({ ok: true, box, account: null, now });

  // ดัชนี unique เป็น lower(email) จึง upsert ตรง ๆ ไม่ได้ → หาก่อนแล้วค่อยอัปเดต/เพิ่ม
  const COLS = 'id, email, access_pin, access_type, app_id, netflix_4digit, netflix_6digit_allowed, active';
  const fields = agent ? { access_pin: d.access_pin, access_type: d.access_type, app_id: d.app_id ?? null } : { app_id: d.app_id ?? null };
  const { data: old } = await db.from('otp_accounts').select('id').eq('tenant_id', t.id).eq('email', d.email).maybeSingle();
  const { data: acc, error: accErr } = old
    ? await db.from('otp_accounts').update(fields).eq('id', old.id).select(COLS).single()
    : await db.from('otp_accounts').insert({ tenant_id: t.id, email: d.email, ...fields }).select(COLS).single();
  if (accErr) console.error('[mailbox] set pin failed', accErr.message);
  return NextResponse.json({ ok: true, box, account: acc ?? null, now });
}

const TOTP_BAD = 'คีย์รหัส 2 ชั้นไม่ถูกต้อง — วางคีย์ตัวอักษร A–Z กับเลข 2–7 (เช่น JBSW Y3DP EHPK 3PXP) หรือลิงก์ otpauth://totp/...';

/** ไม่ส่งค่าที่เข้ารหัสไปหน้าเว็บ — บอกแค่ว่ากล่อง Maily ตั้ง PIN ไว้หรือยัง */
function toClient({ pass_enc, ...b }: { pass_enc: string | null; provider?: string | null } & Record<string, unknown>) {
  return { ...b, ...(b.provider === 'maily' ? { has_pin: !!pass_enc } : {}) };
}

const toggleSchema = z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/i), active: z.boolean() });
const mailyPinSchema = z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/i), maily_pin: z.string().trim().regex(/^(\d{6})?$/) });
const passSchema = z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/i), password: z.string().trim().min(4).max(200) });
const totpSchema = z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/i), totp: z.string().max(600) });

/** ลองล็อกอิน IMAP ด้วยรหัสใหม่ก่อนบันทึก (กันบันทึกรหัสผิดแล้วลูกค้าขอรหัสไม่ได้) → ข้อความผิดพลาด หรือ null */
async function tryImapLogin(host: string, port: number, user: string, pass: string): Promise<string | null> {
  const client = new ImapFlow({ host, port, secure: true, auth: { user, pass }, logger: false, socketTimeout: 15_000 });
  client.on('error', () => {});
  try {
    await Promise.race([client.connect(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15_000))]);
    await client.logout().catch(() => client.close());
    return null;
  } catch (e) {
    client.close();
    const m = (e as Error & { authenticationFailed?: boolean }).authenticationFailed || /auth|credentials|invalid/i.test((e as Error).message);
    return m ? 'ล็อกอินไม่ผ่าน — App Password ไม่ถูกต้อง (ตรวจว่าคัดลอกครบ 16 ตัว และเป็น App Password ไม่ใช่รหัสผ่าน Gmail ปกติ)' : 'เชื่อมต่อกล่องอีเมลไม่ได้ กรุณาลองใหม่';
  }
}

/** เปิด-ปิดการใช้งานกล่องอีเมล · หรือตั้ง/ลบ PIN 6 หลักของกล่อง Maily ('' = ลบ) */
export async function PATCH(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const body = await req.json().catch(() => null);

  // เปลี่ยนคีย์รหัส 2 ชั้นของบัญชี Authenticator
  const tp = totpSchema.safeParse(body);
  if (tp.success) {
    const cfg = parseTotp(tp.data.totp);
    if (!cfg) return NextResponse.json({ error: TOTP_BAD }, { status: 400 });
    let passEnc: string;
    try { passEnc = encryptSecret(serializeTotp(cfg)); }
    catch { return NextResponse.json({ error: 'ยังไม่ได้ตั้ง OTP_ENC_KEY จึงบันทึกคีย์ไม่ได้' }, { status: 500 }); }
    const { data, error } = await admin().from('otp_mailboxes').update({ pass_enc: passEnc })
      .eq('id', tp.data.id).eq('tenant_id', t.id).eq('provider', 'totp').select('id').maybeSingle();
    if (error || !data) return NextResponse.json({ error: 'บันทึกคีย์ไม่สำเร็จ' }, { status: 500 });
    return NextResponse.json({ ok: true, now: totpNow(cfg).code });
  }

  // เปลี่ยน App Password ของกล่อง Gmail/IMAP โดยไม่ต้องลบแล้วเพิ่มใหม่ (ลองล็อกอินก่อนบันทึก)
  const pass = passSchema.safeParse(body);
  if (pass.success) {
    const { data: box } = await admin().from('otp_mailboxes').select('id, email, host, port, provider').eq('id', pass.data.id).eq('tenant_id', t.id).maybeSingle();
    if (!box) return NextResponse.json({ error: 'ไม่พบอีเมลนี้' }, { status: 404 });
    if (box.provider === 'graph' || box.provider === 'maily' || box.provider === 'totp') return NextResponse.json({ error: 'อีเมลนี้ไม่ได้ใช้ App Password' }, { status: 400 });
    const pw = box.host === 'imap.gmail.com' ? pass.data.password.replace(/\s+/g, '') : pass.data.password;
    const bad = await tryImapLogin(box.host as string, Number(box.port ?? 993), box.email as string, pw);
    if (bad) return NextResponse.json({ error: bad }, { status: 400 });
    let passEnc: string;
    try { passEnc = encryptSecret(pw); }
    catch { return NextResponse.json({ error: 'ยังไม่ได้ตั้ง OTP_ENC_KEY จึงบันทึกรหัสผ่านไม่ได้' }, { status: 500 }); }
    const { error } = await admin().from('otp_mailboxes').update({ pass_enc: passEnc }).eq('id', box.id).eq('tenant_id', t.id);
    if (error) return NextResponse.json({ error: 'บันทึกรหัสผ่านไม่สำเร็จ' }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const pin = mailyPinSchema.safeParse(body);
  if (pin.success) {
    let passEnc: string | null = null;
    try { passEnc = pin.data.maily_pin ? encryptSecret(pin.data.maily_pin) : null; }
    catch { return NextResponse.json({ error: 'ยังไม่ได้ตั้ง OTP_ENC_KEY จึงบันทึก PIN ไม่ได้' }, { status: 500 }); }
    const { data, error } = await admin().from('otp_mailboxes').update({ pass_enc: passEnc })
      .eq('id', pin.data.id).eq('tenant_id', t.id).eq('provider', 'maily').select('id').maybeSingle();
    if (error || !data) return NextResponse.json({ error: 'บันทึก PIN ไม่สำเร็จ' }, { status: 500 });
    return NextResponse.json({ ok: true, has_pin: !!passEnc });
  }
  const parsed = toggleSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: body && typeof body === 'object' && 'maily_pin' in body ? 'PIN กล่อง Maily ต้องเป็นตัวเลข 6 หลัก' : 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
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
