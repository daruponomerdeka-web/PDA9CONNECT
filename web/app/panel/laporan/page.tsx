'use client';
import { useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { Row, errMsg, rp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { ColKey, REPORT_COLS, saveCustomPdf, tableOf } from '@/lib/customReport';
import { ErrorBox } from '@/components/ui';

type SortKey = 'house' | 'name' | 'outstanding' | 'months';

export default function Laporan() {
  const [title, setTitle] = useState('Laporan Tunggakan Warga');
  const [cols, setCols] = useState<ColKey[]>(['name', 'block', 'outstanding']);
  const [block, setBlock] = useState('all');
  const [status, setStatus] = useState('all');
  const [onlyDebt, setOnlyDebt] = useState(true);
  const [sort, setSort] = useState<SortKey>('house');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [orientation, setOrientation] = useState<'p' | 'l'>('p');
  const [showNo, setShowNo] = useState(true);
  const [showTotal, setShowTotal] = useState(true);
  const [showSign, setShowSign] = useState(true);
  const [msg, setMsg] = useState('');

  const { data, err } = useLoad(async () => {
    const { data, error } = await sb().from('v_house_balance').select('*').eq('is_active', true).limit(5000);
    if (error) throw error;
    return data as Row[];
  });
  const blocks = useMemo(() => [...new Set((data ?? []).map((r) => r.block as string))].sort(), [data]);

  const rows = useMemo(() => {
    const list = (data ?? []).filter((r) => (block === 'all' || r.block === block) && (status === 'all' || r.status === status) && (!onlyDebt || Number(r.outstanding) > 0));
    const val = (r: Row): string | number => sort === 'name' ? r.resident_name.toLowerCase() : sort === 'outstanding' ? Number(r.outstanding)
      : sort === 'months' ? Number(r.months_overdue) : `${r.block}-${String(parseInt(r.number)).padStart(5, '0')}${r.number}`;
    return [...list].sort((a, b) => { const x = val(a), y = val(b); const c = x < y ? -1 : x > y ? 1 : 0; return dir === 'asc' ? c : -c; });
  }, [data, block, status, onlyDebt, sort, dir]);

  const ordered = REPORT_COLS.filter((c) => cols.includes(c.key)).map((c) => c.key);   // urutan kolom tetap
  const { defs, body, total } = tableOf({ cols: ordered, rows });
  const toggle = (k: ColKey) => setCols((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const fmt = (i: number, v: string | number) => (defs[i].kind === 'money' ? rp(v as number) : String(v));
  const note = [block !== 'all' ? `Blok ${block}` : '', status !== 'all' ? (status === 'tetap' ? 'Status Tetap' : 'Status Visitor') : '', onlyDebt ? 'Hanya yang menunggak' : ''].filter(Boolean).join(', ');

  async function save() {
    if (!ordered.length) return setMsg('Pilih minimal satu kolom.');
    if (!rows.length) return setMsg('Tidak ada data pada filter ini.');
    setMsg('');
    try { await saveCustomPdf({ title: title.trim() || 'Laporan', cols: ordered, rows, orientation, showNo, showTotal, showSign, note }); }
    catch (e) { setMsg(errMsg(e)); }
  }

  return (
    <>
      <div className="c">
        <h2>Laporan PDF sesuai pilihan</h2>
        <small>Pilih kolom dan filter, periksa pratinjau, lalu simpan PDF. Untuk laporan kas, gunakan menu Kas.</small>
        <label>Judul laporan</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
        <label>Kolom yang ditampilkan</label>
        <div className="opt">
          {REPORT_COLS.map((c) => (
            <label key={c.key}><input type="checkbox" checked={cols.includes(c.key)} onChange={() => toggle(c.key)} />{c.label}</label>
          ))}
        </div>
        <div className="flt" style={{ marginTop: 6 }}>
          <div><label>Blok</label><select value={block} onChange={(e) => setBlock(e.target.value)}><option value="all">Semua blok</option>{blocks.map((b) => <option key={b} value={b}>{b}</option>)}</select></div>
          <div><label>Status warga</label><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="all">Semua</option><option value="tetap">Tetap</option><option value="visitor">Visitor</option></select></div>
          <div><label>Urutkan menurut</label><select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}><option value="house">Blok dan nomor rumah</option><option value="name">Nama</option><option value="outstanding">Jumlah tunggakan</option><option value="months">Bulan menunggak</option></select></div>
          <div><label>Arah</label><select value={dir} onChange={(e) => setDir(e.target.value as 'asc' | 'desc')}><option value="asc">Naik (A-Z, kecil-besar)</option><option value="desc">Turun (Z-A, besar-kecil)</option></select></div>
          <div><label>Kertas</label><select value={orientation} onChange={(e) => setOrientation(e.target.value as 'p' | 'l')}><option value="p">A4 potret</option><option value="l">A4 lanskap</option></select></div>
        </div>
        <div className="opt" style={{ marginTop: 4 }}>
          <label><input type="checkbox" checked={onlyDebt} onChange={(e) => setOnlyDebt(e.target.checked)} />Hanya yang menunggak</label>
          <label><input type="checkbox" checked={showNo} onChange={(e) => setShowNo(e.target.checked)} />Nomor urut</label>
          <label><input type="checkbox" checked={showTotal} onChange={(e) => setShowTotal(e.target.checked)} />Baris total</label>
          <label><input type="checkbox" checked={showSign} onChange={(e) => setShowSign(e.target.checked)} />Kolom tanda tangan</label>
        </div>
        <ErrorBox text={err || msg} />
        <div className="act" style={{ justifyContent: 'space-between', marginTop: 8 }}>
          <small>{rows.length} baris{note ? ` · ${note}` : ''}</small>
          <button className="btn gr" onClick={save}>Simpan PDF</button>
        </div>
      </div>

      <div className="c">
        <h2>Pratinjau</h2>
        {ordered.length === 0 && <p className="mu">Pilih minimal satu kolom.</p>}
        {ordered.length > 0 && rows.length === 0 && <p className="mu">Tidak ada data pada filter ini.</p>}
        {ordered.length > 0 && rows.length > 0 && (
          <div className="tw" style={{ maxHeight: 420, overflow: 'auto' }}>
            <table className="dense">
              <thead><tr>{showNo && <th className="nosort">No</th>}{defs.map((d) => <th key={d.key} className={`nosort ${d.kind !== 'text' ? 'r' : ''}`}>{d.label}</th>)}</tr></thead>
              <tbody>
                {body.slice(0, 200).map((r, n) => <tr key={n}>{showNo && <td>{n + 1}</td>}{r.map((v, i) => <td key={i} className={defs[i].kind !== 'text' ? 'r' : ''}>{fmt(i, v)}</td>)}</tr>)}
                {showTotal && <tr style={{ fontWeight: 800 }}>{showNo && <td>Total</td>}{total.map((v, i) => <td key={i} className={defs[i].kind !== 'text' ? 'r' : ''}>{i === 0 && !showNo ? 'Total' : defs[i].kind === 'text' ? '' : fmt(i, v as number)}</td>)}</tr>}
              </tbody>
            </table>
            {rows.length > 200 && <small>Pratinjau menampilkan 200 baris pertama. PDF memuat semua {rows.length} baris.</small>}
          </div>
        )}
      </div>
    </>
  );
}
