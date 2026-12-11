'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * แถวใต้อีเมลในแท็บอีเมล (หลังบ้านร้าน)
 *  - กล่องข้อความ: เปิดดูเมลล่าสุดทั้งหมดที่เข้ากล่องนี้ (เหมือนกล่องอีเมล) ในหลังบ้าน
 *  - เปลี่ยน App Password ของกล่อง Gmail/IMAP โดยไม่ต้องลบแล้วเพิ่มใหม่ (ระบบลองล็อกอินก่อนบันทึก)
 *  - บัญชีรหัส 2 ชั้น: เปลี่ยนคีย์ Authenticator
 */
type Box = { id: string; email: string; provider?: string };

async function patch(body: Record<string, unknown>) {
  const r = await fetch('/api/manage/mailbox', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { j } : { error: (j.error as string) ?? 'บันทึกไม่สำเร็จ' };
}

const linkBtn = 'inline-flex items-center gap-1 text-[10px] font-bold text-gray-400 hover:text-purple-600';
const btn = 'text-[11px] font-bold px-3 py-1.5 rounded-lg disabled:opacity-60';

export function MailboxExtras({ box, toast }: { box: Box; toast: (t: string) => void }) {
  const [mode, setMode] = useState<'' | 'pass'>('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const totp = box.provider === 'totp';
  const imap = box.provider !== 'graph' && box.provider !== 'maily' && !totp;

  async function savePass() {
    if (totp ? !pw.trim() : pw.trim().length < 4) { toast(totp ? 'วางคีย์รหัส 2 ชั้นใหม่ก่อน' : 'กรอก App Password ใหม่ก่อน'); return; }
    setBusy(true);
    const { j, error } = await patch(totp ? { id: box.id, totp: pw } : { id: box.id, password: pw });
    setBusy(false);
    if (error) { toast(error); return; }
    setPw(''); setMode('');
    toast(totp ? `เปลี่ยนคีย์แล้ว — รหัสตอนนี้ ${j?.now ?? '-'} (ตรงกับแอป Authenticator = คีย์ถูก)` : 'เปลี่ยนรหัสผ่านเรียบร้อย — ระบบล็อกอินด้วยรหัสใหม่ผ่านแล้ว');
  }

  if (!imap && !totp) return null;   // Hotmail / Maily ไม่มี App Password
  return (
    <div className="space-y-1.5">
      {mode === 'pass' && (
        <div className="space-y-1.5 rounded-lg bg-gray-50 p-2">
          <input type="password" value={pw} autoFocus autoComplete="new-password" onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') savePass(); }}
            placeholder={totp ? 'คีย์รหัส 2 ชั้นใหม่ หรือ otpauth://totp/...' : 'App Password ใหม่ (16 ตัว)'} aria-label={`${totp ? 'คีย์รหัส 2 ชั้นใหม่' : 'App Password ใหม่'}ของ ${box.email}`}
            className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-mono outline-none focus:ring-2 focus:ring-purple-600" />
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] text-gray-400">{totp ? 'บันทึกแล้วระบบบอกรหัสตอนนี้ ไว้เทียบกับแอป' : 'ระบบลองล็อกอินก่อน ผ่านแล้วค่อยบันทึก'}</span>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => { setPw(''); setMode(''); }} className={`${btn} text-gray-500 hover:bg-gray-100`}>ยกเลิก</button>
              <button type="button" disabled={busy} onClick={savePass} className={`${btn} bg-purple-600 text-white hover:bg-purple-700`}>{busy ? 'กำลังตรวจ…' : totp ? 'บันทึกคีย์' : 'บันทึกรหัสผ่าน'}</button>
            </div>
          </div>
        </div>
      )}
      {mode === '' && (
        <div className="flex items-center gap-3">
          {imap && <button type="button" onClick={() => setMode('pass')} className={linkBtn}><i className="fa-solid fa-key" />แก้ไขรหัสผ่าน</button>}
          {totp && <button type="button" onClick={() => setMode('pass')} className={linkBtn}><i className="fa-solid fa-shield-halved" />แก้ไขคีย์ 2 ชั้น</button>}
        </div>
      )}
    </div>
  );
}

/** ปุ่ม "✉ ข้อความ" บนหัวการ์ดอีเมล (ก่อนปุ่มลบ) → เปิดกล่องข้อความของอีเมลนี้ */
export function InboxButton({ box }: { box: Box }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title={box.provider === 'totp' ? 'ดูรหัส 2 ชั้นตอนนี้ (เทียบกับแอป Authenticator)' : 'ดูเมลทั้งหมดที่เข้ากล่องนี้ (3 วันล่าสุด)'}
        className="inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] font-bold text-gray-500 hover:text-purple-600 hover:bg-purple-50 transition-all">
        {box.provider === 'totp' ? <><i className="fa-solid fa-shield-halved" />ดูรหัส</> : <><i className="fa-regular fa-envelope" />ข้อความ</>}
      </button>
      {open && <InboxModal box={box} onClose={() => setOpen(false)} />}
    </>
  );
}

