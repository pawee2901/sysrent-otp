-- 0003 สีการ์ดของแต่ละแอป (ให้หน้าร้านเหมือนเว็บเดิม)
alter table public.otp_apps add column if not exists bg_color     text not null default '#F0F7FF';
alter table public.otp_apps add column if not exists border_color text not null default '#D6E9FF';
