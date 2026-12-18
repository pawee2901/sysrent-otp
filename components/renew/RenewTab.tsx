'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CARD_BTN_MAX, MSG_MAX, RENEW_MSGS, SAMPLE_VARS, VAR_LABEL, cardLinkOk, renderMsg, type CardButton, type MsgKey } from '@/lib/renew-messages';

/** แท็บ "แจ้งต่อเมล" ในหลังบ้านเว็บ OTP — ฟังก์ชันเสริมที่ซื้อจาก SysRent (API: /api/manage/renew) */

type Pkg = { id: string; name: string; price: number; agent_price: number | null; days: number; active: boolean; sort: number };   // agent_price null = ราคาเดียวกับลูกค้า (0050)
type Cust = {
  id: string; customer_email: string; shop_email: string; package_id: string | null; line_user_id: string | null; line_name: string;
  link_code: string; expires_on: string; note: string; status: 'active' | 'cancelled'; reminded_for: string | null; removed_at: string | null; renewed_count: number;
  kind?: 'fam' | 'main';   // fam = อยู่ในเมลร้าน · main = แอคหลัก (0044)
  tier?: 'customer' | 'agent';   // ตัวแทนได้ราคาตัวแทน (0050)
};
type Term = { months: number; price: number; agent_price: number | null };
const NO_TERMS: Term[] = [];   // ค่าคงที่ (กัน useEffect รีเซ็ตช่องที่กำลังแก้ทุกครั้งที่ render)
type Fam = { id: string; email: string; label: string; size: number; note: string };   // size 0 = ค่า "1 fam ใส่ได้กี่เมล" ของร้าน
type Pay = { id: string; customer_id: string; package_id: string | null; amount: number; fee: number; readd: boolean; status: 'pending' | 'slip'; created_at: string; expires_at: string; last_error: string | null;
  items?: { customer_id: string; package_id: string | null; price: number; months?: number }[] | null };   // months = ต่อหลายเดือน   // ใบแจ้งยอดรวมหลายเมล (0044)
type Settings = {
  has_token: boolean; has_secret: boolean; has_slip2go: boolean; line_oa_id: string; forward_webhook: string; slip_mode: 'chat' | 'sysrent'; slip2go_url: string;
  promptpay_id: string; pay_name: string; pay_note: string; receiver_account: string; amount_extra: number;
  remind_days: number; remind_time: string; grace_days: number; late_fee: number; removed_fee: number; fam_size: number; admin_code: string; last_cron: string | null;
  change_customer: boolean; change_agent: boolean;   // ปุ่ม "เปลี่ยนเป็น…" ในการ์ดเตือน
};
type Data = {
  ready: boolean; owned: boolean; expires_at: string | null; buyUrl: string; error?: string; today?: string; webhookUrl?: string;
  terms?: Record<string, Term[]>; renew_from?: 'auto' | 'expiry';   // ราคาต่อหลายเดือนของแต่ละแพ็ก · วิธีนับวันหมดอายุ
  messages?: Record<string, string>; line_add_friend?: string; card_buttons?: CardButton[];   // ข้อความที่ร้านแก้เอง · ลิงก์แอดไลน์ร้าน (ใช้ในตัวอย่าง)
  settings?: Settings; admins?: string[]; packages?: Pkg[]; fams?: Fam[]; customers?: Cust[]; payments?: Pay[]; logs?: { id: number; created_at: string; title: string; body: string }[];
};
type Sub = 'customers' | 'packages' | 'settings' | 'messages' | 'log';

const card = 'main-card rounded-3xl border border-gray-100 p-5 md:p-6 space-y-4';
const inp = 'w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none bg-white';
const lbl = 'text-xs font-bold text-gray-700';
const btn = 'bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-sm inline-flex items-center justify-center gap-1.5';
const btnSm = 'text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 inline-flex items-center gap-1 disabled:opacity-50';
const TH_M = ['', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const dTh = (ymd: string) => { const [y, m, d] = ymd.slice(0, 10).split('-').map(Number); return y ? `${d} ${TH_M[m]} ${(y + 543) % 100}` : ymd; };
const tTh = (iso: string) => new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const baht = (n: number) => '฿' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
const addDays = (ymd: string, n: number) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** ราคาที่รายการนี้จ่าย: ตัวแทนใช้ราคาตัวแทน (ถ้าตั้งไว้) */
const addMonths = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1 + n, 1));
  f.setUTCDate(Math.min(d, new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate()));
  return f.toISOString().slice(0, 10);
};
/** วันหมดอายุใหม่ (ตรงกับ nextExpiry ใน lib/renew.ts) — expiry = นับจากวันหมดอายุเดิมเสมอ (วันที่เดิม) */
const nextExp = (mode: Data['renew_from'], expires: string, today: string, days: number) =>
  mode === 'expiry' ? (days % 30 === 0 ? addMonths(expires, days / 30) : addDays(expires, days)) : addDays(expires > today ? expires : today, days);
const priceFor = (tier: Cust['tier'], p: Pkg) => (tier === 'agent' && p.agent_price !== null ? p.agent_price : p.price);

async function call(body: Record<string, unknown>) {
  const r = await fetch('/api/manage/renew', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, ...j } as { ok: boolean; error?: string; [k: string]: unknown };
}

