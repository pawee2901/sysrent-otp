/**
 * ข้อความที่บอทระบบแจ้งต่อเมลส่งให้ลูกค้าในแชท LINE — ร้านแก้เองได้ที่หลังบ้าน → แจ้งต่อเมล → ข้อความ (renew_settings.messages · 0046)
 * ใช้ทั้งฝั่งเซิร์ฟเวอร์ (lib/renew.ts / webhook) และหน้าตัวอย่างในหลังบ้าน (ไม่มี server-only) → ตัวอย่างตรงกับที่ส่งจริงเสมอ
 * {ตัวแปร} ถูกแทนด้วยข้อมูลจริงตอนส่ง · เว้นว่าง = ใช้ข้อความตั้งต้น
 */

export type MsgKey =
  | 'link_code' | 'linked' | 'follow' | 'no_renewal' | 'pay' | 'slip_received' | 'wait_approve'
  | 'slip_failed' | 'slip_manual' | 'slip_rejected' | 'renewed' | 'already_renewed' | 'stop_confirm' | 'stopped'
  | 'card_title_list' | 'card_title_soon' | 'card_title_late' | 'card_due' | 'card_late' | 'btn_current' | 'btn_change' | 'btn_stop';

export type MsgDef = { label: string; when: string; vars: string[]; def: string; max?: number };

export const MSG_MAX = 1500;

