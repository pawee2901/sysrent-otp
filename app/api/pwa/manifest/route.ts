import { NextResponse } from 'next/server';
import { getTenant } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

/** แอปหลังบ้านของร้าน (ติดตั้งลงเครื่อง) — ชื่อ/ไอคอนตามร้านที่เปิดอยู่ (subdomain) · เปิดแอปแล้วเข้าหลังบ้านทันที */
export async function GET() {
  const t = await getTenant();
  const name = t ? `หลังบ้าน ${t.shop_name}` : 'หลังบ้าน OTP';
  return NextResponse.json({
    id: '/manage',
    name,
    short_name: (t?.shop_name ?? 'หลังบ้าน').slice(0, 12),
    description: 'จัดการเว็บ OTP และรับแจ้งเตือนของร้าน',
    start_url: '/manage',
    scope: '/manage',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#7E22CE',
    lang: 'th',
    icons: [
      { src: '/api/pwa/icon?s=192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/api/pwa/icon?s=512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/api/pwa/icon?s=512&m=1', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }, { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' } });
}
