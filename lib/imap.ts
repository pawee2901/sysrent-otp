import 'server-only';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { admin } from '@/lib/supabase';
import { decryptSecret } from '@/lib/crypto';
import { extractOtp } from '@/lib/otp-extract';
import { graphRecent, tenantMsApp } from '@/lib/msgraph';
import { cloudRunRecent, cloudRunUrlOk, isMailyEmail, mailyRecent } from '@/lib/otp-sources';

export type OtpHit = {
  code: string | null; link: string | null;
  from: string; subject: string; date: string; mailbox: string; preview: string; html: string;
  blocked?: boolean;
};

const MAX_AGE_MS = 15 * 60_000;   // อ่านเฉพาะอีเมลที่เข้ามาภายใน 15 นาที
const SCAN_RECENT = 10;           // ดูอีเมลล่าสุดกี่ฉบับต่อกล่อง
const RETURN_MAX = 6;             // ส่งคืนสูงสุดกี่ฉบับ

type Box = { id: string; email: string; host: string; port: number | null; pass_enc: string | null; provider: string | null; refresh_enc: string | null };
type Mail = { subject: string; from: string; date: Date; text: string; html: string; to: string[] };

/**
 * ดึงรายการอีเมล OTP ล่าสุดของบริการ (ตาม keywords) จากทุกช่องทางของร้านพร้อมกัน
 * - กล่อง IMAP (Gmail App Password), Hotmail/Outlook ผ่าน Microsoft Graph, กล่อง Maily.space (ใช้ token ในหน้า API)
 * - Cloud Run (RDCW) ตาม URL ที่ร้านใส่ในหน้า API (ถามด้วยอีเมลลูกค้า + รหัสแอป)
 * - กรองด้วย account (ผู้รับต้องตรงกับอีเมลที่ลูกค้ากรอก — ยกเว้นกล่องที่เป็นอีเมลเดียวกับบัญชี) + keywords ของบริการ
 * - digits: ความยาวรหัสที่ให้หาก่อน (เช่น [4] สำหรับ Netflix ปุ่ม "4")
 */
