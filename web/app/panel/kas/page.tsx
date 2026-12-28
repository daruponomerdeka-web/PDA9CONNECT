'use client';
import { FormEvent, useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { Row, dateId, errMsg, rp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useMe } from '@/lib/me';
import { saveReportPdf, saveReportXlsx } from '@/lib/report';
import { Confirm, ErrorBox, Field, Modal } from '@/components/ui';

type SortKey = 'tx_date' | 'description' | 'category' | 'masuk' | 'keluar';
const today = () => new Date().toISOString().slice(0, 10);
const catLabel = (r: Row) => (r.source === 'iuran' ? 'Iuran' : r.source === 'pemasukan' ? 'Pemasukan manual' : r.category || 'Pengeluaran');
const TABLE: Record<string, string> = { iuran: 'payments', pemasukan: 'incomes', pengeluaran: 'expenses' };

/** Ambil seluruh buku kas pada rentang tanggal (per 1000 baris). */
async function fetchLedger(from: string, to: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb().from('v_cash_ledger').select('*').gte('tx_date', from).lte('tx_date', to)
      .order('tx_date', { ascending: false }).order('id').range(i, i + 999);
    if (error) throw error;
    out.push(...((data ?? []) as Row[]));
    if ((data?.length ?? 0) < 1000) break;
  }
  return out;
}

