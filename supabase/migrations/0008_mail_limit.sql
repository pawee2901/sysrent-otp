-- 0008 แพ็กเกจจำกัดจำนวนเมล (เมลละ 10 บาท/เดือน) — null = ไม่จำกัด (แพ็กเกจ 259 บาท เดิม)
-- เว็บหลัก SysRent ตั้งค่าตอนสั่งซื้อ และเพิ่มค่าเมื่อร้านจ่ายซื้อเมลเพิ่ม
-- แพ็กเกจนี้: เพิ่มกล่องเมลได้ไม่เกิน mail_limit · ไม่มีหมวดแอป · แก้พื้นหลัง/ข้อความหน้าร้านไม่ได้
-- รันใน Supabase → SQL Editor (รันซ้ำได้)
alter table public.otp_tenants add column if not exists mail_limit int check (mail_limit is null or mail_limit > 0);
