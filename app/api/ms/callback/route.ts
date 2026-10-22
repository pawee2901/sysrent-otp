import { NextResponse } from 'next/server';
import { admin } from '@/lib/supabase';
import { checkState, stateSlug } from '@/lib/msgraph';

export const dynamic = 'force-dynamic';

/**
 * Callback กลางของ Microsoft (ลิงก์เดียวที่ลงทะเบียนใน Azure = MS_REDIRECT_URI)
 * อ่าน slug จาก state ที่เซ็นไว้ → ตรวจลายเซ็นกับร้านนั้น → ส่งต่อ code ไปที่ callback ของร้าน
 * (คุกกี้แอดมินอยู่บน subdomain ของร้าน ต้องให้ร้านเป็นคนแลก code และตรวจสิทธิ์เอง)
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const state = url.searchParams.get('state') ?? '';
  const slug = stateSlug(state);
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? '').trim().toLowerCase();
  if (!slug || !root) return new NextResponse('ลิงก์ไม่ถูกต้อง', { status: 400 });

  const { data: t } = await admin().from('otp_tenants').select('id').eq('slug', slug).maybeSingle();
  if (!t || !checkState(t.id, state)) return new NextResponse('ลิงก์ไม่ถูกต้องหรือหมดอายุ', { status: 400 });

  const dest = new URL(`https://${slug}.${root}/api/manage/microsoft/callback`);
  for (const k of ['code', 'state', 'error', 'error_description']) {
    const v = url.searchParams.get(k);
    if (v) dest.searchParams.set(k, v);
  }
  return NextResponse.redirect(dest);
}
