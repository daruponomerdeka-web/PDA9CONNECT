'use client';
import { FormEvent, useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { MN, Row, dateId, errMsg, monthOf, rp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useMe } from '@/lib/me';
import { ErrorBox, Field, Modal } from '@/components/ui';

const monthYear = (iso: string) => `${monthOf(iso)} ${iso.slice(0, 4)}`;

/** Bayar iuran: pilih bulan yang dibayar (dari yang tertua), tanggal bayar, dan nominal. */
function PayForm({ h, onDone, onClose }: { h: Row; onDone: () => void; onClose: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const { data, err: loadErr } = useLoad(async () => {
    const [m, p] = await Promise.all([
      sb().from('v_invoice_status').select('period,amount,outstanding,status').eq('house_id', h.house_id).gt('outstanding', 0).order('period'),
      sb().from('payments').select('paid_at,amount,method').eq('house_id', h.house_id).order('paid_at', { ascending: false }).limit(6),
    ]);
    if (m.error) throw m.error;
    return { months: m.data as Row[], pays: (p.data ?? []) as Row[] };
  });
  const months = data?.months ?? [];
  const [count, setCount] = useState<number | null>(null);   // jumlah bulan terpilih (dari yang tertua)
  const [custom, setCustom] = useState<string | null>(null); // nominal yang diketik manual
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState('tunai');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const n = count ?? months.length;
  const sumSel = months.slice(0, n).reduce((s, m) => s + Number(m.outstanding), 0);
  const amount = custom ?? String(sumSel);
  const pick = (i: number) => { setCustom(null); setCount(i < n ? i : i + 1); };

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('');
    const v = Math.round(Number(amount));
    if (!(v > 0)) return setErr('Nominal harus lebih dari 0.');
    if (date > today) return setErr('Tanggal bayar tidak boleh di masa depan.');
    setBusy(true);
    const { error } = await sb().from('payments').insert({ house_id: h.house_id, amount: v, paid_at: date, method, note: note.trim() || null });
    if (error) { setErr(errMsg(error)); setBusy(false); } else onDone();
  }

  return (
    <Modal onClose={onClose}>
      <h2>Bayar iuran {h.code}</h2>
      <p>{h.resident_name} · {h.status === 'tetap' ? 'Tetap' : 'Visitor'}</p>
      <ErrorBox text={loadErr} />
      {data && months.length === 0 && <p className="mu">Semua bulan sudah lunas. Pembayaran baru akan dicatat sebagai kelebihan bayar untuk tagihan berikutnya.</p>}
      {months.length > 0 && (
        <>
          <label>Bulan yang belum dibayar (centang untuk dibayar sekarang)</label>
          {months.map((m, i) => (
            <label key={m.period} className="perm" style={{ color: 'var(--tx)', fontSize: 14, margin: '4px 6px' }}>
              <input type="checkbox" checked={i < n} onChange={() => pick(i)} style={{ width: 'auto', minHeight: 0 }} />
              <span style={{ flex: 1 }}><b>{monthYear(m.period)}</b> {m.status === 'sebagian' && <small>(sudah dibayar sebagian)</small>}</span>
              <b>{rp(m.outstanding)}</b>
            </label>
          ))}
        </>
      )}
      <form onSubmit={submit}>
        <Field label="Nominal bayar (Rp), boleh diubah untuk bayar sebagian"><input type="number" min="1" value={amount} onChange={(e) => setCustom(e.target.value)} required /></Field>
        {months.length > 0 && <p className="mu" style={{ margin: '6px' }}>Terpilih {n} bulan = {rp(sumSel)}. Total tunggakan {rp(h.outstanding)}.</p>}
        <Field label="Tanggal bayar"><input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required /></Field>
        <Field label="Cara bayar"><select value={method} onChange={(e) => setMethod(e.target.value)}><option value="tunai">Tunai</option><option value="transfer">Transfer</option></select></Field>
        <Field label="Catatan (opsional)"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {data && data.pays.length > 0 && (
          <div className="hint">
            <b>Riwayat pembayaran</b>
            {data.pays.map((p, i) => <div key={i}>{dateId(p.paid_at)} - {rp(p.amount)} ({p.method})</div>)}
          </div>
        )}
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
    const [b, u] = await Promise.all([
      sb().from('v_house_balance').select('*').eq('is_active', true).order('outstanding', { ascending: false }),
      sb().from('v_invoice_status').select('house_id,period,outstanding').gt('outstanding', 0).order('period').range(0, 4999),
    ]);
    if (b.error) throw b.error;
    const unpaid: Record<string, Row[]> = {};
    (u.data ?? []).forEach((x: Row) => { (unpaid[x.house_id] ||= []).push(x); });
    return { rows: b.data as Row[], unpaid };
  });
  const list = useMemo(() => {
    const k = q.toLowerCase().replace(/\s/g, '');
    return (data?.rows ?? []).filter((h) => !k || h.code.toLowerCase().includes(k) || h.resident_name.toLowerCase().replace(/\s/g, '').includes(k));
  }, [q, data]);
  const total = (data?.rows ?? []).reduce((s, h) => s + Number(h.outstanding), 0);

  return (
    <div className="c">
      <h2>Tagihan iuran</h2>
      <small>Total belum terbayar</small>
      <div style={{ fontSize: 20, fontWeight: 800 }}>{rp(total)}</div><br />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nomor rumah atau nama" autoComplete="off" style={{ marginBottom: 6 }} />
      <ErrorBox text={err} />
      {data && list.length === 0 && <p className="mu">{data.rows.length ? 'Tidak ada rumah yang cocok.' : 'Belum ada data warga. Admin menambahkannya di menu Warga.'}</p>}
      {list.map((h) => {
        const mo = data?.unpaid[h.house_id] ?? [];
        return (
          <div className="row" key={h.house_id}>
            <div>
              <b>{h.code}</b> {h.resident_name}<br />
              {mo.length === 0 ? <small>Lunas, sudah bayar </small> : (
                <small>Kurang {mo.length} bln: {mo.slice(0, 4).map((m) => `${monthOf(m.period)} ${rp(m.outstanding)}`).join(', ')}{mo.length > 4 ? `, +${mo.length - 4} bln lagi` : ''} = </small>
              )}
              <b>{rp(mo.length ? h.outstanding : h.paid)}</b>
            </div>
            {me.can('payments.write') && <button className={`btn sm ${mo.length ? 'gr' : 'ghost'}`} onClick={() => setPay(h)}>Bayar</button>}
          </div>
        );
      })}
      {pay && <PayForm h={pay} onClose={() => setPay(null)} onDone={() => { setPay(null); reload(); }} />}
    </div>
  );
}
