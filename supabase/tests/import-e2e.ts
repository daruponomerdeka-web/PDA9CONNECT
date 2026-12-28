// Uji impor Excel: template -> berkas isian pengguna (sengaja berantakan) -> pembacaan -> penyimpanan ke database.
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { buildTemplateWorkbook, parseHouses, runImport } from '../../web/lib/importer';

const API = process.env.API_URL || 'http://localhost:3222';
const SECRET = process.env.JWT_SECRET || 'super-secret-jwt-token-with-at-least-32-characters';
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (c: object) => { const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64({ ...c, exp: Math.floor(Date.now() / 1000) + 3600 }); return `${h}.${p}.${crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`; };
const gw = (u: any, o: any) => fetch(String(u).replace('/rest/v1', ''), o);
const admin = createClient(API, jwt({ role: 'anon' }), { auth: { persistSession: false }, global: { fetch: gw as any, headers: { Authorization: `Bearer ${jwt({ role: 'authenticated', sub: '00000000-0000-0000-0000-0000000000a1' })}` } } });

let fails = 0;
const ok = (c: any, m: string) => { if (!c) { fails++; console.error('GAGAL:', m); } else console.log('ok   ', m); };

(async () => {
  const now = new Date().getMonth() + 1;
  const wb = await buildTemplateWorkbook();
  const ws = wb.getWorksheet('Data Warga')!;
  ok(wb.getWorksheet('Petunjuk'), 'template punya lembar Petunjuk');
  // isian pengguna: angka murni, nomor HP tanpa 0 di depan, huruf kecil, dan kesalahan
  const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const curName = MONS[now - 1];
  const data: any[][] = [
    ['g1', 17, 'Suyanto', 81234567890, 'Tetap', 'Ya', 'Jan', '', 25000],
    ['G1', 19, 'Budi Santoso', '', 'visitor', 'ya', ''],
    ['G2', 3, 'Siti', '0812-3456-7891', '', 'Tidak', 'Belum ada'],
    ['G1', 17, 'Ganda', '', 'Tetap', 'Ya', ''],
    ['G3', 5, '', '', 'Tetap', 'Ya', ''],
    ['G3', 7, 'Joko', 'abc', 'Tetap', 'Ya', ''],
    ['G3', 9, 'Rina', '', 'Tamu', 'Ya', ''],
    ['G3', 11, 'Eko', '', 'Tetap', 'Ya', 'Foo'],
    ['G2', 8, 'Warga Baru', '', 'Tetap', 'Ya', '', curName],
    ['G3', 13, 'Mulai Salah', '', 'Tetap', 'Ya', '', 'Xyz'],
    ['G3', 15, 'Fee Salah', '', 'Tetap', 'Ya', '', '', 'abc'],
    ['G3', 17, 'Fee Titik', '', 'Tetap', 'Ya', '', '', 'Rp 12.500'],
  ];
  data.forEach((r, i) => ws.getRow(i + 2).values = r);
  const buf = await wb.xlsx.writeBuffer();
  const rows = await parseHouses(buf as ArrayBuffer);

  ok(rows.length === 12, 'semua baris terbaca (12)');
  ok(rows[0].fee === 25000 && rows[1].fee === null, 'kolom Iuran Khusus dibaca (kosong = ikut aturan umum)');
  ok(rows[10].errors.some((e) => e.includes('Iuran Khusus')), 'Iuran Khusus berisi huruf ditandai');
  ok(rows[11].fee === 12500 && rows[11].errors.length === 0, 'format "Rp 12.500" dibaca 12500');
  ok(rows[0].code === 'G1-17' && rows[0].phone === '6281234567890' && rows[0].paidUntil === 1, 'angka murni dan HP tanpa 0 dinormalkan');
  ok(rows[1].status === 'visitor' && rows[1].active === true, 'status huruf kecil dikenali');
  ok(rows[2].phone === '6281234567891' && rows[2].active === false && rows[2].paidUntil === 0, 'HP berstrip dan Aktif = Tidak');
  ok(rows[3].errors.some((e) => e.includes('ganda')), 'nomor rumah ganda ditandai');
  ok(rows[4].errors.some((e) => e.includes('Nama')), 'nama kosong ditandai');
  ok(rows[5].errors.some((e) => e.includes('WhatsApp')), 'HP tidak valid ditandai');
  ok(rows[6].errors.some((e) => e.includes('Status')), 'status salah ditandai');
  ok(rows[7].errors.some((e) => e.includes('Bulan')), 'bulan salah ditandai');
  ok(rows[8].start === now && rows[8].errors.length === 0, 'kolom Mulai Ditagih dibaca (bulan bergabung)');
  ok(rows[9].errors.some((e) => e.includes('Mulai Ditagih')), 'Mulai Ditagih salah ditandai');
  ok(rows.filter((r) => r.errors.length === 0).length === 5, '5 baris valid');

  // impor pertama
  const r1 = await runImport(admin as any, rows, { mode: 'skip', canPay: true, defaultStart: 1 });
  ok(r1.created === 5 && r1.updated === 0 && r1.skipped === 0, `impor pertama: 5 baru (${JSON.stringify(r1)})`);
  ok(r1.payments === 1, 'iuran awal dicatat 1 baris (Jan)');
  const h = await admin.from('houses').select('code,resident_name,phone,status,is_active').order('code');
  ok(h.data?.length === 5, '5 warga tersimpan di database');
  const cf = await admin.from('houses').select('code,custom_fee');
  ok(Number(cf.data?.find((x: any) => x.code === 'G1-17')?.custom_fee) === 25000 && cf.data?.find((x: any) => x.code === 'G1-19')?.custom_fee === null, 'iuran khusus tersimpan, kosong tetap kosong');
  const hs = await admin.from('houses').select('code,billing_start');
  const yr = new Date().getFullYear();
  ok(hs.data?.find((x: any) => x.code === 'G1-17')?.billing_start === `${yr}-01-01`, 'kolom kosong mengikuti pilihan (Januari)');
  ok(hs.data?.find((x: any) => x.code === 'G2-8')?.billing_start === `${yr}-${String(now).padStart(2, '0')}-01`, 'warga baru mulai ditagih bulan bergabung');
  const inv8 = await admin.from('invoices').select('period').eq('house_id', (await admin.from('houses').select('id').eq('code', 'G2-8').single()).data!.id);
  ok(inv8.data?.length === 1, 'warga baru hanya punya 1 tagihan');
  ok(h.data?.find((x: any) => x.code === 'G2-3')?.is_active === false, 'warga nonaktif tersimpan');
  const p = await admin.from('payments').select('amount,paid_at,note');
  ok(p.data?.length === 1 && String(p.data[0].paid_at).slice(5, 7) === '01', 'pembayaran awal bertanggal Januari (tidak menumpuk)');
  ok(Number(p.data?.[0].amount) === 25000, 'pembayaran awal memakai iuran khusus 25000');

  // impor ulang: lewati
  const r2 = await runImport(admin as any, rows, { mode: 'skip', canPay: true, defaultStart: 1 });
  ok(r2.created === 0 && r2.skipped === 5 && r2.payments === 0, 'impor ulang (lewati): tidak ada duplikat');
  // impor ulang: perbarui
  rows[0].name = 'Suyanto Baru'; rows[0].fee = 27000;
  const r3 = await runImport(admin as any, rows, { mode: 'update', canPay: true, defaultStart: 1 });
  ok(r3.updated === 5 && r3.created === 0 && r3.payments === 0, 'impor ulang (perbarui): data diperbarui, tidak ada pembayaran ganda');
  const h2 = await admin.from('houses').select('resident_name').eq('code', 'G1-17').single();
  ok(h2.data?.resident_name === 'Suyanto Baru', 'nama warga berubah');
  ok(Number((await admin.from('houses').select('custom_fee').eq('code', 'G1-17').single()).data?.custom_fee) === 27000, 'iuran khusus diperbarui lewat impor');
  const p2 = await admin.from('payments').select('id');
  ok(p2.data?.length === 1, 'pembayaran tetap 1 baris');

  // berkas bukan Excel dan berkas tanpa judul
  let e1 = ''; try { await parseHouses(new TextEncoder().encode('bukan excel').buffer as ArrayBuffer); } catch (x: any) { e1 = x.message; }
  ok(e1.includes('tidak bisa dibaca'), 'berkas rusak ditolak dengan pesan jelas');
  const w2 = new ExcelJS.Workbook(); w2.addWorksheet('X').addRow(['a', 'b']);
  let e2 = ''; try { await parseHouses(await w2.xlsx.writeBuffer() as ArrayBuffer); } catch (x: any) { e2 = x.message; }
  ok(e2.includes('Judul kolom'), 'berkas tanpa judul kolom ditolak');

  // judul alternatif: Kode Rumah
  const w3 = new ExcelJS.Workbook(); const s3 = w3.addWorksheet('Warga');
  s3.addRow(['Kode Rumah', 'Nama', 'HP']); s3.addRow(['G4-21', 'Tono', '0899111222']);
  const r4 = await parseHouses(await w3.xlsx.writeBuffer() as ArrayBuffer);
  ok(r4.length === 1 && r4[0].code === 'G4-21' && r4[0].errors.length === 0, 'judul alternatif (Kode Rumah) dikenali');

  console.log(fails ? `\n${fails} PENGUJIAN GAGAL` : '\nLULUS: impor Excel berfungsi (template, validasi, simpan, impor ulang).');
  process.exit(fails ? 1 : 0);
})();
