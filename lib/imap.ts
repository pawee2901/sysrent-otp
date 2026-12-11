import 'server-only';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { admin } from '@/lib/supabase';
import { decryptSecret } from '@/lib/crypto';
import { extractOtp, stripHtml } from '@/lib/otp-extract';
import { GraphAuthError, graphRecent, markGraphBox, tenantMsApp } from '@/lib/msgraph';
import { filterAllows, type MailFilter } from '@/lib/otp-filters';
import { cleanToken, cloudRunRecent, cloudRunUrlOk, isMailyEmail, mailyRecent } from '@/lib/otp-sources';
import { deserializeTotp, totpHtml, totpNow } from '@/lib/totp';

/** อ่านกล่องอีเมลไม่ได้ (รหัสผ่าน/การเชื่อมต่อ Microsoft หมดอายุ ฯลฯ) */
export class MailboxError extends Error {
  constructor(public kind: 'graph' | 'imap' | 'maily' | 'totp', public mailbox: string, detail: string) { super(detail); }
}

/** กล่อง provider 'totp' (บัญชีที่มีแค่คีย์ 2 ชั้น ไม่มีรหัสเข้ากล่องเมล) → รหัส Authenticator ของตอนนี้ · คีย์ใช้ไม่ได้ → MailboxError */
function totpHit(box: Pick<Box, 'email' | 'pass_enc'>): OtpHit {
  let cfg = null;
  try { cfg = box.pass_enc ? deserializeTotp(decryptSecret(box.pass_enc)) : null; } catch { cfg = null; }
  if (!cfg) throw new MailboxError('totp', box.email, 'คีย์รหัส 2 ชั้นใช้ไม่ได้ (ถอดรหัสไม่ได้ / ยังไม่ได้ใส่)');
  const t = totpNow(cfg);
  return {
    code: t.code, link: null, from: 'Authenticator', subject: 'รหัสยืนยัน 2 ชั้น (Authenticator)',
    date: t.start.toISOString(), mailbox: box.email,
    preview: `รหัสยืนยัน 2 ชั้น ${t.code} ใช้ได้อีกประมาณ ${t.left} วินาที`,
    html: totpHtml(t.code, t.left, cfg.period, t.expires),
  };
}

export type OtpHit = {
  code: string | null; link: string | null;
  from: string; subject: string; date: string; mailbox: string; preview: string; html: string;
  blocked?: boolean;
};

const MAX_AGE_MS = 15 * 60_000;   // อ่านเฉพาะอีเมลที่เข้ามาภายใน 15 นาที
const SCAN_RECENT = 10;           // ดูอีเมลล่าสุดกี่ฉบับต่อกล่อง
const RETURN_MAX = 6;             // ส่งคืนสูงสุดกี่ฉบับ

type Box = { id: string; email: string; host: string; port: number | null; pass_enc: string | null; provider: string | null; refresh_enc: string | null; active?: boolean };
type Mail = { subject: string; from: string; date: Date; text: string; html: string; to: string[] };

export type InboxMail = { from: string; subject: string; date: string; to: string[]; code: string | null; html: string };

/**
 * กล่องข้อความของอีเมลร้าน (หลังบ้าน): เมลล่าสุดทั้งหมดของกล่องนี้ ไม่กรองแอป/ผู้รับ — ให้แอดมินเปิดดูเหมือนกล่องอีเมล
 * อ่านไม่ได้ → MailboxError
 */
