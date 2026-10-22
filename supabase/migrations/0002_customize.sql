-- 0002 ปรับแต่งหน้าร้านได้เอง: โลโก้ / พื้นหลัง / รหัสจัดการร้าน
alter table public.otp_tenants add column if not exists bg_type  text not null default 'color';   -- 'color' | 'image'
alter table public.otp_tenants add column if not exists bg_value text not null default '#ffffff';  -- สีพื้นหลัง หรือ URL รูปพื้นหลัง
alter table public.otp_tenants add column if not exists manage_key_hash text;                      -- รหัสเข้าหน้าจัดการร้าน (เก็บแบบ hash)

-- ที่เก็บรูป (โลโก้ / พื้นหลัง / ไอคอนแอป) — สร้าง bucket สาธารณะอ่านได้ ชื่อ otp-assets
insert into storage.buckets (id, name, public)
values ('otp-assets', 'otp-assets', true)
on conflict (id) do nothing;
