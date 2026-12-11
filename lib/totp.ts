import 'server-only';
import { createHmac } from 'node:crypto';

/**
 * รหัส 2 ชั้นแบบ Google Authenticator (TOTP · RFC 6238)
 * ร้านซื้อบัญชีที่ต้นทางให้แค่ "อีเมล + รหัสผ่าน + คีย์ 2 ชั้น" (ไม่มีรหัสเข้ากล่องเมล)
 * → เก็บคีย์ไว้ (เข้ารหัส ในช่อง pass_enc ของกล่อง provider 'totp') แล้วคำนวณเลข 6 หลักให้ลูกค้าเอง ไม่ต้องอ่านกล่องเมล
 */
export type TotpConfig = { secret: string; digits: number; period: number; algo: 'SHA1' | 'SHA256' | 'SHA512' };

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(s: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of s) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('bad base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}

/**
 * คีย์ที่ร้านวาง → config · รับทั้งคีย์ตัวอักษร (เว้นวรรค/ตัวเล็กได้ เช่น "jbsw y3dp ehpk 3pxp")
 * และลิงก์ otpauth://totp/...?secret=...  · ผิดรูปแบบ → null
 */
export function parseTotp(input: string): TotpConfig | null {
  const raw = input.trim();
  let secret = raw, digits = 6, period = 30, algo: TotpConfig['algo'] = 'SHA1';
  if (/^otpauth:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      if (u.hostname.toLowerCase() !== 'totp') return null;   // hotp (นับครั้ง) ไม่รองรับ
      secret = u.searchParams.get('secret') ?? '';
      digits = Number(u.searchParams.get('digits') ?? 6);
      period = Number(u.searchParams.get('period') ?? 30);
      const a = (u.searchParams.get('algorithm') ?? 'SHA1').toUpperCase();
      if (a !== 'SHA1' && a !== 'SHA256' && a !== 'SHA512') return null;
      algo = a;
    } catch { return null; }
  }
  secret = secret.replace(/[\s-]+/g, '').replace(/=+$/, '').toUpperCase();
  if (!/^[A-Z2-7]{16,128}$/.test(secret)) return null;
  if (![6, 7, 8].includes(digits) || !Number.isInteger(period) || period < 15 || period > 120) return null;
  return { secret, digits, period, algo };
}

/** เก็บในฐานข้อมูล (ก่อนเข้ารหัส) — ค่ามาตรฐานเก็บแค่คีย์ */
export function serializeTotp(c: TotpConfig): string {
  return c.digits === 6 && c.period === 30 && c.algo === 'SHA1' ? c.secret : JSON.stringify(c);
}
export function deserializeTotp(s: string): TotpConfig | null {
  if (s.startsWith('{')) { try { return JSON.parse(s) as TotpConfig; } catch { return null; } }
  return parseTotp(s);
}

/** รหัสของช่วงเวลาปัจจุบัน + เวลาที่ช่วงนี้เริ่ม / หมดอายุ */
export function totpNow(c: TotpConfig, now = Date.now()): { code: string; start: Date; expires: Date; left: number } {
  const step = Math.floor(now / 1000 / c.period);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac(c.algo.toLowerCase(), base32Decode(c.secret)).update(msg).digest();
  const o = h[h.length - 1] & 0x0f;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  const code = String(bin % 10 ** c.digits).padStart(c.digits, '0');
  const start = new Date(step * c.period * 1000);
  const expires = new Date((step + 1) * c.period * 1000);
  return { code, start, expires, left: Math.max(1, Math.round((expires.getTime() - now) / 1000)) };
}

/**
 * หน้ารหัสที่ลูกค้าเห็น (แสดงใน iframe sandbox → ไม่มี script) · แถบเวลาหดด้วย CSS animation
 */
export function totpHtml(code: string, left: number, period: number, expires: Date): string {
  const until = expires.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const pct = Math.round((left / period) * 100);
  return `<div style="font-family:system-ui,sans-serif;padding:32px 20px;text-align:center;color:#111827">
<p style="margin:0 0 6px;font-size:14px;color:#6b7280">รหัสยืนยัน 2 ชั้น (Authenticator)</p>
<p style="margin:0;font-size:40px;font-weight:800;letter-spacing:6px;color:#059669">${code}</p>
<div style="margin:18px auto 8px;max-width:260px;height:8px;border-radius:99px;background:#e5e7eb;overflow:hidden">
<div style="height:100%;width:${pct}%;background:#10b981;animation:t ${left}s linear forwards"></div></div>
<style>@keyframes t{to{width:0}}</style>
<p style="margin:0;font-size:13px;color:#374151">ใช้ได้ถึง ${until} น. (อีกประมาณ ${left} วินาที)</p>
<p style="margin:10px 0 0;font-size:12px;color:#9ca3af">รหัสเปลี่ยนทุก ${period} วินาที — ถ้าหมดเวลาแล้ว กดค้นหาใหม่เพื่อรับรหัสล่าสุด</p>
</div>`;
}
