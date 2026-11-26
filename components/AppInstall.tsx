'use client';
import { useCallback, useEffect, useState } from 'react';

/**
 * แอปหลังบ้านในเครื่อง (PWA) + แจ้งเตือนเข้าเครื่อง (Web Push)
 * - AppInstallBanner: แถบชวนติดตั้งด้านบนหลังบ้าน (ปิดได้ต่อเครื่อง) + ลงทะเบียน public/sw.js
 * - AppInstallCard: การ์ดในแท็บ "ตั้งค่า API" — ติดตั้งแอป / เปิด-ปิด / ทดสอบแจ้งเตือน
 * Android / คอม (Chrome, Edge): กดติดตั้งได้เลย · iPhone / iPad: แชร์ → เพิ่มไปยังหน้าจอโฮม แล้วเปิดจากไอคอนก่อน ถึงจะเปิดแจ้งเตือนได้ (iOS 16.4+)
 */

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: BIP | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  // ต้องดักตั้งแต่โหลดหน้า — เบราว์เซอร์ยิงครั้งเดียว ก่อนผู้ใช้เปิดแท็บที่มีปุ่ม
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIP; listeners.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f()); });
}

const isIos = () => typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1));
const isStandalone = () => typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
async function swReg(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try { return await navigator.serviceWorker.register('/sw.js', { scope: '/manage' }); } catch { return null; }
}
const post = (body: unknown) => fetch('/api/manage/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) as { error?: string } }));
const deviceName = () => {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'เครื่องอื่น';
  const br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : '';
  return `${os}${br ? ' · ' + br : ''}`;
};

/** สถานะร่วมของทั้งแถบและการ์ด */
function usePwa(pushKey: string) {
  const [, bump] = useState(0);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    setInstalled(isStandalone()); setIos(isIos());
    setPerm(pushSupported() ? Notification.permission : 'unsupported');
    (async () => {
      const reg = await swReg();
      const sub = await reg?.pushManager?.getSubscription().catch(() => null);
      setSubscribed(!!sub);
      // เครื่องนี้เคยเปิดไว้แล้ว → ส่งให้เซิร์ฟเวอร์อีกครั้งเงียบ ๆ (กันฐานข้อมูลไม่มีแถว)
      if (sub && pushKey) void post({ action: 'subscribe', sub: sub.toJSON(), device: deviceName(), silent: true });
    })();
    return () => { listeners.delete(f); };
  }, [pushKey]);

  const install = useCallback(async () => {
    if (!deferred) return false;
    await deferred.prompt();
    const r = await deferred.userChoice.catch(() => ({ outcome: 'dismissed' }));
    deferred = null; bump((n) => n + 1);
    if (r.outcome === 'accepted') setInstalled(true);
    return r.outcome === 'accepted';
  }, []);

  const enable = useCallback(async (): Promise<string> => {
    if (!pushKey) return 'ระบบแจ้งเตือนเข้าเครื่องยังไม่เปิดใช้งาน กรุณาติดต่อแอดมิน SysRent';
    if (!pushSupported()) return ios && !isStandalone() ? 'iPhone / iPad: ติดตั้งแอปลงหน้าจอโฮมก่อน แล้วเปิดจากไอคอนแอปเพื่อเปิดแจ้งเตือน' : 'เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน ลองใช้ Chrome';
    setBusy(true);
    try {
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== 'granted') return 'ยังไม่ได้อนุญาตการแจ้งเตือน — เปิดได้ที่ตั้งค่าเว็บไซต์ของเบราว์เซอร์';
      const reg = await swReg();
      if (!reg) return 'ติดตั้งตัวรับแจ้งเตือนไม่สำเร็จ ลองรีเฟรชหน้าแล้วกดใหม่';
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) });
      const r = await post({ action: 'subscribe', sub: sub.toJSON(), device: deviceName() });
      if (!r.ok) return r.error ?? 'เปิดแจ้งเตือนไม่สำเร็จ';
      setSubscribed(true);
      return 'เปิดแจ้งเตือนเครื่องนี้แล้ว ✅';
    } catch { return 'เปิดแจ้งเตือนไม่สำเร็จ ลองใหม่อีกครั้ง'; } finally { setBusy(false); }
  }, [pushKey, ios]);

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      const reg = await swReg();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await post({ action: 'unsubscribe', endpoint: sub.endpoint }); await sub.unsubscribe().catch(() => {}); }
      setSubscribed(false);
    } finally { setBusy(false); }
  }, []);

  return { installed, ios, canPrompt: !!deferred, perm, subscribed, busy, install, enable, disable };
}

