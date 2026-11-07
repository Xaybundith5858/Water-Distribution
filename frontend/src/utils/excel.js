// Excel files in the browser. ExcelJS is loaded only when a file is made or read, so pages stay light.
const load = () => import('exceljs').then((mod) => mod.default || mod);

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// sheets: [{ name, rows: [[header...], [cell...], ...], widths?: [n...] }]
// Whole numbers get a thousands format; the header row is bold and stays in view when scrolling.
export async function downloadXlsx(filename, sheets) {
  const ExcelJS = await load();
  const book = new ExcelJS.Workbook();
  book.created = new Date();
  for (const s of sheets) {
    const ws = book.addWorksheet(safeSheetName(s.name), { views: [{ state: 'frozen', ySplit: 1 }] });
    for (const r of s.rows) ws.addRow(r.map((v) => (v === undefined ? null : v)));
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    const cols = Math.max(0, ...s.rows.map((r) => r.length));
    for (let c = 1; c <= cols; c += 1) {
      const col = ws.getColumn(c);
      const longest = Math.max(...s.rows.map((r) => String(r[c - 1] ?? '').length));
      col.width = s.widths?.[c - 1] ?? Math.min(48, Math.max(10, longest + 2));
      col.eachCell((cell, row) => {
        if (row > 1 && Number.isInteger(cell.value) && Math.abs(cell.value) >= 1000) cell.numFmt = '#,##0';
      });
    }
  }
  const buf = await book.xlsx.writeBuffer();
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${filename}.xlsx`);
}

// Excel sheet names: at most 31 characters, none of : \ / ? * [ ]
const safeSheetName = (name) => String(name || 'Sheet').replace(/[:\\/?*[\]]/g, ' ').slice(0, 31);

// A cell's plain value: formulas give their result, rich text and links give their text
function plain(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return plain(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((x) => x.text).join('');
    if ('text' in v) return plain(v.text);
    return null;
  }
  return v;
}

// First sheet of an .xlsx file as rows of plain values, with the sheet row number of each
export async function readXlsx(file) {
  const ExcelJS = await load();
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const ws = book.worksheets[0];
  if (!ws) return [];
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row, number) => {
    const cells = [];
    for (let c = 1; c <= row.cellCount; c += 1) cells.push(plain(row.getCell(c).value));
    rows.push({ number, cells });
  });
  return rows;
}
