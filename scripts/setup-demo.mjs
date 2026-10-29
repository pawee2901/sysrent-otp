// ตั้งค่าเว็บตัวอย่าง (ให้ลูกค้าลองก่อนเช่า) — สร้างร้านถ้ายังไม่มี + ตั้งบัญชีหลังบ้านตัวอย่าง
//   node scripts/setup-demo.mjs                 → demo (แบบปกติ) + demo-agent (แบบตัวแทน)
//   node scripts/setup-demo.mjs <slug> <standard|agent>
// บัญชีหลังบ้าน = DEMO_ADMIN_USER / DEMO_ADMIN_PASS ใน .env.local (ไม่ตั้ง = demo / demo1234) ต้องตรงกับ lib/demo.ts
// ไม่แตะข้อมูลอื่นของร้าน (อีเมล / แอป / API) · หลังบ้านเว็บตัวอย่างดูได้อย่างเดียว (middleware.ts)
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)
    .filter((l) => /^\w+=/.test(l))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }),
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const user = env.DEMO_ADMIN_USER || 'demo';
const pass = env.DEMO_ADMIN_PASS || 'demo1234';

const [argSlug, argPlan] = process.argv.slice(2);
const targets = argSlug ? [[argSlug.toLowerCase(), argPlan === 'agent' ? 'agent' : 'standard']] : [['demo', 'standard'], ['demo-agent', 'agent']];

for (const [slug, plan] of targets) {
  let { data: t } = await db.from('otp_tenants').select('id, shop_name').eq('slug', slug).maybeSingle();
  if (!t) {
    const row = { slug, shop_name: plan === 'agent' ? 'ร้านตัวอย่าง (ตัวแทน)' : 'ร้านตัวอย่าง', active: true, expires_at: null };
    let r = await db.from('otp_tenants').insert({ ...row, plan }).select('id, shop_name').single();
    if (r.error) r = await db.from('otp_tenants').insert(row).select('id, shop_name').single(); // ยังไม่มีคอลัมน์ plan
    if (r.error) { console.error(`สร้าง ${slug} ไม่สำเร็จ:`, r.error.message); process.exitCode = 1; continue; }
    t = r.data;
    console.log(`สร้างร้านตัวอย่าง ${slug} (${plan}) แล้ว`);
  }
  const { error } = await db.from('otp_tenants')
    .update({ manage_key_hash: createHash('sha256').update(pass).digest('hex'), admin_username: user, active: true, expires_at: null })
    .eq('id', t.id);
  if (error) { console.error(`ตั้งบัญชี ${slug} ไม่สำเร็จ:`, error.message); process.exitCode = 1; continue; }
  console.log(`${t.shop_name} → https://${slug}.sysrent.shop/manage  ชื่อผู้ดูแล: ${user}  รหัสผ่าน: ${pass}`);
}
