import { admin } from '@/lib/supabase';
import type { Metadata } from 'next';
import { tenantSlug, planOf, getTenant, mailLimitOf, needsPin, pinTurnedOff } from '@/lib/tenant';
import { isManager, tenantWithKey } from '@/lib/manage';
import { KeyGate } from '@/components/KeyGate';
import { DEMO_ADMIN, isDemoSlug } from '@/lib/demo';
import { ManageClient, type MApp, type MBox, type MApi, type MAcc } from '@/components/ManageClient';
import { msApp, redirectUri } from '@/lib/msgraph';
import { headers } from 'next/headers';
import { maskToken } from '@/lib/mask';
import { cleanTexts } from '@/lib/shop-texts';
import { cleanGuides } from '@/lib/otp-guides';
import { cleanFilters } from '@/lib/otp-filters';
import { addonCatalog, shopAddons } from '@/lib/addons';
import { vapidPublicKey } from '@/lib/push';
import { pwaIcon } from '@/lib/pwa';

export const dynamic = 'force-dynamic';
/** ไอคอนแท็บ = โลโก้ร้าน (เหมือนหน้าลูกค้า) */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTenant();
  return {
    title: t ? `หลังบ้าน — ${t.shop_name}` : 'ระบบจัดการหลังบ้าน Admin',
    // ติดตั้งหลังบ้านเป็นแอปในเครื่อง (รับแจ้งเตือน) — public/sw.js + app/api/pwa
    manifest: '/api/pwa/manifest',
    appleWebApp: { capable: true, title: t ? t.shop_name.slice(0, 12) : 'หลังบ้าน', statusBarStyle: 'default' },
    icons: { ...(t?.logo_path ? { icon: t.logo_path } : {}), apple: pwaIcon(t?.logo_path, 180) },
  };
}

