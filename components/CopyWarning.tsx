'use client';
import { useEffect } from 'react';

let shown = false;

/**
 * ข้อความเตือนตัวใหญ่ใน Console ของเบราว์เซอร์ — คนที่เปิด DevTools (F12) จะเห็นทันที
 * โค้ดหน้าเว็บซ่อนจากเบราว์เซอร์ไม่ได้ 100% (ต้องส่งไปถึงจะแสดงผลได้) ของสำคัญ (ฐานข้อมูล / API / คีย์) อยู่ฝั่งเซิร์ฟเวอร์เท่านั้น
 */
export function CopyWarning() {
  useEffect(() => {
    if (shown) return;
    shown = true;
    console.log('%cหยุด! ✋', 'color:#e03131;font-size:48px;font-weight:900;text-shadow:2px 2px 0 #000');
    console.log('%cเว็บไซต์และโค้ดนี้เป็นลิขสิทธิ์ของ SysRent (sysrent.shop)\nห้ามคัดลอก ดัดแปลง หรือดึงข้อมูลไปใช้โดยไม่ได้รับอนุญาต',
      'color:#111;font-size:17px;font-weight:700');
    console.log('%cใครก็อปหรือดึงข้อมูลไป แจ้งความดำเนินคดีตามกฎหมายทันที (พ.ร.บ.ลิขสิทธิ์ / พ.ร.บ.คอมพิวเตอร์)',
      'color:#fff;background:#e03131;font-size:17px;font-weight:800;padding:6px 10px;border-radius:6px');
    console.log('%cใช้สมองอันน้อยนิดคิดบ้าง 🧠', 'color:#e03131;font-size:24px;font-weight:900');
  }, []);
  return null;
}
