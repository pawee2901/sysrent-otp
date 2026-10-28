-- 0007 ข้อความบนหน้าร้านที่ร้านแก้เองได้ (หัวข้อ / ข้อความใต้ชื่อร้าน / ปุ่ม ...) — ทุกแพ็กเกจ
-- รันใน Supabase → SQL Editor (รันซ้ำได้) · คีย์ที่ไม่มี = ใช้ข้อความเดิมของระบบ
alter table public.otp_tenants add column if not exists texts jsonb not null default '{}'::jsonb;