type InboxMail = { from: string; subject: string; date: string; to: string[]; code: string | null; html: string };
const fmt = (d: string) => new Date(d).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** กล่องข้อความของอีเมลร้าน: รายการเมลล่าสุดทั้งหมด → กดดูเนื้อหาเต็ม (แสดงใน portal กันกรอบเบลอดักตำแหน่ง) */
function InboxModal({ box, onClose }: { box: Box; onClose: () => void }) {
  const [items, setItems] = useState<InboxMail[] | null>(null);
  const [err, setErr] = useState('');
  const [detail, setDetail] = useState('');
  const [open, setOpen] = useState<InboxMail | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let off = false;
    setErr('');
    fetch(`/api/manage/inbox?id=${box.id}`).then((r) => r.json().then((j) => ({ ok: r.ok, j }))).then(({ ok, j }) => {
      if (off) return;
      if (!ok) { setErr(j.error ?? 'โหลดไม่สำเร็จ'); setDetail(j.detail ?? ''); setItems([]); return; }
      setItems(j.items as InboxMail[]);
    }).catch(() => { if (!off) { setErr('โหลดไม่สำเร็จ'); setItems([]); } });
    return () => { off = true; };
  }, [box.id, tick]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  return createPortal(
    <div className="adm fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white w-full max-w-2xl h-[85vh] rounded-3xl shadow-xl flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-gray-900 flex items-center gap-2"><i className="fa-regular fa-envelope-open text-purple-600" />กล่องข้อความ</h3>
            <p className="text-[11px] text-gray-500 truncate">{box.email} · เมลทั้งหมด 3 วันล่าสุด (สูงสุด 20 ฉบับ)</p>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button type="button" onClick={() => { setItems(null); setOpen(null); setTick((n) => n + 1); }} title="โหลดใหม่" className="w-8 h-8 rounded-full text-gray-500 hover:bg-gray-100"><i className="fa-solid fa-rotate-right" /></button>
            <button type="button" onClick={onClose} title="ปิด" className="w-8 h-8 rounded-full text-gray-500 hover:bg-gray-100"><i className="fa-solid fa-xmark" /></button>
          </div>
        </div>
        {open ? (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="px-4 py-2 border-b border-gray-100 space-y-1">
              <button type="button" onClick={() => setOpen(null)} className="text-[11px] font-bold text-purple-600">← กลับไปรายการ</button>
              <p className="text-sm font-bold text-gray-900 break-words">{open.subject || '(ไม่มีหัวข้อ)'}</p>
              <p className="text-[11px] text-gray-500 break-all">จาก {open.from} · ถึง {open.to.join(', ') || '-'} · {fmt(open.date)}</p>
              {open.code && <p className="text-xs">รหัส: <b className="font-mono text-base text-purple-700 select-all">{open.code}</b></p>}
            </div>
            <iframe title="เนื้อหาอีเมล" sandbox="" srcDoc={open.html} className="flex-1 w-full bg-white" />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
            {items === null && <p className="text-center text-xs text-gray-400 py-10">กำลังดึงเมล…</p>}
            {err && <div className="text-center py-6 px-4 space-y-1.5"><p className="text-xs text-rose-600">{err}</p>{detail && <p className="text-[10px] text-gray-400 break-all">สาเหตุจากเซิร์ฟเวอร์เมล: {detail}</p>}</div>}
            {items && !err && items.length === 0 && <p className="text-center text-xs text-gray-400 py-10">ไม่มีเมลเข้าใน 3 วันล่าสุด</p>}
            {items?.map((m, i) => (
              <button key={i} type="button" onClick={() => setOpen(m)} className="w-full text-left px-4 py-2.5 hover:bg-purple-50/50 flex items-start gap-3">
                <span className="mt-0.5 w-7 h-7 rounded-full bg-purple-100 text-purple-700 flex items-center justify-center text-[11px] font-black flex-shrink-0">
                  {(m.from.replace(/"/g, '').trim()[0] ?? '?').toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-gray-800 truncate">{m.from.split('<')[0].replace(/"/g, '').trim() || m.from}</span>
                    <span className="text-[10px] text-gray-400 flex-shrink-0">{fmt(m.date)}</span>
                  </span>
                  <span className="block text-[11px] text-gray-600 truncate">{m.subject || '(ไม่มีหัวข้อ)'}</span>
                  <span className="flex items-center gap-2 text-[10px] text-gray-400 truncate">
                    {m.code && <span className="font-mono font-bold text-purple-700 bg-purple-50 px-1.5 rounded">{m.code}</span>}
                    <span className="truncate">ถึง {m.to.join(', ') || '-'}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
