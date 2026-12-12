'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { EffectLayer, LoaderArt, ThemeBackdrop, resolveTheme } from '@/components/addons/AddonArt';
import { MusicPlayer } from '@/components/addons/MusicPlayer';
import { InstallFab } from '@/components/InstallFab';
import { SHOP_TEXTS, inkVars, shopBackground, shopBgLayer, type ShopTexts, type TextKey } from '@/lib/shop-texts';
import { GuideArt } from '@/components/GuideArt';
import type { GuideCard, Guides } from '@/lib/otp-guides';

export type AppItem = { id: string; name: string; code: string | null; logo_path: string | null; bg_color: string; border_color: string };
type Hit = { code: string | null; link: string | null; subject: string; from: string; date: string; preview: string; html: string; blocked?: boolean };

const fmtTime = (d: string) =>
  new Date(d).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });

function tagClass(name: string) {
  const n = name.toLowerCase();
  if (n.includes('netflix')) return 'tag-red';
  if (n.includes('disney')) return 'tag-blue';
  if (n.includes('true')) return 'tag-redlt';
  if (n.includes('chatgpt') || n.includes('gpt')) return 'tag-green';
  return 'tag-violet';
}
const Env = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>;

/** รุ่นเครื่อง (Android ผ่าน Client Hints) ให้ร้านเห็นในแจ้งเตือน — iPhone/Safari ไม่มีข้อมูลนี้ */
type UAData = { getHighEntropyValues?: (h: string[]) => Promise<{ model?: string; platform?: string; platformVersion?: string }> };
let hintsCache: Promise<{ model?: string; platform?: string; platformVersion?: string } | undefined> | null = null;
function deviceHints() {
  hintsCache ??= (async () => {
    try {
      const ua = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
      const v = await ua?.getHighEntropyValues?.(['model', 'platform', 'platformVersion']);
      return v ? { model: v.model, platform: v.platform, platformVersion: v.platformVersion } : undefined;
    } catch { return undefined; }
  })();
  return hintsCache;
}

/** ฟังก์ชันเสริมที่ร้านซื้อแล้ว (ซื้อที่ SysRent) */
export type LiveAddons = {
  loader: { code: string; image_url: string; name: string } | null;
  music: { url: string; title: string } | null;
  theme: { code: string; image_url: string; effect: string; name: string } | null;
};