export const RENEW_MSGS: Record<MsgKey, MsgDef> = {
  // ---------- การ์ดเตือนต่ออายุ (Flex) — หัวการ์ด / บรรทัดกำหนดต่อ / ปุ่ม ----------
  card_title_list: {
    label: 'การ์ด: หัวการ์ดตอนลูกค้าพิมพ์ "ต่อเมล"', when: 'ลูกค้าพิมพ์ ต่อเมล / กด "ต่อทีละเมล" · ไม่เกิน 60 ตัวอักษร',
    vars: ['product', 'email'], max: 60, def: '🔁 ต่อเมล',
  },
  card_title_soon: {
    label: 'การ์ด: หัวการ์ดเตือนก่อนหมดอายุ', when: 'ระบบส่งเตือนอัตโนมัติ / กด "ส่งเตือนตอนนี้" (ยังไม่หมดอายุ) · ไม่เกิน 60 ตัวอักษร',
    vars: ['product', 'email'], max: 60, def: '⏰ {product} ใกล้หมดอายุ',
  },
  card_title_late: {
    label: 'การ์ด: หัวการ์ดเตือนหลังหมดอายุ', when: 'ระบบส่งเตือนอัตโนมัติ / กด "ส่งเตือนตอนนี้" (หมดอายุแล้ว) · ไม่เกิน 60 ตัวอักษร',
    vars: ['product', 'email'], max: 60, def: '⌛ {product} หมดอายุแล้ว',
  },
  card_due: {
    label: 'การ์ด: บรรทัดกำหนดต่อ (ยังไม่เลยกำหนด)', when: 'บรรทัดตัวหนาสีชมพูใต้วันหมดอายุ · ไม่เกิน 120 ตัวอักษร',
    vars: ['deadline', 'late_fee'], max: 120, def: 'แจ้งต่อภายใน {deadline} นี้นะคะ',
  },
  card_late: {
    label: 'การ์ด: บรรทัดเลยกำหนดแล้ว', when: 'บรรทัดตัวหนาสีแดง เมื่อเลยวันต่อราคาปกติ · ไม่เกิน 120 ตัวอักษร',
    vars: ['deadline', 'late_fee'], max: 120, def: 'เลยกำหนดต่อ ({deadline}) แล้ว ต่อตอนนี้ +{late_fee}',
  },
  btn_current: {
    label: 'การ์ด: ปุ่มต่อแพ็กเดิม', when: 'ปุ่มสีชมพูบนสุด · LINE ตัดที่ 40 ตัวอักษร',
    vars: ['package', 'price'], max: 40, def: 'ต่อแพ็กเดิม {package} {price}',
  },
  btn_change: {
    label: 'การ์ด: ปุ่มเปลี่ยนแพ็กเกจ', when: 'ปุ่มสีเทา (แพ็กอื่นที่เปิดอยู่ · ปิดได้ในตั้งค่า) · LINE ตัดที่ 40 ตัวอักษร',
    vars: ['package', 'price'], max: 40, def: 'เปลี่ยนเป็น {package} {price}',
  },
  btn_stop: {
    label: 'การ์ด: ปุ่มไม่ต่ออายุ', when: 'ปุ่มตัวอักษรเทาล่างสุด · ไม่เกิน 40 ตัวอักษร',
    vars: [], max: 40, def: 'ไม่ต้องการต่ออายุแล้ว',
  },

  link_code: {
    label: 'ข้อความส่งรหัสผูกแชท', when: 'แอดมินคัดลอกไปส่งให้ลูกค้า (ตอนเพิ่มลูกค้า / กด "ส่งรหัส")',
    vars: ['code', 'email', 'add_friend'],
    def: 'พิมพ์รหัส {code} ในแชท LINE ร้าน เพื่อรับแจ้งเตือนและต่อเมล {email} อัตโนมัติก่อนหมดอายุค่ะ{add_friend}',
  },
  linked: {
    label: 'เชื่อมต่อ LINE สำเร็จ', when: 'ลูกค้าพิมพ์รหัสผูกแชทแล้ว',
    vars: ['email', 'expiry', 'remind_days'],
    def: 'เชื่อมต่อสำเร็จค่ะ ✅\nเมล: {email}\nหมดอายุ: {expiry}\nระบบจะแจ้งเตือนการต่ออายุในแชทนี้ก่อนหมดอายุ {remind_days} วันค่ะ',
  },
  follow: {
    label: 'ทักทายตอนแอดเพื่อน', when: 'ลูกค้าแอด LINE ร้าน (เฉพาะตอนไม่ได้ใส่ Webhook เดิม)',
    vars: [],
    def: 'ขอบคุณที่เพิ่มเพื่อนนะคะ 💖\nลูกค้าต่อเมล: พิมพ์รหัสที่ได้รับจากแอดมิน (เช่น R12345) เพื่อรับแจ้งเตือนก่อนหมดอายุ และต่อเมลในแชทนี้ได้เลยค่ะ',
  },
  no_renewal: {
    label: 'พิมพ์ "ต่อเมล" แต่ยังไม่ผูกบัญชี', when: 'ลูกค้าพิมพ์ ต่อเมล / เช็ควันหมด แต่ยังไม่มีรายการ',
    vars: [],
    def: 'ยังไม่มีรายการต่อเมลที่ผูกกับบัญชีนี้ค่ะ กรุณาพิมพ์รหัสที่ได้รับจากแอดมิน (เช่น R12345)',
  },
  pay: {
    label: 'ข้อความบอกยอดโอน', when: 'ลูกค้ากดปุ่มต่ออายุ / "ชำระทั้งหมด" (ส่งต่อจากรูป QR)',
    vars: ['email', 'items', 'fee_line', 'amount', 'how_to_pay', 'after_slip'],
    def: '💳 ต่ออายุ {email}\n{items}\n{fee_line}ยอดโอน: {amount}\n\n{how_to_pay}\n\nโอนแล้ว "ส่งรูปสลิป" ในแชทนี้ได้เลยค่ะ {after_slip}',
  },
  slip_received: {
    label: 'ได้รับสลิป — รอแอดมินอนุมัติ', when: 'ลูกค้าส่งสลิป (แบบแอดมินกดอนุมัติเอง)',
    vars: ['email', 'amount'],
    def: 'ได้รับสลิปแล้วค่ะ 🙏\nรอแอดมินอนุมัติการต่ออายุสักครู่นะคะ เมื่อต่อเรียบร้อยระบบจะแจ้งในแชทนี้ค่ะ',
  },
  wait_approve: {
    label: 'กดต่ออายุซ้ำ — ส่งสลิปไปแล้ว', when: 'ลูกค้าส่งสลิปแล้ว รอแอดมินอนุมัติ แต่กดต่ออายุอีก',
    vars: ['email'],
    def: 'ได้รับสลิปของ {email} แล้วค่ะ 🙏\nรอแอดมินอนุมัติการต่ออายุอยู่นะคะ',
  },
  slip_failed: {
    label: 'สลิปไม่ผ่าน (ตรวจอัตโนมัติ)', when: 'SysRent ตรวจสลิปแล้วไม่ผ่าน (ยอดไม่ตรง / สลิปซ้ำ / โอนเข้าบัญชีอื่น ฯลฯ)',
    vars: ['reason', 'email', 'amount'],
    def: '❌ {reason}\n\nหากโอนแล้วจริง กรุณาทักแอดมินพร้อมสลิปค่ะ',
  },
  slip_manual: {
    label: 'ตรวจอัตโนมัติไม่ได้ — แอดมินจะตรวจเอง', when: 'ระบบตรวจสลิปขัดข้อง / ยอดกระเป๋า SysRent ไม่พอ → ส่งให้แอดมินอนุมัติ',
    vars: ['email', 'amount'],
    def: 'ได้รับสลิปแล้วค่ะ ระบบตรวจอัตโนมัติขัดข้อง แอดมินจะตรวจและต่ออายุให้เร็วที่สุดนะคะ 🙏',
  },
  slip_rejected: {
    label: 'แอดมินกด "สลิปไม่ผ่าน"', when: 'แอดมินกดสลิปไม่ผ่านในหลังบ้าน',
    vars: [],
    def: '❌ สลิปค่าต่ออายุยังไม่ผ่านการตรวจค่ะ กรุณาทักแอดมินพร้อมสลิป หรือพิมพ์ "ต่อเมล" เพื่อทำรายการใหม่',
  },
  renewed: {
    label: 'ต่ออายุสำเร็จ', when: 'สลิปผ่าน / แอดมินกดยืนยันรับเงิน / แอดมินกดต่อเอง (ติ๊กแจ้งลูกค้า)',
    vars: ['email', 'expiry', 'package', 'readd_line'],
    def: '✅ ต่ออายุเรียบร้อยค่ะ\nเมล: {email}\nใช้ได้ถึง {expiry}{readd_line}\n\nขอบคุณที่ใช้บริการนะคะ 💖',
  },
  already_renewed: {
    label: 'กดต่ออายุซ้ำ — เพิ่งต่อเสร็จ', when: 'ต่ออายุไปแล้วภายใน 24 ชม. แต่ลูกค้ากดจากการ์ดเก่า',
    vars: ['email', 'expiry'],
    def: 'รายการ {email} ต่ออายุเรียบร้อยแล้วค่ะ ✅\nใช้ได้ถึง {expiry}',
  },
  stop_confirm: {
    label: 'ถามยืนยันไม่ต่ออายุ', when: 'ลูกค้ากด "ไม่ต้องการต่ออายุแล้ว" (มีปุ่ม ยืนยันไม่ต่อ / ยกเลิก) · ไม่เกิน 240 ตัวอักษร',
    vars: ['email', 'expiry'], max: 240,
    def: 'ยืนยันไม่ต่ออายุ\n{email} ใช่ไหมคะ?',
  },
  stopped: {
    label: 'รับทราบไม่ต่ออายุ', when: 'ลูกค้ากด "ยืนยันไม่ต่อ"',
    vars: ['email', 'expiry'],
    def: 'รับทราบค่ะ ระบบจะไม่แจ้งเตือนต่ออายุ {email} อีก\nใช้งานได้ถึง {expiry}\n\nขอบคุณที่ใช้บริการนะคะ 💖',
  },
};

