-- 0004 บัญชีผู้ดูแลร้าน (username + password) แบบ admin.php เดิม
alter table public.otp_tenants add column if not exists admin_username text not null default 'admin';
-- รหัสผ่านใช้คอลัมน์ manage_key_hash เดิม (เก็บเป็น sha256) ครั้งแรกที่ล็อกอินจะตั้งให้
