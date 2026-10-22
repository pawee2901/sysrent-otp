import { admin } from '@/lib/supabase';
import { getTenant, isExpired, planOf } from '@/lib/tenant';
import { OtpClient, type AppItem } from '@/components/OtpClient';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const tenant = await getTenant();

  if (!tenant) {
    return <Center title="ไม่พบร้านนี้" body="ที่อยู่เว็บไม่ถูกต้อง หรือร้านนี้ยังไม่เปิดใช้งาน" />;
  }
  if (isExpired(tenant)) {
    return <Center title="เว็บนี้หมดอายุการใช้งาน" body="กรุณาต่ออายุเพื่อกลับมาใช้งาน" />;
  }

  const { data: apps } = await admin().from('otp_apps')
    .select('id, name, code, logo_path, bg_color, border_color')
    .eq('tenant_id', tenant.id).eq('active', true).order('sort');

  return (
    <OtpClient
      shopName={tenant.shop_name}
      logo={tenant.logo_path}
      apps={(apps ?? []) as AppItem[]}
      needPin={planOf(tenant) === 'agent'} // เว็บ OTP สำหรับตัวแทน: ใส่รหัส 4 หลักเฉพาะเมล
    />
  );
}

function Center({ title, body }: { title: string; body: string }) {
  return <div className="midbox"><h1>{title}</h1><p>{body}</p></div>;
}