export default async function ManagePage() {
  const slug = await tenantSlug();
  const t = slug ? await tenantWithKey(slug) : null;

  if (!t) {
    return (
      <div className="adm" style={{ display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="main-card rounded-3xl border border-gray-100 p-8 text-center">
          <h1 className="text-lg font-extrabold text-gray-900">ไม่พบร้าน</h1>
          <p className="text-xs text-gray-400 mt-1">ที่อยู่เว็บไม่ถูกต้อง</p>
        </div>
      </div>
    );
  }

  if (!(await isManager(t))) {
    return <KeyGate firstTime={!t.manage_key_hash} shopName={t.shop_name} logo={t.logo_path} demo={isDemoSlug(slug) ? DEMO_ADMIN : undefined} />;
  }

  const db = admin();
  const [{ data: apps }, boxRes, { data: apis }, accRes, msRes] = await Promise.all([
    db.from('otp_apps').select('id, name, code, keywords, logo_path, bg_color, border_color, active').eq('tenant_id', t.id).order('sort'),
    db.from('otp_mailboxes').select('id, email, host, active, provider, pass_enc').eq('tenant_id', t.id).order('created_at'),
    db.from('otp_api_providers').select('id, name, type, token').eq('tenant_id', t.id).order('created_at'),
    db.from('otp_accounts').select('id, email, access_pin, access_type, app_id, netflix_4digit, netflix_6digit_allowed, active').eq('tenant_id', t.id).order('created_at'),
    db.from('otp_tenants').select('ms_client_id, ms_client_secret_enc, notify_discord').eq('id', t.id).maybeSingle(),
  ]);
  const [addonData, catalog, iconRes] = await Promise.all([shopAddons(t.id), addonCatalog(),
    db.from('otp_apps').select('id, premium_icon').eq('tenant_id', t.id)]);   // ยังไม่รัน 0030 = ไม่มีคอลัมน์ → ยังไม่ได้เลือกรูป
  const premium = new Map(((iconRes.data ?? []) as { id: string; premium_icon: string }[]).map((r) => [r.id, r.premium_icon]));
  const host = (await headers()).get('host') ?? '';
  const textRes = await db.from('otp_tenants').select('texts').eq('id', t.id).maybeSingle();
  const ownMs = { client_id: (msRes.data?.ms_client_id as string | null) ?? '', has_secret: !!msRes.data?.ms_client_secret_enc };
  const platformMs = !!msApp();
  // ถ้ายังไม่ได้รัน 0006 ให้หน้าเดิมยังใช้งานได้
  const boxes = boxRes.error
    ? (await db.from('otp_mailboxes').select('id, email, host, active').eq('tenant_id', t.id).order('created_at')).data
    : boxRes.data;
  const needMigration = !!accRes.error;
  // อีเมลที่ปิดรหัสไว้ (0048) — ยังไม่รัน = ไม่มีคอลัมน์ ถือว่าเปิดรหัสทุกอีเมล
  const { data: offRows } = await db.from('otp_accounts').select('id').eq('tenant_id', t.id).eq('pin_off', true);
  const pinOffIds = new Set(((offRows ?? []) as { id: string }[]).map((r) => r.id));
  // สถานะกล่อง Hotmail (ต้องเชื่อมใหม่หรือไม่) — ยังไม่รัน 0022 = ไม่มีข้อมูล ไม่แสดงป้าย
  const { data: health } = await db.from('otp_mailboxes').select('id, ms_status').eq('tenant_id', t.id).eq('provider', 'graph');
  const msStatus = new Map((health ?? []).map((h) => [h.id as string, h.ms_status as string | null]));
  // จำนวนรหัสแยกจอต่ออีเมล (ป้ายบนการ์ดอีเมล) — ยังไม่รัน 0043 = ไม่มีตาราง ไม่แสดงจำนวน
  const { data: scr } = await db.from('otp_screens').select('account_id').eq('tenant_id', t.id);
  const screenCounts: Record<string, number> = {};
  for (const s of (scr ?? []) as { account_id: string }[]) screenCounts[s.account_id] = (screenCounts[s.account_id] ?? 0) + 1;
  // เจ้าของเว็บยังไม่เชื่อม LINE รับแจ้งเตือนต่ออายุเว็บ (บัญชี SysRent: LINE ที่ล็อกอิน หรือ LINE รับแจ้งเตือนอย่างเดียว)
  let ownerLineMissing = false;
  if (!isDemoSlug(slug)) {
    const { data: own } = await db.from('otp_tenants').select('owner_id').eq('id', t.id).maybeSingle();
    if (own?.owner_id) {
      const { data: p, error: pErr } = await db.from('profiles').select('*').eq('id', own.owner_id).maybeSingle();
      const pr = p as { line_user_id?: string | null; notify_line_id?: string | null } | null;
      ownerLineMissing = !pErr && !!pr && !pr.line_user_id && !pr.notify_line_id;
    }
  }

  return (
    <ManageClient
      demo={isDemoSlug(slug)}
      ownerLine={ownerLineMissing ? `${process.env.SYSRENT_URL ?? 'https://sysrent.shop'}/account#line` : ''}
      pushKey={vapidPublicKey()}
      addons={{ catalog, owned: addonData.owned, settings: addonData.settings, icons: addonData.icons,
        apps: ((apps ?? []) as { id: string; name: string; logo_path: string | null }[]).map((a) => ({ id: a.id, name: a.name, logo_path: a.logo_path, premium_icon: premium.get(a.id) ?? '' })),
        buyUrl: `${process.env.SYSRENT_URL ?? 'https://sysrent.shop'}/account/addons/${t.id}` }}
      tenant={{ shop_name: t.shop_name, logo_path: t.logo_path, theme_color: t.theme_color, bg_type: t.bg_type, bg_value: t.bg_value, admin_username: t.admin_username, texts: textRes.error ? {} : cleanTexts(textRes.data?.texts) }}
      apps={(apps ?? []) as MApp[]}
      guides={textRes.error ? {} : cleanGuides((textRes.data?.texts as Record<string, unknown> | null)?.guides)}
      filters={cleanFilters(textRes.error ? null : (textRes.data?.texts as Record<string, unknown> | null)?.filters)}
      // ไม่ส่งค่าที่เข้ารหัสไปหน้าเว็บ — Maily บอกแค่ว่าตั้ง PIN กล่องไว้หรือยัง
      boxes={((boxes ?? []) as (MBox & { pass_enc?: string | null })[]).map(({ pass_enc, ...b }) => ({
        ...b, ms_status: msStatus.get(b.id) ?? null, ...(b.provider === 'maily' ? { has_pin: !!pass_enc } : {}),
      }))}
      // คีย์ API ส่งไปหน้าเว็บแบบปิดบังไว้ (ตัวจริงใช้ฝั่งเซิร์ฟเวอร์เท่านั้น)
      apis={((apis ?? []) as MApi[]).map((a) => ({ ...a, token: maskToken(a.token) }))}
      accounts={((accRes.data ?? []) as MAcc[]).map((a) => ({ ...a, pin_off: pinOffIds.has(a.id) }))}
      needMigration={needMigration}
      msReady={(!!ownMs.client_id && ownMs.has_secret) || platformMs}
      ms={{ ...ownMs, platform: platformMs, redirect_uri: redirectUri(host) }}
      discordWebhook={msRes.data?.notify_discord ? 'set' : ''} // ส่งแค่สถานะ ไม่ส่งลิงก์ Webhook
      agent={await needsPin(t)}   // เว็บตัวแทน หรือซื้อฟังก์ชันตั้ง PIN → มีช่องรหัสยืนยันเฉพาะเมล
      agentPlan={planOf(t) === 'agent'}
      pinOff={await pinTurnedOff(t.id)}
      screenCounts={screenCounts}
      mailLimit={mailLimitOf(t)}
      buyMailsUrl={`${process.env.SYSRENT_URL ?? 'https://sysrent.shop'}/account/mails/${t.id}`}
      expiry={isDemoSlug(slug) ? undefined : { expiresAt: t.expires_at, renewUrl: `${process.env.SYSRENT_URL ?? 'https://sysrent.shop'}/account` }}
    />
  );
}
