/**
 * เว็บตัวอย่าง (ให้ลูกค้าลองก่อนเช่า) — หลังบ้านเปิดให้ทุกคนเข้าด้วยบัญชีเดียวกัน แต่ "ดูได้อย่างเดียว"
 * (middleware.ts บล็อกการบันทึก/ลบ/เชื่อมต่อทั้งหมด) · ตั้งรหัสด้วย scripts/setup-demo.mjs
 * ใช้ได้ทั้งฝั่ง server, middleware (edge) และหน้าเว็บ — ห้าม import อะไรที่เป็น server-only
 */
export const DEMO_SLUGS = (process.env.DEMO_SLUGS ?? 'demo,demo-agent')
  .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

export const isDemoSlug = (slug: string | null | undefined) => !!slug && DEMO_SLUGS.includes(slug.toLowerCase());

/** บัญชีหลังบ้านของเว็บตัวอย่าง (แสดงบนหน้าล็อกอิน + หน้าเช่าของเว็บหลัก) */
export const DEMO_ADMIN = {
  user: process.env.DEMO_ADMIN_USER ?? 'demo',
  pass: process.env.DEMO_ADMIN_PASS ?? 'demo1234',
};

export const DEMO_READONLY_MSG = 'เว็บตัวอย่าง — ดูได้อย่างเดียว บันทึก/แก้ไขไม่ได้ (เช่าเว็บของคุณเองเพื่อใช้งานจริง)';
