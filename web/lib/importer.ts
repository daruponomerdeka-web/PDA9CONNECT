import type { SupabaseClient } from '@supabase/supabase-js';
import { MN, Row, errMsg, normHp, validHp } from './format';

export type ImportRow = {
  line: number; code: string; block: string; number: string; name: string; phone: string;
  status: 'tetap' | 'visitor'; active: boolean; paidUntil: number; start: number | null; fee: number | null; errors: string[];
};
export type ImportResult = { created: number; updated: number; skipped: number; payments: number; notes: string[] };

export const MAX_ROWS = 500;
const HEADERS = ['Blok', 'Nomor Rumah', 'Nama Kepala Keluarga', 'No. WhatsApp', 'Status', 'Aktif', 'Dibayar Sampai Bulan', 'Mulai Ditagih', 'Iuran Khusus (Rp)'];
const ALIAS: Record<string, string[]> = {
  code: ['kode rumah', 'kode'],
  block: ['blok'],
  number: ['nomor rumah', 'no rumah', 'nomor', 'no'],
  name: ['nama kepala keluarga', 'nama warga', 'nama'],
  phone: ['no whatsapp', 'nomor whatsapp', 'whatsapp', 'no wa', 'nomor wa', 'no hp', 'nomor hp', 'hp'],
  status: ['status warga', 'status'],
  active: ['iuran aktif', 'aktif'],
  paid: ['dibayar sampai bulan', 'sudah dibayar sampai bulan', 'bayar sampai bulan', 'dibayar sampai'],
  fee: ['iuran khusus rp', 'iuran khusus', 'iuran khusus per bulan', 'iuran per bulan', 'tarif khusus'],
  start: ['mulai ditagih', 'mulai tagihan', 'bulan mulai ditagih', 'mulai bulan', 'bulan bergabung'],
};
const MON = ['jan', 'feb', 'mar', 'apr', 'mei', 'jun', 'jul', 'agu', 'sep', 'okt', 'nov', 'des'];
const MON_ALT: Record<string, number> = { may: 5, aug: 8, agt: 8, oct: 10, dec: 12 };

/** Isi sel Excel apa pun (angka, teks, rumus, hyperlink, rich text) menjadi teks biasa. */
function cellText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'object') {
    const o = v as Record<string, any>;
    if (Array.isArray(o.richText)) return o.richText.map((r: any) => r.text).join('').trim();
    if ('result' in o) return cellText(o.result);
    if ('text' in o) return cellText(o.text);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return '';
  }
  return String(v).trim();
}
const normHead = (s: string) => s.toLowerCase().replace(/[.()*:]/g, ' ').replace(/\s+/g, ' ').trim();

function parseMonth(s: string): number | null {
  const t = s.toLowerCase().trim();
  if (!t || t === 'belum ada' || t === 'belum' || t === '-' || t === '0') return 0;
  if (/^\d{1,2}$/.test(t)) { const n = Number(t); return n >= 0 && n <= 12 ? n : null; }
  const k = t.slice(0, 3);
  const i = MON.indexOf(k);
  if (i >= 0) return i + 1;
  return MON_ALT[k] ?? null;
}

