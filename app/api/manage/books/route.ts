import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { planOf } from '@/lib/tenant';
import { buildXlsx, type Cell } from '@/lib/xlsx';
import { addMonths, monthLabel, payState, todayTH } from '@/lib/books';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const YM = /^\d{4}-\d{2}$/;
const CUST = 'id, name, contact, account_email, monthly_price, paid_until, note, active, created_at';
const LEDGER = 'id, entry_date, kind, category, amount, note, customer_id, months';

/** บัญชีร้านเป็นฟีเจอร์ของเว็บตัวแทน */
async function guard() {
  const t = await requireManager();
  if (!t) return { res: NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 }) };
  if (planOf(t) !== 'agent') return { res: NextResponse.json({ error: 'บัญชีร้านใช้ได้กับเว็บตัวแทนเท่านั้น' }, { status: 403 }) };
  return { t };
}
function dbError(e: { code?: string; message: string }) {
  const schema = e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message);
  return NextResponse.json({ error: schema ? 'ยังไม่ได้สร้างตารางบัญชีร้าน (รัน 0008_shop_books.sql ใน Supabase)' : 'บันทึกไม่สำเร็จ' }, { status: 500 });
}
const monthRange = (ym: string) => ({ from: `${ym}-01`, to: addMonths(`${ym}-01`, 1) });

/**
 * GET ?month=YYYY-MM → ลูกค้า + รายการของเดือน + สรุป 12 เดือน (+ สถานะอีเมลขอรหัส)
 * GET ?month=YYYY-MM&export=xlsx → ไฟล์ Excel (ลูกค้า · รายการเดือนนี้ · สรุปรายเดือน)
 */
export async function GET(req: Request) {
  const g = await guard();
  if ('res' in g) return g.res;
  const url = new URL(req.url);
  const month = YM.test(url.searchParams.get('month') ?? '') ? url.searchParams.get('month')! : todayTH().slice(0, 7);
  const db = admin();
  const { from, to } = monthRange(month);
  const yearFrom = addMonths(`${month}-01`, -11);

  const [cust, ledger, year, accs] = await Promise.all([
    db.from('otp_customers').select(CUST).eq('tenant_id', g.t.id).order('active', { ascending: false }).order('paid_until', { ascending: true, nullsFirst: true }),
    db.from('otp_ledger').select(LEDGER).eq('tenant_id', g.t.id).gte('entry_date', from).lt('entry_date', to).order('entry_date', { ascending: false }).order('created_at', { ascending: false }),
    db.from('otp_ledger').select('entry_date, kind, amount').eq('tenant_id', g.t.id).gte('entry_date', yearFrom).lt('entry_date', to),
    db.from('otp_accounts').select('email, active').eq('tenant_id', g.t.id),
  ]);
  if (cust.error) return dbError(cust.error);
  if (ledger.error) return dbError(ledger.error);

  // สรุปรายเดือนย้อนหลัง 12 เดือน
  const months = Array.from({ length: 12 }, (_, i) => addMonths(yearFrom, i).slice(0, 7));
  const sum = new Map(months.map((m) => [m, { month: m, income: 0, expense: 0 }]));
  for (const r of year.data ?? []) {
    const s = sum.get(String(r.entry_date).slice(0, 7));
    if (s) s[r.kind === 'income' ? 'income' : 'expense'] += Number(r.amount);
  }
  const summary = [...sum.values()];
  const customers = (cust.data ?? []).map((c) => ({ ...c, monthly_price: Number(c.monthly_price) }));
  const entries = (ledger.data ?? []).map((e) => ({ ...e, amount: Number(e.amount) }));

  if (url.searchParams.get('export') === 'xlsx') {
    const names = new Map(customers.map((c) => [c.id, c.name]));
    const custRows: Cell[][] = [['ลูกค้า', 'ติดต่อ', 'อีเมลขอรหัส', 'ค่าเช่า/เดือน', 'จ่ายถึงวันที่', 'สถานะ', 'หมายเหตุ'],
      ...customers.map((c) => [c.name, c.contact, c.account_email, c.monthly_price, c.paid_until ?? '', payState(c).label, c.note])];
    const inc = entries.filter((e) => e.kind === 'income').reduce((s, e) => s + e.amount, 0);
    const exp = entries.filter((e) => e.kind === 'expense').reduce((s, e) => s + e.amount, 0);
    const ledRows: Cell[][] = [['วันที่', 'ประเภท', 'หมวด', 'ลูกค้า', 'รายละเอียด', 'รายรับ', 'รายจ่าย'],
      ...[...entries].reverse().map((e) => [e.entry_date, e.kind === 'income' ? 'รายรับ' : 'รายจ่าย', e.category, e.customer_id ? names.get(e.customer_id) ?? '' : '',
        e.note + (e.months ? ` (${e.months} เดือน)` : ''), e.kind === 'income' ? e.amount : null, e.kind === 'expense' ? e.amount : null]),
      [], ['', '', '', '', 'รวม', inc, exp], ['', '', '', '', 'กำไร', inc - exp, null]];
    const sumRows: Cell[][] = [['เดือน', 'รายรับ', 'รายจ่าย', 'กำไร'], ...summary.map((s) => [monthLabel(s.month), s.income, s.expense, s.income - s.expense])];
    const file = buildXlsx([
      { name: `รายรับรายจ่าย ${month}`, rows: ledRows, widths: [12, 10, 20, 18, 34, 12, 12] },
      { name: 'ลูกค้า', rows: custRows, widths: [20, 20, 28, 14, 14, 18, 30] },
      { name: 'สรุป 12 เดือน', rows: sumRows, widths: [20, 14, 14, 14] },
    ]);
    return new NextResponse(new Uint8Array(file), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="shop-books-${month}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  return NextResponse.json({
    month, customers, entries, summary,
    accounts: (accs.data ?? []).map((a) => ({ email: String(a.email).toLowerCase(), active: a.active })),
  });
}

