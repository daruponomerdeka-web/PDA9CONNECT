'use client';
import { useEffect, useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { MN, Row, errMsg, monthOf, rp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { Confirm, ErrorBox } from '@/components/ui';

const pad = (n: number) => String(n).padStart(2, '0');

export default function Iuran() {
  const now = new Date();
  const curMonth = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
  const options = useMemo(() => Array.from({ length: 24 }, (_, i) => {
    const y = now.getFullYear() - (i < 12 ? 0 : -1), m = i % 12;
    return { value: `${y}-${pad(m + 1)}-01`, label: `${MN[m]} ${y}` };
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [amt, setAmt] = useState({ tetap: '', visitor: '' });
  const [from, setFrom] = useState(curMonth);
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState('');
  const [preview, setPreview] = useState<Row | null>(null);
  const { data, err, reload } = useLoad(async () => {
    const [r, d, sp] = await Promise.all([
      sb().from('fee_rules').select('*').order('effective_from', { ascending: false }),
      sb().from('v_monthly_dues').select('*').order('period', { ascending: false }).limit(24),
      sb().from('houses').select('code,resident_name,custom_fee,status,is_active').not('custom_fee', 'is', null).order('code'),
    ]);
    if (r.error) throw r.error;
    return { rules: r.data as Row[], dues: (d.data ?? []) as Row[], special: (sp.data ?? []) as Row[] };
  });
  useEffect(() => {
    if (!data) return;
    const cur = (s: string) => String(data.rules.find((r) => r.status === s && r.effective_from <= curMonth)?.amount ?? '');
    setAmt({ tetap: cur('tetap'), visitor: cur('visitor') });
  }, [data, curMonth]);

  async function saveRules(): Promise<boolean> {
    const rows = (['tetap', 'visitor'] as const).map((s) => ({ status: s, amount: Math.round(Number(amt[s])), effective_from: from }));
    if (rows.some((r) => !(r.amount >= 0))) { setBad('Nominal tidak valid.'); return false; }
    const { error } = await sb().from('fee_rules').upsert(rows, { onConflict: 'status,effective_from' });
    if (error) { setBad(errMsg(error)); return false; }
    return true;
  }
  async function saveOnly() {
    setMsg(''); setBad('');
    if (await saveRules()) { setMsg('Aturan disimpan, tetapi BELUM diterapkan ke tagihan yang sudah ada. Tekan "Simpan dan terapkan ke semua warga" agar berlaku.'); reload(); }
  }
  async function saveAndPreview() {
    setMsg(''); setBad('');
    if (!(await saveRules())) return;
    const { data: r, error } = await sb().rpc('apply_fee_rules', { p_from: from, p_dry_run: true });
    if (error) return setBad(errMsg(error));
    setPreview(r as Row);
  }
  async function apply() {
    setPreview(null);
    const { data: r, error } = await sb().rpc('apply_fee_rules', { p_from: from });
    if (error) return setBad(errMsg(error));
    setMsg(`Berhasil diterapkan ke semua warga aktif: ${r.updated} tagihan diperbarui, ${r.created} tagihan baru dibuat.`);
    reload();
  }

  const past = from < curMonth;
  return (
    <>
      <div className="c">
        <h2>Aturan iuran</h2>
        <small>Nominal per bulan. Tagihan dihitung per bulan, Januari sampai bulan berjalan.</small>
        <ErrorBox text={err || bad} />
        {msg && <div className="ok" style={{ marginTop: 8 }}>{msg}</div>}
        <label>Tetap (Rp per bulan)</label>
        <input type="number" min="0" value={amt.tetap} onChange={(e) => setAmt({ ...amt, tetap: e.target.value })} />
        <label>Visitor (Rp per bulan)</label>
        <input type="number" min="0" value={amt.visitor} onChange={(e) => setAmt({ ...amt, visitor: e.target.value })} />
        <label>Berlaku mulai bulan</label>
        <select value={from} onChange={(e) => setFrom(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        <div style={{ height: 12 }} />
        <div className="act" style={{ justifyContent: 'space-between' }}>
          <button className="btn ghost" onClick={saveOnly}>Hanya simpan</button>
          <button className="btn gr" onClick={saveAndPreview}>Simpan dan terapkan ke semua warga</button>
        </div>
      </div>

      <div className="c">
        <h2>Rekap iuran per bulan</h2>
        {data && data.dues.length === 0 && <p className="mu">Belum ada tagihan. Tambahkan warga lebih dulu di menu Warga.</p>}
        {data && data.dues.length > 0 && (
          <div className="tw"><table>
            <thead><tr><th>Bulan</th><th className="r">Rumah</th><th className="r">Tagihan</th><th className="r">Terbayar</th><th className="r">Kurang</th></tr></thead>
            <tbody>{data.dues.map((d) => (
              <tr key={d.period}><td>{monthOf(d.period)} {d.period.slice(0, 4)}</td><td className="r">{d.houses}</td><td className="r">{rp(d.billed)}</td><td className="r">{rp(d.paid)}</td><td className="r">{rp(d.outstanding)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>

      <div className="c">
        <h2>Rumah dengan iuran khusus ({data?.special.length ?? 0})</h2>
        <small>Diatur per rumah di menu Warga (Ubah, kolom Iuran khusus). Rumah lain mengikuti aturan umum di atas.</small>
        {data && data.special.length === 0 && <p className="mu">Belum ada rumah dengan iuran khusus.</p>}
        {data?.special.map((h) => (
          <div className="row" key={h.code}><div><b>{h.code}</b> {h.resident_name} <small>{h.status === 'tetap' ? 'Tetap' : 'Visitor'}{h.is_active ? '' : ' · nonaktif'}</small></div><b>{rp(h.custom_fee)}</b></div>
        ))}
      </div>

      <div className="c">
        <h2>Riwayat aturan</h2>
        {data?.rules.map((r) => (
          <div className="row" key={r.id}><div>{r.status === 'tetap' ? 'Tetap' : 'Visitor'} <small>berlaku sejak {monthOf(r.effective_from)} {r.effective_from.slice(0, 4)}</small></div><b>{rp(r.amount)}</b></div>
        ))}
      </div>

      {preview && (
        <Confirm
          title="Terapkan iuran ke semua warga?"
          text={`Mulai ${monthOf(from)} ${from.slice(0, 4)}: ${preview.updated} tagihan akan diubah (selisih total ${Number(preview.delta) >= 0 ? '+' : '-'}${rp(Math.abs(Number(preview.delta)))}) dan ${preview.created} tagihan baru dibuat.${past ? ' Perhatian: bulan yang sudah lewat ikut berubah, sehingga status lunas atau kurang beberapa warga bisa berubah.' : ''}`}
          onYes={apply}
          onNo={() => setPreview(null)}
        />
      )}
    </>
  );
}
