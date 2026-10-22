-- 0006 บัญชีลูกค้า + รหัสผ่าน 4 หลัก + หมวดแอป + Netflix 4/6 หลัก + Microsoft (Graph API)
-- (ฟีเจอร์ที่ยกมาจาก admin.php เวอร์ชัน otp4_render)
-- รันใน Supabase → SQL Editor ทั้งไฟล์ครั้งเดียว (รันซ้ำได้)

-- อีเมลลูกค้าที่ร้านอนุญาตให้ขอรหัส (1 แถว = 1 อีเมลลูกค้า)
create table if not exists public.otp_accounts (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.otp_tenants(id) on delete cascade,
  email                  text not null,
  access_pin             text not null default '',          -- รหัส 4 หลักที่ลูกค้าต้องกรอก ('' = ยังไม่ตั้ง → ขอรหัสไม่ได้)
  app_id                 uuid references public.otp_apps(id) on delete set null,  -- หมวดแอป (null = ทุกแอป / ไม่แยกหมวด)
  netflix_4digit         boolean not null default false,    -- ปุ่ม 4: ให้หารหัส Netflix 4 หลักก่อน
  netflix_6digit_allowed boolean not null default true,     -- ปุ่ม 6: อนุญาตให้ลูกค้าเห็นรหัส Netflix 6 หลัก
  active                 boolean not null default true,     -- ปิด = ล็อกอีเมลนี้ชั่วคราว
  created_at             timestamptz not null default now()
);
create unique index if not exists otp_accounts_tenant_email on public.otp_accounts (tenant_id, lower(email));
alter table public.otp_accounts enable row level security;

-- นับการกรอกรหัส 4 หลักผิด (ผิด 5 ครั้ง ล็อก 15 นาที)
create table if not exists public.otp_pin_attempts (
  attempt_key  text primary key,
  fails        int not null default 0,
  locked_until timestamptz
);
alter table public.otp_pin_attempts enable row level security;

-- กล่องอีเมลร้าน: รองรับ Hotmail/Outlook ที่เชื่อมผ่าน Microsoft Graph (OAuth) — ไม่มีรหัสผ่าน แต่มี refresh token
alter table public.otp_mailboxes add column if not exists provider    text not null default 'imap'; -- 'imap' | 'graph'
alter table public.otp_mailboxes add column if not exists refresh_enc text;                         -- refresh token (เข้ารหัส)
alter table public.otp_mailboxes alter column pass_enc drop not null;

-- ค่า Microsoft App ของร้าน (Azure App Registration)
alter table public.otp_tenants add column if not exists ms_client_id         text;
alter table public.otp_tenants add column if not exists ms_client_secret_enc text;
