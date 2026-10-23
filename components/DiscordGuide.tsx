'use client';
/**
 * คู่มือสร้าง Webhook Discord สำหรับลูกค้า (ภาพประกอบเป็น SVG จำลองหน้าจอ Discord — ไม่ใช่ภาพหน้าจอจริง)
 * กรอบสีเหลือง + ตัวเลข = จุดที่ต้องกด
 */

const C = { bg: '#313338', side: '#2b2d31', rail: '#1e1f22', text: '#f2f3f5', muted: '#949ba4', blurple: '#5865f2', green: '#23a55a', hl: '#facc15' };
const FONT = 'IBM Plex Sans Thai, Mitr, sans-serif';

function Mark({ x, y, w, h, n }: { x: number; y: number; w: number; h: number; n: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={6} fill="none" stroke={C.hl} strokeWidth={2.5} />
      <circle cx={x + w} cy={y} r={9} fill={C.hl} />
      <text x={x + w} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={800} fill="#1e1f22" fontFamily={FONT}>{n}</text>
    </g>
  );
}
const T = ({ x, y, s = 10, c = C.text, w = 500, children, a }: { x: number; y: number; s?: number; c?: string; w?: number; a?: 'middle' | 'end'; children: React.ReactNode }) => (
  <text x={x} y={y} fontSize={s} fill={c} fontWeight={w} fontFamily={FONT} textAnchor={a}>{children}</text>
);
const Frame = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 320 180" className="w-full rounded-xl border border-gray-200 shadow-sm" role="img" aria-hidden="true">
    <rect width="320" height="180" fill={C.bg} />{children}
  </svg>
);
/** แถบเซิร์ฟเวอร์ซ้ายสุด + แถบห้อง */
const Shell = ({ server = 'ร้านของฉัน', channels = ['ทั่วไป'] as string[] }) => (
  <>
    <rect width="44" height="180" fill={C.rail} />
    <circle cx="22" cy="24" r="14" fill={C.blurple} />
    <T x={22} y={28} s={9} w={700} a="middle">ร้าน</T>
    <rect x="44" width="96" height="180" fill={C.side} />
    <T x={54} y={22} s={10} w={700}>{server}</T>
    <line x1="44" y1="34" x2="140" y2="34" stroke="#1e1f22" />
    <T x={54} y={52} s={8} c={C.muted} w={700}>ช่องข้อความ</T>
    {channels.map((c, i) => <T key={c} x={56} y={70 + i * 16} s={10} c={C.muted}># {c}</T>)}
  </>
);

const STEPS: { title: string; detail: React.ReactNode; img: React.ReactNode }[] = [
  {
    title: 'สร้างเซิร์ฟเวอร์ (ถ้ามีอยู่แล้วข้ามได้)',
    detail: <>เปิดแอป Discord → กดปุ่ม <b>+</b> ในแถบซ้ายสุด → <b>สร้างของฉันเอง</b> → <b>สำหรับฉันและเพื่อนๆ</b> → ตั้งชื่อเซิร์ฟเวอร์ เช่น <b>ร้านของฉัน</b> → <b>สร้าง</b></>,
    img: (
      <Frame>
        <rect width="44" height="180" fill={C.rail} />
        <circle cx="22" cy="24" r="14" fill="#383a40" /><T x={22} y={28} s={9} a="middle" c={C.muted}>DM</T>
        <circle cx="22" cy="58" r="14" fill="#383a40" /><T x={22} y={63} s={16} a="middle" c={C.green} w={400}>+</T>
        <Mark x={6} y={42} w={32} h={32} n={1} />
        <rect x="70" y="30" width="220" height="124" rx="8" fill="#ffffff" />
        <T x={180} y={52} s={12} c="#060607" w={800} a="middle">สร้างเซิร์ฟเวอร์ของคุณ</T>
        <rect x="86" y="66" width="188" height="28" rx="6" fill="#f2f3f5" />
        <T x={98} y={84} s={10} c="#060607" w={700}>🛠  สร้างของฉันเอง</T>
        <Mark x={86} y={66} w={188} h={28} n={2} />
        <rect x="86" y="104" width="188" height="28" rx="6" fill="#f2f3f5" />
        <T x={98} y={122} s={10} c="#4e5058">🎮  เกมมิ่ง</T>
      </Frame>
    ),
  },
  {
    title: 'สร้างห้องสำหรับรับแจ้งเตือน',
    detail: <>กดปุ่ม <b>+</b> ข้างหัวข้อ <b>ช่องข้อความ</b> → เลือก <b>ข้อความ</b> → ตั้งชื่อห้อง เช่น <b>แจ้งเตือน-otp</b> → (แนะนำ) เปิด <b>ช่องส่วนตัว</b> ให้เห็นเฉพาะคุณ → <b>สร้างช่อง</b></>,
    img: (
      <Frame>
        <Shell />
        <T x={128} y={52} s={12} c={C.muted} a="middle">+</T>
        <Mark x={118} y={41} w={18} h={16} n={1} />
        <rect x="156" y="26" width="152" height="132" rx="8" fill={C.side} />
        <T x={166} y={46} s={11} w={800}>สร้างช่อง</T>
        <T x={166} y={66} s={8} c={C.muted} w={700}>ชื่อช่อง</T>
        <rect x="166" y="72" width="132" height="22" rx="4" fill={C.rail} />
        <T x={174} y={87} s={10}># แจ้งเตือน-otp</T>
        <Mark x={166} y={72} w={132} h={22} n={2} />
        <T x={166} y={112} s={9} c={C.muted}>🔒 ช่องส่วนตัว</T>
        <rect x="266" y="103" width="28" height="14" rx="7" fill={C.green} /><circle cx="287" cy="110" r="5" fill="#fff" />
        <rect x="226" y="128" width="72" height="22" rx="4" fill={C.blurple} />
        <T x={262} y={143} s={9} w={700} a="middle">สร้างช่อง</T>
        <Mark x={226} y={128} w={72} h={22} n={3} />
      </Frame>
    ),
  },
  {
    title: 'เปิดการตั้งค่าห้อง',
    detail: <>เอาเมาส์ชี้ที่ห้อง <b># แจ้งเตือน-otp</b> แล้วกด <b>รูปเฟือง ⚙ (แก้ไขช่อง)</b> · บนมือถือ: กดค้างที่ชื่อห้อง → <b>แก้ไขช่อง</b></>,
    img: (
      <Frame>
        <Shell channels={['ทั่วไป', 'แจ้งเตือน-otp']} />
        <rect x="48" y="76" width="88" height="18" rx="4" fill="#404249" />
        <T x={54} y={89} s={8.5}># แจ้งเตือน-otp</T>
        <T x={129} y={90} s={11} c={C.text} a="middle">⚙</T>
        <Mark x={121} y={77} w={16} h={16} n={1} />
        <T x={230} y={86} s={11} c={C.muted} a="middle">← กดรูปเฟืองข้างชื่อห้อง</T>
      </Frame>
    ),
  },
  {
    title: 'ไปที่ Webhooks',
    detail: <>เมนูซ้ายเลือก <b>การเชื่อมต่อ (Integrations)</b> → กด <b>สร้าง Webhook</b> (ถ้าเคยมีแล้วกด <b>ดู Webhooks</b> → <b>Webhook ใหม่</b>)</>,
    img: (
      <Frame>
        <rect width="110" height="180" fill={C.side} />
        <T x={14} y={24} s={8} c={C.muted} w={700}># แจ้งเตือน-otp</T>
        {['ภาพรวม', 'สิทธิ์', 'คำเชิญ', 'การเชื่อมต่อ'].map((m, i) => (
          <g key={m}>{i === 3 && <rect x="8" y={34 + i * 22} width="94" height="18" rx="4" fill="#404249" />}<T x={14} y={47 + i * 22} s={10} c={i === 3 ? C.text : C.muted}>{m}</T></g>
        ))}
        <Mark x={8} y={100} w={94} h={18} n={1} />
        <T x={124} y={30} s={12} w={800}>การเชื่อมต่อ</T>
        <rect x="124" y="44" width="184" height="46" rx="6" fill={C.side} />
        <T x={136} y={64} s={11} w={700}>Webhooks</T>
        <T x={136} y={80} s={8} c={C.muted}>0 webhook</T>
        <rect x="222" y="56" width="76" height="22" rx="4" fill={C.blurple} />
        <T x={260} y={71} s={9} w={700} a="middle">สร้าง Webhook</T>
        <Mark x={222} y={56} w={76} h={22} n={2} />
      </Frame>
    ),
  },
  {
    title: 'คัดลอกลิงก์ Webhook',
    detail: <>จะได้ Webhook ใหม่ 1 ตัว → กดเปิด → ตั้งชื่อเป็น <b>SysRent</b> (ไม่บังคับ) → ตรวจว่าช่องเป็น <b># แจ้งเตือน-otp</b> → กด <b>คัดลอก URL ของ Webhook</b> → <b>บันทึกการเปลี่ยนแปลง</b></>,
    img: (
      <Frame>
        <rect x="12" y="14" width="296" height="152" rx="8" fill={C.side} />
        <circle cx="42" cy="48" r="16" fill={C.blurple} /><T x={42} y={52} s={9} w={700} a="middle">Bot</T>
        <T x={70} y={36} s={8} c={C.muted} w={700}>ชื่อ</T>
        <rect x="70" y="40" width="120" height="20" rx="4" fill={C.rail} /><T x={78} y={54} s={10}>SysRent</T>
        <T x={200} y={36} s={8} c={C.muted} w={700}>ช่อง</T>
        <rect x="200" y="40" width="96" height="20" rx="4" fill={C.rail} /><T x={208} y={54} s={10}># แจ้งเตือน-otp</T>
        <rect x="70" y="80" width="130" height="24" rx="4" fill="#4e5058" />
        <T x={135} y={96} s={9} w={700} a="middle">คัดลอก URL ของ Webhook</T>
        <Mark x={70} y={80} w={130} h={24} n={1} />
        <rect x="210" y="80" width="86" height="24" rx="4" fill="#da373c" /><T x={253} y={96} s={9} w={700} a="middle">ลบ Webhook</T>
        <rect x="200" y="130" width="96" height="24" rx="4" fill={C.green} /><T x={248} y={146} s={9} w={700} a="middle">บันทึกการเปลี่ยนแปลง</T>
        <Mark x={200} y={130} w={96} h={24} n={2} />
      </Frame>
    ),
  },
  {
    title: 'วางลิงก์ในหลังบ้านร้าน แล้วบันทึก',
    detail: <>กลับมาหน้านี้ → วางลิงก์ในช่อง <b>ลิงก์ Webhook</b> → กด <b>บันทึก + ส่งข้อความทดสอบ</b> → เปิด Discord จะเห็นข้อความ <b>🔔 เชื่อมต่อแจ้งเตือนร้าน… สำเร็จ</b> ในห้อง แปลว่าใช้ได้แล้ว</>,
    img: (
      <svg viewBox="0 0 320 180" className="w-full rounded-xl border border-gray-200 shadow-sm" role="img" aria-hidden="true">
        <rect width="320" height="180" fill="#f8fafc" />
        <rect x="12" y="12" width="140" height="156" rx="10" fill="#fff" stroke="#e5e7eb" />
        <T x={22} y={32} s={9} c="#111827" w={800}>แจ้งเตือน Discord ของร้าน</T>
        <T x={22} y={52} s={7} c="#4b5563" w={700}>ลิงก์ Webhook</T>
        <rect x="22" y="57" width="120" height="20" rx="6" fill="#fff" stroke="#e5e7eb" />
        <T x={28} y={71} s={7} c="#374151">https://discord.com/api/webho…</T>
        <Mark x={22} y={57} w={120} h={20} n={1} />
        <rect x="22" y="88" width="120" height="22" rx="6" fill="#6366f1" />
        <T x={82} y={103} s={8} c="#fff" w={700} a="middle">บันทึก + ส่งข้อความทดสอบ</T>
        <Mark x={22} y={88} w={120} h={22} n={2} />
        <rect x="164" y="12" width="144" height="156" rx="10" fill={C.bg} />
        <T x={174} y={32} s={9} c={C.muted}># แจ้งเตือน-otp</T>
        <circle cx="184" cy="58" r="10" fill={C.blurple} />
        <T x={200} y={54} s={8} w={700}>SysRent OTP</T>
        <rect x="200" y="60" width="100" height="44" rx="4" fill={C.side} /><rect x="200" y="60" width="3" height="44" fill={C.blurple} />
        <T x={208} y={76} s={7} w={700}>🔔 เชื่อมต่อแจ้งเตือนร้าน</T>
        <T x={208} y={90} s={7} c={C.muted}>สำเร็จ</T>
        <rect x="200" y="114" width="100" height="36" rx="4" fill={C.side} /><rect x="200" y="114" width="3" height="36" fill={C.green} />
        <T x={208} y={130} s={7} w={700}>✅ ลูกค้าขอรหัส Netflix</T>
        <T x={208} y={143} s={7} c={C.muted}>อีเมล: user@gmail.com</T>
      </svg>
    ),
  },
];

export function DiscordGuide() {
  return (
    <div className="space-y-4">
      <p className="text-[11px] text-gray-500">ภาพด้านล่างเป็นภาพจำลองหน้าจอ Discord (คอมพิวเตอร์) — <span className="font-bold text-amber-600">กรอบสีเหลือง + ตัวเลข</span> คือจุดที่ต้องกดตามลำดับ</p>
      {STEPS.map((s, i) => (
        <div key={s.title} className="grid grid-cols-1 md:grid-cols-[1fr_1.15fr] gap-3 items-center bg-gray-50/70 border border-gray-100 rounded-2xl p-3">
          <div className="space-y-1.5">
            <p className="text-xs font-extrabold text-gray-900 flex items-center gap-2"><span className="w-6 h-6 rounded-full bg-indigo-500 text-white flex items-center justify-center text-[11px] flex-shrink-0">{i + 1}</span>{s.title}</p>
            <p className="text-xs text-gray-600 leading-relaxed">{s.detail}</p>
          </div>
          {s.img}
        </div>
      ))}
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-[11px] text-amber-900 leading-relaxed space-y-1">
        <p><b>ข้อควรรู้</b></p>
        <p>• ลิงก์ Webhook เหมือนกุญแจห้อง ใครมีลิงก์ก็ส่งข้อความเข้าห้องได้ — อย่าแชร์ให้คนอื่น ถ้าหลุดให้ลบ Webhook แล้วสร้างใหม่</p>
        <p>• มือถือทำได้เหมือนกัน: กดค้างที่ชื่อห้อง → แก้ไขช่อง → การเชื่อมต่อ → Webhooks</p>
        <p>• ถ้าลบ Webhook ใน Discord แจ้งเตือนจะหยุด — สร้างใหม่แล้ววางลิงก์ที่หน้านี้อีกครั้ง</p>
      </div>
    </div>
  );
}
