import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createHash, timingSafeEqual } from 'node:crypto';
import { admin } from '@/lib/supabase';
import { getTenant, isExpired, mailLimitOf, planOf } from '@/lib/tenant';
import { fetchOtps, plain, MailboxError, type OtpHit } from '@/lib/imap';
import { appKeywords, cloudRunAppCode, isChatGptApp, isPasswordChangeMail } from '@/lib/otp-sources';
import { notifyShopOtp } from '@/lib/notify';
import { deviceLabel } from '@/lib/device';
import { ACCESS_LABEL, accessTypeOf, normalizeAccess, type AccessType } from '@/lib/access';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const schema = z.object({
  appId: z.string().uuid(),
  account: z.string().trim().email().max(120),
  pin: z.string().trim().max(120).optional(),       // รหัส 4 หลัก / ชื่อยูส / อีเมลตัวแทน (ตามที่ร้านตั้งให้อีเมลนี้)
  pinType: z.enum(['pin', 'username', 'email']).optional(),
  poll: z.boolean().optional(),   // หน้ารหัสค้นซ้ำอัตโนมัติ (ไม่นับเป็นการค้นหาของลูกค้า)
  device: z.object({ model: z.string().max(80).optional(), platform: z.string().max(40).optional(), platformVersion: z.string().max(40).optional() }).optional(),
});

/** ค้นซ้ำอัตโนมัติ: ไม่นับในโควตา/สถิติ แต่ห้ามถี่กว่า 1 ครั้ง / 4 วินาที ต่อร้าน-อีเมล-IP */
const lastPoll = new Map<string, number>();
const POLL_MIN_MS = 4_000;

