'use client';
import { ChangeEvent, useState } from 'react';
import { sb } from '@/lib/supabase';
import { MN, errMsg, rp } from '@/lib/format';
import { useMe } from '@/lib/me';
import { ImportResult, ImportRow, MAX_ROWS, downloadTemplate, parseHouses, runImport } from '@/lib/importer';
import { ErrorBox } from '@/components/ui';

export default function Impor() {
  const me = useMe();
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [mode, setMode] = useState<'skip' | 'update'>('skip');
  const [defStart, setDefStart] = useState(1);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErr(''); setResult(null); setRows(null); setFileName(f.name);
    try { setRows(await parseHouses(await f.arrayBuffer())); } catch (x) { setErr(errMsg(x)); }
  }
  async function go() {
    if (!rows) return;
    setBusy(true); setErr('');
    try {
      setResult(await runImport(sb(), rows, { mode, canPay: me.can('payments.write'), defaultStart: defStart }));
      setRows(null);
    } catch (x) { setErr(errMsg(x)); }
    setBusy(false);
  }
  async function tpl() { try { await downloadTemplate(); } catch (x) { setErr(errMsg(x)); } }

  const ok = rows?.filter((r) => r.errors.length === 0).length ?? 0;
  const bad = (rows?.length ?? 0) - ok;

  return (
    <>
      <div className="c">
        <h2>Impor data warga dari Excel</h2>
        <p className="mu" style={{ margin: '4px 0 10px' }}>Langkah: 1) unduh template, 2) isi data warga (maksimal {MAX_ROWS} baris), 3) pilih berkasnya, 4) periksa pratinjau, 5) impor.</p>
        <div className="act" style={{ justifyContent: 'flex-start' }}>
          <button className="btn ghost" onClick={tpl}>Unduh template Excel</button>
          <label className="btn gr" style={{ margin: 0, color: '#fff', cursor: 'pointer' }}>
            Pilih berkas Excel
            <input type="file" accept=".xlsx" onChange={pick} style={{ display: 'none' }} />
          </label>
        </div>
        <div className="hint">
          Kolom: <b>Blok</b>, <b>Nomor Rumah</b>, <b>Nama Kepala Keluarga</b> (wajib), lalu <b>No. WhatsApp</b>, <b>Status</b> (Tetap/Visitor), <b>Aktif</b> (Ya/Tidak), <b>Dibayar Sampai Bulan</b>, <b>Mulai Ditagih</b> (bulan bergabung), dan <b>Iuran Khusus (Rp)</b> untuk rumah yang nominalnya berbeda, semuanya opsional.
          Contoh baris: G1 | 17 | Suyanto | 081234567890 | Tetap | Ya | Okt | Jan | 25000
        </div>
        <ErrorBox text={err} />
      </div>

      {result && (
        <div className="c">
          <div className="ok"><b>Impor selesai.</b> {result.created} warga baru, {result.updated} diperbarui, {result.skipped} dilewati (sudah ada), {result.payments} pembayaran awal dicatat per bulan.</div>
          {result.notes.map((n) => <p key={n} className="mu">{n}</p>)}
        </div>
      )}

      {rows && (
        <div className="c">
          <h2>Pratinjau: {fileName}</h2>
          <p style={{ margin: '4px 0' }}><span className="chip">{ok} siap diimpor</span> {bad > 0 && <span className="chip x">{bad} perlu diperbaiki</span>}</p>
          {bad > 0 && <p className="mu">Baris yang salah tidak akan diimpor. Perbaiki di Excel lalu pilih berkas lagi, atau lanjutkan hanya dengan baris yang benar.</p>}
          <label>Jika kolom Mulai Ditagih kosong</label>
          <select value={defStart} onChange={(e) => setDefStart(Number(e.target.value))}>
            <option value={1}>Mulai Januari (warga lama sejak awal tahun)</option>
            <option value={new Date().getMonth() + 1}>Mulai bulan berjalan (warga baru bergabung)</option>
          </select>
          <label>Jika nomor rumah sudah terdaftar</label>
          <select value={mode} onChange={(e) => setMode(e.target.value as 'skip' | 'update')}>
            <option value="skip">Lewati (data lama tidak diubah)</option>
            <option value="update">Perbarui data warga tersebut</option>
          </select>
          <div className="tw" style={{ marginTop: 10, maxHeight: 360, overflow: 'auto' }}>
            <table>
              <thead><tr><th>Baris</th><th>Rumah</th><th>Nama</th><th>Status</th><th>Mulai ditagih</th><th>Iuran</th><th>Hasil</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.line} style={r.errors.length ? { background: '#ffe3e3', color: '#8a1515' } : undefined}>
                    <td>{r.line}</td><td>{r.code}</td><td>{r.name}</td><td>{r.status}{r.active ? '' : ' (nonaktif)'}{r.paidUntil ? `, bayar s/d bln ${r.paidUntil}` : ''}</td>
                    <td>{r.start ? MN[r.start - 1] : MN[defStart - 1]}{r.start ? '' : ' (pilihan)'}</td><td>{r.fee !== null ? rp(r.fee) : 'umum'}</td><td>{r.errors.length ? r.errors.join(' ') : 'OK'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="act" style={{ justifyContent: 'space-between', marginTop: 12 }}>
            <button className="btn ghost" onClick={() => setRows(null)}>Batal</button>
            <button className="btn gr" disabled={busy || ok === 0} onClick={go}>{busy ? 'Mengimpor...' : `Impor ${ok} data`}</button>
          </div>
        </div>
      )}
    </>
  );
}
