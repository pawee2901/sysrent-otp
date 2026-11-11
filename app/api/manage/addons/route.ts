import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { ownsAddon, shopAddons } from '@/lib/addons';
import { MUSIC_HINT, parseMusic } from '@/lib/music';

export const dynamic = 'force-dynamic';

// ส่งมาเฉพาะช่องที่เปลี่ยน — ช่องที่ไม่ส่ง = คงค่าเดิม (กันหน้าที่เปิดค้างไว้บันทึกทับเพลง/ธีมที่ตั้งจากที่อื่นเป็นค่าว่าง)
const schema = z.object({
  loader: z.string().trim().max(60).optional(),
  theme: z.string().trim().max(60).optional(),
  music_url: z.string().trim().max(500).optional(),
  music_title: z.string().trim().max(60).optional(),
});

/** ร้านเลือกใช้ฟังก์ชันเสริม (ตัวการ์ตูน / เพลง / ธีม ฟรี) */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const d = parsed.data;

  const { owned } = await shopAddons(t.id);
  // ตัวการ์ตูน / เพลง / ธีม ฟรีทุกร้าน (ownsAddon ตอบ true เสมอ) — เช็กไว้เผื่อกลับมาเก็บเงินอีก
  if (d.loader && !ownsAddon(owned, 'loader', d.loader)) return NextResponse.json({ error: 'ยังไม่ได้ซื้อตัวการ์ตูนนี้ หรือหมดอายุแล้ว' }, { status: 403 });
  if (d.theme && !ownsAddon(owned, 'theme', d.theme)) return NextResponse.json({ error: 'ยังไม่ได้ซื้อธีมนี้ หรือหมดอายุแล้ว' }, { status: 403 });
  if (d.music_url && !ownsAddon(owned, 'music')) return NextResponse.json({ error: 'ยังไม่ได้ซื้อฟังก์ชันเพลง หรือหมดอายุแล้ว' }, { status: 403 });
  if (d.music_url && !parseMusic(d.music_url)) return NextResponse.json({ error: 'ลิงก์เพลงไม่ถูกต้อง — ' + MUSIC_HINT }, { status: 400 });

  const update = Object.fromEntries(Object.entries({
    addon_loader: d.loader, addon_theme: d.theme, addon_music_url: d.music_url, addon_music_title: d.music_title,
  }).filter(([, v]) => v !== undefined));
  if (!Object.keys(update).length) return NextResponse.json({ ok: true });
  const { error } = await admin().from('otp_tenants').update(update).eq('id', t.id);
  if (error) {
    const missing = /addon_|schema cache|does not exist/i.test(error.message);
    return NextResponse.json({ error: missing ? 'ระบบฟังก์ชันเสริมยังไม่เปิด (รัน 0027_addons.sql)' : 'บันทึกไม่สำเร็จ' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
