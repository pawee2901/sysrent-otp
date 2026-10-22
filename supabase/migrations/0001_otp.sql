-- =============================================================
-- SysRent OTP — ตารางสำหรับเว็บ OTP ให้เช่า (รองรับหลายร้าน)
-- รันใน Supabase → SQL Editor ทั้งไฟล์ครั้งเดียว
-- =============================================================

-- ร้านที่เช่า (1 แถว = 1 เว็บของลูกค้า)  — ผูกกับการเช่าใน SysRent ด้วย user_id
create table if not exists public.otp_tenants (
  id          uuid primary key default gen_random_uuid(),
  slug        text unique not null,                 -- เช่น 'muotp' → muotp.sysrent.shop
  owner_id    uuid references auth.users(id) on delete set null,
  shop_name   text not null default 'ร้าน OTP',
  logo_path   text,
  theme_color text not null default '#7a5518',
  expires_at  timestamptz,                          -- วันหมดอายุการเช่า (null = ยังไม่กำหนด)
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists otp_tenants_owner_idx on public.otp_tenants (owner_id);

-- บริการที่ร้านเปิดให้ขอรหัส (Netflix, Disney+, ...)
create table if not exists public.otp_apps (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.otp_tenants(id) on delete cascade,
  name       text not null,
  code       text,
  keywords   text not null default '',               -- คำที่ใช้จับอีเมลของบริการนี้ เช่น 'netflix'
  logo_path  text,
  sort       int not null default 0,
  active     boolean not null default true
);
create index if not exists otp_apps_tenant_idx on public.otp_apps (tenant_id);

-- กล่องอีเมลของร้านเอง (รหัสผ่าน/App Password เก็บแบบเข้ารหัสในคอลัมน์ pass_enc)
create table if not exists public.otp_mailboxes (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.otp_tenants(id) on delete cascade,
  email      text not null,
  host       text not null,                          -- imap.gmail.com / outlook.office365.com
  port       int  not null default 993,
  pass_enc   text not null,                          -- เข้ารหัสด้วย OTP_ENC_KEY (ไม่เก็บ plain)
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists otp_mailboxes_tenant_idx on public.otp_mailboxes (tenant_id);

-- บันทึกการขอรหัส (กันเรียกถี่ + ไว้ดูประวัติ) — ไม่เก็บตัวรหัส OTP
create table if not exists public.otp_requests (
  id         bigserial primary key,
  tenant_id  uuid not null references public.otp_tenants(id) on delete cascade,
  account    text not null,                          -- อีเมลบัญชีที่ลูกค้ากรอก
  app_id     uuid references public.otp_apps(id) on delete set null,
  ok         boolean not null default false,
  ip         text,
  created_at timestamptz not null default now()
);
create index if not exists otp_requests_tenant_idx on public.otp_requests (tenant_id, created_at desc);

-- ---------- RLS: ข้อมูลร้านอ่าน/เขียนผ่าน server (service role) เท่านั้น ----------
alter table public.otp_tenants   enable row level security;
alter table public.otp_apps      enable row level security;
alter table public.otp_mailboxes enable row level security;
alter table public.otp_requests  enable row level security;

-- เจ้าของร้านอ่านข้อมูลร้านตัวเองได้ (ไม่รวมรหัสผ่านกล่องอีเมล — อ่านผ่าน server เท่านั้น)
drop policy if exists "tenant owner read" on public.otp_tenants;
create policy "tenant owner read" on public.otp_tenants for select using (auth.uid() = owner_id);

drop policy if exists "apps owner read" on public.otp_apps;
create policy "apps owner read" on public.otp_apps for select
  using (exists (select 1 from public.otp_tenants t where t.id = tenant_id and t.owner_id = auth.uid()));
