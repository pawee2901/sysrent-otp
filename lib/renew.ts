import 'server-only';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { admin } from '@/lib/supabase';
import { decryptSecret } from '@/lib/crypto';
import { postDiscord } from '@/lib/notify';
import { pushShop } from '@/lib/push';
import { cleanCardButtons, renderMsg, type CardButton, type MsgKey } from '@/lib/renew-messages';

/**
 * ฟังก์ชันเสริม "ระบบแจ้งต่อเมล" (ซื้อที่ SysRent · tenant_addons kind 'renew') — ตาราง 0041_renew_addon.sql ของ SysRent
 *
 *   ร้านเพิ่มลูกค้าในหลังบ้าน (เมลลูกค้า · เมลร้าน fam · แพ็กเกจ · วันหมดอายุ) → ได้รหัสผูกแชท เช่น R48213
 *   ลูกค้าพิมพ์รหัสในแชท LINE OA ของร้าน → ผูกบัญชี LINE กับรายการ (webhook: /api/renew/line บนโดเมนร้าน)
 *   ก่อนหมดอายุ N วัน (sweep ทุกไม่กี่นาทีจาก /api/internal/renew-cron) ส่งการ์ดเตือนพร้อมปุ่มแพ็กเกจ
 *   ลูกค้ากดแพ็กเกจ → QR พร้อมเพย์ยอดพอดี → ส่งรูปสลิปในแชท
 *     chat = แอดมินร้านตรวจสลิปเอง (หรือดู Slip2Go ในแชทของร้าน ผ่าน webhook เดิม) แล้วกด "ยืนยันรับเงิน" — ไม่มีค่าใช้จ่าย
 *     sysrent = SysRent ตรวจให้ (SlipOK ของ SysRent ผ่าน /api/internal/slip-check ของเว็บหลัก · 0.30 บาท/ครั้ง จากกระเป๋าเงิน SysRent) แล้วต่อวันให้เอง
 *     (เดิมมี api = Slip2Go API ของร้าน — เลิกใช้แล้ว ค่าเดิมในฐานข้อมูลถือเป็น chat)
 *   เลยกำหนดแล้วไม่ต่อ → แจ้งร้านให้ลบเมลออกจาก fam (แอคหลัก = ระงับแอค)
 *   ลูกค้า 1 LINE หลายเมลที่ถึงกำหนดพร้อมกัน → ใบแจ้งยอดรวม จ่าย QR เดียว (แบบเว็บ mymuay · 0044)
 * แจ้งเตือนร้าน: LINE ของแอดมินที่พิมพ์รหัสแอดมินในแชท + Discord ของร้าน (ถ้าตั้งไว้) + บันทึกในหลังบ้าน
 */

export const QR_TTL_MS = 15 * 60_000;      // QR ใช้ได้ 15 นาที
export const SLIP_GRACE_MS = 15 * 60_000;  // ส่งสลิปได้ถึง 15 นาทีหลัง QR หมดอายุ (โอนทันแต่ส่งช้า)
export const NOQR_TTL_MS = 24 * 3_600_000; // ไม่มีพร้อมเพย์ (โอนตามช่องทางของร้าน) รอสลิปได้ 24 ชม.
const MAX_ATTEMPT = 5;                     // ส่งสลิปผิดได้กี่ครั้งต่อ 1 รายการ

// ---------------------------------------------------------------- types
export type RenewSettings = {
  tenant_id: string;
  line_token: string; line_secret: string; line_oa_id: string; forward_webhook: string;
  slip_mode: 'chat' | 'sysrent'; slip2go_url: string; slip2go_secret: string;
  promptpay_id: string; pay_name: string; pay_note: string; receiver_account: string; amount_extra: number;
  remind_days: number; remind_time: string; grace_days: number; late_fee: number; removed_fee: number; fam_size: number;
  admin_code: string; last_cron: string | null;
  messages: Record<string, string>;   // ข้อความที่ร้านแก้เอง (0046) · ว่าง = ข้อความตั้งต้น
  change_customer: boolean; change_agent: boolean;   // การ์ดเตือนมีปุ่ม "เปลี่ยนเป็น…" ให้ลูกค้า / ตัวแทนไหม (0050 · ยังไม่รัน = เปิด)
  card_buttons: CardButton[];   // ปุ่มเพิ่มเติมบนการ์ดเตือน (ร้านตั้งเอง · otp_tenants.texts.renew_buttons)
  terms: Record<string, Term[]>;   // ราคาต่อหลายเดือนของแต่ละแพ็กเกจ (otp_tenants.texts.renew_terms · key = id แพ็กเกจ)
  renew_from: 'auto' | 'expiry';   // auto = นับต่อจากวันหมดอายุ (หมดแล้ว = นับจากวันนี้) · expiry = นับจากวันหมดอายุเดิมเสมอ (วันที่เดิมทุกรอบ)
};
/** ต่อหลายเดือนในครั้งเดียว: months = จำนวนรอบของแพ็กเกจ (เช่น แพ็ก 30 วัน × 3) · ราคาที่ร้านตั้งเอง */
export type Term = { months: number; price: number; agent_price: number | null };
export const TERM_MAX = 6;
/** agent_price = ราคาตัวแทน (0050) · null = ราคาเดียวกับลูกค้า */
export type Pkg = { id: string; name: string; price: number; agent_price: number | null; days: number; active: boolean; sort: number };
export type Customer = {
  id: string; tenant_id: string; customer_email: string; shop_email: string; package_id: string | null;
  line_user_id: string | null; line_name: string; link_code: string; expires_on: string; note: string;
  status: 'active' | 'cancelled'; reminded_for: string | null; lapsed_for: string | null; removed_at: string | null;
  renewed_count: number; created_at: string; updated_at: string;
  kind?: 'fam' | 'main';   // fam = อยู่ในเมลร้าน · main = แอคหลัก (ลูกค้าได้ทั้งบัญชี) · ยังไม่รัน 0044 = fam
  tier?: 'customer' | 'agent';   // ตัวแทนได้ราคาตัวแทน (0050) · ยังไม่รัน = ลูกค้า
};
/** รายการต่อในใบแจ้งยอดรวม (renew_payments.items · 0044) */
export type PayItem = { customer_id: string; package_id: string | null; price: number; fee: number; readd: boolean; months?: number };   // months = ต่อกี่รอบ (ไม่มี = 1)
export type Payment = {
  id: string; tenant_id: string; customer_id: string; package_id: string | null; line_user_id: string;
  amount: number; fee: number; readd: boolean; status: 'pending' | 'slip' | 'paid' | 'cancelled' | 'expired' | 'rejected';
  attempts: number; created_at: string; expires_at: string; paid_at: string | null; trans_ref: string | null; last_error: string | null;
  items?: PayItem[] | null;   // ใบแจ้งยอดรวมหลายเมล · null = รายการเดียว (customer_id / package_id)
};
export type Shop = { id: string; slug: string; shop_name: string };
/** บริบทของร้านที่ใช้ทุกฟังก์ชันในไฟล์นี้ */
export type Ctx = { shop: Shop; s: RenewSettings };
export type LineMsg = Record<string, unknown>;

const SETTING_COLS = 'tenant_id, line_token_enc, line_secret_enc, line_oa_id, forward_webhook, slip_mode, slip2go_url, slip2go_secret_enc, promptpay_id, pay_name, pay_note, receiver_account, amount_extra, remind_days, remind_time, grace_days, late_fee, removed_fee, fam_size, admin_code, last_cron';
/** '*' = ได้คอลัมน์ kind ด้วยถ้ารัน 0044 แล้ว (ยังไม่รันก็ไม่พัง) */
export const CUSTOMER_COLS = '*';

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const dec = (v: unknown) => { if (typeof v !== 'string' || !v) return ''; try { return decryptSecret(v); } catch { return ''; } };
export const newAdminCode = () => 'ADMIN-' + randomBytes(3).toString('hex').toUpperCase();

// ---------------------------------------------------------------- สิทธิ์ / ตั้งค่า
/** ร้านนี้มีฟังก์ชันแจ้งต่อเมลที่ยังไม่หมดอายุไหม · คืนวันหมดอายุ (null = ไม่มี/หมดแล้ว) */
export async function renewAddon(tenantId: string): Promise<{ live: boolean; expires_at: string | null }> {
  const { data } = await admin().from('tenant_addons').select('expires_at').eq('tenant_id', tenantId).eq('kind', 'renew').eq('item_code', '').maybeSingle();
  const exp = (data?.expires_at as string | undefined) ?? null;
  return { live: !!exp && new Date(exp).getTime() > Date.now(), expires_at: exp };
}

/** ตั้งค่าของร้าน (ยังไม่มีแถว = สร้างค่าเริ่มต้นให้) · null = ยังไม่รัน 0041 */
export async function loadSettings(tenantId: string): Promise<RenewSettings | null> {
  const db = admin();
  let { data, error } = await db.from('renew_settings').select(SETTING_COLS).eq('tenant_id', tenantId).maybeSingle();
  if (error) return null;
  if (!data) {
    await db.from('renew_settings').upsert({ tenant_id: tenantId, admin_code: newAdminCode() }, { onConflict: 'tenant_id', ignoreDuplicates: true });
    ({ data } = await db.from('renew_settings').select(SETTING_COLS).eq('tenant_id', tenantId).maybeSingle());
    if (!data) return null;
  }
  const r = data as Record<string, unknown>;
  return {
    tenant_id: tenantId,
    line_token: dec(r.line_token_enc), line_secret: dec(r.line_secret_enc), line_oa_id: String(r.line_oa_id ?? ''),
    forward_webhook: String(r.forward_webhook ?? ''), slip_mode: r.slip_mode === 'sysrent' ? 'sysrent' : 'chat',
    slip2go_url: String(r.slip2go_url ?? ''), slip2go_secret: dec(r.slip2go_secret_enc),
    promptpay_id: String(r.promptpay_id ?? ''), pay_name: String(r.pay_name ?? ''), pay_note: String(r.pay_note ?? ''),
    receiver_account: String(r.receiver_account ?? ''), amount_extra: num(r.amount_extra),
    remind_days: Math.round(num(r.remind_days)), remind_time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.remind_time)) ? String(r.remind_time) : '09:00',
    grace_days: Math.round(num(r.grace_days)), late_fee: num(r.late_fee), removed_fee: num(r.removed_fee), fam_size: Math.max(1, Math.round(num(r.fam_size)) || 5),
    admin_code: String(r.admin_code ?? ''), last_cron: (r.last_cron as string | null) ?? null,
    messages: await loadMessages(tenantId),
    ...(await loadChangeFlags(tenantId)),
    card_buttons: await loadCardButtons(tenantId),
    ...(await loadRenewExtras(tenantId)),
  };
}

