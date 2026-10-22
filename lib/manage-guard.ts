import 'server-only';
import { tenantSlug } from '@/lib/tenant';
import { isManager, tenantWithKey } from '@/lib/manage';

/** ใช้ต้นทุก API จัดการร้าน: คืน tenant ถ้าผ่านรหัสจัดการแล้ว ไม่งั้นคืน null */
export async function requireManager() {
  const slug = await tenantSlug();
  if (!slug) return null;
  const t = await tenantWithKey(slug);
  if (!t || !(await isManager(t))) return null;
  return t;
}