/** Membaca berkas Excel warga dan memeriksa setiap baris. */
export async function parseHouses(buf: ArrayBuffer): Promise<ImportRow[]> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { throw new Error('Berkas tidak bisa dibaca. Pastikan formatnya .xlsx (Excel).'); }
  const ws = wb.getWorksheet('Data Warga') ?? wb.worksheets[0];
  if (!ws) throw new Error('Berkas Excel kosong.');

  // cari baris judul kolom (10 baris pertama)
  let headRow = 0; const col: Record<string, number> = {};
  for (let r = 1; r <= Math.min(10, ws.rowCount) && !headRow; r++) {
    const map: Record<string, number> = {};
    ws.getRow(r).eachCell((c, n) => {
      const h = normHead(cellText(c.value));
      for (const [k, names] of Object.entries(ALIAS)) if (names.includes(h) && !(k in map)) map[k] = n;
    });
    if (map.name && (map.code || (map.block && map.number))) { headRow = r; Object.assign(col, map); }
  }
  if (!headRow) throw new Error('Judul kolom tidak ditemukan. Gunakan template dari tombol "Unduh template Excel" (kolom wajib: Blok, Nomor Rumah, Nama Kepala Keluarga).');

  const now = new Date().getMonth() + 1;
  const out: ImportRow[] = []; const seen = new Map<string, number>();
  for (let r = headRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (k: string) => (col[k] ? cellText(row.getCell(col[k]).value) : '');
    const vals = Object.keys(col).map(get);
    if (vals.every((v) => !v)) continue;                       // baris kosong
    if (out.length >= MAX_ROWS) throw new Error(`Maksimal ${MAX_ROWS} baris per impor. Bagi berkas menjadi beberapa bagian.`);
    const errors: string[] = [];

    let block = get('block').toUpperCase().replace(/\s/g, ''), number = get('number').toUpperCase().replace(/\s/g, '');
    if (col.code && get('code')) {
      const m = get('code').toUpperCase().replace(/\s/g, '').match(/^([A-Z0-9]{1,4})-(\d{1,4}[A-Z]?)$/);
      if (m) { block = m[1]; number = m[2]; } else errors.push('Kode rumah harus berbentuk G1-17.');
    }
    if (!/^[A-Z0-9]{1,4}$/.test(block)) errors.push('Blok harus 1-4 huruf atau angka (contoh G1).');
    if (!/^\d{1,4}[A-Z]?$/.test(number)) errors.push('Nomor rumah harus angka (contoh 17).');
    const name = get('name');
    if (!name) errors.push('Nama wajib diisi.');

    const rawPhone = get('phone'), phone = normHp(rawPhone);
    if (rawPhone && !validHp(phone)) errors.push('Nomor WhatsApp tidak valid (contoh 081234567890).');

    const st = get('status').toLowerCase();
    let status: 'tetap' | 'visitor' = 'tetap';
    if (st === 'visitor') status = 'visitor';
    else if (st && st !== 'tetap') errors.push('Status harus Tetap atau Visitor.');

    const ac = get('active').toLowerCase();
    let active = true;
    if (['tidak', 't', 'nonaktif', 'tidak aktif', '0', 'false', 'no', 'n'].includes(ac)) active = false;
    else if (ac && !['ya', 'y', 'aktif', '1', 'true', 'yes'].includes(ac)) errors.push('Kolom Aktif harus Ya atau Tidak.');

    const pu = parseMonth(get('paid'));
    if (pu === null) errors.push('Dibayar Sampai Bulan harus Jan sampai Des, atau kosong.');
    else if (pu > now) errors.push(`Dibayar Sampai Bulan melebihi bulan berjalan (${MN[now - 1]}).`);

    let start: number | null = null;
    const rawStart = get('start');
    if (rawStart) {
      const sm = parseMonth(rawStart);
      if (!sm) errors.push('Mulai Ditagih harus Jan sampai Des, atau kosong.');
      else if (sm > now) errors.push(`Mulai Ditagih melebihi bulan berjalan (${MN[now - 1]}).`);
      else start = sm;
    }
    if (start && pu && pu < start) errors.push('Dibayar Sampai Bulan lebih awal dari Mulai Ditagih.');

    let fee: number | null = null;
    const rawFee = get('fee');
    if (rawFee) {
      if (!/\d/.test(rawFee)) errors.push('Iuran Khusus harus berupa angka Rupiah (contoh 25000), atau kosong.');
      else fee = /^\d+(\.\d+)?$/.test(rawFee) ? Math.round(Number(rawFee)) : Number(rawFee.replace(/\D/g, ''));
    }

    const code = `${block}-${number}`;
    if (!errors.length) {
      if (seen.has(code)) errors.push(`Nomor rumah ganda di berkas (sama dengan baris ${seen.get(code)}).`);
      else seen.set(code, r);
    }
    out.push({ line: r, code, block, number, name, phone, status, active, paidUntil: pu ?? 0, start, fee, errors });
  }
  if (!out.length) throw new Error('Tidak ada data warga di berkas. Isi mulai baris kedua di bawah judul kolom.');
  return out;
}

