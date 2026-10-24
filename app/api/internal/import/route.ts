import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { admin } from '@/lib/supabase';
import { importLegacy, parseLegacy } from '@/lib/import-legacy';

/** กุญแจระหว่างเว็บหลัก ↔ เว็บ OTP = sha256("sysrent-import:" + service role key) (สองเว็บใช้ Supabase โปรเจกต์เดียวกัน) */
function keyOk(req: Request): boolean {
  const got = req.headers.get('x-internal-key') ?? '';
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || got.length !== 64) return false;
  const want = createHash('sha256').update(`sysrent-import:${secret}`).digest('hex');
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/**
 * แอดมินเว็บหลักนำเข้าข้อมูลจากเว็บเก่าให้ร้าน (ไม่ต้องเข้าหลังบ้านร้าน)
 * เว็บหลักส่งไฟล์มาที่นี่ผ่าน 127.0.0.1 — ใช้ตัวนำเข้าเดียวกับหลังบ้านร้าน (เข้ารหัส App Password ด้วยกุญแจของเว็บ OTP)
 */
export async function POST(req: Request) {
  if (!keyOk(req)) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const tenantId = String(form?.get('tenantId') ?? '');
  const file = form?.get('file');
  if (!/^[0-9a-f-]{36}$/i.test(tenantId)) return NextResponse.json({ error: 'ไม่พบร้าน' }, { status: 404 });
  if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: 'กรุณาเลือกไฟล์ .sql หรือ .json' }, { status: 400 });
  if (file.size > 20 * 1024 * 1024) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 20MB' }, { status: 400 });
  const { data: t } = await admin().from('otp_tenants').select('id').eq('id', tenantId).maybeSingle();
  if (!t) return NextResponse.json({ error: 'ไม่พบร้าน' }, { status: 404 });

  try {
    const count = await importLegacy(t.id, parseLegacy(await file.text()));
    return NextResponse.json({ ok: true, message: `นำเข้าเรียบร้อย: ${Object.entries(count).map(([k, v]) => `${k} ${v}`).join(', ')}` });
  } catch (e) {
    return NextResponse.json({ error: 'นำเข้าไม่สำเร็จ: ' + (e as Error).message }, { status: 400 });
  }
}
