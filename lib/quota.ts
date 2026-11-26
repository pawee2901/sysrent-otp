import { createHash } from 'node:crypto';
import { admin } from '@/lib/supabase';
import type { OtpHit } from '@/lib/imap';

/**
 * จำกัดจำนวนรหัสต่อคน (รหัสหลักของอีเมล หรือรหัสแยกจอ) — ตาราง otp_uses (0043)
 * นับ "รหัสใหม่" ที่ลูกค้าได้รับ · ครบแล้วล็อกการกดค้นหา (app/api/otp) — ยังไม่ครบ กดซ้ำเจอฉบับเดิมไม่นับเพิ่ม
 */
export type Period = 'day' | 'month' | 'total';   // total = ล็อกจนกว่าแอดมินเพิ่มให้ (ไม่รีเซ็ตเอง · 0047)
export type Cred = { accountId: string; who: string; limit: number; period: Period; label: string };
export type Quota = { used: number; limit: number; period: Period };

export const periodOf = (v: unknown): Period => (v === 'month' || v === 'total' ? v : 'day');
export const PERIOD_LABEL: Record<Period, string> = { day: 'วันนี้', month: 'เดือนนี้', total: 'ทั้งหมด' };

/** เวลาเริ่มรอบ (เที่ยงคืนวันนี้ / วันที่ 1 ของเดือน ตามเวลาไทย) */
export function periodStart(period: Period, now = new Date()): Date {
  if (period === 'total') return new Date(0);
  const th = new Date(now.getTime() + 7 * 3_600_000);
  const d = Date.UTC(th.getUTCFullYear(), th.getUTCMonth(), period === 'month' ? 1 : th.getUTCDate());
  return new Date(d - 7 * 3_600_000);
}

const keyOf = (h: OtpHit) => createHash('sha256').update(`${h.date}|${h.subject}|${h.code ?? h.link ?? ''}`).digest('hex').slice(0, 32);

/**
 * "รี OTP" ที่แอดมินกดให้ = สิทธิ์ต่อครั้ง (ไม่หมดตอนเที่ยงคืน/ต้นเดือน ใช้เมื่อไหร่ก็ได้)
 *   <who>:grant    = แอดมินกดให้ 1 สิทธิ์
 *   <who>:grantuse = ลูกค้าใช้สิทธิ์รี 1 ครั้ง (ตอนได้รหัสเกินจำนวนที่ตั้งไว้) — รหัสนี้ไม่นับในจำนวนปกติของรอบ
 */
const countWho = async (accountId: string, w: string, since?: string) => {
  let q = admin().from('otp_uses').select('id', { count: 'exact', head: true }).eq('account_id', accountId).eq('who', w);
  if (since) q = q.gte('used_at', since);
  const { count, error } = await q;
  return error ? null : count ?? 0;
};

/** จำนวนรหัสที่ใช้ไปในรอบนี้ (ไม่รวมรหัสที่ได้จากสิทธิ์รี) */
export async function usedCount(accountId: string, who: string, period: Period): Promise<number | null> {
  const since = periodStart(period).toISOString();
  const [used, viaGrant] = await Promise.all([countWho(accountId, who, since), countWho(accountId, `${who}:grantuse`, since)]);
  return used === null ? null : Math.max(0, used - (viaGrant ?? 0));
}

/** สิทธิ์ "รี OTP" ที่ยังไม่ได้ใช้ */
export async function grantsLeft(accountId: string, who: string): Promise<number> {
  const [g, u] = await Promise.all([countWho(accountId, `${who}:grant`), countWho(accountId, `${who}:grantuse`)]);
  return Math.max(0, (g ?? 0) - (u ?? 0));
}

/** แอดมินกด "รี OTP": ให้รหัสนี้ขอ OTP ได้อีก 1 ครั้ง (ต่อครั้ง ไม่หมดอายุ · ไม่เปลี่ยนจำนวนที่ตั้งไว้) */
export async function grantRetry(tenantId: string, accountId: string, who: string) {
  return admin().from('otp_uses').insert({ tenant_id: tenantId, account_id: accountId, who: `${who}:grant`, mail_key: `grant:${Date.now()}` });
}

/**
 * ใช้โควตากับผลค้นหา: ส่งกลับเฉพาะฉบับล่าสุด (1 ครั้ง = 1 รหัส)
 * ฉบับนี้เคยได้ไปแล้ว → ไม่นับ · ครบโควตา → full · ยังไม่รัน 0043 → ไม่จำกัด
 */
export async function applyQuota(tenantId: string, cred: Cred, hits: OtpHit[], poll = false): Promise<{ hits: OtpHit[]; quota?: Quota; full?: boolean }> {
  if (!cred.limit || !hits.length) return { hits };
  const top = hits[0];
  const key = keyOf(top);
  const db = admin();
  const { data: seen, error } = await db.from('otp_uses').select('id').eq('account_id', cred.accountId).eq('who', cred.who).eq('mail_key', key).maybeSingle();
  if (error) return { hits };
  const used = (await usedCount(cred.accountId, cred.who, cred.period)) ?? 0;
  const quota = { used, limit: cred.limit, period: cred.period };
  if (seen) return { hits: [top], quota };
  if (poll) return { hits: [], quota };   // ค้นซ้ำอัตโนมัติไม่ให้รหัสใหม่ (ไม่นับโควตา) — ต้องกดค้นหาเอง
  const viaGrant = used >= cred.limit;
  if (viaGrant && (await grantsLeft(cred.accountId, cred.who)) <= 0) return { hits: [], quota, full: true };
  await db.from('otp_uses').upsert({ tenant_id: tenantId, account_id: cred.accountId, who: cred.who, mail_key: key },
    { onConflict: 'account_id,who,mail_key', ignoreDuplicates: true });
  if (viaGrant) {   // ครบจำนวนแล้ว แต่มีสิทธิ์รีที่แอดมินให้ → ใช้สิทธิ์ 1 ครั้ง
    await db.from('otp_uses').insert({ tenant_id: tenantId, account_id: cred.accountId, who: `${cred.who}:grantuse`, mail_key: key });
    return { hits: [top], quota };
  }
  // ไม่ลบประวัติเก่า — แบบ "ล็อกจนกว่าแอดมินเพิ่มให้" นับจากประวัติทั้งหมด (ลบแล้วจะปลดล็อกเอง)
  return { hits: [top], quota: { ...quota, used: used + 1 } };
}

export function quotaFullMsg(q: Quota): string {
  if (q.period === 'total') return `🔒 รหัสนี้รับ OTP ครบ ${q.limit} ครั้งแล้ว — กรุณาติดต่อแอดมินร้านเพื่อขอเพิ่มสิทธิ์รับรหัสค่ะ`;
  return `🔒 รหัสนี้รับ OTP ครบ ${q.limit} ครั้งของ${PERIOD_LABEL[q.period]}แล้ว (เริ่มนับใหม่${q.period === 'day' ? 'เที่ยงคืน' : 'วันที่ 1 ของเดือนหน้า'}) — หากต้องการเพิ่ม กรุณาติดต่อแอดมินร้านค่ะ`;
}
