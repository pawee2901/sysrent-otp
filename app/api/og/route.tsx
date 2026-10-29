import { ImageResponse } from 'next/og';
import { getTenant } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

/**
 * รูปตอนแชร์ลิงก์ร้าน (LINE / Facebook / Discord) — ขนาดมาตรฐาน 1200×630 ทุกร้าน
 * โลโก้ร้านกลางพื้นขาว ให้ทุกลิงก์/ทุกแอปแสดงหน้าตาเดียวกัน (ไม่ครอป/ซูมต่างกันตามขนาดไฟล์โลโก้)
 */
export async function GET() {
  const t = await getTenant();
  const logo = t?.logo_path && /^https:\/\//.test(t.logo_path) ? t.logo_path : null;
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#ffffff' }}>
        {logo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={logo} width={480} height={480} style={{ borderRadius: 9999, objectFit: 'cover' }} alt="" />
          : <div style={{ width: 480, height: 480, borderRadius: 9999, background: '#111111', color: '#ffffff', fontSize: 150, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>OTP</div>}
      </div>
    ),
    { width: 1200, height: 630, headers: { 'Cache-Control': 'public, max-age=3600' } },
  );
}
