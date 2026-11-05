-- 0009 เว็บตัวแทน: เลือกวิธียืนยันของแต่ละอีเมลได้ — รหัส 4 หลัก (เดิม) / ชื่อยูส / อีเมลของตัวแทน
-- ค่าที่ลูกค้าต้องกรอกยังเก็บใน access_pin เหมือนเดิม (ชื่อยูส/อีเมลเก็บเป็นตัวพิมพ์เล็ก)
-- รันใน Supabase → SQL Editor (รันซ้ำได้)
alter table public.otp_accounts add column if not exists access_type text not null default 'pin';
do $$ begin
  alter table public.otp_accounts add constraint otp_accounts_access_type_chk check (access_type in ('pin', 'username', 'email'));
exception when duplicate_object then null; end $$;
