import { NextResponse } from 'next/server';
import { requireManager } from '@/lib/manage-guard';
import { authorizeUrl, makeState, msApp } from '@/lib/msgraph';

export const dynamic = 'force-dynamic';

/** ปุ่ม "เชื่อมต่อ Hotmail/Outlook" → พาไปหน้าล็อกอิน Microsoft (ใช้ Microsoft App กลางของ SysRent) */
export async function GET(req: Request) {
  const back = new URL('/manage', req.url);
  const t = await requireManager();
  if (!t) return NextResponse.redirect(back);
  const app = msApp();
  if (!app) { back.searchParams.set('ms', 'missing_config'); return NextResponse.redirect(back); }
  const host = req.headers.get('host') ?? new URL(req.url).host;
  return NextResponse.redirect(authorizeUrl(app.clientId, host, makeState(t.id, t.slug)));
}