export async function boxInbox(tenantId: string, boxId: string, max = 15, days = 3): Promise<InboxMail[]> {
  const db = admin();
  const { data: b } = await db.from('otp_mailboxes').select('id, email, host, port, pass_enc, provider, refresh_enc').eq('id', boxId).eq('tenant_id', tenantId).maybeSingle();
  const box = b as Box | null;
  if (!box) return [];
  // รหัส 2 ชั้น: ไม่มีกล่องเมลจริง → แสดงรหัสตอนนี้ ให้แอดมินเทียบกับแอป Authenticator
  if (box.provider === 'totp') {
    const h = totpHit(box);
    return [{ from: h.from, subject: h.subject, date: h.date, to: [box.email], code: h.code, html: h.html }];
  }
  const since = new Date(Date.now() - days * 86_400_000);
  const out: Mail[] = [];
  try {
    if (box.provider === 'graph') {
      const ms = await tenantMsApp(tenantId);
      if (!ms || !box.refresh_enc) throw new Error('ยังไม่ได้เชื่อมต่อ Microsoft');
      for (const m of await graphRecent({ id: box.id, email: box.email, refresh_enc: box.refresh_enc }, ms, max)) out.push({ ...m, text: '' });
    } else if (box.provider === 'maily') {
      const { data: apis } = await db.from('otp_api_providers').select('type, token').eq('tenant_id', tenantId);
      const tokens = (apis ?? []).filter((p) => (p.type ?? 'maily') === 'maily' && p.token).map((p) => cleanToken(String(p.token))).filter(Boolean);
      out.push(...await mailyRecent(box.email, tokens, box.email, since, box.pass_enc ? decryptSecret(box.pass_enc) : ''));
    } else {
      if (!box.pass_enc) throw new Error('ยังไม่ได้ตั้ง App Password');
      await scanImap(box, since, () => true, (m) => out.push(m), max);
    }
  } catch (e) {
    const kind = box.provider === 'graph' || box.provider === 'maily' ? box.provider : 'imap';
    // imapflow ใส่เหตุผลจริงของ Gmail ไว้ใน responseText (message มักเป็นแค่ "Command failed")
    const x = e as Error & { responseText?: string; authenticationFailed?: boolean };
    throw new MailboxError(kind, box.email, [x.authenticationFailed ? 'AUTH' : '', x.responseText, x.message].filter(Boolean).join(' · '));
  }
  return out
    .filter((m) => m.date.getTime() >= since.getTime())
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .slice(0, max)
    .map((m) => ({
      from: m.from, subject: m.subject, date: m.date.toISOString(), to: m.to,
      code: extractOtp(m.subject, m.text, m.html).code ?? null,
      html: m.html || `<pre style="font-family:system-ui;white-space:pre-wrap;padding:16px">${esc(m.text)}</pre>`,
    }));
}

/**
 * ดึงรายการอีเมล OTP ล่าสุดของบริการ (ตาม keywords) จากทุกช่องทางของร้านพร้อมกัน
 * - กล่อง IMAP (Gmail App Password), Hotmail/Outlook ผ่าน Microsoft Graph, กล่อง Maily.space (ใช้ token ในหน้า API)
 * - Cloud Run (RDCW) ตาม URL ที่ร้านใส่ในหน้า API (ถามด้วยอีเมลลูกค้า + รหัสแอป)
 * - กรองด้วย account (ผู้รับต้องตรงกับอีเมลที่ลูกค้ากรอก — ยกเว้นกล่องที่เป็นอีเมลเดียวกับบัญชี) + keywords ของบริการ
 * - digits: ความยาวรหัสที่ให้หาก่อน (เช่น [4] สำหรับ Netflix ปุ่ม "4")
 * - limit: แพ็กเกจจำกัดเมล — ค้นได้เฉพาะเมื่ออีเมลลูกค้าเป็นหนึ่งใน N กล่องแรกของร้าน
 *   (ไม่สแกนกล่องกลาง/Maily ตรง/Cloud Run ไม่งั้นกล่องเดียวรับเมล forward ได้ไม่จำกัดอีเมล)
 */
