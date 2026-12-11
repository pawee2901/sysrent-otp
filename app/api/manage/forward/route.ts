import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { mailLimitOf, needsPin } from '@/lib/tenant';
import { ACCESS_TYPES, accessProblem, normalizeAccess } from '@/lib/access';
import { cleanForward, forwardStatus, FORWARD_MAX, type ForwardState } from '@/lib/forward';
import { MailboxError } from '@/lib/imap';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const LIMIT_MSG = 'แพ็กเกจจำกัดเมลใช้การส่งต่ออีเมลไม่ได้ (ค้นได้เฉพาะกล่องของร้าน)';
const ACC_COLS = 'id, email, access_pin, access_type, app_id, netflix_4digit, netflix_6digit_allowed, active';

async function load(tenantId: string) {
  const db = admin();
  const { data, error } = await db.from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  const texts = (data?.texts as Record<string, unknown> | null) ?? {};
  return { db, error, texts, st: cleanForward(texts.forward) };
}
async function store(tenantId: string, texts: Record<string, unknown>, st: ForwardState) {
  return admin().from('otp_tenants').update({ texts: { ...texts, forward: st } }).eq('id', tenantId);
}

/** สถานะ: กล่องรับรหัส + รายการอีเมลที่ส่งต่อ (รหัสยืนยัน / ส่งต่อเข้ามาแล้วหรือยัง) */
export async function GET() {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  if (mailLimitOf(t)) return NextResponse.json({ error: LIMIT_MSG, limited: true }, { status: 403 });
  const { db, error, st } = await load(t.id);
  if (error) return NextResponse.json({ error: 'ต้องรัน 0007_shop_texts.sql ก่อน' }, { status: 500 });

  const { data: box } = st.receiver
    ? await db.from('otp_mailboxes').select('id, email, provider').eq('id', st.receiver).eq('tenant_id', t.id).maybeSingle()
    : { data: null };
  const base = { receiver: box ? { id: box.id as string, email: box.email as string } : null };
  if (!box) return NextResponse.json({ ...base, sources: st.sources.map((email) => ({ email, confirm: null, lastMail: null })), others: [] });
  try {
    return NextResponse.json({ ...base, ...(await forwardStatus(t.id, st, String(box.email))) });
  } catch (e) {
    const why = e instanceof MailboxError ? `อ่านกล่องรับรหัส ${box.email} ไม่ได้ — ตรวจ App Password / การเชื่อมต่อของกล่องนี้` : 'อ่านกล่องรับรหัสไม่ได้ กรุณาลองใหม่';
    return NextResponse.json({ ...base, sources: st.sources.map((email) => ({ email, confirm: null, lastMail: null })), others: [], readError: why });
  }
}

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('receiver'), boxId: z.string().regex(/^[0-9a-f-]{36}$/i).or(z.literal('')) }),
  z.object({
    action: z.literal('add'),
    email: z.string().trim().toLowerCase().email('อีเมลไม่ถูกต้อง').max(120),
    access_pin: z.string().trim().max(120).optional(),
    access_type: z.enum(ACCESS_TYPES).default('pin'),
  }),
  z.object({ action: z.literal('remove'), email: z.string().trim().toLowerCase().max(120) }),
]);

/** ตั้งกล่องรับรหัส · เพิ่ม / ลบ อีเมลที่ส่งต่อ (เว็บที่มี PIN: เพิ่มอีเมลพร้อมรหัสให้ลูกค้าใน otp_accounts ด้วย) */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  if (mailLimitOf(t)) return NextResponse.json({ error: LIMIT_MSG }, { status: 403 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const d = p.data;
  const { db, error, texts, st } = await load(t.id);
  if (error) return NextResponse.json({ error: 'ต้องรัน 0007_shop_texts.sql ก่อน' }, { status: 500 });

  if (d.action === 'receiver') {
    if (d.boxId) {
      const { data: box } = await db.from('otp_mailboxes').select('id').eq('id', d.boxId).eq('tenant_id', t.id).maybeSingle();
      if (!box) return NextResponse.json({ error: 'ไม่พบกล่องอีเมลนี้' }, { status: 404 });
    }
    st.receiver = d.boxId;
    const { error: upErr } = await store(t.id, texts, st);
    return upErr ? NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 }) : NextResponse.json({ ok: true });
  }

  if (d.action === 'remove') {
    st.sources = st.sources.filter((s) => s !== d.email);
    const { error: upErr } = await store(t.id, texts, st);
    return upErr ? NextResponse.json({ error: 'ลบไม่สำเร็จ' }, { status: 500 }) : NextResponse.json({ ok: true });
  }

  // add
  if (!st.receiver) return NextResponse.json({ error: 'เลือกกล่องรับรหัสก่อน' }, { status: 400 });
  const { data: rbox } = await db.from('otp_mailboxes').select('email').eq('id', st.receiver).eq('tenant_id', t.id).maybeSingle();
  if (rbox && String(rbox.email).toLowerCase() === d.email) return NextResponse.json({ error: 'อีเมลนี้คือกล่องรับรหัสเอง — ใส่อีเมลบัญชีแอปที่จะส่งต่อเข้ามา' }, { status: 400 });
  if (st.sources.includes(d.email)) return NextResponse.json({ error: 'มีอีเมลนี้ในรายการแล้ว' }, { status: 409 });
  if (st.sources.length >= FORWARD_MAX) return NextResponse.json({ error: `เพิ่มได้สูงสุด ${FORWARD_MAX} อีเมล` }, { status: 400 });

  // เว็บที่ลูกค้าต้องกรอกรหัส: อีเมลนี้ต้องมีรหัสใน otp_accounts ไม่งั้นลูกค้าค้นหาไม่ได้
  let account = null;
  if (await needsPin(t)) {
    const access = normalizeAccess(d.access_type, d.access_pin ?? '');
    const bad = access ? accessProblem(d.access_type, access) : 'กรุณาตั้งรหัสที่ลูกค้าใช้ยืนยันอีเมลนี้';
    if (bad) return NextResponse.json({ error: bad }, { status: 400 });
    const { data: old } = await db.from('otp_accounts').select('id').eq('tenant_id', t.id).eq('email', d.email).maybeSingle();
    const fields = { access_pin: access, access_type: d.access_type };
    const { data: acc, error: accErr } = old
      ? await db.from('otp_accounts').update(fields).eq('id', old.id).select(ACC_COLS).single()
      : await db.from('otp_accounts').insert({ tenant_id: t.id, email: d.email, ...fields }).select(ACC_COLS).single();
    if (accErr) return NextResponse.json({ error: 'บันทึกรหัสของอีเมลนี้ไม่สำเร็จ' }, { status: 500 });
    account = acc;
  }

  st.sources = [...st.sources, d.email];
  const { error: upErr } = await store(t.id, texts, st);
  if (upErr) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true, account });
}
