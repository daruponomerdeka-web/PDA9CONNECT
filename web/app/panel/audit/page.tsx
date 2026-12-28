'use client';
import { sb } from '@/lib/supabase';
import { Row } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { ErrorBox } from '@/components/ui';

const ACT: Record<string, string> = { INSERT: 'Menambah', UPDATE: 'Mengubah', DELETE: 'Menghapus' };
const TBL: Record<string, string> = { houses: 'warga', payments: 'pembayaran', expenses: 'pengeluaran', fee_rules: 'aturan iuran', profiles: 'pengguna', invoices: 'tagihan', incomes: 'pemasukan manual', roles: 'role', billing_reminders: 'penagihan WA' };

export default function Audit() {
  const { data, err } = useLoad(async () => {
    const { data, error } = await sb().from('audit_log').select('id,table_name,action,new_data,old_data,created_at').order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data as Row[];
  });
  return (
    <div className="c">
      <h2>Riwayat audit</h2>
      <ErrorBox text={err} />
      {data && data.length === 0 && <p className="mu">Belum ada aktivitas.</p>}
      {data?.map((a) => {
        const d = a.new_data ?? a.old_data ?? {};
        const label = d.code || d.resident_name || d.description || d.full_name || d.name || '';
        if (a.table_name === 'invoices') {
          return (
            <div className="row" key={a.id}><div>Menerapkan aturan iuran mulai <b>{String(d.from)}</b>: {d.updated} tagihan diubah, {d.created} dibuat<br /><small>{new Date(a.created_at).toLocaleString('id-ID')}</small></div></div>
          );
        }
        return (
          <div className="row" key={a.id}>
            <div>{ACT[a.action]} {TBL[a.table_name] ?? a.table_name} {label && <b>{String(label)}</b>}<br />
              <small>{new Date(a.created_at).toLocaleString('id-ID')}</small></div>
          </div>
        );
      })}
    </div>
  );
}