export async function fetchOtps(opts: {
  tenantId: string; account: string; keywords: string; digits?: number[]; appCode?: string; netflix?: boolean;
  exclude?: string[]; skip?: ((subject: string, text: string) => boolean) | null; // คำยกเว้นของแอป · เมลที่ต้องข้าม (เช่น เมลเปลี่ยนรหัสผ่านของ ChatGPT)
  limit?: number | null;
  filter?: MailFilter | null;   // ตัวกรองอีเมลของแอป (ถ้าตั้งไว้ ใช้แทน keywords)
}): Promise<OtpHit[]> {
  const db = admin();
  // จำกัดเมล: N กล่องแรกที่เพิ่ม (นับกล่องที่ปิดไว้ด้วย) — กล่องที่เกิน (ลดแพ็กเกจ / นำเข้า) ไม่ถูกค้น
  const boxQuery = (cols: string) => {
    const q = db.from('otp_mailboxes').select(cols).eq('tenant_id', opts.tenantId);
    return (opts.limit ? q.order('created_at').limit(opts.limit) : q.eq('active', true)).returns<Box[]>();
  };
  let { data: boxes, error } = await boxQuery('id, email, host, port, pass_enc, provider, refresh_enc, active');
  if (error) {
    // ฐานข้อมูลยังไม่ได้รัน 0006 → ใช้คอลัมน์เดิม
    ({ data: boxes } = await boxQuery('id, email, host, port, pass_enc, active'));
  }
  const { data: apis } = await db.from('otp_api_providers').select('type, token').eq('tenant_id', opts.tenantId);
  const mailyTokens = (apis ?? []).filter((p) => (p.type ?? 'maily') === 'maily' && p.token).map((p) => cleanToken(String(p.token))).filter(Boolean);
  const cloudUrls = (apis ?? []).filter((p) => p.type === 'cloud_run' && cloudRunUrlOk(String(p.token))).map((p) => String(p.token).trim());

  const all = (boxes ?? []).filter((b) => b.active !== false);
  const account = opts.account.trim().toLowerCase();
  // กล่องที่เป็นอีเมลเดียวกับบัญชีลูกค้า → อ่านกล่องนั้นอย่างเดียว (เร็วและแม่นที่สุด)
  const own = all.filter((b) => b.email.toLowerCase() === account);
  // บัญชีรหัส 2 ชั้น (Authenticator): คำนวณรหัสเลย ไม่ต้องอ่านเมล · ไม่ผ่านตัวกรองคำค้น (หมวดแอปตรวจที่ API แล้ว)
  const totp = own.find((b) => b.provider === 'totp');
  if (totp) return [totpHit(totp)];
  // กล่อง 2 ชั้นไม่มีเมลให้สแกน → ไม่นับเป็นกล่องกลาง
  const list = own.length || opts.limit ? own : all.filter((b) => b.provider !== 'totp');
  // อีเมลโดเมน Maily ที่ร้านไม่ได้เพิ่มเป็นกล่อง แต่มี token → อ่านกล่องนั้นตรง ๆ ได้
  if (!own.length && !opts.limit && isMailyEmail(account) && mailyTokens.length) {
    list.push({ id: '', email: account, host: 'api.maily.space', port: 443, pass_enc: null, provider: 'maily', refresh_enc: null });
  }
  // Cloud Run ใช้กับอีเมลที่ร้านอ่านเองไม่ได้ (ไม่ใช่ Gmail / Maily / กล่องที่เพิ่มไว้แล้ว) แบบเดียวกับระบบเดิม
  const useCloud = cloudUrls.length > 0 && !opts.limit && !account.endsWith('@gmail.com') && !isMailyEmail(account) && own.length === 0;
  if (list.length === 0 && !useCloud) return [];

  const kws = opts.keywords.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const since = new Date(Date.now() - MAX_AGE_MS);
  const hits: OtpHit[] = [];
  const ms = list.some((b) => b.provider === 'graph') ? await tenantMsApp(opts.tenantId) : null;
  const failed: { email: string; provider: string; msg: string }[] = [];

  /**
   * src: 'box' = กล่อง IMAP/Graph · 'maily' = Maily API · 'cloud' = Cloud Run (กรองตามอีเมล + รหัสแอปมาจากฝั่ง API แล้ว)
   * เมลจาก API ที่หารหัสไม่เจอยังแสดงเนื้อหาให้ลูกค้าดูเอง (แบบระบบเดิม) — เทมเพลตบางแบบ regex จับรหัสไม่ได้
   */
  const consider = (box: Pick<Box, 'email'>, mail: Mail, src: 'box' | 'maily' | 'cloud' = 'box') => {
    if (mail.date.getTime() < since.getTime()) return;
    const isOwn = box.email.toLowerCase() === account;
    if (account && !isOwn && !mail.to.some((t) => t.includes(account))) return;
    const from = mail.from.toLowerCase();
    const text = mail.text || plain(mail.html);
    if (opts.filter) {
      if (!filterAllows(opts.filter, { from, subject: mail.subject, text }, { senderInText: src === 'maily', skipSender: src === 'cloud' })) return;
    } else if (src !== 'cloud' && kws.length) {
      // Maily: เมลที่ forward เข้ากล่องกลาง ผู้ส่งคือคนที่ forward → ดูชื่อบริการในเนื้อหาด้วย
      const hay = `${from} ${mail.subject} ${src === 'maily' ? text : ''}`.toLowerCase();
      if (!kws.some((k) => hay.includes(k))) return;
    }
    if (opts.exclude?.length || opts.skip) {
      const all = `${from} ${mail.subject} ${text}`.toLowerCase();
      if (opts.exclude?.some((w) => all.includes(w)) || opts.skip?.(mail.subject, text)) return;
    }
    const ex = extractOtp(mail.subject, mail.text, mail.html, { digits: opts.digits, netflix: opts.netflix });
    if (!ex.code && !ex.link && src === 'box') return;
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
        let msgs;
        try {
          msgs = await graphRecent({ id: box.id, email: box.email, refresh_enc: box.refresh_enc }, ms, SCAN_RECENT);
        } catch (e) {
          // ติดป้าย "ต้องเชื่อมใหม่" เฉพาะสิทธิ์ใช้ไม่ได้จริง — Microsoft ช้า / ขอถี่ (429) ไม่ใช่การหลุด
          if (e instanceof GraphAuthError) { void markGraphBox(box.id, false, e.message); throw e; }
          throw Object.assign(new Error((e as Error).message), { transient: true });
        }
        void markGraphBox(box.id, true);
        for (const m of msgs) consider(box, { ...m, text: '' });
        return;
      }
      if (box.provider === 'maily') {
        // กล่อง Maily เก็บ PIN 6 หลักของกล่อง (เข้ารหัส) ไว้ในช่อง pass_enc
        const mails = await mailyRecent(box.email, mailyTokens, account, since, box.pass_enc ? decryptSecret(box.pass_enc) : '');
        const before = hits.length;
        for (const m of mails) consider(box, m, 'maily');
        // ไว้ดูใน log ว่า "ไม่พบ" เพราะไม่มีเมลใน 15 นาที หรือมีแต่ไม่ผ่านตัวกรอง (keywords / ผู้รับ)
        console.log(`[mail] maily ${box.email}: ${mails.length} recent, ${hits.length - before} matched (keywords: ${kws.join(',') || '-'})`);
        return;
      }
      if (!box.pass_enc) return;
      await scanImap(box, since, (h) => {
        // กรองแบบเดียวกับ consider() แต่จากหัวจดหมาย — ไม่ต้องโหลดเนื้อหาฉบับที่ไม่เกี่ยว
        if (h.date.getTime() < since.getTime() - 60_000) return false;
        const isOwn = box.email.toLowerCase() === account;
        if (account && !isOwn && !h.to.some((t) => t.includes(account))) return false;
        const f = h.from.toLowerCase(), sub = h.subject.toLowerCase();
        return !kws.length || kws.some((k) => f.includes(k) || sub.includes(k));
      }, (m) => consider(box, m));
    } catch (e) {
      console.error('[mail] box failed', box.email, (e as Error).message);
      failed.push({ email: box.email, provider: (e as { transient?: boolean }).transient ? 'transient' : box.provider ?? 'imap', msg: (e as Error).message });
    }
  });
  if (useCloud) {
    jobs.push(...cloudUrls.map(async (url) => {
      try {
        for (const m of await cloudRunRecent(url, account, opts.appCode ?? 'GPT')) consider({ email: account }, m, 'cloud');
      } catch (e) {
        console.error('[mail] cloud run failed', (e as Error).message);
      }
    }));
  }
  await Promise.all(jobs);

  // อ่านกล่องไม่ได้เลยสักกล่อง (ไม่ใช่แค่ "ยังไม่มีรหัส") → แจ้งสาเหตุจริงให้ลูกค้า/ร้านรู้
  if (!hits.length && failed.length && failed.length >= list.length && !useCloud) {
    const f = failed[0];
    if (failed.every((x) => x.provider === 'transient')) throw new Error(`Microsoft ตอบช้า/ขอถี่ชั่วคราว: ${f.msg}`);   // → "เชื่อมต่อไม่ได้ กรุณาลองใหม่" ไม่ใช่ "ต้องเชื่อมใหม่"
    throw new MailboxError(f.provider === 'graph' || f.provider === 'maily' ? f.provider : 'imap', f.email, f.msg);
  }
  hits.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return hits.slice(0, RETURN_MAX);
}

