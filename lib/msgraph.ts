import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { admin } from '@/lib/supabase';
import { decryptSecret, encryptSecret } from '@/lib/crypto';

/**
 * Hotmail / Outlook ผ่าน Microsoft Graph (OAuth) — ใช้ได้กับบัญชี Microsoft ส่วนบุคคล (consumers)
 *
 * ใช้ Microsoft App ตัวเดียวของ SysRent (ตั้งใน .env ฝั่ง server) ร้านไม่ต้องสร้าง Azure App เอง
 * Client Secret จึงไม่เคยถูกส่งไปหน้าเว็บ และไม่ได้เก็บกระจายอยู่ในแต่ละร้าน
 *
 * MS_REDIRECT_URI: ลิงก์ callback กลางลิงก์เดียว (เช่น https://auth.sysrent.shop/api/ms/callback)
 *   ร้านแต่ละร้านอยู่คนละ subdomain แต่ Azure ต้องลงทะเบียน Redirect URI ทีละลิงก์ → ใช้ลิงก์กลางแล้วส่งต่อเข้าร้าน
 *   ไม่ตั้ง = ใช้ https://<host ปัจจุบัน>/api/manage/microsoft/callback (ใช้ตอนทดสอบร้านเดียว)
 */
const AUTH_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize';
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const SCOPE = 'offline_access Mail.Read openid profile email';

/** own = Microsoft App ของร้านเอง (ลงทะเบียน Redirect URI เป็นโดเมนร้าน) · false = ตัวกลางของ SysRent */
export type MsApp = { clientId: string; clientSecret: string; own?: boolean };

/** Microsoft App กลางของ SysRent (ตั้งใน .env) — null = ไม่ได้ตั้ง */
export function msApp(): MsApp | null {
  const clientId = process.env.MS_CLIENT_ID?.trim();
  const clientSecret = process.env.MS_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret, own: false } : null;
}

/**
 * Microsoft App ที่ร้านนี้ใช้: ร้านกรอกเองในหน้า "ตั้งค่า API" (secret เข้ารหัสในฐานข้อมูล)
 * ถ้าร้านไม่ได้กรอก → ใช้ตัวกลางของ SysRent · ไม่มีทั้งคู่ = null (ปุ่มเชื่อมต่อ Hotmail ถูกปิด)
 */
export async function tenantMsApp(tenantId: string): Promise<MsApp | null> {
  const { data } = await admin().from('otp_tenants').select('ms_client_id, ms_client_secret_enc').eq('id', tenantId).maybeSingle();
  if (data?.ms_client_id && data.ms_client_secret_enc) {
    try { return { clientId: data.ms_client_id as string, clientSecret: decryptSecret(data.ms_client_secret_enc as string), own: true }; }
    catch { /* ถอดรหัสไม่ได้ (OTP_ENC_KEY เปลี่ยน) → ลองตัวกลาง */ }
  }
  return msApp();
}

/**
 * ลิงก์ที่ Microsoft ส่งกลับหลังล็อกอิน — ต้องตรงกับที่ลงทะเบียนใน Azure ของ App นั้น
 * App ของร้านเอง (ตั้งไว้ก่อนมีตัวกลาง) ลงทะเบียนโดเมนร้าน → ใช้ callback ของร้านเสมอ
 * ตัวกลาง → MS_REDIRECT_URI (ลิงก์กลางลิงก์เดียว) · ไม่ตั้ง = callback ของร้าน
 */
export const redirectUri = (host: string, app?: Pick<MsApp, 'own'>) =>
  (!app?.own && process.env.MS_REDIRECT_URI?.trim()) || `https://${host}/api/manage/microsoft/callback`;

