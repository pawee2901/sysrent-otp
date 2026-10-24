import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { checkAllTenants } from '@/lib/ms-health';

export const dynamic = 'force-dynamic';
export const maxDuration = 600;

/** cron รายวันบนเซิร์ฟเวอร์ (deploy/auto-update.sh ของเว็บหลัก) — กุญแจ = sha256("sysrent-ms:" + service role key) */
function keyOk(req: Request): boolean {
  const got = req.headers.get('x-internal-key') ?? '';
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || got.length !== 64) return false;
  const want = createHash('sha256').update(`sysrent-ms:${secret}`).digest('hex');
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/** ต่ออายุสิทธิ์ทุกกล่อง Hotmail ของทุกร้าน (กันหมดอายุเพราะไม่มีคนใช้ 90 วัน) + แจ้งร้านถ้ามีกล่องเสีย */
export async function POST(req: Request) {
  if (!keyOk(req)) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const r = await checkAllTenants();
  return NextResponse.json({ done: true, tenants: r.tenants, good: r.ok, broken: r.broken });
}
