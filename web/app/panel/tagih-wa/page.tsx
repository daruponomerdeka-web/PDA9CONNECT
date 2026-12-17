'use client';
import { useEffect, useState } from 'react';
import { sb } from '@/lib/supabase';
import { Row, errMsg, fillTemplate, overdueText, rp } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useMe } from '@/lib/me';
import { ErrorBox, Modal } from '@/components/ui';

function WaModal({ b, tpl, onClose, onSent }: { b: Row; tpl: string; onClose: () => void; onSent: () => void }) {
  const [msg, setMsg] = useState(fillTemplate(tpl, b));
  const [note, setNote] = useState('');
  const url = `https://wa.me/${b.phone}?text=${encodeURIComponent(msg)}`;

  async function logSent() {
    const { error } = await sb().from('billing_reminders').insert({ house_id: b.house_id, message: msg, outstanding: b.outstanding, months_overdue: b.months_overdue });
    if (error) setNote(errMsg(error)); else onSent();
  }
  async function copy() {
    try { await navigator.clipboard.writeText(msg); setNote('Teks disalin.'); } catch { setNote('Blok teks lalu salin manual.'); }
  }
  return (
    <Modal onClose={onClose}>
      <h2>Tagih {b.code}</h2>
      <small>{b.resident_name} - WA +{b.phone}</small>
      <label>Pesan (boleh diubah sebelum dikirim)</label>
      <textarea value={msg} onChange={(e) => setMsg(e.target.value)} />
      <p className="mu" style={{ margin: '6px 4px' }}>{note}</p>
      <div className="act" style={{ justifyContent: 'space-between' }}>
        <button className="btn ghost" onClick={onClose}>Batal</button>
        <button className="btn ghost" onClick={copy}>Salin teks</button>
        <a className="btn gr" href={url} target="_blank" rel="noopener noreferrer" onClick={logSent}>Buka WhatsApp</a>
      </div>
    </Modal>
  );
}

export default function TagihWa() {
  const me = useMe();
  const [tpl, setTpl] = useState('');
  const [saved, setSaved] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const { data, err, reload } = useLoad(async () => {
    const [b, t, r] = await Promise.all([
      sb().from('v_house_balance').select('*').eq('is_active', true).gt('outstanding', 0).order('outstanding', { ascending: false }),
      sb().from('message_templates').select('body').eq('code', 'wa_tagihan').maybeSingle(),
      sb().from('billing_reminders').select('house_id,sent_at').order('sent_at', { ascending: false }).limit(500),
    ]);
    if (b.error) throw b.error;
    const last: Record<string, string> = {};
    (r.data ?? []).forEach((x: Row) => { if (!last[x.house_id]) last[x.house_id] = x.sent_at; });
    return { rows: b.data as Row[], body: (t.data?.body ?? '') as string, last };
  });
  useEffect(() => { if (data) setTpl(data.body); }, [data]);

  async function saveTpl() {
    const { error } = await sb().from('message_templates').update({ body: tpl, updated_by: me.id, updated_at: new Date().toISOString() }).eq('code', 'wa_tagihan');
    setSaved(error ? errMsg(error) : 'Template disimpan.');
  }

  return (
    <>
      <div className="c">
        <h2>Pesan penagihan WhatsApp</h2>
        <small>Kata pengganti: {'{nama} {rumah} {bulan} {jumlah_bulan} {jumlah}'}</small>
        <textarea value={tpl} onChange={(e) => setTpl(e.target.value)} style={{ marginTop: 6 }} />
        <button className="btn gr" style={{ marginTop: 8 }} onClick={saveTpl}>Simpan template</button>
        {saved && <p className="mu" style={{ margin: '6px 4px' }}>{saved}</p>}
      </div>
      <div className="c">
        <h2>Warga yang perlu ditagih ({data?.rows.length ?? 0})</h2>
        <ErrorBox text={err} />
        {data && data.rows.length === 0 && <p className="mu">Tidak ada tunggakan. Semua warga aktif sudah lunas.</p>}
        {data?.rows.map((b) => (
          <div className="row" key={b.house_id}>
            <div>
              <b>{b.code}</b> {b.resident_name}<br />
              <small>Kurang {b.months_overdue} bln ({overdueText(b.overdue_periods)}) = </small><b>{rp(b.outstanding)}</b><br />
              <small>{b.phone ? `WA +${b.phone}` : 'Nomor WA belum diisi (ubah di menu Warga)'}
                {data.last[b.house_id] ? ` - terakhir ditagih ${new Date(data.last[b.house_id]).toLocaleDateString('id-ID')}` : ''}</small>
            </div>
            <button className="btn sm gr" disabled={!b.phone} onClick={() => setOpen(b)}>Tagih</button>
          </div>
        ))}
      </div>
      {open && <WaModal b={open} tpl={tpl || data?.body || ''} onClose={() => setOpen(null)} onSent={reload} />}
    </>
  );
}
