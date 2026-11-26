import { NextResponse } from 'next/server';
import { getTenant } from '@/lib/tenant';
import { pwaIcon } from '@/lib/pwa';

export const dynamic = 'force-dynamic';

/**
 * แอปติดตั้งลงเครื่อง — ชื่อ/ไอคอนตามร้านที่เปิดอยู่ (subdomain)
 *   ?for=shop = แอปหน้าลูกค้า (ขอรหัส OTP · ปุ่ม "ดาวน์โหลดแอป" หน้าแรก)
 *   ไม่ใส่    = แอปหลังบ้าน (เปิดแล้วเข้า /manage · รับแจ้งเตือนของร้าน)
 */
export async function GET(req: Request) {
  const t = await getTenant();
  const shop = new URL(req.url).searchParams.get('for') === 'shop';
  const shopName = t?.shop_name ?? 'OTP';
  const base = shop
    ? { id: '/', name: shopName, short_name: shopName.slice(0, 12), description: 'รับรหัส OTP ได้เอง ตลอด 24 ชั่วโมง', start_url: '/', scope: '/' }
    : { id: '/manage', name: `หลังบ้าน ${shopName}`, short_name: shopName.slice(0, 12), description: 'จัดการเว็บ OTP และรับแจ้งเตือนของร้าน', start_url: '/manage', scope: '/manage' };
  return NextResponse.json({
    ...base,
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: shop ? '#ffffff' : '#7E22CE',
    lang: 'th',
    icons: [
      { src: pwaIcon(t?.logo_path, 192), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: pwaIcon(t?.logo_path, 512), sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: pwaIcon(t?.logo_path, 512, true), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }, { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=300' } });
}