// ---------- ปุ่มเพิ่มเติมบนการ์ดเตือน (ร้านตั้งเอง · otp_tenants.texts.renew_buttons) ----------
/** link = เปิดลิงก์ (https:// · tel: · line://) · text = ลูกค้ากดแล้วส่งข้อความนี้เข้าแชท (เช่น "ทักแอดมิน") */
export type CardButton = { label: string; kind: 'link' | 'text'; value: string };
export const CARD_BTN_MAX = 3;
export const cardLinkOk = (v: string) => /^(https:\/\/[^\s]+|tel:[+\d][\d-]{2,20}|line:\/\/[^\s]+)$/i.test(v.trim());

export function cleanCardButtons(v: unknown): CardButton[] {
  return (Array.isArray(v) ? v : []).flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const label = String(o.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const kind = o.kind === 'link' ? 'link' : 'text';
    const value = String(o.value ?? '').trim().slice(0, kind === 'link' ? 1000 : 300);
    if (!label || !value || (kind === 'link' && !cardLinkOk(value))) return [];
    return [{ label, kind, value } as CardButton];
  }).slice(0, CARD_BTN_MAX);
}

/** ชื่อตัวแปร (ปุ่มแทรกในหลังบ้าน) */
export const VAR_LABEL: Record<string, string> = {
  code: 'รหัสผูกแชท', email: 'เมลลูกค้า', add_friend: 'ลิงก์แอดไลน์ร้าน', expiry: 'วันหมดอายุ', remind_days: 'เตือนก่อนกี่วัน',
  items: 'รายการแพ็กเกจ', fee_line: 'บรรทัดค่าต่อช้า', amount: 'ยอดโอน', how_to_pay: 'วิธีโอน (QR / บัญชี)', after_slip: 'หลังส่งสลิป',
  reason: 'เหตุผลที่ไม่ผ่าน', package: 'ชื่อแพ็กเกจ', readd_line: 'บรรทัดเพิ่มเมลกลับ',
  product: 'แพ็กเกจปัจจุบัน', deadline: 'วันสุดท้ายที่ต่อราคาปกติ', late_fee: 'ค่าต่อช้า', price: 'ราคา (รวมค่าต่อช้า)',
};

