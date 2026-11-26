import 'server-only';
import webpush from 'web-push';
import { admin } from '@/lib/supabase';
import { pwaIcon } from '@/lib/pwa';

/**
 * แจ้งเตือนเข้าเครื่องแอดมินร้าน (Web Push) — แอปหลังบ้านที่ติดตั้งลงมือถือ/คอม (public/sw.js)
 * ตั้งใน .env: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (npx web-push generate-vapid-keys) · VAPID_SUBJECT (mailto: หรือ https:)
 * ไม่ตั้ง หรือยังไม่รัน 0010 = ไม่ส่ง (ไม่พัง)
 */
export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY?.trim() || '';

let ready: boolean | null = null;
function setup(): boolean {
  if (ready !== null) return ready;
  const pub = vapidPublicKey(), priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return (ready = false);
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || 'https://sysrent.shop', pub, priv);
    return (ready = true);
  } catch (e) {
    console.error('[push] bad VAPID keys', (e as Error).message);
    return (ready = false);
  }
}
export const pushReady = () => setup();

export type PushMsg = { title: string; body: string; url?: string; tag?: string };

/** ส่งหาทุกเครื่องที่เปิดแจ้งเตือนของร้าน · เครื่องที่ยกเลิกแล้ว (404/410) ลบทิ้ง · คืนจำนวนที่ส่งสำเร็จ */
export async function pushShop(tenantId: string, m: PushMsg): Promise<number> {
  if (!setup()) return 0;
  const db = admin();
  const { data, error } = await db.from('otp_push_subs').select('id, endpoint, p256dh, auth').eq('tenant_id', tenantId);
  if (error || !data?.length) return 0;
  const { data: t } = await db.from('otp_tenants').select('logo_path').eq('id', tenantId).maybeSingle();
  const payload = JSON.stringify({ title: m.title.slice(0, 120), body: m.body.slice(0, 400), url: m.url ?? '/manage', tag: m.tag, icon: pwaIcon(t?.logo_path as string | null, 192) });
  let sent = 0;
  const dead: string[] = [];
  await Promise.all(data.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } }, payload, { TTL: 6 * 3600, timeout: 8_000 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) dead.push(s.id as string);
      else console.error('[push] send failed', code ?? (e as Error).message);
    }
  }));
  if (dead.length) await db.from('otp_push_subs').delete().in('id', dead).then(() => {}, () => {});
  return sent;
}
