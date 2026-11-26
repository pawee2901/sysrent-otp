'use client';
import { useState } from 'react';

/**
 * แถวใต้อีเมลในแท็บอีเมล (หลังบ้านร้าน)
 *  - ข้อความโน้ตของอีเมล (เห็นเฉพาะแอดมิน) แสดงเต็ม ๆ ใต้อีเมล กดแก้ได้ทันที
 *  - เปลี่ยน App Password ของกล่อง Gmail/IMAP โดยไม่ต้องลบแล้วเพิ่มใหม่ (ระบบลองล็อกอินก่อนบันทึก)
 */
type Box = { id: string; email: string; provider?: string; note?: string };

async function patch(body: Record<string, unknown>) {
  const r = await fetch('/api/manage/mailbox', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { j } : { error: (j.error as string) ?? 'บันทึกไม่สำเร็จ' };
}

const linkBtn = 'inline-flex items-center gap-1 text-[10px] font-bold text-gray-400 hover:text-purple-600';
const btn = 'text-[11px] font-bold px-3 py-1.5 rounded-lg disabled:opacity-60';

export function MailboxExtras({ box, onNote, toast }: { box: Box; onNote: (note: string) => void; toast: (t: string) => void }) {
  const [mode, setMode] = useState<'' | 'note' | 'pass'>('');
  const [note, setNote] = useState(box.note ?? '');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const imap = box.provider !== 'graph' && box.provider !== 'maily';

  async function saveNote() {
    setBusy(true);
    const { j, error } = await patch({ id: box.id, note });
    setBusy(false);
    if (error) { toast(error); return; }
    onNote(j.note as string); setMode(''); toast('บันทึกข้อความแล้ว');
  }
  async function savePass() {
    if (pw.trim().length < 4) { toast('กรอก App Password ใหม่ก่อน'); return; }
    setBusy(true);
    const { error } = await patch({ id: box.id, password: pw });
    setBusy(false);
    if (error) { toast(error); return; }
    setPw(''); setMode(''); toast('เปลี่ยนรหัสผ่านเรียบร้อย — ระบบล็อกอินด้วยรหัสใหม่ผ่านแล้ว');
  }

  return (
    <div className="space-y-1.5">
      {mode !== 'note' && box.note && (
        <button type="button" onClick={() => { setNote(box.note ?? ''); setMode('note'); }} title="กดเพื่อแก้ข้อความ"
          className="block w-full text-left text-[11px] text-gray-600 bg-amber-50/70 border border-amber-100 rounded-lg px-2 py-1.5 whitespace-pre-wrap break-words hover:border-amber-300">
          {box.note}
        </button>
      )}
      {mode === 'note' && (
        <div className="space-y-1.5">
          <textarea value={note} maxLength={1000} rows={3} autoFocus onChange={(e) => setNote(e.target.value)}
            placeholder="ข้อความของอีเมลนี้ (เห็นเฉพาะหลังบ้าน) เช่น รหัสเข้าบัญชี / ชื่อลูกค้า / วันหมดอายุ"
            className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs outline-none focus:ring-2 focus:ring-purple-600 resize-y" />
          <div className="flex justify-end gap-1.5">
            <button type="button" onClick={() => setMode('')} className={`${btn} text-gray-500 hover:bg-gray-100`}>ยกเลิก</button>
            <button type="button" disabled={busy} onClick={saveNote} className={`${btn} bg-purple-600 text-white hover:bg-purple-700`}>{busy ? 'กำลังบันทึก…' : 'บันทึกข้อความ'}</button>
          </div>
        </div>
      )}
      {mode === 'pass' && (
        <div className="space-y-1.5 rounded-lg bg-gray-50 p-2">
          <input type="password" value={pw} autoFocus autoComplete="new-password" onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') savePass(); }}
            placeholder="App Password ใหม่ (16 ตัว)" aria-label={`App Password ใหม่ของ ${box.email}`}
            className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-mono outline-none focus:ring-2 focus:ring-purple-600" />
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] text-gray-400">ระบบลองล็อกอินก่อน ผ่านแล้วค่อยบันทึก</span>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => { setPw(''); setMode(''); }} className={`${btn} text-gray-500 hover:bg-gray-100`}>ยกเลิก</button>
              <button type="button" disabled={busy} onClick={savePass} className={`${btn} bg-purple-600 text-white hover:bg-purple-700`}>{busy ? 'กำลังตรวจ…' : 'บันทึกรหัสผ่าน'}</button>
            </div>
          </div>
        </div>
      )}
      {mode === '' && (
        <div className="flex items-center gap-3">
          {!box.note && <button type="button" onClick={() => { setNote(''); setMode('note'); }} className={linkBtn}><i className="fa-regular fa-note-sticky" />เพิ่มข้อความ</button>}
          {imap && <button type="button" onClick={() => setMode('pass')} className={linkBtn}><i className="fa-solid fa-key" />แก้ไขรหัสผ่าน</button>}
        </div>
      )}
    </div>
  );
}