/**
 * การเชื่อมต่อ IMAP ที่เปิดค้างไว้ใช้ซ้ำ (ต่อกล่อง) — เดิมเปิด/ล็อกอินใหม่ทุกครั้งที่ลูกค้ากดค้นหา (ช้า 2–5 วินาที)
 * ปิดเองเมื่อไม่ได้ใช้ 5 นาที · หลุด/error → ทิ้งแล้วต่อใหม่รอบหน้า
 */
type Pooled = { client: ImapFlow; secret: string; last: number };
const pool = new Map<string, Pooled>();
const IDLE_MS = 5 * 60_000;
const sweeper = setInterval(() => {
  for (const [k, p] of pool) {
    if (Date.now() - p.last > IDLE_MS) { pool.delete(k); p.client.logout().catch(() => p.client.close()); }
  }
}, 60_000);
sweeper.unref?.();

async function imapClient(box: Box): Promise<ImapFlow> {
  const key = box.id || box.email;
  const p = pool.get(key);
  if (p && p.secret === box.pass_enc && p.client.usable) { p.last = Date.now(); return p.client; }
  if (p) { pool.delete(key); p.client.close(); }
  const client = new ImapFlow({
    host: box.host, port: box.port ?? 993, secure: true,
    auth: { user: box.email, pass: decryptSecret(box.pass_enc!) },
    logger: false, socketTimeout: 60_000,
  });
  client.on('error', () => { pool.delete(key); });
  client.on('close', () => { if (pool.get(key)?.client === client) pool.delete(key); });
  await client.connect();
  pool.set(key, { client, secret: box.pass_enc!, last: Date.now() });
  return client;
}

