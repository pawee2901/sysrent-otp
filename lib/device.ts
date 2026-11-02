/**
 * อุปกรณ์ที่ลูกค้าใช้ขอรหัส (ไว้แสดงในแจ้งเตือน Discord ของร้าน)
 * - Android (Chrome/Samsung/Edge): รุ่นมาจาก Client Hints ที่หน้าเว็บส่งมา (เช่น SM-S918B) หรือจาก User-Agent ถ้ามี
 * - iPhone/iPad: Apple ไม่บอกรุ่น — รู้ได้แค่เวอร์ชัน iOS
 */
export type DeviceHints = { model?: string; platform?: string; platformVersion?: string };

const clean = (s: string | undefined) => (s ?? '').replace(/[\r\n`*_~|<>@]/g, '').trim().slice(0, 60);

export function deviceLabel(ua: string, hints: DeviceHints = {}): string {
  const app = /\bLine\//i.test(ua) ? 'LINE' : /FBAN|FBAV|FB_IAB/.test(ua) ? 'Facebook' : /Instagram/i.test(ua) ? 'Instagram'
    : /SamsungBrowser/i.test(ua) ? 'Samsung Internet' : /EdgA?\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  let dev = '';
  const ios = ua.match(/(iPhone|iPad|iPod)[^)]*?OS (\d+)[_.](\d+)/);
  if (ios) dev = `${ios[1]} · iOS ${ios[2]}.${ios[3]}`;
  else if (/Android/i.test(ua) || /android/i.test(hints.platform ?? '')) {
    const m = ua.match(/Android ([\d.]+);\s*([^;)]+?)(?:\s+Build\/|\))/);
    // Chrome รุ่นใหม่ลด User-Agent เป็น "Android 10; K" (ค่าหลอก) → ใช้ได้เฉพาะเมื่อมี Client Hints
    const reduced = m?.[2] === 'K';
    let model = clean(hints.model) || (reduced ? '' : clean(m?.[2]));
    if (/^SM-/i.test(model)) model = `Samsung ${model}`;
    const ver = clean(hints.platformVersion).split('.')[0] || (reduced ? '' : m?.[1]?.split('.')[0] || '');
    dev = model ? (ver ? `${model} · Android ${ver}` : model) : (ver ? `Android ${ver}` : 'Android');
  } else if (/Windows/.test(ua)) dev = 'คอมพิวเตอร์ Windows';
  else if (/Macintosh/.test(ua)) dev = 'คอมพิวเตอร์ Mac';
  else if (/Linux/.test(ua)) dev = 'คอมพิวเตอร์ Linux';
  else dev = 'ไม่ทราบอุปกรณ์';
  return app ? `${dev} (${app})` : dev;
}