const HIDE_KEY = 'otp-app-banner-hide';

export function AppInstallBanner({ pushKey, openSettings }: { pushKey: string; openSettings: () => void }) {
  const p = usePwa(pushKey);
  const [hidden, setHidden] = useState(true);
  useEffect(() => { try { setHidden(localStorage.getItem(HIDE_KEY) === '1'); } catch { setHidden(false); } }, []);
  if (hidden || p.subscribed || (p.installed && !pushKey)) return null;
  const hide = () => { setHidden(true); try { localStorage.setItem(HIDE_KEY, '1'); } catch { /* ignore */ } };
  return (
    <div className="bg-violet-50 border border-violet-200 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3 shadow-sm">
      <i className="fa-solid fa-mobile-screen-button text-violet-600 text-xl" />
      <div className="flex-1 min-w-[180px]">
        <p className="text-sm font-extrabold text-violet-900">{p.installed ? 'เปิดแจ้งเตือนเข้าเครื่อง' : 'ติดตั้งแอปหลังบ้านลงเครื่อง'}</p>
        <p className="text-xs text-violet-700">รับแจ้งเตือนทันทีเมื่อลูกค้าขอรหัส OTP, กล่องอีเมลมีปัญหา และระบบแจ้งต่อเมล</p>
      </div>
      <button type="button" onClick={openSettings} className="bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl">
        {p.installed ? 'เปิดแจ้งเตือน' : 'ติดตั้งแอป'}
      </button>
      <button type="button" onClick={hide} aria-label="ซ่อน" className="text-violet-400 hover:text-violet-700 px-1"><i className="fa-solid fa-xmark" /></button>
    </div>
  );
}

