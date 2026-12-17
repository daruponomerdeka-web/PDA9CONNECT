'use client';
import { FormEvent, useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { Row, errMsg, overdueText, rp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useMe } from '@/lib/me';
import { ErrorBox, Field, Modal } from '@/components/ui';

function PayForm({ h, onDone, onClose }: { h: Row; onDone: () => void; onClose: () => void }) {
  const [amount, setAmount] = useState(String(h.outstanding || ''));
  const [method, setMethod] = useState('tunai');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('');
    const n = Math.round(Number(amount));
    if (!(n > 0)) return setErr('Nominal harus lebih dari 0.');
    setBusy(true);
    const { error } = await sb().from('payments').insert({ house_id: h.house_id, amount: n, method, note: note.trim() || null });
    if (error) { setErr(errMsg(error)); setBusy(false); } else onDone();
  }
  return (
    <Modal onClose={onClose}>
      <h2>Bayar iuran {h.code}</h2>
      <p>{h.resident_name} · {h.status === 'tetap' ? 'Tetap' : 'Visitor'}<br />
        {h.months_overdue > 0 ? <>Kurang <b>{rp(h.outstanding)}</b> ({h.months_overdue} bln: {overdueText(h.overdue_periods)})</> : 'Tidak ada tunggakan.'}</p>
      <form onSubmit={submit}>
        <Field label="Nominal bayar (Rp)"><input type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
        <p className="mu" style={{ margin: '6px' }}>Boleh bayar sebagian dari tunggakan.</p>
        <Field label="Cara bayar"><select value={method} onChange={(e) => setMethod(e.target.value)}><option value="tunai">Tunai</option><option value="transfer">Transfer</option></select></Field>
        <Field label="Catatan (opsional)"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div style={{ height: 10 }} /><ErrorBox text={err} />
        <div className="act" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn ghost" onClick={onClose}>Batal</button>
          <button className="btn gr" disabled={busy}>{busy ? 'Menyimpan...' : 'Catat pembayaran'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Tagihan() {
  const me = useMe();
  const [q, setQ] = useState('');
  const [pay, setPay] = useState<Row | null>(null);
  const { data, err, reload } = useLoad(async () => {
    const { data, error } = await sb().from('v_house_balance').select('*').eq('is_active', true).order('outstanding', { ascending: false });
    if (error) throw error;
    return data as Row[];
  });
  const list = useMemo(() => {
    const k = q.toLowerCase().replace(/\s/g, '');
    return (data ?? []).filter((h) => !k || h.code.toLowerCase().includes(k) || h.resident_name.toLowerCase().replace(/\s/g, '').includes(k));
  }, [q, data]);
  const total = (data ?? []).reduce((s, h) => s + Number(h.outstanding), 0);

  return (
    <div className="c">
      <h2>Tagihan iuran</h2>
      <small>Total belum terbayar</small>
      <div style={{ fontSize: 20, fontWeight: 800 }}>{rp(total)}</div><br />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nomor rumah atau nama" autoComplete="off" style={{ marginBottom: 6 }} />
      <ErrorBox text={err} />
      {data && list.length === 0 && <p className="mu">{data.length ? 'Tidak ada rumah yang cocok.' : 'Belum ada data warga. Admin menambahkannya di menu Warga.'}</p>}
      {list.map((h) => (
        <div className="row" key={h.house_id}>
          <div>
            <b>{h.code}</b> {h.resident_name}<br />
            <small>{h.months_overdue ? `Kurang ${h.months_overdue} bln (${overdueText(h.overdue_periods)}) = ` : 'Lunas, sudah bayar '}</small>
            <b>{rp(h.months_overdue ? h.outstanding : h.paid)}</b>
          </div>
          {me.can('payments.write') && <button className={`btn sm ${h.months_overdue ? 'gr' : 'ghost'}`} onClick={() => setPay(h)}>Bayar</button>}
        </div>
      ))}
      {pay && <PayForm h={pay} onClose={() => setPay(null)} onDone={() => { setPay(null); reload(); }} />}
    </div>
  );
}
