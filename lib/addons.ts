import 'server-only';
import { admin } from '@/lib/supabase';
import { parseMusic } from '@/lib/music';

/**
 * ฟังก์ชันเสริมของร้าน
 *   loader = ตัวการ์ตูนรอโหลด · music = เพลงในเว็บ · theme = พื้นหลัง+เอฟเฟกต์ → ใช้ฟรีทุกร้าน (FREE_KINDS · ไม่ต้องมีแถวใน tenant_addons)
 *   iconpack = ชุดรูปแอปพรีเมียม (ซื้อรายชุด) — ร้านเลือกรูปให้แต่ละแอป (otp_apps.premium_icon) ใช้ได้เฉพาะตอนชุดยังไม่หมดอายุ
 *   theme ที่ item_code = '' = แบบเดิม "ใช้ได้ทุกธีม" (ยังใช้ได้จนหมดอายุ)
 * ยังไม่รัน 0027_addons.sql (SysRent) = ไม่มีฟังก์ชันเสริม ไม่พัง
 */
export type PackImage = { name: string; url: string };
export type AddonItem = { code: string; kind: 'loader' | 'theme' | 'track' | 'iconpack'; name: string; image_url: string; media_url: string; effect: string; builtin: boolean; images?: PackImage[] };
export type Owned = { kind: 'loader' | 'music' | 'theme' | 'iconpack' | 'pin'; item_code: string; expires_at: string };
/** ตัวการ์ตูน / เพลง / ธีม ใช้ฟรีทุกร้าน (SysRent เลิกคิดเงินแล้ว) — มีแค่ชุดรูปแอป (iconpack) ที่ต้องซื้อ */
export const FREE_KINDS = ['loader', 'music', 'theme'] as const;
export const isFreeKind = (kind: string) => (FREE_KINDS as readonly string[]).includes(kind);

/** ใช้รายการนี้ได้ไหม — ของฟรีใช้ได้เสมอ · ชุดรูปแอปต้องซื้อและยังไม่หมดอายุ (owned = ของที่ยังไม่หมดอายุ) */
export const ownsAddon = (owned: Pick<Owned, 'kind' | 'item_code'>[], kind: Owned['kind'], code = '') =>
  kind === 'theme' ? ownsTheme(owned, code) : isFreeKind(kind) || owned.some((o) => o.kind === kind && o.item_code === code);

export type AddonSettings = { loader: string; music_url: string; music_title: string; theme: string };

export type ShopAddons = {
  owned: Owned[];
  settings: AddonSettings;
  /** สิ่งที่แสดงจริงในหน้าร้าน (ซื้อแล้ว + ยังไม่หมดอายุ + ร้านเลือกไว้) */
  live: { loader: AddonItem | null; music: { url: string; title: string } | null; theme: AddonItem | null };
  /** รูปแอปจากชุดรูปที่ซื้อไว้และยังไม่หมดอายุ (ใช้ได้ตอนนี้) */
  icons: PackImage[];
};

const EMPTY: ShopAddons = { owned: [], settings: { loader: '', music_url: '', music_title: '', theme: '' }, live: { loader: null, music: null, theme: null }, icons: [] };
const ITEM_COLS = 'code, kind, name, image_url, media_url, effect, builtin, images';
const ITEM_COLS_OLD = ITEM_COLS.replace(', images', '');   // ยังไม่รัน 0030 (SysRent)

export async function shopAddons(tenantId: string): Promise<ShopAddons> {
  const db = admin();
  const now = new Date().toISOString();
  const [own, set] = await Promise.all([
    db.from('tenant_addons').select('kind, item_code, expires_at').eq('tenant_id', tenantId).gt('expires_at', now),
    db.from('otp_tenants').select('addon_loader, addon_music_url, addon_music_title, addon_theme').eq('id', tenantId).maybeSingle(),
  ]);
  if (own.error || set.error) return EMPTY;
  const owned = (own.data ?? []) as Owned[];
  const s = set.data as { addon_loader: string; addon_music_url: string; addon_music_title: string; addon_theme: string } | null;
  const settings: AddonSettings = { loader: s?.addon_loader ?? '', music_url: s?.addon_music_url ?? '', music_title: s?.addon_music_title ?? '', theme: s?.addon_theme ?? '' };

  const has = (kind: Owned['kind'], code = '') => ownsAddon(owned, kind, code);
  const packs = owned.filter((o) => o.kind === 'iconpack').map((o) => o.item_code);
  const codes = [has('loader', settings.loader) ? settings.loader : '', ownsTheme(owned, settings.theme) ? settings.theme : '', ...packs].filter(Boolean);
  const items = codes.length ? await itemsByCode(codes) : [];
  const item = (code: string, kind: AddonItem['kind']) => items.find((i) => i.code === code && i.kind === kind) ?? null;

  return {
    owned, settings,
    live: {
      loader: settings.loader && has('loader', settings.loader) ? item(settings.loader, 'loader') : null,
      music: has('music') && parseMusic(settings.music_url) ? { url: settings.music_url, title: settings.music_title } : null,
      theme: settings.theme && ownsTheme(owned, settings.theme) ? item(settings.theme, 'theme') : null,
    },
    // ชุดที่ถูกปิดขายไปแล้วยังใช้ได้จนหมดอายุ (ร้านจ่ายแล้ว)
    icons: packs.flatMap((c) => items.find((i) => i.code === c && i.kind === 'iconpack')?.images ?? []),
  };
}

async function itemsByCode(codes: string[]): Promise<AddonItem[]> {
  const q = (cols: string) => admin().from('addon_items').select(cols).in('code', codes);
  let { data, error } = await q(ITEM_COLS);
  if (error) ({ data } = await q(ITEM_COLS_OLD));
  return ((data ?? []) as unknown as AddonItem[]).map((i) => ({ ...i, images: Array.isArray(i.images) ? i.images : [] }));
}

/** รูปแอปที่ใช้แสดงจริง: รูปพรีเมียมที่ร้านเลือก (ถ้าชุดยังไม่หมดอายุ) ไม่งั้นโลโก้เดิม */
export const appLogo = (app: { logo_path: string | null; premium_icon?: string | null }, icons: PackImage[]) =>
  app.premium_icon && icons.some((i) => i.url === app.premium_icon) ? app.premium_icon : app.logo_path;

/** ใช้ธีมนี้ได้ไหม: ธีมฟรีทุกร้าน (เดิม: ซื้อธีมนี้ไว้ หรือมีแบบ "ทุกธีม" item_code = '' ที่ยังไม่หมดอายุ) */
export const ownsTheme = (owned: Pick<Owned, 'kind' | 'item_code'>[], code: string) =>
  !!code && (isFreeKind('theme') || owned.some((o) => o.kind === 'theme' && (o.item_code === code || o.item_code === '')));

/** รายการทั้งหมดที่เปิดขาย (ใช้ในหลังบ้านเว็บ OTP ตอนเลือก) */
export async function addonCatalog(): Promise<AddonItem[]> {
  const q = (cols: string) => admin().from('addon_items').select(cols).eq('active', true).order('sort').order('created_at');
  let { data, error } = await q(ITEM_COLS);
  if (error) ({ data, error } = await q(ITEM_COLS_OLD));
  return error ? [] : ((data ?? []) as unknown as AddonItem[]);
}