export function cleanTerms(v: unknown): Record<string, Term[]> {
  const out: Record<string, Term[]> = {};
  for (const [id, list] of Object.entries((v && typeof v === 'object' ? v : {}) as Record<string, unknown>)) {
    if (!/^[0-9a-f-]{36}$/i.test(id) || !Array.isArray(list)) continue;
    const terms = list.map((t) => t as Record<string, unknown>)
      .map((t) => ({ months: Math.round(Number(t.months)), price: Number(t.price), agent_price: t.agent_price === null || t.agent_price === undefined || t.agent_price === '' ? null : Number(t.agent_price) }))
      .filter((t) => t.months >= 2 && t.months <= 24 && Number.isFinite(t.price) && t.price >= 0 && (t.agent_price === null || (Number.isFinite(t.agent_price) && t.agent_price >= 0)))
      .filter((t, i, a) => a.findIndex((x) => x.months === t.months) === i)
      .sort((a, b) => a.months - b.months).slice(0, TERM_MAX);
    if (terms.length) out[id] = terms;
  }
  return out;
}

/** ราคาต่อหลายเดือน + วิธีนับวัน — เก็บใน otp_tenants.texts (ใช้ได้ทันที ไม่ต้องรัน SQL) */
async function loadRenewExtras(tenantId: string): Promise<Pick<RenewSettings, 'terms' | 'renew_from'>> {
  const { data } = await admin().from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  const t = (data?.texts as Record<string, unknown> | null) ?? {};
  return { terms: cleanTerms(t.renew_terms), renew_from: t.renew_from === 'expiry' ? 'expiry' : 'auto' };
}

async function patchTexts(tenantId: string, patch: Record<string, unknown>): Promise<boolean> {
  const db = admin();
  const { data, error } = await db.from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  if (error) return false;
  const texts = { ...((data?.texts as Record<string, unknown> | null) ?? {}), ...patch };
  return !(await db.from('otp_tenants').update({ texts }).eq('id', tenantId)).error;
}
export async function saveTerms(tenantId: string, pkgId: string, terms: Term[]): Promise<boolean> {
  const cur = (await loadRenewExtras(tenantId)).terms;
  const next = cleanTerms({ ...cur, [pkgId]: terms });
  if (!terms.length) delete next[pkgId];
  return patchTexts(tenantId, { renew_terms: next });
}
export const saveRenewFrom = (tenantId: string, v: 'auto' | 'expiry') => patchTexts(tenantId, { renew_from: v });

export async function loadCardButtons(tenantId: string): Promise<CardButton[]> {
  const { data } = await admin().from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  return cleanCardButtons((data?.texts as Record<string, unknown> | null)?.renew_buttons);
}

export async function saveCardButtons(tenantId: string, buttons: CardButton[]): Promise<boolean> {
  const db = admin();
  const { data, error } = await db.from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  if (error) return false;
  const texts = { ...((data?.texts as Record<string, unknown> | null) ?? {}), renew_buttons: cleanCardButtons(buttons) };
  return !(await db.from('otp_tenants').update({ texts }).eq('id', tenantId)).error;
}

export type ChangeFlags = { change_customer: boolean; change_agent: boolean };
/**
 * เปิด/ปิดปุ่ม "เปลี่ยนเป็น…" — เก็บที่ otp_tenants.texts.renew_change (ใช้ได้ทันที ไม่ต้องรัน SQL)
 * ยังไม่เคยตั้ง = ดูคอลัมน์ของ 0050 (ถ้ารันแล้ว) · ไม่มีทั้งคู่ = เปิด
 */
async function loadChangeFlags(tenantId: string): Promise<ChangeFlags> {
  const db = admin();
  const { data: t } = await db.from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  const v = (t?.texts as Record<string, unknown> | null)?.renew_change as Record<string, unknown> | undefined;
  if (v && typeof v === 'object') return { change_customer: v.customer !== false, change_agent: v.agent !== false };
  const { data, error } = await db.from('renew_settings').select('change_customer, change_agent').eq('tenant_id', tenantId).maybeSingle();
  if (error || !data) return { change_customer: true, change_agent: true };
  return { change_customer: data.change_customer !== false, change_agent: data.change_agent !== false };
}

export async function saveChangeFlags(tenantId: string, f: Partial<ChangeFlags>): Promise<boolean> {
  const db = admin();
  const cur = await loadChangeFlags(tenantId);
  const next = { ...cur, ...Object.fromEntries(Object.entries(f).filter(([, v]) => typeof v === 'boolean')) } as ChangeFlags;
  const { data, error } = await db.from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  if (error) return false;
  const texts = { ...((data?.texts as Record<string, unknown> | null) ?? {}), renew_change: { customer: next.change_customer, agent: next.change_agent } };
  if ((await db.from('otp_tenants').update({ texts }).eq('id', tenantId)).error) return false;
  await db.from('renew_settings').update(next).eq('tenant_id', tenantId);   // ถ้ารัน 0050 แล้วก็เก็บที่คอลัมน์ด้วย (ไม่มีคอลัมน์ = ข้าม)
  return true;
}

/** ข้อความที่ร้านแก้เอง — อ่านแยก (ยังไม่รัน 0046 = ไม่มีคอลัมน์ → ใช้ข้อความตั้งต้นทั้งหมด ระบบไม่พัง) */
async function loadMessages(tenantId: string): Promise<Record<string, string>> {
  const { data, error } = await admin().from('renew_settings').select('messages').eq('tenant_id', tenantId).maybeSingle();
  const m = !error && data?.messages && typeof data.messages === 'object' ? data.messages as Record<string, unknown> : {};
  return Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
}

/** ข้อความหาลูกค้า (ของร้าน หรือข้อความตั้งต้น) */
export const msg = (ctx: Ctx, key: MsgKey, vars: Record<string, string | number> = {}) => renderMsg(ctx.s.messages, key, vars);

export async function loadCtx(shop: Shop): Promise<Ctx | null> {
  const s = await loadSettings(shop.id);
  return s ? { shop, s } : null;
}

/** โดเมนของร้าน (ใช้ทำลิงก์รูป QR ที่ LINE ต้องโหลดจากภายนอก) */
export function shopUrl(shop: Shop): string {
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? '';
  return root ? `https://${shop.slug}.${root}` : '';
}

// ---------------------------------------------------------------- วันที่ (เวลาไทย) / เงิน
const TZ = 'Asia/Bangkok';
const ymdOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
export const todayTh = (offset = 0) => addDays(ymdOf(new Date()), offset);
export function addDays(ymd: string, days: number): string {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** บวกเดือนแบบปฏิทิน (วันที่เดิม · วันที่เกินเดือนนั้น = วันสุดท้ายของเดือน เช่น 31 ม.ค. + 1 = 28/29 ก.พ.) */
export function addMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}
export const daysLeft = (ymd: string) => Math.round((Date.parse(ymd + 'T00:00:00Z') - Date.parse(todayTh() + 'T00:00:00Z')) / 86_400_000);
const TH_MONTHS = ['', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export function dateTh(ymd: string, withYear = true): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return y ? `${d} ${TH_MONTHS[m]}${withYear ? ' ' + (y + 543) : ''}` : ymd;
}
export const baht = (n: number) => '฿' + (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
/** นาทีของวันตามเวลาไทย */
const nowMinutesTh = () => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
  return p[0] * 60 + p[1];
};
/**
 * อยู่ในช่วงส่งแจ้งเตือนไหม (แบบเว็บ mymuay): ตั้งแต่เวลาที่ตั้ง ถึง 21:00 น. — ไม่ปลุกลูกค้ากลางคืน
 * ลูกค้าที่เข้ารอบเตือนระหว่างวัน (เช่น เพิ่มตอนบ่าย) ได้การ์ดในรอบ cron ถัดไปเลย ไม่ต้องรอพรุ่งนี้ · เตือนครั้งเดียวต่อรอบหมดอายุ (reminded_for)
 * ตั้งเวลาหลัง 21:00 = ส่งภายใน 30 นาทีหลังเวลานั้น
 */
export const REMIND_END_MIN = 21 * 60;
export function inRemindWindow(s: RenewSettings): boolean {
  const [h, m] = s.remind_time.split(':').map(Number);
  const start = h * 60 + m, cur = nowMinutesTh();
  if (start < REMIND_END_MIN) return cur >= start && cur < REMIND_END_MIN;
  return ((cur - start + 1440) % 1440) < 30;
}

// ---------------------------------------------------------------- บันทึก + แจ้งแอดมิน
export async function log(ctx: Ctx, title: string, lines: string[] = []) {
  const db = admin();
  const { error } = await db.from('renew_log').insert({ tenant_id: ctx.shop.id, title: title.slice(0, 190), body: lines.join('\n').slice(0, 4000) });
  if (error) console.error('[renew] log failed', error.message);
  // เก็บแค่ 300 รายการล่าสุดต่อร้าน
  if (randomInt(20) === 0) {
    const { data } = await db.from('renew_log').select('id').eq('tenant_id', ctx.shop.id).order('id', { ascending: false }).range(300, 300);
    if (data?.[0]) await db.from('renew_log').delete().eq('tenant_id', ctx.shop.id).lte('id', data[0].id);
  }
}

/** แจ้งร้าน: บันทึกในหลังบ้าน + LINE หาแอดมินทุกคนที่ลงทะเบียน + Discord ของร้าน (ถ้าตั้งไว้) */
export async function notifyAdmin(ctx: Ctx, title: string, lines: string[] = []) {
  await log(ctx, title, lines);
  const db = admin();
  const [{ data: admins }, { data: t }] = await Promise.all([
    db.from('renew_contacts').select('line_user_id').eq('tenant_id', ctx.shop.id).eq('is_admin', true),
    db.from('otp_tenants').select('notify_discord').eq('id', ctx.shop.id).maybeSingle(),
  ]);
  const text = `🔔 ${title}\n${lines.join('\n')}`.slice(0, 4900);
  await Promise.all([
    ...(admins ?? []).map((a) => linePush(ctx, a.line_user_id as string, [lineText(text)])),
    pushShop(ctx.shop.id, { title: `🔁 ${title}`, body: lines.join(' · ') || 'ระบบแจ้งต่อเมล', tag: 'renew' }).catch(() => 0),
    t?.notify_discord ? postDiscord(t.notify_discord as string, { title: `🔁 แจ้งต่อเมล — ${title}`.slice(0, 250), description: lines.join('\n').slice(0, 3900), color: 0xec4899 }) : null,
  ]);
}

