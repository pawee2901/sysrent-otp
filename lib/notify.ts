import 'server-only';
import { admin } from '@/lib/supabase';
import { pushShop } from '@/lib/push';

/** ลิงก์ Webhook ของ Discord ที่รับได้ (กันร้านใส่ URL อื่นให้เซิร์ฟเวอร์ไปเรียก) */
export const DISCORD_WEBHOOK_RE = /^https:\/\/(?:ptb\.|canary\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;

export async function postDiscord(webhook: string, embed: { title: string; description: string; color?: number }): Promise<boolean> {
  if (!DISCORD_WEBHOOK_RE.test(webhook)) return false;
  const body = JSON.stringify({ username: 'SysRent OTP', embeds: [{ ...embed, timestamp: new Date().toISOString() }], allowed_mentions: { parse: [] } });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5_000), body });
      if (r.ok) return true;
      // ส่งถี่เกิน (429) → รอตามที่ Discord บอก (ไม่เกิน 5 วินาที) แล้วลองอีกครั้ง
      const wait = Number((await r.json().catch(() => ({})) as { retry_after?: number }).retry_after ?? r.headers.get('retry-after') ?? 0);
      console.error(`[discord] HTTP ${r.status}${r.status === 429 ? ` retry_after=${wait}s` : ''}`);
      if (r.status !== 429 || attempt === 1 || wait > 5) return false;
      await new Promise((ok) => setTimeout(ok, Math.max(wait, 0.5) * 1000));
    } catch (e) {
      console.error('[discord] send failed', (e as Error).message);
      return false;
    }
  }
  return false;
}

/**
 * กันแจ้งซ้ำ (หน้าเว็บค้นหาซ้ำทุก 5 วินาที — แจ้งทุกครั้ง Discord จะบล็อก webhook ชั่วคราวจนแจ้งเตือนจริงหาย)
 * - "ยังไม่พบ" / error ของอีเมลเดียวกัน: 1 ครั้งต่อ 10 นาที
 * - "พบรหัส": แจ้งเฉพาะตอนมีอีเมลรหัสฉบับใหม่ (latest = เวลาของฉบับล่าสุด)
 */
const recent = new Map<string, number>();
const QUIET_MS = 10 * 60_000;

/** แจ้งเตือนร้านเมื่อมีลูกค้าขอรหัส OTP (ไม่ส่งตัวรหัสออกไป) — ไม่มี webhook = ข้าม */
export async function notifyShopOtp(tenantId: string, o: {
  app: string; account: string; found: number; error?: string; latest?: string;
  device?: string; stats?: () => Promise<{ today: number; total: number }>; // นับเฉพาะตอนจะส่งจริง (ผ่านตัวกันซ้ำแล้ว)
}) {
  if (o.found === 0) {
    const key = `${tenantId}|${o.account}|${o.error ? 'err' : 'none'}`;
    if (Date.now() - (recent.get(key) ?? 0) < QUIET_MS) return;
    recent.set(key, Date.now());
  } else {
    const key = `${tenantId}|${o.account}|found|${o.latest ?? ''}`;
    if (recent.has(key)) return;
    recent.set(key, Date.now());
  }
  if (recent.size > 5000) recent.clear();
  const { data } = await admin().from('otp_tenants').select('notify_discord').eq('id', tenantId).maybeSingle();
  const webhook = data?.notify_discord as string | null | undefined;
  const s = webhook ? await o.stats?.().catch(() => null) : null;
  const extra = [
    s ? `ค้นหาอีเมลนี้: วันนี้ ${s.today} ครั้ง · ทั้งหมด ${s.total} ครั้ง` : '',
    o.device ? `อุปกรณ์: ${o.device}` : '',
  ].filter(Boolean).map((l) => `
${l}`).join('');
  const msg = o.error
    ? { title: `❌ อ่านกล่องอีเมลไม่ได้ (${o.app})`, description: `อีเมล: ${o.account}
${o.error}`, color: 0xc92a2a }
    : o.found > 0
      ? { title: `✅ ลูกค้าขอรหัส ${o.app}`, description: `อีเมล: ${o.account}
พบรหัส ${o.found} รายการ`, color: 0x1e7a57 }
      : { title: `⚠️ ลูกค้าขอรหัส ${o.app} แต่ยังไม่พบ`, description: `อีเมล: ${o.account}
ยังไม่มีอีเมลรหัสเข้ามาใน 15 นาทีล่าสุด`, color: 0xf5821f };
  // แอปหลังบ้านในเครื่อง (Web Push) + Discord (ถ้าตั้งไว้)
  await Promise.all([
    pushShop(tenantId, { title: msg.title, body: o.error ? `${o.account} — อ่านกล่องอีเมลไม่ได้ เข้าหลังบ้านเพื่อแก้ไข` : msg.description.replace(/\s*\n\s*/g, ' · '), tag: o.error ? 'mailbox' : undefined }).catch(() => 0),
    webhook ? postDiscord(webhook, { ...msg, description: msg.description + extra }) : null,
  ]);
}