export async function fetchOtps(opts: {
  tenantId: string; account: string; keywords: string; digits?: number[]; appCode?: string;
}): Promise<OtpHit[]> {
  const db = admin();
  let { data: boxes, error } = await db
    .from('otp_mailboxes')
    .select('id, email, host, port, pass_enc, provider, refresh_enc')
    .eq('tenant_id', opts.tenantId).eq('active', true);
  if (error) {
    // ฐานข้อมูลยังไม่ได้รัน 0006 → ใช้คอลัมน์เดิม
    ({ data: boxes } = await db.from('otp_mailboxes').select('id, email, host, port, pass_enc')
      .eq('tenant_id', opts.tenantId).eq('active', true) as unknown as { data: Box[] | null });
  }
  const { data: apis } = await db.from('otp_api_providers').select('type, token').eq('tenant_id', opts.tenantId);
  const mailyTokens = (apis ?? []).filter((p) => (p.type ?? 'maily') === 'maily' && p.token).map((p) => String(p.token).trim());
  const cloudUrls = (apis ?? []).filter((p) => p.type === 'cloud_run' && cloudRunUrlOk(String(p.token))).map((p) => String(p.token).trim());

  const all = (boxes ?? []) as Box[];
  const account = opts.account.trim().toLowerCase();
  // กล่องที่เป็นอีเมลเดียวกับบัญชีลูกค้า → อ่านกล่องนั้นอย่างเดียว (เร็วและแม่นที่สุด)
  const own = all.filter((b) => b.email.toLowerCase() === account);
  const list = own.length ? own : [...all];
  // อีเมลโดเมน Maily ที่ร้านไม่ได้เพิ่มเป็นกล่อง แต่มี token → อ่านกล่องนั้นตรง ๆ ได้
  if (!own.length && isMailyEmail(account) && mailyTokens.length) {
    list.push({ id: '', email: account, host: 'api.maily.space', port: 443, pass_enc: null, provider: 'maily', refresh_enc: null });
  }
  // Cloud Run ใช้กับอีเมลที่ร้านอ่านเองไม่ได้ (ไม่ใช่ Gmail / Maily / กล่องที่เพิ่มไว้แล้ว) แบบเดียวกับระบบเดิม
  const useCloud = cloudUrls.length > 0 && !account.endsWith('@gmail.com') && !isMailyEmail(account) && own.length === 0;
  if (list.length === 0 && !useCloud) return [];

  const kws = opts.keywords.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const since = new Date(Date.now() - MAX_AGE_MS);
  const hits: OtpHit[] = [];
  const ms = list.some((b) => b.provider === 'graph') ? await tenantMsApp(opts.tenantId) : null;

  const consider = (box: Pick<Box, 'email'>, mail: Mail) => {
    if (mail.date.getTime() < since.getTime()) return;
    const isOwn = box.email.toLowerCase() === account;
    if (account && !isOwn && !mail.to.some((t) => t.includes(account))) return;
    const from = mail.from.toLowerCase();
    if (kws.length && !kws.some((k) => from.includes(k) || mail.subject.toLowerCase().includes(k))) return;
    const ex = extractOtp(mail.subject, mail.text, mail.html, { digits: opts.digits });
    if (!ex.code && !ex.link) return;
    const text = mail.text || plain(mail.html);
    hits.push({
      ...ex, from, subject: mail.subject, date: mail.date.toISOString(), mailbox: box.email,
      preview: text.replace(/\s+/g, ' ').trim().slice(0, 500),
      html: mail.html || `<pre style="font-family:system-ui;white-space:pre-wrap;padding:16px">${esc(text)}</pre>`,
    });
  };

  const jobs: Promise<void>[] = list.map(async (box) => {
    try {
      if (box.provider === 'graph') {
        if (!ms || !box.refresh_enc) return;
        const msgs = await graphRecent({ id: box.id, email: box.email, refresh_enc: box.refresh_enc }, ms, SCAN_RECENT);
        for (const m of msgs) consider(box, { ...m, text: '' });
        return;
      }
      if (box.provider === 'maily') {
        for (const m of await mailyRecent(box.email, mailyTokens, account, since)) consider(box, m);
        return;
      }
      if (!box.pass_enc) return;
      await scanImap(box, since, (m) => consider(box, m));
    } catch (e) {
      console.error('[mail] box failed', box.email, (e as Error).message);
    }
  });
  if (useCloud) {
    jobs.push(...cloudUrls.map(async (url) => {
      try {
        for (const m of await cloudRunRecent(url, account, opts.appCode ?? 'GPT')) consider({ email: account }, m);
      } catch (e) {
        console.error('[mail] cloud run failed', (e as Error).message);
      }
    }));
  }
  await Promise.all(jobs);

  hits.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return hits.slice(0, RETURN_MAX);
}

async function scanImap(box: Box, since: Date, onMail: (m: Mail) => void) {
  let client: ImapFlow | null = null;
  try {
    client = new ImapFlow({
      host: box.host, port: box.port ?? 993, secure: true,
      auth: { user: box.email, pass: decryptSecret(box.pass_enc!) },
      logger: false, socketTimeout: 15_000,
    });
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ since }, { uid: true });
      const pick = ((uids || []) as number[]).slice(-SCAN_RECENT).reverse();
      for (const uid of pick) {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        const mail = await simpleParser(msg.source as Buffer);
        onMail({
          subject: mail.subject ?? '', from: mail.from?.text ?? '', date: mail.date ?? new Date(0),
          text: mail.text ?? '', html: (mail.html || '') as string,
          to: toList(mail).map((s) => s.toLowerCase()),
        });
      }
    } finally {
      lock.release();
    }
  } finally {
    try { await client?.logout(); } catch { /* ignore */ }
  }
}

function toList(mail: { to?: unknown; cc?: unknown }): string[] {
  const out: string[] = [];
  for (const f of [mail.to, mail.cc]) {
    for (const g of Array.isArray(f) ? f : [f]) {
      const addr = g as { value?: { address?: string }[] } | undefined;
      for (const v of addr?.value ?? []) if (v.address) out.push(v.address);
    }
  }
  return out;
}

export function plain(html: string): string {
  return html.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
}
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
