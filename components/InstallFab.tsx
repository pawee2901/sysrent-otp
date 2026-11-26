'use client';
import { useEffect, useState } from 'react';

/**
 * ปุ่มลอย "ดาวน์โหลดแอป" หน้าลูกค้า (มุมขวาล่าง) — ติดตั้งหน้าขอรหัส OTP ของร้านเป็นแอปบนมือถือ/คอม
 * Android / คอม (Chrome, Edge): เด้งหน้าติดตั้งของเบราว์เซอร์ · iPhone: บอกวิธีเพิ่มไปยังหน้าจอโฮม
 * เปิดในแอป LINE / Facebook: ติดตั้งไม่ได้ → บอกให้เปิดในเบราว์เซอร์ (LINE เปิดให้อัตโนมัติด้วย ?openExternalBrowser=1)
 * เปิดจากแอปที่ติดตั้งแล้ว = ไม่แสดงปุ่ม
 */
type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: BIP | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIP; listeners.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f()); });
}

type Help = null | 'ios' | 'inapp' | 'other';

export function InstallFab() {
  const [show, setShow] = useState(false);
  const [help, setHelp] = useState<Help>(null);
  const [, bump] = useState(0);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return;
    setShow(true);
    navigator.serviceWorker?.register('/sw.js', { scope: '/' }).catch(() => {});   // Chrome ต้องมี service worker ถึงจะติดตั้งได้
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);

  if (!show) return null;
  const ua = navigator.userAgent;
  const inApp = /Line\/|FBAN|FBAV|Instagram|TikTok|musical_ly/i.test(ua);
  const ios = /iPhone|iPad|iPod/i.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);

  async function click() {
    if (deferred) {
      await deferred.prompt();
      const r = await deferred.userChoice.catch(() => ({ outcome: 'dismissed' }));
      deferred = null;
      if (r.outcome === 'accepted') setShow(false);
      return;
    }
    if (/Line\//i.test(ua)) {   // แอป LINE เปิดลิงก์นี้ในเบราว์เซอร์ของเครื่องให้เอง
      const u = new URL(window.location.href); u.searchParams.set('openExternalBrowser', '1');
      window.location.href = u.toString();
      return;
    }
    setHelp(inApp ? 'inapp' : ios ? 'ios' : 'other');
  }

  return (
    <>
      <button type="button" className="install-fab" onClick={click} aria-label="ดาวน์โหลดแอป">
        <span className="install-ic"><i className="fa-solid fa-download" /></span>ดาวน์โหลดแอป
      </button>
      {help && (
        <div className="linepop-bg" role="dialog" aria-modal="true" aria-labelledby="install-t" onClick={() => setHelp(null)}>
          <div className="linepop" onClick={(e) => e.stopPropagation()}>
            <div className="linepop-ic">📲</div>
            <h3 id="install-t">ติดตั้งแอปลงเครื่อง</h3>
            {help === 'ios' && (
              <ol>
                <li>เปิดหน้านี้ด้วย <b>Safari</b></li>
                <li>กดปุ่มแชร์ <i className="fa-solid fa-arrow-up-from-bracket" style={{ color: '#0284c7' }} /></li>
                <li>เลือก <b>&quot;เพิ่มไปยังหน้าจอโฮม&quot;</b> แล้วกด <b>เพิ่ม</b></li>
              </ol>
            )}
            {help === 'inapp' && <p>กดเมนู <b>⋯</b> มุมขวาบน แล้วเลือก <b>&quot;เปิดในเบราว์เซอร์&quot;</b> (Chrome / Safari) จากนั้นกดปุ่ม &quot;ดาวน์โหลดแอป&quot; อีกครั้ง</p>}
            {help === 'other' && (
              <ol>
                <li><b>Android:</b> เมนู ⋮ ของ Chrome → <b>&quot;ติดตั้งแอป&quot;</b> หรือ <b>&quot;เพิ่มลงในหน้าจอหลัก&quot;</b></li>
                <li><b>คอม:</b> กดไอคอนติดตั้งท้ายช่องที่อยู่เว็บ (Chrome / Edge)</li>
              </ol>
            )}
            <p style={{ marginTop: 10, fontSize: 12 }}>ติดตั้งแล้วเปิดจากไอคอนบนหน้าจอได้เลย ไม่ต้องพิมพ์ที่อยู่เว็บ</p>
            <button type="button" className="linepop-later" onClick={() => setHelp(null)}>ปิด</button>
          </div>
        </div>
      )}
    </>
  );
}
