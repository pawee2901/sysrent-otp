'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * กล่องยืนยันกลางจอ (แทน confirm() ของเบราว์เซอร์ที่หน้าตาไม่สวย)
 * const [dialog, ask] = useConfirm();  →  if (!(await ask({ title, lines, ok }))) return;  ·  render {dialog}
 */
export type ConfirmOpts = { title: string; lines?: React.ReactNode[]; ok?: string; tone?: 'purple' | 'red'; icon?: string };

export function useConfirm(): [React.ReactNode, (o: ConfirmOpts) => Promise<boolean>] {
  const [opts, setOpts] = useState<ConfirmOpts | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((res) => { resolver.current = res; setOpts(o); }), []);
  const done = (v: boolean) => { resolver.current?.(v); resolver.current = null; setOpts(null); };
  return [opts ? <ConfirmBox key="confirm" {...opts} onDone={done} /> : null, ask];
}

function ConfirmBox({ title, lines = [], ok = 'ยืนยัน', tone = 'purple', icon = 'fa-solid fa-rotate', onDone }: ConfirmOpts & { onDone: (v: boolean) => void }) {
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    okRef.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onDone(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onDone]);
  const c = tone === 'red'
    ? { ring: 'bg-rose-100 text-rose-600', btn: 'bg-rose-600 hover:bg-rose-700' }
    : { ring: 'bg-purple-100 text-purple-600', btn: 'bg-purple-600 hover:bg-purple-700' };
  return createPortal(
    <div className="adm fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/45" style={{ backdropFilter: 'blur(3px)' }} onClick={() => onDone(false)} role="dialog" aria-modal="true" aria-label={title}>
      <style>{`@keyframes cf-in{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1;transform:none}}`}</style>
      <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl p-6 text-center space-y-4" style={{ animation: 'cf-in .22s cubic-bezier(.2,.8,.2,1) both' }} onClick={(e) => e.stopPropagation()}>
        <span className={`mx-auto w-14 h-14 rounded-2xl flex items-center justify-center text-2xl ${c.ring}`}><i className={icon} /></span>
        <h3 className="text-base font-extrabold text-gray-900">{title}</h3>
        {lines.length > 0 && (
          <ul className="text-left text-xs text-gray-600 bg-gray-50 border border-gray-100 rounded-2xl px-4 py-3 space-y-1.5">
            {lines.map((l, i) => <li key={i} className="flex gap-2"><i className="fa-solid fa-circle-check text-emerald-500 mt-0.5" /><span>{l}</span></li>)}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={() => onDone(false)} className="py-2.5 rounded-xl text-sm font-bold text-gray-600 bg-gray-100 hover:bg-gray-200">ยกเลิก</button>
          <button ref={okRef} type="button" onClick={() => onDone(true)} className={`py-2.5 rounded-xl text-sm font-bold text-white ${c.btn}`}>{ok}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
