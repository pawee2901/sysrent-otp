/**
 * หน้าแยกปัญหาก่อนค้นหารหัส (เช่น Netflix: ไม่อยู่ในครัวเรือน / รหัสเข้าสู่ระบบ 6 หลัก / 4 หลัก)
 * ลูกค้ากดแอป → เลือกการ์ดปัญหา → กด "ดูวิธีแก้" → อ่านขั้นตอน แล้วกรอกอีเมลค้นหาท้ายหน้าต่าง
 * ร้านแก้ข้อความ / รูป / ขั้นตอนเองได้ — เก็บใน otp_tenants.texts.guides[appId] (ไม่ต้องเพิ่มคอลัมน์)
 * ใช้ทั้งฝั่ง server (บันทึก / กรองผลค้นหา) และหน้าเว็บ
 */

/** ผลที่ค้นหาให้ของการ์ดนี้ */
export type GuideKind = 'household' | 'code6' | 'code4' | 'all';
export const KIND_LABEL: Record<GuideKind, string> = {
  household: 'ลิงก์ยืนยันครัวเรือน',
  code6: 'รหัส 6 หลัก',
  code4: 'รหัส 4 หลัก',
  all: 'ทุกแบบ (เมลล่าสุด)',
};

export type GuideStep = { text: string; sub: string };
export type GuideSection = { label: string; steps: GuideStep[] };
export type GuideCard = {
  id: string;
  on: boolean;
  title: string;      // ชื่อการ์ด เช่น "ไม่อยู่ในครัวเรือน"
  tag: string;        // ป้ายเล็กใต้ชื่อ เช่น "HouseHold"
  image: string;      // รูปบนการ์ด (https) · ว่าง = ภาพจำลองหน้าจอของระบบ
  kind: GuideKind;
  heading: string;    // หัวหน้าต่างวิธีแก้ เช่น "คำแนะนำการใช้งาน"
  sections: GuideSection[];
  finalLabel: string; // หัวข้อช่องค้นหาท้ายหน้าต่าง
  note: string;       // ข้อความเตือนท้ายหน้าต่าง
};
export type AppGuide = { on: boolean; title: string; cards: GuideCard[] };
export type Guides = Record<string, AppGuide>;   // key = app id

export const LIMITS = { cards: 6, sections: 4, steps: 8, text: 160, note: 300 };

const step = (text: string, sub = ''): GuideStep => ({ text, sub });

/** ค่าเริ่มต้นของ Netflix (ร้านกด "ใช้ค่าเริ่มต้น" แล้วแก้ต่อได้) */
export function netflixDefaults(): AppGuide {
  return {
    on: true,
    title: 'เลือกปัญหาที่เจอ',
    cards: [
      {
        id: 'household', on: true, title: 'ไม่อยู่ในครัวเรือน', tag: 'HouseHold', image: '', kind: 'household',
        heading: 'คำแนะนำการใช้งาน',
        sections: [
          { label: 'มือถือ ไอแพด คอมพิวเตอร์', steps: [step("กดปุ่ม 'ขอรับชมชั่วคราว'", 'Watch temporarily'), step("กดปุ่ม 'ส่งอีเมล'", 'Send email')] },
          { label: 'สำหรับ TV', steps: [step("กดปุ่ม 'นี่คือบัญชีของฉัน'", 'This is my account'), step("กดปุ่ม 'ฉันกำลังเดินทาง'", "I'm Traveling"), step("กดปุ่ม 'ส่งอีเมล'", 'Send email')] },
        ],
        finalLabel: 'ค้นหาเลขครัวเรือนในหน้านี้เลย',
        note: 'ลิงก์/รหัสมีอายุจำกัด หากไม่พบ ให้กดส่งอีเมลใหม่ใน Netflix แล้วค้นหาอีกครั้ง',
      },
      {
        id: 'code6', on: true, title: 'รหัสเข้าสู่ระบบ 6 หลัก', tag: '6 Digit', image: '', kind: 'code6',
        heading: 'วิธีเช็คเลขเข้าสู่ระบบ 6 หลัก',
        sections: [
          { label: 'ขั้นตอนที่ 1', steps: [step('ถ้าเข้าสู่ระบบแล้วขึ้นว่า "โปรดยืนยันว่าเป็นบัญชีที่ถูกต้อง"', 'ให้เลือก "ส่งรหัสทางอีเมล"')] },
        ],
        finalLabel: 'ค้นหารหัสในหน้านี้เลย',
        note: 'หลังจากพบเลข ให้นำไปกรอกในแอป Netflix · เลขมีอายุ 15 นาที หากเลยเวลา กรุณากดส่งรหัสใหม่ใน Netflix แล้วค่อยค้นหาอีกครั้ง',
      },
      {
        id: 'code4', on: false, title: 'รหัสเข้าสู่ระบบ 4 หลัก', tag: '4 Digit', image: '', kind: 'code4',
        heading: 'วิธีเข้าสู่ระบบด้วยรหัส 4 หลัก',
        sections: [
          { label: 'ขั้นตอนที่ 1', steps: [step('ที่หน้าเข้าสู่ระบบ เลือก "ใช้รหัสเข้าสู่ระบบ"', 'Use a sign-in code'), step('ใส่อีเมลบัญชี แล้วกด "ส่งรหัส"', 'Send code')] },
        ],
        finalLabel: 'ค้นหารหัสในหน้านี้เลย',
        note: 'รหัสมีอายุ 15 นาที หากไม่พบ ให้กดส่งรหัสใหม่ แล้วค้นหาอีกครั้ง',
      },
    ],
  };
}