function MoneyForm({ kind, cats, onDone, onClose }: { kind: 'masuk' | 'keluar'; cats: Row[]; onDone: () => void; onClose: () => void }) {
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [cat, setCat] = useState(cats[0]?.id ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('');
    const n = Math.round(Number(amount));
    if (!(n > 0)) return setErr('Nominal harus lebih dari 0.');
    if (date > today()) return setErr('Tanggal tidak boleh di masa depan.');
    if (!desc.trim()) return setErr('Keterangan wajib diisi.');
    setBusy(true);
    const { error } = kind === 'masuk'
      ? await sb().from('incomes').insert({ description: desc.trim(), amount: n, received_at: date })
      : await sb().from('expenses').insert({ description: desc.trim(), amount: n, spent_at: date, category_id: cat ? Number(cat) : null });
    if (error) { setErr(errMsg(error)); setBusy(false); } else onDone();
  }
  return (
    <Modal onClose={onClose}>
      <h2>{kind === 'masuk' ? 'Catat pemasukan manual' : 'Catat pengeluaran'}</h2>
      <form onSubmit={submit}>
        <Field label="Tanggal pencatatan"><input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} required /></Field>
        {kind === 'keluar' && <Field label="Kategori"><select value={cat} onChange={(e) => setCat(e.target.value)}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        <Field label="Keterangan"><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={kind === 'masuk' ? 'Contoh: Donasi warga, sewa balai' : 'Contoh: Beli sapu dan kantong sampah'} required /></Field>
        <Field label="Nominal (Rp)"><input type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
        <div style={{ height: 8 }} /><ErrorBox text={err} />
        <div className="act" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn ghost" onClick={onClose}>Batal</button>
          <button className="btn gr" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Kas() {
  const me = useMe();
  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(today());
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [cat, setCat] = useState('all');
  const [sort, setSort] = useState<SortKey>('tx_date');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<'masuk' | 'keluar' | null>(null);
  const [del, setDel] = useState<Row | null>(null);
  const [msg, setMsg] = useState('');

  const { data, err, reload } = useLoad(async () => {
    const [rows, c] = await Promise.all([fetchLedger(from, to), sb().from('expense_categories').select('id,name').order('name')]);
    return { rows, cats: (c.data ?? []) as Row[] };
  }, [from, to]);

  const cats = useMemo(() => [...new Set((data?.rows ?? []).map(catLabel))].sort(), [data]);
  const shown = useMemo(() => {
    const k = q.toLowerCase().trim();
    const list = (data?.rows ?? []).filter((r) =>
      (kind === 'all' || r.kind === kind) && (cat === 'all' || catLabel(r) === cat) &&
      (!k || `${r.description} ${r.house_code ?? ''} ${catLabel(r)}`.toLowerCase().includes(k)));
    const val = (r: Row): string | number => sort === 'tx_date' ? r.tx_date : sort === 'description' ? r.description.toLowerCase()
      : sort === 'category' ? catLabel(r).toLowerCase() : sort === 'masuk' ? (r.kind === 'masuk' ? Number(r.amount) : -1) : (r.kind === 'keluar' ? Number(r.amount) : -1);
    return [...list].sort((a, b) => { const x = val(a), y = val(b); const c = x < y ? -1 : x > y ? 1 : 0; return dir === 'asc' ? c : -c; });
  }, [data, q, kind, cat, sort, dir]);

  const tin = shown.filter((r) => r.kind === 'masuk').reduce((s, r) => s + Number(r.amount), 0);
  const tout = shown.filter((r) => r.kind === 'keluar').reduce((s, r) => s + Number(r.amount), 0);
  const sortBy = (k: SortKey) => { if (sort === k) setDir(dir === 'asc' ? 'desc' : 'asc'); else { setSort(k); setDir(k === 'tx_date' || k === 'masuk' || k === 'keluar' ? 'desc' : 'asc'); } };
  const th = (k: SortKey, label: string, cls = '') => <th className={cls} onClick={() => sortBy(k)} title="Klik untuk mengurutkan">{label}{sort === k ? (dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>;
  const toggle = (id: string) => setSel((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const chosen = () => shown.filter((r) => sel.has(r.id));

  async function report(fn: (rows: Row[]) => Promise<void>) {
    const rows = chosen();
    if (!rows.length) { setMsg('Centang transaksi yang ingin dimasukkan ke laporan, atau tekan Pilih semua.'); return; }
    setMsg('');
    try { await fn(rows); } catch (e) { setMsg(errMsg(e)); }
  }
  async function remove() {
    if (!del) return;
    const { error } = await sb().from(TABLE[del.source]).delete().eq('id', del.id);
    setDel(null);
    if (error) setMsg(errMsg(error)); else { setMsg(''); reload(); }
  }

  return (
    <div className="c">
      <div className="act" style={{ justifyContent: 'space-between' }}>
        <h2>Riwayat kas</h2>
        <div className="act">
          {me.can('payments.write') && <button className="btn sm gr" onClick={() => setForm('masuk')}>Catat pemasukan</button>}
          {me.can('expenses.write') && <button className="btn sm gr" onClick={() => setForm('keluar')}>Catat pengeluaran</button>}
        </div>
      </div>
      <div className="flt">
        <div><label>Dari tanggal</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label>Sampai tanggal</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div><label>Jenis</label><select value={kind} onChange={(e) => setKind(e.target.value)}><option value="all">Semua</option><option value="masuk">Pemasukan</option><option value="keluar">Pengeluaran</option></select></div>
        <div><label>Kategori</label><select value={cat} onChange={(e) => setCat(e.target.value)}><option value="all">Semua</option>{cats.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div><label>Cari keterangan</label><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ketik kata kunci" autoComplete="off" /></div>
      </div>
      <div className="sumrow">
        <span>{shown.length} transaksi</span>
        <span>Masuk <b style={{ color: 'var(--gr)' }}>{rp(tin)}</b></span>
        <span>Keluar <b style={{ color: '#d93a3a' }}>{rp(tout)}</b></span>
        <span>Selisih <b>{rp(tin - tout)}</b></span>
      </div>
      <div className="act" style={{ justifyContent: 'flex-start', margin: '2px 0 4px' }}>
        <button className="btn sm ghost" onClick={() => setSel(new Set(shown.map((r) => r.id)))}>Pilih semua</button>
        <button className="btn sm ghost" onClick={() => setSel(new Set())}>Kosongkan</button>
        <button className="btn sm ghost" onClick={() => report(saveReportPdf)}>Laporan PDF</button>
        <button className="btn sm ghost" onClick={() => report(saveReportXlsx)}>Laporan Excel</button>
        {sel.size > 0 && <small>{sel.size} dipilih</small>}
      </div>
      <ErrorBox text={err || msg} />
      {data && shown.length === 0 && <p className="mu">Tidak ada transaksi pada filter ini.</p>}
      {shown.length > 0 && (
        <div className="tw" style={{ maxHeight: 520, overflow: 'auto' }}>
          <table className="dense">
            <thead><tr>
              <th className="nosort" />
              {th('tx_date', 'Tanggal')}{th('description', 'Keterangan')}{th('category', 'Kategori')}{th('masuk', 'Masuk', 'r')}{th('keluar', 'Keluar', 'r')}
              {me.can('finance.delete') && <th className="nosort" />}
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className={sel.has(r.id) ? 'sel' : ''}>
                  <td><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label="Pilih transaksi" /></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{dateId(r.tx_date)}</td>
                  <td>{r.description}</td>
                  <td>{catLabel(r)}</td>
                  <td className="r" style={{ color: 'var(--gr)' }}>{r.kind === 'masuk' ? rp(r.amount) : ''}</td>
                  <td className="r" style={{ color: '#d93a3a' }}>{r.kind === 'keluar' ? rp(r.amount) : ''}</td>
                  {me.can('finance.delete') && <td><button className="btn sm red" style={{ minHeight: 22, padding: '0 8px' }} onClick={() => setDel(r)} aria-label="Hapus">×</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {form && <MoneyForm kind={form} cats={data?.cats ?? []} onClose={() => setForm(null)} onDone={() => { setForm(null); reload(); }} />}
      {del && <Confirm title="Hapus transaksi ini?" text={`${del.description} - ${rp(del.amount)}. Penghapusan tercatat di riwayat audit.`} onYes={remove} onNo={() => setDel(null)} />}
    </div>
  );
}
