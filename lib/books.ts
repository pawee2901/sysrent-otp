/** ตัวช่วยบัญชีร้าน (ใช้ได้ทั้งเซิร์ฟเวอร์และหน้าเว็บ) */

/** วันนี้ตามเวลาไทย YYYY-MM-DD */
export function todayTH(): string {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** บวกเดือนให้วันที่ YYYY-MM-DD (31 ม.ค. + 1 เดือน = 28/29 ก.พ.) */
export function addMonths(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export type PayState = { key: 'paid' | 'soon' | 'overdue' | 'never' | 'stopped'; label: string; days: number };

/** สถานะการจ่ายของลูกค้า: จ่ายแล้ว / ใกล้ครบ (≤ 3 วัน) / ค้างจ่าย / ยังไม่เคยจ่าย / หยุดเช่า */
export function payState(c: { paid_until: string | null; active: boolean }, today = todayTH()): PayState {
  if (!c.active) return { key: 'stopped', label: 'หยุดเช่า', days: 0 };
  if (!c.paid_until) return { key: 'never', label: 'ยังไม่จ่าย', days: 0 };
  const d = daysBetween(today, c.paid_until);
  if (d < 0) return { key: 'overdue', label: `ค้างจ่าย ${-d} วัน`, days: d };
  if (d <= 3) return { key: 'soon', label: d === 0 ? 'ครบวันนี้' : `ใกล้ครบ (อีก ${d} วัน)`, days: d };
  return { key: 'paid', label: 'จ่ายแล้ว', days: d };
}

export const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const monthLabel = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${THAI_MONTHS[m - 1]} ${y + 543}`; };
export const thDate = (ymd: string | null) => {
  if (!ymd) return '-';
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${THAI_MONTHS_SHORT[m - 1]} ${String(y + 543).slice(2)}`;
};

export const INCOME_CATS = ['ค่าเช่าลูกค้า', 'ขายบัญชี / รหัส', 'อื่น ๆ'];
export const EXPENSE_CATS = ['ค่าบัญชีแอป (ต้นทุน)', 'ค่าเช่าเว็บ', 'ค่าโฆษณา', 'อื่น ๆ'];
