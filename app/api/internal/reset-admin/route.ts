import { NextResponse } from 'next/server';
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { admin } from '@/lib/supabase';
import { hashKey } from '@/lib/manage';

export const dynamic = 'force-dynamic';

/** กุญแจระหว่างเว็บหลัก ↔ เว็บ OTP = sha256("sysrent-reset:" + service role key) (สองเว็บใช้ Supabase โปรเจกต์เดียวกัน) */
function keyOk(req: Request): boolean {
  const got = req.headers.get('x-internal-key') ?? '';
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || got.length !== 64) return false;
  const want = createHash('sha256').update(`sysrent-reset:${secret}`).digest('hex');
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// ไม่มีตัวที่อ่านสับสน (0/O, 1/l/I)
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const tempPassword = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/**
 * แอดมินเว็บหลักรีเซ็ตรหัสหลังบ้านให้ร้านที่ลืมรหัส → ได้รหัสชั่วคราวไปบอกร้าน (ร้านเปลี่ยนเองได้ในแท็บ "ตั้งค่า API")
 * body: { tenantId } หรือ { slug } · username (ไม่บังคับ) = เปลี่ยนชื่อผู้ดูแลด้วย
 * เปลี่ยน hash แล้ว session หลังบ้านเดิมของร้านหลุดทั้งหมด (คุกกี้เซ็นกับ hash รหัส)
 */
export async function POST(req: Request) {
  if (!keyOk(req)) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { tenantId?: string; slug?: string; username?: string } | null;
  const tenantId = String(body?.tenantId ?? '');
  const slug = String(body?.slug ?? '').trim().toLowerCase();
  const username = String(body?.username ?? '').trim().slice(0, 40);
  if (!/^[0-9a-f-]{36}$/i.test(tenantId) && !/^[a-z0-9-]{1,63}$/.test(slug)) {
    return NextResponse.json({ error: 'ระบุ tenantId หรือ slug ของร้าน' }, { status: 400 });
  }

  const db = admin();
  const q = db.from('otp_tenants').select('id, slug, shop_name, admin_username');
  const { data: t } = await (tenantId ? q.eq('id', tenantId) : q.eq('slug', slug)).maybeSingle();
  if (!t) return NextResponse.json({ error: 'ไม่พบร้าน' }, { status: 404 });

  const password = tempPassword();
  const user = username || t.admin_username || 'admin';
  const { error } = await db.from('otp_tenants').update({ manage_key_hash: hashKey(password), admin_username: user }).eq('id', t.id);
  if (error) return NextResponse.json({ error: 'รีเซ็ตไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true, slug: t.slug, shop_name: t.shop_name, username: user, password });
}
