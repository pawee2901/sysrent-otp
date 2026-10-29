'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CHANGELOG } from '@/lib/changelog';

const SEEN_KEY = 'whatsnew_seen'; // localStorage แยกตามโดเมนร้านอยู่แล้ว (แต่ละร้านคนละ subdomain)
const SHOW_MAX = 5;

/** ปุ่มกระดิ่ง "มีอะไรใหม่" บนหัวหลังบ้าน — มีอัปเดตที่ร้านยังไม่เคยเห็น = เปิดให้อัตโนมัติครั้งเดียว */
export function WhatsNew({ agent }: { agent: boolean }) {
  const entries = CHANGELOG.filter((e) => !e.plans || e.plans.includes(agent ? 'agent' : 'standard')).slice(0, SHOW_MAX);
  const latest = entries[0]?.id ?? '';
  const [seen, setSeen] = useState<string | null>(null); // null = ยังไม่ได้อ่านค่าจากเครื่อง
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let v = '';
    try { v = localStorage.getItem(SEEN_KEY) ?? ''; } catch { /* โหมดส่วนตัว / ปิดที่เก็บข้อมูล */ }
    setSeen(v);
    if (latest && latest > v) setOpen(true);
  }, [latest]);

  const unseen = seen === null ? [] : entries.filter((e) => e.id > seen);
  const shown = unseen.length ? unseen : entries;

  function close() {
    setOpen(false);
    setSeen(latest);
    try { localStorage.setItem(SEEN_KEY, latest); } catch { /* ไม่เป็นไร */ }
  }

  if (!entries.length) return null;
  return (
    <>
      <button type="button" title="มีอะไรใหม่" onClick={() => setOpen(true)}
        className="relative text-purple-600 hover:text-purple-800 bg-purple-50 hover:bg-purple-100 w-9 h-9 rounded-xl transition-all flex items-center justify-center">
        <i className="fa-solid fa-bell" />
        {unseen.length > 0 && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 border-2 border-white" />}
      </button>
      {/* วาดที่ body: ปุ่มอยู่ใน header ที่มี backdrop-filter ซึ่งทำให้ fixed ถูกขังอยู่ในกรอบ header */}
      {open && createPortal(
        <div className="adm-modal fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" style={{ backdropFilter: 'blur(2px)' }}>
          <div className="bg-white w-full max-w-md max-h-[85vh] overflow-y-auto rounded-3xl shadow-xl border border-gray-100 p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-base font-extrabold text-gray-900 flex items-center gap-2"><i className="fa-solid fa-bullhorn text-purple-600" /><span>มีอะไรใหม่ในระบบ</span></h3>
              <button type="button" onClick={close} className="text-gray-400 hover:text-gray-600 w-8 h-8 rounded-full flex items-center justify-center"><i className="fa-solid fa-xmark" /></button>
            </div>
            {shown.map((e) => (
              <div key={e.id} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-extrabold text-gray-900">{e.title}</p>
                  <span className="flex-shrink-0 text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-lg">{e.date}</span>
                </div>
                <ul className="space-y-1.5">
                  {e.items.map((it, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-gray-600 leading-relaxed"><i className="fa-solid fa-circle-check text-emerald-500 mt-0.5" /><span>{it}</span></li>
                  ))}
                </ul>
              </div>
            ))}
            <button type="button" onClick={close} className="w-full bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs py-2.5 rounded-xl shadow-sm">รับทราบ</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
