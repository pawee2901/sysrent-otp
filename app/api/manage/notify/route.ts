import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { DISCORD_WEBHOOK_RE, postDiscord } from '@/lib/notify';

export const dynamic = 'force-dynamic';

const schema = z.object({
  discord: z.string().trim().max(300).regex(DISCORD_WEBHOOK_RE, 'ลิงก์ Webhook ไม่ถูกต้อง (ต้องขึ้นต้นด้วย https://discord.com/api/webhooks/)'),
  test: z.boolean().optional(),
});

/** บันทึก Webhook Discord ของร้าน (ส่งข้อความทดสอบได้) */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });

  const ok = await postDiscord(parsed.data.discord, {
    title: `🔔 เชื่อมต่อแจ้งเตือนร้าน ${t.shop_name} สำเร็จ`,
    description: 'ห้องนี้จะได้รับแจ้งเตือนเมื่อลูกค้าขอรหัส OTP จากเว็บของคุณ',
    color: 0x5865f2,
  });
  if (!ok) return NextResponse.json({ error: 'ส่งข้อความไปที่ Webhook นี้ไม่ได้ — ตรวจว่าคัดลอกลิงก์ครบ และ Webhook ยังไม่ถูกลบ' }, { status: 400 });

  const { error } = await admin().from('otp_tenants').update({ notify_discord: parsed.data.discord, notify_discord_channel: null }).eq('id', t.id);
  if (error) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true });
}

/** ยกเลิกแจ้งเตือน Discord */
export async function DELETE() {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const { error } = await admin().from('otp_tenants').update({ notify_discord: null, notify_discord_channel: null }).eq('id', t.id);
  if (error) return NextResponse.json({ error: 'ลบไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
