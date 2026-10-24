import 'server-only';
import { admin } from '@/lib/supabase';
import { encryptSecret } from '@/lib/crypto';

/**
 * นำเข้าข้อมูลจากเว็บเก่า (admin.php): config.json หรือไฟล์ .sql ที่ Export จาก phpMyAdmin
 * - ไม่ทับชื่อร้าน / โลโก้ / บัญชีแอดมินปัจจุบัน
 * - อีเมลลูกค้าที่ซ้ำจะถูกอัปเดตตามไฟล์ / แอปที่ชื่อซ้ำจะใช้ของเดิม / API ที่ token ซ้ำจะข้าม
 */
type Row = Record<string, unknown>;
export type Legacy = {
  apps: Row[]; imap_emails: Row[]; api_providers: Row[]; gmail_central_accounts: Row[]; maily_central_accounts: Row[];
  api_keys: string[]; ms_client_id?: string; ms_client_secret?: string;
};

export function parseLegacy(raw: string): Legacy {
  raw = raw.replace(/^﻿/, '');
  try {
    const j = JSON.parse(raw) as Row;
    if (j && typeof j === 'object' && ('imap_emails' in j || 'apps' in j)) {
      const ms = (j.microsoft_oauth ?? {}) as Row;
      return {
        apps: arr(j.apps), imap_emails: arr(j.imap_emails), api_providers: arr(j.api_providers),
        gmail_central_accounts: arr(j.gmail_central_accounts).map((g) => ({ email: g.user ?? g.email, password: g.pass ?? g.password })),
        maily_central_accounts: arr(j.maily_central_accounts),
        api_keys: [j.api_key_1, j.api_key_2].filter((x): x is string => typeof x === 'string' && x.trim() !== ''),
        ms_client_id: str(ms.client_id) || undefined, ms_client_secret: str(ms.client_secret) || undefined,
      };
    }
  } catch { /* ไม่ใช่ JSON → ลองแบบ SQL */ }

  const t = sqlInserts(raw);
  if (Object.keys(t).length === 0) throw new Error('ไม่พบข้อมูลในไฟล์ (ตอน Export ให้เลือก Format SQL และติ๊กข้อมูล "data")');
  const s = (t.settings ?? [])[0] ?? {};
  return {
    apps: t.apps ?? [], imap_emails: t.imap_emails ?? [], api_providers: t.api_providers ?? [],
    gmail_central_accounts: t.gmail_central_accounts ?? [],
    maily_central_accounts: t.maily_central_accounts ?? [],
    api_keys: [s.api_key_1, s.api_key_2].filter((x): x is string => typeof x === 'string' && x.trim() !== ''),
    ms_client_id: str(s.ms_client_id) || undefined, ms_client_secret: str(s.ms_client_secret) || undefined,
  };
}

const arr = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Row[] : []);
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
const bool = (v: unknown, def: boolean) => (v === null || v === undefined || v === '' ? def : !(v === false || v === 0 || v === '0' || v === 'false'));
const HEX = /^#[0-9a-fA-F]{6}$/;

