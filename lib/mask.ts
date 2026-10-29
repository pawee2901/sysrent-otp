/** ปิดบัง API Key / URL ก่อนส่งไปหน้าเว็บ — ตัวจริงอยู่ฝั่งเซิร์ฟเวอร์เท่านั้น (DevTools ของหลังบ้านจะไม่เห็นคีย์เต็ม) */
export const maskToken = (t: string) => (t.length <= 10 ? '•'.repeat(t.length) : `${t.slice(0, 6)}••••••${t.slice(-4)}`);
