'use client';
import { useState } from 'react';
import { FILTER_LIMITS, SYSTEM_FILTERS, newFilterId, type FilterState, type MailFilter } from '@/lib/otp-filters';

/**
 * ตัวกรองอีเมลของแอป (หลังบ้าน แท็บแอป → ปุ่ม "ตัวกรอง")
 * เทมเพลตระบบ: กดใช้ได้เลย / คัดลอกไปแก้ · ตัวกรองของฉัน: ใช้ / แก้ไข / ลบ / สร้างใหม่ — บันทึกที่ /api/manage/filters
 */
export function FilterManager({ app, initial, onClose, onSaved, toast }: {
  app: { id: string; name: string };
  initial: FilterState;
  onClose: () => void;
  onSaved: (s: FilterState) => void;
  toast: (t: string) => void;
}) {
  const [st, setSt] = useState<FilterState>(() => structuredClone(initial));
  const [edit, setEdit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current = st.apps[app.id] ?? '';

  const use = (id: string) => setSt((s) => {
    const apps = { ...s.apps };
    if (id) apps[app.id] = id; else delete apps[app.id];
    return { ...s, apps };
  });
  const setF = (id: string, f: (x: MailFilter) => MailFilter) => setSt((s) => ({ ...s, custom: s.custom.map((x) => (x.id === id ? f(x) : x)) }));
  const add = (base: MailFilter | null) => {
    if (st.custom.length >= FILTER_LIMITS.custom) { toast(`ตัวกรองของฉันได้สูงสุด ${FILTER_LIMITS.custom} อัน`); return; }
    const f: MailFilter = base
      ? { ...structuredClone(base), id: newFilterId(), name: `${base.name} (คัดลอก)`.slice(0, FILTER_LIMITS.name) }
      : { id: newFilterId(), name: 'ตัวกรองใหม่', desc: '', sender: [], match: [], exclude: [] };
    setSt((s) => ({ ...s, custom: [...s.custom, f] }));
    setEdit(f.id);
  };
  const remove = (f: MailFilter) => {
    if (!confirm(`ลบตัวกรอง "${f.name}"? แอปที่ใช้อยู่จะกลับไปใช้ Keyword ของแอป`)) return;
    setSt((s) => ({ custom: s.custom.filter((x) => x.id !== f.id), apps: Object.fromEntries(Object.entries(s.apps).filter(([, v]) => v !== f.id)) }));
    if (edit === f.id) setEdit(null);
  };

  async function save() {
    const empty = st.custom.find((f) => !f.sender.length && !f.match.length);
    if (empty) { setEdit(empty.id); toast(`ตัวกรอง "${empty.name}" ต้องมีคำในช่อง "ผู้ส่ง" หรือ "ต้องมีคำ" อย่างน้อย 1 คำ`); return; }
    setBusy(true);
    const r = await fetch('/api/manage/filters', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(st) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { toast(j.error ?? 'บันทึกไม่สำเร็จ'); return; }
    onSaved(j.filters as FilterState);
    toast('บันทึกตัวกรองอีเมลแล้ว');
    onClose();
  }

  const inp = 'w-full text-xs px-3 py-2 rounded-lg border border-gray-200 bg-white focus:outline-none focus:border-purple-400';
  const lbl = 'block text-[10px] font-bold text-gray-500 mb-1';
  const mini = 'text-[10px] font-bold px-2 py-1 rounded-md border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40';
  const usingBadge = <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700"><i className="fa-solid fa-check mr-1" />ใช้อยู่</span>;
  const wordsBox = (f: MailFilter, key: 'sender' | 'match' | 'exclude', label: string, ph: string) => (
    <div>
      <span className={lbl}>{label}</span>
      <textarea className={`${inp} min-h-[52px]`} placeholder={ph} defaultValue={f[key].join(', ')}
        onBlur={(e) => setF(f.id, (x) => ({ ...x, [key]: [...new Set(e.target.value.split(/[,\n]+/).map((w) => w.trim().toLowerCase()).filter(Boolean))].slice(0, FILTER_LIMITS.words) }))} />
    </div>
  );

  const row = (f: MailFilter, mine: boolean) => (
    <div key={f.id} className={`border rounded-xl ${current === f.id ? 'border-emerald-300 bg-emerald-50/40' : 'border-gray-200'}`}>
      <div className="flex items-start gap-2 p-2.5">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5"><span className="text-xs font-extrabold text-gray-900">{f.name}</span>{current === f.id && usingBadge}</div>
          {f.desc && <p className="text-[11px] text-gray-500 mt-0.5">{f.desc}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-1 flex-shrink-0">
          {current !== f.id && <button type="button" className={`${mini} text-purple-700 border-purple-200 bg-purple-50 hover:bg-purple-100`} onClick={() => use(f.id)}>ใช้กับแอปนี้</button>}
          {mine
            ? <><button type="button" className={mini} onClick={() => setEdit(edit === f.id ? null : f.id)}>{edit === f.id ? 'ปิด' : 'แก้ไข'}</button><button type="button" className={`${mini} text-rose-500`} onClick={() => remove(f)}>ลบ</button></>
            : <button type="button" className={mini} onClick={() => add(f)} title="คัดลอกไปเป็นตัวกรองของฉัน แล้วแก้ได้">คัดลอก</button>}
        </div>
      </div>
      {mine && edit === f.id && (
        <div key={`${f.id}-edit`} className="border-t border-gray-100 p-3 space-y-2.5 bg-gray-50/60">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div><span className={lbl}>ชื่อตัวกรอง</span><input className={inp} value={f.name} maxLength={FILTER_LIMITS.name} onChange={(e) => setF(f.id, (x) => ({ ...x, name: e.target.value }))} /></div>
            <div><span className={lbl}>คำอธิบาย</span><input className={inp} value={f.desc} maxLength={FILTER_LIMITS.desc} onChange={(e) => setF(f.id, (x) => ({ ...x, desc: e.target.value }))} /></div>
          </div>
          {wordsBox(f, 'sender', 'ผู้ส่งต้องมีคำ (คั่นด้วย , · ว่าง = ผู้ส่งไหนก็ได้)', 'เช่น netflix, info@account.netflix.com')}
          {wordsBox(f, 'match', 'หัวข้อ/เนื้อหาต้องมีคำใดคำหนึ่ง (ว่าง = ไม่บังคับ)', 'เช่น sign-in code, รหัสเข้าสู่ระบบ')}
          {wordsBox(f, 'exclude', 'ไม่แสดงเมลที่มีคำเหล่านี้', 'เช่น reset your password, โปรโมชั่น')}
          <p className="text-[10px] text-gray-400">ไม่สนตัวพิมพ์เล็ก-ใหญ่ · คำแก้แล้วมีผลเมื่อกด &quot;บันทึก&quot; ด้านล่าง</p>
        </div>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={`ตัวกรองอีเมล ${app.name}`}>
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">ตัวกรองอีเมล · {app.name}</h3>
            <p className="text-[11px] text-gray-400 mt-0.5">เลือกว่าลูกค้าจะเห็นเมลแบบไหนของแอปนี้ (เช่น เฉพาะรหัสเข้าสู่ระบบ ไม่รวมโปรโมชั่น) · ใช้แทน Keyword ของแอป</p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg leading-none" aria-label="ปิด">×</button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className={`border rounded-xl p-2.5 flex items-center gap-2 ${current ? 'border-gray-200' : 'border-emerald-300 bg-emerald-50/40'}`}>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5"><span className="text-xs font-extrabold text-gray-900">ไม่ใช้ตัวกรอง</span>{!current && usingBadge}</div>
              <p className="text-[11px] text-gray-500 mt-0.5">ค้นด้วย Keyword และชื่อแอปแบบเดิม (เห็นทุกเมลของบริการนี้)</p>
            </div>
            {current && <button type="button" className={mini} onClick={() => use('')}>ใช้แบบนี้</button>}
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-extrabold text-gray-700">เทมเพลตระบบ</h4>
            {SYSTEM_FILTERS.map((f) => row(f, false))}
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-extrabold text-gray-700">ตัวกรองของฉัน</h4>
            {st.custom.length === 0 && <p className="text-[11px] text-gray-400">ยังไม่มี — กด &quot;คัดลอก&quot; ที่เทมเพลตระบบเพื่อนำมาแก้ หรือสร้างใหม่</p>}
            {st.custom.map((f) => row(f, true))}
            <button type="button" disabled={st.custom.length >= FILTER_LIMITS.custom} onClick={() => add(null)}
              className="w-full text-xs font-bold py-2.5 rounded-xl border-2 border-dashed border-gray-200 text-gray-500 hover:border-purple-300 hover:text-purple-600 disabled:opacity-40">+ สร้างตัวกรองใหม่</button>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="text-xs font-bold px-4 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50">ยกเลิก</button>
          <button type="button" disabled={busy} onClick={() => void save()} className="text-xs font-bold px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-50">{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        </div>
      </div>
    </div>
  );
}
