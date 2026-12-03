import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { admin } from '@/lib/supabase';
import { getTenant, isExpired, mailLimitOf, pinRequired } from '@/lib/tenant';
import { OtpClient, type AppItem } from '@/components/OtpClient';
import { cleanTexts } from '@/lib/shop-texts';
import { cleanGuides, liveGuides, netflixDefaults, type Guides } from '@/lib/otp-guides';
import { appLogo, shopAddons } from '@/lib/addons';
import { pwaIcon } from '@/lib/pwa';

export const dynamic = 'force-dynamic';

/**
 * ชื่อแท็บ + ไอคอนแท็บเบราว์เซอร์ = ชื่อร้าน + โลโก้ที่ร้านอัปโหลด
 * og/twitter = รูป + ชื่อตอนแชร์ลิงก์ (LINE / Facebook / Discord) — ไม่ใส่ไว้ แอปแชทจะเดารูปเองและจำรูปเก่าค้าง
 */
export async function generateMetadata(): Promise<Metadata> {
  const tenant = await getTenant();
  if (!tenant) return {};
  const title = `${tenant.shop_name} — รับรหัส OTP`;
  const { data } = await admin().from('otp_tenants').select('texts').eq('id', tenant.id).maybeSingle();
  const description = (mailLimitOf(tenant) ? '' : cleanTexts(data?.texts).tagline) || 'กดรับ OTP เองได้ ตลอด 24 ชั่วโมง';
  // รูปแชร์ขนาดคงที่ 1200×630 (app/api/og) · ?v = ชื่อไฟล์โลโก้ → เปลี่ยนโลโก้แล้ว URL รูปเปลี่ยน แอปแชทไม่ใช้รูปเก่าค้าง
  // โลโก้ webp/svg ตัวสร้างรูปอ่านไม่ได้ → ใช้ไฟล์โลโก้ตรง ๆ แทน
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? '';
  const logo = tenant.logo_path;
  const ogOk = !!logo && /\.(png|jpe?g|gif)$/i.test(logo) && !!host;
  const image = ogOk
    ? { url: `https://${host}/api/og?v=${encodeURIComponent(logo.split('/').pop() ?? '')}`, width: 1200, height: 630, alt: tenant.shop_name }
    : logo ? { url: logo, alt: tenant.shop_name } : null;
  return {
    title,
    description,
    // ปุ่ม "ดาวน์โหลดแอป" (components/InstallFab) — ติดตั้งหน้านี้เป็นแอป ไอคอน = โลโก้ร้านแปลงเป็น PNG (app/api/pwa/icon)
    manifest: '/api/pwa/manifest?for=shop',
    appleWebApp: { capable: true, title: tenant.shop_name.slice(0, 12), statusBarStyle: 'default' },
    icons: { ...(logo ? { icon: logo } : {}), apple: pwaIcon(logo, 180) },
    openGraph: { type: 'website', title, description, siteName: tenant.shop_name, ...(image ? { images: [image] } : {}) },
    twitter: { card: ogOk ? 'summary_large_image' : 'summary', title, description, ...(image ? { images: [image.url] } : {}) },
  };
}

