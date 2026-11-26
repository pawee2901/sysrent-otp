import { ImageResponse } from 'next/og';
import { headers } from 'next/headers';
import { getTenant } from '@/lib/tenant';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SIZES = [96, 180, 192, 512];
// ลิงก์มี ?v=<โลโก้> (lib/pwa) → โลโก้จริงจำได้นาน · ตัวอักษรสำรองจำสั้น ๆ (เผื่อแก้เซิร์ฟเวอร์แล้วโลโก้ขึ้น)
const CACHE = { 'Cache-Control': 'public, max-age=604800' };
const SHORT = { 'Cache-Control': 'public, max-age=300' };

/**
 * ไอคอนแอปหลังบ้าน (PNG ตามขนาด) = โลโก้ร้านบนพื้นขาว · m=1 = แบบ maskable (เว้นขอบให้ระบบตัดเป็นวงกลม/มน)
 * โลโก้ร้านส่วนใหญ่เป็น WebP (ย่อตอนอัปโหลด) → แปลงด้วย sharp · โหลด/แปลงไม่ได้ หรือไม่มีโลโก้ = ตัวอักษรแรกของชื่อร้าน
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const want = Number(q.get('s')) || 192;
  const size = SIZES.find((s) => s >= want) ?? 512;
  const maskable = q.get('m') === '1';
  const inner = Math.round(size * (maskable ? 0.62 : 1));   // ปกติ = โลโก้เต็มช่อง · maskable = เว้นขอบให้ระบบตัดมุม
  const t = await getTenant();
  const host = (await headers()).get('host') ?? '';
  const src = t?.logo_path ? (t.logo_path.startsWith('http') ? t.logo_path : `https://${host}${t.logo_path.startsWith('/') ? '' : '/'}${t.logo_path}`) : '';

  const png = src ? await logoPng(src, size, inner) : null;
  if (png) return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png', 'X-Icon-Source': 'logo', ...CACHE } });

  // ตัววาดรูปไม่มีฟอนต์ไทย → ชื่อร้านขึ้นต้นด้วยตัวไทยใช้คำว่า OTP แทน
  const first = (t?.shop_name ?? '').trim().slice(0, 1).toUpperCase();
  const letter = /^[A-Z0-9]$/.test(first) ? first : 'OTP';
  const color = /^#[0-9a-f]{6}$/i.test(t?.theme_color ?? '') ? t!.theme_color : '#7E22CE';
  return new ImageResponse(
    <div style={{ width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center', background: color }}>
      <div style={{ color: '#ffffff', fontSize: Math.round(inner * (letter.length > 1 ? 0.34 : 0.6)), fontWeight: 700 }}>{letter}</div>
    </div>,
    { width: size, height: size, headers: { 'X-Icon-Source': src ? 'letter-fallback' : 'letter-no-logo', ...SHORT } },
  );
}

/** โลโก้ (PNG/JPEG/WebP/GIF/AVIF/SVG) → PNG สี่เหลี่ยมพื้นขาว โลโก้อยู่กลาง */
async function logoPng(url: string, size: number, inner: number): Promise<Buffer | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!r.ok || !(r.headers.get('content-type') ?? '').startsWith('image/')) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 5_000_000) return null;
    // โหลด sharp ตอนใช้ — เซิร์ฟเวอร์ยังไม่ได้ npm install ก็ยังได้ไอคอนตัวอักษร (ไม่ error ทั้งลิงก์)
    const sharp = (await import('sharp')).default;
    const logo = await sharp(buf, { animated: false }).resize(inner, inner, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).png().toBuffer();
    return await sharp({ create: { width: size, height: size, channels: 3, background: '#ffffff' } })
      .composite([{ input: logo, gravity: 'center' }]).png().toBuffer();
  } catch (e) {
    console.error('[pwa-icon] logo failed', (e as Error).message);
    return null;
  }
}
