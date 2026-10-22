-- 0005 ตาราง API Providers (เก็บ token ของผู้ให้บริการ OTP ภายนอก) แบบแท็บ "ตั้งค่า API" เดิม
create table if not exists public.otp_api_providers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.otp_tenants(id) on delete cascade,
  name text not null,
  type text not null default 'maily',
  token text not null,
  created_at timestamptz not null default now()
);
create index if not exists otp_api_providers_tenant on public.otp_api_providers(tenant_id);
alter table public.otp_api_providers enable row level security;