function stateSecret() { return process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'dev-secret'; }
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** state = slug.nonce.sig — เซ็น HMAC ผูกกับร้าน (ปลอมไม่ได้) และมี slug ไว้ให้ callback กลางส่งต่อถูกร้าน */
export function makeState(tenantId: string, slug: string): string {
  const nonce = randomBytes(16).toString('hex');
  const sig = createHmac('sha256', stateSecret()).update(`${tenantId}.${slug}.${nonce}`).digest('hex');
  return `${slug}.${nonce}.${sig}`;
}
export function stateSlug(state: string): string | null {
  const slug = state.split('.')[0] ?? '';
  return SLUG.test(slug) ? slug : null;
}
export function checkState(tenantId: string, state: string): boolean {
  const [slug, nonce, sig] = state.split('.');
  if (!slug || !nonce || !sig) return false;
  const want = createHmac('sha256', stateSecret()).update(`${tenantId}.${slug}.${nonce}`).digest('hex');
  const a = Buffer.from(sig), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function authorizeUrl(app: MsApp, host: string, state: string, loginHint?: string): string {
  const q = new URLSearchParams({
    client_id: app.clientId, response_type: 'code', redirect_uri: redirectUri(host, app), response_mode: 'query',
    scope: SCOPE, state, prompt: 'select_account',
    // เชื่อมใหม่ทีละกล่อง: กรอกอีเมลให้ในหน้าล็อกอิน Microsoft (ใส่แค่รหัสผ่าน)
    ...(loginHint ? { login_hint: loginHint } : {}),
  });
  return `${AUTH_URL}?${q}`;
}

type TokenRes = { access_token?: string; refresh_token?: string; id_token?: string; error?: string; error_description?: string };

/**
 * สิทธิ์ใช้ไม่ได้จริง (refresh token หมดอายุ / ถูกยกเลิก / App ไม่ตรง) → ต้องเชื่อมใหม่
 * ส่วน error อื่น (Microsoft ตอบช้า / 429 ขอถี่ / 5xx / เน็ตสะดุด) = ชั่วคราว ห้ามติดป้าย "ต้องเชื่อมใหม่"
 */
export class GraphAuthError extends Error {}
const AUTH_CODES = new Set(['invalid_grant', 'invalid_client', 'unauthorized_client', 'interaction_required', 'consent_required']);

async function tokenCall(body: Record<string, string>): Promise<TokenRes> {
  const r = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...body, scope: SCOPE }), signal: AbortSignal.timeout(15_000),
  });
  const j = (await r.json().catch(() => ({}))) as TokenRes;
  if (!r.ok) {
    const msg = j.error_description?.split('\r\n')[0] ?? `HTTP ${r.status}`;
    if (r.status < 500 && r.status !== 429 && (AUTH_CODES.has(j.error ?? '') || /AADSTS(70000|700082|70008|50173|65001|7000215|7000222|700016)/.test(msg))) throw new GraphAuthError(msg);
    throw new Error(msg);
  }
  return j;
}

export async function exchangeCode(app: MsApp, code: string, host: string) {
  const t = await tokenCall({ client_id: app.clientId, client_secret: app.clientSecret, code, grant_type: 'authorization_code', redirect_uri: redirectUri(host, app) });
  let email = '';
  if (t.id_token) {
    try {
      const p = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url').toString('utf8'));
      email = String(p.email || p.preferred_username || '').toLowerCase();
    } catch { /* ignore */ }
  }
  return { refresh: t.refresh_token ?? '', access: t.access_token ?? '', email };
}

export type GraphMsg = { subject: string; from: string; date: Date; html: string; to: string[] };

/** อ่านอีเมลล่าสุดของกล่องที่เชื่อมผ่าน Graph (หมุน refresh token ใหม่เก็บกลับทุกครั้ง) */
/** access token ที่ขอแล้ว เก็บไว้ใช้ซ้ำจนใกล้หมดอายุ (~1 ชม.) — เดิมขอใหม่ + เขียนฐานข้อมูลทุกครั้งที่ค้นหา */
const tokens = new Map<string, { access: string; exp: number }>();
const knownOk = new Set<string>();

/** บันทึกสถานะกล่อง (ใช้ได้ / ต้องเชื่อมใหม่) — ฐานข้อมูลยังไม่รัน 0022 ก็ไม่ล้ม */
export async function markGraphBox(id: string, ok: boolean, error = '') {
  if (ok && knownOk.has(id)) return;
  if (ok) knownOk.add(id); else knownOk.delete(id);
  await admin().from('otp_mailboxes').update({ ms_status: ok ? 'ok' : 'broken', ms_error: ok ? null : error.slice(0, 300), ms_checked_at: new Date().toISOString() })
    .eq('id', id).then(() => {}, () => {});
}

