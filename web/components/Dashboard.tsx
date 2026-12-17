'use client';
import { useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { MN, Row, compact, overdueText, rp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { ErrorBox } from './ui';

function Cell({ g }: { g: Row }) {
  const n = g.months_overdue as number;
  return (
    <div className={`cell l${Math.min(n, 3)}`}>
      <b>{g.code}</b>
      <span>{g.resident_name}</span>
      <small>{n ? <>Kurang {n} bln ({overdueText(g.overdue_periods)})<br />{rp(g.outstanding)}</> : 'Lunas'}</small>
    </div>
  );
}

const RANGES = [2, 3, 6, 9, 12];

function niceMax(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** Grafik pemasukan dan pengeluaran dengan pilihan rentang 2, 3, 6, 9, atau 12 bulan. */
function Chart() {
  const [range, setRange] = useState(6);
  const { data, err } = useLoad(async () => {
    const r = await sb().rpc('public_monthly', { p_months: range });
    if (r.error) throw r.error;
    return (r.data ?? []) as Row[];
  }, [range]);
  const rows = data ?? [];
  const max = niceMax(Math.max(1, ...rows.flatMap((r) => [Number(r.income), Number(r.spending)])));
  const tin = rows.reduce((s, r) => s + Number(r.income), 0);
  const tout = rows.reduce((s, r) => s + Number(r.spending), 0);
  const showVal = rows.length <= 3;
  const label = (r: Row, i: number) => {
    const m = Number(String(r.month).slice(5, 7)) - 1;
    const yy = String(r.month).slice(2, 4);
    return <>{MN[m]}{(i === 0 || m === 0) && <><br />{yy}</>}</>;
  };

  return (
    <div className="c" style={{ margin: 0 }}>
      <h2>Pemasukan dan pengeluaran</h2>
      <div className="chips" role="group" aria-label="Rentang waktu grafik">
        {RANGES.map((n) => (
          <button key={n} className={range === n ? 'on' : ''} onClick={() => setRange(n)} aria-pressed={range === n}>{n} bln</button>
        ))}
      </div>
      <small><span style={{ color: 'var(--gr)' }}>■</span> Iuran masuk &nbsp;<span style={{ color: 'var(--br)' }}>■</span> Pengeluaran</small>
      <ErrorBox text={err} />
      <div className="chart">
        {[1, 0.75, 0.5, 0.25].map((f) => (
          <div className="gl" key={f} style={{ bottom: `${f * 100}%` }}><span>{compact(max * f)}</span></div>
        ))}
        <div className="cbars">
          {rows.map((r, i) => (
            <div className="bc" key={r.month} title={`${r.month.slice(0, 7)}: masuk ${rp(r.income)}, keluar ${rp(r.spending)}`}>
              <div className="b2">
                <i style={{ height: `${(Number(r.income) / max) * 100}%`, background: 'var(--gr)' }}>{showVal && Number(r.income) > 0 && <em>{compact(r.income)}</em>}</i>
                <i style={{ height: `${(Number(r.spending) / max) * 100}%`, background: 'var(--br)' }}>{showVal && Number(r.spending) > 0 && <em>{compact(r.spending)}</em>}</i>
              </div>
              <div className="lb">{label(r, i)}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="tot">
        <div><small>Total masuk ({rows.length} bln)</small><br /><b style={{ color: 'var(--gr)' }}>{rp(tin)}</b></div>
        <div><small>Total keluar ({rows.length} bln)</small><br /><b>{rp(tout)}</b></div>
      </div>
      <details style={{ marginTop: 10 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13 }}>Rincian per bulan</summary>
        <div className="tw" style={{ marginTop: 6 }}>
          <table>
            <thead><tr><th>Bulan</th><th style={{ textAlign: 'right' }}>Masuk</th><th style={{ textAlign: 'right' }}>Keluar</th></tr></thead>
            <tbody>
              {[...rows].reverse().map((r) => (
                <tr key={r.month}><td>{MN[Number(String(r.month).slice(5, 7)) - 1]} {String(r.month).slice(0, 4)}</td><td style={{ textAlign: 'right' }}>{rp(r.income)}</td><td style={{ textAlign: 'right' }}>{rp(r.spending)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** Dasbor transparansi: dipakai di halaman warga (tanpa login) dan di panel pengurus. */
export default function Dashboard({ withSearch = false }: { withSearch?: boolean }) {
  const [q, setQ] = useState('');
  const { data, err } = useLoad(async () => {
    const [d, g] = await Promise.all([sb().rpc('public_dashboard'), sb().rpc('public_block_grid')]);
    if (d.error) throw d.error;
    if (g.error) throw g.error;
    return { d: d.data as Row, grid: (g.data ?? []) as Row[] };
  });

  const found = useMemo(() => {
    const k = q.toLowerCase().replace(/\s/g, '');
    if (!k || !data) return [];
    return data.grid.filter((g) => g.code.toLowerCase().includes(k) || g.resident_name.toLowerCase().replace(/\s/g, '').includes(k)).slice(0, 6);
  }, [q, data]);

  const search = withSearch && (
    <div className="hero">
      <h1>Iuran lingkungan RT03/RW07 - Puri Delta Asri 9, terbuka untuk semua warga</h1>
      <p>Cari nomor rumah Anda untuk melihat status iuran tanpa perlu login.</p>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nomor rumah, contoh G1-01" autoComplete="off" />
      {q && (found.length
        ? <div className="cells" style={{ marginTop: 8 }}>{found.map((g) => <Cell key={g.code} g={g} />)}</div>
        : <p style={{ marginTop: 8 }}>{data && data.grid.length === 0 ? 'Data warga belum diisi oleh pengurus.' : 'Nomor rumah tidak ditemukan. Coba format seperti G1-17.'}</p>)}
    </div>
  );

  if (err) return <>{search}<ErrorBox text={err} /></>;
  if (!data) return <>{search}<div className="c mu">Memuat data...</div></>;

  const { d, grid } = data;
  const nt = Number(d.by_status?.tetap ?? 0), nv = Number(d.by_status?.visitor ?? 0), tot = Math.max(nt + nv, 1);
  const blocks = [...new Set(grid.map((g) => g.block as string))].sort();

  return (
    <>
      {search}
      <div style={{ height: 10 }} />
      <div className="g g4">
        <div className="st lime"><small>Saldo kas</small><b>{rp(d.balance)}</b></div>
        <div className="st"><small>Iuran masuk {MN[new Date().getMonth()]}</small><b>{rp(d.income_this_month)}</b></div>
        <div className="st"><small>Total tunggakan</small><b>{rp(d.outstanding_total)}</b></div>
        <div className="st"><small>Rumah lunas</small><b>{d.houses_paid} dari {d.houses_active}</b></div>
      </div>
      <div className="g g3" style={{ marginTop: 10 }}>
        <Chart />
        <div className="c" style={{ margin: 0 }}>
          <h2>Warga aktif iuran</h2>
          <div className="bub">
            <div style={{ width: 70 + (80 * nt) / tot, height: 70 + (80 * nt) / tot, background: 'var(--lime)', color: '#13210a', fontSize: 22 }}>{nt}<small>Tetap</small></div>
            <div style={{ width: 60 + (50 * nv) / tot, height: 60 + (50 * nv) / tot, background: '#9db7ff', color: '#0b2a6b', marginLeft: -14, fontSize: 18 }}>{nv}<small>Visitor</small></div>
          </div>
          {blocks.map((b) => {
            const x = grid.filter((g) => g.block === b), p = Math.round((x.filter((g) => g.months_overdue === 0).length / x.length) * 100);
            return (
              <div key={b}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><small>Blok {b} lunas</small><small>{p}%</small></div>
                <div className="pb"><i style={{ width: `${p}%` }} /></div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="c" style={{ marginTop: 10 }}>
        <h2>Data iuran per blok</h2>
        <div className="lg">
          <span><i style={{ background: '#d9f4e2' }} />Lunas</span><span><i style={{ background: '#fff1b3' }} />Kurang 1 bln</span>
          <span><i style={{ background: '#ffd7a6' }} />Kurang 2 bln</span><span><i style={{ background: '#ffc2c2' }} />Kurang 3 bln atau lebih</span>
        </div>
        {grid.length === 0 && <p className="mu">Belum ada data warga.</p>}
        {blocks.map((b) => (
          <div key={b}>
            <div className="bl">Blok {b}</div>
            <div className="cells">{grid.filter((g) => g.block === b).map((g) => <Cell key={g.code} g={g} />)}</div>
          </div>
        ))}
      </div>
    </>
  );
}