type Env = { subject?: string; from?: { name?: string; address?: string }[]; to?: { address?: string }[]; cc?: { address?: string }[]; date?: Date };

type Keep = (h: { from: string; subject: string; to: string[]; date: Date }) => boolean;

/** โฟลเดอร์สแปม / ถังขยะ ของกล่อง (หาจากป้าย special-use Junk Trash → ใช้ได้ทั้ง Gmail ไทย "[Gmail]/สแปม" และอังกฤษ "[Gmail]/Spam") — จำไว้ต่อกล่อง */
const extraFolders = new Map<string, { paths: string[]; at: number }>();
async function junkTrash(client: ImapFlow, key: string): Promise<string[]> {
  const c = extraFolders.get(key);
  if (c && Date.now() - c.at < 6 * 3_600_000) return c.paths;
  let paths: string[] = [];
  try {
    const list = await client.list();
    paths = list.filter((f) => f.specialUse === '\\Junk' || f.specialUse === '\\Trash').map((f) => f.path);
  } catch { /* เซิร์ฟเวอร์ไม่บอกโฟลเดอร์ → ดูแค่ INBOX */ }
  extraFolders.set(key, { paths, at: Date.now() });
  return paths;
}

/** อ่านโฟลเดอร์เดียว: หัวจดหมายก่อน แล้วโหลดเนื้อหาเต็มเฉพาะฉบับที่ผ่าน keep */
async function scanFolder(client: ImapFlow, path: string, since: Date, keep: Keep, onMail: (m: Mail) => void, max: number) {
  const lock = await client.getMailboxLock(path);
  try {
    // บังคับให้การเชื่อมต่อที่เปิดค้าง (pool) ซิงก์เมลที่เพิ่งเข้ามาก่อนค้นหา
    // กันปัญหา "มีเมลใหม่แต่ระบบยังเห็นแต่ฉบับเก่า" แล้วคืนรหัสเดิม
    await client.noop().catch(() => {});
    const uids = ((await client.search({ since }, { uid: true })) || []) as number[];
    const pick = uids.slice(-max);
    if (!pick.length) return;
    // 1) หัวจดหมายของทุกฉบับในคำสั่งเดียว (เบา)
    const want: number[] = [];
    for await (const m of client.fetch(pick.join(','), { envelope: true, internalDate: true }, { uid: true })) {
      const e = (m.envelope ?? {}) as Env;
      const from = (e.from ?? []).map((a) => `${a.name ?? ''} <${a.address ?? ''}>`).join(', ');
      const to = [...(e.to ?? []), ...(e.cc ?? [])].map((a) => (a.address ?? '').toLowerCase()).filter(Boolean);
      const date = (m.internalDate as Date | undefined) ?? e.date ?? new Date(0);
      if (keep({ from, subject: e.subject ?? '', to, date })) want.push(m.uid);
    }
    if (!want.length) return;
    // 2) เนื้อหาเต็มเฉพาะฉบับที่ผ่าน (ส่วนใหญ่ 1–2 ฉบับ)
    for await (const m of client.fetch(want.join(','), { source: true }, { uid: true })) {
      if (!m.source) continue;
      const mail = await simpleParser(m.source as Buffer);
      onMail({
        subject: mail.subject ?? '', from: mail.from?.text ?? '', date: mail.date ?? new Date(0),
        text: mail.text ?? '', html: (mail.html || '') as string,
        to: toList(mail).map((x) => x.toLowerCase()),
      });
    }
  } finally {
    lock.release();
  }
}

