import 'server-only';
import { admin } from '@/lib/supabase';
import { parseMusic } from '@/lib/music';

/**
 * ฟังก์ชันเสริมของร้าน (ซื้อที่ SysRent · หักกระเป๋าเงิน · นับอายุแยกรายเดือน)
 *   loader = ตัวการ์ตูนรอโหลด (ซื้อรายตัว) · music = เพลงในเว็บ · theme = พื้นหลัง+เอฟเฟกต์ (ซื้อรายธีม)
 *   theme ที่ item_code = '' = แบบเดิม "ใช้ได้ทุกธีม" (ยังใช้ได้จนหมดอายุ)
 * ยังไม่รัน 0027_addons.sql (SysRent) = ไม่มีฟังก์ชันเสริม ไม่พัง
 */
export type AddonItem = { code: string; kind: 'loader' | 'theme' | 'track'; name: string; image_url: string; media_url: string; effect: string; builtin: boolean };
export type Owned = { kind: 'loader' | 'music' | 'theme'; item_code: string; expires_at: string };
export type AddonSettings = { loader: string; music_url: string; music_title: string; theme: string };

export type ShopAddons = {
  owned: Owned[];
  settings: AddonSettings;
  /** สิ่งที่แสดงจริงในหน้าร้าน (ซื้อแล้ว + ยังไม่หมดอายุ + ร้านเลือกไว้) */
  live: { loader: AddonItem | null; music: { url: string; title: string } | null; theme: AddonItem | null };
};

const EMPTY: ShopAddons = { owned: [], settings: { loader: '', music_url: '', music_title: '', theme: '' }, live: { loader: null, music: null, theme: null } };
const ITEM_COLS = 'code, kind, name, image_url, media_url, effect, builtin';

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

  const has = (kind: Owned['kind'], code = '') => owned.some((o) => o.kind === kind && o.item_code === code);
  const codes = [has('loader', settings.loader) ? settings.loader : '', ownsTheme(owned, settings.theme) ? settings.theme : ''].filter(Boolean);
  const { data: items } = codes.length
    ? await db.from('addon_items').select(ITEM_COLS).in('code', codes).eq('active', true)
    : { data: [] as AddonItem[] };
  const item = (code: string, kind: AddonItem['kind']) => ((items ?? []) as AddonItem[]).find((i) => i.code === code && i.kind === kind) ?? null;

  return {
    owned, settings,
    live: {
      loader: settings.loader && has('loader', settings.loader) ? item(settings.loader, 'loader') : null,
      music: has('music') && parseMusic(settings.music_url) ? { url: settings.music_url, title: settings.music_title } : null,
      theme: settings.theme && ownsTheme(owned, settings.theme) ? item(settings.theme, 'theme') : null,
    },
  };
}

/** ใช้ธีมนี้ได้ไหม: ซื้อธีมนี้ไว้ หรือมีแบบเดิม "ทุกธีม" (item_code = '') ที่ยังไม่หมดอายุ — owned ต้องเป็นของที่ยังไม่หมดอายุ */
export const ownsTheme = (owned: Pick<Owned, 'kind' | 'item_code'>[], code: string) =>
  !!code && owned.some((o) => o.kind === 'theme' && (o.item_code === code || o.item_code === ''));

/** รายการทั้งหมดที่เปิดขาย (ใช้ในหลังบ้านเว็บ OTP ตอนเลือก) */
export async function addonCatalog(): Promise<AddonItem[]> {
  const { data, error } = await admin().from('addon_items').select(ITEM_COLS).eq('active', true).order('sort').order('created_at');
  return error ? [] : ((data ?? []) as AddonItem[]);
}
