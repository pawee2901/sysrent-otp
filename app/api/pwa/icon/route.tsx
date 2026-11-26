import { ImageResponse } from 'next/og';
import { headers } from 'next/headers';
import { getTenant } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

const SIZES = [96, 180, 192, 512];

/** ไอคอนแอปหลังบ้าน (PNG ตามขนาด) = โลโก้ร้านบนพื้นขาว · ไม่มีโลโก้ = ตัวอักษรแรกของชื่อร้าน · m=1 = แบบ maskable (เว้นขอบ) */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const want = Number(q.get('s')) || 192;
  const size = SIZES.find((s) => s >= want) ?? 512;
  const maskable = q.get('m') === '1';
  const t = await getTenant();
  const host = (await headers()).get('host') ?? '';
  const src = t?.logo_path ? (t.logo_path.startsWith('http') ? t.logo_path : `https://${host}${t.logo_path.startsWith('/') ? '' : '/'}${t.logo_path}`) : '';
  const logo = src ? await asDataUri(src) : '';
  // ตัววาดรูปไม่มีฟอนต์ไทย → ชื่อร้านขึ้นต้นด้วยตัวไทยใช้คำว่า OTP แทน
  const first = (t?.shop_name ?? '').trim().slice(0, 1).toUpperCase();
  const letter = /^[A-Z0-9]$/.test(first) ? first : 'OTP';
  const inner = Math.round(size * (maskable ? 0.62 : 0.86));
  const color = /^#[0-9a-f]{6}$/i.test(t?.theme_color ?? '') ? t!.theme_color : '#7E22CE';

  return new ImageResponse(
    <div style={{ width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center', background: logo ? '#ffffff' : color }}>
      {logo
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={logo} width={inner} height={inner} style={{ objectFit: 'contain', borderRadius: Math.round(inner * 0.18) }} alt="" />
        : <div style={{ color: '#ffffff', fontSize: Math.round(inner * (letter.length > 1 ? 0.34 : 0.6)), fontWeight: 700 }}>{letter}</div>}
    </div>,
    { width: size, height: size, headers: { 'Cache-Control': 'public, max-age=86400' } },
  );
}

/** โหลดโลโก้เป็น data URI — รับเฉพาะ PNG/JPEG/GIF (ตัววาดรูปอ่าน WebP ไม่ได้ → ใช้ตัวอักษรแทน ไม่ให้ไอคอนพัง) */
async function asDataUri(url: string): Promise<string> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    const type = (r.headers.get('content-type') ?? '').split(';')[0].trim();
    if (!r.ok || !/^image\/(png|jpe?g|gif)$/.test(type)) return '';
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length > 3_000_000 ? '' : `data:${type};base64,${buf.toString('base64')}`;
  } catch { return ''; }
}
