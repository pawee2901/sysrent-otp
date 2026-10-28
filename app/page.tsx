import type { Metadata } from 'next';
import { admin } from '@/lib/supabase';
import { getTenant, isExpired, planOf } from '@/lib/tenant';
import { OtpClient, type AppItem } from '@/components/OtpClient';
import { cleanTexts } from '@/lib/shop-texts';

export const dynamic = 'force-dynamic';

/** ชื่อแท็บ + ไอคอนแท็บเบราว์เซอร์ = ชื่อร้าน + โลโก้ที่ร้านอัปโหลด */
export async function generateMetadata(): Promise<Metadata> {
  const tenant = await getTenant();
  if (!tenant) return {};
  return {
    title: `${tenant.shop_name} — รับรหัส OTP`,
    ...(tenant.logo_path ? { icons: { icon: tenant.logo_path, apple: tenant.logo_path } } : {}),
  };
}

export default async function Home() {
  const tenant = await getTenant();

  if (!tenant) {
    return <Center title="ไม่พบร้านนี้" body="ที่อยู่เว็บไม่ถูกต้อง หรือร้านนี้ยังไม่เปิดใช้งาน" />;
  }
  if (isExpired(tenant)) {
    return <Center title="เว็บนี้ถูกระงับชั่วคราว" body="ร้านยังไม่ได้ต่ออายุการใช้งาน กรุณาติดต่อร้านค้าที่คุณใช้บริการ" />;
  }

  const [{ data: apps }, textRes] = await Promise.all([
    admin().from('otp_apps')
      .select('id, name, code, logo_path, bg_color, border_color')
      .eq('tenant_id', tenant.id).eq('active', true).order('sort'),
    // ยังไม่รัน 0007 = ไม่มีคอลัมน์ texts → ใช้ข้อความเดิม
    admin().from('otp_tenants').select('texts').eq('id', tenant.id).maybeSingle(),
  ]);

  return (
    <OtpClient
      shopName={tenant.shop_name}
      logo={tenant.logo_path}
      apps={(apps ?? []) as AppItem[]}
      needPin={planOf(tenant) === 'agent'} // เว็บ OTP สำหรับตัวแทน: ใส่รหัส 4 หลักเฉพาะเมล
      texts={textRes.error ? {} : cleanTexts(textRes.data?.texts)}
      bgType={tenant.bg_type}
      bgValue={tenant.bg_value}
    />
  );
}

function Center({ title, body }: { title: string; body: string }) {
  return <div className="midbox"><h1>{title}</h1><p>{body}</p></div>;
}
