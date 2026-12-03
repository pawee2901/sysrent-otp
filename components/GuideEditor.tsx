'use client';
import { useState } from 'react';
import { GuideArt } from '@/components/GuideArt';
import { KIND_LABEL, LIMITS, blankCard, netflixDefaults, type AppGuide, type GuideCard, type GuideKind } from '@/lib/otp-guides';

/**
 * แก้หน้าแยกปัญหาของแอป (หลังบ้าน แท็บแอป → ปุ่ม "หน้าแยกปัญหา")
 * การ์ด: ชื่อ / ป้าย / รูป / ผลที่ค้นหา · หน้าต่างวิธีแก้: หัวข้อ / กลุ่มขั้นตอน / ข้อความท้าย — บันทึกที่ /api/manage/guides
 */
export function GuideEditor({ app, initial, onClose, onSaved, toast }: {
  app: { id: string; name: string };
  initial: AppGuide | null;
  onClose: () => void;
  onSaved: (g: AppGuide | null) => void;
  toast: (t: string) => void;
}) {
  const [g, setG] = useState<AppGuide | null>(initial ? structuredClone(initial) : null);
  const [open, setOpen] = useState<string | null>(initial?.cards[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [upFor, setUpFor] = useState<string | null>(null);

  const setCard = (id: string, f: (c: GuideCard) => GuideCard) =>
    setG((x) => (x ? { ...x, cards: x.cards.map((c) => (c.id === id ? f(c) : c)) } : x));
  const move = (i: number, d: -1 | 1) => setG((x) => {
    if (!x) return x;
    const cards = [...x.cards]; const j = i + d;
    if (j < 0 || j >= cards.length) return x;
    [cards[i], cards[j]] = [cards[j], cards[i]];
    return { ...x, cards };
  });

  async function save(next: AppGuide | null) {
    setBusy(true);
    const r = await fetch('/api/manage/guides', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appId: app.id, guide: next }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) { toast(j.error ?? 'บันทึกไม่สำเร็จ'); return; }
    onSaved(j.guide ?? null);
    toast(next ? 'บันทึกหน้าแยกปัญหาแล้ว' : 'ลบหน้าแยกปัญหาแล้ว — ลูกค้ากดแอปแล้วไปหน้ากรอกอีเมลเหมือนเดิม');
    onClose();
  }

  async function upload(id: string, file: File) {
    setUpFor(id);
    const fd = new FormData(); fd.append('file', file); fd.append('kind', 'guide');
    const r = await fetch('/api/manage/upload', { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({})); setUpFor(null);
    if (!r.ok || !j.url) { toast(j.error ?? 'อัปโหลดรูปไม่สำเร็จ'); return; }
    setCard(id, (c) => ({ ...c, image: j.url }));
  }

  const inp = 'w-full text-xs px-3 py-2 rounded-lg border border-gray-200 bg-white focus:outline-none focus:border-purple-400';
  const lbl = 'block text-[10px] font-bold text-gray-500 mb-1';
  const mini = 'text-[10px] font-bold px-2 py-1 rounded-md border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40';

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={`หน้าแยกปัญหา ${app.name}`}>
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">หน้าแยกปัญหา · {app.name}</h3>
            <p className="text-[11px] text-gray-400 mt-0.5">ลูกค้ากดแอปนี้ → เลือกการ์ดปัญหา → กด &quot;ดูวิธีแก้&quot; อ่านขั้นตอน แล้วค้นหารหัสท้ายหน้าต่าง (ค้นเฉพาะเมลแบบของการ์ด)</p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg leading-none" aria-label="ปิด">×</button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {!g ? (
            <div className="text-center py-8 space-y-3">
              <p className="text-xs text-gray-500">แอปนี้ยังไม่มีหน้าแยกปัญหา — ลูกค้ากดแอปแล้วไปหน้ากรอกอีเมลทันที</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => { const d = netflixDefaults(); setG(d); setOpen(d.cards[0].id); }} className="bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold px-4 py-2 rounded-xl">ใช้แบบตัวอย่าง Netflix (ครัวเรือน / 6 หลัก / 4 หลัก)</button>
                <button type="button" onClick={() => { const c = blankCard(0); setG({ on: true, title: 'เลือกปัญหาที่เจอ', cards: [c] }); setOpen(c.id); }} className="bg-white border border-gray-200 text-gray-700 text-xs font-bold px-4 py-2 rounded-xl hover:bg-gray-50">เริ่มจากว่าง</button>
              </div>
            </div>
          ) : (<>
            <div className="flex flex-wrap items-end gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer">
                <input type="checkbox" checked={g.on} onChange={(e) => setG({ ...g, on: e.target.checked })} className="accent-purple-600 w-4 h-4" />
                เปิดใช้หน้าแยกปัญหา
              </label>
              <div className="flex-1 min-w-[200px]">
                <span className={lbl}>หัวข้อหน้าเลือกปัญหา</span>
                <input className={inp} value={g.title} maxLength={80} placeholder="เลือกปัญหาที่เจอ" onChange={(e) => setG({ ...g, title: e.target.value })} />
              </div>
            </div>

            {g.cards.map((c, i) => (
              <div key={c.id} className={`border rounded-xl ${c.on ? 'border-gray-200' : 'border-dashed border-gray-300 opacity-70'}`}>
                <div className="flex items-center gap-2 p-2.5">
                  <div className={`${c.image ? 'w-14' : 'w-10'} h-10 rounded-xl overflow-hidden bg-white border border-gray-100 flex items-center justify-center text-gray-700 flex-shrink-0`}>
                    {c.image /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={c.image} alt="" className="w-full h-full object-cover" /> : <GuideArt kind={c.kind} title={c.title} />}
                  </div>
                  <button type="button" onClick={() => setOpen(open === c.id ? null : c.id)} className="flex-1 min-w-0 text-left">
                    <div className="text-xs font-extrabold text-gray-900 truncate">{c.title || '(ไม่มีชื่อ)'}</div>
                    <div className="text-[10px] text-gray-400 truncate">{c.tag || '—'} · ค้นหา: {KIND_LABEL[c.kind]}{c.on ? '' : ' · ซ่อนอยู่'}</div>
                  </button>
                  <label className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-500"><input type="checkbox" checked={c.on} onChange={(e) => setCard(c.id, (x) => ({ ...x, on: e.target.checked }))} className="accent-emerald-500" />แสดง</label>
                  <button type="button" className={mini} disabled={i === 0} onClick={() => move(i, -1)} aria-label="เลื่อนขึ้น">↑</button>
                  <button type="button" className={mini} disabled={i === g.cards.length - 1} onClick={() => move(i, 1)} aria-label="เลื่อนลง">↓</button>
                  <button type="button" className={`${mini} text-rose-500`} onClick={() => { if (confirm(`ลบการ์ด "${c.title}"?`)) setG({ ...g, cards: g.cards.filter((x) => x.id !== c.id) }); }} aria-label="ลบการ์ด">ลบ</button>
                </div>

                {open === c.id && (
                  <div className="border-t border-gray-100 p-3 space-y-3 bg-gray-50/60">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div><span className={lbl}>ชื่อการ์ด</span><input className={inp} value={c.title} maxLength={60} onChange={(e) => setCard(c.id, (x) => ({ ...x, title: e.target.value }))} /></div>
                      <div><span className={lbl}>ป้ายเล็ก (เช่น HouseHold)</span><input className={inp} value={c.tag} maxLength={30} onChange={(e) => setCard(c.id, (x) => ({ ...x, tag: e.target.value }))} /></div>
                      <div><span className={lbl}>ค้นหาเมลแบบไหน</span>
                        <select className={inp} value={c.kind} onChange={(e) => setCard(c.id, (x) => ({ ...x, kind: e.target.value as GuideKind }))}>
                          {(Object.keys(KIND_LABEL) as GuideKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <span className={lbl}>รูปบนการ์ด (ไม่ใส่ = ไอคอนของระบบ · รูปจะแสดงเป็นภาพเล็กหน้าชื่อการ์ด)</span>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className={`${mini} cursor-pointer`}>{upFor === c.id ? 'กำลังอัปโหลด…' : 'อัปโหลดรูป'}
                          <input type="file" accept="image/*" className="hidden" disabled={upFor !== null} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(c.id, f); e.target.value = ''; }} />
                        </label>
                        {c.image && <button type="button" className={mini} onClick={() => setCard(c.id, (x) => ({ ...x, image: '' }))}>ใช้ไอคอนแทน</button>}
                      </div>
                    </div>
                    <div><span className={lbl}>หัวข้อหน้าต่างวิธีแก้</span><input className={inp} value={c.heading} maxLength={80} placeholder="คำแนะนำการใช้งาน" onChange={(e) => setCard(c.id, (x) => ({ ...x, heading: e.target.value }))} /></div>

                    {c.sections.map((sec, si) => (
                      <div key={si} className="border border-gray-200 rounded-lg p-2.5 bg-white space-y-2">
                        <div className="flex items-center gap-2">
                          <input className={inp} value={sec.label} maxLength={60} placeholder={`กลุ่มขั้นตอน เช่น "สำหรับ TV"`}
                            onChange={(e) => setCard(c.id, (x) => ({ ...x, sections: x.sections.map((s, k) => (k === si ? { ...s, label: e.target.value } : s)) }))} />
                          <button type="button" className={`${mini} text-rose-500 flex-shrink-0`} onClick={() => setCard(c.id, (x) => ({ ...x, sections: x.sections.filter((_, k) => k !== si) }))}>ลบกลุ่ม</button>
                        </div>
                        {sec.steps.map((st, k) => (
                          <div key={k} className="flex items-start gap-2">
                            <span className="w-5 h-5 mt-1.5 rounded-full bg-gray-900 text-white text-[10px] font-black flex items-center justify-center flex-shrink-0">{k + 1}</span>
                            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              <input className={inp} value={st.text} maxLength={LIMITS.text} placeholder="ข้อความหลัก เช่น กดปุ่ม 'ส่งอีเมล'"
                                onChange={(e) => setCard(c.id, (x) => ({ ...x, sections: x.sections.map((s, j) => (j === si ? { ...s, steps: s.steps.map((t, n) => (n === k ? { ...t, text: e.target.value } : t)) } : s)) }))} />
                              <input className={inp} value={st.sub} maxLength={LIMITS.text} placeholder="ข้อความรอง เช่น Send email"
                                onChange={(e) => setCard(c.id, (x) => ({ ...x, sections: x.sections.map((s, j) => (j === si ? { ...s, steps: s.steps.map((t, n) => (n === k ? { ...t, sub: e.target.value } : t)) } : s)) }))} />
                            </div>
                            <button type="button" className={`${mini} mt-1`} aria-label="ลบขั้นตอน" onClick={() => setCard(c.id, (x) => ({ ...x, sections: x.sections.map((s, j) => (j === si ? { ...s, steps: s.steps.filter((_, n) => n !== k) } : s)) }))}>×</button>
                          </div>
                        ))}
                        <button type="button" className={mini} disabled={sec.steps.length >= LIMITS.steps}
                          onClick={() => setCard(c.id, (x) => ({ ...x, sections: x.sections.map((s, j) => (j === si ? { ...s, steps: [...s.steps, { text: '', sub: '' }] } : s)) }))}>+ เพิ่มขั้นตอน</button>
                      </div>
                    ))}
                    <button type="button" className={mini} disabled={c.sections.length >= LIMITS.sections}
                      onClick={() => setCard(c.id, (x) => ({ ...x, sections: [...x.sections, { label: `ขั้นตอนที่ ${x.sections.length + 1}`, steps: [{ text: '', sub: '' }] }] }))}>+ เพิ่มกลุ่มขั้นตอน</button>

                    <div><span className={lbl}>หัวข้อช่องค้นหา (ขั้นตอนสุดท้าย)</span><input className={inp} value={c.finalLabel} maxLength={80} placeholder="ค้นหารหัสในหน้านี้เลย" onChange={(e) => setCard(c.id, (x) => ({ ...x, finalLabel: e.target.value }))} /></div>
                    <div><span className={lbl}>ข้อความเตือนท้ายหน้าต่าง</span><textarea className={`${inp} min-h-[60px]`} value={c.note} maxLength={LIMITS.note} onChange={(e) => setCard(c.id, (x) => ({ ...x, note: e.target.value }))} /></div>
                  </div>
                )}
              </div>
            ))}

            <button type="button" disabled={g.cards.length >= LIMITS.cards}
              onClick={() => { const c = blankCard(g.cards.length); setG({ ...g, cards: [...g.cards, c] }); setOpen(c.id); }}
              className="w-full text-xs font-bold py-2.5 rounded-xl border-2 border-dashed border-gray-200 text-gray-500 hover:border-purple-300 hover:text-purple-600 disabled:opacity-40">+ เพิ่มการ์ดปัญหา (สูงสุด {LIMITS.cards})</button>
          </>)}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between gap-2">
          <div>{initial && <button type="button" disabled={busy} onClick={() => { if (confirm('ลบหน้าแยกปัญหาของแอปนี้? ลูกค้าจะกลับไปใช้หน้ากรอกอีเมลแบบเดิม')) void save(null); }} className="text-xs font-bold text-rose-500 hover:text-rose-700">ลบหน้าแยกปัญหา</button>}</div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="text-xs font-bold px-4 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50">ยกเลิก</button>
            <button type="button" disabled={busy || !g} onClick={() => g && void save(g)} className="text-xs font-bold px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-50">{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
