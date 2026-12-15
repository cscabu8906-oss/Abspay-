function sanitizeCsvCell(val) {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toSafeCsv(headers, rows) {
  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(sanitizeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

function escapePdfText(str) {
  return String(str ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Pure Node.js PDF 1.4 tabular report generator (zero external binaries).
 */
function buildSimplePdf({ title, subtitle = '', metaLines = [], columns = [], rows = [] }) {
  const pageWidth = 595;
  const pageHeight = 842;
  const marginX = 36;
  const linesPerPage = 44;

  const formattedLines = [];
  formattedLines.push({ text: title, size: 15, bold: true });
  if (subtitle) formattedLines.push({ text: subtitle, size: 10, bold: false });
  for (const m of metaLines) {
    formattedLines.push({ text: m, size: 9, bold: false });
  }
  formattedLines.push({ text: '-'.repeat(92), size: 8, bold: false });
  if (columns.length > 0) {
    formattedLines.push({ text: columns.join(' | '), size: 8.5, bold: true });
    formattedLines.push({ text: '-'.repeat(92), size: 8, bold: false });
  }
  for (const r of rows) {
    const line = r.map((cell) => String(cell ?? '').slice(0, 26)).join(' | ');
    formattedLines.push({ text: line, size: 8, bold: false });
  }
  if (rows.length === 0) {
    formattedLines.push({ text: 'No records matched the selected filter criteria.', size: 9, bold: false });
  }

  const pages = [];
  for (let i = 0; i < formattedLines.length; i += linesPerPage) {
    pages.push(formattedLines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push([{ text: title, size: 14, bold: true }]);

  const objects = [];
  // 1: Catalog, 2: Pages, 3: Font F1 (Helvetica), 4: Font F2 (Helvetica-Bold)
  const pageObjectIds = [];
  let nextObjId = 5;

  const pageEntries = pages.map((pageLines, idx) => {
    const contentId = nextObjId++;
    const pageId = nextObjId++;
    pageObjectIds.push(pageId);

    const streamOps = ['BT'];
    let y = pageHeight - 44;
    for (const item of pageLines) {
      const fontName = item.bold ? '/F2' : '/F1';
      streamOps.push(`${fontName} ${item.size} Tf`);
      streamOps.push(`1 0 0 1 ${marginX} ${y} Tm (${escapePdfText(item.text)}) Tj`);
      y -= 16;
    }
    streamOps.push(`/F1 8 Tf 1 0 0 1 ${marginX} 26 Tm (${escapePdfText(`ABSPAY Centralized Report - Page ${idx + 1} of ${pages.length}`)}) Tj`);
    streamOps.push('ET');
    const stream = streamOps.join('\n');
    return { pageId, contentId, stream };
  });

  objects.push({ id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' });
  objects.push({ id: 2, body: `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjectIds.length} >>` });
  objects.push({ id: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' });
  objects.push({ id: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>' });

  for (const p of pageEntries) {
    objects.push({
      id: p.contentId,
      body: `<< /Length ${Buffer.byteLength(p.stream, 'utf8')} >>\nstream\n${p.stream}\nendstream`
    });
    objects.push({
      id: p.pageId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${p.contentId} 0 R >>`
    });
  }

  objects.sort((a, b) => a.id - b.id);
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets[obj.id] = Buffer.byteLength(pdf, 'utf8');
    pdf += `${obj.id} 0 obj\n${obj.body}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return Buffer.from(pdf, 'utf8');
}

module.exports = { sanitizeCsvCell, toSafeCsv, buildSimplePdf };