// ---------------------------------------------------------------- LINE Messaging API
async function lineApi(ctx: Ctx, method: string, path: string, body?: unknown, host = 'api.line.me') {
  if (!ctx.s.line_token) return { status: 0, json: null as Record<string, unknown> | null, buf: null as ArrayBuffer | null };
  try {
    const r = await fetch(`https://${host}/v2/bot/${path}`, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${ctx.s.line_token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (host === 'api-data.line.me' && r.ok) return { status: r.status, json: null, buf: await r.arrayBuffer() };
    const json = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    if (!r.ok) console.error(`[line] ${ctx.shop.slug} ${method} ${path} HTTP ${r.status}: ${JSON.stringify(json).slice(0, 300)}`);
    return { status: r.status, json, buf: null };
  } catch (e) {
    console.error('[line] request failed', (e as Error).message);
    return { status: 0, json: null, buf: null };
  }
}

export const lineText = (t: string): LineMsg => ({ type: 'text', text: t.slice(0, 4900) });

export async function lineReply(ctx: Ctx, replyToken: string, messages: LineMsg[]) {
  if (!replyToken || !messages.length) return false;
  return (await lineApi(ctx, 'POST', 'message/reply', { replyToken, messages: messages.slice(0, 5) })).status === 200;
}

/** ส่งหาลูกค้า/แอดมิน · คืน error ไว้แสดงเหตุผลตอนส่งไม่ได้ */
export async function linePush(ctx: Ctx, to: string, messages: LineMsg[]): Promise<{ ok: boolean; error?: string }> {
  if (!to || !messages.length) return { ok: false, error: 'ไม่มีผู้รับ' };
  if (!ctx.s.line_token) return { ok: false, error: 'ยังไม่ได้ใส่ Channel access token' };
  const r = await lineApi(ctx, 'POST', 'message/push', { to, messages: messages.slice(0, 5) });
  return r.status === 200 ? { ok: true } : { ok: false, error: `HTTP ${r.status} ${String(r.json?.message ?? '').slice(0, 150)}` };
}

export async function lineProfileName(ctx: Ctx, uid: string): Promise<string> {
  const r = await lineApi(ctx, 'GET', 'profile/' + encodeURIComponent(uid));
  return r.status === 200 ? String(r.json?.displayName ?? '') : '';
}

/** ชื่อ LINE OA (ใช้ปุ่ม "ทดสอบ LINE") */
export async function lineBotInfo(ctx: Ctx): Promise<{ ok: boolean; name?: string; error?: string }> {
  if (!ctx.s.line_token) return { ok: false, error: 'ยังไม่ได้ใส่ Channel access token' };
  const r = await lineApi(ctx, 'GET', 'info');
  return r.status === 200 ? { ok: true, name: String(r.json?.displayName ?? '') } : { ok: false, error: r.status === 401 ? 'Channel access token ไม่ถูกต้อง' : `LINE ตอบ HTTP ${r.status}` };
}

/** ดาวน์โหลดรูปที่ลูกค้าส่งมาในแชท (สลิป) ไม่เกิน 10MB */
export async function lineContent(ctx: Ctx, messageId: string): Promise<Buffer | null> {
  const r = await lineApi(ctx, 'GET', `message/${encodeURIComponent(messageId)}/content`, undefined, 'api-data.line.me');
  return r.buf && r.buf.byteLength > 0 && r.buf.byteLength <= 10 * 1024 * 1024 ? Buffer.from(r.buf) : null;
}

export const lineSign = (raw: string, secret: string) => createHmac('sha256', secret).update(raw).digest('base64');
export function lineSignatureOk(raw: string, sig: string, secret: string): boolean {
  if (!secret || !sig) return false;
  const a = Buffer.from(lineSign(raw, secret)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- แฟมของร้าน (ปุ่ม "เพิ่มแฟม" · เก็บที่ otp_tenants.texts.renew_fams ไม่ต้อง migration)
/** size 0 = ใช้ค่า "1 fam ใส่ได้กี่เมล" ของร้าน · label เช่น แฟมไทย / แฟมนอก */
export type Fam = { id: string; email: string; label: string; size: number; note: string };
export const FAM_MAX = 300;

export function cleanFams(v: unknown): Fam[] {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const email = String(o.email ?? '').trim().toLowerCase().slice(0, 191);
    if (!email || seen.has(email)) return [];
    seen.add(email);
    const id = /^[a-z0-9]{6,24}$/i.test(String(o.id ?? '')) ? String(o.id) : randomBytes(6).toString('hex');
    return [{ id, email, label: String(o.label ?? '').trim().slice(0, 40), size: Math.min(50, Math.max(0, Math.round(Number(o.size) || 0))), note: String(o.note ?? '').trim().slice(0, 200) }];
  }).slice(0, FAM_MAX);
}

export async function loadFams(tenantId: string): Promise<Fam[]> {
  const { data } = await admin().from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  return cleanFams((data?.texts as Record<string, unknown> | null)?.renew_fams);
}

/** เขียนทับรายชื่อแฟม (อ่าน texts ล่าสุดก่อน — ไม่ทับข้อความอื่นของร้าน) */
export async function saveFams(tenantId: string, fams: Fam[]): Promise<boolean> {
  const db = admin();
  const { data, error } = await db.from('otp_tenants').select('texts').eq('id', tenantId).maybeSingle();
  if (error) return false;
  const texts = { ...((data?.texts as Record<string, unknown> | null) ?? {}), renew_fams: cleanFams(fams) };
  return !(await db.from('otp_tenants').update({ texts }).eq('id', tenantId)).error;
}

// ---------------------------------------------------------------- แพ็กเกจ / รายการ
export async function packages(tenantId: string, onlyActive = false): Promise<Pkg[]> {
  const run = (cols: string) => {
    let q = admin().from('renew_packages').select(cols).eq('tenant_id', tenantId);
    if (onlyActive) q = q.eq('active', true);
    return q.order('sort').order('created_at');
  };
  let { data, error } = await run('id, name, price, agent_price, days, active, sort');
  if (error && /agent_price/.test(error.message)) ({ data } = await run('id, name, price, days, active, sort'));   // ยังไม่รัน 0050
  return ((data ?? []) as unknown as Record<string, unknown>[]).map((p) => ({
    ...(p as unknown as Pkg), price: Number(p.price),
    agent_price: p.agent_price === null || p.agent_price === undefined || p.agent_price === '' ? null : Number(p.agent_price),
  }));
}

export async function getCustomer(tenantId: string, id: string): Promise<Customer | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await admin().from('renew_customers').select(CUSTOMER_COLS).eq('tenant_id', tenantId).eq('id', id).maybeSingle();
  return (data as Customer | null) ?? null;
}

export async function newLinkCode(tenantId: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = 'R' + randomInt(10000, 100000);
    const { data } = await admin().from('renew_customers').select('id').eq('tenant_id', tenantId).eq('link_code', code).maybeSingle();
    if (!data) return code;
  }
  return 'R' + randomInt(100000, 1000000);
}

/** วันสุดท้ายที่ต่อราคาปกติ = วันหมดอายุ + grace */
export const deadline = (ctx: Ctx, c: Customer) => addDays(c.expires_on, ctx.s.grace_days);

/** แฟม / แอคหลัก — คำที่ใช้ต่างกัน (แบบเว็บ mymuay) */
export const isMain = (c: Pick<Customer, 'kind'>) => c.kind === 'main';
export const wordsOf = (c: Pick<Customer, 'kind'>) => isMain(c)
  ? { acct: 'แอค', remove: 'ระงับแอค', removed: 'แอคถูกระงับแล้ว', back: 'ร้านเปิดแอคคืนให้', readd: 'แอดมินจะเปิดแอคคืนให้เร็ว ๆ นี้นะคะ', doneBtn: 'ระงับแอคแล้ว' }
  : { acct: 'เมล', remove: 'ลบเมล', removed: 'เมลถูกลบออกจาก fam แล้ว', back: 'ร้านเพิ่มเมลกลับให้', readd: 'แอดมินจะเพิ่มเมลกลับเข้า fam ให้เร็ว ๆ นี้นะคะ', doneBtn: 'ลบเมลแล้ว' };

/** ค่าธรรมเนียมตามสถานะตอนนี้ */
export function feeOf(ctx: Ctx, c: Customer): { fee: number; why: string; readd: boolean } {
  if (c.removed_at) return { fee: ctx.s.removed_fee, why: `ต่อหลัง${wordsOf(c).remove}`, readd: true };
  if (todayTh() > deadline(ctx, c)) return { fee: ctx.s.late_fee, why: 'ต่อช้า', readd: false };
  return { fee: 0, why: '', readd: false };
}

/** ตัวแทน / ลูกค้า — ราคาและสิทธิ์เปลี่ยนแพ็กเกจต่างกัน (0050) */
export const isAgent = (c: Pick<Customer, 'tier'>) => c.tier === 'agent';
/** ราคาต่อของรายการนี้: ตัวแทนใช้ราคาตัวแทน (ถ้าร้านตั้งไว้) */
export const priceOf = (c: Pick<Customer, 'tier'>, p: Pkg) => (isAgent(c) && p.agent_price !== null ? p.agent_price : p.price);
/** กลุ่มของลูกค้าคนนี้เปลี่ยนแพ็กเกจเองในแชทได้ไหม */
export const canChange = (ctx: Ctx, c: Pick<Customer, 'tier'>) => (isAgent(c) ? ctx.s.change_agent : ctx.s.change_customer);

/** ราคาต่อหลายเดือนของแพ็กนี้ (ราคาของกลุ่มลูกค้า / ตัวแทนแล้ว) */
export const termsOf = (ctx: Ctx, c: Pick<Customer, 'tier'>, pkgId: string) =>
  (ctx.s.terms[pkgId] ?? []).map((t) => ({ months: t.months, price: isAgent(c) && t.agent_price !== null ? t.agent_price : t.price }));
