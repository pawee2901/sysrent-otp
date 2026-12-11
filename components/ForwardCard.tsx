'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';

type Confirm = { source: string; code: string; link: string; at: string };
type Source = { email: string; confirm: Confirm | null; lastMail: string | null };
type Data = { receiver: { id: string; email: string } | null; sources: Source[]; others: Confirm[]; readError?: string; error?: string };
type Access = { type: 'pin' | 'username' | 'email'; value: string };

const tTh = (iso: string) => new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });

/**
 * แท็บอีเมล: "ส่งต่อ Gmail เข้ากล่องรับรหัส"
 *   1) เลือกกล่องรับรหัส 1 กล่อง (กล่อง Gmail / Hotmail / Maily ที่เพิ่มไว้แล้ว)
 *   2) เพิ่มอีเมลบัญชีแอปที่จะส่งต่อเข้ามา → ทำตามขั้นตอนใน Gmail → รหัสยืนยันขึ้นในหน้านี้ → กดยืนยันเองได้
 * ลูกค้าค้นหาด้วยอีเมลบัญชีแอปได้ทันทีหลังส่งต่อทำงาน
 */
export function ForwardCard({ boxes, agent, toast, onAccount, accessField, onClose }: {
  boxes: { id: string; email: string; active: boolean; provider?: string }[];
  agent: boolean;   // เว็บที่ลูกค้าต้องกรอกรหัส → ตั้งรหัสให้อีเมลที่เพิ่มด้วย
  toast: (t: string) => void;
  onAccount: (a: unknown) => void;
  accessField: (v: Access, set: React.Dispatch<React.SetStateAction<Access>>) => ReactNode;
  onClose?: () => void;   // เปิดเป็นหน้าต่าง (กดจากการ์ด "ส่งต่อ Gmail" ข้างการ์ด Gmail)
}) {
  const [d, setD] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [access, setAccess] = useState<Access>({ type: 'pin', value: String(Math.floor(Math.random() * 10000)).padStart(4, '0') });
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch('/api/manage/forward').catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setLoading(false);
    if (r?.ok && j) setD(j as Data); else if (j?.limited) setD(null); else toast(j?.error ?? 'โหลดข้อมูลการส่งต่อไม่สำเร็จ');
  }, [toast]);
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    const r = await fetch('/api/manage/forward', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { toast(j.error ?? 'บันทึกไม่สำเร็จ'); return null; }
    return j as { account?: unknown };
  }
  async function add(e?: React.FormEvent, mail = email) {
    e?.preventDefault();
    const em = mail.trim().toLowerCase();
    if (!em) { toast('กรอกอีเมลบัญชีที่จะส่งต่อ'); return; }
    const j = await post({ action: 'add', email: em, ...(agent ? { access_pin: access.value, access_type: access.type } : {}) });
    if (!j) return;
    if (j.account) onAccount(j.account);
    setEmail('');
    toast(`เพิ่ม ${em} แล้ว — ทำตามขั้นตอนใน Gmail แล้วกด "ตรวจใหม่" เพื่อดูรหัสยืนยัน`);
    void load();
  }
  const copy = (s: string, what: string) => navigator.clipboard?.writeText(s).then(() => toast(`คัดลอก${what}แล้ว`)).catch(() => {});

  // เปิดเป็นหน้าต่าง: พื้นหลังมืด + ปุ่มปิด · โหลดอยู่ก็แสดงหน้าต่างไว้ก่อน
  const wrap = (body: ReactNode) => !onClose ? body : (
    <div className="adm-modal fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3" style={{ backdropFilter: 'blur(2px)' }} role="dialog" aria-modal="true" aria-label="ส่งต่อ Gmail เข้ากล่องรับรหัส"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="relative w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-3xl bg-white shadow-xl">
        <button type="button" onClick={onClose} aria-label="ปิด" className="absolute top-3 right-3 z-10 text-gray-400 hover:text-gray-600 w-8 h-8 rounded-full flex items-center justify-center"><i className="fa-solid fa-xmark" /></button>
        {body}
      </div>
    </div>
  );
  if (!d) return onClose ? wrap(<p className="p-10 text-center text-xs text-gray-400"><i className="fa-solid fa-spinner fa-spin mr-1" />กำลังโหลด…</p>) : null;
  const usable = boxes.filter((b) => b.active && b.provider !== 'totp');   // บัญชีรหัส 2 ชั้นไม่มีกล่องเมลให้รับ
  const recv = d.receiver?.email ?? '';
  const step = 'flex gap-2 text-xs text-gray-600 leading-relaxed';
  const num = 'w-5 h-5 rounded-full bg-gray-900 text-white text-[10px] font-black flex items-center justify-center flex-shrink-0 mt-px';

  return wrap(
    <div className={onClose ? 'p-5 md:p-6 pr-12 md:pr-12 space-y-4' : 'main-card rounded-3xl border border-sky-200 p-5 md:p-6 space-y-4'}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2"><i className="fa-solid fa-share-from-square text-sky-600 text-lg" /><h2 className="text-base font-extrabold text-gray-900">ส่งต่อ Gmail เข้ากล่องรับรหัส</h2></div>
          <p className="text-xs text-gray-500">ตั้งอีเมลบัญชีแอป (เช่น Netflix) ให้ส่งต่อเมลมาที่กล่องรับรหัสกล่องเดียว — ไม่ต้องใช้ App Password ของทุกบัญชี · ลูกค้าค้นหาด้วยอีเมลบัญชีแอปเหมือนเดิม</p>
        </div>
        {d.receiver && <button type="button" onClick={() => void load()} disabled={loading} className="text-xs font-bold text-sky-700 hover:underline flex-shrink-0 disabled:opacity-50"><i className={`fa-solid fa-rotate mr-1 ${loading ? 'fa-spin' : ''}`} />ตรวจใหม่</button>}
      </div>

      {/* 1) กล่องรับรหัส */}
      <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3 space-y-2">
        <label className="text-xs font-extrabold text-sky-900">กล่องรับรหัส (ส่งต่อมาที่อีเมลนี้)</label>
        {usable.length === 0 ? (
          <p className="text-xs text-sky-800">ยังไม่มีกล่องอีเมลของร้าน — กด <b>เพิ่ม</b> ที่การ์ด Gmail ด้านบนก่อน (อีเมลที่ใช้รับรหัส + App Password) แล้วกลับมาเลือกที่นี่</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <select value={d.receiver?.id ?? ''} disabled={busy}
              onChange={async (e) => { if (await post({ action: 'receiver', boxId: e.target.value })) { toast('ตั้งกล่องรับรหัสแล้ว'); void load(); } }}
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-sky-200 text-xs bg-white focus:ring-2 focus:ring-sky-500 outline-none">
              <option value="">— เลือกกล่องรับรหัส —</option>
              {usable.map((b) => <option key={b.id} value={b.id}>{b.email}</option>)}
            </select>
            {recv && <button type="button" onClick={() => copy(recv, 'อีเมลกล่องรับรหัส')} className="bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs px-3 py-2 rounded-xl"><i className="fa-regular fa-copy mr-1" />คัดลอกอีเมล</button>}
          </div>
        )}
      </div>

      {d.readError && <p className="text-xs font-bold text-rose-600"><i className="fa-solid fa-triangle-exclamation mr-1" />{d.readError}</p>}

      {d.receiver && (<>
        {/* 2) วิธีตั้งใน Gmail */}
        <div className="rounded-2xl border border-gray-200 p-3 space-y-2">
          <button type="button" onClick={() => setGuide((g) => !g)} className="w-full flex items-center justify-between text-xs font-extrabold text-gray-800">
            <span><i className="fa-brands fa-google text-red-500 mr-1" />วิธีตั้งส่งต่อใน Gmail (ทำบนคอม)</span><i className={`fa-solid fa-chevron-${guide ? 'up' : 'down'} text-gray-400`} />
          </button>
          {guide && <div className="space-y-1.5 pt-1">
            <div className={step}><span className={num}>1</span><span>เข้า Gmail ด้วยอีเมลของบัญชีแอป (เช่น บัญชี Netflix)</span></div>
            <div className={step}><span className={num}>2</span><span>กด ⚙️ › <b>ดูการตั้งค่าทั้งหมด</b> › แท็บ <b>การส่งต่อและ POP/IMAP</b></span></div>
            <div className={step}><span className={num}>3</span><span>กด <b>เพิ่มที่อยู่สำหรับส่งต่อ</b> ใส่ <b className="text-sky-700 break-all">{recv}</b> → ถัดไป → ดำเนินการต่อ</span></div>
            <div className={step}><span className={num}>4</span><span>เพิ่มอีเมลบัญชีนั้นในรายการด้านล่าง แล้วกด <b>ตรวจใหม่</b> — รหัสยืนยันจะขึ้นในหน้านี้ เอาไปใส่ใน Gmail (หรือกด <b>ยืนยันการส่งต่อ</b>)</span></div>
            <div className={step}><span className={num}>5</span><span>เลือก <b>ส่งต่อสำเนาของอีเมลขาเข้าไปยัง…</b> แล้วกด <b>บันทึกการเปลี่ยนแปลง</b></span></div>
          </div>}
        </div>

        {/* 3) เพิ่มอีเมลที่ส่งต่อ */}
        <form onSubmit={(e) => void add(e)} className="space-y-2">
          <label className="text-xs font-extrabold text-gray-800">เพิ่มอีเมลที่ส่งต่อเข้ามา</label>
          <div className="flex flex-wrap gap-2">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="เช่น netflix01@gmail.com"
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-sky-500 outline-none" />
            <button type="submit" disabled={busy} className="bg-gray-900 hover:bg-black text-white font-bold text-xs px-4 py-2 rounded-xl disabled:opacity-50"><i className="fa-solid fa-plus mr-1" />เพิ่มอีเมล</button>
          </div>
          {agent && <div className="max-w-md">{accessField(access, setAccess)}</div>}
        </form>

        {/* รหัสยืนยันของอีเมลที่ยังไม่ได้เพิ่ม */}
        {d.others.length > 0 && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 space-y-2">
            <p className="text-xs font-extrabold text-amber-900"><i className="fa-solid fa-key mr-1" />มีรหัสยืนยันจากอีเมลที่ยังไม่อยู่ในรายการ</p>
            {d.others.map((c) => (
              <div key={c.source} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-amber-900 font-bold break-all">{c.source}</span>
                {c.code && <button type="button" onClick={() => copy(c.code, 'รหัสยืนยัน')} className="font-mono font-extrabold text-amber-900 bg-white border border-amber-300 rounded-lg px-2 py-0.5">{c.code}</button>}
                <button type="button" disabled={busy || (agent && !access.value)} onClick={() => void add(undefined, c.source)} className="ml-auto text-[11px] font-bold text-sky-700 hover:underline disabled:opacity-50">+ เพิ่มอีเมลนี้</button>
              </div>
            ))}
          </div>
        )}

        {/* รายการอีเมลที่ส่งต่อ */}
        <div className="space-y-2">
          <p className="text-xs font-extrabold text-gray-800">อีเมลที่ส่งต่อ ({d.sources.length})</p>
          {d.sources.length === 0 && <p className="text-xs text-gray-400">ยังไม่มี — เพิ่มอีเมลบัญชีแอปด้านบน</p>}
          {d.sources.map((s) => (
            <div key={s.email} className="border border-gray-200 rounded-xl p-2.5 flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-gray-800 break-all flex-1 min-w-[160px]">{s.email}</span>
              {s.lastMail ? (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700" title={`เมลล่าสุด ${tTh(s.lastMail)}`}><i className="fa-solid fa-circle-check mr-1" />ส่งต่อแล้ว</span>
              ) : s.confirm ? (<>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">รอยืนยัน</span>
                {s.confirm.code && <button type="button" onClick={() => copy(s.confirm!.code, 'รหัสยืนยัน')} title="กดเพื่อคัดลอก" className="font-mono font-extrabold text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-2 py-0.5">{s.confirm.code}</button>}
                {s.confirm.link && <a href={s.confirm.link} target="_blank" rel="noreferrer noopener" className="text-[11px] font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-lg px-2.5 py-1"><i className="fa-solid fa-check mr-1" />ยืนยันการส่งต่อ</a>}
              </>) : (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-gray-100 text-gray-500">ยังไม่มีรหัสยืนยัน — ทำขั้นตอนที่ 3 แล้วกดตรวจใหม่</span>
              )}
              <button type="button" disabled={busy} title="ลบออกจากรายการ" aria-label={`ลบ ${s.email}`}
                onClick={async () => { if (!confirm(`ลบ ${s.email} ออกจากรายการส่งต่อ? (การตั้งส่งต่อใน Gmail ต้องปิดเองที่ Gmail)`)) return; if (await post({ action: 'remove', email: s.email })) { toast('ลบแล้ว'); void load(); } }}
                className="w-7 h-7 flex items-center justify-center text-xs text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"><i className="fa-regular fa-trash-can" /></button>
            </div>
          ))}
        </div>
      </>)}
    </div>
  );
}