/** จำนวนครั้งที่ค้นหาอีเมลนี้ (วันนี้ตามเวลาไทย / ทั้งหมด) — นับจาก otp_requests ไม่รวมการค้นซ้ำอัตโนมัติ */
async function searchStats(db: ReturnType<typeof admin>, tenantId: string, account: string) {
  const bkk = 7 * 3_600_000;
  const dayStart = new Date(Math.floor((Date.now() + bkk) / 86_400_000) * 86_400_000 - bkk).toISOString();
  const q = () => db.from('otp_requests').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('account', account);
  const [today, total] = await Promise.all([q().gte('created_at', dayStart), q()]);
  return { today: today.count ?? 0, total: total.count ?? 0 };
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
  // ถามฐานข้อมูลพร้อมกัน (แอป + จำนวนครั้งที่ขอใน 1 นาที)
  const minAgo = new Date(Date.now() - 60_000).toISOString();
  const [{ data: app }, { count }] = await Promise.all([
    db.from('otp_apps').select('id, name, code, keywords, active').eq('id', appId).eq('tenant_id', tenant.id).maybeSingle(),
    db.from('otp_requests').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant.id).eq('account', account).gte('created_at', minAgo),
  ]);
  if (!app || !app.active) return NextResponse.json({ error: 'ไม่พบบริการนี้' }, { status: 404 });

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;

  // ---- เว็บ OTP สำหรับตัวแทน: ใส่รหัส 4 หลักเฉพาะเมล (บังคับทุกอีเมล) · เว็บปกติ: กรอกอีเมลอย่างเดียว ----
  let acc: Account | null = null;
  if (planOf(tenant) === 'agent') {
    const { data } = await db.from('otp_accounts')
      .select('id, access_pin, access_type, app_id, netflix_4digit, netflix_6digit_allowed, active')
      .eq('tenant_id', tenant.id).eq('email', account).maybeSingle();
    acc = (data as Account | null) ?? null;
    const pinFail = (error: string, extra: Record<string, unknown> = {}) =>
      NextResponse.json({ error, pin_error: true, ...extra }, { status: 401 });

    if (!acc || !acc.access_pin) return pinFail('อีเมลนี้ยังไม่ได้รับรหัสผ่านจากแอดมิน จึงยังกดขอรหัสไม่ได้ (กรุณาติดต่อแอดมินร้านค่ะ)');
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
    const a = Buffer.from(normalizeAccess(type, acc.access_pin)), b = Buffer.from(pin);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      let fails = (att?.fails ?? 0) + 1;
      let locked: string | null = null;
      if (fails >= PIN_MAX_FAILS) { locked = new Date(Date.now() + PIN_LOCK_MS).toISOString(); fails = 0; }
      await db.from('otp_pin_attempts').upsert({ attempt_key: key, fails, locked_until: locked });
      if (locked) return pinFail(`กรอก${label}ผิดครบ ${PIN_MAX_FAILS} ครั้ง ระบบล็อกไว้ 15 นาทีค่ะ`, { locked: true });
      return pinFail(`${label}ไม่ถูกต้อง (ลองได้อีก ${PIN_MAX_FAILS - fails} ครั้ง)`);
    }
    if (att) await db.from('otp_pin_attempts').delete().eq('attempt_key', key);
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
  if (poll) {
    const k = `${tenant.id}|${account}|${ip ?? ''}`;
    if (Date.now() - (lastPoll.get(k) ?? 0) < POLL_MIN_MS) return NextResponse.json({ error: 'ขอรหัสถี่เกินไป กรุณารอสักครู่' }, { status: 429 });
    lastPoll.set(k, Date.now());
    if (lastPoll.size > 5000) lastPoll.clear();
  } else if ((count ?? 0) >= RATE_PER_MIN) {
    return NextResponse.json({ error: 'ขอรหัสถี่เกินไป กรุณารอสักครู่' }, { status: 429 });
  }
  const device = deviceLabel(req.headers.get('user-agent') ?? '', parsed.data.device);
  const stats = () => searchStats(db, tenant.id, account);

  // Netflix: ปุ่ม "4" = หารหัส 4 หลักก่อน · ปุ่ม "6" ปิด = ซ่อนรหัส/เนื้อหาอีเมลที่มีรหัส 6 หลัก
  const isNetflix = /netflix/i.test(`${app.name} ${app.keywords}`);
  const digits = isNetflix && acc?.netflix_4digit ? [4] : [];

  let hits: OtpHit[] = [];
  try {
    // จับคู่ด้วย keywords + "ชื่อแอป" เสมอ (เผื่อร้านใส่ keyword น้อย/ไม่ครบ) + ชื่อเรียกอื่นของแอป (เช่น MangoTV → mgtv / 芒果)
    // คำขึ้นต้นด้วย "-" = ข้ามเมลที่มีคำนั้น · ChatGPT: ข้ามเมลเปลี่ยน/รีเซ็ตรหัสผ่าน เหลือแค่รหัสเข้าสู่ระบบ
    const kw = appKeywords(app.name, [app.keywords, app.name].map((s) => (s ?? '').trim()).filter(Boolean).join(' '));
    hits = await fetchOtps({
      tenantId: tenant.id, account, keywords: kw.include.join(','), exclude: kw.exclude, digits, appCode: cloudRunAppCode(app.code, app.name),
      skip: isChatGptApp(app.name, app.keywords ?? '') ? isPasswordChangeMail : null, limit,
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
          : `อ่านกล่อง Gmail ไม่ได้ (${e.mailbox}) — ตรวจ App Password ในหลังบ้าน`) + `
สาเหตุจากระบบ: ${why}`, device, stats }).catch(() => {});
      return NextResponse.json({
        error: e.kind === 'graph'
          ? 'ร้านต้องเชื่อมต่อกล่อง Hotmail ใหม่ (การเชื่อมต่อหมดอายุ) — กรุณาแจ้งแอดมินร้านค่ะ'
          : e.kind === 'maily'
            ? 'ระบบดึงอีเมลของร้านไม่ได้ (API Key ของร้านมีปัญหา) — กรุณาแจ้งแอดมินร้านค่ะ'
            : 'อ่านกล่องอีเมลของร้านไม่ได้ (รหัสผ่านแอปอาจเปลี่ยน) — กรุณาแจ้งแอดมินร้านค่ะ',
        mailbox_error: true,
      }, { status: 503 });
    }
    return NextResponse.json({ error: 'เชื่อมต่อกล่องอีเมลไม่ได้ กรุณาลองใหม่' }, { status: 503 });
  }
  if (isNetflix && acc && !acc.netflix_6digit_allowed) hits = hits.map(block6);

  // บันทึก + แจ้ง Discord ร้าน ทำเบื้องหลัง ไม่ให้ลูกค้ารอ
  void (async () => {
    // บันทึกก่อน แล้วค่อยนับ (จำนวนครั้งในแจ้งเตือนจะรวมครั้งนี้ด้วย) · ค้นซ้ำอัตโนมัติไม่บันทึก
    if (!poll) await db.from('otp_requests').insert({ tenant_id: tenant.id, account, app_id: appId, ok: hits.length > 0, ip }).then(() => {}, () => {});
    await notifyShopOtp(tenant.id, { app: app.name, account, found: hits.length, latest: hits[0]?.date, device, stats });
  })().catch(() => {});
  console.log(`[otp] ${tenant.slug} ${hits.length ? 'found' : 'none'} ${Date.now() - started}ms`);

  if (hits.length === 0) {
    return NextResponse.json({ error: 'ยังไม่พบรหัสล่าสุดของบัญชีนี้ กรุณากดขอรหัสจากบริการก่อน แล้วลองใหม่ใน 1–2 นาที' }, { status: 404 });
  }
  return NextResponse.json({ items: hits });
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