/**
 * อ่านกล่อง IMAP: INBOX + สแปม + ถังขยะ (เมลรหัสที่ Gmail ย้ายไปสแปม/ถังขยะ ลูกค้าก็ยังค้นเจอ)
 * ดูแค่หัวจดหมาย (ผู้ส่ง/หัวข้อ/ผู้รับ) ก่อน แล้วโหลดเนื้อหาเต็มเฉพาะฉบับที่น่าจะเป็นรหัส
 * keep = กรองจากหัวจดหมาย (คืน false = ไม่ต้องโหลดฉบับนี้)
 */
async function scanImap(box: Box, since: Date, keep: Keep, onMail: (m: Mail) => void, max = SCAN_RECENT) {
  const key = box.id || box.email;
  for (let attempt = 0; attempt < 2; attempt++) {
    let client: ImapFlow;
    try {
      client = await imapClient(box);
    } catch (e) {
      if (attempt === 0) continue;
      throw e;
    }
    try {
      await scanFolder(client, 'INBOX', since, keep, onMail, max);
    } catch (e) {
      // การเชื่อมต่อเก่าหลุด → ทิ้งแล้วลองใหม่ 1 ครั้งด้วยการเชื่อมต่อใหม่
      pool.get(key)?.client.close();
      pool.delete(key);
      if (attempt === 1) throw e;
      continue;
    }
    // สแปม / ถังขยะ: อ่านไม่ได้ก็ข้าม (ไม่ให้ทั้งการค้นหาล้ม)
    for (const path of await junkTrash(client, key)) {
      await scanFolder(client, path, since, keep, onMail, max).catch(() => {});
    }
    return;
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
  return stripHtml(html);
}
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
