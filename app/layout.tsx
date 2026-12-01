import type { Metadata, Viewport } from 'next';
import '@fortawesome/fontawesome-free/css/all.min.css';
import './globals.css';
import { CopyWarning } from '@/components/CopyWarning';

export const metadata: Metadata = {
  title: 'ค้นหารหัส OTP ตัวล่าสุด',
  description: 'กดรับ OTP เองได้ ตลอด 24 ชั่วโมง',
  // คำเตือนลิขสิทธิ์ (เห็นในหัวหน้าเว็บตอนเปิด DevTools / ดูซอร์ส) — ข้อความเดียวกับ Console ใน CopyWarning
  other: { copyright: '© SysRent (sysrent.shop) สงวนลิขสิทธิ์', warning: 'เว็บไซต์และโค้ดนี้เป็นลิขสิทธิ์ของ SysRent (sysrent.shop) ห้ามคัดลอก ดัดแปลง หรือดึงข้อมูลไปใช้โดยไม่ได้รับอนุญาต — ใครก็อปหรือดึงข้อมูลไป แจ้งความดำเนินคดีตามกฎหมายทันที (พ.ร.บ.ลิขสิทธิ์ / พ.ร.บ.คอมพิวเตอร์) · ใช้สมองอันน้อยนิดคิดบ้าง' },
};
/** คำเตือนลิขสิทธิ์ที่แท็ก <html> — บรรทัดแรกในแท็บ Elements เห็นทันทีที่กด F12 */
const COPY_WARNING = '⚠️ หยุด! เว็บไซต์และโค้ดนี้เป็นลิขสิทธิ์ของ SysRent (sysrent.shop) ห้ามคัดลอกหรือดึงข้อมูลไปใช้ — ใครก็อปหรือดึงข้อมูลไป แจ้งความดำเนินคดีตามกฎหมายทันที (พ.ร.บ.ลิขสิทธิ์ / พ.ร.บ.คอมพิวเตอร์) · ใช้สมองอันน้อยนิดคิดบ้าง 🧠';

/**
 * โหลดไฟล์ JS ของเว็บไม่ได้ (เปิดหน้าตอนเซิร์ฟเวอร์กำลังอัปเดตเวอร์ชัน → ChunkLoadError / หน้าขาว "Application error")
 * → โหลดหน้าใหม่อัตโนมัติ 1 ครั้ง (ไม่เกิน 1 ครั้ง / 30 วินาที กันวนรีไม่จบ) · ต้องอยู่ใน <head> ให้ทำงานก่อนไฟล์ JS ของเว็บ
 */
const CHUNK_RELOAD = String.raw`(function(){var K='chunk-reload';function go(){try{var t=+sessionStorage.getItem(K)||0;if(Date.now()-t<30000)return;sessionStorage.setItem(K,String(Date.now()))}catch(e){}location.reload()}
window.addEventListener('error',function(e){var t=e&&e.target;if(t&&t.tagName==='SCRIPT'&&/\/_next\/static\//.test(t.src||''))go();else if(e&&/ChunkLoadError|Loading chunk/.test(String(e.message||'')))go()},true);
window.addEventListener('unhandledrejection',function(e){var r=e&&e.reason;if(r&&(r.name==='ChunkLoadError'||/Loading chunk|ChunkLoadError/.test(String(r.message||r))))go()})})();`;

export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false, themeColor: '#ffffff' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" data-warning={COPY_WARNING}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: CHUNK_RELOAD }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Mitr:wght@300;400;500;600&display=swap" rel="stylesheet" />
      </head>
      <body><CopyWarning />{children}</body>
    </html>
  );
}