const money = z.number().min(0).max(10_000_000);
const custFields = z.object({
  name: z.string().trim().min(1, 'กรอกชื่อลูกค้า').max(80),
  contact: z.string().trim().max(120).default(''),
  account_email: z.string().trim().toLowerCase().max(120).default(''),
  monthly_price: money,
  paid_until: z.string().regex(YMD).nullable().default(null),
  note: z.string().trim().max(300).default(''),
  active: z.boolean().default(true),
});
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('customer.add'), data: custFields, firstPay: z.boolean().default(false) }),
  z.object({ action: z.literal('customer.update'), id: z.string().regex(UUID), data: custFields.partial() }),
  z.object({ action: z.literal('customer.delete'), id: z.string().regex(UUID) }),
  z.object({ action: z.literal('pay'), id: z.string().regex(UUID), months: z.number().int().min(1).max(24), amount: money.refine((n) => n > 0, 'ใส่จำนวนเงิน'), date: z.string().regex(YMD), note: z.string().trim().max(200).default('') }),
  z.object({ action: z.literal('entry.add'), kind: z.enum(['income', 'expense']), category: z.string().trim().max(40), amount: money.refine((n) => n > 0, 'ใส่จำนวนเงิน'), date: z.string().regex(YMD), note: z.string().trim().max(200).default('') }),
  z.object({ action: z.literal('entry.delete'), id: z.string().regex(UUID) }),
  z.object({ action: z.literal('lock'), id: z.string().regex(UUID), active: z.boolean() }),
]);

