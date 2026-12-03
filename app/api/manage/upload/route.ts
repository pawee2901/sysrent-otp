import { NextResponse } from 'next/server';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { uploadImage } from '@/lib/storage';
import { bgImages, joinBgImages } from '@/lib/shop-texts';
import { LOCKED_MSG, mailLimitOf } from '@/lib/tenant';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** อัปโหลดรูป: kind = logo | bg (แนวตั้ง) | bg_wide (แนวนอน) | app (ถ้า app ต้องมี appId) คืน url และอัปเดตให้เลย
 *  guide = รูปบนการ์ดหน้าแยกปัญหา (คืน url อย่างเดียว · บันทึกตอนกดบันทึกหน้าแยกปัญหา) */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  const kind = String(form?.get('kind') ?? '');
  const appId = form?.get('appId') ? String(form.get('appId')) : null;
  if (!(file instanceof Blob)) return NextResponse.json({ error: 'กรุณาเลือกรูป' }, { status: 400 });
  if (!['logo', 'bg', 'bg_wide', 'app', 'guide'].includes(kind)) return NextResponse.json({ error: 'ชนิดรูปไม่ถูกต้อง' }, { status: 400 });
  if ((kind === 'bg' || kind === 'bg_wide' || kind === 'guide') && mailLimitOf(t)) return NextResponse.json({ error: LOCKED_MSG }, { status: 403 });

  let url: string;
  try {
    url = await uploadImage(t.id, kind, file);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }

  const db = admin();
  if (kind === 'logo') await db.from('otp_tenants').update({ logo_path: url }).eq('id', t.id);
  else if (kind === 'bg' || kind === 'bg_wide') {
    // เก็บอีกรูปไว้ (แนวตั้ง/แนวนอน) แล้วแทนเฉพาะรูปที่อัปโหลด
    const cur = t.bg_type === 'image' ? bgImages(t.bg_value) : { tall: '', wide: '' };
    const value = kind === 'bg' ? joinBgImages(url, cur.wide) : joinBgImages(cur.tall || url, url);
    await db.from('otp_tenants').update({ bg_type: 'image', bg_value: value }).eq('id', t.id);
    return NextResponse.json({ ok: true, url, value });
  }
  else if (kind === 'app' && appId) {
    const { error } = await db.from('otp_apps').update({ logo_path: url }).eq('id', appId).eq('tenant_id', t.id);
    if (error) return NextResponse.json({ error: 'อัปเดตรูปแอปไม่สำเร็จ' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, url });
}
