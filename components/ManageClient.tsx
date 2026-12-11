'use client';
import { SHOP_TEXTS, TEXT_MAX, bgImages, joinBgImages, type ShopTexts } from '@/lib/shop-texts';
import { ACCESS_LABEL, ACCESS_TYPES, accessBadge, accessProblem, accessTypeOf, normalizeAccess, type AccessType } from '@/lib/access';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DiscordGuide } from '@/components/DiscordGuide';
import { GmailGuide, HotmailGuide } from '@/components/MailGuides';
import { WhatsNew } from '@/components/WhatsNew';
import { AddonsTab, type AddonsData } from '@/components/addons/AddonsTab';
import { RenewTab } from '@/components/renew/RenewTab';
import { AppInstallBanner, AppInstallCard } from '@/components/AppInstall';
import { Pop, PopStack, usePopHidden } from '@/components/PopNotice';
import { ScreensPanel } from '@/components/ScreensPanel';
import { InboxButton, MailboxExtras } from '@/components/MailboxExtras';
import { GuideEditor } from '@/components/GuideEditor';
import type { Guides } from '@/lib/otp-guides';
import { FilterManager } from '@/components/FilterManager';
import { ForwardCard } from '@/components/ForwardCard';
import { findFilter, type FilterState } from '@/lib/otp-filters';

export type MApp = { id: string; name: string; code: string | null; keywords: string; logo_path: string | null; bg_color: string; border_color: string; active: boolean };
export type MBox = { id: string; email: string; host: string; active: boolean; provider?: string; ms_status?: string | null; has_pin?: boolean };
export type MAcc = { id: string; email: string; access_pin: string; access_type?: AccessType; app_id: string | null; netflix_4digit: boolean; netflix_6digit_allowed: boolean; active: boolean; pin_off?: boolean };
export type MApi = { id: string; name: string; type: string; token: string };
type MTenant = { shop_name: string; logo_path: string | null; theme_color: string; bg_type: string; bg_value: string; admin_username: string | null; texts: ShopTexts };

const HEX = /^#[0-9a-f]{6}$/i;
type Tab = 'imap' | 'apps' | 'api' | 'addons' | 'renew';
/** ชนิดอีเมลที่เพิ่มผ่านฟอร์ม · totp = บัญชีที่มีแค่คีย์ 2 ชั้น (Authenticator) ไม่มีรหัสเข้ากล่องเมล */
type AddKind = 'gmail' | 'maily' | 'totp';
const isGraph = (b: MBox) => b.provider === 'graph';
const isHotmail = (b: MBox) => isGraph(b) || /office365|outlook|hotmail|live/i.test(b.host);
const isMaily = (b: MBox) => b.provider === 'maily';
const isTotp = (b: MBox) => b.provider === 'totp';
const BOX_ICON = (b: MBox) => isTotp(b) ? { ic: 'fa-solid fa-shield-halved', cls: 'bg-emerald-50 text-emerald-600' }
  : isMaily(b) ? { ic: 'fa-solid fa-inbox', cls: 'bg-purple-50 text-purple-600' }
  : isHotmail(b) ? { ic: 'fa-brands fa-microsoft', cls: 'bg-sky-50 text-sky-600' } : { ic: 'fa-brands fa-google', cls: 'bg-red-50 text-red-500' };
/** วิดีโอสอนเชื่อมอีเมล (ไฟล์ใน Google Drive ของ SysRent — แชร์แบบทุกคนที่มีลิงก์ดูได้) */
const EMAIL_GUIDE_VIDEO = '1__RVWvpQXg_7OAqAQ_IeuAsX4lICgCke';
const randomPin = () => String(Math.floor(Math.random() * 10000)).padStart(4, '0');
const MS_MSG: Record<string, string> = {
  ok: 'เชื่อมต่อบัญชี Hotmail/Outlook เรียบร้อยแล้ว — กดปุ่มสีแดงเพื่อตั้งรหัส 4 หลักให้อีเมลนี้',
  missing_config: 'ระบบเชื่อม Hotmail ยังไม่เปิดใช้งานชั่วคราว กรุณาติดต่อแอดมิน SysRent',
  denied: 'ยกเลิกการเชื่อมต่อ Microsoft', bad_state: 'ลิงก์เชื่อมต่อหมดอายุ กรุณากดเชื่อมต่อใหม่',
  token_failed: 'เชื่อมต่อ Microsoft ไม่สำเร็จ กรุณาลองใหม่', no_refresh: 'Microsoft ไม่อนุญาตให้อ่านกล่องเมล กรุณากดยอมรับสิทธิ์ให้ครบ',
  save_failed: 'บันทึกบัญชีไม่สำเร็จ กรุณาลองใหม่', exists: 'อีเมลนี้มีในระบบแล้ว (เพิ่มไว้แบบ IMAP) ลบอันเดิมก่อนแล้วค่อยเชื่อมต่อใหม่',
  limit: 'จำนวนเมลครบตามแพ็กเกจแล้ว — ซื้อเมลเพิ่มได้ที่เว็บ SysRent',
};

const TABS: { id: Tab; icon: string; short: string; long: string }[] = [
  { id: 'imap', icon: 'fa-solid fa-envelope', short: 'อีเมล IMAP', long: 'บัญชีอีเมล IMAP' },
  { id: 'apps', icon: 'fa-solid fa-mobile-screen-button', short: 'แอปพลิเคชัน', long: 'ตั้งค่าแอปพลิเคชัน (OTP Apps)' },
  { id: 'api', icon: 'fa-solid fa-key', short: 'ตั้งค่า API', long: 'ตั้งค่า API (OTP Providers)' },
  { id: 'addons', icon: 'fa-solid fa-wand-magic-sparkles', short: 'ฟังก์ชันเสริม', long: 'ฟังก์ชันเสริม (การ์ตูน / เพลง / ธีม)' },
  { id: 'renew', icon: 'fa-solid fa-rotate', short: 'แจ้งต่อเมล', long: 'ระบบแจ้งต่อเมล (LINE)' },
];

type PinTarget = { email: string; acc: MAcc | null };
export type MMs = { client_id: string; has_secret: boolean; platform: boolean; redirect_uri: string };
/** แสดง token แบบซ่อนกลาง เช่น sk_v1_ab••••••wxyz (กันคนแอบมองจอ / แคปหน้าจอ) */

export function ManageClient({ tenant, apps, boxes, apis, accounts = [], needMigration = false, msReady: msReadyInit = false, agent = false, agentPlan = agent, mailLimit = null, screenCounts = {}, buyMailsUrl = '', expiry, discordWebhook = '', demo = false, addons, ownerLine = '', pushKey = '', pinOff = false, guides: guidesInit = {}, filters: filtersInit = { custom: [], apps: {} } }: {
  demo?: boolean; // เว็บตัวอย่าง: หลังบ้านดูได้อย่างเดียว (middleware บล็อกการบันทึก)
  addons?: AddonsData; // ฟังก์ชันเสริมที่ซื้อจาก SysRent
  tenant: MTenant; apps: MApp[]; boxes: MBox[]; apis: MApi[]; accounts?: MAcc[]; needMigration?: boolean; msReady?: boolean; ms?: MMs; discordWebhook?: string;
  agent?: boolean; // มีรหัสยืนยันเฉพาะเมล (เว็บตัวแทน หรือเว็บเริ่มต้นที่ซื้อฟังก์ชันตั้ง PIN)
  agentPlan?: boolean; // เป็นแพ็กเกจตัวแทนจริง (ป้าย "ตัวแทน")
  screenCounts?: Record<string, number>; // จำนวนรหัสแยกจอของแต่ละอีเมล (otp_accounts.id → จำนวนจอ)
  mailLimit?: number | null; // แพ็กเกจจำกัดเมล: จำนวนเมลที่ซื้อ (null = ไม่จำกัด) — ไม่มีหมวดแอป แก้พื้นหลัง/ข้อความหน้าร้านไม่ได้
  buyMailsUrl?: string;      // หน้าซื้อเมลเพิ่มที่ SysRent
  expiry?: { expiresAt: string | null; renewUrl: string };
  guides?: Guides;   // หน้าแยกปัญหาของแต่ละแอป (key = app id)
  filters?: FilterState;   // ตัวกรองอีเมล (ตัวกรองของร้าน + แอปไหนใช้ตัวกรองไหน)
  pinOff?: boolean;   // ร้านปิดการกรอกรหัส 4 หลักก่อนค้นหา (หน้าลูกค้าค้นด้วยอีเมลอย่างเดียว)
  ownerLine?: string;   // ลิงก์เชื่อม LINE รับแจ้งเตือนต่ออายุเว็บ (บัญชี SysRent) — '' = เชื่อมแล้ว ไม่ต้องเตือน
  pushKey?: string;   // VAPID public key — ว่าง = ระบบแจ้งเตือนเข้าเครื่องยังไม่เปิด   // แถบเตือนต่ออายุเว็บ (ก่อนหมด 7 วัน / หมดแล้วยังใช้ได้)
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('imap');
  const [list, setList] = useState<MApp[]>(apps);
  const [mboxes, setMboxes] = useState<MBox[]>(boxes);
  const [apiList, setApiList] = useState<MApi[]>(apis);
  const [accList, setAccList] = useState<MAcc[]>(accounts);
  const msReady = msReadyInit;
  const [notice, setNotice] = useState('');
  const toast = (text: string) => { setNotice(text); setTimeout(() => setNotice(''), 3500); };

  // modals
  const [emailModal, setEmailModal] = useState<null | AddKind>(null);
  const [appModal, setAppModal] = useState<null | MApp | 'new'>(null);
  const [guides, setGuides] = useState<Guides>(guidesInit);
  const [guideApp, setGuideApp] = useState<MApp | null>(null);
  const [filters, setFilters] = useState<FilterState>(filtersInit);
  const [filterApp, setFilterApp] = useState<MApp | null>(null);
  const [forwardOpen, setForwardOpen] = useState(false);   // หน้าต่างส่งต่อ Gmail (การ์ดข้าง Gmail)
  const [apiModal, setApiModal] = useState<null | MApi | 'new'>(null);
  const [guide, setGuide] = useState(false);
  const [pinModal, setPinModal] = useState<PinTarget | null>(null);

  // ผลลัพธ์หลังกลับมาจากหน้าล็อกอิน Microsoft (?ms=...)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const m = q.get('ms');
    if (!m) return;
    toast((MS_MSG[m] ?? 'เชื่อมต่อ Microsoft ไม่สำเร็จ') + (m === 'ok' && q.get('ms_email') ? ` (${q.get('ms_email')})` : ''));
    window.history.replaceState(null, '', window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function upload(kind: 'logo' | 'bg' | 'bg_wide' | 'app', file: File, appId?: string): Promise<string | null> {
    const fd = new FormData(); fd.append('file', file); fd.append('kind', kind); if (appId) fd.append('appId', appId);
    const r = await fetch('/api/manage/upload', { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error ?? 'อัปโหลดไม่สำเร็จ'); return null; }
    return j.url as string;
  }

  // แถบเมนูแบบกลุ่มเดียว (segmented) — จอกลาง (md) แสดงแค่ไอคอน ชื่อเต็มอยู่ใน title · จอใหญ่ (lg+) มีชื่อสั้น
  const tabBtn = (t: (typeof TABS)[number], compact: boolean) => (
    <button key={t.id} type="button" onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined} title={t.long} aria-label={t.long}
      className={`nav-tab ${tab === t.id ? 'on' : ''} rounded-xl flex items-center justify-center gap-1.5 font-semibold flex-shrink-0 ${compact ? 'flex-col py-1.5 px-0.5 text-[10.5px] min-w-0' : 'px-3 lg:px-3.5 py-2 text-[13px]'}`}>
      <i className={`${t.icon} ${compact ? 'text-[15px]' : 'text-sm'}`} />
      <span className={`whitespace-nowrap ${compact ? 'font-bold truncate max-w-full' : 'hidden lg:inline'}`}>{t.short}</span>
    </button>
  );

  return (
    <div className="adm">
      {/* แถบด้านบน: ร้าน + แท็บเมนู + ออกจากระบบ */}
      <header className="sticky top-0 z-40 bg-white/95 border-b border-gray-100 shadow-sm" style={{ backdropFilter: 'blur(6px)' }}>
        <div className="max-w-6xl mx-auto px-3 md:px-6 py-2.5 flex items-center gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1 md:flex-none">
            <div className="relative flex-shrink-0">
              {tenant.logo_path /* eslint-disable-next-line @next/next/no-img-element */
                ? <img src={tenant.logo_path} alt="" className="w-10 h-10 rounded-full object-cover border-2 border-white shadow-sm" />
                : <div className="w-10 h-10 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center font-extrabold border-2 border-white shadow-sm">{tenant.shop_name.slice(0, 1)}</div>}
              <div className="absolute -bottom-0.5 -right-0.5 bg-purple-600 text-white w-4 h-4 rounded-full flex items-center justify-center text-[7px]"><i className="fa-solid fa-gear" /></div>
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold text-gray-900 leading-tight truncate">{tenant.shop_name}</h1>
              <p className="text-[11px] text-gray-400 font-medium truncate">
                {agentPlan ? <span className="inline-block align-middle mr-1.5 bg-purple-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded">ตัวแทน</span>
                  : agent && <span className="inline-block align-middle mr-1.5 bg-emerald-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded">🔑 PIN</span>}
                {mailLimit && <span className="inline-block align-middle mr-1.5 bg-amber-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded">{mailLimit} เมล</span>}
                ระบบหลังบ้าน (Admin Dashboard)
              </p>
            </div>
          </div>

          <div className="hidden md:flex flex-1 min-w-0 justify-center">
            <nav className="nav-tabs flex gap-0.5 p-1 rounded-2xl overflow-x-auto max-w-full" aria-label="เมนูหลังบ้าน">{TABS.map((t) => tabBtn(t, false))}</nav>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {expiry && <ExpiryPill {...expiry} />}
            <WhatsNew agent={agent} />
            <button type="button" title="ออกจากระบบ" onClick={async () => { await fetch('/api/manage/logout', { method: 'POST' }); router.refresh(); }}
              className="text-xs font-bold text-rose-500 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 w-9 h-9 rounded-xl transition-all flex items-center justify-center">
              <i className="fa-solid fa-right-from-bracket" />
            </button>
          </div>
        </div>
        <div className="md:hidden px-3 pb-2.5">
          <nav className="nav-tabs grid grid-cols-5 gap-0.5 p-1 rounded-2xl" aria-label="เมนูหลังบ้าน">{TABS.map((t) => tabBtn(t, true))}</nav>
        </div>
      </header>

      <main className="w-full max-w-4xl mx-auto p-3 md:p-6 flex flex-col gap-5">
        {/* แจ้งเตือนเด้งมุมจอ (ต่ออายุเว็บ / เชื่อม LINE / ติดตั้งแอป) — ปิดได้ เด้งใหม่ตอนเข้าหลังบ้านครั้งหน้า */}
        <PopStack>
          {expiry && <ExpiryBanner {...expiry} />}
          {ownerLine && <OwnerLineBanner url={ownerLine} />}
          {!demo && tab !== 'api' && <AppInstallBanner pushKey={pushKey} openSettings={() => setTab('api')} />}
        </PopStack>
        {demo && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-sm">
            <i className="fa-solid fa-eye text-amber-500 text-base" />
            <span>หลังบ้านตัวอย่าง — กดดูได้ทุกเมนู แต่บันทึก/แก้ไขไม่ได้ · เช่าเว็บของคุณเองเพื่อใช้งานจริง</span>
          </div>
        )}
        {notice && (
          // ลอยอยู่เหนือหน้าต่าง (modal z-50) — ข้อผิดพลาดตอนกดบันทึกในหน้าต่างเพิ่มอีเมล/แอป/API ต้องมองเห็น ไม่งั้นดูเหมือนกดปุ่มไม่ได้
          <div role="status" className="fixed top-4 left-1/2 -translate-x-1/2 z-[70] w-[min(92vw,32rem)] gap-3 bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-2xl text-xs font-bold flex items-center justify-between shadow-lg">
            <div className="flex items-center gap-2"><i className="fa-solid fa-circle-check text-emerald-500 text-base" /><span>{notice}</span></div>
            <button onClick={() => setNotice('')} className="text-emerald-500 hover:text-emerald-700"><i className="fa-solid fa-xmark" /></button>
          </div>
        )}

        {agent && needMigration && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-sm">
            <i className="fa-solid fa-triangle-exclamation text-amber-500 text-base" />
            <span>ฐานข้อมูลยังไม่มีตารางรหัส 4 หลัก — รันไฟล์ supabase/migrations/0006_customer_accounts.sql ใน Supabase SQL Editor ก่อนใช้งาน</span>
          </div>
        )}
        {tab === 'imap' && <MailboxTab agent={agent} pinOff={pinOff} screenCounts={screenCounts} mailLimit={mailLimit} buyMailsUrl={buyMailsUrl} boxes={mboxes} setBoxes={setMboxes} accs={accList} setAccs={setAccList} apps={list} toast={toast} msReady={msReady}
          openAdd={setEmailModal} hasMaily={apiList.some((a) => (a.type || 'maily') === 'maily')} openPin={setPinModal} router={router} openForward={mailLimit || demo ? null : () => setForwardOpen(true)} />}
        {forwardOpen && <ForwardCard onClose={() => setForwardOpen(false)} boxes={mboxes} agent={agent} toast={toast}
          onAccount={(a) => { const acc = a as MAcc; setAccList((l) => [...l.filter((x) => x.id !== acc.id), acc]); }}
          accessField={(v, set) => <AccessInput type={v.type} value={v.value} onType={(t) => set((x) => ({ ...x, type: t }))} onValue={(val) => set((x) => ({ ...x, value: val }))} />} />}
        {tab === 'addons' && addons && <AddonsTab {...addons} toast={toast} demo={demo} />}
        {tab === 'renew' && <RenewTab toast={toast} />}
        {tab === 'apps' && <AppsTab list={list} setList={setList} toast={toast} openEdit={setAppModal} guides={mailLimit ? null : guides} openGuide={setGuideApp} filters={mailLimit ? null : filters} openFilter={setFilterApp} />}
        {tab === 'api' && <>{!demo && <AppInstallCard pushKey={pushKey} toast={toast} />}<DiscordNotifyCard initial={discordWebhook} toast={toast} /><ApiTab tenant={tenant} limited={!!mailLimit} apiList={apiList} setApiList={setApiList} toast={toast} upload={upload} openApi={setApiModal} router={router} /><ImportCard toast={toast} router={router} /></>}
      </main>

      {/* MODALS */}
      {emailModal && <EmailModal agent={agent} kind={emailModal} apps={mailLimit ? [] : list} onClose={() => setEmailModal(null)} onErr={toast} onGuide={() => setGuide(true)}
        onAdded={(b, a, now) => { setMboxes((l) => [...l, b]); if (a) setAccList((l) => [...l.filter((x) => x.id !== a.id), a]);
          toast(now ? `เพิ่มบัญชีรหัส 2 ชั้นแล้ว — รหัสตอนนี้ ${now} (ตรงกับแอป Authenticator = คีย์ถูก)` : a ? 'เพิ่มอีเมลพร้อมรหัส 4 หลักเรียบร้อยแล้ว' : 'เพิ่มอีเมลเรียบร้อยแล้ว'); }} />}
      {filterApp && <FilterManager app={filterApp} initial={filters} toast={toast} onClose={() => setFilterApp(null)} onSaved={setFilters} />}
      {guideApp && <GuideEditor app={guideApp} initial={guides[guideApp.id] ?? null} toast={toast} onClose={() => setGuideApp(null)}
        onSaved={(g) => setGuides((m) => { const n = { ...m }; if (g) n[guideApp.id] = g; else delete n[guideApp.id]; return n; })} />}
      {appModal && <AppModal app={appModal === 'new' ? null : appModal} upload={upload} onClose={() => setAppModal(null)}
        onSaved={(a, isNew) => { setList((l) => isNew ? [...l, a] : l.map((x) => x.id === a.id ? a : x)); toast('บันทึกแอปเรียบร้อยแล้ว'); }} onErr={toast} />}
      {apiModal && <ApiKeyModal item={apiModal === 'new' ? null : apiModal} onClose={() => setApiModal(null)}
        onSaved={(it, isNew) => { setApiList((l) => isNew ? [...l, it] : l.map((x) => x.id === it.id ? it : x)); toast('บันทึก API Key เรียบร้อยแล้ว'); }} onErr={toast} />}
      {guide && <GuideModal onClose={() => setGuide(false)} />}
      {pinModal && <PinModal target={pinModal} onClose={() => setPinModal(null)} onErr={toast}
        onSaved={(a) => { setAccList((l) => l.some((x) => x.id === a.id) ? l.map((x) => x.id === a.id ? a : x) : [...l, a]); toast(a.access_pin ? `ตั้ง${ACCESS_LABEL[accessTypeOf(a.access_type)]}เรียบร้อยแล้ว` : 'ลบรหัสผ่านแล้ว (อีเมลนี้จะขอรหัสไม่ได้จนกว่าจะตั้งใหม่)'); }} />}
    </div>
  );
}

