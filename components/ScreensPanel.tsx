'use client';
import { useEffect, useRef, useState } from 'react';
import { ACCESS_LABEL, type AccessType } from '@/lib/access';
import { useConfirm } from '@/components/ConfirmDialog';

/**
 * รหัสแยกจอ + จำกัดจำนวนรหัสต่อคน (หน้าต่าง "ลูกค้ายืนยันด้วยอะไร" ในแท็บอีเมล)
 * เช่น Disney+ 1 อีเมล 4 จอ → ตั้งรหัส 4 หลักแยกให้แต่ละจอ + จำกัดได้วันละกี่รหัส
 */
type Period = 'day' | 'month' | 'total';
type Screen = { id: string; label: string; pin: string; use_limit: number; limit_period: Period; active: boolean; used: number; grants?: number };
type Main = { use_limit: number; limit_period: Period; used: number; grants?: number };

const randomPin = () => String(Math.floor(Math.random() * 10000)).padStart(4, '0');
const dice = 'flex-shrink-0 text-[10px] font-bold px-2 py-1.5 rounded-lg text-purple-700 bg-purple-50 hover:bg-purple-100';

const PER: Record<Period, string> = { day: 'ต่อวัน', month: 'ต่อเดือน', total: 'ล็อกจนกว่าแอดมินเพิ่ม' };
const inp = 'rounded-lg border border-gray-200 px-2 py-1.5 text-xs outline-none focus:ring-2 focus:ring-purple-600';

