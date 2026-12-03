import type { GuideKind } from '@/lib/otp-guides';

/**
 * ไอคอนเส้นของการ์ดปัญหา (ใช้เมื่อร้านยังไม่ได้ใส่รูปเอง) — สไตล์เดียวกับไอคอนซองจดหมายในหน้าร้าน
 * household = บ้าน + ทีวี · code6 / code4 = ช่องรหัส · all = ซองจดหมาย
 */
export function GuideArt({ kind, title, size = 20 }: { kind: GuideKind; title: string; size?: number }) {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, role: 'img', 'aria-label': title };
  if (kind === 'household') return <svg {...p}><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /><rect x="9" y="13" width="6" height="4" rx="1" /></svg>;
  if (kind === 'code6' || kind === 'code4') {
    const n = kind === 'code6' ? 6 : 4, w = 18 / n;
    return <svg {...p}><rect x="2" y="6" width="20" height="12" rx="3" />{Array.from({ length: n }, (_, i) => <circle key={i} cx={3 + w / 2 + i * w} cy="12" r={n === 6 ? 0.9 : 1.2} fill="currentColor" stroke="none" />)}</svg>;
  }
  return <svg {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>;
}