export function AppInstallCard({ pushKey, toast }: { pushKey: string; toast: (t: string) => void }) {
  const p = usePwa(pushKey);
  const step = 'flex gap-2 items-start text-xs text-gray-600';
  return (
    <div className="main-card rounded-3xl border border-gray-100 p-5 md:p-7 space-y-4">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2"><i className="fa-solid fa-mobile-screen-button text-violet-600 text-lg" /><h2 className="text-base font-extrabold text-gray-900">แอปหลังบ้าน + แจ้งเตือนเข้าเครื่อง</h2></div>
          <p className="text-xs text-gray-400">ติดตั้งลงมือถือ / คอม เปิดหลังบ้านได้จากไอคอน และรับแจ้งเตือนเมื่อลูกค้าขอรหัส OTP, กล่องอีเมลต้องเชื่อมใหม่, ลูกค้าส่งสลิปต่อเมล</p>
        </div>
        <span className={`flex-shrink-0 text-[10px] font-bold px-2 py-1 rounded-lg ${p.subscribed ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{p.subscribed ? 'เปิดแจ้งเตือนแล้ว' : 'ยังไม่เปิด'}</span>
      </div>

      {/* 1. ติดตั้งแอป */}
      <div className="space-y-2">
        <p className="text-xs font-extrabold text-gray-800">1. ติดตั้งแอป</p>
        {p.installed ? (
          <p className="text-xs text-emerald-700 font-bold"><i className="fa-solid fa-circle-check mr-1" />กำลังใช้งานในแอปแล้ว</p>
        ) : p.canPrompt ? (
          <button type="button" onClick={async () => { if (await p.install()) toast('ติดตั้งแอปแล้ว — เปิดได้จากไอคอนบนหน้าจอ'); }}
            className="bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5"><i className="fa-solid fa-download" />ติดตั้งแอปลงเครื่อง</button>
        ) : p.ios ? (
          <div className="bg-gray-50 border border-gray-200 rounded-2xl p-3 space-y-1.5">
            <div className={step}><b>①</b><span>เปิดหน้านี้ด้วย <b>Safari</b></span></div>
            <div className={step}><b>②</b><span>กดปุ่มแชร์ <i className="fa-solid fa-arrow-up-from-bracket text-sky-600" /> ด้านล่าง/ด้านบนจอ</span></div>
            <div className={step}><b>③</b><span>เลือก <b>&quot;เพิ่มไปยังหน้าจอโฮม&quot;</b> แล้วกด <b>เพิ่ม</b></span></div>
            <div className={step}><b>④</b><span>เปิดแอปจากไอคอนบนหน้าจอโฮม แล้วกด &quot;เปิดแจ้งเตือน&quot; ด้านล่าง (ต้องเป็น iOS 16.4 ขึ้นไป)</span></div>
          </div>
        ) : (
          <div className="bg-gray-50 border border-gray-200 rounded-2xl p-3 space-y-1.5">
            <div className={step}><b>Android:</b><span>เมนู ⋮ ของ Chrome → <b>&quot;ติดตั้งแอป&quot;</b> หรือ <b>&quot;เพิ่มลงในหน้าจอหลัก&quot;</b></span></div>
            <div className={step}><b>คอม:</b><span>กดไอคอนติดตั้ง <i className="fa-solid fa-display" /> ท้ายช่องที่อยู่เว็บของ Chrome / Edge</span></div>
            <div className={step}><span className="text-gray-400">ไม่ติดตั้งก็เปิดแจ้งเตือนในเบราว์เซอร์ได้ (ยกเว้น iPhone / iPad)</span></div>
          </div>
        )}
      </div>

      {/* 2. แจ้งเตือน */}
      <div className="space-y-2">
        <p className="text-xs font-extrabold text-gray-800">2. แจ้งเตือนเข้าเครื่องนี้</p>
        {!pushKey ? (
          <p className="text-xs text-gray-500"><i className="fa-solid fa-lock mr-1" />ระบบแจ้งเตือนเข้าเครื่องยังไม่เปิดใช้งาน</p>
        ) : p.perm === 'denied' ? (
          <p className="text-xs text-rose-600 font-bold"><i className="fa-solid fa-bell-slash mr-1" />เครื่องนี้บล็อกการแจ้งเตือนของเว็บไว้ — เปิดได้ที่ตั้งค่าเว็บไซต์ (ไอคอนแม่กุญแจหน้าช่องที่อยู่เว็บ) หรือตั้งค่าแอปของเครื่อง แล้วกลับมากดใหม่</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {!p.subscribed ? (
              <button type="button" disabled={p.busy} onClick={async () => toast(await p.enable())}
                className="bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold text-xs px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5"><i className="fa-solid fa-bell" />{p.busy ? 'กำลังเปิด…' : 'เปิดแจ้งเตือน'}</button>
            ) : (<>
              <button type="button" disabled={p.busy} onClick={async () => { const r = await post({ action: 'test' }); toast(r.ok ? 'ส่งแจ้งเตือนทดสอบแล้ว' : r.error ?? 'ส่งไม่สำเร็จ'); }}
                className="bg-white hover:bg-gray-50 border border-gray-200 text-gray-800 font-bold text-xs px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5"><i className="fa-solid fa-paper-plane" />ทดสอบแจ้งเตือน</button>
              <button type="button" disabled={p.busy} onClick={async () => { await p.disable(); toast('ปิดแจ้งเตือนเครื่องนี้แล้ว'); }}
                className="bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 font-bold text-xs px-4 py-2.5 rounded-xl">ปิดแจ้งเตือนเครื่องนี้</button>
            </>)}
          </div>
        )}
        <p className="text-[10px] text-gray-400">เปิดได้หลายเครื่อง (มือถือแอดมินทุกคน) · แต่ละเครื่องต้องกดเปิดเอง</p>
      </div>
    </div>
  );
}
