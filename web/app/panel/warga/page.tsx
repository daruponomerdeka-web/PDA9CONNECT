'use client';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { MN, Row, errMsg, normHp, overdueText, rp, validHp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useMe } from '@/lib/me';
import { Confirm, ErrorBox, Field, Modal } from '@/components/ui';

function HouseForm({ house, canPay, onDone, onClose }: { house: Row | null; canPay: boolean; onDone: (applyFor?: Row) => void; onClose: () => void }) {
  const [f, setF] = useState({
    block: house?.block ?? '', number: house?.number ?? '', name: house?.resident_name ?? '',
    phone: house?.phone ? '0' + String(house.phone).slice(2) : '', status: house?.status ?? 'tetap',
    active: house ? house.is_active : true, notes: house?.notes ?? '', paidUntil: 0,
    fee: house?.custom_fee != null ? String(house.custom_fee) : '',
    start: house && String(house.billing_start).slice(0, 4) === String(new Date().getFullYear()) ? Number(String(house.billing_start).slice(5, 7)) : house ? 1 : new Date().getMonth() + 1,
  });
  const [startDirty, setStartDirty] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('');
    const block = f.block.trim().toUpperCase(), number = f.number.trim().toUpperCase(), phone = normHp(f.phone);
    if (!/^[A-Z0-9]{1,4}$/.test(block)) return setErr('Blok harus 1-4 huruf atau angka, contoh G1.');
    if (!/^[0-9]{1,4}[A-Z]?$/.test(number)) return setErr('Nomor rumah harus angka, contoh 17.');
    if (!f.name.trim()) return setErr('Nama kepala keluarga wajib diisi.');
    const feeTxt = f.fee.replace(/\D/g, '');
    if (f.fee.trim() !== '' && (feeTxt === '' || Number(feeTxt) < 0)) return setErr('Iuran khusus harus berupa angka Rupiah, atau kosongkan untuk mengikuti aturan umum.');
    const customFee = f.fee.trim() === '' ? null : Number(feeTxt);
    if (phone && !validHp(phone)) return setErr('Nomor WhatsApp tidak valid. Contoh: 081234567890');
    setBusy(true);
    try {
      const payload: Row = { block, number, resident_name: f.name.trim(), phone: phone || null, status: f.status, is_active: f.active, notes: f.notes.trim() || null, custom_fee: customFee };
      if (!house || startDirty) payload.billing_start = `${new Date().getFullYear()}-${String(f.start).padStart(2, '0')}-01`;
      if (house) {
        const { error } = await sb().from('houses').update(payload).eq('id', house.id);
        if (error) throw error;
        if ((house.custom_fee ?? null) !== customFee) { onDone({ id: house.id, code: house.code, resident_name: f.name.trim(), custom_fee: customFee }); return; }
      } else {
        const { data, error } = await sb().from('houses').insert(payload).select('id').single();
        if (error) throw error;
        if (f.paidUntil > 0 && canPay) {
          // Satu pembayaran per bulan, bertanggal di bulannya masing-masing (tidak menumpuk di bulan terakhir).
          const now = new Date(), year = now.getFullYear();
          const upto = `${year}-${String(f.paidUntil).padStart(2, '0')}-01`;
          const inv = await sb().from('invoices').select('period,amount').eq('house_id', data.id).lte('period', upto).order('period');
          if (inv.error) throw inv.error;
          const today = now.toISOString().slice(0, 10);
          const rows = (inv.data ?? []).filter((i: Row) => Number(i.amount) > 0).map((i: Row) => {
            const d10 = String(i.period).slice(0, 8) + '10';
            return { house_id: data.id, amount: i.amount, paid_at: d10 > today ? today : d10, note: `Iuran awal (dibayar sampai ${MN[f.paidUntil - 1]})` };
          });
          if (rows.length) {
            const { error: e2 } = await sb().from('payments').insert(rows);
            if (e2) throw e2;
          }
        }
      }
      onDone();
    } catch (x) { setErr(errMsg(x)); setBusy(false); }
  }

  return (
    <Modal onClose={onClose}>
      <h2>{house ? 'Ubah' : 'Tambah'} warga</h2>
      <form onSubmit={submit}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <Field label="Blok (contoh G1)"><input value={f.block} onChange={(e) => set('block', e.target.value)} required /></Field>
          <Field label="Nomor rumah"><input value={f.number} onChange={(e) => set('number', e.target.value)} inputMode="numeric" required /></Field>
        </div>
        <Field label="Nama kepala keluarga"><input value={f.name} onChange={(e) => set('name', e.target.value)} required /></Field>
        <Field label="Nomor WhatsApp (contoh 0812xxxxxxx)"><input type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Status warga">
          <select value={f.status} onChange={(e) => set('status', e.target.value)}><option value="tetap">Tetap</option><option value="visitor">Visitor</option></select>
        </Field>
        <Field label="Iuran khusus per bulan (Rp), opsional"><input type="number" min="0" inputMode="numeric" value={f.fee} onChange={(e) => set('fee', e.target.value)} placeholder="Kosongkan = ikut aturan umum" /></Field>
        <small style={{ display: 'block', margin: '2px 6px' }}>Isi bila rumah ini membayar nominal berbeda dari aturan Tetap/Visitor (contoh 25000). Kosongkan untuk mengikuti aturan umum.</small>
        <Field label="Iuran">
          <select value={f.active ? '1' : '0'} onChange={(e) => set('active', e.target.value === '1')}><option value="1">Aktif</option><option value="0">Nonaktif</option></select>
        </Field>
        <Field label="Mulai ditagih bulan">
          <select value={f.start} onChange={(e) => { setStartDirty(true); setF((p) => ({ ...p, start: Number(e.target.value), paidUntil: p.paidUntil && p.paidUntil < Number(e.target.value) ? 0 : p.paidUntil })); }}>
            {MN.slice(0, new Date().getMonth() + 1).map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
        <small style={{ display: 'block', margin: '2px 6px' }}>Warga baru bergabung di tengah tahun: pilih bulan bergabung, tagihan dihitung mulai bulan itu. Warga lama sejak awal tahun: pilih Jan.</small>
        {!house && canPay && (
          <Field label="Iuran sudah dibayar sampai bulan">
            <select value={f.paidUntil} onChange={(e) => set('paidUntil', Number(e.target.value))}>
              <option value={0}>Belum ada</option>
              {MN.slice(f.start - 1, new Date().getMonth() + 1).map((m, i) => <option key={m} value={f.start + i}>{m}</option>)}
            </select>
          </Field>
        )}
        <div style={{ height: 10 }} /><ErrorBox text={err} />
        <div className="act" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn ghost" onClick={onClose}>Batal</button>
          <button className="btn gr" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
        </div>
      </form>
    </Modal>
  );
}

