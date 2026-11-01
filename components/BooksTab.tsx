'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EXPENSE_CATS, INCOME_CATS, THAI_MONTHS_SHORT, addMonths, monthLabel, payState, thDate, todayTH, type PayState } from '@/lib/books';

/**
 * แท็บ "บัญชีร้าน" (เว็บตัวแทน): ลูกค้าเช่ารายเดือน (ค่าเช่า · จ่ายถึงวันไหน · ค้างจ่าย) + รายรับ/รายจ่าย + ดาวน์โหลด Excel
 */
type Cust = { id: string; name: string; contact: string; account_email: string; monthly_price: number; paid_until: string | null; note: string; active: boolean };
type Entry = { id: string; entry_date: string; kind: 'income' | 'expense'; category: string; amount: number; note: string; customer_id: string | null; months: number | null };
type Sum = { month: string; income: number; expense: number };
type Data = { month: string; customers: Cust[]; entries: Entry[]; summary: Sum[]; accounts: { email: string; active: boolean }[] };

const baht = (n: number) => '฿' + n.toLocaleString('th-TH', { maximumFractionDigits: 2 });
const PILL: Record<PayState['key'], string> = {
  paid: 'bg-emerald-50 text-emerald-700', soon: 'bg-amber-50 text-amber-700', overdue: 'bg-rose-50 text-rose-600',
  never: 'bg-gray-100 text-gray-500', stopped: 'bg-gray-100 text-gray-400',
};
const FILTERS = [['all', 'ทั้งหมด'], ['overdue', 'ค้างจ่าย'], ['soon', 'ใกล้ครบ'], ['paid', 'จ่ายแล้ว'], ['stopped', 'หยุดเช่า']] as const;
const input = 'w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-purple-600 outline-none bg-white';
const label = 'text-[11px] font-bold text-gray-500 pl-0.5';