/** ชื่อแพ็กพร้อมจำนวนเดือน เช่น "Netflix × 3 เดือน" */
export const pkgLabel = (name: string, months = 1) => (months > 1 ? `${name} × ${months} เดือน` : name);

/**
 * แพ็กเกจที่ลูกค้าเลือกต่อได้: แพ็กเดิมก่อน + แพ็กอื่นที่เปิดอยู่ (สูงสุด 4 ปุ่ม) · price = ราคาของกลุ่มนี้แล้ว
 * ร้านปิด "เปลี่ยนแพ็กเกจ" ของกลุ่มนี้ = ต่อแพ็กเดิมได้อย่างเดียว (ยังไม่มีแพ็ก / แพ็กเดิมปิดขาย = ให้เลือกแพ็กที่เปิดอยู่)
 */
export function choices(ctx: Ctx, c: Customer, pkgs: Pkg[]): (Pkg & { current: boolean })[] {
  const act = pkgs.filter((p) => p.active).map((p) => ({ ...p, price: priceOf(c, p) }));
  const cur = act.filter((p) => p.id === c.package_id).map((p) => ({ ...p, current: true }));
  if (!canChange(ctx, c) && cur.length) return cur;
  return [...cur, ...act.filter((p) => p.id !== c.package_id).map((p) => ({ ...p, current: false }))].slice(0, 4);
}

/** เลื่อนวันหมดอายุ (จ่ายผ่าน LINE / แอดมินกด "ต่อเอง") — นับต่อจากวันหมดอายุ หรือจากวันนี้ถ้าหมดไปแล้ว */
/**
 * วันหมดอายุใหม่ถ้าต่อ days วัน
 * auto: นับต่อจากวันหมดอายุ (หมดไปแล้ว = นับจากวันนี้)
 * expiry: นับจากวันหมดอายุเดิมเสมอ — ต่อช้า/ต่อล่วงหน้าก็ได้วันที่เดิม · แพ็กเป็นเดือน (30 วัน × n) = บวกเดือนแบบปฏิทิน วันที่ไม่เลื่อน
 */
export function nextExpiry(ctx: Ctx, c: Pick<Customer, 'expires_on'>, days: number): string {
  if (ctx.s.renew_from === 'expiry') return days % 30 === 0 ? addMonths(c.expires_on, days / 30) : addDays(c.expires_on, days);
  return addDays(c.expires_on > todayTh() ? c.expires_on : todayTh(), days);
}
export async function extend(ctx: Ctx, c: Customer, packageId: string | null, days: number, until?: string): Promise<string> {
  const exp = until ?? nextExpiry(ctx, c, days);   // until = แอดมินกำหนดวันหมดอายุเอง (YYYY-MM-DD)
  await admin().from('renew_customers').update({
    expires_on: exp, package_id: packageId ?? c.package_id, renewed_count: c.renewed_count + 1,
    reminded_for: null, lapsed_for: null, removed_at: null, status: 'active', updated_at: new Date().toISOString(),
  }).eq('id', c.id).eq('tenant_id', ctx.shop.id);
  return exp;
}

/**
 * แถบเตือนในหลังบ้าน (ขึ้นทุกครั้งจนกว่าจะแก้): ซื้อฟังก์ชันแจ้งต่อเมลแล้วแต่ยังไม่เชื่อม LINE OA ของร้าน
 * และ/หรือ มีลูกค้าที่ยังไม่ผูก LINE (ระบบส่งเตือนก่อนหมดอายุไม่ได้) · null = ไม่ต้องเตือน / ยังไม่มีตาราง
 */
export async function renewAlert(tenantId: string): Promise<{ lineMissing: boolean; unlinked: number } | null> {
  try {
    if (!(await renewAddon(tenantId)).live) return null;
    const db = admin();
    const [{ data: st, error: e1 }, { count, error: e2 }] = await Promise.all([
      db.from('renew_settings').select('line_oa_id, line_token_enc, line_secret_enc').eq('tenant_id', tenantId).maybeSingle(),
      db.from('renew_customers').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'active').is('line_user_id', null),
    ]);
    if (e1 || e2) return null;
    const lineMissing = !st?.line_token_enc || !st?.line_secret_enc || !String(st?.line_oa_id ?? '').trim();
    const unlinked = count ?? 0;
    return lineMissing || unlinked ? { lineMissing, unlinked } : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- ข้อความที่ส่งให้ลูกค้า
export const addFriendLine = (ctx: Ctx) => {
  const oa = ctx.s.line_oa_id.trim();
  return oa ? `\nแอดไลน์ร้าน: https://line.me/R/ti/p/${encodeURIComponent(oa.startsWith('@') ? oa : '@' + oa)}` : '';
};
export function linkCodeText(ctx: Ctx, c: Pick<Customer, 'link_code' | 'customer_email'>): string {
  return msg(ctx, 'link_code', { code: c.link_code, email: c.customer_email, add_friend: addFriendLine(ctx) });
}
export const renewedText = (ctx: Ctx, c: Customer, exp: string, readd: boolean, pkgName = '') =>
  msg(ctx, 'renewed', { email: c.customer_email, expiry: dateTh(exp), package: pkgName, readd_line: readd ? `\n\n${wordsOf(c).readd}` : '' });
/** ต่อหลายเมลในรายการเดียว (ใบแจ้งยอดรวม) */
const renewedManyText = (ctx: Ctx, done: { c: Customer; until: string; readd: boolean; pkg?: Pkg }[]) =>
  done.length === 1 ? renewedText(ctx, done[0].c, done[0].until, done[0].readd, done[0].pkg?.name)
    : `✅ ต่ออายุเรียบร้อย ${done.length} รายการค่ะ\n${done.map((d) => `• ${d.c.customer_email} ใช้ได้ถึง ${dateTh(d.until)}`).join('\n')}`
      + `${done.some((d) => d.readd) ? '\n\nรายการที่ต่อหลังหมดสิทธิ์ แอดมินจะเพิ่มกลับให้เร็ว ๆ นี้นะคะ' : ''}\n\nขอบคุณที่ใช้บริการนะคะ 💖`;

// ---------------------------------------------------------------- การ์ดเตือนต่ออายุ (Flex Message)
/** title 'list' = การ์ดตอนลูกค้าพิมพ์ "ต่อเมล" · ไม่ใส่ = การ์ดเตือน (ใกล้หมด / หมดแล้ว) — ข้อความทั้งหมดร้านแก้ได้ */
function flexCard(ctx: Ctx, c: Customer, pkgs: Pkg[], title?: 'list'): LineMsg {
  const left = daysLeft(c.expires_on);
  const when = left > 0 ? `หมดอายุ ${dateTh(c.expires_on)} (อีก ${left} วัน)` : left === 0 ? `หมดอายุวันนี้ (${dateTh(c.expires_on)})` : `หมดอายุแล้วเมื่อ ${dateTh(c.expires_on)}`;
  const f = feeOf(ctx, c);
  const product = pkgs.find((p) => p.id === c.package_id)?.name ?? 'บริการ';
  const line = (text: string, o: Record<string, unknown> = {}) => ({ type: 'text', text, size: 'sm', wrap: true, ...o });
  const dl = dateTh(deadline(ctx, c), false);
  const { late_fee: late, removed_fee: removed } = ctx.s;

  const w = wordsOf(c);
  const terms = c.removed_at
    ? [line(`${w.removed} ต่อตอนนี้ +${baht(removed)} (${w.back})`, { color: '#d14343', weight: 'bold' })]
    : f.fee > 0
      ? [line(msg(ctx, 'card_late', { deadline: dl, late_fee: baht(late) }), { color: '#d14343', weight: 'bold' }),
        ...(removed > 0 ? [line(`หากแจ้งหลังจาก${w.remove}แล้ว +${baht(removed)}`, { size: 'xs', color: '#8a8a8a' })] : [])]
      : [line(msg(ctx, 'card_due', { deadline: dl, late_fee: baht(late) }), { weight: 'bold', color: '#ec4899' }),
        ...(late > 0 ? [line(`หากแจ้งต่อหลังจากนี้ +${baht(late)}`, { size: 'xs', color: '#8a8a8a' })] : []),
        ...(removed > 0 ? [line(`แจ้งหลังจาก${w.remove}แล้ว +${baht(removed)}`, { size: 'xs', color: '#8a8a8a' })] : [])];

  const opts = choices(ctx, c, pkgs);
  const buttons: Record<string, unknown>[] = opts.flatMap((p) => {
    const total = p.price + f.fee;
    const main = {
      type: 'button', height: 'sm', style: p.current ? 'primary' : 'secondary', ...(p.current ? { color: '#ec4899' } : {}),
      action: {
        type: 'postback', label: msg(ctx, p.current ? 'btn_current' : 'btn_change', { package: p.name, price: baht(total) }).replace(/\s+/g, ' ').trim().slice(0, 40) || p.name.slice(0, 40), data: `a=rn&r=${c.id}&p=${p.id}`,
        displayText: `ต่ออายุ ${p.name} ${baht(total)}${f.fee ? ` (รวม${f.why} ${baht(f.fee)})` : ''}`,
      },
    };
    // ต่อหลายเดือน: ใต้ปุ่มแพ็กเดิม (หรือแพ็กเดียวที่มีให้เลือก) — ราคาตามที่ร้านตั้ง
    const multi = p.current || opts.length === 1 ? termsOf(ctx, c, p.id).map((t) => ({
      type: 'button', height: 'sm', style: 'secondary',
      action: { type: 'postback', label: `ต่อ ${t.months} เดือน ${baht(t.price + f.fee)}`.slice(0, 40), data: `a=rn&r=${c.id}&p=${p.id}&m=${t.months}`,
        displayText: `ต่ออายุ ${pkgLabel(p.name, t.months)} ${baht(t.price + f.fee)}${f.fee ? ` (รวม${f.why} ${baht(f.fee)})` : ''}` },
    })) : [];
    return [main, ...multi];
  });
  if (!buttons.length) buttons.push({ type: 'text', text: 'ยังไม่มีแพ็กเกจให้เลือก กรุณาทักแอดมินค่ะ', size: 'sm', wrap: true, color: '#8a8a8a' });
  // ปุ่มที่ร้านเพิ่มเอง (เปิดลิงก์ / ส่งข้อความเข้าแชท) — ก่อนปุ่ม "ไม่ต่ออายุ"
  for (const b of ctx.s.card_buttons) {
    buttons.push({ type: 'button', height: 'sm', style: 'secondary', action: b.kind === 'link'
      ? { type: 'uri', label: b.label, uri: b.value }
      : { type: 'message', label: b.label, text: b.value } });
  }
  buttons.push({ type: 'button', height: 'sm', style: 'link', color: '#8a8a8a', action: { type: 'postback', label: msg(ctx, 'btn_stop').replace(/\s+/g, ' ').trim().slice(0, 40) || 'ไม่ต่ออายุ', data: `a=stop&r=${c.id}`, displayText: 'ไม่ต้องการต่ออายุแล้ว' } });

  const body: Record<string, unknown>[] = [
    { type: 'text', text: msg(ctx, title === 'list' ? 'card_title_list' : left < 0 ? 'card_title_late' : 'card_title_soon', { product, email: c.customer_email }) || product, weight: 'bold', size: 'lg', wrap: true },
    ...(isMain(c) ? [line('ประเภท: แอคหลัก')] : c.shop_email ? [line('fam: ' + c.shop_email)] : []),
    line(`${w.acct}: ${c.customer_email}`),
    line(when, { color: left <= ctx.s.remind_days ? '#d14343' : '#8a8a8a' }),
    { type: 'separator', margin: 'md' },
    { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md', contents: terms },
  ];
  return { type: 'bubble', size: 'mega', body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: body }, footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: buttons } };
}

