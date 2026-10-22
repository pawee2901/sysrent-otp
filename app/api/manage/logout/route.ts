import { NextResponse } from 'next/server';
import { tenantSlug } from '@/lib/tenant';
import { cookieName, tenantWithKey } from '@/lib/manage';

export const dynamic = 'force-dynamic';

/** ออกจากระบบจัดการร้าน: ล้างคุกกี้ */
export async function POST() {
  const slug = await tenantSlug();
  const t = slug ? await tenantWithKey(slug) : null;
  const res = NextResponse.json({ ok: true });
  if (t) res.cookies.set(cookieName(t.id), '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 });
  return res;
}
