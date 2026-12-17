'use client';
import { useEffect, useState } from 'react';
import { sb } from '@/lib/supabase';
import { Row, errMsg, rp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { ErrorBox } from '@/components/ui';

export default function Iuran() {
  const [amt, setAmt] = useState({ tetap: '', visitor: '' });
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState('');
  const { data, err, reload } = useLoad(async () => {
    const { data, error } = await sb().from('fee_rules').select('*').order('effective_from', { ascending: false });
    if (error) throw error;
    return data as Row[];
  });
  useEffect(() => {
    if (!data) return;
    const cur = (s: string) => String(data.find((r) => r.status === s)?.amount ?? '');
    setAmt({ tetap: cur('tetap'), visitor: cur('visitor') });
  }, [data]);

  async function save() {
    setMsg(''); setBad('');
    const period = new Date().toISOString().slice(0, 8) + '01';
    const rows = (['tetap', 'visitor'] as const).map((s) => ({ status: s, amount: Math.round(Number(amt[s])), effective_from: period }));
    if (rows.some((r) => !(r.amount >= 0))) return setBad('Nominal tidak valid.');
    const { error } = await sb().from('fee_rules').upsert(rows, { onConflict: 'status,effective_from' });
    if (error) return setBad(errMsg(error));
    setMsg('Aturan iuran disimpan. Berlaku untuk tagihan bulan ini dan seterusnya.');
    reload();
  }
  async function generate() {
    setMsg(''); setBad('');
    const { data: n, error } = await sb().rpc('generate_invoices');
    if (error) return setBad(errMsg(error));
    setMsg(`${n} tagihan baru dibuat.`);
  }

  return (
    <>
      <div className="c">
        <h2>Aturan iuran</h2>
        <small>Nominal per bulan. Tagihan dihitung 12 bulan per tahun. Perubahan berlaku mulai bulan ini.</small>
        <ErrorBox text={err || bad} />
        {msg && <div className="ok" style={{ marginTop: 8 }}>{msg}</div>}
        <label>Tetap (Rp per bulan)</label>
        <input type="number" min="0" value={amt.tetap} onChange={(e) => setAmt({ ...amt, tetap: e.target.value })} />
        <label>Visitor (Rp per bulan)</label>
        <input type="number" min="0" value={amt.visitor} onChange={(e) => setAmt({ ...amt, visitor: e.target.value })} />
        <div style={{ height: 10 }} />
        <button className="btn gr" onClick={save}>Simpan aturan</button>
      </div>
      <div className="c">
        <h2>Buat tagihan bulanan</h2>
        <p className="mu" style={{ margin: '4px 0 8px' }}>Membuat tagihan Januari sampai bulan ini untuk semua rumah aktif. Aman dijalankan berulang, tagihan tidak akan ganda.</p>
        <button className="btn" onClick={generate}>Buat tagihan sekarang</button>
      </div>
      <div className="c">
        <h2>Riwayat aturan</h2>
        {data?.map((r) => (
          <div className="row" key={r.id}><div>{r.status === 'tetap' ? 'Tetap' : 'Visitor'} <small>berlaku sejak {r.effective_from}</small></div><b>{rp(r.amount)}</b></div>
        ))}
      </div>
    </>
  );
}
