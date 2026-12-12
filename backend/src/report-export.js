import ExcelJS from 'exceljs';
import { styledSheet } from './inventory-workbook.js';
import { reportColumns, reports, reportValue } from '../../shared/inventory-reports.js';

const dateFields = new Set(['date', 'return_date', 'approved_at', 'committed_at']);

export async function reportWorkbook(type, result) {
  const book = new ExcelJS.Workbook();
  book.creator = 'JAVAPRO Inventory';
  const details = styledSheet(book, 'Report Information', ['Field', 'Value']);
  details.getColumn(1).width = 44;
  details.getColumn(2).width = 56;
  details.addRows([
    ['Report', result.title], ['Generated at (UTC)', result.generatedAt],
    ['Workbook purpose', 'Read-only report · no signed synchronization baseline'],
    ['Matching records', result.total], ['Applied filters', result.appliedFilters.length ? 'See below' : 'None'],
    ...result.appliedFilters, ...result.metrics.map(({ label, value }) => [label, value]),
  ]);
  const { columns } = reports[type];
  const rows = styledSheet(book, 'Report Records',
    columns.map(key => reportColumns[key] + (dateFields.has(key) ? ' (UTC)' : '')));
  for (const row of result.rows) {
    // ExcelJS writes JavaScript strings as typed text, including strings beginning
    // with formula prefixes. Never pass database values as formula or hyperlink objects.
    rows.addRow(columns.map(key => reportValue(key, row[key])));
  }
  result.groups.forEach(({ title, columns: headers, rows: records }, index) => {
    const sheet = styledSheet(book, ('Totals ' + (index + 1) + ' ' + title).slice(0, 31), headers);
    sheet.addRows(records);
  });
  return Buffer.from(await book.xlsx.writeBuffer());
}
