import 'server-only';
import { boxInbox, plain, type InboxMail } from '@/lib/imap';

/**
 * ส่งต่อ Gmail เข้ากล่องรับรหัส
 *   ร้านเลือก 1 กล่องของร้านเป็น "กล่องรับรหัส" (texts.forward.receiver = id กล่อง)
 *   แล้วเพิ่มอีเมลบัญชีแอป (เช่น Netflix) ที่ตั้งส่งต่อเข้ามา (texts.forward.sources)
 *   Gmail ส่งเมล "Gmail Forwarding Confirmation" เข้ากล่องรับรหัส → หน้านี้แสดงรหัสยืนยัน / ลิงก์ ให้ร้านกดยืนยันเอง
 *   ลูกค้าค้นหาด้วยอีเมลบัญชีแอปได้เลย — ระบบอ่านกล่องรับรหัสแล้วจับคู่จากผู้รับเดิมในหัวจดหมาย (Gmail ส่งต่อคงหัว To เดิมไว้)
 */
export type ForwardState = { receiver: string; sources: string[] };
export const FORWARD_MAX = 200;

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

export function cleanForward(v: unknown): ForwardState {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const receiver = typeof o.receiver === 'string' && /^[0-9a-f-]{36}$/i.test(o.receiver) ? o.receiver : '';
  const sources = [...new Set((Array.isArray(o.sources) ? o.sources : [])
    .map((s) => String(s ?? '').trim().toLowerCase())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 120))].slice(0, FORWARD_MAX);
  return { receiver, sources };
}

export type Confirm = { source: string; code: string; link: string; at: string };

const isConfirmMail = (m: InboxMail) =>
  /forwarding-noreply@google\.com/i.test(m.from) || /forwarding confirmation|การยืนยันการส่งต่อ|ยืนยันการส่งต่อ/i.test(m.subject);

/** เมลยืนยันการส่งต่อของ Gmail → อีเมลต้นทาง + รหัส 9 หลัก + ลิงก์ยืนยัน */
export function parseConfirm(m: InboxMail, receiver: string): Confirm | null {
  if (!isConfirmMail(m)) return null;
  const html = m.html.replace(/&amp;/g, '&');
  const text = `${m.subject} ${plain(m.html)}`;
  const code = m.subject.match(/\(#\s*(\d{6,12})\)/)?.[1] ?? text.match(/(?:confirmation code|รหัสยืนยัน)\D{0,20}(\d{6,12})/i)?.[1] ?? '';
  const link = html.match(/https:\/\/(?:mail-settings\.google\.com|mail\.google\.com)\/mail\/[^\s"'<>]*vf-[^\s"'<>]+/i)?.[0] ?? '';
  // อีเมลต้นทาง: ในหัวข้อ "… Receive Mail from x@gmail.com" / "รับอีเมลจาก x@gmail.com" ก่อน แล้วค่อยดูเนื้อหา
  const skip = new Set([receiver.toLowerCase(), 'forwarding-noreply@google.com']);
  const pick = (s: string) => (s.toLowerCase().match(EMAIL) ?? []).find((e) => !skip.has(e)) ?? '';
  const source = pick(m.subject) || pick(text);
  if (!code && !link) return null;
  return { source, code, link, at: m.date };
}

export type SourceStatus = { email: string; confirm: Confirm | null; lastMail: string | null };

/**
 * สถานะของแต่ละอีเมลที่ส่งต่อ: รหัสยืนยันล่าสุด (ถ้ามี) + เวลาเมลที่ส่งต่อเข้ามาล่าสุด (มี = ส่งต่อทำงานแล้ว)
 * อ่านกล่องรับรหัสย้อนหลัง 7 วัน · อ่านไม่ได้ → MailboxError
 */
export async function forwardStatus(tenantId: string, st: ForwardState, receiverEmail: string) {
  const mails = await boxInbox(tenantId, st.receiver, 40, 7);
  const confirms = mails.map((m) => parseConfirm(m, receiverEmail)).filter((c): c is Confirm => !!c);
  const sources: SourceStatus[] = st.sources.map((email) => ({
    email,
    confirm: confirms.find((c) => c.source === email) ?? null,   // mails เรียงใหม่สุดก่อน → ฉบับล่าสุด
    lastMail: mails.find((m) => !isConfirmMail(m) && m.to.some((t) => t.includes(email)))?.date ?? null,
  }));
  // รหัสยืนยันของอีเมลที่ยังไม่ได้เพิ่มในรายการ — ให้ร้านเห็นและกดเพิ่มได้
  const others = confirms.filter((c) => c.source && !st.sources.includes(c.source))
    .filter((c, i, a) => a.findIndex((x) => x.source === c.source) === i);
  return { sources, others };
}
