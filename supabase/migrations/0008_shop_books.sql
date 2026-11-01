-- 0008 บัญชีร้าน (เว็บตัวแทน): ลูกค้าที่เช่ารายเดือน + รายรับ / รายจ่าย
-- รันใน Supabase → SQL Editor ทั้งไฟล์ (รันซ้ำได้) · ใช้ฐานข้อมูลเดียวกับ SysRent

-- ลูกค้าของร้าน (คนที่ร้านขาย/ให้เช่าอีเมล OTP) — 1 แถว = 1 ลูกค้า
create table if not exists public.otp_customers (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.otp_tenants(id) on delete cascade,
  name           text not null,
  contact        text not null default '',                  -- LINE / เบอร์ / Facebook
  account_email  text not null default '',                  -- อีเมลขอรหัสที่ให้ลูกค้าคนนี้ (ผูกกับ otp_accounts ด้วยอีเมล)
  monthly_price  numeric(10,2) not null default 0 check (monthly_price >= 0),
  paid_until     date,                                       -- จ่ายแล้วถึงวันที่ (null = ยังไม่เคยจ่าย)
  note           text not null default '',
  active         boolean not null default true,              -- false = หยุดเช่าแล้ว (เก็บประวัติไว้)
  created_at     timestamptz not null default now()
);
create index if not exists otp_customers_tenant on public.otp_customers (tenant_id, paid_until);

-- รายรับ / รายจ่ายของร้าน (รับเงินค่าเช่าจากลูกค้า = รายรับที่ผูก customer_id)
create table if not exists public.otp_ledger (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.otp_tenants(id) on delete cascade,
  entry_date   date not null default (now() at time zone 'Asia/Bangkok')::date,
  kind         text not null check (kind in ('income', 'expense')),
  category     text not null default '',
  amount       numeric(12,2) not null check (amount > 0 and amount <= 10000000),
  note         text not null default '',
  customer_id  uuid references public.otp_customers(id) on delete set null,
  months       int,                                          -- รับค่าเช่ากี่เดือน (เฉพาะรายการรับเงินลูกค้า)
  created_at   timestamptz not null default now()
);
create index if not exists otp_ledger_tenant_date on public.otp_ledger (tenant_id, entry_date desc);

-- ไม่มี policy = อ่าน/เขียนผ่านเซิร์ฟเวอร์ของเว็บเท่านั้น
alter table public.otp_customers enable row level security;
alter table public.otp_ledger enable row level security;
grant all on public.otp_customers, public.otp_ledger to service_role;
