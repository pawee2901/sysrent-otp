import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { pushReady, pushShop } from '@/lib/push';

export const dynamic = 'force-dynamic';

const schema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('subscribe'),
    sub: z.object({ endpoint: z.string().url().max(1000).startsWith('https://'), keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }) }),
    device: z.string().max(120).optional(),
    silent: z.boolean().optional(),   // เครื่องที่เปิดไว้แล้ว ส่งซ้ำตอนเปิดหน้า — ไม่ส่งแจ้งเตือนต้อนรับ
  }),
  z.object({ action: z.literal('unsubscribe'), endpoint: z.string().max(1000) }),
  z.object({ action: z.literal('test') }),
]);

/** แอปหลังบ้าน: เปิด / ปิด / ทดสอบแจ้งเตือนเข้าเครื่อง */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  if (!pushReady()) return NextResponse.json({ error: 'ระบบแจ้งเตือนเข้าเครื่องยังไม่เปิดใช้งาน กรุณาติดต่อแอดมิน SysRent' }, { status: 503 });
  const db = admin();
  const d = parsed.data;

  if (d.action === 'subscribe') {
    const { error } = await db.from('otp_push_subs').upsert({
      tenant_id: t.id, endpoint: d.sub.endpoint, p256dh: d.sub.keys.p256dh, auth: d.sub.keys.auth, device: (d.device ?? '').slice(0, 120),
    }, { onConflict: 'endpoint' });
    if (error) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ (ฐานข้อมูลยังไม่พร้อม)' }, { status: 500 });
    if (!d.silent) await pushShop(t.id, { title: `🔔 เปิดแจ้งเตือนร้าน ${t.shop_name} แล้ว`, body: 'เครื่องนี้จะได้รับแจ้งเตือนเมื่อลูกค้าขอรหัส OTP, กล่องอีเมลมีปัญหา และระบบแจ้งต่อเมล', tag: 'welcome' });
    return NextResponse.json({ ok: true });
  }
  if (d.action === 'unsubscribe') {
    await db.from('otp_push_subs').delete().eq('tenant_id', t.id).eq('endpoint', d.endpoint);
    return NextResponse.json({ ok: true });
  }
  const sent = await pushShop(t.id, { title: '🔔 ทดสอบแจ้งเตือน', body: `แจ้งเตือนจากหลังบ้านร้าน ${t.shop_name} ใช้งานได้ปกติ`, tag: 'test' });
  return sent ? NextResponse.json({ ok: true, sent }) : NextResponse.json({ error: 'ยังไม่มีเครื่องที่เปิดแจ้งเตือน' }, { status: 404 });
}
