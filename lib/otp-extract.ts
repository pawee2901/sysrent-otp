/**
 * ดึงรหัส OTP หรือลิงก์ยืนยันออกจากเนื้อหาอีเมล
 * คืนทั้งโค้ดตัวเลข (ถ้ามี) และลิงก์ยืนยัน (ถ้ามี) — ฝั่งหน้าเว็บเลือกแสดงตามที่เจอ
 */
export type Extracted = { code: string | null; link: string | null };

// ลิงก์ยืนยัน/อนุมัติของบริการสตรีมมิง (เช่น ปุ่ม "ใช่ นี่คือฉัน" ของ Netflix)
const LINK_HINTS = /(verify|confirm|approve|update-primary-location|account\/travel|household|รหัส|ยืนยัน|household|temporary-access|watch-now)/i;

// คำที่มักอยู่หน้ารหัส (ไทย / อังกฤษ / จีน เช่น MangoTV "校验码为：797253")
const CODE_WORDS = 'code|otp|รหัส|โค้ด|verification|passcode|pin|验证码|校验码|驗證碼|驗證碼|动态码';

export function extractOtp(subject: string, text: string, html: string, opts: { digits?: number[]; netflix?: boolean } = {}): Extracted {
  const htmlText = stripHtml(html);
  const body = `${subject}\n${htmlText}\n${text}`;

  // 1) ลิงก์ยืนยัน: หา URL ที่ดูเป็นลิงก์ยืนยันตัวตน (รวม href ใน HTML ที่ถูกตัดแท็กออกไปด้วย)
  let link: string | null = null;
  const hrefs = [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const urls = [...hrefs, ...(body.match(/https?:\/\/[^\s"'<>)]+/gi) ?? [])];
  for (const u of urls) {
    if (/^https?:\/\//i.test(u) && LINK_HINTS.test(u)) { link = u; break; }
  }

  // 2) โค้ดตัวเลข ที่อยู่ถัดจากคำว่า code/otp/รหัส/verification — เอา "ชุดแรกตามลำดับในเมล"
  //    ตัวเลขติดกัน (482193) หรือแยกช่อง/เว้นวรรค (1 6 5 5 · 482 193) ใช้กฎเดียวกัน
  //    (เดิมหาแบบติดกันทั่วทั้งเมลก่อน → ไปเจอเลขท้ายเมล/อ้างอิงแทนรหัสจริงที่แยกช่องอยู่บนหัวเมล เช่น Netflix "1 6 5 5")
  const grab = (min: number, max: number) => {
    const m = body.match(new RegExp(`(?:${CODE_WORDS})[^0-9]{0,40}(?<!\\d)(\\d(?:[ \\-]?\\d){${min - 1},${max - 1}})(?![ \\-]?\\d)`, 'i'));
    return m ? m[1].replace(/\D/g, '') : null;
  };
  let code: string | null = null;
  // ตั้งค่าให้หาความยาวที่กำหนดก่อน (เช่น Netflix ปุ่ม "4" = หารหัส 4 หลักก่อน กันดึงเลขผิดชุด)
  for (const n of opts.digits ?? []) {
    const hit = grab(n, n);
    if (hit && !(n === 4 && /^(19|20)\d\d$/.test(hit))) return { code: hit, link };   // ปี (เช่น 2026) ไม่ใช่รหัส
  }
  if (opts.netflix) {
    // Match the code next to its label within a single copy of the message.
    const labeled = /(?:\b(?:(?:your|netflix|verification|security|sign[ -]in|login|temporary access)\s+code|otp|passcode)\b|^\s*code\b|รหัส(?:ยืนยัน(?:ตัวตน)?|เข้าสู่ระบบ|ผ่านชั่วคราว|ใช้ครั้งเดียว|\s*OTP)|โค้ดยืนยัน)\s*(?:ของคุณ\s*)?(?:is\b\s*|คือ\s*)?[:：]?\s*(\d(?:(?:[ \t\u00a0-]*\d){5}|(?:[ \t\u00a0-]*\d){3}))(?![ \t\u00a0-]*\d)/im;
    for (const part of [subject, htmlText, text]) {
      const hit = part.match(labeled)?.[1]?.replace(/\D/g, '');
      if (hit && (hit.length === 6 || !/^(19|20)\d\d$/.test(hit))) return { code: hit, link };
    }
    const legacy = grab(4, 4);
    return { code: legacy && !/^(19|20)\d\d$/.test(legacy) ? legacy : null, link };
  }
  code = grab(4, 8);
  // เลขที่เจอเป็นปี (เช่น "© 2026" ท้ายเมล) แต่ในเมลมีรหัส 6 หลักเดี่ยว ๆ → ใช้รหัส 6 หลักแทน
  if (code && /^(19|20)\d\d$/.test(code)) {
    const six = body.match(/(?<![\d.,:/#-])(\d{6})(?![\d.,:/-])/);
    if (six) code = six[1];
  }
  if (!code) {
    // สำรอง: โค้ดตัวเลข 6 หลักเดี่ยว ๆ ที่ไม่ติดกับตัวเลขอื่น
    const m = body.match(/(?<!\d)(\d{6})(?!\d)/);
    if (m) code = m[1];
  }

  return { code, link };
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ');
}
