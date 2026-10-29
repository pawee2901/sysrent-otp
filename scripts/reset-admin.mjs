// รีเซ็ตรหัสหลังบ้านของร้านที่ลืมรหัส (สำหรับแอดมิน SysRent รันในเครื่อง)
//   node scripts/reset-admin.mjs <slug> [ชื่อผู้ดูแลใหม่]
// อ่าน Supabase จาก .env.local · ได้รหัสชั่วคราว 10 ตัวไปบอกร้าน (ร้านเปลี่ยนเองได้ในแท็บ "ตั้งค่า API")
// ทำงานแบบเดียวกับ /api/internal/reset-admin
import fs from 'node:fs';
import { createHash, randomInt } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const [slug, newUser] = process.argv.slice(2);
if (!slug) {
  console.error('ใช้: node scripts/reset-admin.mjs <slug> [ชื่อผู้ดูแลใหม่]');
  process.exit(1);
}

const env = Object.fromEntries(
  fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)
    .filter((l) => /^\w+=/.test(l))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }),
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: t, error: e1 } = await db.from('otp_tenants').select('id, slug, shop_name, admin_username').eq('slug', slug.toLowerCase()).maybeSingle();
if (e1 || !t) {
  console.error('ไม่พบร้าน:', slug);
  process.exit(1);
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const password = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const username = (newUser || t.admin_username || 'admin').trim();
const hash = createHash('sha256').update(password).digest('hex'); // เหมือน hashKey() ใน lib/manage.ts

const { error } = await db.from('otp_tenants').update({ manage_key_hash: hash, admin_username: username }).eq('id', t.id);
if (error) {
  console.error('รีเซ็ตไม่สำเร็จ:', error.message);
  process.exit(1);
}
console.log(`ร้าน ${t.shop_name} (${t.slug}.sysrent.shop/manage)`);
console.log(`  ชื่อผู้ดูแล: ${username}`);
console.log(`  รหัสชั่วคราว: ${password}`);
