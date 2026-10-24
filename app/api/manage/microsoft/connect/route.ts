import { NextResponse } from 'next/server';
import { requireManager } from '@/lib/manage-guard';
import { authorizeUrl, makeState, tenantMsApp } from '@/lib/msgraph';

export const dynamic = 'force-dynamic';

/** ปุ่ม "เชื่อมต่อ Hotmail/Outlook" → พาไปหน้าล็อกอิน Microsoft (Microsoft App ของร้าน หรือตัวกลางของ SysRent) */
export async function GET(req: Request) {
  // หลัง Nginx req.url เป็น 127.0.0.1:3001 → สร้าง URL กลับจากโดเมนของร้านที่ผู้ใช้เปิดอยู่
  const back = new URL('/manage', `https://${req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? new URL(req.url).host}`);
  const t = await requireManager();
  if (!t) return NextResponse.redirect(back);
  const app = await tenantMsApp(t.id);
  if (!app) { back.searchParams.set('ms', 'missing_config'); return NextResponse.redirect(back); }
  const host = req.headers.get('host') ?? new URL(req.url).host;
  const hint = new URL(req.url).searchParams.get('hint') ?? '';
  return NextResponse.redirect(authorizeUrl(app.clientId, host, makeState(t.id, t.slug), /^[^@\s]+@[^@\s]+$/.test(hint) ? hint : undefined));
}
