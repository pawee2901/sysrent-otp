import { NextResponse } from 'next/server';
import { z } from 'zod';
import { headers } from 'next/headers';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { encryptSecret } from '@/lib/crypto';
import { MSG_MAX, RENEW_MSGS, type MsgKey } from '@/lib/renew-messages';
import {
  CUSTOMER_COLS, confirmPayment, dateTh, extend, getCustomer, lineBotInfo, linePush, lineText, linkCodeText, loadCtx, log, newAdminCode,
  newLinkCode, packages, rejectPayment, renewAddon, renewedText, sendReminder, todayTh, type Ctx,
  FAM_MAX, loadFams, saveFams, saveCardButtons, saveChangeFlags, saveTerms, saveRenewFrom, previewPayment, TERM_MAX,
} from '@/lib/renew';
import { CARD_BTN_MAX, cardLinkOk } from '@/lib/renew-messages';

export const dynamic = 'force-dynamic';

const SYSRENT = process.env.SYSRENT_URL ?? 'https://sysrent.shop';
const err = (error: string, status = 400) => NextResponse.json({ error }, { status });
const MIGRATE = 'ระบบแจ้งต่อเมลยังไม่เปิด (ผู้ดูแล SysRent ต้องรัน 0041_renew_addon.sql)';

/** ลิงก์ที่เซิร์ฟเวอร์จะ POST ไปหา: https เท่านั้น และห้ามชี้เข้าเครื่องภายใน */
const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$|.*\.local$|.*\.internal$)/i;
const httpsUrl = z.string().trim().max(500).refine((u) => {
  if (!u) return true;
  try { const x = new URL(u); return x.protocol === 'https:' && !PRIVATE_HOST.test(x.hostname); } catch { return false; }
}, 'ลิงก์ต้องขึ้นต้นด้วย https://');
const money = z.number().min(0).max(100000);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'วันที่ไม่ถูกต้อง');
const uuid = z.string().regex(/^[0-9a-f-]{36}$/i);

