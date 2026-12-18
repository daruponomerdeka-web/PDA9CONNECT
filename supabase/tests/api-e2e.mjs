// Uji ujung ke ujung: query yang sama dengan aplikasi, lewat supabase-js ke PostgREST.
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const URL_ = process.env.API_URL || 'http://localhost:3222';
const SECRET = process.env.JWT_SECRET || 'super-secret-jwt-token-with-at-least-32-characters';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => {
  const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${h}.${p}.${crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`;
};
// Gateway Supabase memakai awalan /rest/v1; PostgREST lokal tidak, jadi dibuang di sini.
const gw = (u, o) => fetch(String(u).replace('/rest/v1', ''), o);
const mk = (token) => createClient(URL_, token, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: gw } });
const anon = mk(jwt({ role: 'anon' }));
const as = (sub) => createClient(URL_, jwt({ role: 'anon' }), { auth: { persistSession: false }, global: { fetch: gw, headers: { Authorization: `Bearer ${jwt({ role: 'authenticated', sub })}` } } });
const admin = as('00000000-0000-0000-0000-0000000000a1');
const bend = as('00000000-0000-0000-0000-0000000000b2');

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error('GAGAL:', m); } else console.log('ok   ', m); };
const must = (r, m) => { if (r.error) { fails++; console.error('GAGAL:', m, '->', r.error.message); return null; } console.log('ok   ', m); return r.data; };

// Warga (tanpa login)
let d = must(await anon.rpc('public_dashboard'), 'warga: dasbor publik');
must(await anon.rpc('public_block_grid'), 'warga: grid blok publik');
ok((await anon.from('houses').select('*')).error, 'warga: tabel houses tertutup');

for (const n of [2, 3, 6, 9, 12]) { const m = must(await anon.rpc('public_monthly', { p_months: n }), `warga: grafik ${n} bulan`); ok(m && m.length === n, `grafik ${n} bulan berisi ${n} titik`); }

// Admin: kelola warga
const ins = must(await admin.from('houses').insert({ block: 'G1', number: '17', resident_name: 'Suyanto', phone: '6281234567890', status: 'tetap', is_active: true, notes: null }).select('id').single(), 'admin: tambah warga');
const fee = must(await admin.rpc('fee_for', { p_status: 'tetap', p_period: new Date().toISOString().slice(0, 8) + '01' }), 'admin: ambil iuran');
ok(Number(fee) === 35000, 'iuran Tetap 35000');
const inv = must(await admin.from('invoices').select('period,amount').eq('house_id', ins.id).order('period').limit(2), 'admin: tagihan per bulan');
const nOpen = inv ? inv.length : 0;
ok(nOpen >= 1, 'tagihan per bulan dibuat otomatis');
must(await admin.from('payments').insert(inv.map((i) => ({ house_id: ins.id, amount: i.amount, paid_at: i.period.slice(0, 8) + '10', note: 'Iuran awal' }))), 'admin: bayar iuran awal per bulan (satu baris per bulan)');
must(await admin.from('houses').update({ resident_name: 'Suyanto S.', phone: null }).eq('id', ins.id), 'admin: ubah warga');
const dupe = await admin.from('houses').insert({ block: 'G1', number: '17', resident_name: 'Ganda' });
ok(dupe.error && dupe.error.code === '23505', 'admin: nomor rumah ganda ditolak (23505)');

// Aturan iuran dan tagihan
const period = new Date().toISOString().slice(0, 8) + '01';
must(await admin.from('fee_rules').upsert([{ status: 'tetap', amount: 35000, effective_from: period }, { status: 'visitor', amount: 20000, effective_from: period }], { onConflict: 'status,effective_from' }), 'admin: simpan aturan iuran (upsert)');
must(await admin.rpc('generate_invoices'), 'admin: buat tagihan');
must(await admin.from('fee_rules').upsert([{ status: 'tetap', amount: 40000, effective_from: period }], { onConflict: 'status,effective_from' }), 'admin: naikkan iuran Tetap jadi 40000');
const prev = must(await admin.rpc('apply_fee_rules', { p_from: period, p_dry_run: true }), 'admin: pratinjau penerapan iuran');
ok(prev && prev.dry_run === true && prev.updated === 1 && Number(prev.delta) === 5000, 'pratinjau: 1 tagihan berubah, selisih 5000');
const app = must(await admin.rpc('apply_fee_rules', { p_from: period }), 'admin: terapkan iuran ke semua warga');
ok(app && app.updated === 1, 'iuran diterapkan ke 1 tagihan');
ok((await bend.rpc('apply_fee_rules', { p_from: period })).error?.code === '42501', 'bendahara: tidak boleh menerapkan iuran');

// Bendahara
const bal = must(await bend.from('v_house_balance').select('*').eq('is_active', true).order('outstanding', { ascending: false }), 'bendahara: daftar tagihan');
ok(bal && bal[0].code === 'G1-17' && bal[0].months_overdue >= 0, 'tunggakan terhitung');
must(await bend.from('payments').insert({ house_id: ins.id, amount: 10000, method: 'transfer', note: 'sebagian' }), 'bendahara: bayar sebagian');
must(await bend.from('expenses').insert({ description: 'Kebersihan', amount: 300000, category_id: 1 }), 'bendahara: catat pengeluaran');
const led = must(await bend.from('v_cash_ledger').select('*').order('tx_date', { ascending: false }).limit(300), 'bendahara: buku kas');
ok(led && led.length === nOpen + 2, `buku kas berisi ${nOpen + 2} transaksi`);
const dues = must(await bend.from('v_monthly_dues').select('*').order('period'), 'bendahara: rekap iuran per bulan');
ok(dues && dues.length >= 1 && dues[0].houses === 1, 'rekap bulanan memuat 1 rumah');
const unpaid = must(await bend.from('v_invoice_status').select('period,amount,outstanding,status').eq('house_code', 'G1-17').gt('outstanding', 0).order('period'), 'bendahara: bulan yang belum dibayar');
ok(unpaid !== null, 'daftar bulan belum bayar terbaca');
ok((await bend.from('houses').insert({ block: 'G9', number: '1', resident_name: 'X' })).error, 'bendahara: tidak boleh tambah warga');
ok((await bend.from('billing_reminders').select('*')).data?.length === 0, 'bendahara: tidak melihat data penagihan');
ok((await bend.from('payments').delete().eq('house_id', ins.id).select()).data?.length === 0, 'bendahara: tidak boleh hapus pembayaran');
ok((await bend.rpc('has_permission', { p_permission: 'users.manage' })).data === false, 'bendahara: tanpa izin kelola pengguna');

// Panel: profil + role + izin (query layout)
const prof = must(await admin.from('profiles').select('full_name,is_active,role:roles(code,name,role_permissions(permission))').eq('id', '00000000-0000-0000-0000-0000000000a1').maybeSingle(), 'panel: muat profil dan izin');
const role = Array.isArray(prof?.role) ? prof.role[0] : prof?.role;
ok(role?.code === 'admin' && role.role_permissions.length === 13, 'admin punya 13 izin');

// Tagih WhatsApp
const tpl = must(await admin.from('message_templates').select('body').eq('code', 'wa_tagihan').maybeSingle(), 'wa: baca template');
ok(tpl?.body.includes('{nama}'), 'template memuat {nama}');
must(await admin.from('message_templates').update({ body: tpl.body + '\nSalam.', updated_by: '00000000-0000-0000-0000-0000000000a1', updated_at: new Date().toISOString() }).eq('code', 'wa_tagihan'), 'wa: simpan template');
const wb = must(await admin.from('v_house_balance').select('*').eq('is_active', true).gt('outstanding', 0), 'wa: daftar penunggak');
if (wb?.length) must(await admin.from('billing_reminders').insert({ house_id: wb[0].house_id, message: 'tes', outstanding: wb[0].outstanding, months_overdue: wb[0].months_overdue }), 'wa: catat penagihan');
ok((await bend.from('message_templates').select('*')).data?.length === 0, 'wa: bendahara tidak bisa membaca template');

// Pengguna dan role
const r = must(await admin.from('roles').insert({ name: 'Sekretaris', code: 'sekretaris' }).select('id').single(), 'admin: tambah role');
must(await admin.from('role_permissions').insert({ role_id: r.id, permission: 'houses.read' }), 'admin: beri izin ke role');
must(await admin.from('role_permissions').delete().eq('role_id', r.id).eq('permission', 'houses.read'), 'admin: cabut izin');
must(await admin.from('roles').delete().eq('id', r.id), 'admin: hapus role');
must(await admin.from('profiles').update({ is_active: true }).eq('id', '00000000-0000-0000-0000-0000000000b2'), 'admin: ubah status pengguna');

// Hapus: warga berpembayaran tidak boleh hilang, hapus transaksi oleh admin boleh
const dh = await admin.from('houses').delete().eq('id', ins.id);
ok(dh.error && dh.error.code === '23503', 'hapus warga berpembayaran ditolak (23503)');
const del = await admin.from('payments').delete().eq('house_id', ins.id).select();
ok(del.data?.length === nOpen + 1, 'admin: hapus pembayaran');
must(await admin.from('houses').delete().eq('id', ins.id), 'admin: hapus warga setelah pembayaran dihapus');
const au = must(await admin.from('audit_log').select('id,table_name,action,new_data,old_data,created_at').order('created_at', { ascending: false }).limit(100), 'admin: riwayat audit');
ok(au && au.length >= 8, 'audit tercatat');
ok((await bend.from('audit_log').select('*')).data?.length === 0, 'bendahara: tidak melihat audit');

console.log(fails ? `\n${fails} PENGUJIAN GAGAL` : '\nLULUS: semua query aplikasi berjalan benar terhadap database.');
process.exit(fails ? 1 : 0);
