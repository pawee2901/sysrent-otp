/**
 * ตัวกรองอีเมล — เลือกให้แต่ละแอปว่า "เมลแบบไหน" ที่ลูกค้าจะเห็น (เช่น เฉพาะรหัสเข้าสู่ระบบ ไม่รวมโปรโมชั่น/รีเซ็ตรหัสผ่าน)
 *   เทมเพลตระบบ (SYSTEM_FILTERS) ใช้ได้ทันที · ร้านกด "คัดลอก" ไปแก้เป็นตัวกรองของตัวเองได้
 *   เก็บที่ otp_tenants.texts.filters = { custom: MailFilter[], apps: { [appId]: filterId } } (ไม่ต้อง migration)
 *   แอปที่ตั้งตัวกรองไว้ ใช้ตัวกรองแทน Keyword เดิม · ไม่ได้ตั้ง = ใช้ Keyword แบบเดิม
 *
 * กฎการจับ (ไม่สนตัวพิมพ์เล็ก-ใหญ่ · คำ = ข้อความที่ต้องมีอยู่ในเมล):
 *   sender  — ผู้ส่งต้องมีคำใดคำหนึ่ง (เมล Maily ที่ส่งต่อเข้ากล่องกลาง ดูในเนื้อหาด้วย) · ว่าง = ผู้ส่งไหนก็ได้
 *   match   — หัวข้อหรือเนื้อหาต้องมีคำใดคำหนึ่ง · ว่าง = ไม่บังคับ
 *   exclude — หัวข้อหรือเนื้อหามีคำใดคำหนึ่ง = ไม่แสดงเมลนั้น
 */
export type MailFilter = { id: string; name: string; desc: string; sender: string[]; match: string[]; exclude: string[] };
export type FilterState = { custom: MailFilter[]; apps: Record<string, string> };

export const FILTER_LIMITS = { custom: 30, words: 40, word: 80, name: 60, desc: 160 };

const NETFLIX_LOGIN = ['sign-in code', 'sign in code', 'login code', 'รหัสลงชื่อเข้าใช้', 'รหัสสำหรับลงชื่อเข้าใช้', 'รหัสเข้าสู่ระบบ', 'enter this code', 'ป้อนรหัสนี้', 'verification code', 'รหัสยืนยัน'];
const NETFLIX_TEMP = ['temporary access', 'temporary code', 'รหัสเข้าใช้งานชั่วคราว', 'เข้าใช้งานชั่วคราว', 'รหัสชั่วคราว', 'travel', 'traveling', 'เดินทาง', 'นอกครัวเรือน', 'get code', 'รับรหัส'];
const NETFLIX_PROMO = ['new on netflix', 'มาใหม่บน netflix', 'top 10', 'coming soon', 'เร็ว ๆ นี้', 'reset your password', 'password reset', 'รีเซ็ตรหัสผ่าน', 'ตั้งรหัสผ่านใหม่'];

const sys = (id: string, name: string, desc: string, sender: string[], match: string[], exclude: string[]): MailFilter =>
  ({ id: `sys:${id}`, name, desc, sender, match, exclude });

export const SYSTEM_FILTERS: MailFilter[] = [
  sys('alibaba', 'Alibaba Login OTP', 'แสดงเฉพาะรหัสยืนยันเข้าสู่ระบบ Alibaba',
    ['alibaba', 'aliyun', 'alibabacloud'],
    ['verification code', 'verify code', 'login', 'sign in', '验证码', 'รหัสยืนยัน'],
    ['order', 'promotion', 'newsletter', 'invoice', 'คำสั่งซื้อ', 'โปรโมชั่น']),
  sys('chatgpt', 'ChatGPT Login OTP', 'แสดงเฉพาะรหัสยืนยัน / login code ของ ChatGPT',
    ['openai', 'chatgpt'],
    ['code', 'รหัส'],
    ['reset your password', 'password reset', 'รีเซ็ตรหัสผ่าน', 'invoice', 'receipt', 'invited you', 'ใบเสร็จ']),
  sys('disney', 'Disney+ Login OTP', 'แสดงเฉพาะรหัสยืนยันอีเมล / One-Time Passcode ของ Disney+ (ไม่รวม Hotstar)',
    ['disney'],
    ['one-time passcode', 'passcode', 'verification code', 'verify your email', 'รหัสผ่านแบบใช้ครั้งเดียว', 'รหัสยืนยัน', 'ยืนยันอีเมล'],
    ['hotstar', 'reset your password', 'รีเซ็ตรหัสผ่าน', 'receipt', 'ใบเสร็จ']),
  sys('google', 'Google Login OTP', 'แสดงเฉพาะรหัสยืนยันเข้าสู่ระบบ Google (ไม่รวมคำเชิญ Family Group)',
    ['google'],
    ['verification code', 'sign-in code', 'รหัสยืนยัน', 'รหัสการยืนยัน', 'g-'],
    ['family group', 'family', 'ครอบครัว', 'invited', 'invitation', 'คำเชิญ', 'เชิญคุณ', 'security alert', 'การแจ้งเตือนความปลอดภัย']),
  sys('monomax', 'Monomax Login OTP', 'แสดงเฉพาะรหัสยืนยันลงทะเบียน / เข้าสู่ระบบ Monomax',
    ['monomax'],
    ['otp', 'verification', 'verify', 'รหัส', 'ยืนยัน', 'ลงทะเบียน', 'เข้าสู่ระบบ'],
    ['promotion', 'โปรโมชั่น', 'receipt', 'ใบเสร็จ']),
  sys('netflix-login', 'Netflix Login OTP', 'แสดงเฉพาะรหัสเข้าสู่ระบบ Netflix (ไม่รวมอีเมลโปรโมชั่นหรือรีเซ็ตรหัสผ่าน)',
    ['netflix'], NETFLIX_LOGIN, [...NETFLIX_PROMO, 'temporary access', 'รหัสเข้าใช้งานชั่วคราว']),
  sys('netflix-login-travel', 'Netflix OTP (Login + Travel)', 'แสดงรหัสเข้าสู่ระบบ Netflix และรหัสเข้าใช้งานชั่วคราว (ไม่รวมโปรโมชั่น)',
    ['netflix'], [...NETFLIX_LOGIN, ...NETFLIX_TEMP], NETFLIX_PROMO),
  sys('netflix-temp', 'Netflix Temporary Access OTP', 'แสดงเฉพาะอีเมลขอรหัสเข้าใช้งาน Netflix ชั่วคราว (นอกครัวเรือน / เดินทาง)',
    ['netflix'], NETFLIX_TEMP, NETFLIX_PROMO),
  sys('roblox', 'Roblox Login OTP', 'แสดงเฉพาะอีเมลยืนยัน / login request ของ Roblox (ไม่รวม reset password)',
    ['roblox'],
    ['verification', 'verify', 'login request', 'log in', 'login', 'sign in', 'code', 'ยืนยัน'],
    ['reset password', 'password reset', 'reset your password', 'รีเซ็ตรหัสผ่าน', 'receipt', 'purchase', 'ใบเสร็จ']),
  sys('spotify', 'Spotify Login OTP', 'แสดงเฉพาะรหัสเข้าสู่ระบบ Spotify',
    ['spotify'],
    ['login code', 'log in', 'code', 'รหัส'],
    ['reset your password', 'password reset', 'รีเซ็ตรหัสผ่าน', 'receipt', 'ใบเสร็จ', 'offer', 'ข้อเสนอ']),
  sys('wetv', 'WeTV Login OTP', 'แสดงเฉพาะรหัสยืนยันเข้าสู่ระบบ WeTV',
    ['wetv', 'tencent'],
    ['verification code', 'otp', 'code', 'รหัสยืนยัน', '验证码'],
    ['promotion', 'โปรโมชั่น', 'subscription', 'receipt', 'ใบเสร็จ']),
  sys('iqiyi', 'iQIYI Login OTP', 'แสดงเฉพาะรหัส OTP เข้าสู่ระบบ iQIYI',
    ['iqiyi', '爱奇艺', 'iq.com'],
    ['verification code', 'otp', 'code', 'รหัส', '验证码'],
    ['promotion', 'โปรโมชั่น', 'receipt', 'ใบเสร็จ']),
];