/** Template Excel kosong dengan pilihan dropdown dan lembar petunjuk. */
export async function buildTemplateWorkbook() {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook(); wb.creator = 'PDA9 CONNECT';
  const ws = wb.addWorksheet('Data Warga', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [{ width: 8 }, { width: 16 }, { width: 32 }, { width: 18 }, { width: 11 }, { width: 9 }, { width: 22 }, { width: 16 }, { width: 18 }];
  HEADERS.forEach((t, i) => {
    const c = ws.getCell(1, i + 1);
    c.value = t; c.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i < 3 ? 'FF0B2A6B' : 'FF1FA84A' } };
    c.alignment = { vertical: 'middle' };
  });
  ws.getRow(1).height = 24;
  for (const n of [1, 2, 3, 4]) ws.getColumn(n).numFmt = '@';     // teks: angka 0 di depan tidak hilang
  for (let r = 2; r <= MAX_ROWS + 1; r++) {
    ws.getCell(r, 5).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Tetap,Visitor"'] };
    ws.getCell(r, 6).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Ya,Tidak"'] };
    ws.getCell(r, 7).dataValidation = { type: 'list', allowBlank: true, formulae: [`"Belum ada,${MN.join(',')}"`] };
    ws.getCell(r, 8).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${MN.join(',')}"`] };
  }
  const gd = wb.addWorksheet('Petunjuk');
  gd.columns = [{ width: 26 }, { width: 70 }];
  const lines: [string, string][] = [
    ['PETUNJUK IMPOR DATA WARGA', ''],
    ['', ''],
    ['Isi data di sheet "Data Warga" mulai baris 2. Jangan mengubah judul kolom.', ''],
    ['Kolom hijau bersifat opsional.', ''],
    ['', ''],
    ['Kolom', 'Aturan'],
    ['Blok *', 'Huruf/angka 1-4 karakter. Contoh: G1'],
    ['Nomor Rumah *', 'Angka. Contoh: 17. Gabungan Blok + Nomor menjadi kode rumah G1-17 (tidak boleh ganda).'],
    ['Nama Kepala Keluarga *', 'Contoh: Suyanto'],
    ['No. WhatsApp', 'Contoh: 081234567890 atau 6281234567890. Dipakai untuk menagih lewat WhatsApp.'],
    ['Status', 'Tetap atau Visitor. Kosong = Tetap.'],
    ['Aktif', 'Ya atau Tidak. Kosong = Ya. Tidak = tidak ditagih.'],
    ['Dibayar Sampai Bulan', 'Jan sampai Des, atau Belum ada. Contoh: Okt berarti iuran sampai Okt sudah lunas dan dicatat per bulan. Hanya berlaku untuk warga BARU.'],
    ['Iuran Khusus (Rp)', 'Opsional. Isi bila rumah membayar nominal berbeda dari aturan Tetap/Visitor, contoh 25000. Kosong = ikut aturan umum.'],
    ['Mulai Ditagih', 'Bulan mulai ditagih (Jan sampai Des). Warga yang bergabung di tengah tahun: isi bulan bergabung, tagihan dihitung mulai bulan itu. Kosong = mengikuti pilihan pada halaman Impor (bawaan Januari).'],
    ['', ''],
    ['Contoh baris', ''],
    ['G1 | 17 | Suyanto | 081234567890 | Tetap | Ya | Okt | Jan | 25000', ''],
    ['G1 | 19 | Budi Santoso | | Visitor | Ya | Belum ada | Mar |', ''],
    ['', ''],
    ['Alternatif: boleh memakai satu kolom "Kode Rumah" berisi G1-17 sebagai pengganti kolom Blok dan Nomor Rumah.', ''],
  ];
  lines.forEach((l, i) => { gd.getRow(i + 1).values = l; });
  gd.getCell('A1').font = { name: 'Arial', bold: true, size: 14 };
  gd.getRow(6).font = { bold: true };
  return wb;
}

