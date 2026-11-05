/** เว็บตัวแทน: วิธียืนยันก่อนขอ OTP ของแต่ละอีเมล (ร้านเลือกเอง) */
export const ACCESS_TYPES = ['pin', 'username', 'email'] as const;
export type AccessType = (typeof ACCESS_TYPES)[number];

export const ACCESS_LABEL: Record<AccessType, string> = { pin: 'รหัส 4 หลัก', username: 'ชื่อยูส', email: 'อีเมลตัวแทน' };

export const accessTypeOf = (v: unknown): AccessType => (ACCESS_TYPES.includes(v as AccessType) ? (v as AccessType) : 'pin');

/** จัดรูปค่าที่กรอก (ชื่อยูส/อีเมลไม่สนตัวพิมพ์เล็ก-ใหญ่) */
export function normalizeAccess(type: AccessType, v: string): string {
  const s = v.trim();
  return type === 'pin' ? s.replace(/\D/g, '') : s.toLowerCase();
}

/** ตรวจค่าที่ร้านตั้ง ('' = ยังไม่ตั้ง ผ่านได้) → ข้อความผิดพลาด หรือ null */
export function accessProblem(type: AccessType, v: string): string | null {
  if (!v) return null;
  if (type === 'pin') return /^\d{4}$/.test(v) ? null : 'รหัสผ่านลูกค้าต้องเป็นตัวเลข 4 หลัก';
  if (type === 'email') return v.length <= 120 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? null : 'อีเมลตัวแทนไม่ถูกต้อง';
  return /^[a-z0-9ก-๙_.\-]{2,40}$/.test(v) ? null : 'ชื่อยูสใช้ a-z 0-9 ภาษาไทย _ . - ยาว 2–40 ตัว (ไม่มีเว้นวรรค)';
}

/** ข้อความที่แสดงบนปุ่มในหลังบ้าน */
export const accessBadge = (type: AccessType, v: string) => (!v ? '' : type === 'pin' ? `รหัส ${v}` : type === 'username' ? `ยูส ${v}` : `เมล ${v}`);
