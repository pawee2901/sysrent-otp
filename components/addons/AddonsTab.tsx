'use client';
import { useMemo, useState } from 'react';
import { BUILTIN_THEMES, EffectLayer, LoaderArt, ThemeBackdrop, resolveTheme, themeSwatch } from '@/components/addons/AddonArt';
import { MUSIC_HINT, parseMusic } from '@/lib/music';

type PackImage = { name: string; url: string };
type Item = { code: string; kind: 'loader' | 'theme' | 'track' | 'iconpack'; name: string; image_url: string; media_url: string; effect: string; builtin: boolean; images?: PackImage[] };
type Owned = { kind: 'loader' | 'music' | 'theme' | 'iconpack'; item_code: string; expires_at: string };
type ShopApp = { id: string; name: string; logo_path: string | null; premium_icon: string };
type Settings = { loader: string; music_url: string; music_title: string; theme: string };

const fmt = (d: string) => new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

/** แท็บ "ฟังก์ชันเสริม" ในหลังบ้านเว็บ OTP — เลือกใช้ของที่ซื้อแล้ว (ซื้อ/ต่ออายุที่ SysRent) */
/** ข้อมูลที่หน้า /manage ส่งมา (ของที่ขาย + ของที่ร้านซื้อแล้ว + ค่าที่เลือกไว้ + ลิงก์ไปซื้อที่ SysRent) */
export type AddonsData = { catalog: Item[]; owned: Owned[]; settings: Settings; buyUrl: string;
  icons?: PackImage[]; apps?: ShopApp[];   // รูปจากชุดรูปแอปที่ซื้อ (ยังไม่หมดอายุ) · แอปของร้าน + รูปที่เลือกไว้
};

