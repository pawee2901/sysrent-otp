import { NextResponse } from 'next/server';
import { admin } from '@/lib/supabase';
import { requireManager } from '@/lib/manage-guard';
import { encryptSecret } from '@/lib/crypto';
import { checkState, exchangeCode, forgetGraphToken, tenantMsApp } from '@/lib/msgraph';
import { canAddMailbox } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

/** Microsoft ส่งกลับมาที่นี่หลังล็อกอิน → เก็บ refresh token เป็นกล่องอีเมลแบบ Graph */
export async function GET(req: Request) {
  const url = new URL(req.url);
  // หลัง Nginx req.url เป็น 127.0.0.1:3001 → สร้าง URL กลับจากโดเมนของร้านที่ผู้ใช้เปิดอยู่
  const back = new URL('/manage', `https://${req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? new URL(req.url).host}`);
  const fail = (code: string) => { back.searchParams.set('ms', code); return NextResponse.redirect(back); };

  const t = await requireManager();
  if (!t) return NextResponse.redirect(back);
  if (url.searchParams.get('error')) return fail('denied');
  const code = url.searchParams.get('code') ?? '';
  const state = url.searchParams.get('state') ?? '';
  if (!code || !checkState(t.id, state)) return fail('bad_state');

  const app = await tenantMsApp(t.id);
  if (!app) return fail('missing_config');

  const host = req.headers.get('host') ?? url.host;
  let tok: Awaited<ReturnType<typeof exchangeCode>>;
  try {
    tok = await exchangeCode(app, code, host);
  } catch (e) {
    console.error('[ms] token exchange failed', (e as Error).message);
    return fail('token_failed');
  }
  if (!tok.refresh || !tok.email) return fail('no_refresh');

  const db = admin();
  const { data: existing } = await db.from('otp_mailboxes').select('id, provider')
    .eq('tenant_id', t.id).eq('email', tok.email).maybeSingle();
  if (existing && existing.provider !== 'graph') return fail('exists');
  // เชื่อมใหม่กล่องเดิมได้เสมอ · กล่องใหม่ต้องไม่เกินจำนวนเมลของแพ็กเกจ
  if (!existing && !(await canAddMailbox(t))) return fail('limit');
  const row = { refresh_enc: encryptSecret(tok.refresh), active: true };
  // เชื่อมใหม่สำเร็จ → ล้างสถานะ "ต้องเชื่อมใหม่" (ยังไม่รัน 0022 ก็ไม่เป็นไร)
  const fresh = { ms_status: 'ok', ms_error: null, ms_checked_at: new Date().toISOString() };
  const { error } = existing
    ? await db.from('otp_mailboxes').update(row).eq('id', existing.id)
    : await db.from('otp_mailboxes').insert({ tenant_id: t.id, email: tok.email, host: 'graph.microsoft.com', port: 443, provider: 'graph', pass_enc: null, ...row });
  if (error) { console.error('[ms] save failed', error.message); return fail('save_failed'); }
  await db.from('otp_mailboxes').update(fresh).eq('tenant_id', t.id).eq('email', tok.email).then(() => {}, () => {});
  if (existing) forgetGraphToken(existing.id as string);   // เชื่อมใหม่ → ไม่ใช้ token ของการเชื่อมครั้งก่อน

  back.searchParams.set('ms', 'ok');
  back.searchParams.set('ms_email', tok.email);
  return NextResponse.redirect(back);
}
