import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createHash, timingSafeEqual } from 'node:crypto';
import { admin } from '@/lib/supabase';
import { getTenant, isExpired, mailLimitOf, pinRequired } from '@/lib/tenant';
import { fetchOtps, plain, MailboxError, type OtpHit } from '@/lib/imap';
import { appKeywords, cloudRunAppCode, isChatGptApp, isPasswordChangeMail } from '@/lib/otp-sources';
import { notifyShopOtp } from '@/lib/notify';
import { deviceLabel } from '@/lib/device';
import { ACCESS_LABEL, accessTypeOf, normalizeAccess, type AccessType } from '@/lib/access';
import { cleanFilters, findFilter } from '@/lib/otp-filters';
import { matchesKind, KIND_LABEL, type GuideKind } from '@/lib/otp-guides';
import { applyQuota, grantsLeft, periodOf, quotaFullMsg, usedCount, type Cred, type Quota } from '@/lib/quota';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const schema = z.object({
  appId: z.string().uuid(),
  account: z.string().trim().email().max(120),
  pin: z.string().trim().max(120).optional(),       // รหัส 4 หลัก / ชื่อยูส / อีเมลตัวแทน (ตามที่ร้านตั้งให้อีเมลนี้)
  pinType: z.enum(['pin', 'username', 'email']).optional(),
  poll: z.boolean().optional(),   // หน้ารหัสค้นซ้ำอัตโนมัติ (ไม่นับเป็นการค้นหาของลูกค้า)
  kind: z.enum(['household', 'code6', 'code4', 'all']).optional(),   // การ์ดปัญหาที่ลูกค้าเลือก (หน้าแยกปัญหา) → เอาเฉพาะเมลแบบนั้น
  device: z.object({ model: z.string().max(80).optional(), platform: z.string().max(40).optional(), platformVersion: z.string().max(40).optional() }).optional(),
});

/** ค้นซ้ำอัตโนมัติ: ไม่นับในโควตา/สถิติ แต่ห้ามถี่กว่า 1 ครั้ง / 4 วินาที ต่อร้าน-อีเมล-IP */
const lastPoll = new Map<string, number>();
const POLL_MIN_MS = 4_000;

/**
 * กันค้นถี่: ไม่เกิน RATE_PER_MIN ครั้ง/นาที ต่อร้าน-ต่ออีเมล — นับในหน่วยความจำ (เว็บ OTP รันตัวเดียวบนเซิร์ฟเวอร์)
 * ไม่เก็บประวัติการค้นลงฐานข้อมูลแล้ว (otp_requests) — แจ้ง Discord ของร้านอย่างเดียว
 */
const recentSearch = new Map<string, number[]>();
function tooManySearches(key: string): boolean {
  const now = Date.now();
  const list = (recentSearch.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= RATE_PER_MIN) { recentSearch.set(key, list); return true; }
  list.push(now);
  recentSearch.set(key, list);
  if (recentSearch.size > 5000) recentSearch.clear();
  return false;
}

const RATE_PER_MIN = 6;        // ขอรหัสได้ไม่เกิน 6 ครั้ง/นาที ต่อร้าน-ต่ออีเมล
const PIN_MAX_FAILS = 5;       // กรอกรหัส/ชื่อยูส/อีเมลยืนยันผิดได้กี่ครั้ง
const PIN_LOCK_MS = 15 * 60_000;

type Account = { id: string; access_pin: string; access_type: string; app_id: string | null; netflix_4digit: boolean; netflix_6digit_allowed: boolean; active: boolean };

