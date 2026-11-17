import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { sweepAll } from '@/lib/renew';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** cron ทุก 2 นาทีบนเซิร์ฟเวอร์ (deploy/auto-update.sh ของเว็บหลัก) — กุญแจ = sha256("sysrent-renew:" + service role key) */
function keyOk(req: Request): boolean {
  const got = req.headers.get('x-internal-key') ?? '';
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || got.length !== 64) return false;
  const want = createHash('sha256').update(`sysrent-renew:${secret}`).digest('hex');
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/** ระบบแจ้งต่อเมลของทุกร้าน: เตือนลูกค้าก่อนหมดอายุ (ตามเวลาที่ร้านตั้ง) · แจ้งเลยกำหนด · ปิดรายการรอจ่ายที่หมดเวลา */
export async function POST(req: Request) {
  if (!keyOk(req)) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  return NextResponse.json({ done: true, ...(await sweepAll()) });
}