export function OtpClient({ shopName, logo, apps, needPin = false, anyCode = false, pinOptional = false, texts = {}, bgType = 'color', bgValue = '', addons, guides = {} }: {
  shopName: string; logo: string | null; apps: AppItem[]; needPin?: boolean; pinOptional?: boolean;
  anyCode?: boolean; // เว็บตัวแทนที่มีอีเมลยืนยันด้วยชื่อยูส/อีเมลตัวแทน → ช่องเดียวรับได้ทุกแบบ (ไม่มี = ช่องรหัส 4 หลัก)
  texts?: ShopTexts; bgType?: string; bgValue?: string; addons?: LiveAddons;
  guides?: Guides; // หน้าแยกปัญหาของแอป (key = app id) — มี = กดแอปแล้วเลือกการ์ดปัญหาก่อน
}) {
  const theme = useMemo(() => (addons?.theme ? resolveTheme(addons.theme.code, addons.theme) : null), [addons?.theme]);
  const loader = addons?.loader;
  const spinner = (px: number, big: number) => loader
    ? <LoaderArt code={loader.code} imageUrl={loader.image_url} size={big} label="กำลังโหลด" />
    : <span className="spin" style={{ width: px, height: px }} />;
  // ข้อความที่ร้านแก้เอง (ว่าง = ข้อความเดิมของระบบ)
  const tx = (k: TextKey) => texts[k] || SHOP_TEXTS.find((t) => t.key === k)!.def;
  const [screen, setScreen] = useState<'apps' | 'search' | 'kinds' | 'result'>('apps');
  const [app, setApp] = useState<AppItem | null>(null);
  // การ์ดปัญหาที่เปิดหน้าต่าง "ดูวิธีแก้" อยู่ (ค้นหาจากหน้าต่างนี้ = เอาเฉพาะเมลแบบของการ์ด)
  const [card, setCard] = useState<GuideCard | null>(null);
  const [secIdx, setSecIdx] = useState(0);   // กลุ่มขั้นตอนที่เปิดอยู่ (หลายกลุ่ม = แท็บ ไม่ต้องเลื่อนจอ)
  const guide = app ? guides[app.id] : undefined;
  const formScreen = (a: AppItem | null) => (a && guides[a.id] ? 'kinds' : 'search');
  const [email, setEmail] = useState('');
  // อีเมลที่ร้านปิดรหัสไว้ (0048) → ซ่อนช่องรหัส 4 หลักหลังพิมพ์อีเมล
  const [mailNoPin, setMailNoPin] = useState(false);
  useEffect(() => {
    if (!needPin || !pinOptional) return;
    const e = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { setMailNoPin(false); return; }
    let off = false;
    const t = setTimeout(() => {
      fetch(`/api/otp/pin?email=${encodeURIComponent(e)}`).then((r) => r.json()).then((j) => { if (!off) setMailNoPin(j.pin === false); }).catch(() => {});
    }, 350);
    return () => { off = true; clearTimeout(t); };
  }, [email, needPin, pinOptional]);
  const showPin = needPin && !mailNoPin;
  const [pin, setPin] = useState(['', '', '', '']);
  const [pinVisible, setPinVisible] = useState(false);
  // เว็บตัวแทน: ร้านตั้งวิธียืนยันรายอีเมล (รหัส 4 หลัก / ชื่อยูส / อีเมลตัวแทน) — ลูกค้าไม่ต้องเลือก เซิร์ฟเวอร์ตรวจตามที่ร้านตั้ง
  const [word, setWord] = useState('');
  const pinRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [status, setStatus] = useState<'' | 'loading' | 'error'>('');
  const [errMsg, setErrMsg] = useState('');
  const [badImg, setBadImg] = useState<Set<string>>(() => new Set());   // รูปแอปที่โหลดไม่ขึ้น
  // จำกัดจำนวนรหัสต่อคน (ร้านตั้งให้รหัสหลัก / รหัสแยกจอ) — ได้รหัสใหม่กี่ครั้งแล้วในรอบนี้
  const [quota, setQuota] = useState<{ used: number; limit: number; period: 'day' | 'month' | 'total' } | null>(null);
  const [quotaMsg, setQuotaMsg] = useState('');
  // เว็บที่ใช้รหัสยืนยัน: ไม่ได้ใช้งานหน้าเว็บ 1 นาที → โหลดหน้าใหม่ (กลับหน้าแรก ไม่ค้างรหัสไว้บนจอ)
  useEffect(() => {
    if (!needPin) return;
    let t: ReturnType<typeof setTimeout>;
    const arm = () => { clearTimeout(t); t = setTimeout(() => window.location.reload(), 60_000); };
    const evs = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart', 'wheel'] as const;
    evs.forEach((e) => window.addEventListener(e, arm, { passive: true }));
    arm();
    return () => { clearTimeout(t); evs.forEach((e) => window.removeEventListener(e, arm)); };
  }, [needPin]);
  const [emails, setEmails] = useState<Hit[]>([]);
  const [detail, setDetail] = useState<Hit | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [toast, setToast] = useState('');
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = () => { if (poll.current) { clearInterval(poll.current); poll.current = null; } };
  useEffect(() => () => stop(), []);

  function selectApp(a: AppItem) { setApp(a); setCard(null); setScreen(formScreen(a)); setEmails([]); setErrMsg(''); setStatus(''); }
  function goBack() { stop(); setApp(null); setCard(null); setEmail(''); setPin(['', '', '', '']); setWord(''); setEmails([]); setDetail(null); setShowPreview(false); setStatus(''); setScreen('apps'); }

  const pinStr = pin.join('');
  const secret = anyCode ? word.trim() : pinStr;
  function setPinAt(i: number, raw: string) {
    const digits = raw.replace(/\D/g, '');
    const next = [...pin];
    if (digits.length > 1) {
      digits.slice(0, 4 - i).split('').forEach((d, k) => { next[i + k] = d; });
      setPin(next); pinRefs.current[Math.min(i + digits.length, 3)]?.focus(); return;
    }
    next[i] = digits; setPin(next); setStatus('');
    if (digits && i < 3) pinRefs.current[i + 1]?.focus();
  }

  async function query(appId: string, acc: string, poll = false): Promise<Hit[] | null> {
    const device = await deviceHints();
    const r = await fetch('/api/otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appId, account: acc, ...(showPin ? { pin: secret } : {}), poll, device, ...(card ? { kind: card.kind } : {}) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status !== 404) setErrMsg(j.error ?? 'ค้นหาไม่สำเร็จ');
      if (j.quota_full) { stop(); setQuotaMsg(j.error ?? ''); if (j.quota) setQuota(j.quota); }
      if (j.pin_error) { stop(); setPin(['', '', '', '']); setScreen(formScreen(app)); setStatus('error'); }
      // กล่องอีเมลของร้านเชื่อมต่อไม่ได้ → หยุดค้นหาซ้ำ แล้วบอกให้ติดต่อร้าน (รอไปก็ไม่เจอ)
      if (j.mailbox_error) { stop(); setScreen(formScreen(app)); setStatus('error'); }
      return r.status === 404 ? [] : null;
    }
    setQuota(j.quota ?? null);
    return (j.items ?? []) as Hit[];
  }

  async function fetchOTP(e?: React.FormEvent) {
    e?.preventDefault();
    const acc = email.trim();
    if (!app) return;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(acc)) { setStatus('error'); setErrMsg('กรุณากรอกอีเมลให้ถูกต้อง'); return; }
    // pinOptional: บางอีเมลร้านไม่ใช้รหัส → เว้นว่างได้ (กรอกไม่ครบ 4 หลักยังเตือน)
    if (showPin && !anyCode && pinStr.length !== 4 && !(pinOptional && pinStr.length === 0)) { setStatus('error'); setErrMsg('กรุณากรอกรหัสผ่าน 4 หลักให้ครบก่อนนะคะ'); pinRefs.current[pinStr.length]?.focus(); return; }
    if (showPin && anyCode && !secret && !pinOptional) { setStatus('error'); setErrMsg('กรุณากรอกรหัส / ชื่อยูส / อีเมล ที่ได้รับจากแอดมินก่อนนะคะ'); return; }
    setStatus('loading'); setErrMsg(''); setQuotaMsg('');
    const first = await query(app.id, acc);
    if (first === null) { setStatus('error'); return; }
    stop();
    // ไม่เจอ → แจ้งทันทีให้กดค้นหาอีกครั้ง (ไม่ค้างหน้ารอ) · เจอ → เปิดหน้ารหัสของฉบับล่าสุดเลย
    if (!first.length) {
      setStatus('error');
      setErrMsg(card ? 'ยังไม่พบเมลของปัญหานี้ — ทำตามขั้นตอนด้านบนให้แอปส่งอีเมลก่อน แล้วกดค้นหาอีกครั้งค่ะ' : 'ไม่พบรหัส OTP ล่าสุดของอีเมลนี้ — กรุณากดขอรหัสจากแอปปลายทางก่อน แล้วกด "ค้นหารหัสยืนยัน" อีกครั้งค่ะ');
      return;
    }
    setStatus(''); setScreen('result'); setEmails(first); setDetail(first[0]); setShowPreview(false);

    // ค้นซ้ำอัตโนมัติ — พอมีเมล/รหัสใหม่เข้ามา อัปเดตให้เห็นทันที (กันค้างรหัสเดิม)
    // เว็บที่ใช้รหัสยืนยัน (รหัส 4 หลัก / แยกจอ): ไม่ค้นซ้ำอัตโนมัติ — อีเมลเดียวหลายคนใช้ ค้างหน้าไว้แล้วรหัสของคนอื่นจะเด้งขึ้นมาเอง
    // ต้องการรหัสใหม่ = กดย้อนกลับแล้วกดค้นหาอีกครั้ง (นับโควตาตามจริง)
    if (needPin) return;
    // ทุก 15 วินาที · ข้ามตอนสลับไปแท็บอื่น · หยุดเองหลัง 3 นาที (ลดการเรียกฐานข้อมูล — โควตา Supabase)
    const pollUntil = Date.now() + 3 * 60_000;
    poll.current = setInterval(async () => {
      if (Date.now() > pollUntil) { stop(); return; }
      if (document.hidden) return;
      const items = await query(app.id, acc, true);
      if (!items || items.length === 0) return;
      setEmails(items);
      setDetail((cur) => {
        // ยังไม่ได้เปิดดูฉบับไหน หรือมีฉบับใหม่กว่าที่กำลังดู → เด้งไปฉบับล่าสุด
        if (!cur) return items[0];
        return new Date(items[0].date).getTime() > new Date(cur.date).getTime() ? items[0] : cur;
      });
    }, 15000);
  }

  /** ย้อนกลับจากหน้าผลลัพธ์ → หน้ากรอกอีเมล (อีเมล/รหัส 4 หลักยังอยู่ กดค้นหาใหม่ได้ทันที) */
  function backToSearch() { stop(); setQuotaMsg(''); setEmails([]); setDetail(null); setShowPreview(false); setStatus(''); setScreen(formScreen(app)); }

  function copy(code: string) {
    navigator.clipboard?.writeText(code).then(() => { setToast('คัดลอกรหัส OTP สำเร็จแล้วค่ะ!'); setTimeout(() => setToast(''), 2000); }).catch(() => {});
  }

  // ฟอร์มค้นหา (อีเมล + รหัสยืนยัน + ปุ่ม + สถานะ) — หน้ากรอกอีเมล และท้ายหน้าต่าง "ดูวิธีแก้"
  const searchForm = (
    <>
    <form onSubmit={fetchOTP}>
      <div className="inp-wrap">
        <span className="ico"><Env /></span>
        <input className="otp-input" type="email" value={email} placeholder="กรอกอีเมลของคุณ เช่น example@gmail.com"
          onChange={(e) => { setEmail(e.target.value); setStatus(''); }} />
      </div>
      {showPin && (
        <div className="pin-wrap">
          {anyCode ? (
            <input className="otp-input pin-word" type="text" value={word} autoComplete="off" autoCapitalize="none" spellCheck={false}
              maxLength={120} placeholder="รหัส / ชื่อยูส / อีเมล ที่ได้รับจากแอดมิน" aria-label="รหัสยืนยันที่ได้รับจากแอดมิน"
              onChange={(e) => { setWord(e.target.value); setStatus(''); }} />
          ) : (<>
          <div className="pin-row">
            {pin.map((d, i) => (
              <input key={i} ref={(el) => { pinRefs.current[i] = el; }} className={`pin-box${d ? ' filled' : ''}`}
                type={pinVisible ? 'text' : 'password'} inputMode="numeric" autoComplete="off" maxLength={4} value={d}
                aria-label={`รหัสหลักที่ ${i + 1}`}
                onChange={(e) => setPinAt(i, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Backspace' && !pin[i] && i > 0) { e.preventDefault(); const n = [...pin]; n[i - 1] = ''; setPin(n); pinRefs.current[i - 1]?.focus(); }
                  if (e.key === 'ArrowLeft' && i > 0) pinRefs.current[i - 1]?.focus();
                  if (e.key === 'ArrowRight' && i < 3) pinRefs.current[i + 1]?.focus();
                }} />
            ))}
          </div>
          <button type="button" className="pin-eye" onClick={() => setPinVisible((v) => !v)}>{pinVisible ? '🙈 ซ่อนรหัส' : '👁 แสดงรหัส'}</button>
          </>)}
        </div>
      )}
      <button type="submit" className="otp-btn" disabled={status === 'loading'}>{tx('button')}</button>
    </form>
    {status === 'loading' && <div className="loadbox">{spinner(32, 92)}<p className="pulse">กำลังดึงข้อมูลรหัส OTP ล่าสุด...</p></div>}
    {status === 'error' && <div className="errbox"><strong>เกิดข้อผิดพลาด</strong><br />{errMsg}</div>}
    </>
  );

  return (
    // สีตัวหนังสือที่ร้านเลือก (ชื่อร้าน / หัวข้อ / ชื่อแอป) ทับสีตามธีม
    <div className={`otp-wrap${theme?.dark ? ' theme-dark' : ''}${inkVars(texts.text_color) ? ' has-ink' : ''}${screen === 'kinds' && card ? ' is-guide' : ''}`}
      style={{ ...(theme ? { background: theme.bg, backgroundAttachment: 'fixed' } : shopBackground(bgType, bgValue)), ...inkVars(texts.text_color) }}>
      {!theme && shopBgLayer(bgType, bgValue) && <div className="shop-bg" style={shopBgLayer(bgType, bgValue)} aria-hidden="true" />}
      {theme && <ThemeBackdrop theme={theme} />}
      {theme && <EffectLayer theme={theme} />}
      {addons?.music && <MusicPlayer url={addons.music.url} title={addons.music.title} />}
      <InstallFab />
      {toast && <div className="toast">{toast}</div>}
      <div className="otp-inner">
        <div className="otp-head">
          <div className="otp-logo">
            {logo /* eslint-disable-next-line @next/next/no-img-element */
              ? <img src={logo} alt="" /> : <div className="ph">{shopName.slice(0, 1)}</div>}
            <span className="chk">✓</span>
          </div>
          <div>
            <div className="otp-shopname">{shopName}</div>
            <div className="otp-tag">{tx('tagline')}</div>
          </div>
        </div>

        {screen === 'apps' && (
          <>
            <h2 className="otp-h2">{tx('apps_title')}</h2>
            {/* ทุกแอปมีรูป → ไอคอนชิดกันแบบหน้าจอมือถือ (ไม่มีกรอบ ไม่มีชื่อใต้รูป) */}
            <div className={`appgrid${apps.length && apps.every((a) => a.logo_path && !badImg.has(a.id)) ? ' tight' : ''}`}>
              {apps.map((a) => (
                // มีรูปแอป → แสดงแค่รูป + ชื่อ ไม่มีกรอบ/พื้นการ์ด · ไม่มีรูป (หรือรูปเสีย) → การ์ดสีตามที่ร้านตั้ง
                <div key={a.id} title={a.name} className={`appcard${a.logo_path && !badImg.has(a.id) ? ' img-only' : ''}`}
                  style={a.logo_path && !badImg.has(a.id) ? undefined : { background: a.bg_color, borderColor: a.border_color }} onClick={() => selectApp(a)}>
                  {/* รูปโหลดไม่ขึ้น → แสดงชื่อย่อแทน (ไม่เหลือกรอบเปล่า + ไอคอนรูปเสีย) */}
                  <div className={`ic${a.logo_path && !badImg.has(a.id) ? ' has-img' : ''}`}>{a.logo_path && !badImg.has(a.id) /* eslint-disable-next-line @next/next/no-img-element */
                    ? <img src={a.logo_path} alt="" onError={() => setBadImg((s) => new Set(s).add(a.id))} /> : <span>{(a.code || a.name).slice(0, 6)}</span>}</div>
                  <div className="nm">{a.name}</div>
                </div>
              ))}
              {apps.length === 0 && <p className="apps-empty" style={{ gridColumn: '1 / -1', textAlign: 'center' }}>ร้านนี้ยังไม่ได้เปิดบริการ</p>}
            </div>
          </>
        )}

        {screen === 'search' && app && (
          <div className="card">
            <div className="topbar">
              <button className="backbtn" onClick={goBack}>← ย้อนกลับ</button>
              <span className={`aptag ${tagClass(app.name)}`}>{app.name}</span>
            </div>
            <div className="center-sm"><h3>{tx('search_title')}</h3><p>{texts.search_sub || (needPin ? (anyCode ? 'กรอกอีเมล และรหัส / ชื่อยูส / อีเมล ที่ได้รับจากแอดมินค่ะ' : 'กรอกอีเมล และรหัส 4 หลักที่ได้รับจากแอดมินค่ะ') : 'ใส่ที่อยู่อีเมลของคุณเพื่อดึงรหัสยืนยันตัวล่าสุดได้ทันที')}</p></div>
            {searchForm}
          </div>
        )}

        {screen === 'kinds' && app && guide && !card && (
          <div className="card">
            <div className="topbar">
              <button className="backbtn" onClick={goBack}>← ย้อนกลับ</button>
              <span className={`aptag ${tagClass(app.name)}`}>{app.name}</span>
            </div>
            <div className="center-sm"><h3>{guide.title || 'เลือกปัญหาที่เจอ'}</h3><p>เลือกข้อที่ตรงกับหน้าจอของคุณ ระบบจะบอกวิธีแก้ แล้วค้นหารหัสให้ในขั้นตอนสุดท้าย</p></div>
            <div className="kind-grid">
              {guide.cards.map((c) => (
                <button key={c.id} type="button" className="kind-card" onClick={() => { setCard(c); setSecIdx(0); setStatus(''); setErrMsg(''); }}>
                  <span className={`kind-pic${c.image ? ' has-img' : ''}`}>{c.image /* eslint-disable-next-line @next/next/no-img-element */
                    ? <img src={c.image} alt="" /> : <GuideArt kind={c.kind} title={c.title} size={44} />}</span>
                  <span className="kind-title">{c.title}</span>
                  <span className="kind-foot">{c.tag && <span className="kind-tag">{c.tag}</span>}<span className="kind-go">ดูวิธีแก้ →</span></span>
                </button>
              ))}
            </div>
          </div>
        )}

        {screen === 'kinds' && app && card && (
          <div className="card">
            <div className="topbar">
              <button className="backbtn" onClick={() => { if (status !== 'loading') { setCard(null); setStatus(''); } }}>← เลือกปัญหาอื่น</button>
              <span className={`aptag ${tagClass(app.name)}`}>{card.tag || app.name}</span>
            </div>
            <div className="center-sm"><h3>{card.heading || card.title}</h3>{card.heading && card.heading !== card.title && <p>{card.title}</p>}</div>
            {card.sections.length > 1 && (
              <div className="g-tabs" role="tablist">
                {card.sections.map((sec, si) => (
                  <button key={si} type="button" role="tab" aria-selected={si === secIdx} className={`g-tab${si === secIdx ? ' on' : ''}`} onClick={() => setSecIdx(si)}>{sec.label || `แบบที่ ${si + 1}`}</button>
                ))}
              </div>
            )}
            {card.sections.map((sec, si) => (card.sections.length > 1 && si !== secIdx) ? null : (
              <section key={si} className="g-sec">
                {card.sections.length === 1 && sec.label && <div className="g-label">{sec.label}</div>}
                <ol className="g-steps">
                  {sec.steps.map((st, k) => (
                    <li key={k}><span className="g-n">{k + 1}</span><span className="g-txt"><b>{st.text}</b>{st.sub && <small>{st.sub}</small>}</span></li>
                  ))}
                </ol>
              </section>
            ))}
            <div className="g-final">
              <span className="bar" />
              <div className="g-final-lb">ขั้นตอนสุดท้าย</div>
              <div className="g-final-t">{card.finalLabel || 'ค้นหารหัสในหน้านี้เลย'}</div>
              {searchForm}
            </div>
            {card.note && <p className="g-note"><span aria-hidden="true">⏱</span> {card.note}</p>}
          </div>
        )}

        {screen === 'result' && app && (
          <div className="result">
            <div className="result-top">
              <button className="backbtn" onClick={backToSearch}>← ย้อนกลับ</button>
              <span className="who">{email}</span>
            </div>
            {quota && <div style={{ margin: '10px 16px 0', padding: '6px 10px', borderRadius: 10, background: quota.used >= quota.limit ? '#fef2f2' : '#ecfdf5', color: quota.used >= quota.limit ? '#be123c' : '#047857', fontSize: 12, fontWeight: 700, textAlign: 'center' }}>รับรหัสแล้ว {quota.used}/{quota.limit} ครั้ง{quota.period === 'day' ? 'วันนี้' : quota.period === 'month' ? 'เดือนนี้' : ''}</div>}
            {quotaMsg && <div className="errbox" style={{ margin: '0 16px 12px' }}>{quotaMsg}</div>}
            {!detail ? (
              <div className="result-body">
                <div className="inbox-hd">
                  <span>📨 กล่องจดหมายเข้าล่าสุด</span>
                  {!needPin && <span className="live"><span className="dot pulse" />สืบค้นสดอัตโนมัติ (5s)</span>}
                </div>
                <div className="maillist">
                  {emails.length === 0 ? (
                    <div className="waitbox">
                      {spinner(44, 84)}
                      <div><p className="t1">⏳ กำลังรอรับข้อความ OTP ล่าสุด...</p><p className="t2">ระบบจะดึงอีเมลอัตโนมัติทุก 5 วินาที<br />กรุณากดส่งรหัสยืนยันจากหน้าแอปปลายทางค่ะ</p></div>
                    </div>
                  ) : emails.map((m, i) => (
                    <button key={i} className="mailcard" onClick={() => { setDetail(m); setShowPreview(false); }}>
                      <span className="env"><Env /></span>
                      <span className="mid">
                        <span className="row1"><span className="snd">{m.from.split('<')[0].replace(/"/g, '').trim() || app.name}</span><span className="tm">{fmtTime(m.date)}</span></span>
                        <span className="sub">{m.subject || '(ไม่มีหัวข้อ)'}</span>
                        <span className="go">เปิดดู OTP →</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="result-body">
                <div className="otpcard">
                  <span className="bar" />
                  <div className="lb">รหัสยืนยันตัวตน (OTP)</div>
                  <span className="num">{detail.blocked ? '🔒' : detail.code ?? 'ไม่พบรหัส OTP'}</span>
                  {detail.blocked && <div style={{ fontSize: 12, fontWeight: 700, color: '#be185d' }}>รหัส Netflix 6 หลักถูกปิดไว้โดยแอดมิน</div>}
                  {detail.code && <button className="copybtn" onClick={() => copy(detail.code!)}>📋 คัดลอกรหัส OTP</button>}
                  {detail.link && <div style={{ marginTop: 10 }}><a href={detail.link} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, fontWeight: 700, color: '#2563eb' }}>เปิดลิงก์ยืนยัน →</a></div>}
                </div>
                <div style={{ textAlign: 'center' }}>
                  <button className="toggle" onClick={() => setShowPreview((v) => !v)}>
                    {showPreview ? '🙈 ซ่อนจดหมายฉบับจริง' : '👁 แสดงจดหมายฉบับจริง (Show Email Preview)'}
                  </button>
                </div>
                {showPreview && <div className="previewbox"><iframe title="email" sandbox="" srcDoc={detail.html} /></div>}
              </div>
            )}
            <div className="accent" />
          </div>
        )}
      </div>
    </div>
  );
}
