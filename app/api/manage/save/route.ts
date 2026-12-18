import { NextResponse } from 'next/server';
import { z } from 'zod';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { hashKey, signSession, cookieName } from '@/lib/manage';
import { cleanTexts } from '@/lib/shop-texts';
import { mailLimitOf } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

const schema = z.object({
  shop_name: z.string().trim().min(1).max(60),
  theme_color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  bg_type: z.enum(['color', 'image']),
  bg_value: z.string().trim().max(900), // รูป: "แนวตั้ง แนวนอน" (ดู bgImages)
  new_username: z.string().trim().max(40).optional(),
  new_password: z.string().trim().max(64).optional(),
  texts: z.record(z.string().max(400)).optional(),  // ข้อความหน้าร้าน (ดู lib/shop-texts.ts)
});

/** บันทึกชื่อร้าน สีหลัก พื้นหลัง และ (ถ้ากรอก) เปลี่ยนชื่อผู้ดูแล/รหัสผ่าน — แบบ action update เดิม */
export async function POST(req: Request) {
  const t = await requireManager();
  if (!t) return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });

  const d = parsed.data;
  if (d.bg_type === 'color' && !/^#[0-9a-fA-F]{6}$/.test(d.bg_value)) d.bg_value = '#ffffff';

  // แพ็กเกจจำกัดเมล: แก้พื้นหลัง/ข้อความหน้าร้านไม่ได้ (บันทึกเฉพาะชื่อร้าน สี และบัญชีผู้ดูแล)
  const limited = !!mailLimitOf(t);
  if (limited) delete d.texts;
  const update: Record<string, unknown> = {
    shop_name: d.shop_name, theme_color: d.theme_color, ...(limited ? {} : { bg_type: d.bg_type, bg_value: d.bg_value }),
  };
  if (d.new_username && d.new_username.length > 0) update.admin_username = d.new_username;

  let newHash: string | null = null;
  if (d.new_password && d.new_password.length > 0) {
    if (d.new_password.length < 6) return NextResponse.json({ error: 'รหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัว' }, { status: 400 });
    newHash = hashKey(d.new_password);
    update.manage_key_hash = newHash;
  }

  const { error } = await admin().from('otp_tenants').update(update).eq('id', t.id);
  if (error) return NextResponse.json({ error: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  if (d.texts) {
    // pin_off ตั้งจากสวิตช์ในแท็บอีเมล (/api/manage/pin-mode) — ใช้ค่าในฐานข้อมูล ไม่ใช้ค่าที่หน้าตั้งค่าโหลดไว้ (อาจเก่า)
    const { data: cur } = await admin().from('otp_tenants').select('texts').eq('id', t.id).maybeSingle();
    const { pin_off: _stale, ...clean } = cleanTexts(d.texts);
    const curTexts = (cur?.texts as Record<string, unknown> | null) ?? {};
    const pinOff = curTexts.pin_off === '1';
    // หน้าแยกปัญหา (/api/manage/guides) ตัวกรองอีเมล (/api/manage/filters) และแฟมของระบบต่อเมล (/api/manage/renew) เก็บในคอลัมน์เดียวกัน → คงไว้
    const keep = { ...(pinOff ? { pin_off: '1' } : {}), ...Object.fromEntries((['guides', 'filters', 'renew_fams', 'renew_buttons', 'renew_change', 'forward', 'renew_terms', 'renew_from'] as const).filter((k) => curTexts[k]).map((k) => [k, curTexts[k]])) };
    const { error: txErr } = await admin().from('otp_tenants').update({ texts: { ...clean, ...keep } }).eq('id', t.id);
    if (txErr) {
      const schemaErr = /texts|does not exist|schema cache/i.test(txErr.message);
      return NextResponse.json({ error: schemaErr ? 'บันทึกอย่างอื่นแล้ว แต่ข้อความหน้าร้านยังบันทึกไม่ได้ — รัน supabase/migrations/0007_shop_texts.sql ก่อน' : 'บันทึกข้อความหน้าร้านไม่สำเร็จ' }, { status: 500 });
    }
  }

  const res = NextResponse.json({ ok: true });
  // ถ้าเปลี่ยนรหัสผ่าน ต้องออกคุกกี้ session ใหม่ ไม่งั้นจะหลุดล็อกอิน
  if (newHash) {
    res.cookies.set(cookieName(t.id), signSession(t.id, newHash), {
      httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 14,
    });
  }
  return res;
}