const schema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('settings'),
    line_token: z.string().trim().max(400).optional(), line_secret: z.string().trim().max(100).optional(),   // ว่าง/ไม่ส่ง = คงค่าเดิม
    line_oa_id: z.string().trim().max(60), forward_webhook: httpsUrl,
    slip_mode: z.enum(['chat', 'sysrent']), slip2go_url: httpsUrl, slip2go_secret: z.string().trim().max(400).optional(),
    promptpay_id: z.string().trim().max(20).refine((v) => !v || /^(\d{10}|\d{13}|\d{15})$/.test(v.replace(/\D/g, '')), 'พร้อมเพย์ต้องเป็นเบอร์ 10 หลัก / เลข 13 หลัก / e-Wallet 15 หลัก'),
    pay_name: z.string().trim().max(100), pay_note: z.string().trim().max(500), receiver_account: z.string().trim().max(300),
    amount_extra: money, remind_days: z.number().int().min(0).max(30), remind_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'เวลาไม่ถูกต้อง'),
    grace_days: z.number().int().min(0).max(60), late_fee: money, removed_fee: money, fam_size: z.number().int().min(1).max(50),
    change_customer: z.boolean().optional(), change_agent: z.boolean().optional(),   // ปุ่ม "เปลี่ยนเป็น…" ในการ์ดเตือน (0050)
  }),
  z.object({ action: z.literal('test_line') }),
  // ข้อความที่บอทส่งให้ลูกค้า (ว่าง = ใช้ข้อความตั้งต้น) — key ต้องอยู่ใน RENEW_MSGS
  z.object({ action: z.literal('messages'), messages: z.record(z.string().max(MSG_MAX)) }),
  z.object({ action: z.literal('new_admin_code') }),
  z.object({ action: z.literal('change_flags'), change_customer: z.boolean().optional(), change_agent: z.boolean().optional() }),
  // ปุ่มเพิ่มเติมบนการ์ดเตือน (ร้านตั้งเอง)
  z.object({ action: z.literal('card_buttons'), buttons: z.array(z.object({
    label: z.string().trim().min(1, 'ใส่ชื่อปุ่ม').max(40, 'ชื่อปุ่มยาวได้ไม่เกิน 40 ตัวอักษร'), kind: z.enum(['link', 'text']), value: z.string().trim().min(1, 'ใส่ลิงก์ / ข้อความของปุ่ม').max(1000),
  }).refine((b) => b.kind === 'text' ? b.value.length <= 300 : cardLinkOk(b.value), 'ลิงก์ต้องขึ้นต้นด้วย https:// · tel: · line:// (ข้อความไม่เกิน 300 ตัวอักษร)')).max(CARD_BTN_MAX, `เพิ่มได้สูงสุด ${CARD_BTN_MAX} ปุ่ม`) }),
  z.object({ action: z.literal('clear_admins') }),
  z.object({ action: z.literal('pkg_save'), id: uuid.optional(), name: z.string().trim().min(1, 'ใส่ชื่อแพ็กเกจ').max(40), price: money, agent_price: money.nullable().optional(), days: z.number().int().min(1).max(3660), active: z.boolean(), sort: z.number().int().min(0).max(9999).default(100) }),
  z.object({ action: z.literal('pkg_delete'), id: uuid }),
  z.object({
    action: z.literal('cust_save'), id: uuid.optional(), customer_email: z.string().trim().toLowerCase().email('อีเมลลูกค้าไม่ถูกต้อง').max(191),
    shop_email: z.string().trim().toLowerCase().max(191), package_id: uuid.nullable(), expires_on: ymd, note: z.string().trim().max(500),
    kind: z.enum(['fam', 'main']).default('fam'),   // fam = อยู่ในเมลร้าน · main = แอคหลัก (0044)
    tier: z.enum(['customer', 'agent']).default('customer'),   // ตัวแทนได้ราคาตัวแทน (0050)
  }),
  z.object({ action: z.literal('cust_delete'), id: uuid }),
  // แฟมของร้าน: id ว่าง = เพิ่มใหม่ · เปลี่ยนเมลแฟม = ย้ายลูกค้าในแฟมเดิมไปเมลใหม่ด้วย
  z.object({
    action: z.literal('fam_save'), id: z.string().regex(/^[a-z0-9]{6,24}$/i).optional(),
    email: z.string().trim().toLowerCase().min(3, 'ใส่เมลแฟม').max(191), label: z.string().trim().max(40).default(''),
    size: z.number().int().min(0).max(50).default(0), note: z.string().trim().max(200).default(''),
  }),
  z.object({ action: z.literal('fam_delete'), id: z.string().regex(/^[a-z0-9]{6,24}$/i) }),
  z.object({ action: z.literal('cust_op'), id: uuid, op: z.enum(['renew', 'remind', 'removed', 'unremove', 'unbind', 'stop', 'resume']), package_id: uuid.nullable().optional(), notify: z.boolean().optional(), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  // until = วันหมดอายุที่แอดมินแก้เองตอนยืนยัน (key = id ลูกค้า) · ไม่ส่ง = ตามการตั้งค่า
  z.object({ action: z.literal('pay_confirm'), id: uuid, until: z.record(uuid, ymd).optional() }),
  z.object({ action: z.literal('pay_preview'), id: uuid }),
  z.object({ action: z.literal('pkg_terms'), id: uuid, terms: z.array(z.object({ months: z.number().int().min(2, 'จำนวนเดือนต้อง 2 ขึ้นไป').max(24), price: money, agent_price: money.nullable() })).max(TERM_MAX) }),
  z.object({ action: z.literal('renew_from'), value: z.enum(['auto', 'expiry']) }),
  z.object({ action: z.literal('pay_reject'), id: uuid }),
]);

async function guard() {
  const t = await requireManager();
  if (!t) return { res: err('ไม่มีสิทธิ์', 403) };
  const addon = await renewAddon(t.id);
  const ctx = await loadCtx({ id: t.id, slug: t.slug, shop_name: t.shop_name });
  return { t, addon, ctx };
}

