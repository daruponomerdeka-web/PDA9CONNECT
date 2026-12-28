import { Row, overdueText, rp, todayId } from './format';

export type ColKey = 'name' | 'block' | 'code' | 'status' | 'phone' | 'fee' | 'months' | 'which' | 'billed' | 'paid' | 'outstanding';
export type ColDef = { key: ColKey; label: string; kind: 'text' | 'num' | 'money'; get: (r: Row) => string | number };

/** Kolom yang bisa dipilih pada laporan warga. */
export const REPORT_COLS: ColDef[] = [
  { key: 'name', label: 'Nama', kind: 'text', get: (r) => r.resident_name },
  { key: 'block', label: 'Blok', kind: 'text', get: (r) => r.block },
  { key: 'code', label: 'Kode Rumah', kind: 'text', get: (r) => r.code },
  { key: 'status', label: 'Status', kind: 'text', get: (r) => (r.status === 'tetap' ? 'Tetap' : 'Visitor') },
  { key: 'phone', label: 'No. WhatsApp', kind: 'text', get: (r) => (r.phone ? '0' + String(r.phone).slice(2) : '') },
  { key: 'fee', label: 'Iuran per Bulan', kind: 'money', get: (r) => Number(r.monthly_fee ?? 0) },
  { key: 'months', label: 'Bulan Menunggak', kind: 'num', get: (r) => Number(r.months_overdue) },
  { key: 'which', label: 'Bulan Belum Dibayar', kind: 'text', get: (r) => overdueText(r.overdue_periods) },
  { key: 'billed', label: 'Total Tagihan', kind: 'money', get: (r) => Number(r.billed) },
  { key: 'paid', label: 'Total Dibayar', kind: 'money', get: (r) => Number(r.paid) },
  { key: 'outstanding', label: 'Jumlah Tunggakan', kind: 'money', get: (r) => Number(r.outstanding) },
];

export type CustomOpts = {
  title: string; cols: ColKey[]; rows: Row[]; orientation: 'p' | 'l';
  showNo: boolean; showTotal: boolean; showSign: boolean; note?: string;
};

/** Isi tabel (tanpa kolom No) dan baris total, dipakai untuk pratinjau dan PDF. */
export function tableOf(o: Pick<CustomOpts, 'cols' | 'rows'>) {
  const defs = o.cols.map((k) => REPORT_COLS.find((c) => c.key === k)!).filter(Boolean);
  const body = o.rows.map((r) => defs.map((d) => d.get(r)));
  const total = defs.map((d) => (d.kind === 'text' ? '' : o.rows.reduce((s, r) => s + Number(d.get(r)), 0)));
  return { defs, body, total };
}
const fmt = (d: ColDef, v: string | number) => (d.kind === 'money' ? rp(v as number) : String(v));

/** Susun PDF laporan sesuai pilihan pengguna. logo = data URL PNG (opsional). */
export async function buildCustomPdf(o: CustomOpts, logo?: string | null) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: o.orientation === 'l' ? 'landscape' : 'portrait' });
  const W = doc.internal.pageSize.getWidth(), Hh = doc.internal.pageSize.getHeight();
  const { defs, body, total } = tableOf(o);

  doc.setFillColor(11, 42, 107); doc.rect(0, 0, W, 76, 'F');
  doc.setFillColor(31, 168, 74); doc.rect(0, 76, W, 5, 'F');
  if (logo) { doc.setFillColor(255, 255, 255); doc.roundedRect(W - 110, 10, 70, 56, 8, 8, 'F'); doc.addImage(logo, 'PNG', W - 104, 16, 58, 38); }
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.text('PDA9 CONNECT', 40, 38);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.text('Puri Delta Asri 9 - Smart Community Platform', 40, 56);
  doc.setTextColor(15, 26, 51); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(o.title.toUpperCase(), 40, 118);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(102, 114, 138);
  doc.text(`Dicetak ${todayId()}  |  ${o.rows.length} baris${o.note ? '  |  ' + o.note : ''}`, 40, 134);

  const right = (i: number) => defs[i].kind !== 'text';
  const head: any[] = defs.map((d, i) => (right(i) ? { content: d.label, styles: { halign: 'right' } } : d.label));
  const rowsOut: any[][] = body.map((r, n) => [...(o.showNo ? [n + 1] : []), ...r.map((v, i) => fmt(defs[i], v))]);
  const foot: any[][] = o.showTotal ? [[...(o.showNo ? ['Total'] : []), ...total.map((v, i) => {
    const d = defs[i];
    const txt = i === 0 && !o.showNo ? 'Total' : d.kind === 'text' ? '' : fmt(d, v as number);
    return right(i) ? { content: txt, styles: { halign: 'right' } } : txt;
  })]] : [];
  const colStyles: Record<number, any> = {};
  defs.forEach((d, i) => { const idx = i + (o.showNo ? 1 : 0); if (right(i)) colStyles[idx] = { halign: 'right' }; });
  if (o.showNo) colStyles[0] = { cellWidth: 28 };

  autoTable(doc, {
    startY: 150, theme: 'grid',
    styles: { fontSize: 9, cellPadding: 4, lineColor: [210, 216, 228], textColor: [15, 26, 51] },
    headStyles: { fillColor: [11, 42, 107], textColor: 255 },
    alternateRowStyles: { fillColor: [245, 247, 251] },
    head: [[...(o.showNo ? ['No'] : []), ...head]], body: rowsOut, foot,
    footStyles: { fillColor: [223, 242, 90], textColor: [19, 33, 10], fontStyle: 'bold' }, showFoot: 'lastPage',
    columnStyles: colStyles, margin: { left: 40, right: 40 },
  });

  if (o.showSign) {
    let y = (doc as any).lastAutoTable.finalY + 30;
    if (y > Hh - 150) { doc.addPage(); y = 60; }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(15, 26, 51); doc.setDrawColor(15, 26, 51);
    ([['Bendahara', W * 0.28], ['Admin / Ketua', W * 0.72]] as [string, number][]).forEach(([l, x]) => { doc.text(l, x, y, { align: 'center' }); doc.line(x - 62, y + 68, x + 62, y + 68); });
  }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(102, 114, 138);
    doc.text('PDA9 CONNECT - One Community, One Platform', 40, Hh - 30);
    doc.text(`Halaman ${i} dari ${n}`, W - 40, Hh - 30, { align: 'right' });
  }
  return doc;
}

export async function saveCustomPdf(o: CustomOpts) {
  let logo: string | null = null;
  try {
    const blob = await (await fetch('/logo-mark.png')).blob();
    logo = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(blob); });
  } catch { logo = null; }
  const doc = await buildCustomPdf(o, logo);
  doc.save(`${o.title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Laporan'}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