/** แก้ข้อมูลบัญชีร้าน (ทุก action ตรวจว่าเป็นของร้านนี้) */
export async function POST(req: Request) {
  const g = await guard();
  if ('res' in g) return g.res;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const d = parsed.data;
  const db = admin();
  const tid = g.t.id;
  const own = async (id: string) => (await db.from('otp_customers').select(CUST).eq('id', id).eq('tenant_id', tid).maybeSingle()).data;

  if (d.action === 'customer.add') {
    const { count } = await db.from('otp_customers').select('id', { count: 'exact', head: true }).eq('tenant_id', tid);
    if ((count ?? 0) >= 3000) return NextResponse.json({ error: 'เพิ่มลูกค้าได้สูงสุด 3000 คน' }, { status: 400 });
    const today = todayTH();
    const row = { ...d.data, tenant_id: tid, paid_until: d.firstPay ? addMonths(today, 1) : d.data.paid_until };
    const { data, error } = await db.from('otp_customers').insert(row).select(CUST).single();
    if (error) return dbError(error);
    // จ่ายเดือนแรกแล้ว → บันทึกรายรับให้ด้วย
    if (d.firstPay && d.data.monthly_price > 0) {
      await db.from('otp_ledger').insert({ tenant_id: tid, entry_date: today, kind: 'income', category: 'ค่าเช่าลูกค้า', amount: d.data.monthly_price, note: `ค่าเช่า ${d.data.name}`, customer_id: data.id, months: 1 });
    }
    return NextResponse.json({ ok: true });
  }

  if (d.action === 'customer.update') {
    const { error, data } = await db.from('otp_customers').update(d.data).eq('id', d.id).eq('tenant_id', tid).select('id');
    if (error) return dbError(error);
    if (!data?.length) return NextResponse.json({ error: 'ไม่พบลูกค้า' }, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  if (d.action === 'customer.delete') {
    // ประวัติรับเงินยังอยู่ในรายรับ (customer_id กลายเป็นว่าง)
    const { error } = await db.from('otp_customers').delete().eq('id', d.id).eq('tenant_id', tid);
    if (error) return dbError(error);
    return NextResponse.json({ ok: true });
  }

  if (d.action === 'pay') {
    const c = await own(d.id);
    if (!c) return NextResponse.json({ error: 'ไม่พบลูกค้า' }, { status: 404 });
    // ต่อจากวันที่จ่ายถึงเดิม (ค้างจ่ายก็นับต่อจากวันเดิม = จ่ายช่วงที่ค้าง) · ไม่เคยจ่าย = เริ่มจากวันที่รับเงิน
    const base = c.paid_until ?? d.date;
    const until = addMonths(base, d.months);
    const { error: e1 } = await db.from('otp_ledger').insert({
      tenant_id: tid, entry_date: d.date, kind: 'income', category: 'ค่าเช่าลูกค้า', amount: d.amount,
      note: d.note || `ค่าเช่า ${c.name}`, customer_id: c.id, months: d.months,
    });
    if (e1) return dbError(e1);
    const { error: e2 } = await db.from('otp_customers').update({ paid_until: until, active: true }).eq('id', c.id).eq('tenant_id', tid);
    if (e2) return dbError(e2);
    return NextResponse.json({ ok: true, paid_until: until });
  }

  if (d.action === 'entry.add') {
    const { error } = await db.from('otp_ledger').insert({ tenant_id: tid, entry_date: d.date, kind: d.kind, category: d.category, amount: d.amount, note: d.note });
    if (error) return dbError(error);
    return NextResponse.json({ ok: true });
  }

  if (d.action === 'entry.delete') {
    const { error } = await db.from('otp_ledger').delete().eq('id', d.id).eq('tenant_id', tid);
    if (error) return dbError(error);
    return NextResponse.json({ ok: true });
  }

  // lock: ปิด/เปิดการขอรหัสของอีเมลที่ผูกกับลูกค้า (เช่น ค้างจ่าย)
  const c = await own(d.id);
  if (!c) return NextResponse.json({ error: 'ไม่พบลูกค้า' }, { status: 404 });
  if (!c.account_email) return NextResponse.json({ error: 'ลูกค้าคนนี้ยังไม่ได้ผูกอีเมลขอรหัส' }, { status: 400 });
  const { data, error } = await db.from('otp_accounts').update({ active: d.active }).eq('tenant_id', tid).ilike('email', c.account_email.replace(/[\\%_]/g, '\\$&')).select('id');
  if (error) return dbError(error);
  if (!data?.length) return NextResponse.json({ error: 'ไม่พบอีเมลนี้ในรายการรหัส 4 หลัก' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
