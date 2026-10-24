import 'server-only';
import { admin } from '@/lib/supabase';

/** ลิงก์ Webhook ของ Discord ที่รับได้ (กันร้านใส่ URL อื่นให้เซิร์ฟเวอร์ไปเรียก) */
export const DISCORD_WEBHOOK_RE = /^https:\/\/(?:ptb\.|canary\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;

export async function postDiscord(webhook: string, embed: { title: string; description: string; color?: number }): Promise<boolean> {
  if (!DISCORD_WEBHOOK_RE.test(webhook)) return false;
  try {
    const r = await fetch(webhook, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5_000),
      body: JSON.stringify({ username: 'SysRent OTP', embeds: [{ ...embed, timestamp: new Date().toISOString() }], allowed_mentions: { parse: [] } }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** กันแจ้งซ้ำ: "ยังไม่พบ" / error ของอีเมลเดียวกัน แจ้งได้ 1 ครั้งต่อ 10 นาที (หน้าเว็บค้นหาซ้ำทุก 5 วินาที) */
const recent = new Map<string, number>();
const QUIET_MS = 10 * 60_000;

/** แจ้งเตือนร้านเมื่อมีลูกค้าขอรหัส OTP (ไม่ส่งตัวรหัสออกไป) — ไม่มี webhook = ข้าม */
export async function notifyShopOtp(tenantId: string, o: { app: string; account: string; found: number; error?: string }) {
  if (o.found === 0) {
    const key = `${tenantId}|${o.account}|${o.error ? 'err' : 'none'}`;
    if (Date.now() - (recent.get(key) ?? 0) < QUIET_MS) return;
    recent.set(key, Date.now());
    if (recent.size > 5000) recent.clear();
  }
  const { data } = await admin().from('otp_tenants').select('notify_discord').eq('id', tenantId).maybeSingle();
  const webhook = data?.notify_discord as string | null | undefined;
  if (!webhook) return;
  await postDiscord(webhook, o.error
    ? { title: `❌ อ่านกล่องอีเมลไม่ได้ (${o.app})`, description: `อีเมล: ${o.account}
${o.error}`, color: 0xc92a2a }
    : o.found > 0
      ? { title: `✅ ลูกค้าขอรหัส ${o.app}`, description: `อีเมล: ${o.account}
พบรหัส ${o.found} รายการ`, color: 0x1e7a57 }
      : { title: `⚠️ ลูกค้าขอรหัส ${o.app} แต่ยังไม่พบ`, description: `อีเมล: ${o.account}
ยังไม่มีอีเมลรหัสเข้ามาใน 15 นาทีล่าสุด`, color: 0xf5821f });
}
