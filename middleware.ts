import { NextResponse, type NextRequest } from 'next/server';
import { DEMO_READONLY_MSG, isDemoSlug } from '@/lib/demo';

export const config = { matcher: ['/api/manage/:path*'] };

/** หา slug ร้านจาก host แบบเดียวกับ tenantSlug() ใน lib/tenant.ts (middleware ใช้ next/headers ไม่ได้) */
function slugOf(req: NextRequest): string {
  const host = (req.headers.get('host') ?? '').split(':')[0].toLowerCase();
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? '').toLowerCase();
  if (host && root && host.endsWith('.' + root)) return host.slice(0, -(root.length + 1));
  return process.env.NODE_ENV !== 'production' ? process.env.DEV_TENANT_SLUG ?? '' : '';
}

/**
 * เว็บตัวอย่าง: หลังบ้านดูได้อย่างเดียว — ล็อกอิน/ออกได้ แต่บันทึก แก้ไข ลบ อัปโหลด เชื่อมต่อ Hotmail ไม่ได้
 * (ทุกคนรู้รหัสหลังบ้านตัวอย่าง จึงต้องกันไม่ให้เปลี่ยนรหัส ลบข้อมูล หรือเอากล่องเมลตัวเองมาใช้ฟรี)
 */
export function middleware(req: NextRequest) {
  if (!isDemoSlug(slugOf(req))) return NextResponse.next();
  const path = req.nextUrl.pathname;
  if (path === '/api/manage/login' || path === '/api/manage/logout') return NextResponse.next();
  if (req.method === 'GET' && !path.startsWith('/api/manage/microsoft')) return NextResponse.next();
  return NextResponse.json({ error: DEMO_READONLY_MSG }, { status: 403 });
}