/* ---------- รหัส 4 หลัก / หมวดแอป / Netflix ของแต่ละอีเมล (ตาราง otp_accounts คีย์ = อีเมล) ---------- */
async function patchAcc(id: string, fields: Partial<MAcc>): Promise<{ item?: MAcc; error?: string }> {
  const r = await fetch('/api/manage/account', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...fields }) });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { item: j.item as MAcc } : { error: j.error ?? 'บันทึกไม่สำเร็จ' };
}

type Row = { box: MBox; acc: MAcc | null };

/* ---------- TAB 1: อีเมลของร้าน (Gmail + Hotmail) พร้อมรหัส 4 หลักในแถวเดียวกัน ---------- */
function MailboxTab({ agent, pinOff: pinOffInit, screenCounts, mailLimit, buyMailsUrl, boxes, setBoxes, accs, setAccs, apps: allApps, toast, msReady, hasMaily, openAdd: openModal, openPin, router, openForward }: {
  agent: boolean; pinOff: boolean; screenCounts: Record<string, number>; mailLimit: number | null; buyMailsUrl: string; boxes: MBox[]; setBoxes: React.Dispatch<React.SetStateAction<MBox[]>>; accs: MAcc[]; setAccs: React.Dispatch<React.SetStateAction<MAcc[]>>;
  apps: MApp[]; toast: (t: string) => void; msReady: boolean; hasMaily: boolean; openAdd: (k: AddKind) => void; openPin: (t: PinTarget) => void;
  router: ReturnType<typeof useRouter>;
  openForward: (() => void) | null;   // การ์ด "ส่งต่อ Gmail" — null = ไม่มีให้ใช้ (แพ็กเกจจำกัดเมล)
}) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('__all'); // __all | __gmail | __hotmail | __nopin | <app id>
  const [howTo, setHowTo] = useState<'' | 'gmail' | 'hotmail' | 'video'>('');
  // กล่องวิธีใช้งาน เปิด/ปิดได้ (จำไว้ในเครื่อง) · ร้านที่ยังไม่มีอีเมลเปิดไว้ให้ก่อน
  const [guideOpen, setGuideOpen] = useState(boxes.length === 0);
  useEffect(() => { const v = localStorage.getItem('mbox-guide-open'); if (v !== null) setGuideOpen(v === '1'); }, []);
  const toggleGuide = () => setGuideOpen((o) => { localStorage.setItem('mbox-guide-open', o ? '0' : '1'); if (o) setHowTo(''); return !o; });
  // สวิตช์ "ลูกค้าต้องกรอกรหัส 4 หลักก่อนค้นหา" (ปิด = ค้นด้วยอีเมลอย่างเดียว · รหัสที่ตั้งไว้ยังอยู่ เปิดกลับได้)
  const [pinOff, setPinOff] = useState(pinOffInit);
  async function togglePin(on: boolean) {
    const r = await fetch('/api/manage/pin-mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ off: !on }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error ?? 'บันทึกไม่สำเร็จ'); return; }
    setPinOff(!on);
    toast(on ? 'เปิดแล้ว — ลูกค้าต้องกรอกรหัส 4 หลักก่อนค้นหา' : 'ปิดแล้ว — ลูกค้ากรอกแค่อีเมลก็ค้นหาได้');
  }
  // รหัสแยกจอ / จำกัดจำนวนรหัส — เปิดใต้การ์ดอีเมล (ทีละการ์ด)
  const [screens, setScreens] = useState<Record<string, number>>(screenCounts);
  const [openScr, setOpenScr] = useState<string | null>(null);   // คู่มือที่เปิดอยู่ในกล่องวิธีใช้งาน
  // แพ็กเกจจำกัดเมล: ไม่มีหมวดแอป (ไม่มีปุ่มกรอง/ช่องเลือกแอป) · เพิ่มได้ไม่เกินจำนวนที่ซื้อ · กล่องที่เกิน (ลำดับหลัง N) ลูกค้าขอรหัสไม่ได้
  const apps = mailLimit ? [] : allApps;
  const full = !!mailLimit && boxes.length >= mailLimit;
  const overQuota = (b: MBox) => !!mailLimit && boxes.indexOf(b) >= mailLimit;
  const openAdd = (k: AddKind) => { if (full) toast(MS_MSG.limit); else openModal(k); };
  const appIds = useMemo(() => new Set(apps.map((a) => a.id)), [apps]);
  const isNetflixApp = (id: string | null | undefined) => { const a = id ? apps.find((x) => x.id === id) : undefined; return !!a && /netflix/i.test(`${a.name} ${a.keywords ?? ''}`); };
  const rows = useMemo<Row[]>(() => {
    const byEmail = new Map(accs.map((a) => [a.email.toLowerCase(), a]));
    return boxes.map((box) => ({ box, acc: byEmail.get(box.email.toLowerCase()) ?? null }));
  }, [boxes, accs]);
  // รหัส 4 หลักแบบเดิมที่ไม่ได้ผูกกับกล่องเมลร้าน (เช่น นำเข้าจากเว็บเก่า)
  const legacy = useMemo(() => {
    if (!agent) return [];
    const own = new Set(boxes.map((b) => b.email.toLowerCase()));
    return accs.filter((a) => !own.has(a.email.toLowerCase()));
  }, [agent, boxes, accs]);

  const match = (r: Row, f: string) => {
    if (f === '__all') return true;
    if (f === '__gmail') return !isHotmail(r.box) && !isMaily(r.box) && !isTotp(r.box);
    if (f === '__totp') return isTotp(r.box);
    if (f === '__maily') return isMaily(r.box);
    if (f === '__hotmail') return isHotmail(r.box);
    if (f === '__broken') return r.box.ms_status === 'broken';
    if (f === '__nopin') return !r.acc?.access_pin && !(r.acc && screens[r.acc.id]);   // แยกจอแล้ว = มีรหัสแล้ว
    return (r.acc?.app_id && appIds.has(r.acc.app_id) ? r.acc.app_id : '__none') === f;
  };
  const filtered = rows.filter((r) => match(r, filter) && r.box.email.toLowerCase().includes(q.trim().toLowerCase()));

  const updateAcc = async (acc: MAcc, fields: Partial<MAcc>, okMsg?: string) => {
    const before = accs;
    setAccs((l) => l.map((x) => x.id === acc.id ? { ...x, ...fields } : x)); // อัปเดตทันที
    const r = await patchAcc(acc.id, fields);
    if (r.error) { setAccs(before); toast(r.error); return; }
    if (okMsg) toast(okMsg);
  };

  async function setActive(r: Row, v: boolean) {
    const res = await fetch('/api/manage/mailbox', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.box.id, active: v }) });
    if (!res.ok) { toast('เปลี่ยนสถานะไม่สำเร็จ'); return; }
    setBoxes((l) => l.map((x) => x.id === r.box.id ? { ...x, active: v } : x));
    if (r.acc) await updateAcc(r.acc, { active: v });
    toast(v ? 'เปิดใช้งานอีเมลแล้ว' : 'ปิดการใช้งานอีเมลแล้ว (ลูกค้าจะขอรหัสของอีเมลนี้ไม่ได้)');
  }

  /** PIN 6 หลักของกล่องฝั่ง Maily (กล่องที่ตั้ง PIN ไว้ใน maily.space ต้องมี ไม่งั้น Maily ตอบ "กรุณาใส่ PIN") */
  async function setMailyPin(r: Row) {
    const v = window.prompt(`PIN 6 หลักของกล่อง Maily ${r.box.email}\n(ปล่อยว่าง = ลบ PIN)`, '');
    if (v === null) return;
    const pin = v.replace(/\D/g, '');
    if (pin && pin.length !== 6) { toast('PIN กล่อง Maily ต้องเป็นตัวเลข 6 หลัก'); return; }
    const res = await fetch('/api/manage/mailbox', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.box.id, maily_pin: pin }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { toast(j.error ?? 'บันทึก PIN ไม่สำเร็จ'); return; }
    setBoxes((l) => l.map((x) => x.id === r.box.id ? { ...x, has_pin: !!pin } : x));
    toast(pin ? 'บันทึก PIN กล่อง Maily แล้ว' : 'ลบ PIN กล่อง Maily แล้ว');
  }

  async function remove(r: Row) {
    if (!confirm(`ลบอีเมล "${r.box.email}"?${agent ? '\nรหัส 4 หลักของอีเมลนี้จะถูกลบด้วย' : ''}`)) return;
    const res = await fetch(`/api/manage/mailbox?id=${r.box.id}`, { method: 'DELETE' });
    if (!res.ok) { toast('ลบไม่สำเร็จ'); return; }
    setBoxes((l) => l.filter((x) => x.id !== r.box.id));
    setAccs((l) => l.filter((x) => x.email.toLowerCase() !== r.box.email.toLowerCase()));
    toast('ลบอีเมลเรียบร้อยแล้ว');
  }

  // อีเมลที่ยังไม่มีแถวตั้งค่า (เว็บปกติ) → สร้างก่อน แล้วค่อยเปิด/ปิด Netflix
  async function ensureAcc(email: string): Promise<MAcc | null> {
    const ex = accs.find((a) => a.email.toLowerCase() === email.toLowerCase());
    if (ex) return ex;
    const r = await fetch('/api/manage/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.item) { toast(j.error ?? 'บันทึกไม่สำเร็จ'); return null; }
    setAccs((l) => [...l, j.item as MAcc]);
    return j.item as MAcc;
  }

  // ปุ่ม 4 / 6 ของแต่ละอีเมล — ยังไม่เคยตั้ง: 4 ปิด · 6 เปิด (ค่าเริ่มต้นของระบบ)
  async function toggleNf(email: string, acc: MAcc | null, f: 'netflix_4digit' | 'netflix_6digit_allowed', d: string) {
    const a = acc ?? (await ensureAcc(email));
    if (!a) return;
    const cur = a[f];
    await updateAcc(a, { [f]: !cur }, `รหัส Netflix ${d} หลัก: ${!cur ? 'เปิด' : 'ปิด'} เรียบร้อยแล้ว`);
  }

  async function bulkNf(f: 'netflix_4digit' | 'netflix_6digit_allowed', enabled: boolean) {
    const d = f === 'netflix_4digit' ? '4' : '6';
    if (!confirm(`${enabled ? 'เปิด' : 'ปิด'}รหัส Netflix ${d} หลัก ทุกอีเมล?`)) return;
    const r = await fetch('/api/manage/account', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [f]: enabled }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error ?? 'บันทึกไม่สำเร็จ'); return; }
    if (Array.isArray(j.items)) setAccs(j.items as MAcc[]);
    toast(`รหัส Netflix ${d} หลัก: ${enabled ? 'เปิด' : 'ปิด'} ทุกอีเมลแล้ว`);
  }

  const chip = (id: string, label: string, warn = false) => (
    <button key={id} type="button" onClick={() => setFilter(id)} className={`app-chip flex-shrink-0 whitespace-nowrap ${warn ? 'warn' : ''} ${filter === id ? 'active' : ''}`}>
      {label} <span>{rows.filter((r) => match(r, id)).length}</span>
    </button>
  );

  return (
    <>
      <div className="main-card rounded-3xl border border-gray-100 p-5 md:p-7 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2"><span className="text-purple-600 text-lg"><i className="fa-regular fa-envelope" /></span><h2 className="text-base font-extrabold text-gray-900">{agent ? 'อีเมลของร้าน + รหัส 4 หลัก' : 'อีเมลของร้าน'}</h2></div>
            <p className="text-xs text-gray-400">{agent ? 'เพิ่มอีเมลของร้านพร้อมตั้งรหัส 4 หลัก แล้วส่งอีเมล + รหัสให้ลูกค้าไปกดขอ OTP ได้เลย' : 'เพิ่มอีเมลของร้าน แล้วลูกค้ากรอกอีเมลในหน้า OTP เพื่อขอรหัสได้เลย'}</p>
          </div>
          <button type="button" onClick={() => router.refresh()} title="รีเฟรช" className="w-9 h-9 flex-shrink-0 bg-white hover:bg-gray-50 text-gray-500 border border-gray-200 rounded-xl flex items-center justify-center transition-all"><i className="fa-solid fa-rotate-right text-xs" /></button>
        </div>

        {mailLimit && (
          <div className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${full ? 'bg-amber-50 border-amber-200' : 'bg-purple-50/50 border-purple-100'}`}>
            <div className="flex-1 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-gray-700">
                <span><i className="fa-solid fa-box-open text-purple-600 mr-1.5" />แพ็กเกจ {mailLimit} เมล</span>
                <span className={full ? 'text-amber-700' : 'text-purple-700'}>ใช้ไป {Math.min(boxes.length, mailLimit)}/{mailLimit}</span>
              </div>
              <div className="h-2 rounded-full bg-white border border-gray-100 overflow-hidden">
                <div className={`h-full rounded-full ${full ? 'bg-amber-500' : 'bg-purple-500'}`} style={{ width: `${Math.min(100, (boxes.length / mailLimit) * 100)}%` }} />
              </div>
              {full && <p className="text-[11px] text-amber-800">ครบจำนวนแล้ว — กดซื้อเมลเพิ่ม หรือลบอีเมลที่ไม่ใช้ก่อนเพิ่มใหม่</p>}
            </div>
            {buyMailsUrl && (
              <a href={buyMailsUrl} target="_blank" rel="noreferrer"
                className={`flex-shrink-0 inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl ${full ? 'bg-amber-500 hover:bg-amber-600 text-white' : 'bg-white hover:bg-purple-50 text-purple-700 border border-purple-200'}`}>
                <i className="fa-solid fa-cart-plus" />ซื้อเมลเพิ่ม
              </a>
            )}
          </div>
        )}

        {/* ปุ่มเพิ่มอีเมลของแต่ละแบบ — มือถือ: แถวเดียว ไอคอน + ชื่อสั้น · จอใหญ่: การ์ดเต็มพร้อมคำอธิบาย */}
        <div className={`grid gap-1.5 sm:gap-3 ${openForward ? 'grid-cols-5 sm:grid-cols-3 lg:grid-cols-5' : 'grid-cols-4'}`}>
          <button type="button" onClick={() => openAdd('gmail')} title="เพิ่ม Gmail (อีเมล + App Password)"
            className="relative bg-white hover:bg-red-50/40 border border-gray-200 hover:border-red-200 rounded-xl sm:rounded-2xl px-1 py-2.5 sm:p-4 flex flex-col items-center text-center gap-1 sm:gap-2 transition-all">
            <span className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-red-50 text-red-500 flex items-center justify-center text-base sm:text-lg"><i className="fa-brands fa-google" /></span>
            <span className="text-[11px] sm:text-sm font-extrabold text-gray-900 leading-tight">Gmail</span>
            <span className="hidden sm:block text-[11px] text-gray-400 leading-snug">อีเมล + App Password</span>
            <span className="hidden sm:inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-lg"><i className="fa-solid fa-plus" />เพิ่ม</span>
          </button>
          {/* ส่งต่อ Gmail: หลายบัญชีส่งต่อเข้ากล่องรับรหัสกล่องเดียว (ไม่ต้องใช้ App Password ทุกบัญชี) */}
          {openForward && <button type="button" onClick={openForward} title="ส่งต่อ Gmail หลายบัญชีเข้ากล่องรับรหัสกล่องเดียว"
            className="relative bg-white hover:bg-sky-50/40 border border-gray-200 hover:border-sky-200 rounded-xl sm:rounded-2xl px-1 py-2.5 sm:p-4 flex flex-col items-center text-center gap-1 sm:gap-2 transition-all">
            <span className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center text-base sm:text-lg"><i className="fa-solid fa-share-from-square" /></span>
            <span className="text-[11px] sm:text-sm font-extrabold text-gray-900 leading-tight"><span className="sm:hidden">ส่งต่อ</span><span className="hidden sm:inline">ส่งต่อ Gmail</span></span>
            <span className="hidden sm:block text-[11px] text-gray-400 leading-snug">หลายบัญชีเข้ากล่องเดียว</span>
            <span className="hidden sm:inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-lg"><i className="fa-solid fa-plus" />เพิ่ม</span>
          </button>}
          <a href="/api/manage/microsoft/connect" aria-disabled={!msReady}
            onClick={(e) => { if (!msReady || full) { e.preventDefault(); toast(full ? MS_MSG.limit : MS_MSG.missing_config); } }}
            className={`relative bg-white border border-gray-200 rounded-xl sm:rounded-2xl px-1 py-2.5 sm:p-4 flex flex-col items-center text-center gap-1 sm:gap-2 transition-all ${msReady ? 'hover:bg-sky-50/40 hover:border-sky-200' : 'opacity-60 cursor-not-allowed'}`}>
            <span className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center text-base sm:text-lg"><i className="fa-brands fa-microsoft" /></span>
            <span className="text-[11px] sm:text-sm font-extrabold text-gray-900 leading-tight">Hotmail</span>
            <span className="hidden sm:block text-[11px] text-gray-400 leading-snug">{msReady ? 'ล็อกอิน Microsoft ได้เลย' : 'ยังไม่เปิดใช้งาน'}</span>
            <span className={`hidden sm:inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold px-2 py-0.5 rounded-lg ${msReady ? 'text-sky-700 bg-sky-50' : 'text-gray-500 bg-gray-100'}`}>
              <i className={msReady ? 'fa-solid fa-arrow-right-to-bracket' : 'fa-solid fa-lock'} />{msReady ? 'เชื่อมต่อ' : 'ปิดอยู่'}
            </span>
          </a>
          <button type="button" onClick={() => openAdd('maily')} title="เพิ่มอีเมล Maily"
            className="relative bg-white hover:bg-purple-50/40 border border-gray-200 hover:border-purple-200 rounded-xl sm:rounded-2xl px-1 py-2.5 sm:p-4 flex flex-col items-center text-center gap-1 sm:gap-2 transition-all">
            <span className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center text-base sm:text-lg"><i className="fa-solid fa-inbox" /></span>
            <span className="text-[11px] sm:text-sm font-extrabold text-gray-900 leading-tight">Maily</span>
            <span className="hidden sm:block text-[11px] text-gray-400 leading-snug">{hasMaily ? 'ใช้ Token ในหน้า API' : 'ใส่ Token ในหน้า API ก่อน'}</span>
            <span className="hidden sm:inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-lg"><i className="fa-solid fa-plus" />เพิ่ม</span>
          </button>
          {/* บัญชีที่ต้นทางให้แค่อีเมล + รหัสผ่าน + คีย์ 2 ชั้น (ไม่มีรหัสเข้ากล่องเมล) → ระบบสร้างรหัส Authenticator ให้ลูกค้าเอง */}
          <button type="button" onClick={() => openAdd('totp')} title="เพิ่มบัญชีรหัส 2 ชั้น (คีย์ Authenticator ไม่ต้องใช้รหัสเมล)"
            className="relative bg-white hover:bg-emerald-50/40 border border-gray-200 hover:border-emerald-200 rounded-xl sm:rounded-2xl px-1 py-2.5 sm:p-4 flex flex-col items-center text-center gap-1 sm:gap-2 transition-all">
            <span className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-base sm:text-lg"><i className="fa-solid fa-shield-halved" /></span>
            <span className="text-[11px] sm:text-sm font-extrabold text-gray-900 leading-tight"><span className="sm:hidden">2 ชั้น</span><span className="hidden sm:inline">รหัส 2 ชั้น</span></span>
            <span className="hidden sm:block text-[11px] text-gray-400 leading-snug">คีย์ Authenticator ไม่ต้องใช้รหัสเมล</span>
            <span className="hidden sm:inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg"><i className="fa-solid fa-plus" />เพิ่ม</span>
          </button>
        </div>

        {agent && (
          <div className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${pinOff ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-200'}`}>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-gray-900"><i className="fa-solid fa-key text-purple-600 mr-1.5" />ลูกค้าต้องกรอกรหัส 4 หลักก่อนกดค้นหา</p>
              <p className="text-[11px] text-gray-500">{pinOff ? 'ปิดอยู่ — หน้าลูกค้ากรอกแค่อีเมลก็ค้นหาได้ (รหัส / แยกจอ / จำกัดจำนวน ไม่ทำงาน) · รหัสที่ตั้งไว้ยังอยู่ครบ เปิดกลับได้' : 'เปิดอยู่ — ลูกค้าต้องกรอกอีเมล + รหัสที่ได้จากร้าน'}</p>
            </div>
            <Switch on={!pinOff} onChange={togglePin} />
          </div>
        )}

        {/* กล่องวิธีใช้งาน: สรุปสั้น + คู่มือมีภาพ (Gmail = App Password · Hotmail = เชื่อมต่อ Microsoft) */}
        <div className={`bg-blue-50/80 border border-blue-200/70 rounded-2xl text-xs text-blue-900 ${guideOpen ? 'p-4 space-y-3' : 'px-4 py-2.5'}`}>
          <button type="button" onClick={toggleGuide} aria-expanded={guideOpen} className="w-full flex items-center gap-2.5 text-left">
            <span className="w-6 h-6 rounded-full bg-blue-500 text-white flex items-center justify-center text-[11px] flex-shrink-0"><i className="fa-solid fa-book-open" /></span>
            <span className="flex-1 text-sm font-extrabold text-blue-950">วิธีใช้งาน{!guideOpen && <span className="ml-1.5 text-[11px] font-bold text-blue-700/70">· คู่มือ Gmail / Hotmail / วิดีโอ</span>}</span>
            <span className="text-[11px] font-bold text-blue-700 whitespace-nowrap">{guideOpen ? 'ซ่อน' : 'เปิดดู'}<i className={`fa-solid fa-chevron-down ml-1 transition-transform ${guideOpen ? 'rotate-180' : ''}`} /></span>
          </button>
          {guideOpen && <>
          <div className="pl-8">
            <div className="space-y-1.5 leading-relaxed">
              {agent ? <>
                <p>เพิ่มอีเมล → ตั้งรหัส 4 หลัก → ส่งอีเมล + รหัสให้ลูกค้า → ลูกค้ากรอกในหน้า OTP แล้วกดขอรหัสได้ทันที</p>
                <p className="text-[11px] text-blue-800/80"><i className="fa-solid fa-key mr-1" />อีเมลที่ยังไม่ตั้งรหัส (ปุ่มสีแดง) ลูกค้าจะขอรหัสไม่ได้ · กดที่ปุ่มเพื่อตั้งหรือเปลี่ยนรหัส</p>
              </> : (
                <p>เพิ่มอีเมลของร้าน → ลูกค้ากรอกอีเมลในหน้า OTP แล้วกดขอรหัสได้ทันที</p>
              )}
              <p className="text-[11px] text-blue-800/80">เลือกดูวิธีเชื่อมอีเมลแบบมีภาพ ทีละขั้น:</p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button type="button" onClick={() => setHowTo(howTo === 'gmail' ? '' : 'gmail')} aria-expanded={howTo === 'gmail'}
              className={`flex items-center gap-3 text-left rounded-xl border px-3 py-2.5 transition-all ${howTo === 'gmail' ? 'bg-white border-red-300 ring-2 ring-red-100' : 'bg-white/70 border-blue-200 hover:bg-white'}`}>
              <span className="w-9 h-9 rounded-xl bg-red-50 text-red-500 flex items-center justify-center text-base flex-shrink-0"><i className="fa-brands fa-google" /></span>
              <span className="flex-1 min-w-0"><b className="block text-gray-900 text-[13px]">Gmail — วิธีดึง App Password</b><span className="text-[11px] text-gray-500">รหัสผ่านแอป 16 ตัว สำหรับอ่านเมลรหัส · 4 ขั้นตอน</span></span>
              <i className={`fa-solid fa-chevron-down text-gray-400 transition-transform ${howTo === 'gmail' ? 'rotate-180' : ''}`} />
            </button>
            <button type="button" onClick={() => setHowTo(howTo === 'hotmail' ? '' : 'hotmail')} aria-expanded={howTo === 'hotmail'}
              className={`flex items-center gap-3 text-left rounded-xl border px-3 py-2.5 transition-all ${howTo === 'hotmail' ? 'bg-white border-sky-300 ring-2 ring-sky-100' : 'bg-white/70 border-blue-200 hover:bg-white'}`}>
              <span className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center text-base flex-shrink-0"><i className="fa-brands fa-microsoft" /></span>
              <span className="flex-1 min-w-0"><b className="block text-gray-900 text-[13px]">Hotmail — วิธีเปิดเชื่อมต่อ</b><span className="text-[11px] text-gray-500">ล็อกอิน Microsoft แล้วกดยอมรับ · 4 ขั้นตอน</span></span>
              <i className={`fa-solid fa-chevron-down text-gray-400 transition-transform ${howTo === 'hotmail' ? 'rotate-180' : ''}`} />
            </button>
          </div>
          {/* วิดีโอสอนเชื่อมอีเมล (Google Drive ของ SysRent · เปลี่ยนได้ที่ EMAIL_GUIDE_VIDEO) */}
          <button type="button" onClick={() => setHowTo(howTo === 'video' ? '' : 'video')} aria-expanded={howTo === 'video'}
            className={`w-full flex items-center gap-3 text-left rounded-xl border px-3 py-2.5 transition-all ${howTo === 'video' ? 'bg-white border-purple-300 ring-2 ring-purple-100' : 'bg-white/70 border-blue-200 hover:bg-white'}`}>
            <span className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center text-base flex-shrink-0"><i className="fa-solid fa-circle-play" /></span>
            <span className="flex-1 min-w-0"><b className="block text-gray-900 text-[13px]">วิดีโอสอนวิธีเชื่อมอีเมล</b><span className="text-[11px] text-gray-500">ดูวิดีโอทีละขั้นตอน กดเล่นได้ในหน้านี้</span></span>
            <i className={`fa-solid fa-chevron-down text-gray-400 transition-transform ${howTo === 'video' ? 'rotate-180' : ''}`} />
          </button>
          {howTo === 'video' && (
            <div className="bg-gray-50/80 border border-gray-100 rounded-2xl p-2 space-y-2">
              <div className="relative w-full overflow-hidden rounded-xl bg-black" style={{ aspectRatio: '16 / 9' }}>
                <iframe title="วิดีโอสอนวิธีเชื่อมอีเมล" src={`https://drive.google.com/file/d/${EMAIL_GUIDE_VIDEO}/preview`} allow="autoplay; fullscreen" allowFullScreen
                  className="absolute inset-0 w-full h-full border-0" />
              </div>
              <a href={`https://drive.google.com/file/d/${EMAIL_GUIDE_VIDEO}/view`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 hover:underline px-1">
                <i className="fa-solid fa-up-right-from-square" />เปิดวิดีโอในหน้าต่างใหม่ (ถ้าเล่นในหน้านี้ไม่ได้)
              </a>
            </div>
          )}
          {howTo === 'gmail' && <div className="bg-gray-50/80 border border-gray-100 rounded-2xl p-3 text-gray-700"><GmailGuide /></div>}
          {howTo === 'hotmail' && (
            <div className="bg-gray-50/80 border border-gray-100 rounded-2xl p-3 text-gray-700 space-y-3">
              <HotmailGuide />
              {!msReady && <p className="text-[11px] text-rose-600 font-bold"><i className="fa-solid fa-lock mr-1" />ระบบเชื่อม Hotmail ยังไม่เปิดใช้งานชั่วคราว — กรุณาติดต่อแอดมิน SysRent</p>}
            </div>
          )}
          </>}
        </div>

        {/* มือถือ: แถวเดียวเลื่อนซ้าย-ขวา · จอใหญ่: ขึ้นบรรทัดใหม่ได้ */}
        <div className="flex gap-1.5 overflow-x-auto sm:flex-wrap -mx-1 px-1 pb-1 sm:pb-0 [scrollbar-width:none]">
          {chip('__all', 'ทั้งหมด')}
          {chip('__gmail', 'Gmail')}
          {chip('__hotmail', 'Hotmail')}
          {chip('__maily', 'Maily')}
          {rows.some((r) => isTotp(r.box)) && chip('__totp', 'รหัส 2 ชั้น')}
          {rows.some((r) => r.box.ms_status === 'broken') && chip('__broken', 'ต้องเชื่อมใหม่', true)}
          {apps.filter((a) => filter === a.id || rows.some((r) => match(r, a.id))).map((a) => chip(a.id, a.name))}
          {agent && chip('__nopin', 'ยังไม่ตั้งรหัส', true)}
        </div>

        {/* Netflix 4 / 6 หลัก — เปิด/ปิดทุกอีเมลพร้อมกัน (แถบเล็กบรรทัดเดียว · คำอธิบายอยู่ใน title) · รายอีเมลใช้ปุ่ม 4 / 6 บนการ์ด */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-rose-50/50 border border-rose-100 rounded-xl px-3 py-1.5"
          title="ทุกอีเมลพร้อมกัน · 4 = ให้ลูกค้าเห็นรหัส 4 หลัก (ปิด = ซ่อน) · 6 = ให้ลูกค้าเห็นรหัส 6 หลัก (ปิด = ซ่อน)">
          <span className="bg-red-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded">NETFLIX</span>
          <span className="text-[10px] text-gray-500">ทุกอีเมล</span>
          {([['netflix_4digit', '4'], ['netflix_6digit_allowed', '6']] as const).map(([f, d]) => (
            <span key={f} className="inline-flex items-center gap-1">
              <b className="text-[11px] text-gray-700">{d}</b>
              <button type="button" onClick={() => bulkNf(f, true)} className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500 hover:bg-emerald-600 text-white">เปิด</button>
              <button type="button" onClick={() => bulkNf(f, false)} className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-500 hover:bg-rose-600 text-white">ปิด</button>
            </span>
          ))}
        </div>

        {rows.some((r) => isGraph(r.box)) && <MsHealthBar toast={toast} broken={rows.filter((r) => r.box.ms_status === 'broken').length} onShowBroken={() => setFilter('__broken')} />}

        <div className="flex items-center justify-between gap-3 bg-gray-50/70 border border-gray-200/80 rounded-2xl p-2.5 sm:px-4">
          <div className="flex items-center gap-2.5 flex-1">
            <i className="fa-solid fa-magnifying-glass text-gray-400 text-sm" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="พิมพ์ค้นหาอีเมล เช่น @gmail.com หรือชื่อบัญชี..." className="w-full bg-transparent text-xs sm:text-sm text-gray-800 focus:outline-none placeholder-gray-400 font-medium" />
            {q && <button type="button" onClick={() => setQ('')} className="text-gray-400 hover:text-gray-600"><i className="fa-solid fa-xmark text-xs" /></button>}
          </div>
          <span className="text-[11px] font-bold text-gray-400 whitespace-nowrap bg-white px-2.5 py-1 rounded-xl border border-gray-100">{filtered.length} รายการ</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.length === 0 && <div className="col-span-full text-center py-10 text-gray-400 text-xs font-medium">{rows.length === 0 ? 'ยังไม่มีอีเมลของร้าน กดปุ่มเพิ่มอีเมลด้านบน (Gmail / Hotmail / Maily)' : 'ไม่พบอีเมลที่ตรงกับเงื่อนไข'}</div>}
          {filtered.map((r) => {
            const icon = BOX_ICON(r.box);
            const { acc } = r;
            return (
              <div key={r.box.id} className={`rounded-2xl p-3 space-y-2.5 border transition-all ${r.box.active ? 'bg-white border-gray-200/80' : 'bg-rose-50/50 border-rose-200/70'}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs flex-shrink-0 ${icon.cls}`}><i className={icon.ic} /></span>
                    <span className="text-xs font-bold text-gray-800 truncate" title={r.box.email}>{r.box.email}</span>
                    {overQuota(r.box) && <span title="เกินจำนวนเมลของแพ็กเกจ — ลูกค้าขอรหัสของอีเมลนี้ไม่ได้ (ซื้อเมลเพิ่ม หรือลบอีเมลอื่น)"
                      className="flex-shrink-0 text-[10px] font-extrabold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-lg">เกินแพ็กเกจ</span>}
                    {r.box.ms_status === 'broken' && (
                      <a href={`/api/manage/microsoft/connect?hint=${encodeURIComponent(r.box.email)}`} title="สิทธิ์ Microsoft หมดอายุ — กดเพื่อล็อกอินอีเมลนี้ใหม่"
                        className="flex-shrink-0 inline-flex items-center gap-1 text-[10px] font-extrabold text-white bg-rose-500 hover:bg-rose-600 px-2 py-0.5 rounded-lg">
                        <i className="fa-solid fa-plug-circle-exclamation" />เชื่อมใหม่
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <Switch on={r.box.active} onChange={(v) => setActive(r, v)} />
                    <InboxButton box={r.box} />
                    <button type="button" onClick={() => remove(r)} title="ลบอีเมลนี้" className="w-7 h-7 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg flex items-center justify-center transition-all"><i className="fa-regular fa-trash-can text-xs" /></button>
                  </div>
                </div>
                {/* แก้ App Password (Gmail / IMAP) */}
                <MailboxExtras box={r.box} toast={toast} />
                <div className="flex flex-wrap items-center gap-1.5">
                  {isMaily(r.box) && <button type="button" onClick={() => setMailyPin(r)} title="PIN 6 หลักของกล่องนี้ใน maily.space (ถ้ากล่องตั้ง PIN ไว้)"
                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg border ${r.box.has_pin ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}>
                    <i className="fa-solid fa-lock" /><span>{r.box.has_pin ? 'PIN Maily ✓' : 'ตั้ง PIN Maily'}</span>
                  </button>}
                  {agent && <button type="button" onClick={() => openPin({ email: r.box.email, acc })} title="สิ่งที่ลูกค้าต้องกรอกก่อนกดขอรหัส (รหัส 4 หลัก / ชื่อยูส / อีเมลตัวแทน)"
                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg border ${acc?.access_pin ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : acc && screens[acc.id] ? 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50' : 'bg-rose-500 text-white border-rose-500 hover:bg-rose-600'}`}>
                    <i className={`fa-solid ${accessTypeOf(acc?.access_type) === 'pin' ? 'fa-key' : accessTypeOf(acc?.access_type) === 'email' ? 'fa-at' : 'fa-user'}`} /><span className="max-w-[160px] truncate">{acc?.access_pin ? accessBadge(accessTypeOf(acc.access_type), acc.access_pin) : acc && screens[acc.id] ? 'ใช้รหัสแยกจอ' : 'ตั้งรหัสยืนยัน'}</span>
                  </button>}
                  {/* เปิด/ปิดรหัสของอีเมลนี้ (0048) — ปิด = ลูกค้ากรอกแค่อีเมลนี้ก็ค้นได้ */}
                  {agent && (
                    <button type="button" title={acc?.pin_off ? 'อีเมลนี้ลูกค้าไม่ต้องกรอกรหัส — กดเพื่อเปิดใช้รหัส' : 'กดเพื่อปิดรหัส (ลูกค้ากรอกแค่อีเมลนี้ก็ค้นหาได้)'}
                      onClick={async () => { const a = acc ?? (await ensureAcc(r.box.email)); if (a) await updateAcc(a, { pin_off: !a.pin_off }, a.pin_off ? 'เปิดรหัสแล้ว — อีเมลนี้ต้องกรอกรหัสก่อนค้นหา' : 'ปิดรหัสแล้ว — อีเมลนี้กรอกแค่อีเมลก็ค้นหาได้'); }}
                      className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg border ${acc?.pin_off ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}>
                      <i className={`fa-solid ${acc?.pin_off ? 'fa-lock-open' : 'fa-lock'}`} /><span>{acc?.pin_off ? 'ไม่ใช้รหัส' : 'ใช้รหัส'}</span>
                    </button>
                  )}
                  {/* หมวดแอป — ทุกแพ็กเกจ (เว็บปกติยังไม่มีแถวตั้งค่า → สร้างให้ตอนเลือก) */}
                  {(acc || !agent) && !mailLimit && (
                    <select value={acc?.app_id && appIds.has(acc.app_id) ? acc.app_id : ''}
                      onChange={async (e) => { const v = e.target.value || null; const a = acc ?? (await ensureAcc(r.box.email)); if (a) await updateAcc(a, { app_id: v }, 'ย้ายหมวดอีเมลเรียบร้อยแล้ว'); }}
                      title="หมวดแอปของอีเมลนี้ — ลูกค้าขอรหัสได้เฉพาะแอปนี้ (ทุกแอป = ไม่จำกัด)" className="text-[10px] font-bold px-2 py-1 rounded-lg border border-gray-200 bg-white text-gray-600 outline-none max-w-[140px]">
                      <option value="">ทุกแอป</option>
                      {apps.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  )}
                  {/* Netflix 4 / 6 หลัก — เฉพาะอีเมลหมวด Netflix (แพ็กเกจจำกัดเมลไม่มีหมวด → แสดงทุกอีเมล) · เขียว = เปิด แดง = ปิด · ยังไม่เคยตั้ง: 4 ปิด 6 เปิด */}
                  {(mailLimit || isNetflixApp(acc?.app_id)) && <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-lg border border-gray-200 bg-gray-50"
                    title="Netflix: 4 = ให้ลูกค้าเห็นรหัส 4 หลัก · 6 = ให้ลูกค้าเห็นรหัส 6 หลัก (เขียว=เปิด แดง=ปิด)">
                    <span className="text-red-600 font-black text-[9px]">NETFLIX</span>
                    {([['4', 'netflix_4digit'], ['6', 'netflix_6digit_allowed']] as const).map(([d, f]) => {
                      const on = acc ? acc[f] : f === 'netflix_6digit_allowed';
                      return (
                        <button key={d} type="button" onClick={() => toggleNf(r.box.email, acc, f, d)}
                          className={`w-6 h-5 rounded-md text-[10px] font-black text-white ${on ? 'bg-emerald-500' : 'bg-rose-500'}`}>{d}</button>
                      );
                    })}
                  </span>}
                  {/* แยกจอ / จำกัดจำนวนรหัส — ต้องตั้งรหัสหลักก่อน */}
                  {agent && (
                    <button type="button" aria-expanded={openScr === r.box.id}
                      onClick={async () => { if (!acc && !(await ensureAcc(r.box.email))) return; setOpenScr((o) => o === r.box.id ? null : r.box.id); }}
                      title="1 อีเมลหลายจอ: รหัสแยกให้แต่ละจอ + จำกัดจำนวนรหัสต่อคน"
                      className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg border ${acc && screens[acc.id] ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>
                      <i className="fa-solid fa-tv" /><span>{acc && screens[acc.id] ? `แยก ${screens[acc.id]} จอ` : 'แยกจอ / จำกัด'}</span>
                      <i className={`fa-solid fa-chevron-${openScr === r.box.id ? 'up' : 'down'} text-[8px]`} />
                    </button>
                  )}
                </div>
                {/* แยกจอได้เลย ไม่ต้องตั้งรหัสหลักก่อน (ยังไม่มีแถวอีเมล → สร้างให้ตอนกด) */}
                {openScr === r.box.id && acc && (
                  <ScreensPanel accountId={acc.id} type={accessTypeOf(acc.access_type)} onErr={toast}
                    onMainPin={(pin) => setAccs((l) => l.map((x) => x.id === acc.id ? { ...x, access_pin: pin } : x))}
                    onCount={(n) => setScreens((c) => (c[acc.id] === n ? c : { ...c, [acc.id]: n }))} />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {legacy.length > 0 && (
        <details className="main-card rounded-3xl border border-amber-200 p-5 md:p-6">
          <summary className="cursor-pointer text-xs font-bold text-amber-800 flex items-center gap-2">
            <i className="fa-solid fa-clock-rotate-left text-amber-500" />
            <span>อีเมลลูกค้าแบบเดิม {legacy.length} รายการ (ไม่ได้ผูกกับกล่องเมลร้าน — ยังใช้รหัส 4 หลักขอ OTP ได้)</span>
          </summary>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-4">
            {legacy.map((a) => (
              <div key={a.id} className="border border-gray-200/80 rounded-xl p-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-gray-700 truncate" title={a.email}>{a.email}</span>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button type="button" onClick={() => openPin({ email: a.email, acc: a })} className={`text-[10px] font-bold px-2 py-1 rounded-lg border ${a.access_pin ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-600 border-rose-200'}`}><i className="fa-solid fa-key mr-1" />{a.access_pin ? accessBadge(accessTypeOf(a.access_type), a.access_pin) : 'ไม่มีรหัส'}</button>
                  <button type="button" title="ลบ" onClick={async () => { if (!confirm(`ลบอีเมล "${a.email}"?`)) return; const res = await fetch(`/api/manage/account?id=${a.id}`, { method: 'DELETE' }); if (res.ok) { setAccs((l) => l.filter((x) => x.id !== a.id)); toast('ลบแล้ว'); } else toast('ลบไม่สำเร็จ'); }}
                    className="w-7 h-7 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg flex items-center justify-center"><i className="fa-regular fa-trash-can text-xs" /></button>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}

/** เลือกวิธียืนยันของอีเมล (รหัส 4 หลัก / ชื่อยูส / อีเมลตัวแทน) + ช่องกรอกค่า */
function AccessInput({ type, value, onType, onValue, onEnter, big = false }: {
  type: AccessType; value: string; onType: (t: AccessType) => void; onValue: (v: string) => void; onEnter?: () => void; big?: boolean;
}) {
  const ICON: Record<AccessType, string> = { pin: 'fa-key', username: 'fa-user', email: 'fa-at' };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-1 p-1 bg-gray-100 rounded-xl">
        {ACCESS_TYPES.map((t) => (
          <button key={t} type="button" onClick={() => { if (t !== type) { onType(t); onValue(t === 'pin' ? randomPin() : ''); } }}
            className={`py-1.5 rounded-lg text-[11px] font-bold transition-all ${type === t ? 'bg-white text-purple-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
            <i className={`fa-solid ${ICON[t]} mr-1`} />{ACCESS_LABEL[t]}
          </button>
        ))}
      </div>
      {type === 'pin' ? (
        <div className="flex items-center gap-2">
          <input value={value} inputMode="numeric" maxLength={4} placeholder="••••" autoComplete="off"
            onChange={(e) => onValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
            onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }}
            className={`flex-1 min-w-0 rounded-xl border border-gray-200 font-mono text-center focus:ring-2 focus:ring-purple-600 outline-none ${big ? 'px-4 py-3 text-2xl tracking-[0.5em]' : 'px-3 py-2 text-sm tracking-[0.3em]'}`} />
          <button type="button" onClick={() => onValue(randomPin())} className="px-3 py-2 text-[11px] font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-xl flex-shrink-0">สุ่ม</button>
        </div>
      ) : (
        <input value={value} type={type === 'email' ? 'email' : 'text'} maxLength={type === 'email' ? 120 : 40} autoComplete="off"
          placeholder={type === 'email' ? 'อีเมลของตัวแทน เช่น agent01@gmail.com' : 'ชื่อยูสของตัวแทน เช่น agent01'}
          onChange={(e) => onValue(e.target.value.replace(/\s/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }}
          className={`w-full rounded-xl border border-gray-200 focus:ring-2 focus:ring-purple-600 outline-none ${big ? 'px-4 py-3 text-sm' : 'px-3 py-2 text-xs'}`} />
      )}
      <p className="text-[10px] text-gray-400">{type === 'pin' ? 'ลูกค้ากรอกอีเมลร้าน + รหัส 4 หลักนี้' : `ลูกค้ากรอกอีเมลร้าน + ${ACCESS_LABEL[type]}นี้ (ไม่สนตัวพิมพ์เล็ก-ใหญ่)`}</p>
    </div>
  );
}

function PinModal({ target, onClose, onSaved, onErr }: { target: PinTarget; onClose: () => void; onSaved: (a: MAcc) => void; onErr: (t: string) => void }) {
  const { email, acc } = target;
  const [type, setType] = useState<AccessType>(accessTypeOf(acc?.access_type));
  const [pin, setPin] = useState(acc?.access_pin ?? '');
  const [busy, setBusy] = useState(false);
  async function save(clear = false) {
    const v = clear ? '' : normalizeAccess(type, pin);
    const bad = clear ? null : (v ? accessProblem(type, v) : `กรุณากรอก${ACCESS_LABEL[type]}`);
    if (bad) { onErr(bad); return; }
    if (clear && !confirm('ลบรหัสยืนยันของอีเมลนี้? ลูกค้าจะขอรหัสไม่ได้จนกว่าจะตั้งใหม่')) return;
    setBusy(true);
    let item: MAcc | undefined; let error: string | undefined;
    const body = clear ? { access_pin: '' } : { access_pin: v, access_type: type };
    if (acc) ({ item, error } = await patchAcc(acc.id, body));
    else {
      const r = await fetch('/api/manage/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) item = j.item as MAcc; else error = j.error ?? 'บันทึกไม่สำเร็จ';
    }
    setBusy(false);
    if (error || !item) { onErr(error ?? 'บันทึกไม่สำเร็จ'); return; }
    onSaved(item); onClose();
  }
  return (
    <Modal title="ลูกค้ายืนยันด้วยอะไร" icon="fa-solid fa-key" onClose={onClose}>
      <p className="text-xs text-gray-500 text-center -mt-2 break-all">{email}</p>
      <AccessInput type={type} value={pin} onType={setType} onValue={setPin} onEnter={() => save()} big />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {acc?.access_pin && <button type="button" disabled={busy} onClick={() => save(true)} className="px-3 py-2 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-xl">ลบรหัส</button>}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl">ยกเลิก</button>
          <button type="button" disabled={busy} onClick={() => save()} className="px-5 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-sm">{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- นำเข้าข้อมูลจากเว็บเก่า ---------- */
function ImportCard({ toast, router }: { toast: (t: string) => void; router: ReturnType<typeof useRouter> }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  async function run() {
    if (!file) { toast('กรุณาเลือกไฟล์ .sql หรือ .json'); return; }
    if (!confirm('นำเข้าข้อมูลจากไฟล์นี้? (อีเมลลูกค้าที่ซ้ำจะถูกอัปเดตตามไฟล์)')) return;
    setBusy(true);
    const fd = new FormData(); fd.append('file', file);
    const r = await fetch('/api/manage/import', { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) { toast(j.error ?? 'นำเข้าไม่สำเร็จ'); return; }
    toast(j.message ?? 'นำเข้าเรียบร้อย'); setFile(null); if (ref.current) ref.current.value = '';
    router.refresh();
  }
  return (
    <div className="main-card rounded-3xl border border-gray-100 p-5 md:p-7 space-y-4">
      <div className="border-b border-gray-100 pb-3 flex items-center gap-2 text-sm font-extrabold text-gray-900"><i className="fa-solid fa-file-import text-purple-600" /><span>นำเข้าข้อมูลจากเว็บเก่า (Hostinger)</span></div>
      <p className="text-[11px] text-gray-500 leading-relaxed">
        phpMyAdmin บน Hostinger → เลือกฐานข้อมูล → แท็บ <b>Export</b> → Format <b>SQL</b> → กด Export จะได้ไฟล์ <code>.sql</code> แล้วอัปโหลดที่นี่ (หรือใช้ไฟล์ <code>config.json</code> แบบเก่าก็ได้)<br />
        <span className="text-rose-500 font-semibold">ชื่อร้าน/โลโก้/รหัสแอดมินปัจจุบันจะไม่ถูกเปลี่ยน · อีเมลที่นำเข้าแล้วยังไม่มีรหัส 4 หลัก ต้องไปตั้งรหัสในแท็บอีเมลก่อน ลูกค้าถึงจะขอรหัสได้</span>
      </p>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <input ref={ref} type="file" accept=".sql,.json,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="flex-1 text-xs text-gray-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-purple-50 file:text-purple-700 hover:file:bg-purple-100 cursor-pointer" />
        <button type="button" disabled={busy} onClick={run} className="bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-sm flex items-center justify-center gap-1.5"><i className="fa-solid fa-upload" /><span>{busy ? 'กำลังนำเข้า…' : 'นำเข้าข้อมูล'}</span></button>
      </div>
    </div>
  );
}

/* ---------- TAB 2: Apps ---------- */
function AppsTab({ list, setList, toast, openEdit, guides, openGuide, filters, openFilter }: { list: MApp[]; setList: React.Dispatch<React.SetStateAction<MApp[]>>; toast: (t: string) => void; openEdit: (a: MApp | 'new') => void;
  guides: Guides | null; openGuide: (a: MApp) => void; // null = แพ็กเกจจำกัดเมล (แก้หน้าร้านไม่ได้)
  filters: FilterState | null; openFilter: (a: MApp) => void;
}) {
  // ปุ่มบนการ์ดแอป: ไอคอน + ข้อความบรรทัดเดียว กว้างเท่ากัน (เดิมข้อความตัดหลายบรรทัด)
  const appBtn = 'inline-flex items-center justify-center gap-1.5 whitespace-nowrap min-w-0 h-8 px-2 rounded-lg border text-[11px] font-bold transition-colors';
  return (
    <div className="main-card rounded-3xl border border-gray-100 p-5 md:p-7 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2"><span className="text-purple-600 text-lg"><i className="fa-solid fa-mobile-screen-button" /></span><h2 className="text-base font-extrabold text-gray-900">จัดการแอปพลิเคชัน (OTP Apps)</h2></div>
          <p className="text-xs text-gray-400">เพิ่ม/แก้ไข/ลบแอปที่จะปรากฏให้ผู้ใช้เลือกในหน้าหลัก</p>
        </div>
        <button onClick={() => openEdit('new')} className="bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-sm transition-all flex items-center gap-1.5 active:scale-[0.98] self-start sm:self-auto"><i className="fa-solid fa-plus" /><span>เพิ่มแอปพลิเคชัน</span></button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {list.length === 0 && <div className="col-span-full text-center py-10 text-gray-400 text-xs font-medium">ยังไม่มีแอปพลิเคชัน กดปุ่ม "+ เพิ่มแอปพลิเคชัน" เพื่อเพิ่ม</div>}
        {list.map((a) => (
          <div key={a.id} className="border rounded-2xl p-4 flex flex-col justify-between gap-4 transition-all hover:shadow-md" style={{ backgroundColor: HEX.test(a.bg_color) || a.bg_color === 'transparent' ? a.bg_color : '#FFFFFF', borderColor: HEX.test(a.border_color) || a.border_color === 'transparent' ? a.border_color : '#E5E7EB' }}>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-white rounded-xl shadow-sm border border-gray-100 flex items-center justify-center overflow-hidden p-1 flex-shrink-0">
                {a.logo_path /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={a.logo_path} alt="" className="w-full h-full object-contain" /> : <i className="fa-solid fa-cube text-gray-400 text-xl" />}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-gray-900 truncate">{a.name}</h3>
                <p className="text-[10px] text-gray-500 font-mono">Code: {a.code || '-'}</p>
                {(() => { const f = filters && findFilter(filters, filters.apps[a.id]); return f
                  ? <p className="text-[9px] text-emerald-700 font-bold truncate" title={f.desc}><i className="fa-solid fa-filter mr-0.5" />ตัวกรอง: {f.name}</p>
                  : <p className="text-[9px] text-gray-400 truncate">Keywords: {a.keywords || '-'}</p>; })()}
              </div>
            </div>
            <div className="pt-3 border-t border-black/5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1 whitespace-nowrap text-[10px] font-bold px-2 py-0.5 rounded-full ${a.active ? 'text-emerald-600 bg-emerald-100/60' : 'text-rose-600 bg-rose-100/60'}`}><i className={`fa-solid fa-circle text-[6px]`} />{a.active ? 'เปิดใช้งาน' : 'ปิดอยู่'}</span>
                <button onClick={async () => { if (!confirm(`ลบแอป "${a.name}"?`)) return; const r = await fetch(`/api/manage/app?id=${a.id}`, { method: 'DELETE' }); if (r.ok) { setList((l) => l.filter((x) => x.id !== a.id)); toast('ลบแล้ว'); } else toast('ลบไม่สำเร็จ'); }}
                  title="ลบแอป" aria-label={`ลบแอป ${a.name}`} className="w-7 h-7 flex items-center justify-center text-xs text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"><i className="fa-regular fa-trash-can" /></button>
              </div>
              <div className={`grid gap-1.5 ${guides || filters ? (guides && filters ? 'grid-cols-3' : 'grid-cols-2') : 'grid-cols-1'}`}>
                {guides && <button onClick={() => openGuide(a)} title="หน้าแยกปัญหา: ลูกค้าเลือกปัญหาที่เจอ + อ่านวิธีแก้ ก่อนค้นหารหัส"
                  className={`${appBtn} ${guides[a.id]?.on ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-gray-600 bg-white border-gray-200 hover:bg-gray-50'}`}><i className="fa-solid fa-list-check" /><span>แยกปัญหา</span></button>}
                {filters && <button onClick={() => openFilter(a)} title="ตัวกรองอีเมล: เลือกว่าลูกค้าเห็นเมลแบบไหน (เช่น เฉพาะรหัสเข้าสู่ระบบ)"
                  className={`${appBtn} ${filters.apps[a.id] ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-gray-600 bg-white border-gray-200 hover:bg-gray-50'}`}><i className="fa-solid fa-filter" /><span>ตัวกรอง</span></button>}
                <button onClick={() => openEdit(a)} className={`${appBtn} text-gray-600 hover:text-purple-700 bg-white hover:bg-gray-50 border-gray-200`}><i className="fa-solid fa-pen-to-square" /><span>แก้ไข</span></button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- TAB 3: API + settings + security ---------- */
/* ---------- แจ้งเตือน Discord ของร้าน (Webhook ในเซิร์ฟเวอร์ของร้านเอง) ---------- */
function DiscordNotifyCard({ initial, toast }: { initial: string; toast: (t: string) => void }) {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [saved, setSaved] = useState(!!initial);
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(false);

  async function save() {
    if (!url.trim()) { toast('วางลิงก์ Webhook ก่อน'); return; }
    setBusy(true);
    const r = await fetch('/api/manage/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ discord: url.trim() }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) { toast(j.error ?? 'บันทึกไม่สำเร็จ'); return; }
    setUrl(''); setSaved(true); router.refresh();
    toast('เชื่อมต่อแล้ว — ส่งข้อความทดสอบเข้าห้อง Discord ของคุณแล้ว');
  }
  async function remove() {
    if (!confirm('ยกเลิกแจ้งเตือน Discord?')) return;
    setBusy(true);
    const r = await fetch('/api/manage/notify', { method: 'DELETE' }); setBusy(false);
    if (!r.ok) { toast('ลบไม่สำเร็จ'); return; }
    setSaved(false); router.refresh(); toast('ยกเลิกแจ้งเตือน Discord แล้ว');
  }

  return (
    <div className="main-card rounded-3xl border border-gray-100 p-5 md:p-7 space-y-5">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2"><span className="text-indigo-500 text-lg"><i className="fa-brands fa-discord" /></span><h2 className="text-base font-extrabold text-gray-900">แจ้งเตือน Discord ของร้าน</h2></div>
          <p className="text-xs text-gray-400">รับแจ้งเตือนในเซิร์ฟเวอร์ Discord ของคุณเองทุกครั้งที่ลูกค้าขอรหัส OTP</p>
        </div>
        <span className={`flex-shrink-0 text-[10px] font-bold px-2 py-1 rounded-lg ${saved ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{saved ? 'เชื่อมต่อแล้ว' : 'ยังไม่เชื่อมต่อ'}</span>
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-gray-600 pl-1">ลิงก์ Webhook {saved && '(วางลิงก์ใหม่เพื่อเปลี่ยนห้อง)'}</label>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/..." autoComplete="off" className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-mono focus:ring-2 focus:ring-purple-600 outline-none" />
      </div>
      <button type="button" onClick={() => setGuide((g) => !g)} className="text-[11px] font-extrabold text-indigo-600 hover:underline"><i className="fa-solid fa-book-open mr-1" />{guide ? 'ซ่อนวิธีสร้างห้อง + Webhook' : 'ดูวิธีสร้างห้อง + Webhook แบบละเอียด (มีรูป)'}</button>
      {guide && <DiscordGuide />}
      <div className="flex flex-col sm:flex-row gap-2">
        <button type="button" disabled={busy} onClick={save} className="flex-1 bg-indigo-500 hover:bg-indigo-600 disabled:opacity-60 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-sm flex items-center justify-center gap-1.5"><i className="fa-brands fa-discord" /><span>{busy ? 'กำลังเชื่อมต่อ…' : 'บันทึก + ส่งข้อความทดสอบ'}</span></button>
        {saved && <button type="button" disabled={busy} onClick={remove} className="bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 font-bold text-xs px-4 py-2.5 rounded-xl">ยกเลิกแจ้งเตือน</button>}
      </div>
      <p className="text-[10px] text-gray-400"><i className="fa-solid fa-lock mr-1" />แจ้งเฉพาะว่ามีการขอรหัส (แอป / อีเมล / พบหรือไม่) — ไม่ส่งตัวรหัส OTP ออกไป</p>
    </div>
  );
}

function ApiTab({ tenant, limited, apiList, setApiList, toast, upload, openApi, router }: {
  tenant: MTenant; limited: boolean; apiList: MApi[]; setApiList: React.Dispatch<React.SetStateAction<MApi[]>>;
  toast: (t: string) => void; upload: (k: 'logo' | 'bg' | 'bg_wide' | 'app', f: File, id?: string) => Promise<string | null>; openApi: (i: MApi | 'new') => void; router: ReturnType<typeof useRouter>;
}) {
  const [shopName, setShopName] = useState(tenant.shop_name);
  const [color, setColor] = useState(HEX.test(tenant.theme_color) ? tenant.theme_color : '#7E22CE');
  const [bgType, setBgType] = useState<'color' | 'image'>(tenant.bg_type === 'image' ? 'image' : 'color');
  const [bgColor, setBgColor] = useState(tenant.bg_type === 'color' && HEX.test(tenant.bg_value) ? tenant.bg_value : '#ffffff');
  const [bgImage, setBgImage] = useState(tenant.bg_type === 'image' ? tenant.bg_value : '');
  const [logo, setLogo] = useState(tenant.logo_path);
  const [newU, setNewU] = useState('');
  const [newP, setNewP] = useState('');
  const [texts, setTexts] = useState<ShopTexts>(tenant.texts ?? {});
  const [busy, setBusy] = useState(false);
  const logoRef = useRef<HTMLInputElement>(null);
  const bgRef = useRef<HTMLInputElement>(null);
  const bgWideRef = useRef<HTMLInputElement>(null);

  async function saveAll(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const r = await fetch('/api/manage/save', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shop_name: shopName, theme_color: color, bg_type: bgType, bg_value: bgType === 'image' ? bgImage : bgColor, texts, new_username: newU || undefined, new_password: newP || undefined }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) { toast(j.error ?? 'บันทึกไม่สำเร็จ'); return; }
    setNewU(''); setNewP(''); toast('บันทึกการตั้งค่าเรียบร้อยแล้ว'); router.refresh();
  }

  return (
    <form onSubmit={saveAll} className="space-y-5">
      {/* API Keys */}
      <div className="main-card rounded-3xl border border-gray-100 p-5 md:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2"><span className="text-purple-600 text-lg"><i className="fa-solid fa-key" /></span><h2 className="text-base font-extrabold text-gray-900">ตั้งค่า API Keys (OTP Providers)</h2></div>
            <p className="text-xs text-gray-400">มี API ของ Maily.space หรือผู้ให้บริการอื่นอยู่แล้ว? ใส่ Token ของร้านไว้ที่นี่</p>
          </div>
          <button type="button" onClick={() => openApi('new')} className="bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-sm transition-all flex items-center gap-1.5 active:scale-[0.98] self-start sm:self-auto"><i className="fa-solid fa-plus" /><span>เพิ่ม API</span></button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {apiList.length === 0 && <div className="col-span-full text-center py-8 text-gray-400 text-xs font-medium">ยังไม่มีรายการ API Key กดปุ่ม "+ เพิ่ม API"</div>}
          {apiList.map((it) => (
            <div key={it.id} className="bg-purple-50/40 border border-purple-200/60 rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 hover:border-purple-300 transition-all">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 sm:w-11 sm:h-11 bg-purple-100 border border-purple-200 text-purple-700 rounded-xl flex items-center justify-center text-base sm:text-lg flex-shrink-0"><i className="fa-solid fa-key" /></div>
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-xs sm:text-sm font-extrabold text-gray-900 truncate" title={it.name}>{it.name}</h3>
                  <p className="text-[10px] text-gray-500 font-mono truncate" title="ซ่อนไว้เพื่อความปลอดภัย กดแก้ไขเพื่อเปลี่ยน">{it.token}</p>
                  <span className="inline-flex items-center gap-1 bg-purple-100 text-purple-700 text-[9px] font-bold px-2 py-0.5 rounded-md">{(it.type || 'maily').toUpperCase()}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button type="button" onClick={() => openApi(it)} className="px-2.5 py-1 text-xs font-semibold text-purple-700 bg-purple-100/60 hover:bg-purple-200/60 rounded-lg flex items-center gap-1"><i className="fa-solid fa-pen-to-square text-xs" /><span>แก้ไข</span></button>
                <button type="button" onClick={async () => { if (!confirm(`ลบ API Key "${it.name}"?`)) return; const r = await fetch(`/api/manage/apikey?id=${it.id}`, { method: 'DELETE' }); if (r.ok) { setApiList((l) => l.filter((x) => x.id !== it.id)); toast('ลบแล้ว'); } else toast('ลบไม่สำเร็จ'); }}
                  className="w-7 h-7 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg flex items-center justify-center"><i className="fa-regular fa-trash-can text-sm" /></button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Shop logo / name / background */}
      <div className="main-card rounded-3xl border border-gray-100 p-5 md:p-7 space-y-6">
        <div className="border-b border-gray-100 pb-3 flex items-center gap-2 text-sm font-extrabold text-gray-900"><i className="fa-solid fa-sliders text-purple-600" /><span>ตั้งค่าโลโก้ร้านและชื่อร้านค้า</span></div>
        <div className="flex items-center gap-4 bg-gray-50/60 p-4 rounded-2xl border border-gray-100">
          {logo /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={logo} alt="" className="w-16 h-16 rounded-full object-cover border-2 border-white shadow-sm flex-shrink-0" /> : <div className="w-16 h-16 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center font-extrabold border-2 border-white shadow-sm flex-shrink-0">{shopName.slice(0, 1)}</div>}
          <div className="flex-1 space-y-1.5">
            <p className="text-xs font-bold text-gray-800">เปลี่ยนรูปโลโก้ร้านค้า</p>
            <button type="button" onClick={() => logoRef.current?.click()} className="inline-flex items-center gap-1.5 bg-white hover:bg-gray-100 text-gray-700 font-bold text-xs px-3 py-1.5 rounded-xl border border-gray-200 cursor-pointer"><i className="fa-solid fa-cloud-arrow-up" /><span>เลือกไฟล์รูปภาพ</span></button>
            <input ref={logoRef} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const u = await upload('logo', f); if (u) { setLogo(u); toast('เปลี่ยนโลโก้แล้ว'); } e.target.value = ''; }} />
          </div>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-600 pl-1">ชื่อร้านค้า (Shop Name)</label>
          <input value={shopName} onChange={(e) => setShopName(e.target.value)} required placeholder="ชื่อร้านค้า" className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold focus:ring-2 focus:ring-purple-600 outline-none" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-gray-600 pl-1">สีปุ่ม / ไฮไลต์</label>
            <div className="flex items-center gap-2"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="w-11 h-9 p-0.5 rounded-xl border border-gray-200 cursor-pointer" /><input value={color} onChange={(e) => setColor(e.target.value)} className="flex-1 px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono outline-none" /></div>
          </div>
          {!limited && <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-600 pl-1">พื้นหลังเว็บ</label>
            <div className="inline-flex rounded-xl border border-gray-200 overflow-hidden">
              <button type="button" onClick={() => setBgType('color')} className={`px-4 py-2 text-xs font-bold ${bgType === 'color' ? 'bg-purple-600 text-white' : 'bg-white text-gray-600'}`}>สีพื้น</button>
              <button type="button" onClick={() => setBgType('image')} className={`px-4 py-2 text-xs font-bold ${bgType === 'image' ? 'bg-purple-600 text-white' : 'bg-white text-gray-600'}`}>รูปภาพ</button>
            </div>
          </div>}
        </div>
        {!limited && (
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-600 pl-1">สีตัวหนังสือหน้าร้าน <span className="font-normal text-gray-400">(ชื่อร้าน · หัวข้อ · ชื่อแอป)</span></label>
            <div className="flex flex-wrap items-center gap-2">
              {([['', 'ตามพื้นหลัง'], ['#ffffff', 'ขาว'], ['#111827', 'ดำ']] as const).map(([v, l]) => (
                <button key={l} type="button" onClick={() => setTexts((t) => ({ ...t, text_color: v || undefined }))}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold ${(texts.text_color ?? '') === v ? 'border-purple-500 bg-purple-50 text-purple-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}>
                  {v && <span className="w-3.5 h-3.5 rounded-full border border-gray-300" style={{ background: v }} />}{l}
                </button>
              ))}
              <label className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-xl border text-xs font-bold cursor-pointer ${texts.text_color && !['#ffffff', '#111827'].includes(texts.text_color) ? 'border-purple-500 bg-purple-50 text-purple-700' : 'border-gray-200 bg-white text-gray-600'}`}>
                <input type="color" value={texts.text_color ?? '#ffffff'} onChange={(e) => setTexts((t) => ({ ...t, text_color: e.target.value.toLowerCase() }))} className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer" />เลือกสีเอง
              </label>
              <span className="px-3 py-1.5 rounded-xl text-xs font-extrabold" style={{ background: bgType === 'color' ? bgColor : '#334155', color: texts.text_color || (bgType === 'color' ? '#111827' : '#fff') }}>ตัวอย่าง {shopName || 'ชื่อร้าน'}</span>
            </div>
            <p className="text-[10px] text-gray-400 pl-1">ใช้รูปพื้นหลังสีเข้ม แนะนำสีขาว · ระบบใส่เงาให้ตัวหนังสืออ่านออกบนรูป · กด &quot;บันทึกการตั้งค่าทั้งหมด&quot;</p>
          </div>
        )}
        {limited ? (
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5"><i className="fa-solid fa-lock mr-1.5" />แพ็กเกจจำกัดเมลใช้พื้นหลังและข้อความหน้าร้านแบบมาตรฐาน — อัปเกรดเป็นแพ็กเกจไม่จำกัดที่เว็บ SysRent เพื่อปรับแต่งได้</p>
        ) : bgType === 'color' ? (
          <div className="flex items-center gap-2"><input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="w-11 h-9 p-0.5 rounded-xl border border-gray-200 cursor-pointer" /><input value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="flex-1 px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono outline-none" /></div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                { kind: 'bg' as const, label: 'รูปแนวตั้ง (มือถือ)', size: '1080 × 1920 px', box: 'w-12 h-20', url: bgImages(bgImage).tall, ref: bgRef },
                { kind: 'bg_wide' as const, label: 'รูปแนวนอน (คอม / หมุนจอ)', size: '1920 × 1080 px', box: 'w-20 h-12', url: bgImages(bgImage).wide, ref: bgWideRef },
              ]).map((b) => (
                <div key={b.kind} className="flex items-center gap-3 bg-gray-50/60 p-3 rounded-2xl border border-gray-100">
                  {b.url /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={b.url} alt="" className={`${b.box} rounded-lg object-cover border border-gray-200 flex-shrink-0`} /> : <div className={`${b.box} rounded-lg bg-gray-100 flex items-center justify-center text-gray-400 text-[10px] flex-shrink-0`}>รูป</div>}
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-bold text-gray-800">{b.label}</p>
                    <p className="text-[10px] text-gray-400">แนะนำ {b.size}{b.kind === 'bg_wide' ? ' · ไม่ใส่ = ใช้รูปแนวตั้ง' : ''}</p>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => b.ref.current?.click()} className="inline-flex items-center gap-1.5 bg-white hover:bg-gray-100 text-gray-700 font-bold text-[11px] px-2.5 py-1 rounded-lg border border-gray-200"><i className="fa-solid fa-cloud-arrow-up" /><span>{b.url ? 'เปลี่ยน' : 'อัปโหลด'}</span></button>
                      {b.kind === 'bg_wide' && b.url && <button type="button" onClick={() => setBgImage(joinBgImages(bgImages(bgImage).tall, ''))} className="text-[11px] font-bold text-rose-500 hover:underline">เอาออก</button>}
                    </div>
                  </div>
                  <input ref={b.ref} type="file" accept="image/*" hidden onChange={async (e) => {
                    const f = e.target.files?.[0]; if (!f) return; e.target.value = '';
                    const u = await upload(b.kind, f); if (!u) return;
                    const cur = bgImages(bgImage);
                    setBgImage(b.kind === 'bg' ? joinBgImages(u, cur.wide) : joinBgImages(cur.tall || u, u));
                    toast(`เปลี่ยน${b.label}แล้ว`);
                  }} />
                </div>
              ))}
            </div>
            <p className="text-[10px] text-gray-400 leading-relaxed"><i className="fa-solid fa-circle-info mr-1" />รูปจะขยายเต็มจอและตัดส่วนเกินอัตโนมัติ · ตรงกลางจอมีกล่องเมนูบังอยู่ ส่วนสำคัญของรูปควรอยู่ขอบบน/ล่าง · ไฟล์ JPG/PNG/WEBP ไม่เกิน 8 MB (ระบบย่อให้อัตโนมัติ) · กด &quot;บันทึกการตั้งค่าทั้งหมด&quot; หลังเอารูปแนวนอนออก</p>
          </div>
        )}
      </div>

      {/* Shop page texts */}
      {!limited && <div className="main-card rounded-3xl border border-gray-100 p-5 md:p-7 space-y-5">
        <div className="border-b border-gray-100 pb-3 space-y-1">
          <div className="flex items-center gap-2 text-sm font-extrabold text-gray-900"><i className="fa-solid fa-font text-purple-600" /><span>ข้อความบนหน้าร้าน</span></div>
          <p className="text-[11px] text-gray-400">แก้คำที่ลูกค้าเห็นได้เอง · เว้นว่าง = ใช้ข้อความเดิม (ตัวอย่างสีเทาในช่อง)</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {SHOP_TEXTS.map((f) => (
            <div key={f.key} className="space-y-1.5">
              <label className="text-xs font-bold text-gray-600 pl-1">{f.label}</label>
              <input value={texts[f.key] ?? ''} maxLength={TEXT_MAX} onChange={(e) => setTexts((x) => ({ ...x, [f.key]: e.target.value }))}
                placeholder={f.def || 'ข้อความตามแพ็กเกจ (ค่าเดิม)'} className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none" />
            </div>
          ))}
        </div>
      </div>}

      {/* Security */}
      <div className="main-card rounded-3xl border border-gray-100 p-5 md:p-7 space-y-6">
        <div className="border-b border-gray-100 pb-3 flex items-center gap-2 text-sm font-extrabold text-gray-900"><i className="fa-solid fa-shield-halved text-purple-600" /><span>เปลี่ยนบัญชีความปลอดภัยผู้ดูแลระบบ</span></div>
        <p className="text-[11px] text-gray-400 -mt-3">ผู้ดูแลปัจจุบัน: <span className="font-bold text-gray-600">{tenant.admin_username || 'admin'}</span></p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5"><label className="text-xs font-bold text-gray-600 pl-1">Username ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)</label><input value={newU} onChange={(e) => setNewU(e.target.value)} placeholder="Username ใหม่" className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none" /></div>
          <div className="space-y-1.5"><label className="text-xs font-bold text-gray-600 pl-1">Password ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)</label><input type="password" value={newP} onChange={(e) => setNewP(e.target.value)} placeholder="Password ใหม่" className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none" /></div>
        </div>
      </div>

      <button type="submit" disabled={busy} className="w-full bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold py-3.5 px-6 rounded-2xl transition-all shadow-md active:scale-[0.98] text-sm flex items-center justify-center gap-2"><i className="fa-solid fa-floppy-disk" /><span>{busy ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่าทั้งหมด'}</span></button>
    </form>
  );
}

/* ---------- Switch (peer-style) ---------- */
function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="relative inline-flex items-center" aria-label="toggle">
      <span className={`toggle-track w-9 h-5 rounded-full block ${on ? 'bg-emerald-500' : 'bg-gray-200'}`} />
      <span className={`absolute top-[2px] bg-white border border-gray-300 rounded-full h-4 w-4 transition-all ${on ? 'left-[2px] translate-x-full' : 'left-[2px]'}`} />
    </button>
  );
}

/* ---------- Modal shell ---------- */
/** ช่องเลือกสีการ์ดแอป: สีเต็มช่อง (ไม่มีกรอบขาว) · ✕ = เอาสีออก (transparent) · + เพิ่มสี = ใส่กลับ */
function ColorPick({ label, value, onChange, fallback }: { label: string; value: string; onChange: (v: string) => void; fallback: string }) {
  const none = value === 'transparent';
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-bold text-gray-700">{label}</label>
      {none ? (
        <button type="button" onClick={() => onChange(fallback)}
          className="w-full h-9 rounded-xl border-2 border-dashed border-gray-300 text-[11px] font-bold text-gray-500 hover:border-purple-400 hover:text-purple-600">
          <i className="fa-solid fa-plus mr-1" />เพิ่มสี
        </button>
      ) : (
        <div className="relative">
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}
            className="block w-full h-9 p-0 border-0 rounded-xl cursor-pointer appearance-none bg-transparent overflow-hidden [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-xl [&::-moz-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-xl" />
          <button type="button" onClick={() => onChange('transparent')} title="เอาสีออก (ไม่มีสี)" aria-label={`เอา${label}ออก`}
            className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-white border border-gray-200 shadow text-gray-500 hover:text-rose-600 text-[10px] flex items-center justify-center">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
      )}
    </div>
  );
}

function Modal({ title, icon, onClose, children }: { title: string; icon: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="adm-modal fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" style={{ backdropFilter: 'blur(2px)' }}>
      <div className="bg-white w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl shadow-xl border border-gray-100 p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <h3 className="text-base font-extrabold text-gray-900 flex items-center gap-2"><i className={`${icon} text-purple-600`} /><span>{title}</span></h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 w-8 h-8 rounded-full flex items-center justify-center"><i className="fa-solid fa-xmark" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function EmailModal({ agent, kind, apps, onClose, onAdded, onErr, onGuide }: { agent: boolean; kind: AddKind; apps: MApp[]; onClose: () => void; onAdded: (b: MBox, a: MAcc | null, now?: string) => void; onErr: (t: string) => void; onGuide: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState(randomPin);
  const [pinType, setPinType] = useState<AccessType>('pin');
  const [appId, setAppId] = useState('');
  const [mailyPin, setMailyPin] = useState('');
  const [totpKey, setTotpKey] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const maily = kind === 'maily';
    const totp = kind === 'totp';
    if (totp && !totpKey.trim()) { onErr('วางคีย์รหัส 2 ชั้นของบัญชีนี้ก่อนค่ะ'); return; }
    if (maily && mailyPin && mailyPin.length !== 6) { onErr('PIN กล่อง Maily ต้องเป็นตัวเลข 6 หลักค่ะ'); return; }
    if (!email.trim() || (!maily && !totp && password.trim().length < 4)) { onErr(maily || totp ? 'กรอกอีเมล' : 'กรอกอีเมลและ App Password'); return; }
    const access = normalizeAccess(pinType, pin);
    if (agent) { const bad = access ? accessProblem(pinType, access) : `กรุณากรอก${ACCESS_LABEL[pinType]}ให้ลูกค้า`; if (bad) { onErr(bad); return; } }
    setBusy(true);
    const r = await fetch('/api/manage/mailbox', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, provider: kind, password: maily || totp ? undefined : password, ...(maily && mailyPin ? { maily_pin: mailyPin } : {}), ...(totp ? { totp: totpKey } : {}), ...(agent ? { access_pin: access, access_type: pinType } : {}), app_id: appId || null }) }).catch(() => null);
    if (!r) { setBusy(false); onErr('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่'); return; }
    const j = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) { onErr(j.error ?? 'บันทึกไม่สำเร็จ'); return; }
    onAdded(j.box as MBox, (j.account as MAcc | null) ?? null, typeof j.now === 'string' ? j.now : undefined); onClose();
  }
  return (
    <Modal title={kind === 'maily' ? 'เพิ่มอีเมล Maily.space' : kind === 'totp' ? 'เพิ่มบัญชีรหัส 2 ชั้น (Authenticator)' : 'เพิ่มอีเมล Gmail'}
      icon={kind === 'maily' ? 'fa-solid fa-inbox' : kind === 'totp' ? 'fa-solid fa-shield-halved' : 'fa-brands fa-google'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-700">ที่อยู่อีเมล (Email Address)</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus placeholder={kind === 'maily' ? 'เช่น shop01@lico.moe' : kind === 'totp' ? 'อีเมลที่ใช้ล็อกอินแอป เช่น example@gmail.com' : 'เช่น example@gmail.com'} className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none" />
          {kind === 'maily' && <p className="text-[10px] text-gray-400">* ใช้ได้กับ @lico.moe, @rdcw.plus, @gooddaymail.com · ระบบอ่านด้วย Token ของ Maily ที่ใส่ในหน้า ตั้งค่า API</p>}
        </div>
        {kind === 'maily' && <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-700">PIN กล่อง Maily (6 หลัก) <span className="text-gray-400 font-medium">— ถ้าตั้งไว้ใน maily.space</span></label>
          <input type="password" value={mailyPin} inputMode="numeric" maxLength={6} autoComplete="new-password" onChange={(e) => setMailyPin(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="เช่น 123456" className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-mono tracking-[0.3em] focus:ring-2 focus:ring-purple-600 outline-none" />
          <p className="text-[10px] text-gray-400">* กล่องที่ตั้ง PIN ไว้ต้องใส่ ไม่งั้น Maily จะไม่ให้อ่านเมล · ใส่ PIN แล้วไม่ต้องมี Token ก็อ่านได้ · เก็บแบบเข้ารหัส</p>
        </div>}
        {kind === 'totp' && <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-700">คีย์รหัส 2 ชั้น (Secret key)</label>
          <textarea value={totpKey} onChange={(e) => setTotpKey(e.target.value)} rows={2} spellCheck={false} autoComplete="off"
            placeholder="เช่น JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP หรือ otpauth://totp/..."
            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-mono focus:ring-2 focus:ring-emerald-600 outline-none resize-none" />
          <p className="text-[10px] text-gray-400">* คีย์ที่ต้นทางให้มาพร้อมบัญชี (ตัวเดียวกับที่ใส่ในแอป Google Authenticator แบบ "ป้อนคีย์การตั้งค่า") · ไม่ต้องใช้รหัสเข้ากล่องเมล · ลูกค้ากรอกอีเมลนี้แล้วได้เลข 6 หลักทันที · คีย์เก็บแบบเข้ารหัส</p>
        </div>}
        {kind === 'gmail' && <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-700">App Password (รหัสผ่านแอป 16 หลัก)</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="xxxx xxxx xxxx xxxx" autoComplete="new-password" className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-mono focus:ring-2 focus:ring-purple-600 outline-none" />
          <p className="text-[10px] text-gray-400">* ไม่ใช่รหัสผ่าน Gmail ปกติ — สร้างจากบัญชี Google · <button type="button" onClick={onGuide} className="font-bold text-purple-700 hover:underline"><i className="fa-solid fa-book-open mr-0.5" />ดูวิธีหา App Password (มีภาพ)</button></p>
        </div>}
        {agent && <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-700">ลูกค้ายืนยันด้วย <span className="text-rose-500">*</span></label>
          <AccessInput type={pinType} value={pin} onType={setPinType} onValue={setPin} />
        </div>}
        <div>
          {apps.length > 0 && <div className="space-y-1.5">
            <label className="text-xs font-bold text-gray-700">หมวดแอป <span className="text-gray-400 font-medium">— ขอรหัสได้เฉพาะแอปนี้</span></label>
            <select value={appId} onChange={(e) => setAppId(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs bg-white focus:ring-2 focus:ring-purple-600 outline-none">
              <option value="">ทุกแอป</option>
              {apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>}
        </div>
        <p className="text-[10px] text-gray-400">ลูกค้ากรอกอีเมลนี้{agent ? ` + ${ACCESS_LABEL[pinType]}` : ''} ในหน้า OTP เพื่อกดขอรหัส{kind === 'gmail' ? ' · App Password เก็บแบบเข้ารหัส ลูกค้าไม่เห็น' : kind === 'totp' ? ' · ลูกค้าเห็นแค่เลข 6 หลัก ไม่เห็นคีย์' : ''}</p>
        <div className="pt-2 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl">ยกเลิก</button>
          <button type="submit" disabled={busy} className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-sm">{busy ? 'กำลังบันทึก…' : 'บันทึกอีเมล'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AppModal({ app, upload, onClose, onSaved, onErr }: { app: MApp | null; upload: (k: 'logo' | 'bg' | 'bg_wide' | 'app', f: File, id?: string) => Promise<string | null>; onClose: () => void; onSaved: (a: MApp, isNew: boolean) => void; onErr: (t: string) => void }) {
  const [name, setName] = useState(app?.name ?? '');
  const [code, setCode] = useState(app?.code ?? '');
  const [keywords, setKeywords] = useState(app?.keywords ?? '');
  const [bg, setBg] = useState(app && (HEX.test(app.bg_color) || app.bg_color === 'transparent') ? app.bg_color : '#F0F7FF');
  const [bd, setBd] = useState(app && (HEX.test(app.border_color) || app.border_color === 'transparent') ? app.border_color : '#D6E9FF');
  const [logoPath, setLogoPath] = useState<string | null>(app?.logo_path ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { onErr('กรอกชื่อแอป'); return; }
    setBusy(true);
    try {
      if (app) {
        const r = await fetch('/api/manage/app', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: app.id, name, code: code || null, keywords, bg_color: bg, border_color: bd }) });
        const j = await r.json().catch(() => ({})); if (!r.ok) { onErr(j.error ?? 'บันทึกไม่สำเร็จ'); setBusy(false); return; }
        let saved = j.app as MApp;
        if (file) { const u = await upload('app', file, app.id); if (u) saved = { ...saved, logo_path: u }; }
        onSaved(saved, false);
      } else {
        const r = await fetch('/api/manage/app', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, code: code || undefined, keywords, bg_color: bg, border_color: bd }) });
        const j = await r.json().catch(() => ({})); if (!r.ok) { onErr(j.error ?? 'เพิ่มไม่สำเร็จ'); setBusy(false); return; }
        let saved = j.app as MApp;
        if (file) { const u = await upload('app', file, saved.id); if (u) saved = { ...saved, logo_path: u }; }
        onSaved(saved, true);
      }
      onClose();
    } finally { setBusy(false); }
  }

  return (
    <Modal title={app ? 'แก้ไขแอปพลิเคชัน' : 'เพิ่มแอปพลิเคชันใหม่'} icon="fa-solid fa-mobile-screen-button" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5"><label className="text-xs font-bold text-gray-700">ชื่อแอปพลิเคชัน (App Name)</label><input value={name} onChange={(e) => setName(e.target.value)} required placeholder="เช่น Disney+, Netflix, ChatGPT" className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><label className="text-xs font-bold text-gray-700">App Code (ย่อ)</label><input value={code} maxLength={6} onChange={(e) => setCode(e.target.value)} placeholder="เช่น NF, GPT" className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono uppercase focus:ring-2 focus:ring-purple-600 outline-none" /></div>
          <div className="space-y-1.5"><label className="text-xs font-bold text-gray-700">Keyword ค้นหาในเมล</label><input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="เช่น netflix" className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none" /></div>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-700">รูปภาพโลโก้แอปพลิเคชัน</label>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-center overflow-hidden">
              {logoPath /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={logoPath} alt="" className="w-full h-full object-contain" /> : <i className="fa-solid fa-cube text-gray-400" />}
            </div>
            <input ref={fileRef} type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f) setLogoPath(URL.createObjectURL(f)); }} className="text-xs text-gray-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-purple-50 file:text-purple-700 hover:file:bg-purple-100 cursor-pointer" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <ColorPick label="สีพื้นหลังการ์ด" value={bg} onChange={setBg} fallback="#F0F7FF" />
          <ColorPick label="สีเส้นขอบการ์ด" value={bd} onChange={setBd} fallback="#D6E9FF" />
        </div>
        <div className="pt-2 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl">ยกเลิก</button>
          <button type="submit" disabled={busy} className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-sm">{busy ? 'กำลังบันทึก…' : 'บันทึกแอป'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ApiKeyModal({ item, onClose, onSaved, onErr }: { item: MApi | null; onClose: () => void; onSaved: (it: MApi, isNew: boolean) => void; onErr: (t: string) => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [type, setType] = useState(item?.type ?? 'maily');
  // แก้ไข: หน้าเว็บมีแค่คีย์ที่ปิดบังไว้ → ช่องว่าง = ใช้คีย์เดิม
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || (!item && !token.trim())) { onErr('กรอกชื่อและ token'); return; }
    setBusy(true);
    const body = item ? { id: item.id, name, type, token } : { name, type, token };
    const r = await fetch('/api/manage/apikey', { method: item ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) { onErr(j.error ?? 'บันทึกไม่สำเร็จ'); return; }
    onSaved(j.item as MApi, !item); onClose();
  }
  return (
    <Modal title={item ? 'แก้ไข API Key' : 'เพิ่ม API Key ใหม่'} icon="fa-solid fa-key" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5"><label className="text-xs font-bold text-gray-700">ชื่ออ้างอิง API Key (Name / Label)</label><input value={name} onChange={(e) => setName(e.target.value)} required placeholder="เช่น Maily Space Main Token" className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none" /></div>
        <div className="space-y-1.5"><label className="text-xs font-bold text-gray-700">ประเภท API (Provider Type)</label>
          <select value={type} onChange={(e) => setType(e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs focus:ring-2 focus:ring-purple-600 outline-none bg-white">
            <option value="maily">Maily Space API (Bearer Token)</option>
            <option value="cloud_run">Cloud Run API (RDCW) — ใส่ URL</option>
          </select>
        </div>
        <div className="space-y-1.5"><label className="text-xs font-bold text-gray-700">{type === 'cloud_run' ? 'URL ของ Cloud Run' : 'API Key / Token'}</label><input value={token} onChange={(e) => setToken(e.target.value)} required={!item} placeholder={item ? `เว้นว่าง = ใช้ค่าเดิม (${item.token})` : type === 'cloud_run' ? 'เช่น https://getemails-xxxx-uc.a.run.app/getEmails' : 'sk_v1_... จาก maily.space/dashboard/api'} className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-mono focus:ring-2 focus:ring-purple-600 outline-none" />
          <p className="text-[10px] text-gray-400">{type === 'cloud_run' ? 'ระบบจะถามด้วยอีเมลลูกค้า + รหัสแอป (App Code ในแท็บแอป เช่น NF, DN) — รับเฉพาะ https://...run.app' : 'API Key (sk_v1_...) จากหน้า maily.space/dashboard/api — ใช้อ่านกล่องเมล Maily ของบัญชีนั้น (ใส่ได้หลาย Key ระบบจะลองทีละตัว)'}</p></div>
        <div className="pt-2 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl">ยกเลิก</button>
          <button type="submit" disabled={busy} className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-sm">{busy ? 'กำลังบันทึก…' : 'บันทึก API Key'}</button>
        </div>
      </form>
    </Modal>
  );
}

function GuideModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="adm-modal fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4" style={{ backdropFilter: 'blur(2px)' }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl shadow-xl border border-gray-100 p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3 sticky -top-4 sm:-top-6 bg-white z-10 pt-1">
          <h3 className="text-base font-extrabold text-gray-900 flex items-center gap-2"><i className="fa-brands fa-google text-red-500" /><span>วิธีหา App Password (Gmail)</span></h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 w-8 h-8 rounded-full flex items-center justify-center" aria-label="ปิด"><i className="fa-solid fa-xmark" /></button>
        </div>
        <GmailGuide />
        <div className="pt-1 flex justify-end"><button onClick={onClose} className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-xl shadow-sm">เข้าใจแล้ว</button></div>
      </div>
    </div>
  );
}

/** แถบตรวจกล่อง Hotmail ทั้งหมด — ต่ออายุสิทธิ์ทุกกล่อง แล้วบอกว่ากล่องไหนต้องเชื่อมใหม่ */
function MsHealthBar({ toast, broken, onShowBroken }: { toast: (m: string) => void; broken: number; onShowBroken: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const r = await fetch('/api/manage/microsoft/check', { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { toast(j.error ?? 'ตรวจไม่สำเร็จ'); return; }
    toast(j.broken.length ? `ใช้ได้ ${j.good} กล่อง · ต้องเชื่อมใหม่ ${j.broken.length} กล่อง` : `ใช้ได้ครบทั้ง ${j.good} กล่อง ✓`);
    router.refresh();
    if (j.broken.length) onShowBroken();
  }
  return (
    <div className={`flex items-center justify-between gap-2 rounded-2xl px-3 sm:px-4 py-2 sm:py-2.5 border ${broken ? 'bg-rose-50/60 border-rose-200' : 'bg-sky-50/60 border-sky-100'}`}>
      <p className="text-xs text-gray-700 leading-relaxed">
        <i className="fa-brands fa-microsoft text-sky-600 mr-1.5" />
        {broken
          ? <><b className="text-rose-600">Hotmail ต้องเชื่อมใหม่ {broken} กล่อง</b> — กดปุ่ม &quot;เชื่อมใหม่&quot; สีแดงที่อีเมลนั้น (ระบบกรอกอีเมลให้ ใส่แค่รหัสผ่าน)</>
          : <><span className="sm:hidden">ต่ออายุ Hotmail อัตโนมัติทุกวัน</span><span className="hidden sm:inline">ระบบต่ออายุสิทธิ์ Hotmail ทุกกล่องให้อัตโนมัติวันละครั้ง · กดตรวจเองได้ทุกเมื่อ</span></>}
      </p>
      <button type="button" onClick={run} disabled={busy} className="flex-shrink-0 text-[11px] font-bold px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-60">
        {busy ? <><i className="fa-solid fa-spinner fa-spin mr-1" />กำลังตรวจ…</> : <><i className="fa-solid fa-stethoscope mr-1" />ตรวจ<span className="hidden sm:inline"> Hotmail ทั้งหมด</span></>}
      </button>
    </div>
  );
}

/**
 * แถบเตือนต่ออายุเว็บ (หลังบ้านร้าน) — ลูกค้าแจ้งว่าไม่ได้รับแจ้งเตือน (ไม่ได้ผูก LINE / อีเมลตกสแปม) → เห็นทุกครั้งที่เข้าหลังบ้าน
 * ก่อนหมด 7 วัน = สีส้ม · เหลือ ≤ 1 วัน หรือหมดแล้ว (ยังใช้ได้อีก 2 วันก่อนระงับ) = สีแดง
 */
/** เจ้าของเว็บยังไม่เชื่อม LINE รับแจ้งเตือนต่ออายุเว็บ (บัญชี SysRent) — ขึ้นทุกครั้งที่เข้าหลังบ้าน จนกว่าจะเชื่อม */
function OwnerLineBanner({ url }: { url: string }) {
  const [hidden, hide] = usePopHidden('owner-line');
  if (hidden) return null;
  return (
    <Pop tone="rose" icon="fa-brands fa-line" delay={250} onClose={hide}
      title="ยังไม่ได้เชื่อม LINE รับแจ้งเตือนต่ออายุเว็บ"
      text="เชื่อม LINE กับบัญชี SysRent เพื่อรับแจ้งเตือนก่อนเว็บหมดอายุ"
      action={{ label: 'ไปเชื่อม LINE', href: url, icon: 'fa-brands fa-line' }} />
  );
}

/** แจ้งต่อเมล: ยังไม่เชื่อม LINE OA ของร้าน / มีลูกค้ายังไม่ผูก LINE — ขึ้นทุกครั้งที่เข้าหลังบ้าน จนกว่าจะแก้ (ปิดไม่ได้) */
function RenewLineBanner({ lineMissing, unlinked, onOpen }: { lineMissing: boolean; unlinked: number; onOpen: () => void }) {
  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 flex flex-wrap items-center gap-3 shadow-sm" role="alert">
      <i className="fa-brands fa-line text-[#06C755] text-2xl" />
      <div className="flex-1 min-w-[200px] space-y-0.5">
        {lineMissing && <p className="text-sm font-extrabold text-rose-800">ระบบแจ้งต่อเมลยังไม่ได้เชื่อม LINE OA ของร้าน</p>}
        {lineMissing && <p className="text-xs text-rose-700">ลูกค้าจะไม่ได้รับแจ้งเตือนก่อนหมดอายุ — ใส่ Channel access token / Channel secret / LINE OA ID ที่แท็บแจ้งต่อเมล → ตั้งค่า</p>}
        {unlinked > 0 && <p className={lineMissing ? 'text-xs font-bold text-rose-800' : 'text-sm font-extrabold text-rose-800'}>มีลูกค้า {unlinked} คนยังไม่ผูก LINE{lineMissing ? '' : ' — ระบบส่งเตือนก่อนหมดอายุให้ไม่ได้'}</p>}
        {unlinked > 0 && !lineMissing && <p className="text-xs text-rose-700">ส่งรหัสผูกแชท (เช่น R12345) ให้ลูกค้าพิมพ์ในแชท LINE ร้าน — ดูรายชื่อที่ตัวกรอง &quot;ยังไม่ผูก LINE&quot;</p>}
      </div>
      <button type="button" onClick={onOpen} className="flex-shrink-0 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl">{lineMissing ? 'ไปเชื่อม LINE' : 'ดูรายชื่อ'}</button>
    </div>
  );
}

function ExpiryBanner({ expiresAt, renewUrl }: { expiresAt: string | null; renewUrl: string }) {
  const [now, setNow] = useState<number | null>(null);   // คำนวณหลังโหลดหน้า (เวลาเซิร์ฟเวอร์กับเครื่องลูกค้าต่างกัน → กัน hydration ไม่ตรง)
  useEffect(() => { setNow(Date.now()); }, []);
  const [hidden, hide] = usePopHidden('expiry');
  if (!expiresAt || now === null || hidden) return null;
  const exp = new Date(expiresAt).getTime();
  const DAY = 86_400_000;
  const left = exp - now;
  if (left > 7 * DAY) return null;
  const fmt = (t: number) => new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const expired = left <= 0;
  const urgent = left <= DAY;
  const title = expired ? 'เว็บหมดอายุแล้ว'
    : urgent ? `เว็บจะหมดอายุภายใน ${Math.max(1, Math.ceil(left / 3_600_000))} ชั่วโมง`
    : `เว็บจะหมดอายุในอีก ${Math.ceil(left / DAY)} วัน`;
  const text = expired
    ? `ยังใช้ได้ถึง ${fmt(exp + 2 * DAY)} หลังจากนั้นเว็บจะถูกระงับ — ต่ออายุตอนนี้ ข้อมูลอยู่ครบ`
    : `หมดอายุ ${fmt(exp)} · ต่ออายุแล้วใช้งานต่อได้ทันที ไม่ต้องตั้งค่าใหม่`;
  return (
    <Pop tone={urgent ? 'red' : 'amber'} icon="fa-solid fa-triangle-exclamation" onClose={hide}
      title={title} text={text} action={{ label: 'ต่ออายุเว็บ', href: renewUrl, icon: 'fa-solid fa-rotate' }} />
  );
}

/** ป้าย "เหลือ X วัน" ที่หัวหลังบ้าน (เห็นตลอด กดไปต่ออายุได้) — เกิน 7 วัน = เขียว · ≤ 7 วัน = ส้ม · ≤ 1 วัน / หมดแล้ว = แดง */
function ExpiryPill({ expiresAt, renewUrl }: { expiresAt: string | null; renewUrl: string }) {
  const [now, setNow] = useState<number | null>(null);   // คำนวณหลังโหลดหน้า (กัน hydration ไม่ตรง)
  useEffect(() => { setNow(Date.now()); }, []);
  if (!expiresAt || now === null) return null;
  const left = new Date(expiresAt).getTime() - now;
  const DAY = 86_400_000;
  const days = Math.ceil(left / DAY);
  const label = left <= 0 ? 'หมดอายุแล้ว' : left <= DAY ? `เหลือ ${Math.max(1, Math.ceil(left / 3_600_000))} ชม.` : `เหลือ ${days} วัน`;
  const cls = left <= DAY ? 'bg-red-50 text-red-700 border-red-200' : left <= 7 * DAY ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200';
  const until = new Date(expiresAt).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <a href={renewUrl} target="_blank" rel="noreferrer" title={`เว็บใช้ได้ถึง ${until} — กดเพื่อต่ออายุ`}
      className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 h-9 rounded-xl border whitespace-nowrap ${cls}`}>
      <i className="fa-solid fa-hourglass-half" /><span>{label}</span><span className="hidden sm:inline font-semibold opacity-80">· ต่ออายุ</span>
    </a>
  );
}
