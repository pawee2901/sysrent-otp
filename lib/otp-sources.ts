import 'server-only';

/**
 * แหล่งอีเมลจาก API ภายนอก (ยกมาจาก get_otp.php เดิม)
 * - Maily.space: อ่านกล่องเมลโดเมน Maily (@lico.moe / @rdcw.plus / @gooddaymail.com) ด้วย Bearer token ของร้าน
 * - Cloud Run (RDCW): ถามด้วยอีเมลลูกค้า + รหัสแอป (NF, DN, GPT ...) ได้อีเมลล่าสุดกลับมา
 */

export type SourceMail = { subject: string; from: string; date: Date; text: string; html: string; to: string[] };

export const MAILY_DOMAINS = ['lico.moe', 'rdcw.plus', 'gooddaymail.com'];
export const isMailyEmail = (email: string) => MAILY_DOMAINS.includes(email.split('@')[1]?.toLowerCase() ?? '');

const MAILY_API = 'https://api.maily.space/mail/public/mails';
const TIMEOUT_MS = 6_000;

type MailyMail = { id?: string; from?: string; to?: string; subject?: string; html?: string; text?: string; createdAt?: string; timestamp?: string };

async function getJson<T>(url: string, headers: Record<string, string> = {}): Promise<T | null> {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

/**
 * อีเมลล่าสุดของกล่อง Maily (ลองทีละ token จนกว่าจะมีตัวที่ใช้ได้)
 * account = อีเมลที่ลูกค้ากรอก ใช้ตัดสินว่าเมลที่ส่งต่อ (forward) เข้ากล่องกลางเป็นของลูกค้าคนนี้หรือไม่
 */
export async function mailyRecent(boxEmail: string, tokens: string[], account: string, since: Date, size = 15): Promise<SourceMail[]> {
  const [name, domain] = boxEmail.toLowerCase().split('@');
  if (!name || !domain || tokens.length === 0) return [];
  const q = new URLSearchParams({ size: String(size), page: '1', accountName: name, domainId: domain.replace(/\./g, '') });

  let mails: MailyMail[] | null = null;
  let token = '';
  for (const t of tokens) {
    const j = await getJson<{ data?: { mails?: MailyMail[] } }>(`${MAILY_API}?${q}`, { Authorization: `Bearer ${t}` });
    if (j?.data?.mails) { mails = j.data.mails; token = t; break; }
  }
  if (!mails) return [];

  const detailQ = new URLSearchParams({ accountName: name, domainId: domain.replace(/\./g, '') });
  const recent = mails.filter((m) => new Date(m.createdAt ?? m.timestamp ?? 0).getTime() >= since.getTime());
  return Promise.all(recent.map(async (m) => {
    let html = m.html ?? '';
    let text = m.text ?? '';
    // รายการบางฉบับไม่มีเนื้อหา → ขอรายละเอียดเพิ่ม
    if (!html && !text && m.id) {
      const d = await getJson<{ data?: { html?: string; text?: string } }>(`${MAILY_API}/${encodeURIComponent(m.id)}?${detailQ}`, { Authorization: `Bearer ${token}` });
      html = d?.data?.html ?? '';
      text = d?.data?.text ?? '';
    }
    const to: string[] = [...((m.to ?? '').toLowerCase().match(/[^\s<>,;"']+@[^\s<>,;"']+/g) ?? [])];
    // กล่องกลางที่รับเมล forward: ถ้าเนื้อหาเอ่ยถึงอีเมลลูกค้า ถือว่าเป็นของลูกค้าคนนี้ (แบบเดียวกับระบบเดิม)
    if (account && `${m.subject ?? ''} ${text} ${html}`.toLowerCase().includes(account)) to.push(account);
    return { subject: m.subject ?? '', from: m.from ?? '', date: new Date(m.createdAt ?? m.timestamp ?? 0), text, html, to };
  }));
}

/** รหัสแอปที่ Cloud Run (RDCW) ใช้ — ใช้ code ที่ร้านตั้งไว้ก่อน ถ้าไม่มีให้เดาจากชื่อ (แบบ get_app_code เดิม) */
export function cloudRunAppCode(code: string | null | undefined, name: string): string {
  if (code?.trim()) return code.trim().toUpperCase();
  const n = name.toLowerCase();
  if (n.includes('netflix')) return 'NF';
  if (n.includes('disney')) return 'DN';
  if (n.includes('true')) return 'TM';
  if (n.includes('prime') || n.includes('amazon')) return 'PR';
  return 'GPT';
}

/** อนุญาตเฉพาะ https://*.run.app (กันร้านใส่ URL ภายในเครือข่ายให้เซิร์ฟเวอร์ไปเรียก — SSRF) */
export function cloudRunUrlOk(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' && /(^|\.)run\.app$/i.test(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** วันที่แบบ "02/06/2026 06:17" (UTC) ของ Cloud Run */
function parseCloudRunDate(s: string | undefined): Date {
  const m = (s ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/);
  return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5])) : new Date(s ?? 0);
}

export async function cloudRunRecent(url: string, account: string, appCode: string): Promise<SourceMail[]> {
  if (!cloudRunUrlOk(url)) return [];
  const u = new URL(url.trim());
  u.searchParams.set('senderEmail', account);
  u.searchParams.set('appCode', appCode);
  const j = await getJson<{ emails?: { html?: string; subject?: string; sender?: string; date?: string }[] }>(u.toString());
  return (j?.emails ?? []).map((m) => ({
    subject: m.subject ?? '', from: m.sender ?? '', date: parseCloudRunDate(m.date), text: '', html: m.html ?? '', to: [account],
  }));
}
