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

export async function usedCount(accountId: string, who: string, period: Period): Promise<number | null> {
  const { count, error } = await admin().from('otp_uses').select('id', { count: 'exact', head: true })
    .eq('account_id', accountId).eq('who', who).gte('used_at', periodStart(period).toISOString());
  return error ? null : count ?? 0;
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
  if (used >= cred.limit) return { hits: [], quota, full: true };
  await db.from('otp_uses').upsert({ tenant_id: tenantId, account_id: cred.accountId, who: cred.who, mail_key: key },
    { onConflict: 'account_id,who,mail_key', ignoreDuplicates: true });
  // ไม่ลบประวัติเก่า — แบบ "ล็อกจนกว่าแอดมินเพิ่มให้" นับจากประวัติทั้งหมด (ลบแล้วจะปลดล็อกเอง)
  return { hits: [top], quota: { ...quota, used: used + 1 } };
}

/**
 * ปุ่ม "รีรหัส OTP": หลังได้รหัสไปแล้ว ขอรหัสใหม่ได้อีก 1 ครั้งภายใน RETRY_MIN นาที โดยไม่นับโควตา
 * (เช่น รหัสแรกหมดอายุ / ลูกค้ากดขอซ้ำจากแอป) · บันทึกใน otp_uses ด้วย who = "<who>:retry" (ไม่ถูกนับใน usedCount)
 */
export const RETRY_MIN = 5;
export async function applyRetry(tenantId: string, cred: Cred, hits: OtpHit[]): Promise<{ hits: OtpHit[]; error?: string; waiting?: boolean }> {
  const db = admin();
  const { data: last } = await db.from('otp_uses').select('mail_key, used_at').eq('account_id', cred.accountId).eq('who', cred.who)
    .order('used_at', { ascending: false }).limit(1).maybeSingle();
  if (!last || Date.now() - new Date(last.used_at as string).getTime() > RETRY_MIN * 60_000) {
    return { hits: [], error: `รีรหัส OTP ได้ภายใน ${RETRY_MIN} นาทีหลังได้รหัสเท่านั้น — กรุณาติดต่อแอดมินร้านค่ะ` };
  }
  const { count } = await db.from('otp_uses').select('id', { count: 'exact', head: true })
    .eq('account_id', cred.accountId).eq('who', `${cred.who}:retry`).gte('used_at', last.used_at as string);
  if ((count ?? 0) > 0) return { hits: [], error: 'รีรหัส OTP ได้แค่ 1 ครั้ง — ใช้ไปแล้ว กรุณาติดต่อแอดมินร้านค่ะ' };
  const top = hits[0];
  if (!top || keyOf(top) === last.mail_key) return { hits: [], waiting: true };   // ยังไม่มีรหัสใหม่ → ยังไม่ใช้สิทธิ์รี
  await db.from('otp_uses').upsert({ tenant_id: tenantId, account_id: cred.accountId, who: `${cred.who}:retry`, mail_key: keyOf(top) },
    { onConflict: 'account_id,who,mail_key', ignoreDuplicates: true });
  return { hits: [top] };
}

export function quotaFullMsg(q: Quota): string {
  if (q.period === 'total') return `🔒 รหัสนี้รับ OTP ครบ ${q.limit} ครั้งแล้ว — กรุณาติดต่อแอดมินร้านเพื่อขอเพิ่มสิทธิ์รับรหัสค่ะ`;
  return `🔒 รหัสนี้รับ OTP ครบ ${q.limit} ครั้งของ${PERIOD_LABEL[q.period]}แล้ว (เริ่มนับใหม่${q.period === 'day' ? 'เที่ยงคืน' : 'วันที่ 1 ของเดือนหน้า'}) — หากต้องการเพิ่ม กรุณาติดต่อแอดมินร้านค่ะ`;
}