export async function POST(req: Request) {
  const started = Date.now();
  const tenant = await getTenant();
  if (!tenant) return NextResponse.json({ error: 'ไม่พบร้าน' }, { status: 404 });
  if (isExpired(tenant)) return NextResponse.json({ error: 'เว็บนี้ถูกระงับชั่วคราว กรุณาติดต่อร้านค้า' }, { status: 403 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  const { appId } = parsed.data;
  const account = parsed.data.account.toLowerCase();

  const db = admin();
  const { data: app } = await db.from('otp_apps').select('id, name, code, keywords, active').eq('id', appId).eq('tenant_id', tenant.id).maybeSingle();
  if (!app || !app.active) return NextResponse.json({ error: 'ไม่พบบริการนี้' }, { status: 404 });

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;

  // ---- เว็บ OTP สำหรับตัวแทน: ใส่รหัส 4 หลักเฉพาะเมล (บังคับทุกอีเมล) · เว็บปกติ: กรอกอีเมลอย่างเดียว ----
  let acc: Account | null = null;
  let cred: Cred | null = null;   // รหัสที่ลูกค้าใช้ (รหัสหลัก / รหัสแยกจอ) → จำกัดจำนวนรหัสต่อคน
  if (await pinRequired(tenant)) {   // เว็บตัวแทน / ซื้อฟังก์ชันตั้ง PIN (ร้านปิดการกรอกรหัสไว้ = ค้นด้วยอีเมลอย่างเดียว)
    const { data } = await db.from('otp_accounts')
      .select('id, access_pin, access_type, app_id, netflix_4digit, netflix_6digit_allowed, active')
      .eq('tenant_id', tenant.id).eq('email', account).maybeSingle();
    acc = (data as Account | null) ?? null;
    // อีเมลนี้ร้านปิดการกรอกรหัสไว้ (0048) → ค้นด้วยอีเมลอย่างเดียว ไม่จำกัดจำนวน
    let mailPinOff = false;
    if (acc) {
      const { data: po, error: poErr } = await db.from('otp_accounts').select('pin_off').eq('id', acc.id).maybeSingle();
      mailPinOff = !poErr && po?.pin_off === true;
    }
    if (acc && mailPinOff) {
      if (!acc.active) return NextResponse.json({ error: 'อีเมลนี้ถูกปิดล็อกการใช้งานชั่วคราวจากผู้ดูแลระบบ (กรุณาติดต่อแอดมิน)' }, { status: 403 });
    } else {
    const pinFail = (error: string, extra: Record<string, unknown> = {}) =>
      NextResponse.json({ error, pin_error: true, ...extra }, { status: 401 });

    // รหัสแยกจอ (0043): 1 อีเมลหลายจอ แต่ละจอมีรหัสของตัวเอง — มีจอแล้ว รหัสหลักของอีเมลใช้ไม่ได้
    type Screen = { id: string; label: string; pin: string; use_limit: number; limit_period: string; active: boolean };
    let screens: Screen[] = [];
    if (acc) {
      const { data: sc, error: scErr } = await db.from('otp_screens').select('id, label, pin, use_limit, limit_period, active').eq('account_id', acc.id);
      if (!scErr) screens = (sc ?? []) as Screen[];
    }
    if (!acc || (!acc.access_pin && !screens.length)) return pinFail('อีเมลนี้ยังไม่ได้รับรหัสผ่านจากแอดมิน จึงยังกดขอรหัสไม่ได้ (กรุณาติดต่อแอดมินร้านค่ะ)');
    if (!acc.active) return NextResponse.json({ error: 'อีเมลนี้ถูกปิดล็อกการใช้งานชั่วคราวจากผู้ดูแลระบบ (กรุณาติดต่อแอดมิน)' }, { status: 403 });
    // ร้านเลือกวิธียืนยันรายอีเมล: รหัส 4 หลัก / ชื่อยูส / อีเมลตัวแทน
    const type: AccessType = accessTypeOf(acc.access_type);
    const label = ACCESS_LABEL[type];
    if (parsed.data.pinType && parsed.data.pinType !== type) return pinFail(`อีเมลนี้ต้องยืนยันด้วย "${label}" — กรุณาเลือกแท็บ ${label} แล้วกรอกใหม่ค่ะ`, { pin_type: type });
    const pin = normalizeAccess(type, parsed.data.pin ?? '');
    if (type === 'pin' ? pin.length !== 4 : !pin) return pinFail(type === 'pin' ? 'กรุณากรอกรหัสผ่าน 4 หลักให้ครบก่อนกดขอรหัสค่ะ' : `กรุณากรอก${label}ก่อนกดขอรหัสค่ะ`);

    const key = createHash('sha256').update(`${tenant.id}|${account}|${ip ?? ''}`).digest('hex');
    const { data: att } = await db.from('otp_pin_attempts').select('fails, locked_until').eq('attempt_key', key).maybeSingle();
    if (att?.locked_until && new Date(att.locked_until).getTime() > Date.now()) {
      const wait = Math.ceil((new Date(att.locked_until).getTime() - Date.now()) / 60_000);
      return pinFail(`กรอกข้อมูลยืนยันผิดหลายครั้งเกินไป กรุณารอประมาณ ${wait} นาทีแล้วลองใหม่ค่ะ`, { locked: true });
    }
    const b = Buffer.from(pin);
    const same = (v: string) => { const a = Buffer.from(normalizeAccess(type, v)); return a.length === b.length && timingSafeEqual(a, b); };
    const screen = screens.find((s) => same(s.pin)) ?? null;
    const mainOk = !screens.length && same(acc.access_pin);
    if (!screen && !mainOk) {
      let fails = (att?.fails ?? 0) + 1;
      let locked: string | null = null;
      if (fails >= PIN_MAX_FAILS) { locked = new Date(Date.now() + PIN_LOCK_MS).toISOString(); fails = 0; }
      await db.from('otp_pin_attempts').upsert({ attempt_key: key, fails, locked_until: locked });
      if (locked) return pinFail(`กรอก${label}ผิดครบ ${PIN_MAX_FAILS} ครั้ง ระบบล็อกไว้ 15 นาทีค่ะ`, { locked: true });
      return pinFail(`${label}ไม่ถูกต้อง (ลองได้อีก ${PIN_MAX_FAILS - fails} ครั้ง)`);
    }
    if (att) await db.from('otp_pin_attempts').delete().eq('attempt_key', key);
    if (screen && !screen.active) return NextResponse.json({ error: 'รหัสนี้ถูกปิดใช้งานชั่วคราวโดยแอดมิน (กรุณาติดต่อแอดมินร้านค่ะ)' }, { status: 403 });
    if (screen) {
      cred = { accountId: acc.id, who: screen.id, limit: screen.use_limit, period: periodOf(screen.limit_period), label: screen.label || 'รหัสแยกจอ' };
    } else {
      const { data: lim, error: limErr } = await db.from('otp_accounts').select('use_limit, limit_period').eq('id', acc.id).maybeSingle();
      cred = { accountId: acc.id, who: 'main', limit: limErr ? 0 : Number(lim?.use_limit ?? 0), period: periodOf(lim?.limit_period), label: '' };
    }
    }
  } else {
    // เว็บปกติ: ไม่มีรหัส 4 หลัก แต่ร้านตั้งค่า Netflix 4/6 หลักรายอีเมลได้
    const { data } = await db.from('otp_accounts')
      .select('id, access_pin, access_type, app_id, netflix_4digit, netflix_6digit_allowed, active')
      .eq('tenant_id', tenant.id).eq('email', account).maybeSingle();
    acc = (data as Account | null) ?? null;
  }

  // อีเมลที่ร้านจัดหมวดแอปไว้ → ขอรหัสได้เฉพาะแอปนั้น ("ทุกแอป" = ไม่จำกัด · แอปของหมวดถูกปิดอยู่ = ไม่จำกัด กันลูกค้าขอไม่ได้เลย)
  // แพ็กเกจจำกัดเมลไม่มีหมวดแอป → ไม่ใช้หมวดที่ค้างมาจากแพ็กเกจเดิม (ร้านแก้เองไม่ได้)
  const limit = mailLimitOf(tenant);
  if (!limit && acc?.app_id && acc.app_id !== appId) {
    const { data: own } = await db.from('otp_apps').select('name, active').eq('id', acc.app_id).eq('tenant_id', tenant.id).maybeSingle();
    if (own?.active) {
      return NextResponse.json({ error: `อีเมลนี้ใช้ขอรหัสได้เฉพาะแอป ${own.name} — กรุณากดย้อนกลับแล้วเลือกแอป ${own.name} ค่ะ` }, { status: 403 });
    }
  }

  // กันเรียกถี่ (ค้นซ้ำอัตโนมัติมีเพดานของตัวเอง ไม่กินโควตา 6 ครั้ง/นาที ของลูกค้า)
  const poll = parsed.data.poll === true;
  // ครบจำนวนรหัสของรอบนี้แล้ว → ล็อกการกดค้นหาทันที (ไม่ต้องอ่านกล่องเมล) · การค้นซ้ำอัตโนมัติบนหน้ารหัสยังแสดงรหัสเดิมที่ได้ไปแล้วได้
  if (cred?.limit && !poll) {
    const used = await usedCount(cred.accountId, cred.who, cred.period);
    if (used !== null && used >= cred.limit && (await grantsLeft(cred.accountId, cred.who)) <= 0) {
      const q = { used, limit: cred.limit, period: cred.period };
      return NextResponse.json({ error: quotaFullMsg(q), quota_full: true, quota: q }, { status: 429 });
    }
  }
  if (poll) {
    const k = `${tenant.id}|${account}|${ip ?? ''}`;
    if (Date.now() - (lastPoll.get(k) ?? 0) < POLL_MIN_MS) return NextResponse.json({ error: 'ขอรหัสถี่เกินไป กรุณารอสักครู่' }, { status: 429 });
    lastPoll.set(k, Date.now());
    if (lastPoll.size > 5000) lastPoll.clear();
  } else if (tooManySearches(`${tenant.id}|${account}`)) {
    return NextResponse.json({ error: 'ขอรหัสถี่เกินไป กรุณารอสักครู่' }, { status: 429 });
  }
  const device = deviceLabel(req.headers.get('user-agent') ?? '', parsed.data.device);

  // Netflix: ปุ่ม "4" เปิด = หารหัส 4 หลักก่อน · ปิด = ไม่แสดงรหัส 4 หลัก
  // ปุ่ม "6" ปิด = ซ่อนรหัส/เนื้อหาอีเมลที่มีรหัส 6 หลัก
  const isNetflix = /netflix/i.test(`${app.name} ${app.keywords}`);
  // Netflix ไม่บังคับความยาวตอนแกะรหัส — เอารหัส 4 หรือ 6 หลักชุดแรกตามลำดับในเมล (บังคับหา 4 หลักก่อนเคยทำให้เมลรหัส 6 หลักได้เลขอื่น)
  // ลูกค้าเลือกการ์ด "รหัส 6 หลัก" → หารหัส 6 หลักก่อน กันหยิบเลข 4 หลักตัวอื่นในเมลแทน
  const digits: number[] = isNetflix && parsed.data.kind === 'code6' ? [6] : [];

  let hits: OtpHit[] = [];
  try {
    // จับคู่ด้วย keywords + "ชื่อแอป" เสมอ (เผื่อร้านใส่ keyword น้อย/ไม่ครบ) + ชื่อเรียกอื่นของแอป (เช่น MangoTV → mgtv / 芒果)
    // คำขึ้นต้นด้วย "-" = ข้ามเมลที่มีคำนั้น · ChatGPT: ข้ามเมลเปลี่ยน/รีเซ็ตรหัสผ่าน เหลือแค่รหัสเข้าสู่ระบบ
    const kw = appKeywords(app.name, [app.keywords, app.name].map((s) => (s ?? '').trim()).filter(Boolean).join(' '));
    // ตัวกรองอีเมลที่ร้านตั้งให้แอปนี้ (เทมเพลตระบบ / ตัวกรองของร้าน) — ไม่มี = ใช้ keywords แบบเดิม
    const { data: tx } = await db.from('otp_tenants').select('texts').eq('id', tenant.id).maybeSingle();
    const fs = cleanFilters((tx?.texts as Record<string, unknown> | null)?.filters);
    const filter = findFilter(fs, fs.apps[app.id]);
    hits = await fetchOtps({ filter,
      tenantId: tenant.id, account, keywords: kw.include.join(','), exclude: kw.exclude, digits, appCode: cloudRunAppCode(app.code, app.name),
      skip: isChatGptApp(app.name, app.keywords ?? '') ? isPasswordChangeMail : null, limit, netflix: isNetflix,
    });
  } catch (e) {
    console.error('[otp] fetch failed', (e as Error).message);
    if (e instanceof MailboxError) {
      // แจ้งร้านทาง Discord ด้วย จะได้รีบแก้ (ลูกค้าแก้เองไม่ได้)
      // ข้อความจริงจาก Microsoft/Gmail (เช่น AADSTS70008 = token หมดอายุ, AADSTS7000215 = Client Secret ผิด/หมดอายุ) ให้ร้านแก้ถูกจุด
      const why = e.message.replace(/\s+/g, ' ').slice(0, 220);
      void notifyShopOtp(tenant.id, { app: app.name, account, found: 0, error: (e.kind === 'graph'
        ? `เชื่อมต่อ Hotmail ไม่ได้ (${e.mailbox}) — ถ้าเป็น invalid_grant: กด "เชื่อมต่อ" ที่การ์ด Hotmail ใหม่ · ถ้าเป็น AADSTS7000215/invalid_client: สร้าง Client Secret ใหม่ใน Azure แล้วกรอกใหม่`
        : e.kind === 'maily'
          ? `อ่านกล่อง Maily ไม่ได้ (${e.mailbox}) — ตรวจ Token ในแท็บ "ตั้งค่า API" (วางเฉพาะตัว Token ไม่ต้องมีคำว่า Bearer)`
          : e.kind === 'totp'
            ? `คีย์รหัส 2 ชั้นของ ${e.mailbox} ใช้ไม่ได้ — กด "แก้ไขคีย์ 2 ชั้น" ที่การ์ดอีเมลนี้แล้ววางคีย์ใหม่`
          : `อ่านกล่อง Gmail ไม่ได้ (${e.mailbox}) — ตรวจ App Password ในหลังบ้าน`) + `
สาเหตุจากระบบ: ${why}`, device }).catch(() => {});
      return NextResponse.json({
        error: e.kind === 'graph'
          ? 'ร้านต้องเชื่อมต่อกล่อง Hotmail ใหม่ (การเชื่อมต่อหมดอายุ) — กรุณาแจ้งแอดมินร้านค่ะ'
          : e.kind === 'maily'
            ? 'ระบบดึงอีเมลของร้านไม่ได้ (API Key ของร้านมีปัญหา) — กรุณาแจ้งแอดมินร้านค่ะ'
            : e.kind === 'totp'
              ? 'รหัส 2 ชั้นของบัญชีนี้ยังตั้งค่าไม่ถูกต้อง — กรุณาแจ้งแอดมินร้านค่ะ'
            : 'อ่านกล่องอีเมลของร้านไม่ได้ (รหัสผ่านแอปอาจเปลี่ยน) — กรุณาแจ้งแอดมินร้านค่ะ',
        mailbox_error: true,
      }, { status: 503 });
    }
    return NextResponse.json({ error: 'เชื่อมต่อกล่องอีเมลไม่ได้ กรุณาลองใหม่' }, { status: 503 });
  }
  // ปุ่ม 4 ปิด = ไม่ให้เห็นรหัส 4 หลัก (ตัดเมลนั้นออก เมลรหัส 6 หลัก/ลิงก์ยืนยันยังขึ้นตามปกติ)
  // ปุ่ม 6 ปิด = ซ่อนรหัส 6 หลัก
  let hid4 = false;
  const had4 = isNetflix && hits.some((h) => (h.code ?? '').replace(/\D/g, '').length === 4);
  if (isNetflix && acc && !acc.netflix_4digit) {
    const before = hits.length;
    hits = hits.filter((h) => (h.code ?? '').replace(/\D/g, '').length !== 4);
    hid4 = hits.length < before;
  }
  if (isNetflix && acc && !acc.netflix_6digit_allowed) {
    // เมลที่ถูกซ่อนไปไว้ท้าย → เมลที่ลูกค้าใช้ได้ (ฉบับใหม่สุด) ขึ้นก่อนเสมอ
    hits = hits.map(block6).sort((a, b) => Number(!!a.blocked) - Number(!!b.blocked) || new Date(b.date).getTime() - new Date(a.date).getTime());
  }

  // ลูกค้าเลือกการ์ดปัญหามา → เฉพาะเมลแบบนั้น (เช่น ครัวเรือน = เมลลิงก์ยืนยัน · 6 หลัก = เมลรหัส 6 หลัก)
  const kind = parsed.data.kind as GuideKind | undefined;
  if (kind && kind !== 'all') hits = hits.filter((h) => matchesKind(h, kind));

  // จำกัดจำนวนรหัสต่อคน: ได้ทีละฉบับล่าสุด · เจอฉบับเดิมไม่นับ · ครบแล้วไม่ให้รหัสใหม่
  let quota: Quota | undefined;
  if (cred?.limit) {
    const q = await applyQuota(tenant.id, cred, hits, poll);
    if (q.full && q.quota) return NextResponse.json({ error: quotaFullMsg(q.quota), quota_full: true, quota: q.quota }, { status: 429 });
    hits = q.hits; quota = q.quota;
  }
  const who = cred?.label ? `${account} · ${cred.label}` : account;

  // แจ้ง Discord ร้าน ทำเบื้องหลัง ไม่ให้ลูกค้ารอ
  void (async () => {
    // ไม่เก็บประวัติลงฐานข้อมูล — แจ้ง Discord ของร้านอย่างเดียว
    await notifyShopOtp(tenant.id, { app: app.name, account: who, found: hits.length, latest: hits[0]?.date, device });
  })().catch(() => {});
  console.log(`[otp] ${tenant.slug} ${hits.length ? 'found' : 'none'} ${Date.now() - started}ms`);

  if (hits.length === 0) {
    if (kind === 'code6' && had4) return NextResponse.json({ error: 'พบเมล Netflix แต่เป็นรหัส 4 หลัก ไม่ใช่ 6 หลัก — กรุณาเลือก "ส่งรหัสทางอีเมล" จากหน้ายืนยันบัญชีใน Netflix แล้วค้นหาอีกครั้ง' }, { status: 404 });
    if (kind && kind !== 'all') return NextResponse.json({ error: `ยังไม่พบเมล${KIND_LABEL[kind]}ล่าสุดของบัญชีนี้ — กรุณาทำตามขั้นตอนให้แอปส่งอีเมลก่อน แล้วค้นหาอีกครั้งใน 1–2 นาที` }, { status: 404 });
    if (hid4) return NextResponse.json({ error: 'รหัส Netflix 4 หลักถูกปิดไว้โดยแอดมินร้าน — หากต้องการใช้ กรุณาติดต่อแอดมินร้านค่ะ' }, { status: 404 });
    return NextResponse.json({ error: 'ยังไม่พบรหัสล่าสุดของบัญชีนี้ กรุณากดขอรหัสจากบริการก่อน แล้วลองใหม่ใน 1–2 นาที' }, { status: 404 });
  }
  return NextResponse.json({ items: hits, ...(quota ? { quota } : {}) });
}

const SIX = /(?:รหัสยืนยัน|รหัสผ่านชั่วคราว|OTP|code|รหัส|โค้ด)[^0-9]{0,40}\b\d(?: ?\d){5}\b/i;

function block6(h: OtpHit): OtpHit {
  const six = (h.code ?? '').replace(/\D/g, '').length === 6 || SIX.test(plain(h.html).replace(/\s+/g, ' '));
  if (!six) return h;
  return {
    ...h, code: null, link: null, preview: '', blocked: true,
    html: '<div style="font-family:sans-serif;padding:40px 20px;text-align:center;color:#be185d"><h3>รหัส Netflix 6 หลักถูกปิดไว้</h3><p>หากต้องการใช้รหัสนี้ กรุณาติดต่อแอดมินร้านค่ะ</p></div>',
  };
}
