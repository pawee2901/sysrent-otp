import { NextResponse } from 'next/server';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { uploadImage } from '@/lib/storage';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** อัปโหลดรูป: kind = logo | bg | app (ถ้า app ต้องมี appId) คืน url และอัปเดตให้เลย */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  const kind = String(form?.get('kind') ?? '');
  const appId = form?.get('appId') ? String(form.get('appId')) : null;
  if (!(file instanceof Blob)) return NextResponse.json({ error: 'กรุณาเลือกรูป' }, { status: 400 });
  if (!['logo', 'bg', 'app'].includes(kind)) return NextResponse.json({ error: 'ชนิดรูปไม่ถูกต้อง' }, { status: 400 });

  let url: string;
  try {
    url = await uploadImage(t.id, kind, file);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }

  const db = admin();
  if (kind === 'logo') await db.from('otp_tenants').update({ logo_path: url }).eq('id', t.id);
  else if (kind === 'bg') await db.from('otp_tenants').update({ bg_type: 'image', bg_value: url }).eq('id', t.id);
  else if (kind === 'app' && appId) {
    const { error } = await db.from('otp_apps').update({ logo_path: url }).eq('id', appId).eq('tenant_id', t.id);
    if (error) return NextResponse.json({ error: 'อัปเดตรูปแอปไม่สำเร็จ' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, url });
}
