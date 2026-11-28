import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { needsPin } from '@/lib/tenant';
import { accessProblem, accessTypeOf, normalizeAccess } from '@/lib/access';
import { grantsLeft, periodOf, periodStart, usedCount } from '@/lib/quota';

export const dynamic = 'force-dynamic';

/**
 * รหัสแยกจอ + จำกัดจำนวนรหัสต่อคน (0043)
 *   GET ?account=  → จอทั้งหมดของอีเมล + การจำกัดของรหัสหลัก + จำนวนที่ใช้ไปในรอบนี้
 *   POST           → เพิ่มจอ · PATCH → แก้จอ · DELETE ?id= → ลบจอ · PUT → ตั้งจำกัดของรหัสหลัก
 */
const UUID = /^[0-9a-f-]{36}$/i;
const MAX_SCREENS = 30;
const limit = z.coerce.number().int().min(0).max(1000);
const period = z.enum(['day', 'month', 'total']);

function dbError(e: { code?: string; message: string }) {
  const schemaErr = e.code === '42P01' || e.code === '42703' || /does not exist|schema cache/i.test(e.message);
  if (e.code === '23514') return NextResponse.json({ error: 'แบบ "ล็อกจนกว่าแอดมินเพิ่มให้" ยังใช้ไม่ได้ — แจ้งแอดมิน SysRent ให้รัน 0047_otp_limit_total.sql' }, { status: 500 });
  if (e.code === '23505') return NextResponse.json({ error: 'รหัสนี้มีจออื่นใช้อยู่แล้ว — ตั้งรหัสไม่ให้ซ้ำกัน' }, { status: 400 });
  return NextResponse.json({ error: schemaErr ? 'ยังไม่ได้สร้างตารางรหัสแยกจอ — แจ้งแอดมิน SysRent ให้รัน 0043_otp_screens.sql' : 'บันทึกไม่สำเร็จ' }, { status: 500 });
}

async function guard() {
  const t = await requireManager();
  if (!t) return { t: null, res: NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 }) };
  if (!(await needsPin(t))) return { t: null, res: NextResponse.json({ error: 'ใช้ได้เฉพาะเว็บตัวแทน หรือเว็บที่ซื้อฟังก์ชันตั้งรหัส PIN' }, { status: 403 }) };
  return { t, res: null };
}

async function accountOf(tenantId: string, id: string) {
  const { data } = await admin().from('otp_accounts').select('id, access_pin, access_type').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
  return data as { id: string; access_pin: string; access_type: string } | null;
}

type Row = { id: string; label: string; pin: string; use_limit: number; limit_period: string; active: boolean };
const COLS = 'id, label, pin, use_limit, limit_period, active';
const withUsed = async (accountId: string, r: Row) => ({ ...r, used: r.use_limit ? (await usedCount(accountId, r.id, periodOf(r.limit_period))) ?? 0 : 0, grants: await grantsLeft(accountId, r.id) });

/** โหลดทีเดียว (1 รอบหลังตรวจสิทธิ์): จอ + การจำกัดรหัสหลัก + ประวัติรหัสตั้งแต่ต้นเดือน แล้วนับเอง — เดิมนับทีละจอ ช้า */
export async function GET(req: Request) {
  const g = await guard(); if (!g.t) return g.res;
  const id = new URL(req.url).searchParams.get('account') ?? '';
  if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบอีเมล' }, { status: 400 });
  const db = admin();
  const monthStart = periodStart('month').toISOString(), dayStart = periodStart('day').toISOString();
  const [{ data, error }, main, uses] = await Promise.all([
    db.from('otp_screens').select(COLS).eq('account_id', id).eq('tenant_id', g.t.id).order('created_at'),
    db.from('otp_accounts').select('use_limit, limit_period').eq('id', id).eq('tenant_id', g.t.id).maybeSingle(),
    db.from('otp_uses').select('who, used_at').eq('account_id', id).eq('tenant_id', g.t.id).limit(20000),   // ทั้งหมด (แบบ total นับตั้งแต่แรก)
  ]);
  if (main.error || error) {
    if (!main.data && !main.error) return NextResponse.json({ error: 'ไม่พบอีเมล' }, { status: 404 });
    return NextResponse.json({ ready: false, screens: [], main: { use_limit: 0, limit_period: 'day', used: 0 } });
  }
  if (!main.data) return NextResponse.json({ error: 'ไม่พบอีเมล' }, { status: 404 });
  const rows = (uses.data ?? []) as { who: string; used_at: string }[];
  const since = { day: dayStart, month: monthStart, total: '' } as const;
  const n = (who: string, p: 'day' | 'month' | 'total') => rows.filter((u) => u.who === who && u.used_at >= since[p]).length;
  const count = (who: string, p: 'day' | 'month' | 'total') => Math.max(0, n(who, p) - n(`${who}:grantuse`, p));   // ไม่นับรหัสที่ได้จากสิทธิ์รี
  const grants = (who: string) => Math.max(0, n(`${who}:grant`, 'total') - n(`${who}:grantuse`, 'total'));   // สิทธิ์ "รี OTP" ที่ยังไม่ได้ใช้
  const mainLimit = Number(main.data.use_limit ?? 0), mainPeriod = periodOf(main.data.limit_period);
  return NextResponse.json({
    ready: true,
    screens: ((data ?? []) as Row[]).map((r) => ({ ...r, used: r.use_limit ? count(r.id, periodOf(r.limit_period)) : 0, grants: grants(r.id) })),
    main: { use_limit: mainLimit, limit_period: mainPeriod, used: mainLimit ? count('main', mainPeriod) : 0, grants: grants('main') },
  });
}

const addSchema = z.object({ account_id: z.string().regex(UUID), label: z.string().trim().max(40).default(''), pin: z.string().trim().max(120), use_limit: limit.default(0), limit_period: period.default('day') });

