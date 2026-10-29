import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { tenantSlug } from '@/lib/tenant';
import { cookieName, hashKey, signSession, tenantWithKey } from '@/lib/manage';
import { isDemoSlug } from '@/lib/demo';

export const dynamic = 'force-dynamic';
const schema = z.object({ username: z.string().trim().min(1).max(40), key: z.string().min(6).max(64) });

/** เข้าหน้าจัดการร้าน: ถ้ายังไม่เคยตั้งรหัส ครั้งแรกจะตั้งรหัสนี้ให้ ถ้าตั้งแล้วต้องกรอกให้ตรง */
export async function POST(req: Request) {
  const slug = await tenantSlug();
  if (!slug) return NextResponse.json({ error: 'ไม่พบร้าน' }, { status: 404 });
  const t = await tenantWithKey(slug);
  if (!t) return NextResponse.json({ error: 'ไม่พบร้าน' }, { status: 404 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'กรอกชื่อผู้ดูแลและรหัสผ่าน (อย่างน้อย 6 ตัว)' }, { status: 400 });
  const h = hashKey(parsed.data.key);
  const username = parsed.data.username.trim();

  let keyHash = t.manage_key_hash;
  // เว็บตัวอย่าง: ห้ามคนแรกที่เข้ามาตั้งบัญชีเอง (ต้องตั้งด้วย scripts/setup-demo.mjs ก่อน)
  if (!keyHash && isDemoSlug(slug)) return NextResponse.json({ error: 'เว็บตัวอย่างยังไม่ได้ตั้งบัญชีหลังบ้าน' }, { status: 403 });
  if (!keyHash) {
    // ครั้งแรก: ตั้งชื่อผู้ดูแล + รหัสผ่าน
    const { error } = await admin().from('otp_tenants').update({ manage_key_hash: h, admin_username: username }).eq('id', t.id);
    if (error) return NextResponse.json({ error: 'ตั้งรหัสไม่สำเร็จ' }, { status: 500 });
    keyHash = h;
  } else if (keyHash !== h || (t.admin_username && t.admin_username !== username)) {
    return NextResponse.json({ error: 'ชื่อผู้ดูแลหรือรหัสผ่านไม่ถูกต้อง' }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(cookieName(t.id), signSession(t.id, keyHash), {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
