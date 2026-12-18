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

/** Susun berkas Excel dengan tata letak yang sama dengan laporan PDF. logo = data URL PNG (opsional). */
export async function buildReportXlsx(rows: Row[], logo?: string | null) {
  const ExcelJS = (await import('exceljs')).default;
  const sorted = [...rows].sort((a, b) => String(a.tx_date).localeCompare(String(b.tx_date)));
  const inc = sorted.filter((r) => r.kind === 'masuk').reduce((s, r) => s + Number(r.amount), 0);
  const out = sorted.filter((r) => r.kind === 'keluar').reduce((s, r) => s + Number(r.amount), 0);

  const NAVY = 'FF0B2A6B', GREEN = 'FF1FA84A', LIME = 'FFDFF25A', ZEBRA = 'FFF5F7FB', GRID = 'FFD2D8E4', GREY = 'FF66728A', INK = 'FF0F1A33';
  const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });
  const line = { style: 'thin' as const, color: { argb: GRID } };
  const box = { top: line, left: line, bottom: line, right: line };
  const RP = '"Rp" #,##0';

  const wb = new ExcelJS.Workbook();
  wb.creator = 'PDA9 CONNECT';
  const ws = wb.addWorksheet('Laporan Kas', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.5, bottom: 0.7, header: 0.3, footer: 0.3 } },
    headerFooter: { oddFooter: '&L&8PDA9 CONNECT - One Community, One Platform&R&8Halaman &P dari &N' },
  });
  ws.columns = [{ width: 6 }, { width: 15 }, { width: 42 }, { width: 11 }, { width: 18 }, { width: 18 }, { width: 2 }];

  // Kop biru dengan logo di kanan, garis hijau
  ws.mergeCells('A1:E1'); ws.mergeCells('A2:E2'); ws.mergeCells('F1:F2'); ws.mergeCells('G1:G2');
  ws.getRow(1).height = 34; ws.getRow(2).height = 26;
  for (const c of ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2', 'E1', 'E2']) ws.getCell(c).fill = fill(NAVY);
  ws.getCell('F1').fill = fill('FFFFFFFF'); ws.getCell('F2').fill = fill('FFFFFFFF');   // kotak putih untuk logo
  ws.getCell('A1').value = 'PDA9 CONNECT';
  ws.getCell('A1').font = { name: 'Arial', bold: true, size: 20, color: { argb: 'FFFFFFFF' } };
  ws.getCell('A1').alignment = { vertical: 'bottom', indent: 1 };
  ws.getCell('A2').value = 'Puri Delta Asri 9 - Smart Community Platform';
  ws.getCell('A2').font = { name: 'Arial', size: 10, color: { argb: 'FFFFFFFF' } };
  ws.getCell('A2').alignment = { vertical: 'top', indent: 1 };
  if (logo) {
    const id = wb.addImage({ base64: logo, extension: 'png' });
    ws.addImage(id, { tl: { col: 5.12, row: 0.1 }, ext: { width: 62, height: 40 } });
  }
  ws.getCell('G1').fill = fill(NAVY);
  ws.mergeCells('A3:G3'); ws.getRow(3).height = 5; ws.getCell('A3').fill = fill(GREEN);

  ws.mergeCells('A5:F5'); ws.getRow(5).height = 24;
  ws.getCell('A5').value = 'LAPORAN KEUANGAN KAS LINGKUNGAN';
  ws.getCell('A5').font = { name: 'Arial', bold: true, size: 15, color: { argb: INK } };
  ws.mergeCells('A6:F6');
  ws.getCell('A6').value = `Dicetak ${todayId()}  |  ${sorted.length} transaksi`;
  ws.getCell('A6').font = { name: 'Arial', size: 10, color: { argb: GREY } };

  // Tabel
  const H = 8;
  const head = ['No', 'Tanggal', 'Keterangan', 'Rumah', 'Masuk', 'Keluar'];
  head.forEach((t, i) => {
    const c = ws.getCell(H, i + 1);
    c.value = t; c.fill = fill(NAVY); c.border = box;
    c.font = { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    c.alignment = { vertical: 'middle', horizontal: i >= 4 ? 'right' : 'left' };
  });
  ws.getRow(H).height = 22;
  sorted.forEach((r, n) => {
    const row = ws.getRow(H + 1 + n);
    const vals = [n + 1, dateId(r.tx_date), r.description, r.house_code || '-', r.kind === 'masuk' ? Number(r.amount) : null, r.kind === 'keluar' ? Number(r.amount) : null];
    vals.forEach((v, i) => {
      const c = row.getCell(i + 1);
      c.value = v as any; c.border = box;
      c.font = { name: 'Arial', size: 10, color: { argb: INK } };
      c.alignment = { vertical: 'middle', horizontal: i >= 4 ? 'right' : 'left', wrapText: i === 2 };
      if (i >= 4) c.numFmt = RP;
      if (n % 2 === 1) c.fill = fill(ZEBRA);
    });
  });
  const first = H + 1, last = H + sorted.length, T = last + 1;
  ws.mergeCells(`A${T}:D${T}`);
  ws.getCell(`A${T}`).value = 'Total';
  ws.getCell(`E${T}`).value = { formula: sorted.length ? `SUM(E${first}:E${last})` : '0', result: inc };
  ws.getCell(`F${T}`).value = { formula: sorted.length ? `SUM(F${first}:F${last})` : '0', result: out };
  for (const col of 'ABCDEF') {
    const c = ws.getCell(`${col}${T}`);
    c.fill = fill(LIME); c.border = box;
    c.font = { name: 'Arial', bold: true, size: 10, color: { argb: 'FF13210A' } };
    if (col === 'E' || col === 'F') { c.numFmt = RP; c.alignment = { horizontal: 'right' }; }
  }
  ws.getRow(T).height = 22;

  // Ringkasan
  let y = T + 2;
  ([['Total pemasukan', inc, false], ['Total pengeluaran', out, false], ['Selisih (saldo laporan)', inc - out, true]] as [string, number, boolean][]).forEach(([l, v, bold]) => {
    ws.mergeCells(`A${y}:D${y}`); ws.mergeCells(`E${y}:F${y}`);
    ws.getCell(`A${y}`).value = l; ws.getCell(`E${y}`).value = v;
    ws.getCell(`E${y}`).numFmt = RP; ws.getCell(`E${y}`).alignment = { horizontal: 'right' };
    for (const c of [`A${y}`, `E${y}`]) ws.getCell(c).font = { name: 'Arial', size: 10, bold, color: { argb: INK } };
    y++;
  });

  // Tanda tangan
  y += 1;
  ws.mergeCells(`A${y}:C${y}`); ws.mergeCells(`D${y}:F${y}`);
  ws.getCell(`A${y}`).value = 'Bendahara'; ws.getCell(`D${y}`).value = 'Admin / Ketua';
  for (const c of [`A${y}`, `D${y}`]) { ws.getCell(c).alignment = { horizontal: 'center' }; ws.getCell(c).font = { name: 'Arial', size: 10, color: { argb: INK } }; }
  const sy = y + 4;
  ws.getRow(sy).height = 6;
  for (const c of [`B${sy}`, `C${sy}`, `E${sy}`, `F${sy}`]) ws.getCell(c).border = { top: { style: 'thin', color: { argb: INK } } };
  ws.mergeCells(`A${sy + 2}:F${sy + 2}`);
  ws.getCell(`A${sy + 2}`).value = 'PDA9 CONNECT - One Community, One Platform';
  ws.getCell(`A${sy + 2}`).font = { name: 'Arial', size: 8, color: { argb: GREY } };

  ws.pageSetup.printTitlesRow = `${H}:${H}`;
  return wb;
}

/** Unduh laporan kas sebagai Excel (.xlsx). */
export async function saveReportXlsx(rows: Row[]) {
  let logo: string | null = null;
  try {
    const blob = await (await fetch('/logo-mark.png')).blob();
    logo = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(blob); });
  } catch { logo = null; }
  const wb = await buildReportXlsx(rows, logo);
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = `Laporan-Kas-PDA9-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
