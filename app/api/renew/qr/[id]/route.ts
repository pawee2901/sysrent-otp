import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { admin } from '@/lib/supabase';
import { loadSettings, promptpayPayload, qrSig } from '@/lib/renew';

export const dynamic = 'force-dynamic';

/** รูป QR พร้อมเพย์ยอดพอดีของรายการต่อเมล (LINE โหลดรูปนี้ไปแสดงในแชท) — ลิงก์มีลายเซ็น ใช้ได้เฉพาะรายการที่ยังรอจ่าย */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = new URL(req.url).searchParams.get('t') ?? '';
  const want = qrSig(id);
  if (!/^[0-9a-f-]{36}$/i.test(id) || t.length !== want.length || !timingSafeEqual(Buffer.from(t), Buffer.from(want))) {
    return NextResponse.json({ error: 'ลิงก์ไม่ถูกต้อง' }, { status: 403 });
  }
  const { data: pay } = await admin().from('renew_payments').select('tenant_id, amount, status, expires_at').eq('id', id).maybeSingle();
  // LINE โหลดรูปซ้ำตอนลูกค้าเปิดดูทีหลังได้ → ให้ดูได้ถึงตอนรายการปิด (ส่งสลิปแล้วก็ยังเปิดดูได้)
  if (!pay || !['pending', 'slip', 'paid'].includes(pay.status as string)) return NextResponse.json({ error: 'รายการนี้หมดเวลาแล้ว' }, { status: 410 });
  const s = await loadSettings(pay.tenant_id as string);
  const payload = s ? promptpayPayload(s.promptpay_id, Number(pay.amount)) : null;
  if (!payload) return NextResponse.json({ error: 'ร้านยังไม่ได้ตั้งพร้อมเพย์' }, { status: 404 });
  const png = await QRCode.toBuffer(payload, { type: 'png', width: 720, margin: 3, errorCorrectionLevel: 'M' });
  return new NextResponse(new Uint8Array(png), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=900' } });
}