export function RenewTab({ toast }: { toast: (t: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [sub, setSub] = useState<Sub>('customers');
  const load = useCallback(async () => {
    const r = await fetch('/api/manage/renew', { cache: 'no-store' });
    setData(await r.json().catch(() => ({ ready: false, owned: false, expires_at: null, buyUrl: '', error: 'โหลดข้อมูลไม่สำเร็จ' })));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!data) return <div className={card}><p className="text-xs text-gray-400"><i className="fa-solid fa-spinner fa-spin mr-1" />กำลังโหลด…</p></div>;

  const head = (
    <div className="main-card rounded-3xl border border-pink-100 p-5 md:p-6 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-pink-50 to-purple-50">
      <div>
        <h2 className="text-base font-extrabold text-gray-900"><i className="fa-solid fa-rotate text-pink-600 mr-1.5" />ระบบแจ้งต่อเมล (LINE)</h2>
        <p className="text-xs text-gray-500 mt-1">เตือนลูกค้าต่ออายุเมล fam ผ่าน LINE OA ของร้าน · QR พร้อมเพย์ยอดพอดี · ส่งสลิปในแชทแล้วต่อวันให้ · เลยกำหนดแจ้งให้ลบเมล</p>
      </div>
      <div className="flex items-center gap-2">
        {data.expires_at && <span className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${data.owned ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
          {data.owned ? 'ใช้ได้ถึง' : 'หมดอายุ'} {new Date(data.expires_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
        <a href={data.buyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 bg-white hover:bg-purple-100 px-2.5 py-1 rounded-lg border border-purple-100">
          <i className="fa-solid fa-cart-shopping" />{data.owned ? 'ต่ออายุ' : 'ซื้อ ฿49/เดือน'}</a>
      </div>
    </div>
  );

  if (!data.ready) return <div className="space-y-5">{head}<div className={card}><p className="text-xs text-red-600">{data.error}</p></div></div>;
  if (!data.owned) return (
    <div className="space-y-5">{head}
      <div className={card}>
        <h3 className="text-sm font-extrabold text-gray-900">ใช้งานอย่างไร</h3>
        <ol className="text-xs text-gray-600 space-y-1.5 list-decimal pl-5">
          <li>เพิ่มแพ็กเกจ (เช่น YouTube 1 เดือน ฿59 / 30 วัน) และเพิ่มลูกค้า (เมลลูกค้า · เมลร้าน fam · วันหมดอายุ) → ได้รหัสผูกแชท เช่น R33568</li>
          <li>ลูกค้าพิมพ์รหัสในแชท LINE OA ของร้าน เพื่อผูกบัญชี</li>
          <li>ก่อนหมดอายุ ระบบส่งการ์ดเตือนพร้อมปุ่มต่ออายุ → ลูกค้าได้ QR พร้อมเพย์ยอดพอดี → ส่งสลิปในแชท</li>
          <li>แอดมินกด &quot;ยืนยันรับเงิน&quot; (หรือให้ SysRent ตรวจสลิปอัตโนมัติ 0.30 บาท/ครั้ง) → วันหมดอายุเลื่อนให้อัตโนมัติ</li>
          <li>เลยกำหนดแล้วไม่ต่อ ระบบแจ้งแอดมินทาง LINE / Discord ให้ลบเมลออกจาก fam</li>
        </ol>
        <a href={data.buyUrl} target="_blank" rel="noreferrer" className={btn}><i className="fa-solid fa-cart-shopping" />ซื้อที่เว็บ SysRent</a>
      </div>
    </div>
  );

  const s = data.settings!;
  const notReady = !s.has_token || !s.has_secret;
  const subs: { id: Sub; label: string; icon: string }[] = [
    { id: 'customers', label: `ลูกค้า (${data.customers!.length})`, icon: 'fa-solid fa-users' },
    { id: 'packages', label: 'แพ็กเกจ', icon: 'fa-solid fa-box' },
    { id: 'settings', label: 'ตั้งค่า LINE / รับเงิน', icon: 'fa-solid fa-gear' },
    { id: 'messages', label: 'ข้อความถึงลูกค้า', icon: 'fa-solid fa-comment-dots' },
    { id: 'log', label: 'แจ้งเตือนล่าสุด', icon: 'fa-solid fa-bell' },
  ];
  return (
    <div className="space-y-5">
      {head}
      {notReady && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800"><i className="fa-solid fa-triangle-exclamation mr-1" />ยังไม่ได้เชื่อม LINE OA — ไปที่ <button type="button" className="underline font-bold" onClick={() => setSub('settings')}>ตั้งค่า LINE / รับเงิน</button> ใส่ Channel access token และ Channel secret แล้วตั้ง Webhook</div>}
      <div className="flex gap-2 overflow-x-auto">
        {subs.map((x) => <button key={x.id} type="button" onClick={() => setSub(x.id)} className={`tab-btn ${sub === x.id ? 'active' : 'inactive'} border rounded-xl px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 flex-shrink-0`}><i className={x.icon} />{x.label}</button>)}
      </div>
      {sub === 'customers' && <Customers data={data} reload={load} toast={toast} />}
      {sub === 'packages' && <Packages pkgs={data.packages!} terms={data.terms ?? {}} renewFrom={data.renew_from ?? 'auto'} reload={load} toast={toast} />}
      {sub === 'settings' && <SettingsCard data={data} reload={load} toast={toast} />}
      {sub === 'messages' && <MessagesCard data={data} reload={load} toast={toast} />}
      {sub === 'log' && <div className={card}>
        <h3 className="text-sm font-extrabold text-gray-900">แจ้งเตือนล่าสุด</h3>
        {!data.logs!.length && <p className="text-xs text-gray-400">ยังไม่มี</p>}
        <ul className="divide-y divide-gray-100">{data.logs!.map((l) => (
          <li key={l.id} className="py-2.5"><div className="flex justify-between gap-2"><b className="text-xs text-gray-800">{l.title}</b><span className="text-[10px] text-gray-400 flex-shrink-0">{tTh(l.created_at)}</span></div>
            {l.body && <p className="text-[11px] text-gray-500 whitespace-pre-line mt-0.5">{l.body}</p>}</li>))}</ul>
      </div>}
    </div>
  );
}

// ---------------------------------------------------------------- ลูกค้า
function Customers({ data, reload, toast }: { data: Data; reload: () => Promise<void>; toast: (t: string) => void }) {
  const pkgs = data.packages!, list = data.customers!, pays = data.payments!, s = data.settings!, today = data.today!;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'soon' | 'late' | 'unlinked' | 'stopped'>('all');
  const [view, setView] = useState<'list' | 'fam'>('list');   // รายชื่อเรียงวันหมด / แยกตามแฟม (แบบเว็บ mymuay)
  const [edit, setEdit] = useState<Cust | 'new' | null>(null);
  const [preFam, setPreFam] = useState('');   // เพิ่มลูกค้าจากหัวแฟม → ใส่เมลแฟมให้เลย
  const [famEdit, setFamEdit] = useState<Fam | 'new' | null>(null);
  const fams = useMemo(() => data.fams ?? [], [data.fams]);
  const famByEmail = useMemo(() => new Map(fams.map((f) => [f.email, f])), [fams]);
  const capOf = useCallback((email: string) => famByEmail.get(email)?.size || s.fam_size, [famByEmail, s.fam_size]);
  const [share, setShare] = useState<string | null>(null);
  const [renewing, setRenewing] = useState<Cust | null>(null);
  const [busy, setBusy] = useState('');
  const pkgName = (id: string | null) => pkgs.find((p) => p.id === id)?.name ?? '—';
  const byId = useMemo(() => new Map(list.map((c) => [c.id, c])), [list]);
  const famUse = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of list) if (c.status === 'active' && c.kind !== 'main' && c.shop_email) m.set(c.shop_email, (m.get(c.shop_email) ?? 0) + 1);
    return m;
  }, [list]);

  const shown = list.filter((c) => {
    const left = daysBetween(today, c.expires_on);
    if (q && !`${c.customer_email} ${c.shop_email} ${c.line_name} ${c.link_code} ${c.note} ${c.tier === 'agent' ? 'ตัวแทน' : 'ลูกค้า'}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === 'active') return c.status === 'active' && left >= 0 && !c.removed_at;
    if (filter === 'soon') return c.status === 'active' && left >= 0 && left <= s.remind_days;
    if (filter === 'late') return c.status === 'active' && (left < 0 || !!c.removed_at);
    if (filter === 'unlinked') return !c.line_user_id;
    if (filter === 'stopped') return c.status !== 'active';
    return true;
  });

  async function op(c: Cust, o: string, confirmMsg?: string) {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setBusy(c.id + o);
    const r = await call({ action: 'cust_op', id: c.id, op: o });
    setBusy('');
    toast(r.ok ? 'เรียบร้อย' : r.error ?? 'ไม่สำเร็จ');
    if (r.ok) reload();
  }
  // กด "ยืนยันรับเงิน" → ดูวันหมดอายุใหม่ของแต่ละเมลก่อน แก้วันได้ (ต่อช้า / ต่อล่วงหน้า แต่อยากได้วันที่เดิม)
  const [confirming, setConfirming] = useState<{ p: Pay; items: { customer_id: string; email: string; package: string; expires_on: string; until: string }[]; until: Record<string, string> } | null>(null);
  async function pay(p: Pay, ok: boolean, until?: Record<string, string>) {
    if (!ok && !confirm('ยืนยันว่าสลิปไม่ผ่าน? ระบบจะแจ้งลูกค้าทาง LINE')) return;
    setBusy(p.id);
    if (ok && !until) {
      const pv = await call({ action: 'pay_preview', id: p.id });
      setBusy('');
      if (!pv.ok) { toast(pv.error ?? 'ไม่สำเร็จ'); reload(); return; }
      const items = pv.items as NonNullable<typeof confirming>['items'];
      setConfirming({ p, items, until: Object.fromEntries(items.map((it) => [it.customer_id, it.until])) });
      return;
    }
    // ส่งเฉพาะวันที่แก้ไป — ที่ไม่ได้แก้ให้ระบบคำนวณตามการตั้งค่า
    const changed = until && confirming ? Object.fromEntries(Object.entries(until).filter(([id, v]) => v && v !== confirming.items.find((x) => x.customer_id === id)?.until)) : {};
    const r = await call({ action: ok ? 'pay_confirm' : 'pay_reject', id: p.id, ...(ok && Object.keys(changed).length ? { until: changed } : {}) });
    setBusy('');
    if (ok) setConfirming(null);
    toast(r.ok ? (ok ? `ต่ออายุแล้ว ใช้ได้ถึง ${dTh(String(r.until))} — แจ้งลูกค้าแล้ว` : 'แจ้งลูกค้าแล้ว') : r.error ?? 'ไม่สำเร็จ');
    if (r.ok) reload();
  }

  const slips = pays.filter((p) => p.status === 'slip');
  const renderRow = (c: Cust) => {
            const left = daysBetween(today, c.expires_on);
    const waiting = pays.find((p) => p.customer_id === c.id && p.status === 'pending');
    const late = left < -s.grace_days;
    return (
      <div key={c.id} className={`rounded-2xl border p-3.5 ${c.status !== 'active' ? 'border-gray-100 bg-gray-50 opacity-75' : left < 0 ? 'border-red-200 bg-red-50/40' : left <= s.remind_days ? 'border-amber-200 bg-amber-50/40' : 'border-gray-100 bg-white'}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-bold text-gray-900 break-all">{c.customer_email}</div>
            <div className="text-[11px] text-gray-500 mt-0.5">{c.kind === 'main' ? '👑 แอคหลัก' : `fam: ${c.shop_email || '—'}`} · {pkgName(c.package_id)}{(() => { const p = pkgs.find((x) => x.id === c.package_id); return p ? ` ${baht(priceFor(c.tier, p))}` : ''; })()} · ต่อแล้ว {c.renewed_count} ครั้ง{c.note ? ` · ${c.note}` : ''}</div>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {c.tier === 'agent' && <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700"><i className="fa-solid fa-handshake" /> ตัวแทน</span>}
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${left < 0 ? 'bg-red-100 text-red-700' : left <= s.remind_days ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>
                {left > 0 ? `หมด ${dTh(c.expires_on)} (อีก ${left} วัน)` : left === 0 ? 'หมดวันนี้' : `หมดแล้ว ${dTh(c.expires_on)} (${-left} วัน)`}</span>
              {c.line_user_id ? <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700"><i className="fa-brands fa-line" /> ผูกแล้ว {c.line_name}</span>
                : <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-gray-100 text-gray-600">ยังไม่ผูก · รหัส {c.link_code}</span>}
              {c.reminded_for === c.expires_on && <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-50 text-sky-700">เตือนแล้ว</span>}
              {waiting && <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700">รอโอน {baht(waiting.amount)}</span>}
              {c.removed_at && <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-red-100 text-red-700">{kindOf(c).removed}</span>}
              {!c.removed_at && c.status === 'active' && late && <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-red-600 text-white">เลยกำหนด — {c.kind === 'main' ? 'ระงับแอคได้' : 'ลบเมลได้'}</span>}
              {c.status !== 'active' && <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-gray-200 text-gray-700">หยุดแล้ว</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          <button type="button" className={btnSm} onClick={() => setRenewing(c)}><i className="fa-solid fa-rotate" />ต่อเอง</button>
          {c.status === 'active' && <button type="button" className={btnSm} disabled={!!busy || !c.line_user_id} title={c.line_user_id ? '' : 'ลูกค้ายังไม่ผูก LINE'} onClick={() => op(c, 'remind')}><i className="fa-solid fa-paper-plane" />ส่งเตือนตอนนี้</button>}
          {!c.line_user_id && <button type="button" className={btnSm} onClick={() => setShare(shareText(data, c))}><i className="fa-solid fa-copy" />ส่งรหัส</button>}
          <button type="button" className={btnSm} onClick={() => setEdit(c)}><i className="fa-solid fa-pen" />แก้ไข</button>
          {c.removed_at ? <button type="button" className={btnSm} onClick={() => op(c, 'unremove')}>ยกเลิก &quot;{kindOf(c).removed}&quot;</button>
            : <button type="button" className={btnSm} onClick={() => op(c, 'removed', `${kindOf(c).ask} (ถ้ามาต่อทีหลังคิด +${baht(s.removed_fee)})`)}><i className="fa-solid fa-user-minus" />{kindOf(c).removed}</button>}
          {c.line_user_id && <button type="button" className={btnSm} onClick={() => op(c, 'unbind', 'ยกเลิกการผูก LINE? ระบบจะออกรหัสผูกใหม่')}><i className="fa-solid fa-link-slash" />ยกเลิกผูก LINE</button>}
          {c.status === 'active' ? <button type="button" className={btnSm} onClick={() => op(c, 'stop', 'หยุดต่อรายการนี้? ระบบจะไม่ส่งเตือนอีก')}><i className="fa-solid fa-ban" />หยุดต่อ</button>
            : <button type="button" className={btnSm} onClick={() => op(c, 'resume')}><i className="fa-solid fa-play" />กลับมาต่อ</button>}
          <button type="button" className={btnSm + ' text-red-600'} onClick={async () => { if (!confirm(`ลบลูกค้า ${c.customer_email} ทิ้งถาวร?`)) return; const r = await call({ action: 'cust_delete', id: c.id }); toast(r.ok ? 'ลบแล้ว' : r.error ?? 'ไม่สำเร็จ'); if (r.ok) reload(); }}><i className="fa-solid fa-trash" /></button>
        </div>
      </div>
    );
  };
  const kindOf = (c: Cust) => (c.kind === 'main' ? { acct: 'แอค', removed: 'ระงับแอคแล้ว', ask: `ยืนยันว่าระงับแอคหลัก ${c.customer_email} แล้ว?` }
    : { acct: 'เมล', removed: 'ลบเมลแล้ว', ask: `ยืนยันว่าลบ ${c.customer_email} ออกจาก fam แล้ว?` });
  // สรุปบนสุด (แบบเว็บ mymuay)
  const stats = {
    all: list.length,
    active: list.filter((c) => c.status === 'active').length,
    unlinked: list.filter((c) => c.status === 'active' && !c.line_user_id).length,
    lapsed: list.filter((c) => c.status === 'active' && !c.removed_at && daysBetween(today, c.expires_on) < -s.grace_days).length,
  };
  // แยกตามแฟม: เมลร้านแต่ละเมล (ใช้ไปกี่ที่) · แอคหลัก · ไม่ระบุ fam
  const groups = (() => {
    const m = new Map<string, Cust[]>();
    // แฟมที่ลงทะเบียนไว้ขึ้นเสมอ (แม้ยังว่าง) — ตอนค้นหา / กรอง แสดงเฉพาะแฟมที่ตรง
    for (const f of fams) if ((!q && filter === 'all') || (q && `${f.email} ${f.label} ${f.note}`.toLowerCase().includes(q.toLowerCase()))) m.set(f.email, []);
    for (const c of shown) {
      const k = c.kind === 'main' ? '~main' : c.shop_email || '~none';
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return [...m.entries()].sort(([a], [b]) => (a.startsWith('~') ? 1 : 0) - (b.startsWith('~') ? 1 : 0) || a.localeCompare(b));
  })();
  return (
    <>
      {slips.length > 0 && (
        <div className="main-card rounded-3xl border-2 border-sky-200 bg-sky-50/50 p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-sky-900"><i className="fa-solid fa-receipt mr-1" />ลูกค้าส่งสลิปแล้ว รอยืนยัน ({slips.length})</h3>
          <p className="text-[11px] text-sky-800">ตรวจสลิปในแชท LINE หรือเช็กยอดในบัญชี แล้วกดยืนยัน — ระบบต่อวันและแจ้งลูกค้าให้เอง</p>
          {slips.map((p) => { const c = byId.get(p.customer_id); const many = p.items && p.items.length > 1 ? p.items : null; return (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl border border-sky-100 p-3">
              <div className="text-xs"><b>{many ? `${many.length} รายการ (ชำระรวม)` : c?.customer_email ?? '—'}</b> <span className="text-gray-500">· {many ? 'ใบแจ้งยอดรวม' : pkgName(p.package_id) + ((p.items?.[0]?.months ?? 1) > 1 ? ` × ${p.items![0].months} เดือน` : '')} · {baht(p.amount)}{p.fee > 0 ? ` (รวมค่าธรรมเนียม ${baht(p.fee)})` : ''}{p.readd ? ' · ต้องเชิญเมลกลับ' : ''} · {tTh(p.created_at)}</span>
                {many && <div className="text-[11px] text-gray-600 mt-0.5">{many.map((it) => `${byId.get(it.customer_id)?.customer_email ?? '—'} (${pkgName(it.package_id)} ${baht(Number(it.price))})`).join(' · ')}</div>}
                {p.last_error && <div className="text-[10px] text-red-500">{p.last_error}</div>}</div>
              <div className="flex gap-1.5">
                <button type="button" disabled={busy === p.id} onClick={() => pay(p, true)} className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white">ยืนยันรับเงิน</button>
                <button type="button" disabled={busy === p.id} onClick={() => pay(p, false)} className={btnSm}>สลิปไม่ผ่าน</button>
              </div>
            </div>); })}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[
          ['ลูกค้าต่อเมลทั้งหมด', stats.all, 'text-gray-900', 'all'],
          ['ที่ยังต่ออยู่', stats.active, 'text-emerald-700', 'active'],
          ['ยังไม่ผูกแชท', stats.unlinked, stats.unlinked ? 'text-amber-700' : 'text-gray-900', 'unlinked'],
          ['เลยกำหนด ยังไม่ลบ', stats.lapsed, stats.lapsed ? 'text-red-600' : 'text-gray-900', 'late'],
        ].map(([label, n, cls, f]) => (
          <button key={String(f)} type="button" onClick={() => setFilter(f as typeof filter)} className="main-card rounded-2xl border border-gray-100 p-3 text-left hover:border-purple-200">
            <div className="text-[11px] text-gray-500">{label}</div><div className={`text-xl font-extrabold ${cls}`}>{n}</div>
          </button>
        ))}
      </div>

      <div className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <input className={inp + ' flex-1 min-w-[180px]'} placeholder="ค้นหา เมล / ชื่อ LINE / รหัส" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className={inp + ' w-auto'} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">ทั้งหมด</option><option value="active">ใช้งานอยู่</option><option value="soon">ใกล้หมด ({s.remind_days} วัน)</option>
            <option value="late">เลยกำหนด / ลบแล้ว</option><option value="unlinked">ยังไม่ผูก LINE</option><option value="stopped">เลิกต่อ</option>
          </select>
          <div className="inline-flex rounded-xl border border-gray-200 p-0.5 bg-gray-50">
            {([['list', 'รายชื่อเรียงวันหมด'], ['fam', 'แยกตามแฟม']] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setView(k)} className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg ${view === k ? 'bg-white text-purple-700 shadow-sm' : 'text-gray-500'}`}>{label}</button>
            ))}
          </div>
          <button type="button" className={btnSm + ' !py-2.5 !px-3.5 !text-xs'} onClick={() => setFamEdit('new')}><i className="fa-solid fa-people-roof" />เพิ่มแฟม</button>
          <button type="button" className={btn} onClick={() => { if (!pkgs.length) { toast('เพิ่มแพ็กเกจก่อน (แท็บย่อย "แพ็กเกจ")'); return; } setPreFam(''); setEdit('new'); }}><i className="fa-solid fa-plus" />เพิ่มลูกค้า</button>
        </div>

        {!shown.length && !(view === 'fam' && groups.length) && <p className="text-xs text-gray-400 text-center py-6">{list.length ? 'ไม่พบรายการที่ค้นหา' : 'ยังไม่มีลูกค้า — กด "เพิ่มลูกค้า"'}</p>}
        {view === 'list' ? <div className="space-y-2.5">{shown.map(renderRow)}</div> : (
          <div className="space-y-4">
            {groups.map(([k, rows]) => {
              const used = rows.filter((c) => c.status === 'active').length;
              const cap = capOf(k), n = famUse.get(k) ?? 0;
              const full = !k.startsWith('~') && n >= cap;
              const fam = famByEmail.get(k);
              return (
                <div key={k} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <b className="text-xs text-gray-800 break-all">{k === '~main' ? '👑 แอคหลัก' : k === '~none' ? 'ไม่ระบุ fam' : `📧 ${k}`}</b>
                      {fam?.label && <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700">{fam.label}</span>}
                      {fam?.note && <span className="text-[10px] text-gray-400">{fam.note}</span>}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!k.startsWith('~') ? <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${full ? 'bg-red-100 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{n}/{cap} ที่{full ? ' · เต็ม' : ` · ว่าง ${cap - n}`}</span>
                        : <span className="text-[10px] text-gray-400">{used} รายการที่ยังต่อ</span>}
                      {!k.startsWith('~') && <>
                        <button type="button" className={btnSm} disabled={full} title={full ? 'แฟมเต็มแล้ว' : ''} onClick={() => { if (!pkgs.length) { toast('เพิ่มแพ็กเกจก่อน (แท็บย่อย "แพ็กเกจ")'); return; } setPreFam(k); setEdit('new'); }}><i className="fa-solid fa-user-plus" />เพิ่มลูกค้า</button>
                        {fam ? <>
                          <button type="button" className={btnSm} onClick={() => setFamEdit(fam)}><i className="fa-solid fa-pen" />แก้ไขแฟม</button>
                          <button type="button" className={btnSm + ' text-red-600'} aria-label="ลบแฟม" onClick={async () => {
                            if (!confirm(`ลบแฟม ${k} ออกจากรายการ?${n ? ` (ลูกค้า ${n} รายการยังอยู่ ไม่ถูกลบ)` : ''}`)) return;
                            const r = await call({ action: 'fam_delete', id: fam.id }); toast(r.ok ? 'ลบแฟมแล้ว' : r.error ?? 'ไม่สำเร็จ'); if (r.ok) reload();
                          }}><i className="fa-solid fa-trash" /></button>
                        </> : <button type="button" className={btnSm} onClick={() => setFamEdit({ id: '', email: k, label: '', size: 0, note: '' })}><i className="fa-solid fa-floppy-disk" />บันทึกเป็นแฟม</button>}
                      </>}
                    </div>
                  </div>
                  {rows.length ? <div className="space-y-2.5">{rows.map(renderRow)}</div> : <p className="text-[11px] text-gray-400 pl-1">ยังไม่มีลูกค้าในแฟมนี้</p>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {famEdit && <FamModal fam={famEdit === 'new' ? null : famEdit} labels={[...new Set(fams.map((f) => f.label).filter(Boolean))]} defSize={s.fam_size} used={famEdit !== 'new' ? famUse.get(famEdit.email) ?? 0 : 0}
        onClose={() => setFamEdit(null)} onSaved={(m) => { setFamEdit(null); toast(m); reload(); }} toast={toast} />}
      {edit && <CustomerModal c={edit === 'new' ? null : edit} preFam={preFam} pkgs={pkgs} famUse={famUse} fams={fams} capOf={capOf} today={today}
        onClose={() => setEdit(null)} onSaved={(shareMsg) => { setEdit(null); reload(); if (shareMsg) setShare(shareMsg); else toast('บันทึกแล้ว'); }} toast={toast} />}
      {share && <Modal title="ส่งรหัสผูกแชทให้ลูกค้า" onClose={() => setShare(null)}>
        <p className="text-[11px] text-gray-500">คัดลอกข้อความนี้ไปส่งให้ลูกค้าในแชท LINE ร้าน — ลูกค้าพิมพ์รหัสตอบกลับ ระบบจะผูกบัญชีให้</p>
        <textarea readOnly className={inp + ' h-28'} value={share} />
        <button type="button" className={btn + ' w-full'} onClick={async () => { await navigator.clipboard.writeText(share).catch(() => {}); toast('คัดลอกแล้ว'); setShare(null); }}><i className="fa-solid fa-copy" />คัดลอกข้อความ</button>
      </Modal>}
      {confirming && <Modal title="ยืนยันรับเงิน — วันหมดอายุใหม่" onClose={() => setConfirming(null)}>
        <p className="text-[11px] text-gray-500">{data.renew_from === 'expiry' ? 'นับจากวันหมดอายุเดิม (วันที่เดิมทุกรอบ)' : 'นับต่อจากวันหมดอายุ (หมดไปแล้ว = นับจากวันนี้)'} · แก้วันได้ถ้าลูกค้าต่อช้า / ต่อล่วงหน้า แล้วอยากได้วันที่เดิม · ตั้งวิธีนับได้ในแท็บแพ็กเกจ</p>
        <div className="space-y-2.5">
          {confirming.items.map((it) => {
            const v = confirming.until[it.customer_id] ?? it.until;
            return (
              <div key={it.customer_id} className="rounded-2xl border border-gray-200 p-3 space-y-1.5">
                <div className="text-xs"><b className="break-all">{it.email}</b> <span className="text-gray-500">· {it.package} · เดิมหมด {dTh(it.expires_on)}</span></div>
                <label className={lbl}>ใช้ได้ถึงวันที่ (วัน / เดือน / ปี)</label>
                <input type="date" className={inp} value={v} onChange={(e) => setConfirming({ ...confirming, until: { ...confirming.until, [it.customer_id]: e.target.value } })} />
                <p className="text-xs text-gray-700">ใช้ได้ถึง <b>{v ? dTh(v) : '-'}</b>
                  {v !== it.until && <> · <button type="button" className="text-violet-600 underline" onClick={() => setConfirming({ ...confirming, until: { ...confirming.until, [it.customer_id]: it.until } })}>ใช้วันตามแพ็กเกจ ({dTh(it.until)})</button></>}</p>
              </div>
            );
          })}
        </div>
        <button type="button" disabled={busy === confirming.p.id || Object.values(confirming.until).some((v) => !v)} className={btn + ' w-full'}
          onClick={() => pay(confirming.p, true, confirming.until)}>{busy === confirming.p.id ? 'กำลังยืนยัน…' : 'ยืนยันรับเงิน + แจ้งลูกค้า'}</button>
      </Modal>}
      {renewing && <RenewModal c={renewing} pkgs={pkgs} today={today} renewFrom={data.renew_from} onClose={() => setRenewing(null)} onDone={(until) => { setRenewing(null); toast(`ต่อแล้ว ใช้ได้ถึง ${dTh(until)}`); reload(); }} toast={toast} />}
    </>
  );
}

/** ข้อความส่งรหัสผูกแชท (ใช้ข้อความที่ร้านแก้ไว้ · key link_code) */
function shareText(data: Data, c: Cust) {
  return renderMsg(data.messages, 'link_code', { code: c.link_code, email: c.customer_email, add_friend: data.line_add_friend ? '\nแอดไลน์ร้าน: ' + data.line_add_friend : '' });
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="adm-modal fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" style={{ backdropFilter: 'blur(2px)' }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full max-w-md rounded-3xl shadow-xl border border-gray-100 p-6 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <h3 className="text-base font-extrabold text-gray-900">{title}</h3>
          <button type="button" onClick={onClose} aria-label="ปิด" className="text-gray-400 hover:text-gray-600 w-8 h-8 rounded-full flex items-center justify-center"><i className="fa-solid fa-xmark" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CustomerModal({ c, preFam, pkgs, famUse, fams: reg, capOf, today, onClose, onSaved, toast }: {
  c: Cust | null; preFam: string; pkgs: Pkg[]; famUse: Map<string, number>; fams: Fam[]; capOf: (email: string) => number; today: string;
  onClose: () => void; onSaved: (share?: string) => void; toast: (t: string) => void;
}) {
  const first = pkgs.find((p) => p.active) ?? pkgs[0];
  const [f, setF] = useState({
    customer_email: c?.customer_email ?? '', shop_email: c?.shop_email ?? preFam, package_id: (c?.package_id ?? first?.id ?? null) as string | null,
    expires_on: c?.expires_on ?? addDays(today, first?.days ?? 30), note: c?.note ?? '',
    kind: (c?.kind ?? 'fam') as 'fam' | 'main',
    tier: (c?.tier ?? 'customer') as 'customer' | 'agent',
  });
  const [busy, setBusy] = useState(false);
  // แฟมที่ลงทะเบียน + เมลแฟมที่มีลูกค้าอยู่แล้ว — เรียงจากว่างมากไปน้อย
  const fams = [...new Set([...reg.map((x) => x.email), ...famUse.keys()])].map((e) => [e, famUse.get(e) ?? 0] as const)
    .sort((a, b) => (capOf(b[0]) - b[1]) - (capOf(a[0]) - a[1]));
  const label = (e: string) => reg.find((x) => x.email === e)?.label;
  const famKey = f.shop_email.trim().toLowerCase();
  const used = famUse.get(famKey) ?? 0;
  const famSize = capOf(famKey);
  const full = !c && f.kind === 'fam' && !!f.shop_email && used >= famSize;
  async function save() {
    setBusy(true);
    const r = await call({ action: 'cust_save', ...(c ? { id: c.id } : {}), ...f });
    setBusy(false);
    if (!r.ok) { toast(r.error ?? 'บันทึกไม่สำเร็จ'); return; }
    onSaved(typeof r.share === 'string' ? r.share : undefined);
  }
  return (
    <Modal title={c ? 'แก้ไขลูกค้า' : 'เพิ่มลูกค้าต่อเมล'} onClose={onClose}>
      <div className="space-y-1.5"><label className={lbl}>{f.kind === 'main' ? 'เมลแอคหลัก' : 'เมลลูกค้า (เมลที่ต่อ)'}</label><input className={inp} type="email" value={f.customer_email} onChange={(e) => setF({ ...f, customer_email: e.target.value })} placeholder="customer@gmail.com" /></div>
      <div className="space-y-1.5"><label className={lbl}>ลูกค้า / ตัวแทน</label>
        <div className="grid grid-cols-2 gap-2">
          {([['customer', 'ลูกค้า'], ['agent', 'ตัวแทน']] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setF({ ...f, tier: k })}
              className={`text-xs font-bold px-3 py-2.5 rounded-xl border ${f.tier === k ? (k === 'agent' ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-purple-500 bg-purple-50 text-purple-700') : 'border-gray-200 text-gray-600'}`}>{label}</button>
          ))}
        </div>
        <p className="text-[10px] text-gray-400">{f.tier === 'agent' ? 'ตัวแทนจ่ายราคาตัวแทนของแพ็กเกจ (ตั้งในแท็บย่อย "แพ็กเกจ" · ไม่ได้ตั้ง = ราคาเดียวกับลูกค้า)' : 'ลูกค้าทั่วไปจ่ายราคาปกติของแพ็กเกจ'}</p>
      </div>
      <div className="space-y-1.5"><label className={lbl}>ประเภท</label>
        <div className="grid grid-cols-2 gap-2">
          {([['fam', 'แฟม (อยู่ในเมลร้าน)'], ['main', 'แอคหลัก (ลูกค้าได้ทั้งบัญชี)']] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setF({ ...f, kind: k })}
              className={`text-xs font-bold px-3 py-2.5 rounded-xl border ${f.kind === k ? 'border-purple-500 bg-purple-50 text-purple-700' : 'border-gray-200 text-gray-600'}`}>{label}</button>
          ))}
        </div>
        {f.kind === 'main' && <p className="text-[10px] text-gray-400">แอคหลักไม่นับที่ใน fam · เลยกำหนดระบบแจ้งให้ &quot;ระงับแอค&quot; แทนลบเมล</p>}
      </div>
      {f.kind === 'fam' && <div className="space-y-1.5"><label className={lbl}>เมลร้าน (fam) ที่เชิญลูกค้าเข้า</label>
        <input className={inp} list="renew-fams" value={f.shop_email} onChange={(e) => setF({ ...f, shop_email: e.target.value })} placeholder="fam01@gmail.com" />
        <datalist id="renew-fams">{fams.map(([e, n]) => <option key={e} value={e}>{`${label(e) ? label(e) + ' · ' : ''}${n}/${capOf(e)}${n >= capOf(e) ? ' เต็ม' : ''}`}</option>)}</datalist>
        {f.shop_email && <p className={`text-[10px] ${full ? 'text-red-600 font-bold' : 'text-gray-400'}`}>fam นี้มีลูกค้าอยู่ {used}/{famSize}{full ? ' — เต็มแล้ว' : ''}</p>}
        {!f.shop_email && fams.length > 0 && <div className="flex flex-wrap gap-1">{fams.filter(([e, n]) => n < capOf(e)).slice(0, 6).map(([e, n]) => (
          <button key={e} type="button" onClick={() => setF({ ...f, shop_email: e })} className="text-[10px] font-bold px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100">{label(e) ? `${label(e)} · ` : ''}{e} ({n}/{capOf(e)})</button>
        ))}{!fams.some(([e, n]) => n < capOf(e)) && <span className="text-[10px] text-gray-400">ทุก fam เต็มแล้ว — กด &quot;เพิ่มแฟม&quot; ในหน้าลูกค้า</span>}</div>}
      </div>}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><label className={lbl}>แพ็กเกจ</label>
          <select className={inp} value={f.package_id ?? ''} onChange={(e) => setF({ ...f, package_id: e.target.value || null })}>
            {pkgs.map((p) => <option key={p.id} value={p.id}>{p.name} {baht(priceFor(f.tier, p))}{p.active ? '' : ' (ปิด)'}</option>)}
          </select></div>
        <div className="space-y-1.5"><label className={lbl}>วันหมดอายุ</label><input className={inp} type="date" value={f.expires_on} onChange={(e) => setF({ ...f, expires_on: e.target.value })} /></div>
      </div>
      <div className="space-y-1.5"><label className={lbl}>หมายเหตุ</label><input className={inp} value={f.note} maxLength={500} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      <button type="button" disabled={busy || full || !f.customer_email || !f.expires_on} onClick={save} className={btn + ' w-full'}>{busy ? 'กำลังบันทึก…' : c ? 'บันทึก' : 'เพิ่มลูกค้า'}</button>
    </Modal>
  );
}

function FamModal({ fam, labels, defSize, used, onClose, onSaved, toast }: {
  fam: Fam | null; labels: string[]; defSize: number; used: number; onClose: () => void; onSaved: (msg: string) => void; toast: (t: string) => void;
}) {
  const [f, setF] = useState({ email: fam?.email ?? '', label: fam?.label ?? '', size: fam?.size ? String(fam.size) : '', note: fam?.note ?? '' });
  const [busy, setBusy] = useState(false);
  const isNew = !fam?.id;
  const moving = !isNew && f.email.trim().toLowerCase() !== fam!.email && used > 0;
  async function save() {
    setBusy(true);
    const r = await call({ action: 'fam_save', ...(isNew ? {} : { id: fam!.id }), email: f.email, label: f.label, size: Number(f.size) || 0, note: f.note });
    setBusy(false);
    if (!r.ok) { toast(r.error ?? 'บันทึกไม่สำเร็จ'); return; }
    onSaved(isNew ? 'เพิ่มแฟมแล้ว' : `บันทึกแฟมแล้ว${Number(r.moved) ? ` · ย้ายลูกค้า ${r.moved} รายการไปเมลใหม่` : ''}`);
  }
  return (
    <Modal title={isNew ? 'เพิ่มแฟม' : 'แก้ไขแฟม'} onClose={onClose}>
      <div className="space-y-1.5"><label className={lbl}>เมลแฟม (เมลร้านที่เชิญลูกค้าเข้า)</label>
        <input className={inp} value={f.email} maxLength={191} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="fam01@gmail.com" autoFocus={isNew} />
        {moving && <p className="text-[10px] text-amber-700 font-bold">ลูกค้า {used} รายการในแฟมนี้จะย้ายไปเมลใหม่ด้วย</p>}</div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><label className={lbl}>ประเภท / ป้าย</label>
          <input className={inp} list="renew-fam-labels" value={f.label} maxLength={40} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="เช่น แฟมไทย" />
          <datalist id="renew-fam-labels">{[...new Set([...labels, 'แฟมไทย', 'แฟมนอก'])].map((l) => <option key={l} value={l} />)}</datalist></div>
        <div className="space-y-1.5"><label className={lbl}>ใส่ได้กี่เมล</label>
          <input className={inp} inputMode="numeric" value={f.size} onChange={(e) => setF({ ...f, size: e.target.value.replace(/\D/g, '').slice(0, 2) })} placeholder={`${defSize} (ค่าของร้าน)`} /></div>
      </div>
      <div className="space-y-1.5"><label className={lbl}>หมายเหตุ</label><input className={inp} value={f.note} maxLength={200} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="เช่น หมดอายุแอค 20 ม.ค." /></div>
      <button type="button" disabled={busy || f.email.trim().length < 3} onClick={save} className={btn + ' w-full'}>{busy ? 'กำลังบันทึก…' : isNew ? 'เพิ่มแฟม' : 'บันทึก'}</button>
    </Modal>
  );
}

function RenewModal({ c, pkgs, today, renewFrom, onClose, onDone, toast }: { c: Cust; pkgs: Pkg[]; today: string; renewFrom?: Data['renew_from']; onClose: () => void; onDone: (until: string) => void; toast: (t: string) => void }) {
  const [pid, setPid] = useState(c.package_id ?? pkgs[0]?.id ?? '');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const p = pkgs.find((x) => x.id === pid);
  const auto = p ? nextExp(renewFrom, c.expires_on, today, p.days) : '';
  const [until, setUntil] = useState(auto);
  useEffect(() => setUntil(auto), [auto]);   // เปลี่ยนแพ็กเกจ = คำนวณวันใหม่
  const custom = !!until && until !== auto;
  return (
    <Modal title={`ต่อเอง — ${c.customer_email}`} onClose={onClose}>
      <p className="text-[11px] text-gray-500">ใช้เมื่อลูกค้าโอนนอกระบบ หรือแอดมินตรวจสลิปเอง · {renewFrom === 'expiry' ? 'นับจากวันหมดอายุเดิม (วันที่เดิม)' : 'นับต่อจากวันหมดอายุ หรือนับจากวันนี้ถ้าหมดไปแล้ว'} · แก้วันได้</p>
      <select className={inp} value={pid} onChange={(e) => setPid(e.target.value)}>{pkgs.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.days} วัน · {baht(priceFor(c.tier, x))}{c.tier === 'agent' ? ' (ตัวแทน)' : ''}</option>)}</select>
      {p && <div className="space-y-1.5">
        <label className={lbl}>ใช้ได้ถึงวันที่ (วัน / เดือน / ปี)</label>
        <input type="date" className={inp} value={until} onChange={(e) => setUntil(e.target.value)} />
        <p className="text-xs text-gray-700">ใช้ได้ถึง <b>{until ? dTh(until) : '-'}</b>
          {custom && <> · <button type="button" className="text-violet-600 underline" onClick={() => setUntil(auto)}>ใช้วันตามแพ็กเกจ ({dTh(auto)})</button></>}</p>
      </div>}
      {c.line_user_id && <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />แจ้งลูกค้าทาง LINE</label>}
      <button type="button" disabled={busy || !p || !until} className={btn + ' w-full'} onClick={async () => {
        setBusy(true);
        const r = await call({ action: 'cust_op', id: c.id, op: 'renew', package_id: pid, notify, ...(custom ? { until } : {}) });
        setBusy(false);
        if (r.ok) onDone(String(r.until)); else toast(r.error ?? 'ไม่สำเร็จ');
      }}>ต่ออายุ</button>
    </Modal>
  );
}

// ---------------------------------------------------------------- แพ็กเกจ
function Packages({ pkgs, terms, renewFrom, reload, toast }: { pkgs: Pkg[]; terms: Record<string, Term[]>; renewFrom: 'auto' | 'expiry'; reload: () => Promise<void>; toast: (t: string) => void }) {
  const blank = { name: '', price: 59, agent_price: null as number | null, days: 30, active: true, sort: 100 };
  const [nw, setNw] = useState(blank);
  const [rows, setRows] = useState(pkgs);
  useEffect(() => setRows(pkgs), [pkgs]);
  async function save(p: Partial<Pkg> & typeof blank) {
    const r = await call({ action: 'pkg_save', ...p });
    toast(r.ok ? 'บันทึกแพ็กเกจแล้ว' : r.error ?? 'ไม่สำเร็จ');
    if (r.ok) { reload(); if (!p.id) setNw(blank); }
  }
  const fl = 'block text-[10px] text-gray-400 truncate';
  const row = (p: typeof blank & { id?: string }, set: (v: typeof p) => void) => (
    <div className="grid grid-cols-12 gap-2 items-end">
      <label className="col-span-12 sm:col-span-3 space-y-1"><span className={fl}>ชื่อแพ็กเกจ (ขึ้นบนปุ่มใน LINE)</span><input className={inp} placeholder="เช่น YouTube 1 เดือน" maxLength={40} value={p.name} onChange={(e) => set({ ...p, name: e.target.value })} /></label>
      <label className="col-span-3 sm:col-span-2 space-y-1"><span className={fl}>ราคาลูกค้า ฿</span><input className={inp} inputMode="decimal" value={p.price} onChange={(e) => set({ ...p, price: Number(e.target.value) || 0 })} /></label>
      <label className="col-span-3 sm:col-span-2 space-y-1"><span className={fl + ' !text-indigo-500'}>ราคาตัวแทน ฿</span><input className={inp} inputMode="decimal" placeholder="= ลูกค้า" value={p.agent_price ?? ''}
        onChange={(e) => set({ ...p, agent_price: e.target.value.trim() === '' ? null : Number(e.target.value) || 0 })} /></label>
      <label className="col-span-3 sm:col-span-1 space-y-1"><span className={fl}>วัน</span><input className={inp} inputMode="numeric" value={p.days} onChange={(e) => set({ ...p, days: Number(e.target.value) || 0 })} /></label>
      <label className="col-span-3 sm:col-span-1 space-y-1"><span className={fl}>ลำดับ</span><input className={inp} inputMode="numeric" value={p.sort} onChange={(e) => set({ ...p, sort: Number(e.target.value) || 0 })} /></label>
      <label className="col-span-6 sm:col-span-1 h-[38px] flex items-center gap-1.5 text-[11px] font-bold text-gray-600 cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-purple-600" checked={p.active} onChange={(e) => set({ ...p, active: e.target.checked })} />เปิด</label>
      <div className="col-span-6 sm:col-span-2 h-[38px] flex items-center gap-1.5 justify-end">
        <button type="button" className={btnSm} onClick={() => save(p)}>{p.id ? 'บันทึก' : <><i className="fa-solid fa-plus" />เพิ่ม</>}</button>
        {p.id && <button type="button" className={btnSm + ' text-red-600'} onClick={async () => { if (!confirm(`ลบแพ็กเกจ ${p.name}? (ลูกค้าที่ใช้แพ็กนี้จะไม่มีแพ็กเกจ)`)) return; const r = await call({ action: 'pkg_delete', id: p.id }); toast(r.ok ? 'ลบแล้ว' : r.error ?? 'ไม่สำเร็จ'); if (r.ok) reload(); }}><i className="fa-solid fa-trash" /></button>}
      </div>
    </div>
  );
  return (
    <div className={card}>
      <h3 className="text-sm font-extrabold text-gray-900">แพ็กเกจต่อเมล</h3>
      <p className="text-[11px] text-gray-500">การ์ดเตือนแสดงแพ็กเดิมของลูกค้าก่อน + แพ็กอื่นที่เปิดอยู่ (สูงสุด 4 ปุ่ม · ปิดการเปลี่ยนแพ็กได้ในแท็บ &quot;ตั้งค่า LINE / รับเงิน&quot;) · ตั้งชื่อสั้น ๆ เพราะขึ้นบนปุ่มใน LINE · <b className="text-indigo-600">ราคาตัวแทน</b> = ราคาที่ลูกค้าประเภท &quot;ตัวแทน&quot; จ่าย (เว้นว่าง = ราคาเดียวกับลูกค้า)</p>
      <div className="space-y-3">{rows.map((p, i) => <div key={p.id} className="border-b border-gray-100 pb-3 space-y-2">{row(p, (v) => setRows(rows.map((x, j) => j === i ? { ...x, ...v } : x)))}
        <TermsEditor pkg={p} initial={terms[p.id] ?? NO_TERMS} reload={reload} toast={toast} /></div>)}</div>
      <div className="rounded-2xl bg-gray-50 p-3">{row(nw, setNw)}</div>

      {/* วิธีนับวันหมดอายุตอนต่อ (ใช้ทั้งลูกค้าจ่ายเอง / ยืนยันรับเงิน / ต่อเอง) */}
      <div className="rounded-2xl border border-gray-200 p-3 space-y-2">
        <p className="text-xs font-extrabold text-gray-800">นับวันหมดอายุใหม่จาก</p>
        {([['auto', 'วันหมดอายุ — หมดไปแล้วนับจากวันที่จ่าย', 'เช่น หมด 15 ม.ค. จ่าย 20 ม.ค. (แพ็ก 30 วัน) → ใช้ได้ถึง 19 ก.พ.'],
          ['expiry', 'วันหมดอายุเดิมเสมอ (วันที่เดิมทุกรอบ)', 'เช่น หมด 15 ม.ค. จ่าย 20 ม.ค. หรือจ่ายล่วงหน้า → ใช้ได้ถึง 15 ก.พ. · แพ็ก 30 วัน นับเป็น 1 เดือนตามปฏิทิน วันที่ไม่เลื่อน']] as const).map(([v, t, ex]) => (
          <label key={v} className="flex items-start gap-2 text-xs text-gray-700 cursor-pointer">
            <input type="radio" name="renew_from" className="mt-0.5 accent-purple-600" checked={renewFrom === v}
              onChange={async () => { const r = await call({ action: 'renew_from', value: v }); toast(r.ok ? 'บันทึกแล้ว' : r.error ?? 'ไม่สำเร็จ'); if (r.ok) reload(); }} />
            <span><b>{t}</b><span className="block text-[10px] text-gray-400">{ex}</span></span>
          </label>
        ))}
        <p className="text-[10px] text-gray-400">ตอนกด &quot;ยืนยันรับเงิน&quot; / &quot;ต่อเอง&quot; แก้วันหมดอายุเองได้ทุกครั้ง</p>
      </div>
    </div>
  );
}

/** ต่อหลายเดือน: ปุ่ม "ต่อ N เดือน ฿…" ใต้ปุ่มแพ็กเดิมในการ์ด LINE — ราคาร้านตั้งเอง (ตัวแทนตั้งแยกได้) */
function TermsEditor({ pkg, initial, reload, toast }: { pkg: Pkg; initial: Term[]; reload: () => Promise<void>; toast: (t: string) => void }) {
  const [list, setList] = useState<Term[]>(initial);
  const [open, setOpen] = useState(initial.length > 0);
  const [busy, setBusy] = useState(false);
  useEffect(() => setList(initial), [initial]);
  const set = (i: number, v: Partial<Term>) => setList(list.map((t, j) => (j === i ? { ...t, ...v } : t)));
  const nextMonths = [3, 6, 12, 2, 4, 5, 9].find((m) => !list.some((t) => t.months === m)) ?? 2;
  const fl = 'block text-[10px] text-gray-400 truncate';
  if (!open) return <button type="button" className="text-[11px] font-bold text-purple-700 hover:underline" onClick={() => { setOpen(true); if (!list.length) setList([{ months: 3, price: pkg.price * 3, agent_price: null }]); }}><i className="fa-solid fa-plus mr-1" />ต่อหลายเดือน (เช่น 3 เดือน ราคาพิเศษ)</button>;
  return (
    <div className="rounded-xl bg-purple-50/50 border border-purple-100 p-2.5 space-y-2 ml-0 sm:ml-4">
      <p className="text-[11px] font-bold text-purple-900">ต่อหลายเดือน — {pkg.name} <span className="font-normal text-purple-700">(ขึ้นเป็นปุ่ม &quot;ต่อ N เดือน&quot; ใต้ปุ่มแพ็กเดิมในการ์ด LINE · 1 รอบ = {pkg.days} วัน)</span></p>
      {list.map((t, i) => (
        <div key={i} className="grid grid-cols-12 gap-2 items-end">
          <label className="col-span-3 sm:col-span-2 space-y-1"><span className={fl}>จำนวนเดือน</span><input className={inp} inputMode="numeric" value={t.months} onChange={(e) => set(i, { months: Number(e.target.value) || 0 })} /></label>
          <label className="col-span-4 sm:col-span-3 space-y-1"><span className={fl}>ราคาลูกค้า ฿ (ปกติ {baht(pkg.price * t.months)})</span><input className={inp} inputMode="decimal" value={t.price} onChange={(e) => set(i, { price: Number(e.target.value) || 0 })} /></label>
          <label className="col-span-4 sm:col-span-3 space-y-1"><span className={fl + ' !text-indigo-500'}>ราคาตัวแทน ฿</span><input className={inp} inputMode="decimal" placeholder="= ลูกค้า" value={t.agent_price ?? ''} onChange={(e) => set(i, { agent_price: e.target.value.trim() === '' ? null : Number(e.target.value) || 0 })} /></label>
          <div className="col-span-1 h-[38px] flex items-center"><button type="button" aria-label="ลบตัวเลือกนี้" className={btnSm + ' text-red-600'} onClick={() => setList(list.filter((_, j) => j !== i))}><i className="fa-solid fa-xmark" /></button></div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {list.length < 6 && <button type="button" className={btnSm} onClick={() => setList([...list, { months: nextMonths, price: pkg.price * nextMonths, agent_price: null }])}><i className="fa-solid fa-plus" />เพิ่มตัวเลือก</button>}
        <button type="button" disabled={busy} className={btnSm + ' !bg-purple-600 !text-white !border-purple-600'} onClick={async () => {
          if (list.some((t) => t.months < 2 || t.months > 24)) { toast('จำนวนเดือนต้องอยู่ระหว่าง 2–24'); return; }
          setBusy(true);
          const r = await call({ action: 'pkg_terms', id: pkg.id, terms: list });
          setBusy(false);
          toast(r.ok ? (list.length ? 'บันทึกราคาต่อหลายเดือนแล้ว' : 'ปิดต่อหลายเดือนของแพ็กนี้แล้ว') : r.error ?? 'ไม่สำเร็จ');
          if (r.ok) { if (!list.length) setOpen(false); reload(); }
        }}>{busy ? 'กำลังบันทึก…' : 'บันทึกราคาหลายเดือน'}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- ตั้งค่า
function SettingsCard({ data, reload, toast }: { data: Data; reload: () => Promise<void>; toast: (t: string) => void }) {
  const s = data.settings!;
  const [f, setF] = useState({ ...s, line_token: '', line_secret: '', slip2go_secret: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: typeof s[k as keyof Settings] === 'number' ? Number(e.target.value) || 0 : e.target.value });
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast('คัดลอกแล้ว'), () => {});

  async function save() {
    setBusy(true);
    const { has_token: _1, has_secret: _2, has_slip2go: _3, admin_code: _4, last_cron: _5, ...body } = f;
    const r = await call({ action: 'settings', ...body });
    setBusy(false);
    toast(r.ok ? 'บันทึกการตั้งค่าแล้ว' : r.error ?? 'บันทึกไม่สำเร็จ');
    if (r.ok) { setF({ ...f, line_token: '', line_secret: '', slip2go_secret: '' }); reload(); }
  }
  const field = (k: keyof typeof f, label: string, o: { ph?: string; hint?: string; type?: string; secret?: boolean } = {}) => (
    <div className="space-y-1.5">
      <label className={lbl}>{label}</label>
      <input className={inp} type={o.type ?? 'text'} autoComplete="off" placeholder={o.ph} value={String(f[k] ?? '')} onChange={set(k)} />
      {o.hint && <p className="text-[10px] text-gray-400">{o.hint}</p>}
    </div>
  );
  const ok = (b: boolean) => b ? <span className="text-emerald-600">✓ ตั้งแล้ว (เว้นว่าง = ใช้ค่าเดิม)</span> : <span className="text-red-500">ยังไม่ได้ตั้ง</span>;

  return (
    <div className="space-y-5">
      <section className={card}>
        <h3 className="text-sm font-extrabold text-gray-900"><i className="fa-brands fa-line text-emerald-500 mr-1" />LINE Messaging API</h3>
        <ol className="text-[11px] text-gray-500 list-decimal pl-5 space-y-0.5">
          <li><a className="underline" href="https://developers.line.biz/console/" target="_blank" rel="noreferrer">LINE Developers</a> → Channel ของ OA ร้าน → แท็บ Basic settings คัดลอก <b>Channel secret</b> · แท็บ Messaging API กด Issue <b>Channel access token</b></li>
          <li>วางสองค่านี้ด้านล่าง กดบันทึก แล้วกด &quot;ทดสอบ LINE&quot;</li>
          <li>คัดลอก <b>Webhook URL</b> ไปวางที่ Messaging API → Webhook settings → Verify → เปิด Use webhook</li>
          <li><a className="underline" href="https://manager.line.biz/" target="_blank" rel="noreferrer">LINE OA Manager</a> → ตั้งค่า → การตอบกลับ: เปิด Webhook และปิด &quot;ข้อความตอบกลับอัตโนมัติ&quot;</li>
        </ol>
        <div className="space-y-1.5">
          <label className={lbl}>Webhook URL (วางใน LINE Developers)</label>
          <div className="flex gap-2"><input readOnly className={inp + ' font-mono'} value={data.webhookUrl} /><button type="button" className={btnSm} onClick={() => copy(data.webhookUrl!)}><i className="fa-solid fa-copy" /></button></div>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1.5"><label className={lbl}>Channel access token <span className="text-[10px] font-normal">{ok(s.has_token)}</span></label><input className={inp} type="password" autoComplete="off" value={f.line_token} onChange={set('line_token')} /></div>
          <div className="space-y-1.5"><label className={lbl}>Channel secret <span className="text-[10px] font-normal">{ok(s.has_secret)}</span></label><input className={inp} type="password" autoComplete="off" value={f.line_secret} onChange={set('line_secret')} /></div>
          {field('line_oa_id', 'LINE OA ID ของร้าน', { ph: '@myshop', hint: 'ใช้ทำลิงก์แอดเพื่อนในข้อความส่งรหัส' })}
          {field('forward_webhook', 'Webhook เดิม (ส่งต่อ)', { ph: 'https://…', hint: 'ถ้า OA ใช้บริการอื่นอยู่แล้ว (เช่น Slip2Go ตรวจสลิปในแชท) วางลิงก์เดิมไว้ที่นี่ ข้อความที่ไม่เกี่ยวกับต่อเมลจะถูกส่งต่อให้ตามเดิม' })}
        </div>
        <button type="button" className={btnSm} onClick={async () => { const r = await call({ action: 'test_line' }); toast(r.ok ? `เชื่อมต่อสำเร็จ: ${r.name}` : r.error ?? 'ไม่สำเร็จ'); }}><i className="fa-solid fa-plug" />ทดสอบ LINE</button>
      </section>

      <section className={card}>
        <h3 className="text-sm font-extrabold text-gray-900"><i className="fa-solid fa-bell text-pink-500 mr-1" />แอดมินรับแจ้งเตือน</h3>
        <p className="text-[11px] text-gray-500">ใช้ LINE ส่วนตัวพิมพ์รหัสนี้ในแชท LINE ร้าน เพื่อรับแจ้งเตือน (ลูกค้าผูกแชท / ส่งสลิป / ต่อแล้ว / เลยกำหนด / เตือนไม่ได้) · ถ้าตั้ง Discord ไว้ในแท็บ &quot;ตั้งค่า API&quot; จะแจ้งที่ Discord ด้วย</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="text-sm font-bold bg-gray-100 px-3 py-1.5 rounded-lg">{s.admin_code}</code>
          <button type="button" className={btnSm} onClick={() => copy(s.admin_code)}><i className="fa-solid fa-copy" />คัดลอก</button>
          <button type="button" className={btnSm} onClick={async () => { if (!confirm('ออกรหัสแอดมินใหม่? (รหัสเดิมใช้ไม่ได้ แอดมินที่ลงทะเบียนแล้วยังได้รับแจ้งเตือน)')) return; const r = await call({ action: 'new_admin_code' }); if (r.ok) reload(); }}>ออกรหัสใหม่</button>
          {(data.admins ?? []).length > 0 && <button type="button" className={btnSm + ' text-red-600'} onClick={async () => { if (!confirm('ยกเลิกแอดมินรับแจ้งเตือนทั้งหมด?')) return; const r = await call({ action: 'clear_admins' }); if (r.ok) reload(); }}>ยกเลิกแอดมินทั้งหมด</button>}
        </div>
        <p className="text-[11px] text-gray-600">แอดมินที่ลงทะเบียนแล้ว: {(data.admins ?? []).length ? data.admins!.join(', ') : 'ยังไม่มี'}</p>
        <p className="text-[10px] text-gray-400">ระบบส่งเตือนอัตโนมัติทำงานล่าสุด: {s.last_cron ? tTh(s.last_cron) : 'ยังไม่เคย'}</p>
      </section>

      <section className={card}>
        <h3 className="text-sm font-extrabold text-gray-900"><i className="fa-solid fa-qrcode text-purple-600 mr-1" />รับเงิน / ตรวจสลิป</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          {field('promptpay_id', 'พร้อมเพย์รับเงิน', { ph: '0812345678', hint: 'เบอร์ 10 หลัก / เลข 13 หลัก / e-Wallet 15 หลัก — ใส่แล้วลูกค้าได้ QR ยอดพอดี (ใช้ได้ 15 นาที)' })}
          {field('pay_name', 'ชื่อบัญชีผู้รับ', { hint: 'ลูกค้าเห็นใต้ยอดโอน' })}
        </div>
        <div className="space-y-1.5"><label className={lbl}>ช่องทางโอน (กรณีไม่ใส่พร้อมเพย์)</label>
          <textarea className={inp + ' h-16'} maxLength={500} value={f.pay_note} onChange={set('pay_note')} placeholder="เช่น กสิกร 123-4-56789-0 ชื่อ ร้านของฉัน" /></div>
        <div className="space-y-1.5"><label className={lbl}>วิธีตรวจสลิปค่าต่อเมล</label>
          <select className={inp} value={f.slip_mode} onChange={set('slip_mode')}>
            <option value="sysrent">อัตโนมัติ: ใช้ระบบตรวจสลิปของ SysRent — 0.30 บาท/ครั้ง (หักจากกระเป๋าเงิน SysRent)</option>
            <option value="chat">แอดมินร้านตรวจสลิปและกดอนุมัติเอง</option>
          </select>
          <p className="text-[10px] text-gray-400">{f.slip_mode === 'sysrent'
            ? 'SysRent ตรวจสลิปให้ แล้วต่อวันอัตโนมัติ · คิดครั้งละ 0.30 บาท หักจากกระเป๋าเงิน SysRent ของเจ้าของเว็บ (ตรวจได้ผลเท่านั้น ระบบขัดข้องไม่คิดเงิน) · ต้องใส่พร้อมเพย์ หรือ "ตรวจบัญชีผู้รับ" ด้านล่าง เพื่อยืนยันว่าลูกค้าโอนเข้าบัญชีร้าน · ยอดกระเป๋าไม่พอ / ตรวจไม่ได้ = ส่งให้แอดมินร้านกดอนุมัติเอง'
            : 'ไม่มีค่าใช้จ่าย · ลูกค้าส่งสลิป → แอดมินได้แจ้งเตือน → ตรวจสลิปเอง (หรือดูผล Slip2Go ในแชท) แล้วกด "ยืนยันรับเงิน" ในแท็บลูกค้า'}</p></div>
        {f.slip_mode === 'sysrent' && <div className="grid sm:grid-cols-2 gap-3">
          {field('receiver_account', 'ตรวจบัญชีผู้รับ (เลขบัญชีของร้าน)', { ph: '1848641592, 0813154812', hint: 'ใส่เลขบัญชี / เบอร์ที่รับเงิน คั่นด้วย , (ถ้าใส่พร้อมเพย์ด้านบนแล้ว ไม่ต้องใส่ซ้ำ)' })}
          {field('amount_extra', 'รับยอดเกินได้ (บาท)', { type: 'number', hint: 'เช่น โอนผ่าน Wallet +5 · ยอดน้อยกว่าที่ต้องโอนไม่ผ่านเสมอ' })}
        </div>}
      </section>

      <section className={card}>
        <h3 className="text-sm font-extrabold text-gray-900"><i className="fa-solid fa-right-left text-indigo-500 mr-1" />เปลี่ยนแพ็กเกจในแชท</h3>
        <p className="text-[11px] text-gray-500">เปิด = การ์ดเตือนมีปุ่ม &quot;เปลี่ยนเป็น…&quot; แพ็กอื่นด้วย · ปิด = ต่อแพ็กเดิมได้อย่างเดียว (ถ้ายังไม่มีแพ็กเดิม หรือแพ็กเดิมปิดขาย ลูกค้ายังเลือกแพ็กที่เปิดอยู่ได้)</p>
        <div className="grid sm:grid-cols-2 gap-2">
          {([['change_customer', 'ลูกค้า เปลี่ยนแพ็กเกจเองได้'], ['change_agent', 'ตัวแทน เปลี่ยนแพ็กเกจเองได้']] as const).map(([k, label]) => (
            <label key={k} className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold cursor-pointer ${f[k] ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-gray-200 bg-gray-50 text-gray-500'}`}>
              <span>{label}</span>
              <span className="inline-flex items-center gap-1.5">{f[k] ? 'เปิด' : 'ปิด'}<input type="checkbox" className="accent-emerald-600 w-4 h-4" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} /></span>
            </label>
          ))}
        </div>
      </section>

      <section className={card}>
        <h3 className="text-sm font-extrabold text-gray-900"><i className="fa-solid fa-clock text-amber-500 mr-1" />รอบเตือน / ค่าต่อช้า</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {field('remind_days', 'เตือนก่อนหมด (วัน)', { type: 'number' })}
          {field('remind_time', 'เวลาส่งเตือน (เวลาไทย)', { type: 'time' })}
          {field('grace_days', 'ต่อราคาปกติได้ถึง หมดอายุ + (วัน)', { type: 'number' })}
          {field('late_fee', 'ต่อช้า บวก (บาท)', { type: 'number' })}
          {field('removed_fee', 'ต่อหลังลบเมล บวก (บาท)', { type: 'number' })}
          {field('fam_size', '1 fam ใส่ได้กี่เมล', { type: 'number' })}
        </div>
        <p className="text-[10px] text-gray-400">ระบบส่งการ์ดเตือนครั้งเดียวต่อรอบหมดอายุ ช่วงตั้งแต่เวลาที่ตั้ง ถึง 21:00 น. (ไม่ส่งกลางคืน) · ลูกค้าที่เข้ารอบระหว่างวันได้การ์ดในไม่กี่นาที · ลูกค้า 1 LINE หลายเมลที่ถึงกำหนดพร้อมกัน ได้ใบแจ้งยอดรวมใบเดียว จ่าย QR เดียว · กด &quot;ส่งเตือนตอนนี้&quot; ที่ลูกค้าเพื่อส่งทันที</p>
      </section>

      <button type="button" disabled={busy} onClick={save} className={btn + ' w-full py-3.5 text-sm'}>{busy ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า'}</button>
    </div>
  );
}

// ---------------------------------------------------------------- ข้อความถึงลูกค้า (ร้านแก้เอง + ตัวอย่าง)
const MSG_KEYS = Object.keys(RENEW_MSGS) as MsgKey[];

/** แก้ข้อความที่บอทส่งให้ลูกค้าในแชท LINE · กด {ตัวแปร} เพื่อแทรก · ด้านขวาแสดงตัวอย่างที่ลูกค้าจะเห็นทันทีที่แก้ */
function MessagesCard({ data, reload, toast }: { data: Data; reload: () => Promise<void>; toast: (t: string) => void }) {
  const s = data.settings!;
  const saved = data.messages ?? {};
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(MSG_KEYS.map((k) => [k, saved[k] ?? RENEW_MSGS[k].def])));
  const [key, setKey] = useState<MsgKey>('pay');
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const def = RENEW_MSGS[key];
  const text = drafts[key] ?? '';
  const max = def.max ?? MSG_MAX;
  const changed = (k: MsgKey) => (drafts[k] ?? '').trim() !== (saved[k] ?? RENEW_MSGS[k].def).trim();
  const custom = (k: MsgKey) => (drafts[k] ?? '').trim() !== '' && (drafts[k] ?? '').trim() !== RENEW_MSGS[k].def;
  const dirty = MSG_KEYS.some(changed);

  // ค่าตัวอย่าง: ใช้ข้อมูลจริงของร้านเท่าที่มี (ลิงก์แอดไลน์ / เตือนก่อนกี่วัน / วิธีโอน / หลังส่งสลิป)
  const sample: Record<string, string> = {
    ...SAMPLE_VARS,
    add_friend: data.line_add_friend ? `\nแอดไลน์ร้าน: ${data.line_add_friend}` : '',
    remind_days: String(s.remind_days),
    how_to_pay: s.promptpay_id ? `สแกน QR ด้านบนจ่ายยอดนี้พอดี${s.pay_name ? ` (ชื่อบัญชี ${s.pay_name})` : ''} · QR ใช้ได้ 15 นาที`
      : `ช่องทางโอน (ภายใน 24 ชม.):\n${s.pay_note || (s.pay_name ? `ชื่อบัญชี ${s.pay_name}` : 'กรุณาโอนตามช่องทางของร้าน')}`,
    after_slip: s.slip_mode !== 'chat' ? 'ระบบจะต่ออายุให้อัตโนมัติ' : 'ตรวจสลิปแล้วแอดมินจะยืนยันการต่ออายุให้ค่ะ',
  };
  const preview = renderMsg({ [key]: text }, key, sample);
  const isCard = key.startsWith('card_') || key.startsWith('btn_');
  /** ข้อความการ์ดที่ใช้แสดงตัวอย่าง: ข้อความที่กำลังแก้ (ทุกช่องของการ์ด) */
  const cm = (k: MsgKey, v: Record<string, string> = {}) => renderMsg({ [k]: drafts[k] ?? '' }, k, { ...sample, ...v });
  const [btns, setBtns] = useState<CardButton[]>(data.card_buttons ?? []);
  const [chg, setChg] = useState({ change_customer: s.change_customer !== false, change_agent: s.change_agent !== false });
  async function toggleChange(k: keyof typeof chg, v: boolean) {
    const prev = chg; setChg({ ...chg, [k]: v });
    const r = await call({ action: 'change_flags', [k]: v });
    if (!r.ok) { setChg(prev); toast(r.error ?? 'บันทึกไม่สำเร็จ'); return; }
    toast(`${k === 'change_agent' ? 'ตัวแทน' : 'ลูกค้า'}: ${v ? 'เปิด' : 'ปิด'}ปุ่มเปลี่ยนแพ็กเกจแล้ว`); reload();
  }
  const [btnBusy, setBtnBusy] = useState(false);
  const btnsDirty = JSON.stringify(btns) !== JSON.stringify(data.card_buttons ?? []);
  const btnBad = (b: CardButton) => !b.label.trim() ? 'ใส่ชื่อปุ่ม' : !b.value.trim() ? (b.kind === 'link' ? 'ใส่ลิงก์' : 'ใส่ข้อความ') : b.kind === 'link' && !cardLinkOk(b.value) ? 'ลิงก์ต้องขึ้นต้นด้วย https:// · tel: · line://' : '';
  async function saveBtns() {
    setBtnBusy(true);
    const r = await call({ action: 'card_buttons', buttons: btns });
    setBtnBusy(false);
    toast(r.ok ? 'บันทึกปุ่มแล้ว — การ์ดใบถัดไปมีปุ่มใหม่' : r.error ?? 'บันทึกไม่สำเร็จ');
    if (r.ok) reload();
  }

  function insert(v: string) {
    const el = area.current;
    const token = `{${v}}`;
    if (!el) { setDrafts({ ...drafts, [key]: text + token }); return; }
    const a = el.selectionStart ?? text.length, b = el.selectionEnd ?? text.length;
    setDrafts({ ...drafts, [key]: (text.slice(0, a) + token + text.slice(b)).slice(0, max) });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + token.length, a + token.length); });
  }
  async function save() {
    setBusy(true);
    // ส่งเฉพาะข้อความที่ต่างจากข้อความตั้งต้น (ที่เหลือ = ใช้ข้อความตั้งต้น)
    const r = await call({ action: 'messages', messages: Object.fromEntries(MSG_KEYS.filter(custom).map((k) => [k, drafts[k]])) });
    setBusy(false);
    toast(r.ok ? 'บันทึกข้อความแล้ว — บอทใช้ข้อความใหม่ทันที' : r.error ?? 'บันทึกไม่สำเร็จ');
    if (r.ok) reload();
  }

  return (
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-gray-900"><i className="fa-solid fa-comment-dots text-pink-500 mr-1" />ข้อความที่ส่งให้ลูกค้า</h3>
          <p className="text-[11px] text-gray-500 mt-0.5">เลือกข้อความ แก้ได้ตามสไตล์ร้าน · กดปุ่ม {'{ตัวแปร}'} เพื่อแทรกข้อมูลจริงของลูกค้า · ด้านขวาคือตัวอย่างที่ลูกค้าจะเห็นในแชท</p>
        </div>
        <button type="button" disabled={busy || !dirty} onClick={save} className={btn}><i className="fa-solid fa-floppy-disk" />{busy ? 'กำลังบันทึก…' : 'บันทึกข้อความ'}</button>
      </div>

      <div className="grid md:grid-cols-[220px_1fr] gap-4">
        {/* รายการข้อความ */}
        <div className="flex md:flex-col gap-1.5 overflow-x-auto md:overflow-visible pb-1">
          {MSG_KEYS.map((k) => (
            <button key={k} type="button" onClick={() => setKey(k)}
              className={`text-left text-[11px] font-bold px-3 py-2 rounded-xl border flex-shrink-0 ${key === k ? 'border-purple-500 bg-purple-50 text-purple-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
              {RENEW_MSGS[k].label}
              {(custom(k) || changed(k)) && <span className={`ml-1.5 text-[9px] px-1.5 py-0.5 rounded ${changed(k) ? 'bg-amber-100 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>{changed(k) ? 'ยังไม่บันทึก' : 'แก้แล้ว'}</span>}
            </button>
          ))}
        </div>

        {/* แก้ไข + ตัวอย่าง */}
        <div className="grid lg:grid-cols-2 gap-4 min-w-0">
          <div className="space-y-2 min-w-0">
            <div>
              <div className="text-xs font-extrabold text-gray-900">{def.label}</div>
              <div className="text-[10px] text-gray-400">ส่งเมื่อ: {def.when}</div>
            </div>
            <textarea ref={area} className={inp + ' h-44 font-mono leading-relaxed'} value={text} maxLength={max}
              onChange={(e) => setDrafts({ ...drafts, [key]: e.target.value })} />
            <div className="flex items-center justify-between text-[10px] text-gray-400">
              <span>{text.length}/{max} ตัวอักษร</span>
              <button type="button" className="font-bold text-purple-700 hover:underline disabled:opacity-40" disabled={text === def.def}
                onClick={() => setDrafts({ ...drafts, [key]: def.def })}>คืนค่าเดิม</button>
            </div>
            {key === 'btn_change' && <div className="rounded-xl border border-gray-200 p-2.5 space-y-1.5">
              <div className="text-[11px] font-extrabold text-gray-800">แสดงปุ่ม &quot;เปลี่ยนเป็น…&quot; บนการ์ด</div>
              <div className="grid grid-cols-2 gap-1.5">
                {([['change_customer', 'ลูกค้า'], ['change_agent', 'ตัวแทน']] as const).map(([k, label]) => (
                  <label key={k} className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px] font-bold cursor-pointer ${chg[k] ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-gray-200 bg-gray-50 text-gray-500'}`}>
                    <span>{label}: {chg[k] ? 'เปิด' : 'ปิด'}</span>
                    <input type="checkbox" className="accent-emerald-600 w-4 h-4" checked={chg[k]} onChange={(e) => void toggleChange(k, e.target.checked)} />
                  </label>
                ))}
              </div>
              <p className="text-[10px] text-gray-400">ปิด = การ์ดมีแค่ปุ่มต่อแพ็กเดิม (บันทึกทันทีที่กด)</p>
            </div>}
            {def.vars.length > 0 && <div className="flex flex-wrap gap-1.5">
              {def.vars.map((v) => (
                <button key={v} type="button" onClick={() => insert(v)} title={`แทรก {${v}}`}
                  className="text-[10px] font-bold px-2 py-1 rounded-lg bg-sky-50 text-sky-700 border border-sky-100 hover:bg-sky-100">
                  {'{'}{v}{'}'} <span className="font-normal text-sky-500">{VAR_LABEL[v] ?? ''}</span>
                </button>
              ))}
            </div>}
          </div>

          <div className="space-y-2 min-w-0">
            <div className="text-xs font-extrabold text-gray-900">ตัวอย่างที่ลูกค้าเห็น</div>
            <div className="rounded-2xl p-4 min-h-44" style={{ background: '#8cabd9' }}>
              <div className="flex items-start gap-2">
                <div className="w-8 h-8 rounded-full bg-white/80 grid place-items-center text-[11px] font-black text-gray-500 flex-shrink-0">ร้าน</div>
                {isCard ? <CardPreview
                  title={cm(key === 'card_title_soon' ? 'card_title_soon' : key === 'card_title_late' ? 'card_title_late' : 'card_title_list', { product: 'แฟมไทย', email: 'customer@gmail.com' })}
                  late={key === 'card_late' || key === 'card_title_late'}
                  due={cm('card_due', { deadline: '2 ธ.ค.', late_fee: baht(s.late_fee) })} lateLine={cm('card_late', { deadline: '2 ธ.ค.', late_fee: baht(s.late_fee) })}
                  current={cm('btn_current', { package: 'แฟมไทย', price: baht(95 + (key === 'card_late' ? s.late_fee : 0)) })}
                  change={chg.change_customer ? [cm('btn_change', { package: 'แฟมนอก', price: baht(60 + (key === 'card_late' ? s.late_fee : 0)) })] : []}
                  extra={btns.filter((b) => b.label.trim()).map((b) => b.label)} stop={cm('btn_stop')} />
                  : <div className="bg-white rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-[13px] text-gray-800 whitespace-pre-wrap break-words max-w-full shadow-sm">{preview || <span className="text-gray-400">(ว่าง = ใช้ข้อความตั้งต้น)</span>}</div>}
              </div>
            </div>
            <p className="text-[10px] text-gray-400">ตัวอย่างใช้ข้อมูลสมมติ (เมล customer@gmail.com · ยอด ฿59) และการตั้งค่าจริงของร้าน · ข้อความว่าง = ใช้ข้อความตั้งต้น</p>
          </div>
        </div>
      </div>

      {/* ปุ่มเพิ่มเติมบนการ์ด */}
      <div className="border-t border-gray-100 pt-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="text-xs font-extrabold text-gray-900"><i className="fa-solid fa-hand-pointer text-pink-500 mr-1" />ปุ่มเพิ่มเติมบนการ์ด (สูงสุด {CARD_BTN_MAX} ปุ่ม)</h4>
            <p className="text-[10px] text-gray-400 mt-0.5">ขึ้นใต้ปุ่มแพ็กเกจ ก่อนปุ่มไม่ต่ออายุ · <b>เปิดลิงก์</b> = เว็บร้าน / กลุ่ม / โทร (https:// · tel: · line://) · <b>ส่งข้อความ</b> = ลูกค้ากดแล้วส่งข้อความนั้นเข้าแชทร้าน เช่น &quot;ขอคุยกับแอดมินค่ะ&quot;</p>
          </div>
          <div className="flex gap-2">
            <button type="button" className={btnSm} disabled={btns.length >= CARD_BTN_MAX} onClick={() => setBtns([...btns, { label: '', kind: 'text', value: '' }])}><i className="fa-solid fa-plus" />เพิ่มปุ่ม</button>
            <button type="button" className={btn} disabled={btnBusy || !btnsDirty || btns.some((b) => !!btnBad(b))} onClick={saveBtns}><i className="fa-solid fa-floppy-disk" />{btnBusy ? 'กำลังบันทึก…' : 'บันทึกปุ่ม'}</button>
          </div>
        </div>
        {!btns.length && <p className="text-[11px] text-gray-400">ยังไม่มีปุ่มเพิ่มเติม — กด &quot;เพิ่มปุ่ม&quot; เช่น ทักแอดมิน / ดูแพ็กเกจทั้งหมด / โทรหาร้าน</p>}
        {btns.map((b, i) => {
          const set = (v: Partial<CardButton>) => setBtns(btns.map((x, j) => (j === i ? { ...x, ...v } : x)));
          const bad = btnBad(b);
          return (
            <div key={i} className="grid grid-cols-12 gap-2 items-end rounded-2xl bg-gray-50 p-3">
              <label className="col-span-12 sm:col-span-3 space-y-1"><span className="block text-[10px] text-gray-400">ชื่อปุ่ม ({b.label.length}/40)</span>
                <input className={inp} maxLength={40} value={b.label} placeholder="เช่น ทักแอดมิน" onChange={(e) => set({ label: e.target.value })} /></label>
              <label className="col-span-5 sm:col-span-2 space-y-1"><span className="block text-[10px] text-gray-400">กดแล้ว</span>
                <select className={inp} value={b.kind} onChange={(e) => set({ kind: e.target.value as CardButton['kind'] })}><option value="text">ส่งข้อความ</option><option value="link">เปิดลิงก์</option></select></label>
              <label className="col-span-7 sm:col-span-6 space-y-1"><span className="block text-[10px] text-gray-400">{b.kind === 'link' ? 'ลิงก์' : 'ข้อความที่ส่งเข้าแชท'}</span>
                <input className={inp} maxLength={b.kind === 'link' ? 1000 : 300} value={b.value} placeholder={b.kind === 'link' ? 'https://… หรือ tel:0812345678' : 'ขอคุยกับแอดมินค่ะ'} onChange={(e) => set({ value: e.target.value })} /></label>
              <div className="col-span-12 sm:col-span-1 h-[38px] flex items-center justify-end gap-1">
                <button type="button" className={btnSm} disabled={i === 0} aria-label="เลื่อนขึ้น" onClick={() => { const n = [...btns]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setBtns(n); }}>↑</button>
                <button type="button" className={btnSm + ' text-red-600'} aria-label="ลบปุ่ม" onClick={() => setBtns(btns.filter((_, j) => j !== i))}><i className="fa-solid fa-trash" /></button>
              </div>
              {bad && <p className="col-span-12 text-[10px] text-red-500">{bad}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** ตัวอย่างการ์ดเตือนใน LINE (หน้าข้อความถึงลูกค้า) — โครงเดียวกับ flexCard ใน lib/renew.ts */
function CardPreview({ title, late, due, lateLine, current, change, extra, stop }: {
  title: string; late: boolean; due: string; lateLine: string; current: string; change: string[]; extra: string[]; stop: string;
}) {
  const cut = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, 40);
  return (
    <div className="bg-white rounded-2xl shadow-sm w-64 max-w-full overflow-hidden text-[12px] text-gray-800">
      <div className="p-3.5 space-y-1">
        <div className="text-[15px] font-extrabold break-words">{title}</div>
        <div>fam: fam01@gmail.com</div>
        <div>เมล: customer@gmail.com</div>
        <div className="text-red-600">{late ? 'หมดอายุแล้วเมื่อ 30 พ.ย. 2569' : 'หมดอายุ 30 พ.ย. 2569 (อีก 2 วัน)'}</div>
        <div className="border-t border-gray-100 my-1.5" />
        <div className={`font-bold break-words ${late ? 'text-red-600' : 'text-pink-500'}`}>{late ? lateLine : due}</div>
      </div>
      <div className="px-3.5 pb-3.5 space-y-1.5">
        <div className="rounded-lg bg-pink-500 text-white text-center font-bold py-2 px-2 truncate">{cut(current)}</div>
        {change.map((c, i) => <div key={i} className="rounded-lg bg-gray-200 text-gray-800 text-center font-bold py-2 px-2 truncate">{cut(c)}</div>)}
        {extra.map((c, i) => <div key={'x' + i} className="rounded-lg bg-gray-200 text-gray-800 text-center font-bold py-2 px-2 truncate">{cut(c)}</div>)}
        <div className="text-center text-gray-500 py-1.5 truncate">{cut(stop)}</div>
      </div>
    </div>
  );
}
