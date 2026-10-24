import { NextResponse } from 'next/server';
import { requireManager } from '@/lib/manage-guard';
import { checkTenantGraph } from '@/lib/ms-health';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** ปุ่ม "ตรวจ Hotmail ทั้งหมด" ในหลังบ้านร้าน — ต่ออายุทุกกล่อง แล้วบอกว่ากล่องไหนต้องเชื่อมใหม่ */
export async function POST() {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const r = await checkTenantGraph(t.id);
  if (r.noApp) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่า Microsoft App (แท็บตั้งค่า API)' }, { status: 400 });
  return NextResponse.json({ ok: true, total: r.total, good: r.ok, broken: r.broken.map((b) => b.email) });
}
