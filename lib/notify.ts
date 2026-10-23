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

/** แจ้งเตือนร้านเมื่อมีลูกค้าขอรหัส OTP (ไม่ส่งตัวรหัสออกไป) — ไม่มี webhook = ข้าม */
export async function notifyShopOtp(tenantId: string, o: { app: string; account: string; found: number }) {
  const { data } = await admin().from('otp_tenants').select('notify_discord').eq('id', tenantId).maybeSingle();
  const webhook = data?.notify_discord as string | null | undefined;
  if (!webhook) return;
  await postDiscord(webhook, o.found > 0
    ? { title: `✅ ลูกค้าขอรหัส ${o.app}`, description: `อีเมล: ${o.account}\nพบรหัส ${o.found} รายการ`, color: 0x1e7a57 }
    : { title: `⚠️ ลูกค้าขอรหัส ${o.app} แต่ยังไม่พบ`, description: `อีเมล: ${o.account}\nยังไม่มีอีเมลรหัสเข้ามาใน 15 นาทีล่าสุด`, color: 0xf5821f });
}