/** อ่านคำสั่ง INSERT INTO `table` (`cols`) VALUES (...),(...); → แถวข้อมูล */
function sqlInserts(sql: string): Record<string, Row[]> {
  const out: Record<string, Row[]> = {};
  const re = /INSERT\s+(?:IGNORE\s+)?INTO\s+`?(\w+)`?\s*\(([^)]*)\)\s*VALUES\s*/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql))) {
    const table = m[1].toLowerCase();
    const cols = m[2].split(',').map((c) => c.trim().replace(/`/g, ''));
    let i = re.lastIndex;
    const rows: Row[] = [];
    while (i < sql.length) {
      while (/\s|,/.test(sql[i] ?? '')) i++;
      if (sql[i] !== '(') break;
      i++;
      const vals: unknown[] = [];
      for (;;) {
        while (/\s/.test(sql[i])) i++;
        if (sql[i] === "'") {
          let s = ''; i++;
          while (i < sql.length) {
            const c = sql[i];
            if (c === '\\') { const n = sql[i + 1]; s += n === 'n' ? '\n' : n === 'r' ? '\r' : n === 't' ? '\t' : n === '0' ? '\0' : n; i += 2; continue; }
            if (c === "'" && sql[i + 1] === "'") { s += "'"; i += 2; continue; }
            if (c === "'") { i++; break; }
            s += c; i++;
          }
          vals.push(s);
        } else {
          let s = '';
          while (i < sql.length && sql[i] !== ',' && sql[i] !== ')') s += sql[i++];
          s = s.trim();
          vals.push(/^null$/i.test(s) ? null : /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s);
        }
        while (/\s/.test(sql[i])) i++;
        if (sql[i] === ',') { i++; continue; }
        if (sql[i] === ')') { i++; break; }
        break;
      }
      const row: Row = {};
      cols.forEach((c, k) => { row[c] = vals[k]; });
      rows.push(row);
      while (/\s/.test(sql[i] ?? '')) i++;
      if (sql[i] === ';') break;
    }
    re.lastIndex = i;
    (out[table] ??= []).push(...rows);
  }
  return out;
}

export async function importLegacy(tenantId: string, data: Legacy) {
  const db = admin();
  const count = { แอป: 0, อีเมลลูกค้า: 0, กล่องอีเมล: 0, API: 0 };

  // ---- แอป ----
  const { data: curApps } = await db.from('otp_apps').select('id, name').eq('tenant_id', tenantId);
  const byName = new Map((curApps ?? []).map((a) => [String(a.name).toLowerCase(), a.id as string]));
  const appMap = new Map<string, string>(); // id เก่า → id ใหม่
  let sort = (curApps ?? []).length;
  for (const a of data.apps) {
    const name = str(a.name).slice(0, 40);
    if (!name) continue;
    let id = byName.get(name.toLowerCase());
    if (!id) {
      const logo = str(a.logo_path);
      const { data: made } = await db.from('otp_apps').insert({
        tenant_id: tenantId, name, code: str(a.code).slice(0, 6) || null, keywords: str(a.keywords).toLowerCase().slice(0, 120),
        logo_path: /^https?:\/\//i.test(logo) || (/^data:image\//i.test(logo) && logo.length < 600_000) ? logo : null,
        bg_color: HEX.test(str(a.bg_color)) ? str(a.bg_color) : '#F0F7FF',
        border_color: HEX.test(str(a.border_color)) ? str(a.border_color) : '#D6E9FF',
        sort: ++sort, active: bool(a.active, true),
      }).select('id').single();
      if (!made) continue;
      id = made.id as string; byName.set(name.toLowerCase(), id); count['แอป']++;
    }
    if (a.id !== undefined) appMap.set(str(a.id), id);
  }

  // ---- API ----
  const { data: curApi } = await db.from('otp_api_providers').select('token').eq('tenant_id', tenantId);
  const tokens = new Set((curApi ?? []).map((x) => String(x.token)));
  const apis = [...data.api_providers.map((p) => ({ name: str(p.name), type: str(p.type), token: str(p.token) || str(p.url) })),
    ...data.api_keys.map((k, i) => ({ name: `Maily Key ${i + 1} (นำเข้า)`, type: 'maily', token: k.trim() }))];
  for (const p of apis) {
    if (!p.token || tokens.has(p.token)) continue;
    const type = ['maily', 'cloud_run', 'custom'].includes(p.type) ? p.type : 'maily';
    const { error } = await db.from('otp_api_providers').insert({ tenant_id: tenantId, name: (p.name || 'API (นำเข้า)').slice(0, 80), type, token: p.token.slice(0, 400) });
    if (!error) { tokens.add(p.token); count.API++; }
  }

  // ---- Microsoft App ----
  if (data.ms_client_id && data.ms_client_secret) {
    const { data: t } = await db.from('otp_tenants').select('ms_client_id').eq('id', tenantId).maybeSingle();
    if (!t?.ms_client_id) await db.from('otp_tenants').update({ ms_client_id: data.ms_client_id, ms_client_secret_enc: encryptSecret(data.ms_client_secret) }).eq('id', tenantId);
  }

  // ---- กล่องอีเมล (ของร้าน) ----
  const { data: curBox } = await db.from('otp_mailboxes').select('email, provider').eq('tenant_id', tenantId);
  const boxKey = new Set((curBox ?? []).map((b) => `${b.provider}|${String(b.email).toLowerCase()}`));
  async function addBox(email: string, provider: 'imap' | 'graph' | 'maily', host: string, port: number, secret: string) {
    const k = `${provider}|${email}`;
    if (!email || (!secret && provider !== 'maily') || boxKey.has(k)) return;
    const { error } = await db.from('otp_mailboxes').insert({
      tenant_id: tenantId, email, host, port, provider,
      pass_enc: provider === 'imap' ? encryptSecret(secret) : null,
      refresh_enc: provider === 'graph' ? encryptSecret(secret) : null,
    });
    if (!error) { boxKey.add(k); count['กล่องอีเมล']++; }
  }
  for (const g of data.gmail_central_accounts) await addBox(str(g.email).toLowerCase(), 'imap', 'imap.gmail.com', 993, str(g.password));

  // ---- กล่องอีเมล Maily.space (ตาราง maily_central_accounts) — ไม่มีรหัสผ่าน อ่านผ่าน API Key ของร้าน ----
  for (const m of data.maily_central_accounts) {
    const email = str(m.email ?? m.user ?? m.mail ?? m.address).toLowerCase();
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) await addBox(email, 'maily', 'api.maily.space', 443, '');
    // ถ้าแถวนี้มี API Key ติดมา → เพิ่มเป็น API ของร้าน (ซ้ำจะข้าม)
    const key = str(m.api_key ?? m.token ?? m.key);
    if (key && !tokens.has(key)) {
      const { error } = await db.from('otp_api_providers').insert({ tenant_id: tenantId, name: `Maily ${email || 'Key'} (นำเข้า)`.slice(0, 80), type: 'maily', token: key.slice(0, 400) });
      if (!error) { tokens.add(key); count['API']++; }
    }
  }

  // ---- อีเมลลูกค้า ----
  for (const e of data.imap_emails) {
    const email = str(e.email).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) continue;
    const pin = str(e.access_pin).replace(/\D/g, '');
    const row = {
      tenant_id: tenantId, email,
      access_pin: pin.length === 4 ? pin : '',
      app_id: appMap.get(str(e.app_id)) ?? null,
      netflix_4digit: bool(e.netflix_otp_4digit, false),
      netflix_6digit_allowed: bool(e.netflix_6digit_allowed, true),
      active: bool(e.active, true),
    };
    // unique index เป็น lower(email) → ใช้ select แล้ว update/insert (upsert onConflict ใช้กับ index แบบ expression ไม่ได้)
    const { data: ex } = await db.from('otp_accounts').select('id').eq('tenant_id', tenantId).eq('email', email).maybeSingle();
    const r = ex ? await db.from('otp_accounts').update(row).eq('id', ex.id) : await db.from('otp_accounts').insert(row);
    if (r.error) {
      if (/does not exist|schema cache/i.test(r.error.message)) throw new Error('ยังไม่ได้สร้างตาราง (รัน 0006_customer_accounts.sql)');
      continue;
    }
    count['อีเมลลูกค้า']++;

    const provider = str(e.provider);
    const host = str(e.host);
    if (provider === 'microsoft_graph' && str(e.refresh_token)) await addBox(email, 'graph', 'graph.microsoft.com', 443, str(e.refresh_token));
    else if ((provider === 'gmail' || provider === 'hotmail') && str(e.password)) {
      await addBox(email, 'imap', host || (provider === 'gmail' ? 'imap.gmail.com' : 'outlook.office365.com'), Number(e.port) || 993, str(e.password));
    }
  }
  return count;
}
