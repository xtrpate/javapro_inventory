import ExcelJS from 'exceljs/dist/exceljs.min.js';

const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const titleFill = 'FF2E75B6';
const headerFill = 'FF2F5597';
const solid = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const titleRows = 2;
const headerRow = 7;

function addReport(workbook, report, { company, category, location, to }) {
  const width = report.columns.length;
  const sheet = workbook.addWorksheet(report.sheetName, {
    views: [{ state: 'frozen', ySplit: headerRow, showGridLines: false }],
    pageSetup: {
      paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      printTitlesRow: '1:' + headerRow,
    },
  });
  sheet.properties.defaultRowHeight = 17;
  sheet.mergeCells(1, 1, titleRows, width);
  const title = sheet.getCell('A1');
  title.value = report.name.toUpperCase();
  title.font = { name: 'Calibri', size: 24, color: { argb: 'FFFFFFFF' } };
  title.fill = solid(titleFill);
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 19;
  sheet.getRow(2).height = 22;

  const filters = [
    company,
    ['Category: ' + category, 'Storage Location: ' + location, report.condition && 'Condition: ' + report.condition].filter(Boolean).join('  |  '),
    report.snapshot ? (to ? 'As of: ' + to : 'As of: Latest available') :
      ['From: ' + (report.from || 'Earliest available'), 'To: ' + (to || 'Latest available')].join('  |  '),
  ];
  filters.forEach((value, index) => {
    const row = index + 3;
    sheet.mergeCells(row, 1, row, width);
    sheet.getCell(row, 1).value = value;
  });

  const headings = sheet.getRow(headerRow);
  headings.values = report.columns.map(column => column.toUpperCase());
  headings.height = 31;
  for (let index = 1; index <= width; index++) {
    const heading = headings.getCell(index);
    heading.fill = solid(headerFill);
    heading.font = { name: 'Bahnschrift', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    heading.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  const columnWidths = report.columns.map(label => Math.max(14, Math.min(35, label.length + 3)));
  const dateColumns = new Set(report.columns.flatMap((column, index) => column === 'Transaction Date' ? [index] : []));
  for (const values of report.rows) {
    const row = sheet.addRow(values.map((value, index) => {
      if (dateColumns.has(index) && /^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(value + 'T00:00:00Z');
      return value;
    }));
    row.eachCell((cell, column) => {
      cell.alignment = { vertical: 'middle', wrapText: true };
      if (cell.value instanceof Date) cell.numFmt = 'dd-mmm-yyyy';
      else if (typeof cell.value === 'number') cell.numFmt = Number.isInteger(cell.value) ? '#,##0' : '#,##0.00';
      const textWidth = cell.value instanceof Date ? 15 : String(cell.value).length + 3;
      columnWidths[column - 1] = Math.min(58, Math.max(columnWidths[column - 1], textWidth));
    });
  }
  columnWidths.forEach((columnWidth, index) => { sheet.getColumn(index + 1).width = columnWidth; });
  sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: sheet.lastRow.number, column: width } };
}

export async function downloadReports(reports, options) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = options.company;
  for (const report of reports) addReport(workbook, report, options);
  const content = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([content], { type: xlsxType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'javapro-' + (options.kind === 'all' ? 'all-inventory-reports' : reports[0].sheetName.toLowerCase().replaceAll(' ', '-')) + '.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