/** ค่าตัวอย่าง (หน้าตัวอย่างในหลังบ้าน) */
export const SAMPLE_VARS: Record<string, string> = {
  code: 'R48213', email: 'customer@gmail.com', add_friend: '\nแอดไลน์ร้าน: https://line.me/R/ti/p/@myshop', expiry: '30 พ.ย. 2569',
  remind_days: '3', items: 'แพ็กเกจ: YouTube 1 เดือน (30 วัน)', fee_line: '', amount: '฿59',
  how_to_pay: 'สแกน QR ด้านบนจ่ายยอดนี้พอดี (ชื่อบัญชี ร้านของฉัน) · QR ใช้ได้ 15 นาที', after_slip: 'ระบบจะต่ออายุให้อัตโนมัติ',
  reason: 'ยอดในสลิป ฿50 ไม่ตรงกับยอดที่ต้องโอน ฿59', package: 'YouTube 1 เดือน', readd_line: '',
  product: 'YouTube 1 เดือน', deadline: '2 ธ.ค.', late_fee: '฿10', price: '฿59',
};

export const fillVars = (t: string, vars: Record<string, string | number>) =>
  t.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** ข้อความที่ใช้จริง: ของร้าน (ถ้าแก้ไว้) ไม่งั้นข้อความตั้งต้น แล้วแทนตัวแปร */
export function renderMsg(custom: Record<string, string> | null | undefined, key: MsgKey, vars: Record<string, string | number> = {}) {
  const t = (custom?.[key] ?? '').trim() || RENEW_MSGS[key].def;
  return fillVars(t, vars).slice(0, RENEW_MSGS[key].max ?? 4900);
}
