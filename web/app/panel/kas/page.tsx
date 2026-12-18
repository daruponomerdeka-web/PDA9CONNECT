'use client';
import { FormEvent, useState } from 'react';
import { sb } from '@/lib/supabase';
import { Row, dateId, errMsg, rp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useMe } from '@/lib/me';
import { saveReportPdf, saveReportXlsx } from '@/lib/report';
import { Confirm, ErrorBox, Field, Modal } from '@/components/ui';

function ExpenseForm({ cats, onDone, onClose }: { cats: Row[]; onDone: () => void; onClose: () => void }) {
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [cat, setCat] = useState(cats[0]?.id ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('');
    const n = Math.round(Number(amount));
    if (!(n > 0)) return setErr('Nominal harus lebih dari 0.');
    setBusy(true);
    const { error } = await sb().from('expenses').insert({ description: desc.trim(), amount: n, category_id: cat ? Number(cat) : null });
    if (error) { setErr(errMsg(error)); setBusy(false); } else onDone();
  }
  return (
    <Modal onClose={onClose}>
      <h2>Catat pengeluaran</h2>
      <form onSubmit={submit}>
        <Field label="Keterangan"><input value={desc} onChange={(e) => setDesc(e.target.value)} required /></Field>
        <Field label="Kategori"><select value={cat} onChange={(e) => setCat(e.target.value)}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Nominal (Rp)"><input type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
        <div style={{ height: 10 }} /><ErrorBox text={err} />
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
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [exp, setExp] = useState(false);
  const [del, setDel] = useState<Row | null>(null);
  const [msg, setMsg] = useState('');
  const { data, err, reload } = useLoad(async () => {
    const [l, c] = await Promise.all([
      sb().from('v_cash_ledger').select('*').order('tx_date', { ascending: false }).limit(300),
      sb().from('expense_categories').select('id,name').order('name'),
    ]);
    if (l.error) throw l.error;
    return { rows: l.data as Row[], cats: (c.data ?? []) as Row[] };
  });
  const rows = data?.rows ?? [];
  const toggle = (id: string) => setSel((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function pdf() {
    const chosen = rows.filter((r) => sel.has(r.id));
    if (!chosen.length) { setMsg('Centang transaksi yang ingin dimasukkan ke laporan, atau tekan Pilih semua.'); return; }
    setMsg('');
    try { await saveReportPdf(chosen); } catch (e) { setMsg(errMsg(e)); }
  }
  async function xlsx() {
    const chosen = rows.filter((r) => sel.has(r.id));
    if (!chosen.length) { setMsg('Centang transaksi yang ingin dimasukkan ke laporan, atau tekan Pilih semua.'); return; }
    setMsg('');
    try { await saveReportXlsx(chosen); } catch (e) { setMsg(errMsg(e)); }
  }
  async function remove() {
    if (!del) return;
    const { error } = await sb().from(del.kind === 'masuk' ? 'payments' : 'expenses').delete().eq('id', del.id);
    setDel(null);
    if (error) setMsg(errMsg(error)); else { setMsg(''); reload(); }
  }

  return (
    <div className="c">
      <div className="act" style={{ justifyContent: 'space-between' }}>
        <h2>Riwayat kas</h2>
        <div className="act">
          <button className="btn sm ghost" onClick={() => setSel(new Set(rows.map((r) => r.id)))}>Pilih semua</button>
          <button className="btn sm ghost" onClick={pdf}>Laporan PDF</button>
          <button className="btn sm ghost" onClick={xlsx}>Laporan Excel</button>
          {me.can('expenses.write') && <button className="btn sm gr" onClick={() => setExp(true)}>Catat pengeluaran</button>}
        </div>
      </div>
      <small>Centang transaksi yang ingin dimasukkan ke laporan PDF atau Excel (isinya sama).</small>
      <ErrorBox text={err || msg} />
      {data && rows.length === 0 && <p className="mu">Belum ada transaksi.</p>}
      {rows.map((r) => (
        <div className="row" key={r.id}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', margin: 0, color: 'var(--tx)' }}>
            <input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
            <span><b>{r.description}</b>{r.category ? ` (${r.category})` : ''}<br /><small>{dateId(r.tx_date)}</small></span>
          </label>
          <div className="act">
            <b style={{ color: r.kind === 'masuk' ? 'var(--gr)' : '#d93a3a' }}>{r.kind === 'masuk' ? '+' : '-'}{rp(r.amount)}</b>
            {me.can('finance.delete') && <button className="btn sm red" onClick={() => setDel(r)}>Hapus</button>}
          </div>
        </div>
      ))}
      {exp && <ExpenseForm cats={data?.cats ?? []} onClose={() => setExp(false)} onDone={() => { setExp(false); reload(); }} />}
      {del && <Confirm title="Hapus transaksi ini?" text={`${del.description} - ${rp(del.amount)}. Penghapusan tercatat di riwayat audit.`} onYes={remove} onNo={() => setDel(null)} />}
    </div>
  );
}
