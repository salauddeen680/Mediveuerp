import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const PAGE_SIZE = { A4: 'A4', A5: 'A5', '80mm': '80mm auto', '58mm': '58mm auto' };

export function printInvoice(paper) {
  const style = document.createElement('style');
  style.id = 'invoice-page-size';
  const margin = paper === '80mm' || paper === '58mm' ? '0' : '6mm';
  style.textContent = `@page { size: ${PAGE_SIZE[paper] || 'A4'}; margin: ${margin}; }`;
  document.getElementById('invoice-page-size')?.remove();
  document.head.appendChild(style);
  window.print();
}

async function renderCanvas(element) {
  const { default: html2canvas } = await import('html2canvas');
  return html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    onclone: (clonedDoc) => {
      const scaler = clonedDoc.getElementById('invoice-print')?.parentElement;
      if (scaler) scaler.style.transform = 'none';
      const cleanPrint = clonedDoc.createElement('style');
      cleanPrint.textContent = '.no-print, .invoice-filler-row, .invoice-empty-edit-row, .invoice-stock-suggestions, .invoice-more-fields { display: none !important; } .invoice-editable { border: 0 !important; background: transparent !important; box-shadow: none !important; outline: none !important; } .invoice-item-details summary { display: none !important; }';
      clonedDoc.head.appendChild(cleanPrint);
    },
  });
}

export async function buildPdf(element) {
  const [{ jsPDF }, canvas] = await Promise.all([import('jspdf'), renderCanvas(element)]);
  const pxToMm = 0.2646;
  const widthMm = (canvas.width / 2) * pxToMm;
  const heightMm = (canvas.height / 2) * pxToMm;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [widthMm, heightMm] });
  pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, widthMm, heightMm);
  return pdf;
}

export async function downloadPdf(element, fileName) {
  const pdf = await buildPdf(element);
  pdf.save(`${fileName}.pdf`);
}

export async function shareInvoice(element, fileName, { text, onFallback }) {
  const pdf = await buildPdf(element);
  const blob = pdf.output('blob');
  const file = new File([blob], `${fileName}.pdf`, { type: 'application/pdf' });
  if (Capacitor.isNativePlatform()) {
    const saved = await Filesystem.writeFile({
      path: `${fileName.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`,
      data: pdf.output('datauristring').split(',')[1],
      directory: Directory.Cache,
      encoding: Encoding.BASE64,
      recursive: true,
    });
    await Share.share({ title: fileName, text, files: [saved.uri], dialogTitle: 'Share invoice' });
    return 'shared';
  }
  if (navigator.canShare?.({ files: [file] }) && navigator.share) {
    await navigator.share({ files: [file], title: fileName, text });
    return 'shared';
  }
  onFallback?.({ file, fileName, text });
  return 'sheet';
}
