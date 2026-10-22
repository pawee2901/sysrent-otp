import { NextResponse } from 'next/server';
import { requireManager } from '@/lib/manage-guard';
import { importLegacy, parseLegacy } from '@/lib/import-legacy';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** นำเข้าข้อมูลจากเว็บเก่า: ไฟล์ .sql (phpMyAdmin Export) หรือ config.json */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: 'กรุณาเลือกไฟล์ .sql หรือ .json' }, { status: 400 });
  if (file.size > 20 * 1024 * 1024) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 20MB' }, { status: 400 });

  try {
    const data = parseLegacy(await file.text());
    const count = await importLegacy(t.id, data);
    const msg = Object.entries(count).map(([k, v]) => `${k} ${v}`).join(', ');
    return NextResponse.json({ ok: true, message: `นำเข้าเรียบร้อย: ${msg}` });
  } catch (e) {
    return NextResponse.json({ error: 'นำเข้าไม่สำเร็จ: ' + (e as Error).message }, { status: 400 });
  }
}