async function post(body: unknown): Promise<{ ok?: boolean; error?: string }> {
  const r = await fetch('/api/manage/books', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return r.ok ? j : { error: j.error ?? 'บันทึกไม่สำเร็จ' };
}

export function BooksTab({ toast }: { toast: (t: string) => void }) {
  const [month, setMonth] = useState(todayTH().slice(0, 7));
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [custForm, setCustForm] = useState<'new' | Cust | null>(null);
  const [payFor, setPayFor] = useState<Cust | null>(null);
  const [entryForm, setEntryForm] = useState<null | 'income' | 'expense'>(null);

  const load = useCallback(async () => {
    setErr('');
    const r = await fetch(`/api/manage/books?month=${month}`, { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.error ?? 'โหลดข้อมูลไม่สำเร็จ'); return; }
    setData(j as Data);
  }, [month]);
  useEffect(() => { load(); }, [load]);

  async function act(body: unknown, okMsg: string) {
    setBusy(true);
    const r = await post(body);
    setBusy(false);
    if (r.error) { toast(r.error); return false; }
    toast(okMsg); await load(); return true;
  }

  const today = todayTH();
  const accActive = useMemo(() => new Map((data?.accounts ?? []).map((a) => [a.email, a.active])), [data]);
  const rows = useMemo(() => (data?.customers ?? []).map((c) => ({ c, st: payState(c, today) })), [data, today]);
  const shown = rows.filter(({ c, st }) => (filter === 'all' || st.key === filter || (filter === 'overdue' && st.key === 'never'))
    && (!q.trim() || `${c.name} ${c.contact} ${c.account_email}`.toLowerCase().includes(q.trim().toLowerCase())));

  const income = (data?.entries ?? []).filter((e) => e.kind === 'income').reduce((s, e) => s + e.amount, 0);
  const expense = (data?.entries ?? []).filter((e) => e.kind === 'expense').reduce((s, e) => s + e.amount, 0);
  const overdue = rows.filter(({ st }) => st.key === 'overdue' || st.key === 'never');
  const expected = rows.filter(({ c }) => c.active).reduce((s, { c }) => s + c.monthly_price, 0);
  const names = new Map((data?.customers ?? []).map((c) => [c.id, c.name]));
  const maxBar = Math.max(1, ...(data?.summary ?? []).flatMap((s) => [s.income, s.expense]));

  if (err) {
    return (
      <div className="main-card rounded-3xl border border-gray-100 p-6 space-y-3">
        <h2 className="text-base font-extrabold text-gray-900"><i className="fa-solid fa-book text-purple-600 mr-2" />บัญชีร้าน</h2>
        <p className="text-sm text-rose-600 font-bold">{err}</p>
        <button type="button" onClick={load} className="text-xs font-bold text-purple-700 hover:underline">ลองใหม่</button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* หัว: เดือน + ดาวน์โหลด */}
      <div className="main-card rounded-3xl border border-gray-100 p-4 md:p-5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div>
          <h2 className="text-base font-extrabold text-gray-900 flex items-center gap-2"><i className="fa-solid fa-book text-purple-600" />บัญชีร้าน</h2>
          <p className="text-xs text-gray-400">ลูกค้าเช่ารายเดือน · รับเงิน · รายรับรายจ่าย — ดาวน์โหลดเป็น Excel ได้</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-gray-50 border border-gray-200 rounded-xl">
            <button type="button" onClick={() => setMonth(addMonths(`${month}-01`, -1).slice(0, 7))} className="w-9 h-9 text-gray-500 hover:text-purple-700" aria-label="เดือนก่อน"><i className="fa-solid fa-chevron-left text-xs" /></button>
            <span className="text-sm font-extrabold text-gray-900 min-w-[120px] text-center">{monthLabel(month)}</span>
            <button type="button" onClick={() => setMonth(addMonths(`${month}-01`, 1).slice(0, 7))} disabled={month >= today.slice(0, 7)} className="w-9 h-9 text-gray-500 hover:text-purple-700 disabled:opacity-30" aria-label="เดือนถัดไป"><i className="fa-solid fa-chevron-right text-xs" /></button>
          </div>
          <a href={`/api/manage/books?month=${month}&export=xlsx`} className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-sm whitespace-nowrap">
            <i className="fa-solid fa-file-excel" />ดาวน์โหลด Excel
          </a>
        </div>
      </div>

      {/* ตัวเลขสรุป */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['รายรับเดือนนี้', baht(income), 'text-emerald-600', 'fa-arrow-down', `${(data?.entries ?? []).filter((e) => e.kind === 'income').length} รายการ`],
          ['รายจ่ายเดือนนี้', baht(expense), 'text-rose-600', 'fa-arrow-up', `${(data?.entries ?? []).filter((e) => e.kind === 'expense').length} รายการ`],
          ['กำไร', baht(income - expense), income - expense >= 0 ? 'text-purple-700' : 'text-rose-600', 'fa-scale-balanced', `คาดรายรับ/เดือน ${baht(expected)}`],
          ['ค้างจ่าย', `${overdue.length} คน`, overdue.length ? 'text-rose-600' : 'text-gray-900', 'fa-triangle-exclamation', `รวมประมาณ ${baht(overdue.reduce((s, { c }) => s + c.monthly_price, 0))}`],
        ].map(([l, v, cls, ic, sub]) => (
          <div key={l} className="main-card rounded-2xl border border-gray-100 p-4">
            <p className="text-[11px] font-bold text-gray-400 flex items-center justify-between">{l}<i className={`fa-solid ${ic} text-gray-300`} /></p>
            <p className={`text-xl font-extrabold mt-1 ${cls}`}>{data ? v : '…'}</p>
            <p className="text-[11px] text-gray-400 truncate">{sub}</p>
          </div>
        ))}
      </div>

      {/* กราฟ 12 เดือน */}
      {data && (
        <div className="main-card rounded-3xl border border-gray-100 p-4 md:p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold text-gray-900">รายรับ – รายจ่าย 12 เดือน</h3>
            <span className="text-[11px] text-gray-400 flex gap-3"><span><i className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-500 mr-1" />รายรับ</span><span><i className="inline-block w-2.5 h-2.5 rounded-sm bg-rose-400 mr-1" />รายจ่าย</span></span>
          </div>
          <div className="flex items-end gap-1.5 sm:gap-2 h-32">
            {data.summary.map((s) => (
              <button type="button" key={s.month} onClick={() => setMonth(s.month)} title={`${monthLabel(s.month)} · รับ ${baht(s.income)} · จ่าย ${baht(s.expense)}`}
                className={`flex-1 h-full flex flex-col justify-end items-center gap-1 rounded-lg ${s.month === month ? 'bg-purple-50' : ''}`}>
                <div className="w-full flex items-end justify-center gap-0.5 flex-1">
                  <span className="w-1/3 max-w-[14px] bg-emerald-500 rounded-t" style={{ height: `${(s.income / maxBar) * 100}%`, minHeight: s.income ? 3 : 0 }} />
                  <span className="w-1/3 max-w-[14px] bg-rose-400 rounded-t" style={{ height: `${(s.expense / maxBar) * 100}%`, minHeight: s.expense ? 3 : 0 }} />
                </div>
                <span className={`text-[9px] sm:text-[10px] ${s.month === month ? 'text-purple-700 font-bold' : 'text-gray-400'}`}>{THAI_MONTHS_SHORT[Number(s.month.slice(5)) - 1]}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ลูกค้า */}
      <div className="main-card rounded-3xl border border-gray-100 p-4 md:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-gray-900">ลูกค้าเช่ารายเดือน <span className="text-gray-400 font-medium">({rows.filter(({ c }) => c.active).length} คนที่ยังเช่า)</span></h3>
          <button type="button" onClick={() => setCustForm('new')} className="inline-flex items-center justify-center gap-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-sm"><i className="fa-solid fa-user-plus" />เพิ่มลูกค้า</button>
        </div>
        {custForm && <CustomerForm item={custForm === 'new' ? null : custForm} emails={(data?.accounts ?? []).map((a) => a.email)} busy={busy}
          onCancel={() => setCustForm(null)}
          onSave={async (payload, firstPay) => {
            const ok = custForm === 'new'
              ? await act({ action: 'customer.add', data: payload, firstPay }, firstPay ? 'เพิ่มลูกค้า + บันทึกรับเงินเดือนแรกแล้ว' : 'เพิ่มลูกค้าแล้ว')
              : await act({ action: 'customer.update', id: custForm.id, data: payload }, 'บันทึกแล้ว');
            if (ok) setCustForm(null);
          }} />}

        <div className="flex flex-col sm:flex-row gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 ค้นหาชื่อ / ติดต่อ / อีเมล" className={`${input} sm:max-w-xs`} />
          <div className="flex gap-1.5 overflow-x-auto">
            {FILTERS.map(([k, l]) => {
              const n = k === 'all' ? rows.length : rows.filter(({ st }) => st.key === k || (k === 'overdue' && st.key === 'never')).length;
              return <button type="button" key={k} onClick={() => setFilter(k)} className={`whitespace-nowrap text-[11px] font-bold px-3 py-1.5 rounded-xl border ${filter === k ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200'}`}>{l} <span className="opacity-60">{n}</span></button>;
            })}
          </div>
        </div>

        {!data ? <p className="text-center text-xs text-gray-400 py-8">กำลังโหลด…</p>
          : !shown.length ? <p className="text-center text-xs text-gray-400 py-8">{rows.length ? 'ไม่พบลูกค้าตามเงื่อนไข' : 'ยังไม่มีลูกค้า — กด "เพิ่มลูกค้า" เพื่อเริ่มจดว่าใครเช่าเดือนละเท่าไหร่'}</p>
          : (
            <div className="border border-gray-100 rounded-2xl overflow-hidden">
              {/* หัวตาราง (จอใหญ่) */}
              <div className="hidden md:grid grid-cols-[1.4fr_1.3fr_.8fr_.9fr_1fr_auto] gap-3 px-4 py-2.5 bg-gray-50 text-[11px] font-bold text-gray-400">
                <span>ลูกค้า</span><span>อีเมลขอรหัส</span><span className="text-right">ค่าเช่า/เดือน</span><span>จ่ายถึง</span><span>สถานะ</span><span className="w-[178px]" />
              </div>
              {shown.map(({ c, st }) => {
                const linked = c.account_email ? accActive.get(c.account_email.toLowerCase()) : undefined;
                return (
                  <div key={c.id} className={`border-t border-gray-100 first:border-t-0 ${c.active ? '' : 'opacity-60'}`}>
                    <div className="grid grid-cols-2 md:grid-cols-[1.4fr_1.3fr_.8fr_.9fr_1fr_auto] gap-x-3 gap-y-1.5 px-4 py-3 items-center text-sm">
                      <div className="min-w-0 col-span-2 md:col-span-1">
                        <p className="font-bold text-gray-900 truncate">{c.name}</p>
                        <p className="text-[11px] text-gray-400 truncate">{c.contact || '—'}{c.note ? ` · ${c.note}` : ''}</p>
                      </div>
                      <div className="min-w-0 col-span-2 md:col-span-1 text-xs text-gray-600 truncate">
                        {c.account_email ? <>{c.account_email}{linked === false && <span className="ml-1.5 text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">ระงับอยู่</span>}</> : <span className="text-gray-300">ไม่ได้ผูกอีเมล</span>}
                      </div>
                      <div className="md:text-right font-extrabold text-gray-900">{baht(c.monthly_price)}<span className="md:hidden text-[11px] text-gray-400 font-medium"> /เดือน</span></div>
                      <div className="text-xs text-gray-600 text-right md:text-left">จ่ายถึง {thDate(c.paid_until)}</div>
                      <div><span className={`inline-block text-[11px] font-bold px-2 py-1 rounded-lg ${PILL[st.key]}`}>{st.key === 'paid' ? '✓ ' : st.key === 'overdue' ? '⚠ ' : ''}{st.label}</span></div>
                      <div className="flex gap-1.5 justify-end col-span-2 md:col-span-1 md:w-[178px]">
                        <button type="button" onClick={() => setPayFor(payFor?.id === c.id ? null : c)} className="text-[11px] font-bold px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"><i className="fa-solid fa-hand-holding-dollar mr-1" />รับเงิน</button>
                        {c.account_email && linked !== undefined && (
                          <button type="button" disabled={busy} onClick={() => act({ action: 'lock', id: c.id, active: !linked }, linked ? 'ระงับการขอรหัสของลูกค้าคนนี้แล้ว' : 'เปิดการขอรหัสแล้ว')}
                            title={linked ? 'ระงับการขอรหัส (เช่น ค้างจ่าย)' : 'เปิดให้ขอรหัสได้อีกครั้ง'} className={`text-[11px] font-bold w-8 h-8 rounded-xl border ${linked ? 'border-gray-200 text-gray-500 hover:bg-rose-50 hover:text-rose-600' : 'border-rose-200 bg-rose-50 text-rose-600'}`}>
                            <i className={`fa-solid ${linked ? 'fa-lock-open' : 'fa-lock'}`} />
                          </button>
                        )}
                        <button type="button" onClick={() => setCustForm(c)} title="แก้ไข" className="text-[11px] w-8 h-8 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50"><i className="fa-solid fa-pen" /></button>
                        <button type="button" disabled={busy} onClick={() => { if (confirm(`ลบลูกค้า "${c.name}"?\n(ประวัติรับเงินยังอยู่ในรายรับ)`)) act({ action: 'customer.delete', id: c.id }, 'ลบลูกค้าแล้ว'); }} title="ลบ" className="text-[11px] w-8 h-8 rounded-xl border border-gray-200 text-gray-400 hover:bg-rose-50 hover:text-rose-600"><i className="fa-solid fa-trash" /></button>
                      </div>
                    </div>
                    {payFor?.id === c.id && <PayForm c={c} busy={busy} onCancel={() => setPayFor(null)}
                      onSave={async (months, amount, date, note) => { if (await act({ action: 'pay', id: c.id, months, amount, date, note }, `บันทึกรับเงิน ${baht(amount)} แล้ว`)) setPayFor(null); }} />}
                  </div>
                );
              })}
            </div>
          )}
      </div>

      {/* รายรับ / รายจ่ายของเดือน */}
      <div className="main-card rounded-3xl border border-gray-100 p-4 md:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-gray-900">รายรับ – รายจ่าย · {monthLabel(month)}</h3>
          <div className="flex gap-2">
            <button type="button" onClick={() => setEntryForm('income')} className="flex-1 sm:flex-none text-xs font-bold px-3.5 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"><i className="fa-solid fa-plus mr-1" />รายรับ</button>
            <button type="button" onClick={() => setEntryForm('expense')} className="flex-1 sm:flex-none text-xs font-bold px-3.5 py-2 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100"><i className="fa-solid fa-minus mr-1" />รายจ่าย</button>
          </div>
        </div>
        {entryForm && <EntryForm kind={entryForm} month={month} busy={busy} onCancel={() => setEntryForm(null)}
          onSave={async (b) => { if (await act({ action: 'entry.add', kind: entryForm, ...b }, entryForm === 'income' ? 'บันทึกรายรับแล้ว' : 'บันทึกรายจ่ายแล้ว')) setEntryForm(null); }} />}
        {!data ? null : !data.entries.length ? <p className="text-center text-xs text-gray-400 py-8">ยังไม่มีรายการในเดือนนี้ · รับเงินจากลูกค้าจะขึ้นที่นี่อัตโนมัติ</p> : (
          <div className="border border-gray-100 rounded-2xl overflow-hidden">
            <div className="hidden md:grid grid-cols-[.7fr_1.1fr_1.8fr_.9fr_auto] gap-3 px-4 py-2.5 bg-gray-50 text-[11px] font-bold text-gray-400">
              <span>วันที่</span><span>หมวด</span><span>รายละเอียด</span><span className="text-right">จำนวน</span><span className="w-8" />
            </div>
            {data.entries.map((e) => (
              <div key={e.id} className="grid grid-cols-[1fr_auto] md:grid-cols-[.7fr_1.1fr_1.8fr_.9fr_auto] gap-x-3 gap-y-0.5 px-4 py-2.5 items-center text-sm border-t border-gray-100 first:border-t-0">
                <span className="text-xs text-gray-500 md:order-none order-3">{thDate(e.entry_date)}</span>
                <span className="text-xs font-bold text-gray-700 order-1 md:order-none">{e.category || (e.kind === 'income' ? 'รายรับ' : 'รายจ่าย')}</span>
                <span className="text-xs text-gray-500 truncate order-4 md:order-none col-span-2 md:col-span-1">{e.customer_id ? `👤 ${names.get(e.customer_id) ?? 'ลูกค้า'} · ` : ''}{e.note}{e.months ? ` (${e.months} เดือน)` : ''}</span>
                <span className={`text-right font-extrabold order-2 md:order-none ${e.kind === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}>{e.kind === 'income' ? '+' : '−'}{baht(e.amount)}</span>
                <button type="button" disabled={busy} onClick={() => { if (confirm('ลบรายการนี้?' + (e.customer_id ? '\n(วันที่จ่ายถึงของลูกค้าไม่ถูกย้อนกลับ แก้ได้ที่ปุ่มแก้ไขลูกค้า)' : ''))) act({ action: 'entry.delete', id: e.id }, 'ลบรายการแล้ว'); }}
                  className="hidden md:block w-8 h-8 rounded-xl text-gray-300 hover:text-rose-600 hover:bg-rose-50" title="ลบ"><i className="fa-solid fa-trash text-xs" /></button>
              </div>
            ))}
            <div className="flex justify-between gap-3 px-4 py-3 bg-gray-50 text-sm font-extrabold">
              <span className="text-gray-500">รวมเดือนนี้</span>
              <span><span className="text-emerald-600">+{baht(income)}</span> <span className="text-rose-600 ml-2">−{baht(expense)}</span> <span className="text-purple-700 ml-2">= {baht(income - expense)}</span></span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** ฟอร์มเพิ่ม / แก้ไขลูกค้า */
function CustomerForm({ item, emails, busy, onSave, onCancel }: {
  item: Cust | null; emails: string[]; busy: boolean; onCancel: () => void;
  onSave: (d: Omit<Cust, 'id'>, firstPay: boolean) => void;
}) {
  const [f, setF] = useState({
    name: item?.name ?? '', contact: item?.contact ?? '', account_email: item?.account_email ?? '', monthly_price: item ? String(item.monthly_price) : '',
    paid_until: item?.paid_until ?? '', note: item?.note ?? '', active: item?.active ?? true,
  });
  const [firstPay, setFirstPay] = useState(true);
  return (
    <div className="bg-purple-50/50 border border-purple-100 rounded-2xl p-3 md:p-4 space-y-3">
      <p className="text-xs font-extrabold text-purple-800">{item ? `แก้ไขลูกค้า: ${item.name}` : 'เพิ่มลูกค้าใหม่'}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1"><span className={label}>ชื่อลูกค้า *</span><input className={input} value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="เช่น คุณมายด์" /></label>
        <label className="space-y-1"><span className={label}>ติดต่อ (LINE / เบอร์)</span><input className={input} value={f.contact} maxLength={120} onChange={(e) => setF({ ...f, contact: e.target.value })} placeholder="@mild หรือ 08x-xxx-xxxx" /></label>
        <label className="space-y-1"><span className={label}>อีเมลขอรหัสที่ให้ลูกค้า</span>
          <input className={input} value={f.account_email} list="books-emails" maxLength={120} onChange={(e) => setF({ ...f, account_email: e.target.value })} placeholder="เลือกจากรายการ หรือพิมพ์" />
          <datalist id="books-emails">{emails.map((e) => <option key={e} value={e} />)}</datalist>
        </label>
        <label className="space-y-1"><span className={label}>ค่าเช่าต่อเดือน (บาท) *</span><input className={input} inputMode="decimal" value={f.monthly_price} onChange={(e) => setF({ ...f, monthly_price: e.target.value.replace(/[^\d.]/g, '') })} placeholder="เช่น 99" /></label>
        {item ? (
          <label className="space-y-1"><span className={label}>จ่ายแล้วถึงวันที่</span><input type="date" className={input} value={f.paid_until} onChange={(e) => setF({ ...f, paid_until: e.target.value })} /></label>
        ) : (
          <label className="flex items-center gap-2 text-sm text-gray-700 sm:pt-5"><input type="checkbox" className="w-4 h-4 accent-purple-600" checked={firstPay} onChange={(e) => setFirstPay(e.target.checked)} />รับเงินเดือนแรกแล้ว (บันทึกเป็นรายรับ + จ่ายถึงอีก 1 เดือน)</label>
        )}
        <label className="space-y-1"><span className={label}>หมายเหตุ</span><input className={input} value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="เช่น Netflix 1 จอ" /></label>
        {item && <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" className="w-4 h-4 accent-purple-600" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />ยังเช่าอยู่ (เอาติ๊กออก = หยุดเช่า เก็บประวัติไว้)</label>}
      </div>
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onCancel} className="text-xs font-bold px-4 py-2 rounded-xl border border-gray-200 bg-white text-gray-600">ยกเลิก</button>
        <button type="button" disabled={busy || !f.name.trim() || f.monthly_price === ''} onClick={() => onSave({ ...f, monthly_price: Number(f.monthly_price) || 0, paid_until: f.paid_until || null }, !item && firstPay)}
          className="text-xs font-bold px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-50">{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
      </div>
    </div>
  );
}

/** ฟอร์มรับเงินค่าเช่า: เลือกจำนวนเดือน → ยอดคำนวณให้ แก้ได้ */
function PayForm({ c, busy, onSave, onCancel }: { c: Cust; busy: boolean; onCancel: () => void; onSave: (months: number, amount: number, date: string, note: string) => void }) {
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState(String(c.monthly_price || ''));
  const [date, setDate] = useState(todayTH());
  const [note, setNote] = useState('');
  const until = addMonths(c.paid_until ?? date, months);
  return (
    <div className="mx-3 mb-3 bg-emerald-50/60 border border-emerald-100 rounded-2xl p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-bold text-emerald-800 mr-1">จ่ายกี่เดือน:</span>
        {[1, 2, 3, 6, 12].map((m) => (
          <button type="button" key={m} onClick={() => { setMonths(m); setAmount(String(Math.round(c.monthly_price * m * 100) / 100)); }}
            className={`text-[11px] font-bold px-3 py-1.5 rounded-xl border ${months === m ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-gray-600 border-gray-200'}`}>{m} เดือน</button>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="space-y-1"><span className={label}>จำนวนเงิน (บาท)</span><input className={input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} /></label>
        <label className="space-y-1"><span className={label}>วันที่รับเงิน</span><input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="space-y-1"><span className={label}>หมายเหตุ</span><input className={input} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="เช่น โอน KBank" /></label>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <p className="text-[11px] text-emerald-800">หลังบันทึก: จ่ายถึง <b>{thDate(until)}</b> (ต่อจาก{c.paid_until ? `วันที่จ่ายถึงเดิม ${thDate(c.paid_until)}` : 'วันที่รับเงิน'})</p>
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={onCancel} className="text-xs font-bold px-4 py-2 rounded-xl border border-gray-200 bg-white text-gray-600">ยกเลิก</button>
          <button type="button" disabled={busy || !(Number(amount) > 0)} onClick={() => onSave(months, Number(amount), date, note)} className="text-xs font-bold px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50">{busy ? 'กำลังบันทึก…' : 'บันทึกรับเงิน'}</button>
        </div>
      </div>
    </div>
  );
}

/** ฟอร์มเพิ่มรายรับ / รายจ่ายทั่วไป */
function EntryForm({ kind, month, busy, onSave, onCancel }: { kind: 'income' | 'expense'; month: string; busy: boolean; onCancel: () => void; onSave: (b: { category: string; amount: number; date: string; note: string }) => void }) {
  const cats = kind === 'income' ? INCOME_CATS : EXPENSE_CATS;
  const today = todayTH();
  const [category, setCategory] = useState(cats[0]);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today.startsWith(month) ? today : `${month}-01`);
  const [note, setNote] = useState('');
  return (
    <div className={`border rounded-2xl p-3 space-y-3 ${kind === 'income' ? 'bg-emerald-50/60 border-emerald-100' : 'bg-rose-50/60 border-rose-100'}`}>
      <p className={`text-xs font-extrabold ${kind === 'income' ? 'text-emerald-800' : 'text-rose-700'}`}>{kind === 'income' ? 'เพิ่มรายรับ' : 'เพิ่มรายจ่าย'}</p>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <label className="space-y-1"><span className={label}>หมวด</span><select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>{cats.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="space-y-1"><span className={label}>จำนวนเงิน (บาท)</span><input className={input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" /></label>
        <label className="space-y-1"><span className={label}>วันที่</span><input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="space-y-1"><span className={label}>รายละเอียด</span><input className={input} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={kind === 'income' ? 'เช่น ขายรหัส Disney+' : 'เช่น ค่า Netflix Premium'} /></label>
      </div>
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onCancel} className="text-xs font-bold px-4 py-2 rounded-xl border border-gray-200 bg-white text-gray-600">ยกเลิก</button>
        <button type="button" disabled={busy || !(Number(amount) > 0)} onClick={() => onSave({ category, amount: Number(amount), date, note })}
          className={`text-xs font-bold px-4 py-2 rounded-xl text-white disabled:opacity-50 ${kind === 'income' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'}`}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
      </div>
    </div>
  );
}