export function flexMessage(ctx: Ctx, rows: Customer[], pkgs: Pkg[], title?: 'list'): LineMsg | null {
  const bubbles = rows.slice(0, 10).map((c) => flexCard(ctx, c, pkgs, title));
  if (!bubbles.length) return null;
  const alt = rows.length === 1 ? `ต่ออายุ ${rows[0].customer_email} หมดอายุ ${dateTh(rows[0].expires_on)}` : 'รายการต่อเมลของคุณ';
  return { type: 'flex', altText: alt, contents: bubbles.length === 1 ? bubbles[0] : { type: 'carousel', contents: bubbles } };
}

// ---------------------------------------------------------------- ใบแจ้งยอดรวม (1 LINE หลายเมล → จ่าย QR เดียว · แบบเว็บ mymuay)
/** เมลที่ถึงกำหนดแจ้งต่อแล้ว (เหลือ ≤ remind_days วัน / หมดแล้ว / ลบเมลแล้ว) */
export const isDue = (ctx: Ctx, c: Customer) => c.status === 'active' && c.expires_on <= todayTh(ctx.s.remind_days);
/** postback ยาวได้ 300 ตัว → ใส่ 8 ตัวแรกของ id (เทียบเฉพาะรายการของลูกค้าคนนั้น) */
export const shortIds = (rows: Pick<Customer, 'id'>[]) => rows.map((r) => r.id.slice(0, 8)).join('.');
export const matchShortIds = <T extends Pick<Customer, 'id'>>(rows: T[], s: string) => {
  const want = new Set(s.split('.').filter((x) => /^[0-9a-f]{8}$/i.test(x)).map((x) => x.toLowerCase()));
  return rows.filter((r) => want.has(r.id.slice(0, 8).toLowerCase()));
};
/** แต่ละเมลต่อด้วยแพ็กเดิม (ถ้ายังเปิดขาย ไม่งั้นแพ็กแรกที่เปิดอยู่) + ค่าธรรมเนียม · ไม่มีแพ็กเกจ = ข้าม */
export function billLines(ctx: Ctx, rows: Customer[], pkgs: Pkg[]) {
  return rows.flatMap((c) => {
    const pkg = choices(ctx, c, pkgs)[0];
    if (!pkg) return [];
    const f = feeOf(ctx, c);
    return [{ c, pkg, fee: f, price: Math.round((pkg.price + f.fee) * 100) / 100 }];
  });
}

export function billMessage(ctx: Ctx, rows: Customer[], pkgs: Pkg[], title = '🧾 แจ้งต่อเมล'): LineMsg | null {
  const lines = billLines(ctx, rows, pkgs);
  if (!lines.length) return null;
  const total = lines.reduce((a, l) => a + l.price, 0);
  const t = (text: string, o: Record<string, unknown> = {}) => ({ type: 'text', text, size: 'sm', wrap: true, ...o });
  const earliest = lines.reduce((a, l) => (l.c.expires_on < a ? l.c.expires_on : a), lines[0].c.expires_on);
  const items = lines.map(({ c, pkg, fee, price }) => {
    const left = daysLeft(c.expires_on);
    const when = c.removed_at ? wordsOf(c).removed : left > 0 ? `หมด ${dateTh(c.expires_on, false)}` : left === 0 ? 'หมดวันนี้' : `หมดแล้ว ${dateTh(c.expires_on, false)}`;
    return { type: 'box', layout: 'vertical', margin: 'md', contents: [
      { type: 'box', layout: 'horizontal', contents: [t(c.customer_email, { weight: 'bold', flex: 5 }), t(baht(price), { align: 'end', flex: 2, weight: 'bold' })] },
      t([pkg.name, isMain(c) ? 'แอคหลัก' : '', when, fee.fee ? `รวม${fee.why} ${baht(fee.fee)}` : ''].filter(Boolean).join(' · '), { size: 'xs', color: left <= 0 || fee.fee ? '#d14343' : '#8a8a8a' }),
    ] };
  });
  return {
    type: 'flex', altText: `แจ้งต่อเมล ${lines.length} รายการ ยอดรวม ${baht(total)}`,
    contents: {
      type: 'bubble', size: 'mega',
      body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        { type: 'text', text: title, weight: 'bold', size: 'lg' },
        t(`มี ${lines.length} รายการที่ต้องต่อ`, { color: '#8a8a8a' }),
        { type: 'separator', margin: 'md' }, ...items, { type: 'separator', margin: 'lg' },
        { type: 'box', layout: 'horizontal', margin: 'md', contents: [
          { type: 'text', text: 'ยอดรวม', weight: 'bold' },
          { type: 'text', text: baht(total), weight: 'bold', align: 'end', color: '#ec4899', size: 'lg' },
        ] },
        t(`แจ้งต่อภายใน ${dateTh(addDays(earliest, ctx.s.grace_days), false)} เพื่อไม่ให้มีค่าต่อช้า`, { size: 'xs', color: '#8a8a8a' }),
      ] },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        { type: 'button', style: 'primary', color: '#ec4899', height: 'sm',
          action: { type: 'postback', label: `ชำระทั้งหมด ${baht(total)}`.slice(0, 40), data: `a=rnall&r=${shortIds(lines.map((l) => l.c))}`, displayText: `ต่อทั้งหมด ${lines.length} รายการ ${baht(total)}` } },
        { type: 'button', style: 'secondary', height: 'sm',
          action: { type: 'postback', label: lines.some((l) => canChange(ctx, l.c)) ? 'ต่อทีละเมล / เปลี่ยนแพ็กเกจ' : 'ต่อทีละเมล', data: `a=one&r=${shortIds(lines.map((l) => l.c))}`, displayText: 'ต่อทีละเมล' } },
      ] },
    },
  };
}

