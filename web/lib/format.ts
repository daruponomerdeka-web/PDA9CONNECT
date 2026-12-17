export type Row = Record<string, any>;

export const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const rp = (n: number | string | null | undefined) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
export const monthOf = (iso: string) => MN[Number(iso.slice(5, 7)) - 1];
export const dateId = (iso: string) => `${Number(iso.slice(8, 10))} ${monthOf(iso)} ${iso.slice(0, 4)}`;
export const todayId = () => new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

/** "Nov dan Des" atau "Okt s/d Des" bila lebih dari 3 bulan. */
export function overdueText(periods: string[] | null | undefined): string {
  const p = periods ?? [];
  if (p.length === 0) return '';
  if (p.length > 3) return `${monthOf(p[0])} s/d ${monthOf(p[p.length - 1])}`;
  return p.map(monthOf).join(' dan ');
}

export const normHp = (v: string) => {
  let s = (v || '').replace(/\D/g, '');
  if (s.startsWith('0')) s = '62' + s.slice(1);
  else if (s.startsWith('8')) s = '62' + s;
  return s;
};
export const validHp = (s: string) => /^62[0-9]{8,13}$/.test(s);

export function fillTemplate(tpl: string, b: Row): string {
  return tpl
    .replace(/\{nama\}/g, () => b.resident_name)
    .replace(/\{rumah\}/g, () => b.code)
    .replace(/\{bulan\}/g, () => overdueText(b.overdue_periods) || '-')
    .replace(/\{jumlah_bulan\}/g, () => String(b.months_overdue))
    .replace(/\{jumlah\}/g, () => rp(b.outstanding));
}

export function errMsg(e: unknown): string {
  const x = e as { message?: string; code?: string };
  if (x?.code === '23505') return 'Data sudah ada (nomor rumah atau nama ganda).';
  if (x?.code === '23503') return 'Data ini sudah dipakai data lain. Nonaktifkan saja, jangan dihapus.';
  if (x?.code === '42501') return 'Anda tidak punya izin untuk tindakan ini.';
  return x?.message || 'Terjadi kesalahan. Coba lagi.';
}

/** 1.250.000 -> "1,3 jt", 45.000 -> "45 rb" (untuk label grafik). */
export function compact(n: number | string): string {
  const v = Math.round(Number(n) || 0);
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',') + ' jt';
  if (v >= 1_000) return Math.round(v / 1_000) + ' rb';
  return String(v);
}
