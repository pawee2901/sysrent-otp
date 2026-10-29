'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** หน้าเข้าสู่ระบบผู้ดูแล (ลอกจาก admin.php เดิม) ครั้งแรกจะตั้งบัญชีให้อัตโนมัติ */
/** demo = เว็บตัวอย่าง: กรอกบัญชีให้เลย (ทุกคนเข้าดูได้ แต่หลังบ้านดูได้อย่างเดียว) */
export function KeyGate({ firstTime, shopName, logo, demo }: { firstTime: boolean; shopName: string; logo: string | null; demo?: { user: string; pass: string } }) {
  const router = useRouter();
  const [username, setUsername] = useState(demo?.user ?? 'admin');
  const [password, setPassword] = useState(demo?.pass ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim()) { setErr('กรุณากรอกชื่อผู้ใช้'); return; }
    if (password.trim().length < 6) { setErr('รหัสผ่านต้องยาวอย่างน้อย 6 ตัว'); return; }
    setBusy(true); setErr('');
    const r = await fetch('/api/manage/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, key: password }),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.error ?? 'ไม่สามารถเข้าสู่ระบบได้'); return; }
    router.refresh();
  }

  return (
    <div className="adm flex flex-col items-center justify-start p-3 md:p-6">
      <div className="w-full max-w-4xl flex flex-col gap-5">
        {/* Top Header */}
        <div className="flex items-center justify-between bg-white p-4 rounded-3xl border border-gray-100 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="relative">
              {logo /* eslint-disable-next-line @next/next/no-img-element */
                ? <img src={logo} alt="" className="w-12 h-12 rounded-full object-cover border-2 border-white shadow-sm" />
                : <div className="w-12 h-12 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center font-extrabold border-2 border-white shadow-sm">{shopName.slice(0, 1)}</div>}
              <div className="absolute -bottom-0.5 -right-0.5 bg-purple-600 text-white w-4 h-4 rounded-full flex items-center justify-center text-[7px]">
                <i className="fa-solid fa-gear" />
              </div>
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-gray-900 leading-tight">{shopName}</h1>
              <p className="text-[11px] text-gray-400 font-medium">ระบบปรับแต่งและตั้งค่าหลังบ้าน (Admin Dashboard)</p>
            </div>
          </div>
        </div>

        {/* Login Card */}
        <div className="main-card w-full max-w-md mx-auto rounded-3xl border border-gray-100 p-6 md:p-8 space-y-6">
          <div className="text-center space-y-1">
            <div className="w-12 h-12 bg-purple-100 text-purple-600 rounded-2xl flex items-center justify-center mx-auto mb-2 text-xl shadow-sm">
              <i className="fa-solid fa-lock" />
            </div>
            <h2 className="text-lg font-bold text-gray-800">เข้าสู่ระบบผู้ดูแลระบบ</h2>
            <p className="text-xs text-gray-400">{firstTime ? 'ตั้งบัญชีผู้ดูแล (ครั้งแรก) โปรดจดจำไว้ให้ดี' : 'กรอกบัญชีผู้ดูแลเพื่อจัดการระบบหลังบ้าน'}</p>
          </div>

          {demo && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-3.5 text-xs leading-relaxed">
              <p className="font-extrabold"><i className="fa-solid fa-eye mr-1" />หลังบ้านตัวอย่าง (ดูได้อย่างเดียว)</p>
              <p>ชื่อผู้ดูแล: <b className="font-mono">{demo.user}</b> · รหัสผ่าน: <b className="font-mono">{demo.pass}</b> — กรอกไว้ให้แล้ว กด &quot;เข้าสู่ระบบ&quot; ได้เลย</p>
            </div>
          )}

          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-600 pl-1">Username</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400"><i className="fa-solid fa-user text-xs" /></div>
                <input type="text" value={username} autoComplete="username" required placeholder="ชื่อผู้ใช้งาน"
                  onChange={(e) => { setUsername(e.target.value); setErr(''); }}
                  className="w-full pl-9 pr-4 py-3 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-purple-600 focus:border-purple-600 outline-none text-sm" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-600 pl-1">Password</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400"><i className="fa-solid fa-key text-xs" /></div>
                <input type="password" value={password} autoComplete="current-password" required placeholder="รหัสผ่าน"
                  onChange={(e) => { setPassword(e.target.value); setErr(''); }}
                  className="w-full pl-9 pr-10 py-3 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-purple-600 focus:border-purple-600 outline-none text-sm" />
              </div>
            </div>
            {err && <p className="text-xs text-rose-500 font-semibold">{err}</p>}
            <button type="submit" disabled={busy}
              className="w-full bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold py-3.5 px-6 rounded-2xl transition-all shadow-md active:scale-[0.98] text-sm flex items-center justify-center gap-2">
              <i className="fa-solid fa-right-to-bracket" />
              <span>{busy ? 'กำลังเข้า…' : 'เข้าสู่ระบบ'}</span>
            </button>
          </form>

          <div className="text-center pt-2">
            <a href="/" className="text-xs font-semibold text-gray-400 hover:text-black transition-colors">
              <i className="fa-solid fa-arrow-left-long mr-1" />กลับไปที่หน้าหลักลูกค้า
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