/** ข้อมูลทั้งหมดของแท็บ "แจ้งต่อเมล" (ค่าลับส่งแค่สถานะว่าตั้งแล้วหรือยัง) */
export async function GET() {
  const g = await guard();
  if ('res' in g) return g.res;
  const { t, addon, ctx } = g;
  const buyUrl = `${SYSRENT}/account/addons/${t.id}`;
  if (!ctx) return NextResponse.json({ ready: false, owned: addon.live, expires_at: addon.expires_at, buyUrl, error: MIGRATE });
  const db = admin();
  const [pkgs, cust, pays, logs, admins, fams] = await Promise.all([
    packages(t.id),
    db.from('renew_customers').select(CUSTOMER_COLS).eq('tenant_id', t.id).order('expires_on').limit(2000),
    db.from('renew_payments').select('*').eq('tenant_id', t.id)   // * = มี items (ใบแจ้งยอดรวม · 0044) ถ้ารันแล้ว
      .in('status', ['slip', 'pending']).gt('expires_at', new Date(Date.now() - 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(200),
    db.from('renew_log').select('id, created_at, title, body').eq('tenant_id', t.id).order('id', { ascending: false }).limit(60),
    db.from('renew_contacts').select('display_name').eq('tenant_id', t.id).eq('is_admin', true),
    loadFams(t.id),
  ]);
  const host = (await headers()).get('host') ?? '';
  const { s } = ctx;
  return NextResponse.json({
    ready: true, owned: addon.live, expires_at: addon.expires_at, buyUrl, today: todayTh(),
    webhookUrl: `https://${host}/api/renew/line`,
    settings: {
      has_token: !!s.line_token, has_secret: !!s.line_secret, has_slip2go: !!s.slip2go_secret,
      line_oa_id: s.line_oa_id, forward_webhook: s.forward_webhook, slip_mode: s.slip_mode, slip2go_url: s.slip2go_url,
      promptpay_id: s.promptpay_id, pay_name: s.pay_name, pay_note: s.pay_note, receiver_account: s.receiver_account, amount_extra: s.amount_extra,
      remind_days: s.remind_days, remind_time: s.remind_time, grace_days: s.grace_days, late_fee: s.late_fee, removed_fee: s.removed_fee, fam_size: s.fam_size,
      admin_code: s.admin_code, last_cron: s.last_cron, change_customer: s.change_customer, change_agent: s.change_agent,
    },
    messages: s.messages,   // ข้อความที่ร้านแก้เอง (ว่าง = ข้อความตั้งต้น)
    card_buttons: s.card_buttons,
    terms: s.terms, renew_from: s.renew_from,
    line_add_friend: s.line_oa_id ? `https://line.me/R/ti/p/${encodeURIComponent(s.line_oa_id.startsWith('@') ? s.line_oa_id : '@' + s.line_oa_id)}` : '',
    admins: (admins.data ?? []).map((a) => a.display_name as string),
    packages: pkgs,
    fams,
    customers: cust.data ?? [],
    payments: (pays.data ?? []).map((p) => ({ ...p, amount: Number(p.amount), fee: Number(p.fee) })),
    logs: logs.data ?? [],
  });
}

export async function POST(req: Request) {
  const g = await guard();
  if ('res' in g) return g.res;
  const { t, addon, ctx } = g;
  if (!ctx) return err(MIGRATE, 500);
  if (!addon.live) return err('ฟังก์ชันแจ้งต่อเมลยังไม่ได้ซื้อ หรือหมดอายุแล้ว — ซื้อ/ต่ออายุได้ที่เว็บ SysRent', 403);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return err(parsed.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง');
  const d = parsed.data;
  const db = admin();
  const now = new Date().toISOString();

  switch (d.action) {
    case 'settings': {
      const { action: _a, line_token, line_secret, slip2go_secret, change_customer, change_agent, ...rest } = d;
      const upd: Record<string, unknown> = { ...rest, promptpay_id: rest.promptpay_id.replace(/\D/g, ''), updated_at: now };
      if (line_token) upd.line_token_enc = encryptSecret(line_token);
      if (line_secret) upd.line_secret_enc = encryptSecret(line_secret);
      if (slip2go_secret) upd.slip2go_secret_enc = encryptSecret(slip2go_secret);
      if (rest.forward_webhook && new URL(rest.forward_webhook).pathname.startsWith('/api/renew/line')) return err('Webhook เดิมต้องเป็นลิงก์ของบริการอื่น (ไม่ใช่ลิงก์ของระบบนี้)');
      const { error } = await db.from('renew_settings').update(upd).eq('tenant_id', t.id);
      if (!error && (change_customer !== undefined || change_agent !== undefined) && !(await saveChangeFlags(t.id, { change_customer, change_agent }))) {
        return err('บันทึกแล้ว ยกเว้นการเปิด/ปิด "เปลี่ยนแพ็กเกจ" — ลองกดบันทึกอีกครั้ง', 500);
      }
      if (error && /slip_mode/.test(error.message)) return err('ตัวเลือก "SysRent ตรวจให้" ยังไม่เปิด (ผู้ดูแล SysRent ต้องรัน 0043_renew_slip_sysrent.sql) — เลือกแบบอื่นไปก่อน', 500);
      return error ? err('บันทึกไม่สำเร็จ', 500) : NextResponse.json({ ok: true });
    }
    case 'messages': {
      const clean = Object.fromEntries(Object.entries(d.messages)
        .filter(([k, v]) => k in RENEW_MSGS && v.trim() && v.trim() !== RENEW_MSGS[k as MsgKey].def)
        .map(([k, v]) => [k, v.trim().slice(0, RENEW_MSGS[k as MsgKey].max ?? MSG_MAX)]));
      const { error } = await db.from('renew_settings').update({ messages: clean, updated_at: now }).eq('tenant_id', t.id);
      if (error) return err(/messages/.test(error.message) ? 'แก้ข้อความยังไม่เปิด (ผู้ดูแล SysRent ต้องรัน 0046_renew_messages.sql)' : 'บันทึกไม่สำเร็จ', 500);
      return NextResponse.json({ ok: true });
    }
    case 'change_flags': {
      return (await saveChangeFlags(t.id, { change_customer: d.change_customer, change_agent: d.change_agent })) ? NextResponse.json({ ok: true }) : err('บันทึกไม่สำเร็จ', 500);
    }
    case 'card_buttons': {
      return (await saveCardButtons(t.id, d.buttons)) ? NextResponse.json({ ok: true }) : err('บันทึกปุ่มไม่สำเร็จ', 500);
    }
    case 'test_line': {
      const r = await lineBotInfo(ctx);
      return r.ok ? NextResponse.json({ ok: true, name: r.name }) : err(r.error ?? 'เชื่อมต่อ LINE ไม่ได้');
    }
    case 'new_admin_code': {
      const code = newAdminCode();
      await db.from('renew_settings').update({ admin_code: code }).eq('tenant_id', t.id);
      return NextResponse.json({ ok: true, admin_code: code });
    }
    case 'clear_admins': {
      await db.from('renew_contacts').update({ is_admin: false }).eq('tenant_id', t.id);
      return NextResponse.json({ ok: true });
    }
    case 'pkg_save': {
      const base = { name: d.name, price: d.price, days: d.days, active: d.active, sort: d.sort };
      const agent = d.agent_price === undefined ? {} : { agent_price: d.agent_price };   // null = ราคาเดียวกับลูกค้า
      const write = (row: Record<string, unknown>) => d.id
        ? db.from('renew_packages').update(row).eq('id', d.id).eq('tenant_id', t.id)
        : db.from('renew_packages').insert({ ...row, tenant_id: t.id });
      let { error } = await write({ ...base, ...agent });
      if (error && /agent_price/.test(error.message)) {   // ยังไม่รัน 0050
        if (d.agent_price !== null && d.agent_price !== undefined) return err('ราคาตัวแทนยังไม่เปิด (ผู้ดูแล SysRent ต้องรัน 0050_renew_agent.sql) — เว้นว่างไว้ก่อน', 500);
        ({ error } = await write(base));
      }
      return error ? err('บันทึกแพ็กเกจไม่สำเร็จ', 500) : NextResponse.json({ ok: true });
    }
    case 'pkg_delete': {
      const { error } = await db.from('renew_packages').delete().eq('id', d.id).eq('tenant_id', t.id);
      return error ? err('ลบไม่สำเร็จ', 500) : NextResponse.json({ ok: true });
    }
    case 'cust_save': {
      if (d.package_id && !(await packages(t.id)).some((p) => p.id === d.package_id)) return err('ไม่พบแพ็กเกจนี้');
      // แอคหลักไม่อยู่ใน fam ของร้าน → ไม่เก็บเมลร้าน
      const row = { customer_email: d.customer_email, shop_email: d.kind === 'main' ? '' : d.shop_email, package_id: d.package_id, expires_on: d.expires_on, note: d.note, updated_at: now, kind: d.kind, tier: d.tier };
      /*
       * คอลัมน์ใหม่ที่อาจยังไม่ได้รัน: kind (0044) · tier (0050) — ขาดคอลัมน์ไหน ตัดคอลัมน์นั้นออกแล้วบันทึกใหม่
       * ยกเว้นค่าที่ต้องใช้คอลัมน์นั้นจริง (แอคหลัก / ตัวแทน) → บอกให้รัน
       */
      const NEED: Record<'kind' | 'tier', { used: boolean; msg: string }> = {
        kind: { used: d.kind === 'main', msg: 'ประเภท "แอคหลัก" ยังไม่เปิด (ผู้ดูแล SysRent ต้องรัน 0044_renew_kind_bill.sql) — เลือกแฟมไปก่อน' },
        tier: { used: d.tier === 'agent', msg: 'ประเภท "ตัวแทน" ยังไม่เปิด (ผู้ดูแล SysRent ต้องรัน 0050_renew_agent.sql) — เลือกลูกค้าไปก่อน' },
      };
      type Res = { data?: { id: string } | null; error: { message: string } | null };
      async function tolerant(write: (r: Record<string, unknown>) => PromiseLike<Res>): Promise<Res | { stop: string }> {
        const cur: Record<string, unknown> = { ...row };
        for (let i = 0; i < 3; i++) {
          const res = await write(cur);
          const col = res.error ? (['kind', 'tier'] as const).find((k) => k in cur && res.error!.message.includes(k)) : undefined;
          if (!col) return res;
          if (NEED[col].used) return { stop: NEED[col].msg };
          delete cur[col];
        }
        return write(cur);
      }
      if (d.id) {
        const old = await getCustomer(t.id, d.id);
        if (!old) return err('ไม่พบลูกค้า', 404);
        // เปลี่ยนวันหมดอายุ = เริ่มรอบเตือนใหม่
        const reset = old.expires_on !== d.expires_on ? { reminded_for: null, lapsed_for: null } : {};
        const r = await tolerant((v) => db.from('renew_customers').update({ ...v, ...reset }).eq('id', d.id!).eq('tenant_id', t.id));
        if ('stop' in r) return err(r.stop, 500);
        return r.error ? err('บันทึกไม่สำเร็จ', 500) : NextResponse.json({ ok: true });
      }
      const link_code = await newLinkCode(t.id);
      const r = await tolerant((v) => db.from('renew_customers').insert({ ...v, tenant_id: t.id, link_code }).select('id').single());
      if ('stop' in r) return err(r.stop, 500);
      if (r.error || !r.data) return err('เพิ่มลูกค้าไม่สำเร็จ', 500);
      return NextResponse.json({ ok: true, id: r.data.id, link_code, share: linkCodeText(ctx, { link_code, customer_email: d.customer_email }) });
    }
    case 'fam_save': {
      const fams = await loadFams(t.id);
      const old = d.id ? fams.find((f) => f.id === d.id) : undefined;
      if (d.id && !old) return err('ไม่พบแฟมนี้', 404);
      if (fams.some((f) => f.email === d.email && f.id !== d.id)) return err('มีแฟมเมลนี้อยู่แล้ว');
      if (!old && fams.length >= FAM_MAX) return err(`เพิ่มแฟมได้สูงสุด ${FAM_MAX} แฟม`);
      const row = { id: old?.id ?? '', email: d.email, label: d.label, size: d.size, note: d.note };
      const next = old ? fams.map((f) => (f.id === old.id ? row : f)) : [...fams, row];
      if (!(await saveFams(t.id, next))) return err('บันทึกแฟมไม่สำเร็จ', 500);
      let moved = 0;
      if (old && old.email !== d.email) {   // เปลี่ยนเมลแฟม → ลูกค้าที่อยู่แฟมเดิมย้ายตาม
        const { data } = await db.from('renew_customers').update({ shop_email: d.email, updated_at: now }).eq('tenant_id', t.id).eq('shop_email', old.email).select('id');
        moved = data?.length ?? 0;
      }
      return NextResponse.json({ ok: true, moved });
    }
    case 'fam_delete': {
      const fams = await loadFams(t.id);
      if (!(await saveFams(t.id, fams.filter((f) => f.id !== d.id)))) return err('ลบไม่สำเร็จ', 500);
      return NextResponse.json({ ok: true });
    }
    case 'cust_delete': {
      const { error } = await db.from('renew_customers').delete().eq('id', d.id).eq('tenant_id', t.id);
      return error ? err('ลบไม่สำเร็จ', 500) : NextResponse.json({ ok: true });
    }
    case 'cust_op': return custOp(ctx, d.id, d.op, d.package_id ?? null, d.notify ?? true, d.until);
    case 'pay_preview': {
      const items = await previewPayment(ctx, d.id);
      return items ? NextResponse.json({ ok: true, items }) : err('รายการนี้ยืนยันไปแล้ว หรือถูกยกเลิกแล้ว');
    }
    case 'pkg_terms': {
      if (!(await packages(t.id)).some((p) => p.id === d.id)) return err('ไม่พบแพ็กเกจนี้');
      if (new Set(d.terms.map((x) => x.months)).size !== d.terms.length) return err('จำนวนเดือนซ้ำกัน');
      return (await saveTerms(t.id, d.id, d.terms)) ? NextResponse.json({ ok: true }) : err('บันทึกไม่สำเร็จ', 500);
    }
    case 'renew_from': {
      return (await saveRenewFrom(t.id, d.value)) ? NextResponse.json({ ok: true }) : err('บันทึกไม่สำเร็จ', 500);
    }
    case 'pay_confirm': {
      if (d.until && Object.values(d.until).some((v) => isNaN(Date.parse(v + 'T00:00:00Z')))) return err('วันที่ไม่ถูกต้อง');
      const r = await confirmPayment(ctx, d.id, d.until);
      return r.ok ? NextResponse.json({ ok: true, until: r.until }) : err(r.error);
    }
    case 'pay_reject': {
      const ok = await rejectPayment(ctx, d.id);
      if (ok) await log(ctx, '❌ แอดมินกดสลิปไม่ผ่าน', []);
      return ok ? NextResponse.json({ ok: true }) : err('รายการนี้ปิดไปแล้ว');
    }
  }
}

async function custOp(ctx: Ctx, id: string, op: string, packageId: string | null, notify: boolean, untilDate?: string) {
  const db = admin();
  const c = await getCustomer(ctx.shop.id, id);
  if (!c) return err('ไม่พบลูกค้า', 404);
  const now = new Date().toISOString();
  const upd = (v: Record<string, unknown>) => db.from('renew_customers').update({ ...v, updated_at: now }).eq('id', c.id).eq('tenant_id', ctx.shop.id);

  if (op === 'renew') {   // แอดมินต่อเอง (ลูกค้าโอนนอกระบบ / ตรวจสลิปเอง)
    const pkgs = await packages(ctx.shop.id);
    const pkg = pkgs.find((p) => p.id === (packageId ?? c.package_id));
    if (!pkg) return err('เลือกแพ็กเกจที่จะต่อก่อน');
    if (untilDate && isNaN(Date.parse(untilDate + 'T00:00:00Z'))) return err('วันที่ไม่ถูกต้อง');
    const until = await extend(ctx, c, pkg.id, pkg.days, untilDate);
    await db.from('renew_payments').update({ status: 'cancelled' }).eq('customer_id', c.id).in('status', ['pending', 'slip']);
    await log(ctx, '🔁 แอดมินต่อเอง', [`เมลลูกค้า: ${c.customer_email}`, `แพ็กเกจ: ${pkg.name}`, `ใช้ได้ถึง ${dateTh(until)}`]);
    if (notify && c.line_user_id) await linePush(ctx, c.line_user_id, [lineText(renewedText(ctx, c, until, !!c.removed_at, pkg.name))]);
    return NextResponse.json({ ok: true, until });
  }
  if (op === 'remind') {
    const r = await sendReminder(ctx, c, await packages(ctx.shop.id));
    if (!r.ok) return err(r.why ?? 'ส่งไม่สำเร็จ');
    await upd({ reminded_for: c.expires_on });
    await log(ctx, '📨 ส่งการ์ดเตือนแล้ว (กดส่งเอง)', [`เมลลูกค้า: ${c.customer_email}`]);
    return NextResponse.json({ ok: true });
  }
  const map: Record<string, Record<string, unknown>> = {
    removed: { removed_at: now },
    unremove: { removed_at: null },
    unbind: { line_user_id: null, line_name: '', link_code: await newLinkCode(ctx.shop.id) },   // ผูกผิดคน → ออกรหัสใหม่
    stop: { status: 'cancelled' },
    resume: { status: 'active', reminded_for: null, lapsed_for: null },
  };
  const { error } = await upd(map[op]);
  if (error) return err('บันทึกไม่สำเร็จ', 500);
  if (op === 'stop' || op === 'unbind') await db.from('renew_payments').update({ status: 'cancelled' }).eq('customer_id', c.id).eq('status', 'pending');
  return NextResponse.json({ ok: true });
}
