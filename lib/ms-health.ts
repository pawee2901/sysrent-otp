import 'server-only';
import { admin } from '@/lib/supabase';
import { GraphAuthError, graphAccess, markGraphBox, tenantMsApp } from '@/lib/msgraph';
import { postDiscord } from '@/lib/notify';
import { pushShop } from '@/lib/push';

export type HealthResult = { total: number; ok: number; broken: { email: string; error: string }[]; noApp?: boolean };

/** ทำทีละ n งาน (ไม่ยิง Microsoft พร้อมกันทีเดียวหลายสิบกล่อง) */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { for (let x = q.shift(); x !== undefined; x = q.shift()) await fn(x); }));
}

/**
 * ตรวจ + ต่ออายุสิทธิ์ทุกกล่อง Hotmail ของร้าน (ขอ token ใหม่อย่างเดียว ไม่อ่านอีเมล)
 * ใช้ได้ → สิทธิ์ถูกต่ออายุไปอีก 90 วัน · ไม่ได้ → ติดป้าย "ต้องเชื่อมใหม่" ในหลังบ้าน
 */
export async function checkTenantGraph(tenantId: string): Promise<HealthResult> {
  const { data: boxes } = await admin().from('otp_mailboxes').select('id, email, refresh_enc')
    .eq('tenant_id', tenantId).eq('provider', 'graph').eq('active', true);
  const list = (boxes ?? []).filter((b) => b.refresh_enc) as { id: string; email: string; refresh_enc: string }[];
  const res: HealthResult = { total: list.length, ok: 0, broken: [] };
  if (!list.length) return res;
  const app = await tenantMsApp(tenantId);
  if (!app) return { ...res, noApp: true };
  await pool(list, 4, async (b) => {
    try {
      if (!(await graphAccess(b, app, true))) throw new Error('Microsoft ไม่ให้สิทธิ์');
      await markGraphBox(b.id, true);
      res.ok++;
    } catch (e) {
      const msg = (e as Error).message;
      if (!(e instanceof GraphAuthError)) { res.ok++; return; }   // Microsoft ช้า/ขอถี่ชั่วคราว ≠ ต้องเชื่อมใหม่
      await markGraphBox(b.id, false, msg);
      res.broken.push({ email: b.email, error: msg });
    }
  });
  return res;
}

/** รอบรายวัน: ทุกร้านที่มีกล่อง Hotmail → ต่ออายุ + แจ้ง Discord ร้านถ้ามีกล่องต้องเชื่อมใหม่ */
export async function checkAllTenants(): Promise<{ tenants: number; ok: number; broken: number }> {
  const db = admin();
  const { data } = await db.from('otp_mailboxes').select('tenant_id').eq('provider', 'graph').eq('active', true);
  const ids = [...new Set((data ?? []).map((r) => r.tenant_id as string))];
  let ok = 0, broken = 0;
  for (const id of ids) {
    const r = await checkTenantGraph(id);
    ok += r.ok; broken += r.broken.length;
    if (!r.broken.length) continue;
    await pushShop(id, { title: `⚠️ กล่อง Hotmail ต้องเชื่อมใหม่ ${r.broken.length} กล่อง`, body: r.broken.slice(0, 5).map((b) => b.email).join(', ') + ' — แตะเพื่อเชื่อมใหม่', tag: 'ms-health' }).catch(() => 0);
    const { data: t } = await db.from('otp_tenants').select('slug, notify_discord').eq('id', id).maybeSingle();
    if (!t?.notify_discord) continue;
    const list = r.broken.slice(0, 25).map((b) => `• ${b.email}`).join('\n') + (r.broken.length > 25 ? `\n… และอีก ${r.broken.length - 25} กล่อง` : '');
    await postDiscord(t.notify_discord as string, {
      title: `⚠️ กล่อง Hotmail ต้องเชื่อมใหม่ ${r.broken.length} กล่อง`,
      description: `${list}\n\nเข้าหลังบ้าน → แท็บอีเมล → กดตัวกรอง "ต้องเชื่อมใหม่" แล้วกด "เชื่อมใหม่" ทีละกล่อง (ระบบกรอกอีเมลให้ ใส่แค่รหัสผ่าน)`,
      color: 0xf5821f,
    });
  }
  return { tenants: ids.length, ok, broken };
}