const words = (v: unknown): string[] => {
  const arr = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\n]+/) : [];
  return [...new Set(arr.map((w) => String(w ?? '').trim().toLowerCase().slice(0, FILTER_LIMITS.word)).filter(Boolean))].slice(0, FILTER_LIMITS.words);
};
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function cleanFilter(v: unknown): MailFilter | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = str(o.id, 40);
  if (!/^c:[a-z0-9]{4,32}$/i.test(id)) return null;
  const f = { id, name: str(o.name, FILTER_LIMITS.name) || 'ตัวกรองของฉัน', desc: str(o.desc, FILTER_LIMITS.desc), sender: words(o.sender), match: words(o.match), exclude: words(o.exclude) };
  // ไม่มีคำให้จับเลยสักช่อง = ตัวกรองนี้ปล่อยทุกเมล → ไม่รับ
  return f.sender.length || f.match.length ? f : null;
}

/** ค่าที่อ่านจากฐานข้อมูล / ที่หน้าเว็บส่งมา → รูปแบบที่ปลอดภัย (ตัดตัวกรองของแอปที่ชี้ไปยังตัวกรองที่ไม่มีแล้ว) */
export function cleanFilters(v: unknown): FilterState {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const custom = (Array.isArray(o.custom) ? o.custom : []).map(cleanFilter).filter((f): f is MailFilter => !!f).slice(0, FILTER_LIMITS.custom);
  const ids = new Set([...SYSTEM_FILTERS, ...custom].map((f) => f.id));
  const apps: Record<string, string> = {};
  for (const [k, id] of Object.entries((o.apps && typeof o.apps === 'object' ? o.apps : {}) as Record<string, unknown>)) {
    if (/^[0-9a-f-]{36}$/i.test(k) && typeof id === 'string' && ids.has(id)) apps[k] = id;
  }
  return { custom, apps };
}

export function findFilter(state: FilterState, id: string | undefined): MailFilter | null {
  if (!id) return null;
  return SYSTEM_FILTERS.find((f) => f.id === id) ?? state.custom.find((f) => f.id === id) ?? null;
}

export function newFilterId(): string {
  return `c:${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/**
 * เมลผ่านตัวกรองไหม
 * senderInText: เมลที่ส่งต่อ (Maily) ผู้ส่งเป็นคนที่ส่งต่อ → ดูชื่อบริการในเนื้อหาด้วย
 * skipSender: แหล่งที่กรองผู้ส่งมาแล้ว (Cloud Run) → ไม่ต้องตรวจผู้ส่ง
 */
export function filterAllows(f: MailFilter, m: { from: string; subject: string; text: string }, opt: { senderInText?: boolean; skipSender?: boolean } = {}): boolean {
  const from = m.from.toLowerCase();
  const body = `${m.subject} ${m.text}`.toLowerCase();
  if (!opt.skipSender && f.sender.length) {
    const hay = opt.senderInText ? `${from} ${body}` : from;
    if (!f.sender.some((w) => hay.includes(w))) return false;
  }
  if (f.match.length && !f.match.some((w) => body.includes(w))) return false;
  return !f.exclude.some((w) => body.includes(w));
}