async function call(method: string, body?: unknown, qs = '') {
  const r = await fetch(`/api/manage/screens${qs}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { j } : { error: (j.error as string) ?? 'บันทึกไม่สำเร็จ', j };
}

function Usage({ used, limit, period }: { used: number; limit: number; period: Period }) {
  if (!limit) return <span className="text-[10px] text-gray-400">ไม่จำกัด</span>;
  const full = used >= limit;
  return <span className={`text-[10px] font-bold ${full ? 'text-rose-600' : 'text-emerald-600'}`}>ใช้ {used}/{limit} {period === 'day' ? 'วันนี้' : period === 'month' ? 'เดือนนี้' : ''}</span>;
}

function LimitInput({ limit, period, onLimit, onPeriod }: { limit: string; period: Period; onLimit: (v: string) => void; onPeriod: (p: Period) => void }) {
  return (
    <span className="inline-flex items-center gap-1">
      <input className={`${inp} w-14 text-center`} inputMode="numeric" value={limit} placeholder="0" onChange={(e) => onLimit(e.target.value.replace(/\D/g, '').slice(0, 4))} aria-label="จำนวนรหัสสูงสุด" />
      <select className={inp} value={period} onChange={(e) => onPeriod(e.target.value as Period)} aria-label="รอบการนับ">
        <option value="total">ครั้ง (ล็อกจนกว่าแอดมินเพิ่ม)</option><option value="day">ครั้ง/วัน</option><option value="month">ครั้ง/เดือน</option>
      </select>
    </span>
  );
}

function ScreenRow({ s, accountId, type, onSaved, onDeleted, onErr }: { s: Screen; accountId: string; type: AccessType; onSaved: (s: Screen) => void; onDeleted: () => void; onErr: (t: string) => void }) {
  const [label, setLabel] = useState(s.label);
  const [pin, setPin] = useState(s.pin);
  const [limit, setLimit] = useState(String(s.use_limit || ''));
  const [period, setPeriod] = useState<Period>(s.limit_period);
  const [busy, setBusy] = useState(false);
  const [dialog, ask] = useConfirm();
  // กด +1 / บันทึกแล้ว → ค่าในช่องตามค่าจริงที่บันทึก (ไม่ขึ้นปุ่มบันทึกค้าง)
  useEffect(() => { setLimit(String(s.use_limit || '')); setPeriod(s.limit_period); }, [s.use_limit, s.limit_period]);
  useEffect(() => { setPin(s.pin); }, [s.pin]);   // รี OTP เปลี่ยนรหัสใหม่ → ช่องรหัสตามรหัสใหม่
  const dirty = label !== s.label || pin !== s.pin || Number(limit || 0) !== s.use_limit || period !== s.limit_period;
  async function patch(f: Record<string, unknown>) {
    setBusy(true);
    const { j, error } = await call('PATCH', { id: s.id, ...f });
    setBusy(false);
    if (error) { onErr(error); return; }
    onSaved(j.item as Screen);
  }
  async function grant() {
    if (!(await ask({ title: `รี OTP "${s.label}"?`, ok: '🔄 รี OTP', lines: [
      type === 'pin' ? 'เปลี่ยนเป็นรหัส 4 หลักใหม่ (รหัสเดิมใช้ไม่ได้)' : 'รหัสเดิมยังใช้ได้',
      <>นับครั้งใหม่ <b>{s.used}/{s.use_limit}</b> → <b className="text-emerald-600">0/{s.use_limit}</b></>,
    ] }))) return;
    setBusy(true);
    const { j, error } = await call('POST', { grant: true, account_id: accountId, who: s.id });
    setBusy(false);
    if (error) { onErr(error); return; }
    onSaved({ ...s, used: 0, grants: 0, pin: (j.pin as string | null) ?? s.pin });
  }
  async function del() {
    if (!(await ask({ title: `ลบ "${s.label}"?`, ok: 'ลบจอ', tone: 'red', icon: 'fa-solid fa-trash-can', lines: ['ลูกค้าที่ใช้รหัสของจอนี้จะขอ OTP ไม่ได้'] }))) return;
    setBusy(true);
    const { error } = await call('DELETE', undefined, `?id=${s.id}`);
    setBusy(false);
    if (error) { onErr(error); return; }
    onDeleted();
  }
  return (
    <div className={`rounded-xl border p-2 space-y-1.5 ${s.active ? 'border-gray-200' : 'border-gray-200 bg-gray-50 opacity-70'}`}>
      {dialog}
      <div className="flex items-center gap-1.5">
        <input className={`${inp} w-20 font-bold`} value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} aria-label="ชื่อจอ" />
        <input className={`${inp} flex-1 min-w-0 font-mono`} value={pin} maxLength={type === 'pin' ? 4 : 120}
          inputMode={type === 'pin' ? 'numeric' : 'text'} onChange={(e) => setPin(type === 'pin' ? e.target.value.replace(/\D/g, '') : e.target.value)} aria-label={ACCESS_LABEL[type]} />
        {type === 'pin' && <button type="button" onClick={() => setPin(randomPin())} title="สุ่มรหัส 4 หลักใหม่ (กดบันทึกเพื่อใช้)" className={dice}>🎲 สุ่ม</button>}
        <button type="button" disabled={busy} onClick={() => patch({ active: !s.active })} title={s.active ? 'ปิดรหัสนี้ชั่วคราว' : 'เปิดใช้รหัสนี้'}
          className={`text-[10px] font-bold px-2 py-1.5 rounded-lg border ${s.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-500 border-gray-200'}`}>{s.active ? 'เปิด' : 'ปิด'}</button>
        <button type="button" disabled={busy} onClick={del} className="text-rose-500 hover:text-rose-700 px-1" aria-label="ลบจอ"><i className="fa-solid fa-trash-can text-xs" /></button>
      </div>
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <LimitInput limit={limit} period={period} onLimit={setLimit} onPeriod={setPeriod} />
        <Usage used={s.used} limit={s.use_limit} period={s.limit_period} />
        {s.use_limit > 0 && !dirty && <button type="button" disabled={busy} onClick={grant} title="เปลี่ยนเป็นรหัส 4 หลักใหม่ + นับครั้งใหม่ (เช่น 1/1 → 0/1)"
          className="text-[10px] font-bold px-2 py-1 rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-40">🔄 รี OTP</button>}
        {dirty && <button type="button" disabled={busy} onClick={() => patch({ label, pin, use_limit: Number(limit || 0), limit_period: period })}
          className="text-[10px] font-bold px-3 py-1.5 rounded-lg bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-60">บันทึก</button>}
      </div>
    </div>
  );
}

/** จำข้อมูลที่โหลดแล้ว — เปิดซ้ำขึ้นทันที แล้วค่อยอัปเดตเบื้องหลัง */
type Loaded = { ready: boolean; screens: Screen[]; main: Main };
const cache = new Map<string, Loaded>();

export function ScreensPanel({ accountId, type, onErr, onCount, onMainPin }: { accountId: string; type: AccessType; onErr: (t: string) => void; onCount?: (n: number) => void; onMainPin?: (pin: string) => void }) {
  const [state, setStateRaw] = useState<Loaded | null>(() => cache.get(accountId) ?? null);
  const [dialog, ask] = useConfirm();
  const setState = (u: Loaded | null | ((s: Loaded | null) => Loaded | null)) => setStateRaw((cur) => {
    const next = typeof u === 'function' ? u(cur) : u;
    if (next) cache.set(accountId, next);
    return next;
  });
  const [mainLimit, setMainLimit] = useState(() => { const c = cache.get(accountId); return c?.main.use_limit ? String(c.main.use_limit) : ''; });
  const [mainPeriod, setMainPeriod] = useState<Period>(() => cache.get(accountId)?.main.limit_period ?? 'day');
  const [nLabel, setNLabel] = useState('');
  const [nPin, setNPin] = useState('');
  const [nLimit, setNLimit] = useState('');
  const [nPeriod, setNPeriod] = useState<Period>('total');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const errRef = useRef(onErr);
  errRef.current = onErr;

  const n = state?.screens.length;
  const countRef = useRef(onCount);
  countRef.current = onCount;
  useEffect(() => { if (n !== undefined) countRef.current?.(n); }, [n]);

  useEffect(() => {
    let off = false;
    call('GET', undefined, `?account=${accountId}`).then(({ j, error }) => {
      if (off) return;
      if (error) { errRef.current(error); return; }
      setState(j as Loaded);
      setMainLimit(j.main?.use_limit ? String(j.main.use_limit) : '');
      setMainPeriod(j.main?.limit_period === 'month' || j.main?.limit_period === 'total' ? j.main.limit_period : 'day');
    });
    return () => { off = true; };
  }, [accountId]);

  if (!state) return <p className="text-[11px] text-gray-400 text-center">กำลังโหลดรหัสแยกจอ…</p>;
  if (!state.ready) return <p className="text-[11px] text-amber-600 bg-amber-50 rounded-xl p-2">รหัสแยกจอ/จำกัดการค้นหา ยังใช้ไม่ได้ — แจ้งแอดมิน SysRent ให้รัน 0043_otp_screens.sql</p>;

  const flash = (t: string) => { setNote(t); setTimeout(() => setNote(''), 2500); };

  async function saveMain(plusOne = false) {
    setBusy(true);
    const lim = plusOne ? (state?.main.use_limit ?? 0) + 1 : Number(mainLimit || 0);
    const per = plusOne ? state?.main.limit_period ?? mainPeriod : mainPeriod;
    const { j, error } = await call('PUT', { account_id: accountId, use_limit: lim, limit_period: per });
    setBusy(false);
    if (error) { onErr(error); return; }
    setState((s) => s && { ...s, main: j.main as Main });
    setMainLimit(lim ? String(lim) : ''); setMainPeriod(per);
    flash(plusOne ? 'เพิ่มสิทธิ์ขอรหัสอีก 1 ครั้งแล้ว' : 'บันทึกการจำกัดแล้ว');
  }
  async function grantMain() {
    if (!state || !(await ask({ title: 'รี OTP รหัสหลัก?', ok: '🔄 รี OTP', lines: [
      type === 'pin' ? 'เปลี่ยนเป็นรหัส 4 หลักใหม่ (รหัสเดิมใช้ไม่ได้)' : 'รหัสเดิมยังใช้ได้',
      <>นับครั้งใหม่ <b>{state.main.used}/{state.main.use_limit}</b> → <b className="text-emerald-600">0/{state.main.use_limit}</b></>,
    ] }))) return;
    setBusy(true);
    const { j, error } = await call('POST', { grant: true, account_id: accountId, who: 'main' });
    setBusy(false);
    if (error) { onErr(error); return; }
    setState((s) => s && { ...s, main: { ...s.main, used: 0, grants: 0 } });
    if (j.pin) onMainPin?.(j.pin as string);
    flash(j.pin ? `รีแล้ว — รหัสใหม่ ${j.pin} · นับครั้งใหม่` : 'รีแล้ว — นับครั้งใหม่');
  }
  async function add() {
    setBusy(true);
    const { j, error } = await call('POST', { account_id: accountId, label: nLabel, pin: nPin, use_limit: Number(nLimit || 0), limit_period: nPeriod });
    setBusy(false);
    if (error) { onErr(error); return; }
    setState((s) => s && { ...s, screens: [...s.screens, j.item as Screen] });
    setNLabel(''); setNPin('');
    flash('เพิ่มจอแล้ว');
  }

  const { screens, main } = state;
  return (
    <div className="border-t border-gray-100 pt-4 space-y-3">
      {dialog}
      <div>
        <h4 className="text-xs font-extrabold text-gray-900 flex items-center gap-1.5"><i className="fa-solid fa-tv text-purple-600" />แยกจอ / จำกัดจำนวนรหัส</h4>
        <p className="text-[10px] text-gray-500 mt-0.5">เช่น 1 อีเมลขาย 4 จอ → ตั้ง{ACCESS_LABEL[type]}แยกให้แต่ละจอ และจำกัดว่าแต่ละคนรับ OTP ได้กี่ครั้ง (ครบแล้วล็อก กดค้นหาไม่ได้จนเริ่มรอบใหม่ · 0 = ไม่จำกัด)</p>
      </div>

      {screens.length === 0 ? (
        <div className="flex items-center justify-between gap-2 flex-wrap rounded-xl bg-gray-50 p-2">
          <span className="text-[11px] font-bold text-gray-700">จำกัดรหัสหลัก</span>
          <LimitInput limit={mainLimit} period={mainPeriod} onLimit={setMainLimit} onPeriod={setMainPeriod} />
          <Usage used={main.used} limit={main.use_limit} period={main.limit_period} />
          {main.use_limit > 0 && Number(mainLimit || 0) === main.use_limit && mainPeriod === main.limit_period &&
            <button type="button" disabled={busy} onClick={grantMain} title="เปลี่ยนเป็นรหัส 4 หลักใหม่ + นับครั้งใหม่ (เช่น 1/1 → 0/1)" className="text-[10px] font-bold px-2 py-1 rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-40">🔄 รี OTP</button>}
          {(Number(mainLimit || 0) !== main.use_limit || mainPeriod !== main.limit_period) &&
            <button type="button" disabled={busy} onClick={() => saveMain()} className="text-[10px] font-bold px-3 py-1.5 rounded-lg bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-60">บันทึก</button>}
        </div>
      ) : (
        <p className="text-[10px] text-amber-700 bg-amber-50 rounded-lg px-2 py-1.5">แยกจอแล้ว: รหัสหลักด้านบนใช้ขอ OTP ไม่ได้ ลูกค้าแต่ละจอกรอกรหัสของจอตัวเอง</p>
      )}

      {screens.length > 0 && (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
          {screens.map((s) => (
            <ScreenRow key={s.id} s={s} accountId={accountId} type={type} onErr={onErr}
              onSaved={(n) => { setState((st) => st && { ...st, screens: st.screens.map((x) => x.id === n.id ? n : x) }); flash('บันทึกแล้ว'); }}
              onDeleted={() => setState((st) => st && { ...st, screens: st.screens.filter((x) => x.id !== s.id) })} />
          ))}
        </div>
      )}

      <div className="rounded-xl border border-dashed border-purple-200 p-2 space-y-1.5">
        <div className="flex items-center gap-1.5">
          <input className={`${inp} w-20`} value={nLabel} maxLength={40} placeholder={`จอ ${screens.length + 1}`} onChange={(e) => setNLabel(e.target.value)} aria-label="ชื่อจอใหม่" />
          <input className={`${inp} flex-1 min-w-0 font-mono`} value={nPin} maxLength={type === 'pin' ? 4 : 120} inputMode={type === 'pin' ? 'numeric' : 'text'}
            placeholder={type === 'pin' ? 'รหัส 4 หลัก' : ACCESS_LABEL[type]} onChange={(e) => setNPin(type === 'pin' ? e.target.value.replace(/\D/g, '') : e.target.value)} aria-label={`${ACCESS_LABEL[type]}ของจอใหม่`} />
          {type === 'pin' && <button type="button" onClick={() => setNPin(randomPin())} title="สุ่มรหัส 4 หลัก" className={dice}>🎲 สุ่ม</button>}
        </div>
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <LimitInput limit={nLimit} period={nPeriod} onLimit={setNLimit} onPeriod={setNPeriod} />
          <button type="button" disabled={busy || !nPin.trim()} onClick={add}
            className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50"><i className="fa-solid fa-plus mr-1" />เพิ่มจอ</button>
        </div>
      </div>
      {note && <p className="text-[11px] text-emerald-600 font-bold text-center" role="status">{note}</p>}
      <p className="text-[10px] text-gray-400">ล็อกจนกว่าแอดมินเพิ่ม: ครบแล้วล็อกไว้ กด 🔄 รี OTP = เปลี่ยนรหัส 4 หลักใหม่ + นับครั้งใหม่ (1/1 → 0/1) ส่งรหัสใหม่ให้ลูกค้าแล้วขอ OTP ได้อีกรอบ · {PER.day}: เริ่มนับใหม่เที่ยงคืน · {PER.month}: เริ่มนับใหม่วันที่ 1 (เวลาไทย)</p>
    </div>
  );
}
