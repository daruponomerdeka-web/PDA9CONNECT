import { Row, rp, dateId, todayId } from './format';

/** Laporan kas resmi (PDF A4) dari baris buku kas. */
export async function saveReportPdf(rows: Row[]) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const sorted = [...rows].sort((a, b) => String(a.tx_date).localeCompare(String(b.tx_date)));
  const inc = sorted.filter((r) => r.kind === 'masuk').reduce((s, r) => s + Number(r.amount), 0);
  const out = sorted.filter((r) => r.kind === 'keluar').reduce((s, r) => s + Number(r.amount), 0);

  let logo: string | null = null;
  try {
    const blob = await (await fetch('/logo-mark.png')).blob();
    logo = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(blob); });
  } catch { logo = null; }
  doc.setFillColor(11, 42, 107); doc.rect(0, 0, W, 76, 'F');
  doc.setFillColor(31, 168, 74); doc.rect(0, 76, W, 5, 'F');
  if (logo) {
    doc.setFillColor(255, 255, 255); doc.roundedRect(W - 110, 10, 70, 56, 8, 8, 'F');
    doc.addImage(logo, 'PNG', W - 104, 16, 58, 38);
  }
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.text('PDA9 CONNECT', 40, 38);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.text('Puri Delta Asri 9 - Smart Community Platform', 40, 56);
  doc.setTextColor(15, 26, 51); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text('LAPORAN KEUANGAN KAS LINGKUNGAN', 40, 118);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(102, 114, 138);
  doc.text(`Dicetak ${todayId()}  |  ${sorted.length} transaksi`, 40, 134);

  autoTable(doc, {
    startY: 150, theme: 'grid',
    styles: { fontSize: 9, cellPadding: 5, lineColor: [210, 216, 228], textColor: [15, 26, 51] },
    headStyles: { fillColor: [11, 42, 107], textColor: 255 },
    alternateRowStyles: { fillColor: [245, 247, 251] },
    head: [['No', 'Tanggal', 'Keterangan', 'Rumah', { content: 'Masuk', styles: { halign: 'right' } }, { content: 'Keluar', styles: { halign: 'right' } }]],
    body: sorted.map((r, i) => [i + 1, dateId(r.tx_date), r.description, r.house_code || '-',
      r.kind === 'masuk' ? rp(r.amount) : '', r.kind === 'keluar' ? rp(r.amount) : '']),
    foot: [[{ content: 'Total', colSpan: 4 }, { content: rp(inc), styles: { halign: 'right' } }, { content: rp(out), styles: { halign: 'right' } }]],
    footStyles: { fillColor: [223, 242, 90], textColor: [19, 33, 10], fontStyle: 'bold' }, showFoot: 'lastPage',
    columnStyles: { 0: { cellWidth: 28 }, 4: { halign: 'right' }, 5: { halign: 'right' } }, margin: { left: 40, right: 40 },
  });

  let y = (doc as any).lastAutoTable.finalY + 24;
  if (y > 650) { doc.addPage(); y = 60; }
  doc.setFontSize(10);
  ([['Total pemasukan', inc], ['Total pengeluaran', out], ['Selisih (saldo laporan)', inc - out]] as [string, number][]).forEach(([l, v], k) => {
    doc.setFont('helvetica', k === 2 ? 'bold' : 'normal'); doc.setTextColor(15, 26, 51);
    doc.text(l, 40, y); doc.text(rp(v), W - 40, y, { align: 'right' }); y += 18;
  });
  y += 26; doc.setFont('helvetica', 'normal'); doc.setDrawColor(15, 26, 51);
  ([['Bendahara', W * 0.28], ['Admin / Ketua', W * 0.72]] as [string, number][]).forEach(([l, x]) => {
    doc.text(l, x, y, { align: 'center' }); doc.line(x - 62, y + 68, x + 62, y + 68);
  });
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(102, 114, 138);
    doc.text('PDA9 CONNECT - One Community, One Platform', 40, 812);
    doc.text(`Halaman ${i} dari ${n}`, W - 40, 812, { align: 'right' });
  }
  doc.save(`Laporan-Kas-PDA9-${new Date().toISOString().slice(0, 10)}.pdf`);
}
