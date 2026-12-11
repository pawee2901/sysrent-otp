'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';

type Confirm = { source: string; code: string; link: string; at: string };
type Source = { email: string; confirm: Confirm | null; lastMail: string | null };
type Data = { receiver: { id: string; email: string } | null; sources: Source[]; others: Confirm[]; readError?: string; error?: string };
type Access = { type: 'pin' | 'username' | 'email'; value: string };

/** หน้าตั้งค่า "การส่งต่อและ POP/IMAP" ของ Gmail (บัญชีแรกที่ล็อกอินอยู่ในเบราว์เซอร์) */
const GMAIL_FWD = 'https://mail.google.com/mail/u/0/#settings/fwdandpop';

const tTh = (iso: string) => new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });

/**
 * แท็บอีเมล: "ส่งต่อ Gmail เข้ากล่องรับรหัส"
 *   1) เลือกกล่องรับรหัส 1 กล่อง (กล่อง Gmail / Hotmail / Maily ที่เพิ่มไว้แล้ว)
 *   2) เพิ่ม Gmail ที่จะส่งต่อเข้ามา → ทำตามขั้นตอนใน Gmail → รหัสยืนยันขึ้นในหน้านี้ → กดยืนยันเองได้
 * ลูกค้าค้นหาด้วย Gmail นั้นได้ทันทีหลังส่งต่อทำงาน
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
  /**
   * เพิ่มได้ทีละหลายอีเมล (วางรายการ คั่นด้วยขึ้นบรรทัด / , / เว้นวรรค) — สูงสุด 50 ต่อครั้ง
   * เว็บที่มีรหัส: หลายอีเมล + รหัส 4 หลัก = สุ่มรหัสให้แต่ละอีเมล (ดู/แก้ได้ในรายการอีเมลด้านบน) · ชื่อยูส/อีเมลตัวแทน ต้องเพิ่มทีละอีเมล
   */
  async function add(e?: React.FormEvent, mail = email) {
    e?.preventDefault();
    const list = [...new Set(mail.toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [])];
    if (!list.length) { toast('กรอก Gmail ที่จะส่งต่อ'); return; }
    if (list.length > 50) { toast('เพิ่มได้ครั้งละไม่เกิน 50 อีเมล'); return; }
    if (agent && list.length > 1 && access.type !== 'pin') { toast('แบบชื่อยูส / อีเมลตัวแทน ต้องเพิ่มทีละอีเมล — หรือเลือกแบบรหัส 4 หลัก ระบบจะสุ่มรหัสให้แต่ละอีเมล'); return; }
    setBusy(true);
    const ok: string[] = []; const fail: string[] = [];
    for (const em of list) {
      const value = agent && list.length > 1 ? String(Math.floor(Math.random() * 10000)).padStart(4, '0') : access.value;
      const r = await fetch('/api/manage/forward', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add', email: em, ...(agent ? { access_pin: value, access_type: access.type } : {}) }) }).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      if (r?.ok) { ok.push(em); if (j.account) onAccount(j.account); } else fail.push(`${em} (${j.error ?? 'ไม่สำเร็จ'})`);
    }
    setBusy(false);
    if (ok.length) setEmail(fail.length ? fail.map((f) => f.split(' ')[0]).join('\n') : '');
    toast([ok.length ? `เพิ่มแล้ว ${ok.length} อีเมล — ตั้งส่งต่อใน Gmail ของแต่ละบัญชี แล้วกด "ตรวจใหม่"` : '', fail.length ? `ไม่สำเร็จ: ${fail.join(', ')}` : ''].filter(Boolean).join(' · '));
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
          <p className="text-xs text-gray-500">ตั้ง Gmail หลายบัญชีให้ส่งต่อเมลมาที่กล่องรับรหัสกล่องเดียว — ไม่ต้องใช้ App Password ของทุกบัญชี · ลูกค้าค้นหาด้วย Gmail นั้นเหมือนเดิม</p>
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
          {guide && <div className="space-y-2 pt-1">
            {/* มี 2 อีเมล: Gmail ที่จะส่งต่อ (ต้นทาง ตั้งค่าที่นี่) → กล่องรับรหัส (ปลายทาง ไม่ต้องทำอะไร) */}
            <div className="rounded-xl bg-gray-50 border border-gray-100 p-2.5 text-[11px] text-gray-600 leading-relaxed">
              <div className="flex flex-wrap items-center gap-1.5 font-bold">
                <span className="px-2 py-0.5 rounded-lg bg-white border border-gray-200 text-gray-800">Gmail ที่จะส่งต่อ <span className="font-normal text-gray-400">เช่น shop01@gmail.com</span></span>
                <i className="fa-solid fa-arrow-right text-sky-500" /><span className="text-sky-600">ส่งต่อ</span><i className="fa-solid fa-arrow-right text-sky-500" />
                <span className="px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 break-all">{recv}</span>
              </div>
              <p className="mt-1.5">ตั้งค่าที่ <b>Gmail ที่จะส่งต่อ</b> (Gmail ที่ลูกค้าใช้ค้นหารหัส) — กล่องรับรหัส <b className="break-all">{recv}</b> ไม่ต้องเข้าไปทำอะไร</p>
            </div>
            <div className={step}><span className={num}>1</span><span>ใส่ Gmail ในช่อง <b>เพิ่ม Gmail ที่จะส่งต่อ</b> ด้านล่าง แล้วกดเพิ่ม</span></div>
            <div className={step}><span className={num}>2</span><span>เปิด Gmail บนคอม แล้ว<b>ล็อกอินด้วย Gmail นั้น</b> (เช่น shop01@gmail.com — <b>ไม่ใช่</b> <span className="break-all">{recv}</span>)</span></div>
            <div className={step}><span className={num}>3</span><span className="space-y-1">
              <a href={GMAIL_FWD} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white bg-red-500 hover:bg-red-600 rounded-lg px-3 py-1.5"><i className="fa-brands fa-google" />เปิดหน้าตั้งค่าการส่งต่อของ Gmail<i className="fa-solid fa-arrow-up-right-from-square text-[9px]" /></a>
              <span className="block text-[11px] text-gray-400">หรือกด ⚙️ › <b>ดูการตั้งค่าทั้งหมด</b> › แท็บ <b>การส่งต่อและ POP/IMAP</b> · ถ้าเปิดแล้วเป็นบัญชีอื่น ให้เปิดในหน้าต่างไม่ระบุตัวตน (Incognito) แล้วล็อกอิน Gmail ที่จะส่งต่อ</span>
            </span></div>
            <div className={step}><span className={num}>4</span><span>กด <b>เพิ่มที่อยู่สำหรับส่งต่อ</b> ใส่ <b className="text-sky-700 break-all">{recv}</b> → ถัดไป → ดำเนินการต่อ</span></div>
            <div className={step}><span className={num}>5</span><span>กลับมาหน้านี้ กด <b>ตรวจใหม่</b> — รหัสยืนยัน 9 หลักจะขึ้นข้างอีเมลในรายการ กดคัดลอกไปใส่ใน Gmail แล้วกดยืนยัน (หรือกดปุ่ม <b>ยืนยันการส่งต่อ</b>)</span></div>
            <div className={step}><span className={num}>6</span><span>ใน Gmail เลือก <b>ส่งต่อสำเนาของอีเมลขาเข้าไปยัง {recv}</b> แล้วกด <b>บันทึกการเปลี่ยนแปลง</b> — เสร็จแล้วป้ายจะเป็น &quot;ส่งต่อแล้ว&quot; เมื่อมีเมลเข้ามา</span></div>
          </div>}
        </div>

        {/* 3) เพิ่มอีเมลที่ส่งต่อ */}
        <form onSubmit={(e) => void add(e)} className="space-y-2">
          <label className="text-xs font-extrabold text-gray-800">เพิ่ม Gmail ที่จะส่งต่อ</label>
          <p className="text-[11px] text-gray-500 -mt-1">Gmail ที่ลูกค้าจะกรอกค้นหารหัส — ไม่ใช่ <span className="break-all">{recv}</span> · วางหลายอีเมลพร้อมกันได้ บรรทัดละ 1 อีเมล{agent ? ' (แบบรหัส 4 หลัก ระบบสุ่มรหัสให้แต่ละอีเมล)' : ''}</p>
          <div className="flex flex-wrap gap-2">
            <textarea value={email} onChange={(e) => setEmail(e.target.value)} rows={Math.min(6, Math.max(1, email.split('\n').length))} placeholder={'เช่น shop01@gmail.com\nshop02@gmail.com'}
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono resize-y focus:ring-2 focus:ring-sky-500 outline-none" />
            <button type="submit" disabled={busy} className="self-start bg-gray-900 hover:bg-black text-white font-bold text-xs px-4 py-2 rounded-xl disabled:opacity-50"><i className="fa-solid fa-plus mr-1" />เพิ่มอีเมล</button>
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
          {d.sources.length === 0 && <p className="text-xs text-gray-400">ยังไม่มี — เพิ่ม Gmail ด้านบน</p>}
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
