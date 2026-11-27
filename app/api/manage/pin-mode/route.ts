import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { needsPin } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

const schema = z.object({ off: z.boolean() });

/**
 * เปิด/ปิด "ลูกค้าต้องกรอกรหัส 4 หลักก่อนค้นหา" (เว็บตัวแทน / ซื้อฟังก์ชันตั้ง PIN)
 * เก็บใน otp_tenants.texts.pin_off (ไม่ต้องเพิ่มคอลัมน์) — รหัส / แยกจอ / จำกัดจำนวนที่ตั้งไว้ยังอยู่ครบ
 */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  if (!(await needsPin(t))) return NextResponse.json({ error: 'ใช้ได้เฉพาะเว็บตัวแทน หรือเว็บที่ซื้อฟังก์ชันตั้งรหัส PIN' }, { status: 403 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const db = admin();
  const { data, error } = await db.from('otp_tenants').select('texts').eq('id', t.id).maybeSingle();
  if (error) return NextResponse.json({ error: 'ยังบันทึกไม่ได้ — ต้องรัน 0007_shop_texts.sql ก่อน' }, { status: 500 });
  const texts = { ...((data?.texts as Record<string, unknown> | null) ?? {}) };
  if (p.data.off) texts.pin_off = '1'; else delete texts.pin_off;
  const { error: upErr } = await db.from('otp_tenants').update({ texts }).eq('id', t.id);
  if (upErr) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  return NextResponse.json({ ok: true, off: p.data.off });
}