export const blankCard = (n: number): GuideCard => ({
  id: `c${Date.now().toString(36)}${n}`, on: true, title: 'ปัญหาใหม่', tag: '', image: '', kind: 'all',
  heading: 'คำแนะนำการใช้งาน', sections: [{ label: 'ขั้นตอนที่ 1', steps: [step('')] }], finalLabel: 'ค้นหารหัสในหน้านี้เลย', note: '',
});

const str = (v: unknown, max = LIMITS.text) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const IMG = /^https:\/\/[^\s"'()\\<>]+$/;
const KINDS = Object.keys(KIND_LABEL) as GuideKind[];

function cleanCard(raw: unknown, i: number): GuideCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const sections = (Array.isArray(r.sections) ? r.sections : []).slice(0, LIMITS.sections).map((s) => {
    const o = (s ?? {}) as Record<string, unknown>;
    const steps = (Array.isArray(o.steps) ? o.steps : []).slice(0, LIMITS.steps)
      .map((x) => ({ text: str((x as GuideStep)?.text), sub: str((x as GuideStep)?.sub) }))
      .filter((x) => x.text || x.sub);
    return { label: str(o.label, 60), steps };
  }).filter((s) => s.label || s.steps.length);
  const image = str(r.image, 500);
  return {
    id: str(r.id, 40).replace(/[^\w-]/g, '') || `c${i}`,
    on: r.on !== false,
    title: str(r.title, 60) || 'ปัญหา',
    tag: str(r.tag, 30),
    image: IMG.test(image) ? image : '',
    kind: KINDS.includes(r.kind as GuideKind) ? (r.kind as GuideKind) : 'all',
    heading: str(r.heading, 80),
    sections,
    finalLabel: str(r.finalLabel, 80),
    note: str(r.note, LIMITS.note),
  };
}

export function cleanGuide(raw: unknown): AppGuide | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const cards = (Array.isArray(r.cards) ? r.cards : []).slice(0, LIMITS.cards).map(cleanCard).filter((c): c is GuideCard => !!c);
  return { on: r.on === true, title: str(r.title, 80), cards };
}

/** อ่าน texts.guides → เก็บเฉพาะแอปที่รูปแบบถูกต้อง */
export function cleanGuides(raw: unknown): Guides {
  const out: Guides = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, g] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) continue;
    const c = cleanGuide(g);
    if (c) out[id] = c;
  }
  return out;
}

/** เฉพาะแอปที่เปิดหน้าแยกปัญหาและมีการ์ดที่เปิดอยู่ (ส่งให้หน้าลูกค้า) */
export function liveGuides(g: Guides, appIds: string[]): Guides {
  const out: Guides = {};
  for (const id of appIds) {
    const x = g[id];
    if (!x?.on) continue;
    const cards = x.cards.filter((c) => c.on);
    if (cards.length) out[id] = { ...x, cards };
  }
  return out;
}

/** กรองผลค้นหาตามการ์ดที่ลูกค้าเลือก */
// เมลครัวเรือน / รับชมชั่วคราว / กำลังเดินทาง (บางฉบับมีรหัสด้วย เช่น รหัสรับชมชั่วคราว)
const HOUSEHOLD = /household|ครัวเรือน|temporary|ชั่วคราว|travel|เดินทาง/i;

export function matchesKind(h: { code: string | null; link: string | null; subject?: string; blocked?: boolean }, kind: GuideKind): boolean {
  const len = (h.code ?? '').replace(/\D/g, '').length;
  if (kind === 'household') return HOUSEHOLD.test(h.subject ?? '') || (!!h.link && !h.code);
  if (kind === 'code6') return len === 6 || !!h.blocked;
  if (kind === 'code4') return len === 4;
  return true;
}