const padm = (n: number) => String(n).padStart(2, '0');

/** Setelah iuran khusus diubah: pilih mulai bulan berapa tagihan yang sudah ada disesuaikan. */
function ApplyFee({ h, onClose }: { h: Row; onClose: () => void }) {
  const now = new Date(), yr = now.getFullYear(), cur = now.getMonth() + 1;
  const [m, setM] = useState(cur);
  const [prev, setPrev] = useState<Row | null>(null);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    sb().rpc('apply_fee_rules', { p_from: `${yr}-${padm(m)}-01`, p_dry_run: true, p_house: h.id }).then((r: { data: unknown; error: unknown }) => {
      if (!on) return;
      if (r.error) setErr(errMsg(r.error)); else { setPrev(r.data as Row); setErr(''); }
    });
    return () => { on = false; };
  }, [m, h.id, yr]);
  async function apply() {
    setBusy(true);
    const { data, error } = await sb().rpc('apply_fee_rules', { p_from: `${yr}-${padm(m)}-01`, p_house: h.id });
    setBusy(false);
    if (error) return setErr(errMsg(error));
    setDone(`Selesai: ${data.updated} tagihan diperbarui, ${data.created} dibuat.`);
  }
  return (
    <Modal onClose={onClose}>
      <h2>Terapkan iuran {h.code}?</h2>
      <p>{h.resident_name} sekarang {h.custom_fee == null ? 'mengikuti aturan umum' : <>beriuran khusus <b>{rp(h.custom_fee)}</b> per bulan</>}. Tagihan baru otomatis memakai nominal ini. Untuk tagihan yang sudah ada:</p>
      {!done && (
        <>
          <Field label="Sesuaikan tagihan mulai bulan">
            <select value={m} onChange={(e) => setM(Number(e.target.value))}>{MN.slice(0, cur).map((n, i) => <option key={n} value={i + 1}>{n} {yr}</option>)}</select>
          </Field>
          {prev && <p className="mu" style={{ margin: '6px' }}>{prev.updated} tagihan akan diubah (selisih {Number(prev.delta) >= 0 ? '+' : '-'}{rp(Math.abs(Number(prev.delta)))}), {prev.created} dibuat.{m < cur ? ' Bulan yang sudah lewat ikut berubah, sehingga status lunas atau kurang bisa berubah.' : ''}</p>}
        </>
      )}
      {done && <div className="ok">{done}</div>}
      <ErrorBox text={err} />
      <div className="act" style={{ justifyContent: 'space-between', marginTop: 8 }}>
        <button className="btn ghost" onClick={onClose}>{done ? 'Tutup' : 'Nanti saja'}</button>
        {!done && <button className="btn gr" disabled={busy || !prev} onClick={apply}>{busy ? 'Menerapkan...' : 'Terapkan'}</button>}
      </div>
    </Modal>
  );
}

