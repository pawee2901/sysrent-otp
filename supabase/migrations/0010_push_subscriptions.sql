-- แอปหลังบ้าน (ติดตั้งลงเครื่อง) รับแจ้งเตือน Web Push — 1 แถว = 1 เครื่อง/เบราว์เซอร์ของแอดมินร้าน
-- ยังไม่รันไฟล์นี้ = ปุ่ม "เปิดแจ้งเตือน" บอกว่ายังไม่พร้อม · ส่วนอื่นของเว็บใช้งานได้ปกติ
create table if not exists public.otp_push_subs (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.otp_tenants(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  device      text not null default '',
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
create index if not exists otp_push_subs_tenant on public.otp_push_subs (tenant_id);
alter table public.otp_push_subs enable row level security;   -- เข้าถึงผ่าน service role เท่านั้น
