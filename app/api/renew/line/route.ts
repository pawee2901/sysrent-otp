import { NextResponse, after } from 'next/server';
import { admin } from '@/lib/supabase';
import { getTenant } from '@/lib/tenant';
import {
  CUSTOMER_COLS, billMessage, busyReply, choices, createPayment, createPaymentMulti, dateTh, flexMessage, getCustomer, handleSlip, isDue, itemsOf,
  lineContent, lineProfileName, lineReply, linePush, lineSign, lineSignatureOk, lineText, loadCtx, log, markSlipReceived, matchShortIds, notifyAdmin,
  packages, payBlock, paymentMessages, pendingPayment, renewAddon, type Ctx, type Customer, type LineMsg, type Payment,
} from '@/lib/renew';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Webhook ของ LINE OA ร้าน (ตั้งใน LINE Developers → Messaging API → Webhook URL): https://<ร้าน>.sysrent.shop/api/renew/line
 * ระบบตอบเฉพาะเรื่อง "ต่อเมล" — ข้อความอื่นไม่ตอบ (แอดมินคุยกับลูกค้าได้ตามปกติ)
 *   รหัส R12345 = ผูกแชท · "ต่อเมล" / "เช็ควันหมด" = การ์ดรายการของตัวเอง · ปุ่มแพ็กเกจ = QR · รูปสลิป = ตรวจ/รอยืนยัน · รหัสแอดมิน = รับแจ้งเตือน
 * ส่งต่อ: OA ตั้ง Webhook ได้ช่องเดียว — เหตุการณ์ที่ระบบนี้ไม่ได้ใช้ ส่งต่อไป "Webhook เดิม" ของร้าน (เช่น Slip2Go ในแชท) พร้อมลายเซ็นใหม่
 */

type Ev = {
  type?: string; replyToken?: string;
  source?: { type?: string; userId?: string };
  postback?: { data?: string };
  message?: { type?: string; id?: string; text?: string };
};

export async function GET() {
  return new NextResponse('LINE webhook OK');
}

export async function POST(req: Request) {
  const raw = await req.text();
  const t = await getTenant();
  if (!t) return NextResponse.json({ error: 'ไม่พบร้าน' }, { status: 404 });
  const ctx = await loadCtx({ id: t.id, slug: t.slug, shop_name: t.shop_name });
  if (!ctx || !lineSignatureOk(raw, req.headers.get('x-line-signature') ?? '', ctx.s.line_secret)) {
    return NextResponse.json({ error: 'bad signature' }, { status: 401 });
  }

  let body: { destination?: string; events?: Ev[] } = {};
  try { body = JSON.parse(raw); } catch { return NextResponse.json({}); }
  const events = Array.isArray(body.events) ? body.events : [];

  // ฟังก์ชันหมดอายุ = ไม่ตอบอะไร แต่ยังส่งต่อให้บริการเดิมของร้านครบทุกเหตุการณ์ (OA ร้านไม่พัง)
  const live = (await renewAddon(t.id)).live;
  const unused: Ev[] = [];
  for (const ev of events) {
    let used = false;
    if (live) {
      try { used = await handleEvent(ctx, ev); } catch (e) { console.error('[renew webhook]', t.slug, (e as Error).message); }
    }
    if (!used) unused.push(ev);
  }
  if (ctx.s.forward_webhook && (events.length === 0 || unused.length > 0)) {
    // ไม่ได้ตัดเหตุการณ์ไหน → ส่งต้นฉบับเป๊ะ ๆ · ตัดบางอัน → สร้างใหม่แล้วเซ็นด้วย Channel secret เดียวกัน
    const out = unused.length === events.length ? raw : JSON.stringify({ destination: body.destination ?? '', events: unused });
    after(() => forward(ctx, out));
  }
  return NextResponse.json({});
}

async function forward(ctx: Ctx, payload: string) {
  try {
    const r = await fetch(ctx.s.forward_webhook, {
      method: 'POST', body: payload, signal: AbortSignal.timeout(10_000), redirect: 'manual',
      headers: { 'Content-Type': 'application/json', 'X-Line-Signature': lineSign(payload, ctx.s.line_secret), 'User-Agent': 'LineBotWebhook/2.0' },
    });
    if (!r.ok && Math.random() < 0.1) await log(ctx, '⚠️ ส่งต่อ Webhook เดิมไม่สำเร็จ', [`HTTP ${r.status}`, ctx.s.forward_webhook]);
  } catch (e) {
    console.error('[renew webhook] forward failed', (e as Error).message);
  }
}