// ---------------------------------------------------------------- QR พร้อมเพย์ (EMVCo)
export function promptpayPayload(id: string, amount: number): string | null {
  const target = id.replace(/\D/g, '');
  const f = (tag: string, v: string) => tag + String(v.length).padStart(2, '0') + v;
  const acc = target.length === 10 ? f('01', ('0066' + target.slice(1)).padStart(13, '0'))
    : target.length === 13 ? f('02', target) : target.length === 15 ? f('03', target) : null;
  if (!acc) return null;
  const body = f('00', '01') + f('01', '12') + f('29', f('00', 'A000000677010111') + acc) + f('58', 'TH') + f('53', '764') + f('54', amount.toFixed(2)) + '6304';
  let crc = 0xffff;
  for (let i = 0; i < body.length; i++) {
    crc ^= body.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return body + crc.toString(16).toUpperCase().padStart(4, '0');
}
export const hasPromptpay = (s: RenewSettings) => /^(\d{10}|\d{13}|\d{15})$/.test(s.promptpay_id.replace(/\D/g, ''));

/** ลายเซ็นลิงก์รูป QR (กันคนเดา id รายการแล้วดูยอด/เบอร์พร้อมเพย์ร้าน) */
export function qrSig(paymentId: string): string {
  const k = createHash('sha256').update('sysrent-renew-qr:' + (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '')).digest();
  return createHmac('sha256', k).update(paymentId).digest('hex').slice(0, 24);
}

// ---------------------------------------------------------------- การจ่ายเงิน
type NewPay = { id: string; amount: number; pkg: Pkg; fee: { fee: number; why: string }; months?: number };

/** ลูกค้ากดปุ่มแพ็กเกจ → สร้างรายการรอจ่าย (ยกเลิกรายการรอจ่ายเดิมของรายการนี้) */
export async function createPayment(ctx: Ctx, c: Customer, pkg: Pkg, uid: string, months = 1): Promise<NewPay | { error: string }> {
  if (!pkg.active) return { error: 'แพ็กเกจนี้ปิดไปแล้ว กรุณาเลือกแพ็กเกจอื่น หรือติดต่อแอดมิน' };
  // ต่อหลายเดือน: ราคาตามที่ร้านตั้ง (ร้านลบตัวเลือกนี้ไปแล้ว = ทำรายการไม่ได้)
  const term = months > 1 ? termsOf(ctx, c, pkg.id).find((t) => t.months === months) : null;
  if (months > 1 && !term) return { error: 'ตัวเลือกต่อหลายเดือนนี้ปิดไปแล้ว กรุณาพิมพ์ "ต่อเมล" แล้วเลือกใหม่ค่ะ' };
  const f = feeOf(ctx, c);
  const amount = Math.round(((term?.price ?? pkg.price) + f.fee) * 100) / 100;
  const db = admin();
  await db.from('renew_payments').update({ status: 'cancelled' }).eq('customer_id', c.id).eq('status', 'pending');
  const ttl = hasPromptpay(ctx.s) ? QR_TTL_MS : NOQR_TTL_MS;
  const { data, error } = await db.from('renew_payments').insert({
    tenant_id: ctx.shop.id, customer_id: c.id, package_id: pkg.id, line_user_id: uid, amount, fee: f.fee, readd: f.readd,
    expires_at: new Date(Date.now() + ttl).toISOString(),
    // จำนวนเดือนเก็บใน items (0044) — รายการเดือนเดียวไม่ต้องมี
    ...(term ? { items: [{ customer_id: c.id, package_id: pkg.id, price: amount, fee: f.fee, readd: f.readd, months }] satisfies PayItem[] } : {}),
  }).select('id').single();
  if (error || !data) {
    if (term && error && /items/.test(error.message)) return { error: 'ยังต่อหลายเดือนไม่ได้ กรุณาเลือกต่อทีละเดือนค่ะ' };   // ยังไม่รัน 0044
    return { error: 'ทำรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้งค่ะ' };
  }
  return { id: data.id as string, amount, pkg, fee: f, months };
}

/** ข้อความชำระเงิน: QR ยอดพอดี (มีพร้อมเพย์) หรือข้อความบอกช่องทางโอนของร้าน */
export function paymentMessages(ctx: Ctx, pay: NewPay, c: Customer): LineMsg[] {
  return payBlock(ctx, pay.id, {
    email: c.customer_email, items: `แพ็กเกจ: ${pkgLabel(pay.pkg.name, pay.months)} (${pay.pkg.days * (pay.months ?? 1)} วัน)`,
    fee_line: pay.fee.fee > 0 ? `ค่า${pay.fee.why}: ${baht(pay.fee.fee)}\n` : '', amount: baht(pay.amount),
  });
}
/** ตัวแปรของข้อความบอกยอดโอน (ร้านแก้ข้อความได้ · key 'pay') */
export type PayVars = { email: string; items: string; fee_line: string; amount: string };

/** ใบแจ้งยอดรวม: กด "ชำระทั้งหมด" → รายการรอจ่ายเดียว (items = ทุกเมล) · ยกเลิกรายการรอจ่ายเดิมของเมลเหล่านั้น */
export async function createPaymentMulti(ctx: Ctx, rows: Customer[], pkgs: Pkg[], uid: string): Promise<{ id: string; amount: number; pv: PayVars } | { error: string }> {
  const lines = billLines(ctx, rows, pkgs);
  if (!lines.length) return { error: 'ยังไม่มีแพ็กเกจให้ต่อ กรุณาทักแอดมินค่ะ' };
  const amount = Math.round(lines.reduce((a, l) => a + l.price, 0) * 100) / 100;
  const items: PayItem[] = lines.map((l) => ({ customer_id: l.c.id, package_id: l.pkg.id, price: l.price, fee: l.fee.fee, readd: l.fee.readd }));
  const db = admin();
  await db.from('renew_payments').update({ status: 'cancelled' }).in('customer_id', lines.map((l) => l.c.id)).eq('status', 'pending');
  const { data, error } = await db.from('renew_payments').insert({
    tenant_id: ctx.shop.id, customer_id: lines[0].c.id, package_id: null, line_user_id: uid, amount,
    fee: items.reduce((a, i) => a + i.fee, 0), readd: items.some((i) => i.readd), items,
    expires_at: new Date(Date.now() + (hasPromptpay(ctx.s) ? QR_TTL_MS : NOQR_TTL_MS)).toISOString(),
  }).select('id').single();
  if (error || !data) {
    if (error && /items/.test(error.message)) return { error: 'ยังชำระรวมไม่ได้ กรุณากด "ต่อทีละเมล" ค่ะ' };   // ยังไม่รัน 0044
    return { error: 'ทำรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้งค่ะ' };
  }
  const pv: PayVars = { email: `${lines.length} รายการ`, items: lines.map((l) => `• ${l.c.customer_email} · ${l.pkg.name} ${baht(l.price)}`).join('\n'), fee_line: '', amount: baht(amount) };
  return { id: data.id as string, amount, pv };
}

/** QR ยอดพอดี (มีพร้อมเพย์) หรือช่องทางโอนของร้าน + ข้อความบอกยอดโอน (ร้านแก้ได้ · key 'pay') */
export function payBlock(ctx: Ctx, payId: string, v: PayVars): LineMsg[] {
  const after_slip = ctx.s.slip_mode !== 'chat' ? 'ระบบจะต่ออายุให้อัตโนมัติ' : 'ตรวจสลิปแล้วแอดมินจะยืนยันการต่ออายุให้ค่ะ';
  const base = shopUrl(ctx.shop);
  if (hasPromptpay(ctx.s) && base) {
    const url = `${base}/api/renew/qr/${payId}?t=${qrSig(payId)}`;
    const how_to_pay = `สแกน QR ด้านบนจ่ายยอดนี้พอดี${ctx.s.pay_name ? ` (ชื่อบัญชี ${ctx.s.pay_name})` : ''} · QR ใช้ได้ ${QR_TTL_MS / 60_000} นาที`;
    return [{ type: 'image', originalContentUrl: url, previewImageUrl: url }, lineText(msg(ctx, 'pay', { ...v, how_to_pay, after_slip }))];
  }
  const how = ctx.s.pay_note.trim() || (ctx.s.pay_name ? `ชื่อบัญชี ${ctx.s.pay_name}` : 'กรุณาโอนตามช่องทางของร้าน');
  return [lineText(msg(ctx, 'pay', { ...v, how_to_pay: `ช่องทางโอน (ภายใน 24 ชม.):\n${how}`, after_slip }))];
}

const liveSince = () => new Date(Date.now() - SLIP_GRACE_MS).toISOString();

/**
 * ลูกค้ากดต่ออายุซ้ำ: ส่งสลิปแล้ว / เพิ่งต่อเสร็จ = ตอบตามสถานะ (กันโอนซ้ำ) · ยังรอจ่ายแพ็กเดิม = ส่งช่องทางเดิมอีกครั้ง
 * null = ทำรายการใหม่ได้
 */
export async function busyReply(ctx: Ctx, c: Customer, packageId: string, pkgs: Pkg[], months = 1): Promise<LineMsg[] | null> {
  const db = admin();
  const { data: p } = await db.from('renew_payments').select('*').eq('customer_id', c.id)
    .or(`status.eq.slip,and(status.eq.pending,expires_at.gt.${liveSince()})`).order('created_at', { ascending: false }).limit(1).maybeSingle();
  const pay = p as Payment | null;
  if (pay?.status === 'slip') return [lineText(msg(ctx, 'wait_approve', { email: c.customer_email }))];
  if (pay && pay.package_id === packageId && (itemsOf(pay)[0]?.months ?? 1) === months) {
    const pkg = pkgs.find((x) => x.id === pay.package_id);
    if (pkg) return paymentMessages(ctx, { id: pay.id, amount: Number(pay.amount), pkg, fee: { fee: Number(pay.fee), why: feeOf(ctx, c).why || 'ค่าธรรมเนียม' }, months }, c);
  }
  const { data: done } = await db.from('renew_payments').select('id').eq('customer_id', c.id).eq('status', 'paid')
    .gt('paid_at', new Date(Date.now() - 86_400_000).toISOString()).limit(1);
  if (done?.length) return [lineText(msg(ctx, 'already_renewed', { email: c.customer_email, expiry: dateTh(c.expires_on) }))];
  return null;
}

/** รายการรอจ่ายล่าสุดของลูกค้า (ยังส่งสลิปได้) */
export async function pendingPayment(ctx: Ctx, uid: string): Promise<Payment | null> {
  const { data } = await admin().from('renew_payments').select('*').eq('tenant_id', ctx.shop.id).eq('line_user_id', uid)
    .eq('status', 'pending').gt('expires_at', liveSince()).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return (data as Payment | null) ?? null;
}

const pkgName = (pkgs: Pkg[], id: string | null) => pkgs.find((p) => p.id === id)?.name ?? '-';
const famLine = (c: Customer) => isMain(c) ? 'ประเภท: แอคหลัก' : 'fam: ' + (c.shop_email || '-');
/** รายการต่อของรายการชำระเงิน (ใบรวมหลายเมล หรือรายการเดียว) */
export const itemsOf = (pay: Pick<Payment, 'items' | 'customer_id' | 'package_id' | 'amount' | 'fee' | 'readd'>): PayItem[] => pay.items?.length ? pay.items
  : [{ customer_id: pay.customer_id, package_id: pay.package_id, price: Number(pay.amount), fee: Number(pay.fee), readd: pay.readd }];

/** จ่ายแล้ว → ต่อวันทุกเมลในรายการ + แจ้งแอดมิน · คืนข้อความหาลูกค้า */
async function applyPaid(ctx: Ctx, pay: Payment, via: string, untils: Record<string, string> = {}): Promise<{ text: string; until: string | null }> {
  const pkgs = await packages(ctx.shop.id);
  const done: { c: Customer; until: string; readd: boolean; pkg?: Pkg }[] = [];
  for (const it of itemsOf(pay)) {
    const c = await getCustomer(ctx.shop.id, it.customer_id);
    if (!c) continue;
    const p = pkgs.find((x) => x.id === it.package_id);
    const months = it.months ?? 1;
    const pkg = p && months > 1 ? { ...p, name: pkgLabel(p.name, months) } : p;
    // untils = แอดมินแก้วันหมดอายุเองตอนกดยืนยันรับเงิน (ต่อช้า / ต่อล่วงหน้า แต่อยากได้วันที่เดิม)
    done.push({ c, pkg, readd: it.readd, until: await extend(ctx, c, it.package_id, (p?.days ?? 30) * months, untils[c.id]) });
  }
  if (!done.length) return { text: 'ชำระเรียบร้อยแล้วค่ะ แอดมินจะตรวจสอบรายการให้นะคะ', until: null };
  const info = done.flatMap((d) => [`${wordsOf(d.c).acct}ลูกค้า: ${d.c.customer_email} · ${famLine(d.c)}`, `  แพ็กเกจ ${d.pkg?.name ?? '-'} · ใช้ได้ถึง ${dateTh(d.until)}`]);
  info.push(`ยอดรวม ${baht(Number(pay.amount))}${done.length > 1 ? ` (${done.length} รายการ)` : ''}`);
  const back = done.filter((d) => d.readd);
  if (back.length) {
    await notifyAdmin(ctx, `➕ ลูกค้าต่อหลังหมดสิทธิ์ — ${[...new Set(back.map((d) => (isMain(d.c) ? 'เปิดแอคคืน' : 'เชิญเมลกลับเข้า fam')))].join(' / ')}`,
      [...info, `⚠️ ระบบต่อวันให้แล้ว แต่ต้อง${back.map((d) => `${isMain(d.c) ? 'เปิดแอคคืนให้' : 'เชิญกลับเข้า fam'} ${d.c.customer_email}`).join(', ')} เอง`]);
  } else await notifyAdmin(ctx, `🔁 ลูกค้าต่อเมลแล้ว (${via})`, info);
  return { text: renewedManyText(ctx, done), until: done[0].until };
}

/** โหมด chat: ลูกค้าส่งสลิป → ทำเครื่องหมาย "ส่งสลิปแล้ว" แล้วแจ้งแอดมินให้กดยืนยัน · false = ทำไปแล้ว */
export async function markSlipReceived(ctx: Ctx, pay: Payment): Promise<boolean> {
  const { data } = await admin().from('renew_payments').update({ status: 'slip', last_error: null }).eq('id', pay.id).eq('status', 'pending').select('id');
  if (!data?.length) return false;
  const pkgs = await packages(ctx.shop.id);
  const rows = await Promise.all(itemsOf(pay).map(async (it) => ({ it, c: await getCustomer(ctx.shop.id, it.customer_id) })));
  await notifyAdmin(ctx, '📩 ลูกค้าส่งสลิปค่าต่อเมล — ตรวจสลิปแล้วกดยืนยัน', [
    ...rows.map(({ it, c }) => `${c?.customer_email ?? '-'} · ${c ? famLine(c) : '-'} · ${pkgLabel(pkgName(pkgs, it.package_id), it.months)}`), `ยอดรวม ${baht(Number(pay.amount))}`,
    'ถ้าสลิปผ่าน → หลังบ้าน → แจ้งต่อเมล → กด "ยืนยันรับเงิน" ระบบจะต่อวันและแจ้งลูกค้าให้เอง',
  ]);
  return true;
}

/** แอดมินยืนยันว่าได้เงินแล้ว → ปิดรายการ + ต่อวัน + แจ้งลูกค้า */
export async function confirmPayment(ctx: Ctx, paymentId: string, untils: Record<string, string> = {}): Promise<{ ok: true; until: string } | { ok: false; error: string }> {
  const db = admin();
  const { data } = await db.from('renew_payments').update({ status: 'paid', paid_at: new Date().toISOString() })
    .eq('id', paymentId).eq('tenant_id', ctx.shop.id).in('status', ['slip', 'pending']).select('*');
  const pay = (data?.[0] as Payment | undefined);
  if (!pay) return { ok: false, error: 'รายการนี้ยืนยันไปแล้ว หรือถูกยกเลิกแล้ว' };
  const r = await applyPaid(ctx, pay, 'แอดมินยืนยันรับเงิน', untils);
  if (!r.until) return { ok: false, error: 'ไม่พบลูกค้าของรายการนี้' };
  if (pay.line_user_id) await linePush(ctx, pay.line_user_id, [lineText(r.text)]);
  return { ok: true, until: r.until };
}

/** ก่อนกด "ยืนยันรับเงิน": แต่ละเมลจะได้วันหมดอายุใหม่วันไหน (แอดมินแก้ได้ก่อนยืนยัน) */
export async function previewPayment(ctx: Ctx, paymentId: string) {
  const { data } = await admin().from('renew_payments').select('*').eq('id', paymentId).eq('tenant_id', ctx.shop.id).in('status', ['slip', 'pending']).maybeSingle();
  const pay = data as Payment | null;
  if (!pay) return null;
  const pkgs = await packages(ctx.shop.id);
  const out: { customer_id: string; email: string; package: string; expires_on: string; until: string }[] = [];
  for (const it of itemsOf(pay)) {
    const c = await getCustomer(ctx.shop.id, it.customer_id);
    if (!c) continue;
    const p = pkgs.find((x) => x.id === it.package_id);
    const months = it.months ?? 1;
    out.push({ customer_id: c.id, email: c.customer_email, package: p ? pkgLabel(p.name, months) : '-', expires_on: c.expires_on, until: nextExpiry(ctx, c, (p?.days ?? 30) * months) });
  }
  return out;
}

export async function rejectPayment(ctx: Ctx, paymentId: string): Promise<boolean> {
  const { data } = await admin().from('renew_payments').update({ status: 'rejected' }).eq('id', paymentId).eq('tenant_id', ctx.shop.id).in('status', ['slip', 'pending']).select('customer_id, line_user_id');
  const row = data?.[0];
  if (!row) return false;
  await linePush(ctx, row.line_user_id as string, [lineText(msg(ctx, 'slip_rejected'))]);
  return true;
}

// ---------------------------------------------------------------- ผลตรวจสลิป
type SlipRes = { ok: true; data: Record<string, unknown> } | { ok: false; config?: boolean; retry?: boolean; message: string };

// ---------------------------------------------------------------- SysRent ตรวจให้ (SlipOK ของ SysRent)
const SYSRENT_OWNER_SIDE = new Set([1001, 1002, 1003, 1004]);   // ตั้งค่า / แพ็กเกจ / โควตาของ SysRent → แอดมินตรวจเอง
/** เลขบัญชี/พร้อมเพย์ของร้าน (ใช้ยืนยันว่าสลิปโอนเข้าร้านนี้จริง) */
const shopAccounts = (s: RenewSettings) => [s.promptpay_id, ...s.receiver_account.split(/[\s,]+/).map((x) => x.split(':').pop() ?? '')]
  .map((x) => x.replace(/\D/g, '')).filter((x) => x.length >= 6);

async function sysrentCheck(ctx: Ctx, img: Buffer): Promise<SlipRes> {
  const nums = shopAccounts(ctx.s);
  if (!nums.length) return { ok: false, config: true, message: 'ร้านยังไม่ได้ใส่พร้อมเพย์ / บัญชีรับเงิน (ระบบใช้ตรวจว่าสลิปโอนเข้าบัญชีร้าน)' };
  const key = createHash('sha256').update('sysrent-slip:' + (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '')).digest('hex');
  const png = img[0] === 0x89 && img[1] === 0x50;
  const fd = new FormData();
  fd.append('file', new Blob([new Uint8Array(img)], { type: png ? 'image/png' : 'image/jpeg' }), png ? 'slip.png' : 'slip.jpg');
  fd.append('tenant', ctx.shop.id);   // คิดค่าตรวจ 0.30 บาท/ครั้ง จากกระเป๋าเงิน SysRent ของเจ้าของร้าน
  let j: { ok?: boolean; config?: boolean; low_balance?: boolean; code?: number | null; message?: string; retryable?: boolean;
    data?: { transRef?: string; transTimestamp?: string; amount?: number; receiver?: { account?: { value?: string }; proxy?: { value?: string } } } } | null = null;
  try {
    const r = await fetch(`${process.env.SYSRENT_INTERNAL_URL || 'http://127.0.0.1:3000'}/api/internal/slip-check`, {
      method: 'POST', headers: { 'x-internal-key': key }, body: fd, signal: AbortSignal.timeout(25_000), cache: 'no-store',
    });
    j = await r.json().catch(() => null);
    if (r.status === 403) return { ok: false, config: true, message: 'เชื่อมระบบตรวจสลิปของ SysRent ไม่ได้ (กุญแจไม่ตรง)' };
  } catch (e) {
    console.error('[renew] sysrent slip-check failed', (e as Error).message);
  }
  if (!j) return { ok: false, retry: true, message: 'ระบบตรวจสลิปขัดข้องชั่วคราว กรุณาส่งสลิปอีกครั้งในอีกสักครู่' };
  if (j.low_balance) return { ok: false, config: true, message: j.message || 'ยอดในกระเป๋าเงิน SysRent ไม่พอค่าตรวจสลิป' };
  if (j.config || (typeof j.code === 'number' && SYSRENT_OWNER_SIDE.has(j.code))) return { ok: false, config: true, message: j.message && j.config ? j.message : `ระบบตรวจสลิปของ SysRent ใช้ไม่ได้ชั่วคราว${j.code ? ` (code ${j.code})` : ''}` };
  if (!j.ok || !j.data) return { ok: false, retry: !!j.retryable, message: j.message || 'ตรวจสลิปไม่ผ่าน' };
  // ผู้รับในสลิปถูกปิดบางหลัก (เช่น xxx-x-x5678-x) → เลขที่เห็นต้องอยู่ในเลขบัญชี/พร้อมเพย์ของร้าน
  const seen = [j.data.receiver?.account?.value, j.data.receiver?.proxy?.value].map((v) => (v ?? '').replace(/\D/g, '')).filter((v) => v.length >= 3);
  if (!seen.length) return { ok: false, config: true, message: 'อ่านบัญชีผู้รับในสลิปไม่ได้ — แอดมินตรวจเอง' };
  if (!seen.some((v) => nums.some((n) => n.includes(v)))) return { ok: false, retry: false, message: 'บัญชีผู้รับในสลิปไม่ใช่บัญชีของร้าน' };
  return { ok: true, data: { amount: j.data.amount, dateTime: j.data.transTimestamp, transRef: j.data.transRef } };
}

/** โหมด sysrent: ลูกค้าส่งรูปสลิป → SysRent ตรวจ (SlipOK) → ต่ออายุ · คืนข้อความตอบกลับ */
export async function handleSlip(ctx: Ctx, pay: Payment, img: Buffer): Promise<LineMsg[]> {
  const db = admin();
  const amount = Number(pay.amount);
  const fail = async (m: string, count = true) => {
    await db.from('renew_payments').update({ last_error: m.slice(0, 490), ...(count ? { attempts: pay.attempts + 1 } : {}) }).eq('id', pay.id);
    return [lineText(msg(ctx, 'slip_failed', { reason: m, amount: baht(amount) }))];
  };
  if (pay.attempts >= MAX_ATTEMPT) return [lineText('ส่งสลิปเกินจำนวนครั้งที่กำหนด กรุณาทักแอดมินพร้อมสลิปค่ะ')];

  const res = await sysrentCheck(ctx, img);
  if (!res.ok) {
    if (res.config) {
      await notifyAdmin(ctx, '🚨 ตรวจสลิปอัตโนมัติไม่ได้ — แอดมินตรวจเอง', [res.message, `ลูกค้ารอต่ออายุอยู่ ยอด ${baht(amount)} — ตรวจสลิปเอง แล้วกด "ยืนยันรับเงิน" ในหลังบ้าน`]);
      await db.from('renew_payments').update({ status: 'slip', last_error: res.message.slice(0, 490) }).eq('id', pay.id).eq('status', 'pending');
      return [lineText(msg(ctx, 'slip_manual', { amount: baht(amount) }))];
    }
    return fail(res.message, !res.retry);
  }
  const d = res.data;
  const slipAmount = Number(d.amount ?? 0);
  const extra = ctx.s.amount_extra;
  if (slipAmount + 0.005 < amount || slipAmount - amount > extra + 0.005) {
    return fail(`ยอดในสลิป ${baht(slipAmount)} ไม่ตรงกับยอดที่ต้องโอน ${baht(amount)}${extra > 0 ? ` (เกินได้ไม่เกิน ${baht(extra)})` : ''}`);
  }
  const paidTs = Date.parse(String(d.dateTime ?? ''));
  if (!Number.isFinite(paidTs)) return fail('อ่านเวลาโอนในสลิปไม่ได้');
  if (paidTs < Date.parse(pay.created_at) - 5 * 60_000) return fail('สลิปนี้โอนก่อนกดเลือกแพ็กเกจ ใช้กับรายการนี้ไม่ได้');
  const transRef = String(d.transRef ?? '').slice(0, 64);
  if (!transRef) return fail('อ่านเลขอ้างอิงในสลิปไม่ได้');

  // ปิดรายการ (เปลี่ยนสถานะได้ครั้งเดียว · trans_ref ซ้ำในร้าน = สลิปเคยใช้แล้ว)
  const { data: claimed, error } = await db.from('renew_payments').update({ status: 'paid', paid_at: new Date().toISOString(), trans_ref: transRef })
    .eq('id', pay.id).eq('status', 'pending').select('id');
  if (error) return fail('สลิปนี้ถูกใช้ไปแล้ว');
  if (!claimed?.length) return [lineText('รายการนี้ชำระเรียบร้อยแล้วค่ะ')];

  return [lineText((await applyPaid(ctx, pay, 'จ่ายผ่าน LINE')).text)];
}

// ---------------------------------------------------------------- ส่งการ์ดเตือน (cron / ปุ่ม "ส่งเตือนตอนนี้")
/** ส่งการ์ดเตือนหาลูกค้า · ส่งไม่ได้ = คืนเหตุผล */
export async function sendReminder(ctx: Ctx, c: Customer, pkgs: Pkg[]): Promise<{ ok: boolean; why?: string }> {
  if (!c.line_user_id) return { ok: false, why: `ยังไม่ผูกแชท — ส่งรหัส ${c.link_code} ให้ลูกค้าพิมพ์ในแชท LINE ร้าน` };
  const msg = flexMessage(ctx, [c], pkgs);
  const r = msg ? await linePush(ctx, c.line_user_id, [msg]) : { ok: false, error: 'สร้างการ์ดไม่ได้' };
  return r.ok ? { ok: true } : { ok: false, why: `LINE ส่งไม่ผ่าน: ${r.error} (ลูกค้าบล็อก LINE ร้าน หรือโควตาข้อความหมด)` };
}

/** งานเป็นรอบของ 1 ร้าน: เตือนก่อนหมดอายุ · แจ้งเลยกำหนด · ปิดรายการรอจ่ายที่หมดเวลา */
export async function sweep(ctx: Ctx) {
  const db = admin();
  const out = { reminded: 0, unlinked: 0, lapsed: 0, expired_pay: 0 };
  const inWindow = inRemindWindow(ctx.s);
  const pkgs = inWindow ? await packages(ctx.shop.id) : [];

  if (inWindow) {
    // 1) ใกล้หมด → เตือนครั้งเดียวต่อรอบหมดอายุ (เตือนได้ถึงวันหลังหมดอายุ 1 วัน)
    const { data } = await db.from('renew_customers').select(CUSTOMER_COLS).eq('tenant_id', ctx.shop.id).eq('status', 'active').is('removed_at', null)
      .lte('expires_on', todayTh(ctx.s.remind_days)).gte('expires_on', todayTh(-1)).limit(60);
    const claimed: Customer[] = [];
    for (const c of ((data ?? []) as Customer[]).filter((c) => c.reminded_for !== c.expires_on)) {
      const { data: claim } = await db.from('renew_customers').update({ reminded_for: c.expires_on }).eq('id', c.id)
        .or(`reminded_for.is.null,reminded_for.neq.${c.expires_on}`).select('id');
      if (claim?.length) claimed.push(c);
    }
    // 1 LINE หลายเมล → ใบแจ้งยอดรวมใบเดียว (ข้อความเดียว จ่าย QR เดียว) + เมลอื่นของคนนั้นที่ถึงกำหนดอยู่แล้วแต่ยังไม่จ่าย
    const groups = new Map<string, Customer[]>();
    for (const c of claimed) { const k = c.line_user_id ?? `none:${c.id}`; groups.set(k, [...(groups.get(k) ?? []), c]); }
    for (const [k, rows] of groups) {
      const uid = k.startsWith('none:') ? null : k;
      let all = rows;
      if (uid) {
        const { data: more } = await db.from('renew_customers').select(CUSTOMER_COLS).eq('tenant_id', ctx.shop.id).eq('line_user_id', uid).eq('status', 'active')
          .lte('expires_on', todayTh(ctx.s.remind_days)).order('expires_on').limit(10);
        const ids = new Set(rows.map((r) => r.id));
        all = [...rows, ...((more ?? []) as Customer[]).filter((r) => !ids.has(r.id))].sort((a, b) => a.expires_on.localeCompare(b.expires_on)).slice(0, 10);
      }
      const msg = uid ? (all.length > 1 ? billMessage(ctx, all, pkgs) : flexMessage(ctx, all, pkgs)) : null;
      const r = !uid ? { ok: false, error: '' } : msg ? await linePush(ctx, uid, [msg]) : { ok: false, error: 'สร้างการ์ดไม่ได้ (ยังไม่มีแพ็กเกจ)' };
      if (r.ok) {
        out.reminded += rows.length;
        await log(ctx, all.length > 1 ? `📨 ส่งใบแจ้งยอดรวม ${all.length} รายการแล้ว` : '📨 ส่งการ์ดเตือนแล้ว',
          all.map((c) => `${wordsOf(c).acct}ลูกค้า: ${c.customer_email}${c.line_name ? ` (LINE: ${c.line_name})` : ''} · หมด ${dateTh(c.expires_on)}`));
        continue;
      }
      out.unlinked += rows.length;
      for (const c of rows) {
        await notifyAdmin(ctx, '📭 เตือนต่อเมลทาง LINE ไม่ได้', [`${wordsOf(c).acct}ลูกค้า: ${c.customer_email}`, famLine(c), 'หมดอายุ ' + dateTh(c.expires_on),
          !uid ? `ยังไม่ผูกแชท — ส่งรหัส ${c.link_code} ให้ลูกค้าพิมพ์ในแชท LINE ร้าน` : `LINE ส่งไม่ผ่าน: ${r.error} (ลูกค้าบล็อก LINE ร้าน หรือโควตาข้อความหมด)`]);
      }
    }

    // 2) เลยกำหนดต่อแล้ว ยังไม่ต่อ → บอกร้านให้ลบเมลออกจาก fam (ครั้งเดียวต่อรอบ)
    const { data: late } = await db.from('renew_customers').select(CUSTOMER_COLS).eq('tenant_id', ctx.shop.id).eq('status', 'active').is('removed_at', null)
      .lt('expires_on', todayTh(-ctx.s.grace_days)).limit(60);
    for (const c of ((late ?? []) as Customer[]).filter((c) => c.lapsed_for !== c.expires_on)) {
      const { data: claim } = await db.from('renew_customers').update({ lapsed_for: c.expires_on }).eq('id', c.id)
        .or(`lapsed_for.is.null,lapsed_for.neq.${c.expires_on}`).select('id');
      if (!claim?.length) continue;
      out.lapsed++;
      const w = wordsOf(c);
      await notifyAdmin(ctx, `⌛ เลยกำหนดต่อแล้ว ลูกค้ายังไม่ต่อ — ${isMain(c) ? 'ระงับแอคหลักได้' : 'ลบเมลออกได้'}`, [
        `${w.acct}ลูกค้า: ${c.customer_email}`, famLine(c), `หมดเมื่อ ${dateTh(c.expires_on)} · กำหนดต่อ ${dateTh(deadline(ctx, c))}`,
        `${isMain(c) ? 'เปลี่ยนรหัส / ระงับแอค' : 'ลบเมลลูกค้าออกจาก fam'} แล้วกด "${w.doneBtn}" ในหลังบ้าน (ถ้ามาต่อทีหลังคิด +${baht(ctx.s.removed_fee)})`,
      ]);
    }
  }

  // 3) รายการรอจ่ายที่หมดเวลาแล้ว
  const { data: exp } = await db.from('renew_payments').update({ status: 'expired' }).eq('tenant_id', ctx.shop.id).eq('status', 'pending').lt('expires_at', liveSince()).select('id');
  out.expired_pay = exp?.length ?? 0;
  await db.from('renew_settings').update({ last_cron: new Date().toISOString() }).eq('tenant_id', ctx.shop.id);
  return out;
}

/** ทุกร้านที่มีฟังก์ชันแจ้งต่อเมลที่ยังไม่หมดอายุ (เรียกจาก /api/internal/renew-cron) */
export async function sweepAll() {
  const db = admin();
  const { data: rows } = await db.from('tenant_addons').select('tenant_id').eq('kind', 'renew').gt('expires_at', new Date().toISOString());
  const ids = [...new Set((rows ?? []).map((r) => r.tenant_id as string))];
  if (!ids.length) return { shops: 0, reminded: 0, lapsed: 0 };
  const { data: shops } = await db.from('otp_tenants').select('id, slug, shop_name, active').in('id', ids);
  const tot = { shops: 0, reminded: 0, lapsed: 0 };
  for (const shop of (shops ?? []) as (Shop & { active: boolean })[]) {
    if (!shop.active) continue;
    try {
      const ctx = await loadCtx(shop);
      if (!ctx) continue;
      const r = await sweep(ctx);
      tot.shops++; tot.reminded += r.reminded; tot.lapsed += r.lapsed;
    } catch (e) {
      console.error('[renew] sweep failed', shop.slug, (e as Error).message);
    }
  }
  return tot;
}