export function AddonsTab({ catalog, owned, settings, buyUrl, icons = [], apps = [], toast, demo = false }: AddonsData & { toast: (t: string) => void; demo?: boolean }) {
  const [f, setF] = useState(settings);
  const [saved, setSaved] = useState(settings);   // ค่าที่บันทึกล่าสุด — ส่งเฉพาะช่องที่เปลี่ยน (หน้าที่เปิดค้างไว้จะไม่ลบเพลง/ธีมที่ตั้งจากที่อื่น)
  const [busy, setBusy] = useState(false);
  const exp = (kind: Owned['kind'], code = '') => owned.find((o) => o.kind === kind && o.item_code === code)?.expires_at ?? null;
  const loaders = catalog.filter((i) => i.kind === 'loader');
  const themes = catalog.filter((i) => i.kind === 'theme');
  const tracks = catalog.filter((i) => i.kind === 'track');
  const musicOwned = exp('music');
  // ธีมซื้อรายธีม · แบบเดิม "ทุกธีม" (item_code = '') ยังใช้ได้ทุกธีมจนหมดอายุ
  const live = (d: string | null) => !!d && new Date(d).getTime() > Date.now();
  const allThemes = live(exp('theme')) ? exp('theme') : null;
  const themeUntil = (code: string) => allThemes ?? (live(exp('theme', code)) ? exp('theme', code) : null);
  const themeOwned = themes.some((t) => themeUntil(t.code));
  const trackPicked = tracks.find((t) => t.media_url === f.music_url);
  const preview = useMemo(() => {
    const it = themes.find((t) => t.code === f.theme);
    return it ? resolveTheme(it.code, it) : null;
  }, [f.theme, themes]);

  async function save() {
    if (f.music_url && !parseMusic(f.music_url)) { toast('ลิงก์เพลงไม่ถูกต้อง — ' + MUSIC_HINT); return; }
    setBusy(true);
    const changed = Object.fromEntries((Object.keys(f) as (keyof Settings)[]).filter((k) => f[k] !== saved[k]).map((k) => [k, f[k]]));
    if (!Object.keys(changed).length) { setBusy(false); toast('ไม่มีอะไรเปลี่ยน'); return; }
    const r = await fetch('/api/manage/addons', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changed) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) setSaved(f);
    toast(r.ok ? 'บันทึกฟังก์ชันเสริมแล้ว — หน้าร้านเปลี่ยนทันที' : j.error ?? 'บันทึกไม่สำเร็จ');
  }

  const buy = (label: string) => <a href={buyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 px-2.5 py-1 rounded-lg"><i className="fa-solid fa-cart-shopping" />{label}</a>;
  const card = 'main-card rounded-3xl border border-gray-100 p-5 md:p-6 space-y-4';
  const pickCls = (on: boolean, locked = false) => `relative rounded-2xl border p-3 text-left transition-all ${on ? 'border-purple-500 ring-2 ring-purple-200 bg-purple-50/50' : 'border-gray-200 hover:border-gray-300 bg-white'} ${locked ? 'opacity-60' : ''}`;

  return (
    <div className="space-y-5">
      <div className="main-card rounded-3xl border border-purple-100 p-5 md:p-6 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-purple-50 to-pink-50">
        <div>
          <h2 className="text-base font-extrabold text-gray-900"><i className="fa-solid fa-wand-magic-sparkles text-purple-600 mr-1.5" />ฟังก์ชันเสริม</h2>
          <p className="text-xs text-gray-500 mt-1">ตัวการ์ตูนรอโหลด ตัวละ ฿5 · เพลงในเว็บ ฿20 · พื้นหลัง+เอฟเฟกต์เทศกาล ฿40 ต่อเดือน — ซื้อด้วยกระเป๋าเงินที่ SysRent แล้วกลับมาเลือกใช้ที่นี่</p>
        </div>
        {buy('ซื้อ / ต่ออายุที่ SysRent')}
      </div>

      {/* ---------- ตัวการ์ตูนรอโหลด ---------- */}
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-gray-900">🐱 ตัวการ์ตูนรอโหลด</h3>
          <span className="text-[11px] text-gray-400">แสดงตอนลูกค้ากดค้นหารหัส แทนวงกลมหมุน</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button type="button" onClick={() => setF({ ...f, loader: '' })} className={pickCls(!f.loader)}>
            <div className="h-20 grid place-items-center"><span className="spin" style={{ width: 32, height: 32 }} /></div>
            <div className="text-[11px] font-bold text-gray-700 text-center">แบบเดิม (ไม่ใช้)</div>
          </button>
          {loaders.map((l) => {
            const until = exp('loader', l.code);
            return (
              <button key={l.code} type="button" disabled={!until} onClick={() => setF({ ...f, loader: l.code })} className={pickCls(f.loader === l.code, !until)}>
                <div className="h-20 grid place-items-center"><LoaderArt code={l.builtin ? l.code : undefined} imageUrl={l.image_url} size={72} label={l.name} /></div>
                <div className="text-[11px] font-bold text-gray-700 text-center leading-tight">{l.name}</div>
                <div className={`text-[10px] text-center mt-0.5 ${until ? 'text-emerald-600' : 'text-gray-400'}`}>{until ? `ใช้ได้ถึง ${fmt(until)}` : '🔒 ยังไม่ได้ซื้อ'}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ---------- เพลง ---------- */}
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-gray-900">🎵 เพลงในเว็บ</h3>
          {musicOwned ? <span className="text-[11px] font-bold text-emerald-600">ใช้ได้ถึง {fmt(musicOwned)}</span> : buy('ซื้อ ฿20/เดือน')}
        </div>
        {!musicOwned ? (
          <p className="text-xs text-gray-500">มีปุ่มเพลงลอยมุมจอ ลูกค้ากดฟังได้ · ใช้ลิงก์ YouTube / ไฟล์ mp3 ของคุณเอง หรือเลือกจากคลังเพลงของ SysRent</p>
        ) : (
          <div className="space-y-3">
            {tracks.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700">เลือกจากคลังเพลงของร้าน</label>
                <div className="grid sm:grid-cols-2 gap-2">
                  {tracks.map((t) => (
                    <button key={t.code} type="button" onClick={() => setF({ ...f, music_url: t.media_url, music_title: t.name })} className={pickCls(f.music_url === t.media_url)}>
                      <span className="text-xs font-bold text-gray-800"><i className="fa-solid fa-music text-purple-500 mr-1.5" />{t.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid sm:grid-cols-[2fr_1fr] gap-2">
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-700">{trackPicked ? 'ลิงก์เพลง (จากคลัง)' : 'หรือใส่ลิงก์เพลงของคุณเอง'}</label>
                <input value={f.music_url} maxLength={500} placeholder="https://youtu.be/... หรือ https://.../song.mp3"
                  onChange={(e) => setF({ ...f, music_url: e.target.value.trim() })}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-700">ชื่อเพลง (โชว์บนปุ่ม)</label>
                <input value={f.music_title} maxLength={60} placeholder="เช่น เพลงร้านเรา"
                  onChange={(e) => setF({ ...f, music_title: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none" />
              </div>
            </div>
            <p className={`text-[10px] ${f.music_url && !parseMusic(f.music_url) ? 'text-rose-500 font-bold' : 'text-gray-400'}`}>{MUSIC_HINT} · เว้นว่าง = ไม่เปิดเพลง</p>
          </div>
        )}
      </section>

      {/* ---------- ธีมเทศกาล ---------- */}
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-gray-900">🎆 พื้นหลัง + เอฟเฟกต์ตามเทศกาล</h3>
          <span className="flex flex-wrap items-center gap-2">
            {allThemes && <span className="text-[11px] font-bold text-emerald-600">ทุกธีม ใช้ได้ถึง {fmt(allThemes)}</span>}
            {buy(themeOwned ? 'ซื้อธีมเพิ่ม' : 'ซื้อธีม (ทีละธีม)')}
          </span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          <button type="button" disabled={!themeOwned} onClick={() => setF({ ...f, theme: '' })} className={pickCls(!f.theme, !themeOwned)}>
            <div className="h-12 rounded-xl bg-gray-100 grid place-items-center text-lg">🏪</div>
            <div className="text-[11px] font-bold text-gray-700 text-center mt-1">พื้นหลังร้านเดิม</div>
          </button>
          {themes.map((t) => {
            const def = resolveTheme(t.code, t);
            const until = themeUntil(t.code);
            return (
              <button key={t.code} type="button" disabled={!until} onClick={() => setF({ ...f, theme: t.code })} className={pickCls(f.theme === t.code, !until)}
                title={until ? `ใช้ได้ถึง ${fmt(until)}` : 'ยังไม่ได้ซื้อธีมนี้ — ซื้อที่ SysRent'}>
                <div className="h-12 rounded-xl grid place-items-center text-xl" style={{ background: themeSwatch(def) }}>{def?.image ? '' : def?.emoji ?? BUILTIN_THEMES[t.effect]?.emoji ?? '✨'}</div>
                <div className="text-[11px] font-bold text-gray-700 text-center mt-1 leading-tight">{t.name}</div>
                <div className={`text-[10px] text-center ${until ? 'text-emerald-600 font-bold' : 'text-gray-400'}`}>{until ? `ถึง ${fmt(until)}` : '🔒 ยังไม่ได้ซื้อ'}</div>
              </button>
            );
          })}
        </div>
        {preview && (
          <div className="relative h-56 rounded-2xl overflow-hidden border border-gray-200" style={{ background: preview.bg }}>
            <ThemeBackdrop theme={preview} contained />
            <EffectLayer theme={preview} contained />
            <div className="absolute inset-0 grid place-items-center z-[1]">
              <div className="bg-white/90 rounded-2xl px-5 py-3 text-center shadow-lg">
                <div className="text-xs font-extrabold text-gray-800">ตัวอย่างธีม {preview.name}</div>
                <div className="text-[10px] text-gray-500">หน้าร้านของลูกค้าจะเป็นแบบนี้</div>
              </div>
            </div>
          </div>
        )}
        <p className="text-xs text-gray-500">ซื้อทีละธีมตามเทศกาล (ลอยกระทง ปีใหม่ คริสต์มาส ตรุษจีน สงกรานต์ ฯลฯ) — เลือกได้เฉพาะธีมที่ซื้อแล้ว ใช้แทนพื้นหลังร้านเดิมระหว่างที่เปิดธีม</p>
      </section>

      <PremiumIcons apps={apps} icons={icons} hasPacks={catalog.some((i) => i.kind === 'iconpack')} buy={buy} toast={toast} demo={demo} />

      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={busy || demo} className="px-6 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold text-sm rounded-xl shadow-sm">
          {busy ? 'กำลังบันทึก…' : 'บันทึกฟังก์ชันเสริม'}
        </button>
      </div>
    </div>
  );
}

/** รูปแอปพรีเมียม: เลือกรูปจากชุดที่ซื้อให้แต่ละแอป (กดแล้วบันทึกทันที · ชุดหมดอายุ = หน้าร้านกลับไปใช้โลโก้เดิมเอง) */
function PremiumIcons({ apps, icons, hasPacks, buy, toast, demo }: {
  apps: ShopApp[]; icons: PackImage[]; hasPacks: boolean; buy: (label: string) => React.ReactNode; toast: (t: string) => void; demo: boolean;
}) {
  const [pick, setPick] = useState<Record<string, string>>(() => Object.fromEntries(apps.map((a) => [a.id, a.premium_icon])));
  const [open, setOpen] = useState<string | null>(null);
  if (!hasPacks && !icons.length) return null;

  async function choose(app: ShopApp, url: string) {
    if (demo) { toast('เว็บตัวอย่าง — ดูได้อย่างเดียว'); return; }
    const before = pick[app.id];
    setPick((p) => ({ ...p, [app.id]: url })); setOpen(null);
    const r = await fetch('/api/manage/app-icon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appId: app.id, url }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setPick((p) => ({ ...p, [app.id]: before })); toast(j.error ?? 'บันทึกไม่สำเร็จ'); return; }
    toast(url ? `เปลี่ยนรูปแอป ${app.name} แล้ว` : `${app.name} กลับไปใช้โลโก้เดิมแล้ว`);
  }
  const live = (url: string) => !!url && icons.some((i) => i.url === url);
  const img = (src: string | null, cls: string) => src
    /* eslint-disable-next-line @next/next/no-img-element */
    ? <img src={src} alt="" className={`${cls} object-cover`} />
    : <span className={`${cls} bg-gray-100 grid place-items-center text-[10px] text-gray-400`}>ไม่มีรูป</span>;

  return (
    <section className="main-card rounded-3xl border border-gray-100 p-5 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold text-gray-900">🖼 รูปแอปพรีเมียม</h3>
        {buy(icons.length ? 'ซื้อชุดรูปเพิ่ม' : 'ซื้อชุดรูปแอป')}
      </div>
      {!icons.length ? (
        <p className="text-xs text-gray-500">รูปแอปตกแต่งสวย ๆ แทนโลโก้เดิมบนหน้าร้าน (ชุดละ 5 รูปขึ้นไป) — ซื้อชุดที่ SysRent แล้วกลับมาเลือกรูปให้แต่ละแอปที่นี่</p>
      ) : apps.length === 0 ? (
        <p className="text-xs text-gray-500">ยังไม่มีแอป — เพิ่มแอปที่แท็บ &quot;แอปพลิเคชัน&quot; ก่อน</p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-gray-500">กดที่แอปแล้วเลือกรูป · บันทึกทันที · ชุดรูปหมดอายุ หน้าร้านจะกลับไปใช้โลโก้เดิมเอง</p>
          {apps.map((a) => {
            const cur = pick[a.id] ?? '';
            return (
              <div key={a.id} className="rounded-2xl border border-gray-200 p-3 space-y-3">
                <button type="button" onClick={() => setOpen(open === a.id ? null : a.id)} className="w-full flex items-center gap-3 text-left">
                  {img(live(cur) ? cur : a.logo_path, 'w-12 h-12 rounded-xl flex-shrink-0')}
                  <span className="flex-1 min-w-0">
                    <b className="block text-sm text-gray-900 truncate">{a.name}</b>
                    <span className={`text-[11px] font-bold ${live(cur) ? 'text-purple-600' : 'text-gray-400'}`}>{live(cur) ? 'ใช้รูปพรีเมียม' : 'ใช้โลโก้เดิม'}</span>
                  </span>
                  <i className={`fa-solid fa-chevron-down text-gray-400 transition-transform ${open === a.id ? 'rotate-180' : ''}`} />
                </button>
                {open === a.id && (
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                    <button type="button" onClick={() => choose(a, '')} className={`rounded-xl border p-1 ${!live(cur) ? 'border-purple-500 ring-2 ring-purple-200' : 'border-gray-200'}`} title="โลโก้เดิม">
                      {img(a.logo_path, 'w-full aspect-square rounded-lg')}
                      <span className="block text-[10px] font-bold text-gray-600 text-center mt-1">โลโก้เดิม</span>
                    </button>
                    {icons.map((ic) => (
                      <button key={ic.url} type="button" onClick={() => choose(a, ic.url)} className={`rounded-xl border p-1 ${cur === ic.url ? 'border-purple-500 ring-2 ring-purple-200' : 'border-gray-200'}`} title={ic.name}>
                        {img(ic.url, 'w-full aspect-square rounded-lg')}
                        <span className="block text-[10px] font-bold text-gray-600 text-center mt-1 truncate">{ic.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
