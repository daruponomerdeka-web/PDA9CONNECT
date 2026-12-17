import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Pastikan pemanggil adalah pengurus login dengan izin users.manage. */
async function authorize() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, svc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon) return { error: fail('Konfigurasi Supabase belum diisi.', 500) };
  if (!svc) return { error: fail('SUPABASE_SERVICE_ROLE_KEY belum diisi di server.', 500) };
  const store = cookies();
  const s = createServerClient(url, anon, { cookies: { getAll: () => store.getAll(), setAll: () => {} } });
  const { data: { user } } = await s.auth.getUser();
  if (!user) return { error: fail('Silakan login ulang.', 401) };
  const { data: ok } = await s.rpc('has_permission', { p_permission: 'users.manage' });
  if (ok !== true) return { error: fail('Anda tidak punya izin mengelola pengguna.', 403) };
  return { user, admin: createClient(url, svc, { auth: { persistSession: false, autoRefreshToken: false } }) };
}

export async function POST(req: Request) {
  const a = await authorize();
  if (a.error) return a.error;
  const b = await req.json().catch(() => null);
  const email = String(b?.email ?? '').trim(), password = String(b?.password ?? ''), full_name = String(b?.full_name ?? '').trim(), role_id = String(b?.role_id ?? '');
  if (!email || password.length < 8 || !full_name || !role_id) return fail('Data belum lengkap. Kata sandi minimal 8 karakter.', 400);

  const { data, error } = await a.admin!.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) return fail(error?.message ?? 'Gagal membuat akun.', 400);
  const { error: pe } = await a.admin!.from('profiles').insert({ id: data.user.id, full_name, role_id });
  if (pe) {
    await a.admin!.auth.admin.deleteUser(data.user.id);
    return fail(pe.message, 400);
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const a = await authorize();
  if (a.error) return a.error;
  const b = await req.json().catch(() => null);
  const id = String(b?.id ?? '');
  if (!id) return fail('ID pengguna kosong.', 400);
  if (id === a.user!.id) return fail('Anda tidak bisa menghapus akun sendiri.', 400);
  const { error } = await a.admin!.auth.admin.deleteUser(id);
  if (error) return fail(error.message, 400);
  return NextResponse.json({ ok: true });
}