/**
 * ขอ access token ของกล่อง (ต่ออายุ refresh token ไปในตัว — Microsoft ให้ใหม่ทุกครั้ง เก็บกลับเข้ารหัส)
 * force = ขอใหม่แม้มีตัวที่ยังไม่หมดอายุ (ใช้ตอนตรวจ/ต่ออายุรายวัน)
 */
const inflight = new Map<string, Promise<string | null>>();

/** เชื่อมกล่องใหม่แล้ว → ทิ้ง token เก่าที่จำไว้ */
export function forgetGraphToken(id: string) { tokens.delete(id); knownOk.delete(id); }

export async function graphAccess(box: { id: string; refresh_enc: string }, app: { clientId: string; clientSecret: string }, force = false): Promise<string | null> {
  const cached = tokens.get(box.id);
  if (!force && cached && cached.exp > Date.now()) return cached.access;
  // ลูกค้าหลายคนค้นพร้อมกัน → ขอ token ครั้งเดียว (เดิมยิงขอพร้อมกันหลายครั้ง ได้ refresh token ใหม่ทับกันไปมา)
  const running = inflight.get(box.id);
  if (running) return running;
  const p = refreshAccess(box, app).finally(() => inflight.delete(box.id));
  inflight.set(box.id, p);
  return p;
}

async function refreshAccess(box: { id: string; refresh_enc: string }, app: { clientId: string; clientSecret: string }): Promise<string | null> {
  // อ่าน refresh token ล่าสุดจากฐานข้อมูล (ค่าที่ส่งมาอาจเก่า ถ้าเพิ่งหมุนไปในคำขออื่น)
  const { data: fresh } = await admin().from('otp_mailboxes').select('refresh_enc').eq('id', box.id).maybeSingle();
  const refreshEnc = (fresh?.refresh_enc as string | null) || box.refresh_enc;
  const t = await tokenCall({ client_id: app.clientId, client_secret: app.clientSecret, refresh_token: decryptSecret(refreshEnc), grant_type: 'refresh_token' });
  if (!t.access_token) return null;
  if (t.refresh_token) {
    await admin().from('otp_mailboxes').update({ refresh_enc: encryptSecret(t.refresh_token) }).eq('id', box.id);
  }
  tokens.set(box.id, { access: t.access_token, exp: Date.now() + 50 * 60_000 });
  return t.access_token;
}

export async function graphRecent(box: { id: string; email: string; refresh_enc: string }, app: { clientId: string; clientSecret: string }, top = 10): Promise<GraphMsg[]> {
  const q = new URLSearchParams({ $top: String(top), $orderby: 'receivedDateTime desc', $select: 'subject,from,receivedDateTime,body,toRecipients,ccRecipients' });
  const read = async (force: boolean) => {
    const tok = await graphAccess(box, app, force);
    if (!tok) throw new GraphAuthError('Microsoft ไม่ให้ access token');
    return fetch(`https://graph.microsoft.com/v1.0/me/messages?${q}`, { headers: { Authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(15_000) });
  };
  let r = await read(false);
  if (r.status === 401) { tokens.delete(box.id); r = await read(true); }   // token ที่จำไว้หมดอายุก่อนเวลา → ขอใหม่แล้วลองอีกครั้งทันที
  if (r.status === 401 || r.status === 403) throw new GraphAuthError(`Graph HTTP ${r.status}`);
  if (!r.ok) throw new Error(`Graph HTTP ${r.status}`);   // 429 / 5xx = ชั่วคราว
  type Addr = { emailAddress?: { address?: string; name?: string } };
  const j = (await r.json()) as { value?: { subject?: string; from?: Addr; receivedDateTime?: string; body?: { content?: string; contentType?: string }; toRecipients?: Addr[]; ccRecipients?: Addr[] }[] };
  return (j.value ?? []).map((m) => {
    const fa = m.from?.emailAddress;
    const body = m.body?.content ?? '';
    return {
      subject: m.subject ?? '',
      from: fa ? (fa.name ? `${fa.name} <${fa.address ?? ''}>` : fa.address ?? '') : '',
      date: new Date(m.receivedDateTime ?? 0),
      html: m.body?.contentType === 'text' ? `<pre style="font-family:system-ui;white-space:pre-wrap;padding:16px">${body.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>` : body,
      to: [...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].map((a) => (a.emailAddress?.address ?? '').toLowerCase()).filter(Boolean),
    };
  });
}
