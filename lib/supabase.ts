import 'server-only';
import { createClient } from '@supabase/supabase-js';

/** Client สิทธิ์สูง (service role) ใช้ใน API/Server เท่านั้น ห้าม import จากฝั่ง browser */
export function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