export default function Warga() {
  const me = useMe();
  const [q, setQ] = useState('');
  const [form, setForm] = useState<Row | null | undefined>(undefined);
  const [del, setDel] = useState<Row | null>(null);
  const [applyFor, setApplyFor] = useState<Row | null>(null);
  const [msg, setMsg] = useState('');
  const { data, err, reload } = useLoad(async () => {
    const [h, b] = await Promise.all([
      sb().from('houses').select('*'),
      sb().from('v_house_balance').select('code,outstanding,months_overdue,overdue_periods'),
    ]);
    if (h.error) throw h.error;
    const bal: Record<string, Row> = {};
    (b.data ?? []).forEach((x: Row) => { bal[x.code] = x; });
    const houses = (h.data as Row[]).sort((a, c) => a.block.localeCompare(c.block) || parseInt(a.number) - parseInt(c.number));
    return { houses, bal };
  });
  const list = useMemo(() => {
    const k = q.toLowerCase().replace(/\s/g, '');
    return (data?.houses ?? []).filter((h) => !k || h.code.toLowerCase().includes(k) || h.resident_name.toLowerCase().replace(/\s/g, '').includes(k));
  }, [q, data]);

  async function remove() {
    if (!del) return;
    const { error } = await sb().from('houses').delete().eq('id', del.id);
    setDel(null);
    if (error) setMsg(errMsg(error)); else { setMsg(''); reload(); }
  }

  return (
    <div className="c">
      <div className="act" style={{ justifyContent: 'space-between' }}>
        <h2>Data warga</h2>
        {me.can('houses.write') && <button className="btn sm gr" onClick={() => setForm(null)}>Tambah warga</button>}
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nomor rumah atau nama" autoComplete="off" style={{ marginBottom: 6 }} />
      <ErrorBox text={err || msg} />
      {data && list.length === 0 && <p className="mu">{data.houses.length ? 'Tidak ada data. Ubah kata kunci pencarian.' : 'Belum ada data warga. Tekan Tambah warga untuk mulai.'}</p>}
      {list.map((h) => {
        const b = data?.bal[h.code];
        return (
          <div className="row" key={h.id}>
            <div>
              <b>{h.code}</b> {h.resident_name}<br />
              <span className={`chip ${h.status === 'tetap' ? 't' : 'v'}`}>{h.status === 'tetap' ? 'Tetap' : 'Visitor'}</span>{' '}
              {!h.is_active && <span className="chip x">Nonaktif</span>}{' '}
              {h.custom_fee != null && <span className="chip v">Iuran khusus {rp(h.custom_fee)}</span>}{' '}
              {String(h.billing_start).slice(0, 4) === String(new Date().getFullYear()) && String(h.billing_start).slice(5, 7) !== '01' && <small>mulai ditagih {MN[Number(String(h.billing_start).slice(5, 7)) - 1]} · </small>}
              <small>{b && b.months_overdue > 0 ? `Kurang ${rp(b.outstanding)} (${overdueText(b.overdue_periods)})` : 'Lunas'}</small>
            </div>
            {me.can('houses.write') && (
              <div className="act">
                <button className="btn sm ghost" onClick={() => setForm(h)}>Ubah</button>
                <button className="btn sm red" onClick={() => setDel(h)}>Hapus</button>
              </div>
            )}
          </div>
        );
      })}
      {form !== undefined && <HouseForm house={form} canPay={me.can('payments.write')} onClose={() => setForm(undefined)} onDone={(a) => { setForm(undefined); reload(); if (a) setApplyFor(a); }} />}
      {applyFor && <ApplyFee h={applyFor} onClose={() => { setApplyFor(null); reload(); }} />}
      {del && <Confirm title={`Hapus ${del.code}?`} text="Warga yang sudah punya pembayaran tidak bisa dihapus. Nonaktifkan saja agar riwayat tetap utuh." onYes={remove} onNo={() => setDel(null)} />}
    </div>
  );
}
