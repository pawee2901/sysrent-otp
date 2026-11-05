import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { shopAddons } from '@/lib/addons';

export const dynamic = 'force-dynamic';

const schema = z.object({ appId: z.string().uuid(), url: z.string().trim().max(500) });   // url '' = กลับไปใช้โลโก้เดิม

/** เลือกรูปจากชุดรูปแอปพรีเมียม (ที่ซื้อแล้ว + ยังไม่หมดอายุ) ให้แอปของร้าน */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const { appId, url } = parsed.data;

  if (url) {
    const { icons } = await shopAddons(t.id);
    if (!icons.some((i) => i.url === url)) return NextResponse.json({ error: 'รูปนี้ไม่ได้อยู่ในชุดรูปที่ซื้อไว้ หรือชุดหมดอายุแล้ว' }, { status: 403 });
  }
  const { data, error } = await admin().from('otp_apps').update({ premium_icon: url }).eq('id', appId).eq('tenant_id', t.id).select('id');
  if (error) {
    const missing = /premium_icon|schema cache|does not exist/i.test(error.message);
    return NextResponse.json({ error: missing ? 'ระบบรูปแอปพรีเมียมยังไม่เปิด (รัน 0030_addons_more.sql ของ SysRent)' : 'บันทึกไม่สำเร็จ' }, { status: 500 });
  }
  if (!data?.length) return NextResponse.json({ error: 'ไม่พบแอปนี้' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
