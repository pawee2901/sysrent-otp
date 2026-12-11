import { NextResponse } from 'next/server';
import { requireManager } from '@/lib/manage-guard';
import { boxInbox, MailboxError } from '@/lib/imap';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** กล่องข้อความของอีเมลร้าน: เมลล่าสุดทั้งหมด (3 วัน · สูงสุด 20 ฉบับ) ให้แอดมินเปิดดูในหลังบ้าน */
export async function GET(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'ไม่พบอีเมล' }, { status: 400 });
  try {
    return NextResponse.json({ items: await boxInbox(t.id, id, 20, 3) });
  } catch (e) {
    const why = e instanceof MailboxError
      ? e.kind === 'graph' ? 'อ่านกล่อง Hotmail ไม่ได้ — กด "เชื่อมใหม่" ที่การ์ดอีเมลนี้'
        : e.kind === 'maily' ? 'อ่านกล่อง Maily ไม่ได้ — ตรวจ Token ในแท็บ ตั้งค่า API'
        : e.kind === 'totp' ? 'คีย์รหัส 2 ชั้นใช้ไม่ได้ — กด "แก้ไขคีย์ 2 ชั้น" แล้ววางคีย์ใหม่'
          : 'อ่านกล่อง Gmail ไม่ได้ — App Password อาจเปลี่ยน กด "แก้ไขรหัสผ่าน"'
      : 'เชื่อมต่อกล่องอีเมลไม่ได้ กรุณาลองใหม่';
    console.error('[inbox]', (e as Error).message);
    // ข้อความจริงจากเซิร์ฟเวอร์เมล (เห็นเฉพาะแอดมินร้าน) — ไว้ดูว่ารหัสผิด / Gmail จำกัดการเชื่อมต่อ / อื่น ๆ
    return NextResponse.json({ error: why, detail: (e as Error).message.replace(/\s+/g, ' ').slice(0, 300) }, { status: 503 });
  }
}