export default async function Home() {
  const tenant = await getTenant();

  if (!tenant) {
    return <Center title="ไม่พบร้านนี้" body="ที่อยู่เว็บไม่ถูกต้อง หรือร้านนี้ยังไม่เปิดใช้งาน" />;
  }
  if (isExpired(tenant)) {
    return <Center title="เว็บนี้ถูกระงับชั่วคราว" body="ร้านยังไม่ได้ต่ออายุการใช้งาน กรุณาติดต่อร้านค้าที่คุณใช้บริการ" />;
  }

  const appQuery = (cols: string) => admin().from('otp_apps').select(cols).eq('tenant_id', tenant.id).eq('active', true).order('sort');
  const [appRes, textRes, addons] = await Promise.all([
    appQuery('id, name, code, logo_path, bg_color, border_color, premium_icon'),
    // ยังไม่รัน 0007 = ไม่มีคอลัมน์ texts → ใช้ข้อความเดิม
    admin().from('otp_tenants').select('texts').eq('id', tenant.id).maybeSingle(),
    shopAddons(tenant.id), // ฟังก์ชันเสริมที่ซื้อจาก SysRent (ตัวการ์ตูนรอโหลด / เพลง / ธีมเทศกาล)
  ]);

  // รูปแอปพรีเมียม (ชุดรูปที่ซื้อจาก SysRent) แทนโลโก้เดิม — ยังไม่รัน 0030 = ไม่มีคอลัมน์ premium_icon ใช้โลโก้เดิม
  const appRows = (appRes.error ? (await appQuery('id, name, code, logo_path, bg_color, border_color')).data : appRes.data) as (AppItem & { premium_icon?: string })[] | null;
  const apps = (appRows ?? []).map(({ premium_icon, ...a }) => ({ ...a, logo_path: appLogo({ logo_path: a.logo_path, premium_icon }, addons.icons) }));

  // เว็บตัวแทน: ทุกอีเมลใช้รหัส 4 หลัก → ช่องรหัส 4 ช่องแบบเดิม · มีชื่อยูส/อีเมลตัวแทน → ช่องเดียวรับได้ทุกแบบ (ลูกค้าไม่ต้องเลือก)
  // ยังไม่รัน 0009 (ไม่มีคอลัมน์ access_type) = รหัส 4 หลักทั้งหมด
  const agent = await pinRequired(tenant);   // เว็บตัวแทน / ซื้อฟังก์ชันตั้ง PIN และร้านไม่ได้ปิดการกรอกรหัสไว้
  // มีอีเมลที่ร้านปิดรหัสไว้ (0048) → ช่องรหัสไม่บังคับ (อีเมลที่ต้องใช้รหัส เซิร์ฟเวอร์ยังตรวจเหมือนเดิม)
  const { count: offCount, error: offErr } = agent
    ? await admin().from('otp_accounts').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant.id).eq('pin_off', true)
    : { count: 0, error: null };
  const pinOptional = !offErr && (offCount ?? 0) > 0;
  const { count: nonPin } = agent
    ? await admin().from('otp_accounts').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant.id).neq('access_type', 'pin').neq('access_pin', '')
    : { count: 0 };
  // แพ็กเกจจำกัดเมล: ใช้ข้อความ/พื้นหลังมาตรฐาน (ค่าที่ค้างจากแพ็กเกจเดิมไม่แสดง)
  const limited = !!mailLimitOf(tenant);
  return (
    <OtpClient
      shopName={tenant.shop_name}
      logo={tenant.logo_path}
      apps={(apps ?? []) as AppItem[]}
      needPin={agent || (process.env.NODE_ENV !== 'production' && process.env.DEV_FORCE_PIN === '1')} // เว็บ OTP สำหรับตัวแทน: ใส่รหัสยืนยันเฉพาะเมล (DEV_FORCE_PIN = ดูหน้าตัวแทนในเครื่องเท่านั้น)
      anyCode={(nonPin ?? 0) > 0}
      pinOptional={pinOptional}
      texts={textRes.error || limited ? {} : cleanTexts(textRes.data?.texts)}
      bgType={limited ? 'color' : tenant.bg_type}
      bgValue={limited ? '#ffffff' : tenant.bg_value}
      addons={addons.live}
      // หน้าแยกปัญหาก่อนค้นหา (เช่น Netflix ครัวเรือน / 6 หลัก) — ร้านตั้งในแท็บแอป
      guides={textRes.error || limited ? {} : liveGuides(withDevGuides(cleanGuides((textRes.data?.texts as Record<string, unknown> | null)?.guides), apps), apps.map((a) => a.id))}
    />
  );
}

function Center({ title, body }: { title: string; body: string }) {
  return <div className="midbox"><h1>{title}</h1><p>{body}</p></div>;
}

/** ทดสอบในเครื่องเท่านั้น (DEV_GUIDES=1 · ไม่ทำงานบนเซิร์ฟเวอร์จริง): แอป Netflix ที่ยังไม่ตั้งหน้าแยกปัญหา → ใช้แบบตัวอย่าง
 *  ให้ลองหน้าลูกค้าบนร้าน demo ได้โดยไม่ต้องบันทึกอะไรลงฐานข้อมูล */
function withDevGuides(g: Guides, apps: { id: string; name: string }[]): Guides {
  if (process.env.NODE_ENV === 'production' || process.env.DEV_GUIDES !== '1') return g;
  const out = { ...g };
  for (const a of apps) if (!out[a.id] && /netflix/i.test(a.name)) out[a.id] = netflixDefaults();
  return out;
}