const grantSchema = z.object({ grant: z.literal(true), account_id: z.string().regex(UUID), who: z.string().regex(/^(main|[0-9a-f-]{36})$/i) });

export async function POST(req: Request) {
  const g = await guard(); if (!g.t) return g.res;
  const body = await req.json().catch(() => null);
  // แอดมินกด "รี OTP": เปลี่ยนรหัส 4 หลักเป็นรหัสสุ่มใหม่ + นับครั้งใหม่ (เช่น 1/1 → 0/1)
  const gr = grantSchema.safeParse(body);
  if (gr.success) {
    const { account_id, who } = gr.data;
    const acc = await accountOf(g.t.id, account_id);
    if (!acc) return NextResponse.json({ error: 'ไม่พบอีเมล' }, { status: 404 });
    const db = admin();
    const pinType = accessTypeOf(acc.access_type) === 'pin';
    let pin: string | null = null;
    if (pinType) {
      // รหัสใหม่ต้องไม่ซ้ำรหัสเดิม / รหัสจออื่นของอีเมลเดียวกัน
      const { data: others } = await db.from('otp_screens').select('pin').eq('account_id', account_id);
      const used = new Set<string>([acc.access_pin, ...((others ?? []) as { pin: string }[]).map((o) => o.pin)]);
      for (let k = 0; k < 50 && !pin; k++) {
        const c = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
        if (!used.has(c)) pin = c;
      }
    }
    if (who === 'main') {
      if (pin) {
        const { error } = await db.from('otp_accounts').update({ access_pin: pin }).eq('id', account_id).eq('tenant_id', g.t.id);
        if (error) return dbError(error);
      }
    } else {
      const { data: sc } = await db.from('otp_screens').select('id').eq('id', who).eq('account_id', account_id).maybeSingle();
      if (!sc) return NextResponse.json({ error: 'ไม่พบจอนี้' }, { status: 404 });
      if (pin) {
        const { error } = await db.from('otp_screens').update({ pin }).eq('id', who).eq('tenant_id', g.t.id);
        if (error) return dbError(error);
      }
    }
    // นับครั้งใหม่: ลบประวัติรหัสของรหัสนี้ (รวมสิทธิ์รีแบบเดิม)
    const { error: delErr } = await db.from('otp_uses').delete().eq('account_id', account_id).in('who', [who, `${who}:grant`, `${who}:grantuse`]);
    if (delErr) return dbError(delErr);
    return NextResponse.json({ ok: true, used: 0, grants: 0, pin });
  }
  const p = addSchema.safeParse(body);
  if (!p.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const d = p.data;
  const acc = await accountOf(g.t.id, d.account_id);
  if (!acc) return NextResponse.json({ error: 'ไม่พบอีเมล' }, { status: 404 });
  const type = accessTypeOf(acc.access_type);
  const pin = normalizeAccess(type, d.pin);
  const bad = pin ? accessProblem(type, pin) : 'กรอกรหัสของจอนี้ก่อน';
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  const db = admin();
  const { count } = await db.from('otp_screens').select('id', { count: 'exact', head: true }).eq('account_id', acc.id);
  if ((count ?? 0) >= MAX_SCREENS) return NextResponse.json({ error: `อีเมลเดียวแยกได้สูงสุด ${MAX_SCREENS} จอ` }, { status: 400 });
  const { data, error } = await db.from('otp_screens').insert({
    tenant_id: g.t.id, account_id: acc.id, label: d.label || `จอ ${(count ?? 0) + 1}`, pin, use_limit: d.use_limit, limit_period: d.limit_period,
  }).select(COLS).single();
  if (error) return dbError(error);
  return NextResponse.json({ ok: true, item: { ...(data as Row), used: 0 } });
}

const editSchema = z.object({
  id: z.string().regex(UUID), label: z.string().trim().max(40).optional(), pin: z.string().trim().max(120).optional(),
  use_limit: limit.optional(), limit_period: period.optional(), active: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const g = await guard(); if (!g.t) return g.res;
  const p = editSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const { id, ...f } = p.data;
  const db = admin();
  const { data: cur } = await db.from('otp_screens').select('account_id').eq('id', id).eq('tenant_id', g.t.id).maybeSingle();
  if (!cur) return NextResponse.json({ error: 'ไม่พบจอนี้' }, { status: 404 });
  if (f.pin !== undefined) {
    const acc = await accountOf(g.t.id, cur.account_id as string);
    const type = accessTypeOf(acc?.access_type);
    f.pin = normalizeAccess(type, f.pin);
    const bad = f.pin ? accessProblem(type, f.pin) : 'กรอกรหัสของจอนี้ก่อน';
    if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  }
  const { data, error } = await db.from('otp_screens').update(f).eq('id', id).eq('tenant_id', g.t.id).select(COLS).single();
  if (error) return dbError(error);
  return NextResponse.json({ ok: true, item: await withUsed(cur.account_id as string, data as Row) });
}

export async function DELETE(req: Request) {
  const g = await guard(); if (!g.t) return g.res;
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบจอนี้' }, { status: 400 });
  const { error } = await admin().from('otp_screens').delete().eq('id', id).eq('tenant_id', g.t.id);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}

const mainSchema = z.object({ account_id: z.string().regex(UUID), use_limit: limit, limit_period: period });

export async function PUT(req: Request) {
  const g = await guard(); if (!g.t) return g.res;
  const p = mainSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const { account_id, ...f } = p.data;
  const { error } = await admin().from('otp_accounts').update(f).eq('id', account_id).eq('tenant_id', g.t.id);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true, main: { ...f, used: f.use_limit ? (await usedCount(account_id, 'main', f.limit_period)) ?? 0 : 0 } });
}
