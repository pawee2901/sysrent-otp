'use client';
import { useEffect, useState } from 'react';

/**
 * แจ้งเตือนแบบเด้งขึ้นมุมจอ (หลังบ้านร้าน) — แทนแถบเตือนที่ต่อกันยาวด้านบน
 * PopStack = กล่องลอยมุมขวาล่าง (มือถือ: เต็มความกว้างด้านล่าง) · Pop = การ์ดแจ้งเตือน 1 ใบ ปิดได้
 * ปิดแล้ว = ไม่เด้งอีกจนกว่าจะเปิดหลังบ้านใหม่ (sessionStorage) — ส่ง persist เพื่อจำถาวร (localStorage)
 */
export function PopStack({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed z-[55] bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:bottom-5 sm:w-[370px] flex flex-col gap-2.5 pointer-events-none" aria-live="polite">
      <style>{`@keyframes pop-in{from{opacity:0;transform:translateY(16px) scale(.97)}to{opacity:1;transform:none}}`}</style>
      {children}
    </div>
  );
}

type Tone = 'amber' | 'red' | 'rose' | 'violet';
const TONE: Record<Tone, { icon: string; btn: string; bar: string }> = {
  amber: { icon: 'bg-amber-100 text-amber-600', btn: 'bg-amber-500 hover:bg-amber-600', bar: 'bg-amber-400' },
  red: { icon: 'bg-red-100 text-red-600', btn: 'bg-red-600 hover:bg-red-700', bar: 'bg-red-500' },
  rose: { icon: 'bg-emerald-50 text-[#06C755]', btn: 'bg-[#06C755] hover:bg-[#05b34c]', bar: 'bg-[#06C755]' },
  violet: { icon: 'bg-violet-100 text-violet-600', btn: 'bg-violet-600 hover:bg-violet-700', bar: 'bg-violet-500' },
};

/** ปิดแล้วหรือยัง (จำตาม id) — ก่อนโหลดหน้าเสร็จถือว่าปิด กันเด้งแวบตอน hydrate */
export function usePopHidden(id: string, persist = false): [boolean, () => void] {
  const key = `pop-hide:${id}`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try { setHidden((persist ? localStorage : sessionStorage).getItem(key) === '1'); } catch { setHidden(false); }
  }, [key, persist]);
  const hide = () => { setHidden(true); try { (persist ? localStorage : sessionStorage).setItem(key, '1'); } catch { /* ignore */ } };
  return [hidden, hide];
}

export function Pop({ tone, icon, title, text, action, onClose, delay = 0 }: {
  tone: Tone; icon: string; title: string; text: string; delay?: number;
  action: { label: string; href?: string; onClick?: () => void; icon?: string };
  onClose: () => void;
}) {
  const t = TONE[tone];
  const btn = `inline-flex items-center gap-1.5 text-white font-bold text-[11px] px-3 py-1.5 rounded-lg ${t.btn}`;
  return (
    <div role="alert" className="pointer-events-auto relative overflow-hidden bg-white rounded-2xl border border-gray-200 shadow-[0_12px_32px_-8px_rgba(15,23,42,.28)]"
      style={{ animation: `pop-in .4s cubic-bezier(.2,.8,.2,1) ${delay}ms both` }}>
      <span className={`absolute left-0 top-0 bottom-0 w-1 ${t.bar}`} aria-hidden="true" />
      <div className="flex gap-3 p-3 pl-4">
        <span className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-base ${t.icon}`}><i className={icon} /></span>
        <div className="flex-1 min-w-0 space-y-1.5">
          <p className="text-[13px] font-extrabold text-gray-900 leading-snug pr-5">{title}</p>
          <p className="text-[11px] text-gray-500 leading-relaxed">{text}</p>
          {action.href
            ? <a href={action.href} target="_blank" rel="noopener noreferrer" className={btn}>{action.icon && <i className={action.icon} />}{action.label}</a>
            : <button type="button" onClick={action.onClick} className={btn}>{action.icon && <i className={action.icon} />}{action.label}</button>}
        </div>
        <button type="button" onClick={onClose} aria-label="ปิดแจ้งเตือน" className="absolute top-2 right-2 w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center">
          <i className="fa-solid fa-xmark text-xs" />
        </button>
      </div>
    </div>
  );
}
