import * as XLSX from 'xlsx';

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export async function exportRecords(records, label, format) {
  if (!records.length) throw new Error(`There are no ${label.toLowerCase()} records to export.`);
  const rows = records.map((record) => ({ ...record }));
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'CSV') {
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    downloadBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), `${label.toLowerCase()}-${stamp}.csv`);
    return;
  }
  if (format === 'Excel') {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), label.slice(0, 31));
    XLSX.writeFile(workbook, `${label.toLowerCase()}-${stamp}.xlsx`);
    return;
  }
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'landscape' });
  pdf.setFontSize(14);
  pdf.text(`${label} · ${stamp}`, 12, 14);
  const headers = Object.keys(rows[0]);
  const widths = (pdf.internal.pageSize.getWidth() - 24) / Math.max(headers.length, 1);
  let y = 24;
  pdf.setFontSize(7);
  const drawRow = (values, bold = false) => {
    pdf.setFont(undefined, bold ? 'bold' : 'normal');
    values.forEach((value, index) => pdf.text(String(value ?? '').slice(0, 42), 12 + index * widths, y, { maxWidth: widths - 2 }));
    y += 6;
    if (y > pdf.internal.pageSize.getHeight() - 10) { pdf.addPage(); y = 14; }
  };
  drawRow(headers, true);
  rows.forEach((row) => drawRow(headers.map((header) => row[header])));
  pdf.save(`${label.toLowerCase()}-${stamp}.pdf`);
}