async function touchContact(ctx: Ctx, uid: string): Promise<string> {
  const db = admin();
  const { data } = await db.from('renew_contacts').select('display_name, last_seen').eq('tenant_id', ctx.shop.id).eq('line_user_id', uid).maybeSingle();
  if (data && data.display_name && Date.now() - Date.parse(data.last_seen as string) < 3_600_000) return data.display_name as string;
  const name = (await lineProfileName(ctx, uid)) || ((data?.display_name as string | undefined) ?? '');
  await db.from('renew_contacts').upsert({ tenant_id: ctx.shop.id, line_user_id: uid, display_name: name, last_seen: new Date().toISOString() }, { onConflict: 'tenant_id,line_user_id' });
  return name;
}

const NOT_FOUND = 'ไม่พบรายการต่อเมลนี้ กรุณาทักแอดมินค่ะ';

/** true = ระบบต่อเมลใช้เหตุการณ์นี้แล้ว (ไม่ส่งต่อ) · false = ไม่เกี่ยว ส่งต่อให้ Webhook เดิม */
async function handleEvent(ctx: Ctx, ev: Ev): Promise<boolean> {
  const uid = ev.source?.userId ?? '';
  const reply = ev.replyToken ?? '';
  if (!uid || (ev.source?.type ?? 'user') !== 'user') return false;   // ตอบเฉพาะแชทส่วนตัว
  const say = (msgs: LineMsg[]) => lineReply(ctx, reply, msgs);
  const db = admin();

  // ---------- กดปุ่มในการ์ด ----------
  if (ev.type === 'postback') {
    const d = new URLSearchParams(ev.postback?.data ?? '');
    const act = d.get('a') ?? '';
    if (act === 'nop') return true;

    // ---------- ใบแจ้งยอดรวม: "ชำระทั้งหมด" (rnall) / "ต่อทีละเมล" (one) ----------
    if (act === 'rnall' || act === 'one') {
      await touchContact(ctx, uid);
      const { data } = await db.from('renew_customers').select(CUSTOMER_COLS).eq('tenant_id', ctx.shop.id).eq('line_user_id', uid).eq('status', 'active').order('expires_on').limit(20);
      const rows = matchShortIds((data ?? []) as Customer[], d.get('r') ?? '');
      if (!rows.length) { await say([lineText('ไม่พบรายการที่ต้องต่อ กรุณาพิมพ์ "ต่อเมล" อีกครั้งค่ะ')]); return true; }
      const pkgs = await packages(ctx.shop.id);
      if (act === 'one') { const m = flexMessage(ctx, rows, pkgs, '🔁 ต่อเมล'); if (m) await say([m]); return true; }
      // กดซ้ำ: ส่งสลิปแล้ว = รอแอดมิน · ยังรอจ่ายรายการรวมชุดเดิม = ส่งช่องทางเดิมอีกครั้ง (กันโอนซ้ำ)
      const { data: last } = await db.from('renew_payments').select('*').eq('tenant_id', ctx.shop.id).eq('line_user_id', uid)
        .in('status', ['pending', 'slip']).gt('expires_at', new Date(Date.now() - 15 * 60_000).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
      const lp = last as Payment | null;
      const ids = new Set(rows.map((r) => r.id));
      if (lp && itemsOf(lp).some((i) => ids.has(i.customer_id))) {
        if (lp.status === 'slip') { await say([lineText('ได้รับสลิปแล้วค่ะ 🙏\nรอแอดมินอนุมัติการต่ออายุอยู่นะคะ')]); return true; }
        const same = itemsOf(lp).length === rows.length && itemsOf(lp).every((i) => ids.has(i.customer_id));
        if (same) { await say(payBlock(ctx, lp.id, `💳 ต่ออายุ ${rows.length} รายการ\nยอดโอนรวม: ${Number(lp.amount).toLocaleString('en-US')} บาท\n\n`)); return true; }
      }
      const pay = await createPaymentMulti(ctx, rows, pkgs, uid);
      await say('error' in pay ? [lineText(pay.error)] : payBlock(ctx, pay.id, pay.head));
      return true;
    }

    if (!['rn', 'stop', 'stopok'].includes(act)) return false;
    const name = await touchContact(ctx, uid);
    const c = await getCustomer(ctx.shop.id, d.get('r') ?? '');
    if (!c || c.line_user_id !== uid) { await say([lineText(NOT_FOUND)]); return true; }

    if (act === 'stop' || act === 'stopok') {
      if (c.status !== 'active') { await say([lineText(`รับทราบแล้วค่ะ รายการนี้แจ้งไม่ต่ออายุไว้แล้ว\nใช้งานได้ถึง ${dateTh(c.expires_on)}`)]); return true; }
      if (act === 'stop') {
        await say([{ type: 'template', altText: 'ยืนยันไม่ต่ออายุ ' + c.customer_email, template: { type: 'confirm', text: `ยืนยันไม่ต่ออายุ\n${c.customer_email} ใช่ไหมคะ?`.slice(0, 240), actions: [
          { type: 'postback', label: 'ยืนยันไม่ต่อ', data: `a=stopok&r=${c.id}`, displayText: 'ยืนยันไม่ต่ออายุ' },
          { type: 'postback', label: 'ยกเลิก', data: 'a=nop', displayText: 'ยกเลิก' },
        ] } }]);
        return true;
      }
      const note = [c.note, `ลูกค้าแจ้งไม่ต่อ ${new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'numeric', timeZone: 'Asia/Bangkok' })}`].filter(Boolean).join(' · ').slice(0, 500);
      await db.from('renew_customers').update({ status: 'cancelled', note, updated_at: new Date().toISOString() }).eq('id', c.id).eq('status', 'active');
      await db.from('renew_payments').update({ status: 'cancelled' }).eq('customer_id', c.id).eq('status', 'pending');
      await notifyAdmin(ctx, '🚫 ลูกค้าแจ้งไม่ต่ออายุ', [`เมลลูกค้า: ${c.customer_email}`, 'fam: ' + (c.shop_email || '-'), `หมดอายุ ${dateTh(c.expires_on)} — ลบเมลออกจาก fam หลังหมดอายุได้เลย`, 'LINE: ' + name]);
      await say([lineText(`รับทราบค่ะ ระบบจะไม่แจ้งเตือนต่ออายุ ${c.customer_email} อีก\nใช้งานได้ถึง ${dateTh(c.expires_on)}\n\nขอบคุณที่ใช้บริการนะคะ 💖`)]);
      return true;
    }

    // act === 'rn' — กดปุ่มแพ็กเกจ
    if (c.status !== 'active') { await say([lineText(`รายการ ${c.customer_email} แจ้งไม่ต่ออายุไว้แล้วค่ะ\nหากต้องการต่ออายุ กรุณาทักแอดมินนะคะ`)]); return true; }
    const pkgs = await packages(ctx.shop.id);
    const pkg = choices(c, pkgs).find((p) => p.id === d.get('p'));
    if (!pkg) { await say([lineText('แพ็กเกจนี้ใช้ต่อรายการนี้ไม่ได้ กรุณาพิมพ์ "ต่อเมล" แล้วเลือกใหม่ค่ะ')]); return true; }
    const busy = await busyReply(ctx, c, pkg.id, pkgs);
    if (busy) { await say(busy); return true; }
    const pay = await createPayment(ctx, c, pkg, uid);
    await say('error' in pay ? [lineText(pay.error)] : paymentMessages(ctx, pay, c));
    return true;
  }

  if (ev.type === 'follow') {
    if (ctx.s.forward_webhook) return false;   // บริการเดิมของร้านทักทายเอง
    await say([lineText('ขอบคุณที่เพิ่มเพื่อนนะคะ 💖\nลูกค้าต่อเมล: พิมพ์รหัสที่ได้รับจากแอดมิน (เช่น R12345) เพื่อรับแจ้งเตือนก่อนหมดอายุ และต่อเมลในแชทนี้ได้เลยค่ะ')]);
    return true;
  }
  if (ev.type !== 'message') return false;
  const msg = ev.message ?? {};

  // ---------- รูปสลิป ----------
  if (msg.type === 'image') {
    const pay = await pendingPayment(ctx, uid);
    if (!pay) return false;   // ไม่มีรายการรอจ่าย = รูปทั่วไป / สลิปซื้อของปกติ → ส่งต่อให้บริการเดิม
    if (ctx.s.slip_mode === 'chat') {
      // โหมด chat: ให้ Slip2Go ในแชทของร้านตรวจ (ส่งต่อ ไม่ตรวจซ้ำ) แล้วรอแอดมินกดยืนยัน
      const first = await markSlipReceived(ctx, pay);
      const wait = lineText('ได้รับสลิปแล้วค่ะ 🙏\nรอแอดมินอนุมัติการต่ออายุสักครู่นะคะ เมื่อต่อเรียบร้อยระบบจะแจ้งในแชทนี้ค่ะ');
      if (ctx.s.forward_webhook) {
        // reply token ต้องเก็บไว้ให้บริการเดิมตอบผลตรวจ → แจ้งแบบ push แทน (ครั้งเดียวต่อรายการ)
        if (first) await linePush(ctx, uid, [wait]);
        return false;
      }
      await say([wait]);
      return true;
    }
    const img = await lineContent(ctx, msg.id ?? '');
    if (!img) { await say([lineText('โหลดรูปสลิปไม่สำเร็จ กรุณาส่งรูปอีกครั้งค่ะ')]); return true; }
    await say(await handleSlip(ctx, pay, img));
    return true;
  }

  if (msg.type !== 'text') return false;
  const text = (msg.text ?? '').trim();

  // ---------- แอดมินลงทะเบียนรับแจ้งเตือน ----------
  if (ctx.s.admin_code && text.toUpperCase() === ctx.s.admin_code.toUpperCase()) {
    const name = await touchContact(ctx, uid);
    await db.from('renew_contacts').update({ is_admin: true }).eq('tenant_id', ctx.shop.id).eq('line_user_id', uid);
    await log(ctx, '👤 เพิ่มแอดมินรับแจ้งเตือน', ['LINE: ' + name]);
    await say([lineText('✅ บัญชีนี้จะได้รับแจ้งเตือนระบบแจ้งต่อเมลทาง LINE แล้วค่ะ')]);
    return true;
  }

  // ---------- ลูกค้าพิมพ์รหัสผูกแชท ----------
  if (/^R\d{5,6}$/i.test(text)) {
    const code = text.toUpperCase();
    const { data } = await db.from('renew_customers').select(CUSTOMER_COLS).eq('tenant_id', ctx.shop.id).eq('link_code', code).maybeSingle();
    const c = data as Customer | null;
    if (!c) { await say([lineText(`ไม่พบรหัส ${code} กรุณาตรวจสอบรหัสกับแอดมินอีกครั้งค่ะ`)]); return true; }
    if (c.line_user_id && c.line_user_id !== uid) { await say([lineText('รหัสนี้ถูกผูกกับบัญชี LINE อื่นไปแล้ว กรุณาทักแอดมินค่ะ')]); return true; }
    if (!c.line_user_id) {
      const name = await touchContact(ctx, uid);
      const { data: done } = await db.from('renew_customers').update({ line_user_id: uid, line_name: name, updated_at: new Date().toISOString() })
        .eq('id', c.id).is('line_user_id', null).select('id');
      if (done?.length) await notifyAdmin(ctx, '🔗 ลูกค้าผูกแชทต่อเมลแล้ว', [`LINE: ${name} พิมพ์รหัส ${code}`, `เมลลูกค้า: ${c.customer_email}`, 'ถ้าชื่อ LINE ไม่ตรงกับเจ้าของเมล → หลังบ้าน → แจ้งต่อเมล → ยกเลิกผูก LINE']);
    }
    await say([lineText(`เชื่อมต่อสำเร็จค่ะ ✅\nเมล: ${c.customer_email}\nหมดอายุ: ${dateTh(c.expires_on)}\nระบบจะแจ้งเตือนการต่ออายุในแชทนี้ก่อนหมดอายุ ${ctx.s.remind_days} วันค่ะ`)]);
    return true;
  }

  // ---------- ขอดูรายการของตัวเอง ----------
  if (/^(ต่อเมล|ต่อเมล์|ต่ออายุ|เช็ควันหมด|วันหมดอายุ)$/u.test(text)) {
    const { data } = await db.from('renew_customers').select(CUSTOMER_COLS).eq('tenant_id', ctx.shop.id).eq('line_user_id', uid).eq('status', 'active').order('expires_on').limit(10);
    const rows = (data ?? []) as Customer[];
    if (!rows.length) { await say([lineText('ยังไม่มีรายการต่อเมลที่ผูกกับบัญชีนี้ค่ะ กรุณาพิมพ์รหัสที่ได้รับจากแอดมิน (เช่น R12345)')]); return true; }
    const pkgs = await packages(ctx.shop.id);
    // ถึงกำหนดหลายเมล → ใบแจ้งยอดรวม (จ่ายทีเดียว) ตามด้วยการ์ดรายเมล (ต่อทีละเมล / เปลี่ยนแพ็กเกจ)
    const due = rows.filter((c) => isDue(ctx, c));
    const bill = due.length > 1 ? billMessage(ctx, due, pkgs) : null;
    const m = flexMessage(ctx, rows, pkgs, '🔁 ต่อเมล');
    await say([bill, m].filter((x): x is LineMsg => !!x));
    return true;
  }
  return false;   // ข้อความอื่น: ไม่ตอบ (ส่งต่อให้บริการเดิม)
}