export async function downloadTemplate() {
  const wb = await buildTemplateWorkbook();
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = url; a.download = 'Template-Impor-Warga-PDA9.xlsx';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Menyimpan baris valid ke database. mode: lewati atau perbarui warga yang sudah ada. */
export async function runImport(client: SupabaseClient, rows: ImportRow[], opts: { mode: 'skip' | 'update'; canPay: boolean; defaultStart: number }): Promise<ImportResult> {
  const valid = rows.filter((r) => r.errors.length === 0);
  const res: ImportResult = { created: 0, updated: 0, skipped: 0, payments: 0, notes: [] };

  const existing = new Map<string, string>();
  for (const part of chunk(valid.map((r) => r.code), 100)) {
    const { data, error } = await client.from('houses').select('id,code').in('code', part);
    if (error) throw error;
    (data ?? []).forEach((h: Row) => existing.set(h.code, h.id));
  }
  const yr = new Date().getFullYear();
  const startOf = (m: number) => `${yr}-${String(m).padStart(2, '0')}-01`;
  const payload = (r: ImportRow) => ({ block: r.block, number: r.number, resident_name: r.name, phone: r.phone || null, status: r.status, is_active: r.active, billing_start: startOf(r.start ?? opts.defaultStart), custom_fee: r.fee });
  const fresh = valid.filter((r) => !existing.has(r.code));
  const old = valid.filter((r) => existing.has(r.code));

  // warga baru
  const newIds = new Map<string, string>();
  for (const part of chunk(fresh, 100)) {
    const { data, error } = await client.from('houses').insert(part.map(payload)).select('id,code');
    if (error) throw new Error(`${errMsg(error)} (gagal pada kelompok data baru; ${res.created} warga sebelumnya sudah tersimpan)`);
    (data ?? []).forEach((h: Row) => newIds.set(h.code, h.id));
    res.created += part.length;
  }
  // warga yang sudah ada
  if (opts.mode === 'update') {
    for (const part of chunk(old, 10)) {
      const rs = await Promise.all(part.map((r) => client.from('houses').update({ resident_name: r.name, phone: r.phone || null, status: r.status, is_active: r.active, ...(r.start ? { billing_start: startOf(r.start) } : {}), ...(r.fee !== null ? { custom_fee: r.fee } : {}) }).eq('id', existing.get(r.code)!)));
      const bad = rs.find((x) => x.error);
      if (bad?.error) throw bad.error;
      res.updated += part.length;
    }
  } else res.skipped = old.length;

  // iuran awal: satu pembayaran per bulan, bertanggal di bulannya
  const wantPay = fresh.filter((r) => r.paidUntil > 0);
  if (wantPay.length && !opts.canPay) res.notes.push('Kolom "Dibayar Sampai Bulan" diabaikan karena akun ini tidak boleh mencatat pembayaran.');
  if (wantPay.length && opts.canPay) {
    const year = new Date().getFullYear(), today = new Date().toISOString().slice(0, 10);
    const byId = new Map(wantPay.map((r) => [newIds.get(r.code)!, r]));
    const pays: Row[] = [];
    for (const part of chunk([...byId.keys()], 50)) {
      const { data, error } = await client.from('invoices').select('house_id,period,amount').in('house_id', part).order('period');
      if (error) throw error;
      for (const i of (data ?? []) as Row[]) {
        const r = byId.get(i.house_id)!;
        if (Number(i.amount) <= 0 || Number(String(i.period).slice(5, 7)) > r.paidUntil || String(i.period).slice(0, 4) !== String(year)) continue;
        const d10 = String(i.period).slice(0, 8) + '10';
        pays.push({ house_id: i.house_id, amount: i.amount, paid_at: d10 > today ? today : d10, note: `Iuran awal (dibayar sampai ${MN[r.paidUntil - 1]})` });
      }
    }
    for (const part of chunk(pays, 500)) {
      const { error } = await client.from('payments').insert(part);
      if (error) throw new Error(`${errMsg(error)} (warga sudah tersimpan, tetapi pembayaran awalnya gagal dicatat)`);
      res.payments += part.length;
    }
    if (wantPay.some((r) => !pays.some((p) => p.house_id === newIds.get(r.code)))) res.notes.push('Sebagian warga tidak punya tagihan bernominal (iuran Rp 0), jadi pembayaran awalnya tidak dibuat.');
  }
  return res;
}
