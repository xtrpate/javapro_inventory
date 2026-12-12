import ExcelJS from 'exceljs';
import yauzl from 'yauzl';
import { HttpError } from './validation.js';

export const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const workbookTypes = [workbookType, 'application/vnd.ms-excel.sheet.macroenabled.12', 'application/octet-stream'];
export const maxWorkbookBytes = 4 * 1024 * 1024;
export const maxWorkbookRows = 5000;
export const maxWorkbookColumns = 64;
const maxExpandedBytes = 24 * 1024 * 1024;
const maxWorksheets = 12;

export function styledSheet(book, name, columns) {
  const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1, showGridLines: false }] });
  sheet.columns = columns.map(column => ({ header: column, width: Math.min(30, Math.max(15, column.length + 3)) }));
  sheet.getRow(1).eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5597' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  });
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return sheet;
}

function inspectArchive(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (error, archive) => {
      if (error) return reject(error);
      const names = new Set();
      let declared = 0;
      let expanded = 0;
      let format;
      const fail = failure => { archive.close(); reject(failure); };
      if (archive.entryCount > 256) return fail(new HttpError(400, 'The workbook contains too many ZIP parts.'));
      archive.once('error', fail);
      archive.once('end', () => {
        if (!format || !names.has('xl/workbook.xml')) reject(new HttpError(400, 'Upload a valid .xlsx or .xlsm workbook.'));
        else resolve(format);
      });
      archive.on('entry', entry => {
        const name = entry.fileName;
        const lowerName = name.toLowerCase();
        declared += entry.uncompressedSize;
        if (names.has(lowerName) || entry.isEncrypted() || declared > maxExpandedBytes) {
          return fail(new HttpError(400, 'The workbook has unsupported ZIP parts or exceeds the expanded size limit.'));
        }
        names.add(lowerName);
        if (name.endsWith('/')) return archive.readEntry();
        archive.openReadStream(entry, (streamError, stream) => {
          if (streamError) return fail(streamError);
          const inspect = name.endsWith('.xml') || name.endsWith('.rels');
          const chunks = [];
          stream.on('data', chunk => {
            expanded += chunk.length;
            if (expanded > maxExpandedBytes) {
              stream.destroy();
              return fail(new HttpError(400, 'The workbook exceeds the expanded size limit.'));
            }
            if (inspect) chunks.push(chunk);
          });
          stream.once('error', fail);
          stream.once('end', () => {
            const xml = inspect ? Buffer.concat(chunks).toString('utf8') : '';
            if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) return fail(new HttpError(400, 'Workbook XML declarations are unsupported.'));
            if (name === '[Content_Types].xml') {
              if (xml.includes('application/vnd.ms-excel.sheet.macroEnabled.main+xml')) format = 'xlsm';
              else if (xml.includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml')) format = 'xlsx';
            }
            if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
              for (const [, address] of xml.matchAll(/<(?:\w+:)?(?:c|row)\b[^>]*?\br=["']([A-Z]*\d+)["']/g)) {
                const [, letters, line] = address.match(/^([A-Z]*)(\d+)$/);
                const column = [...letters].reduce((number, letter) => 26 * number + letter.charCodeAt(0) - 64, 0);
                if (+line > maxWorkbookRows || column > maxWorkbookColumns) {
                  return fail(new HttpError(400, 'Workbook sheets support up to 5,000 rows and 64 columns.'));
                }
              }
            }
            archive.readEntry();
          });
        });
      });
      archive.readEntry();
    });
  });
}

export async function readInventoryWorkbook(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > maxWorkbookBytes) {
    throw new HttpError(400, 'Choose an .xlsx or .xlsm workbook up to 4 MiB.');
  }
  try {
    const format = await inspectArchive(buffer);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer, { ignoreNodes: ['dataValidations', 'conditionalFormatting', 'extLst', 'drawing', 'picture'] });
    if (!workbook.worksheets.length || workbook.worksheets.length > maxWorksheets) {
      throw new HttpError(400, 'Choose a workbook with 1 to 12 worksheets.');
    }
    if (workbook.worksheets.some(sheet => sheet.rowCount > maxWorkbookRows || sheet.columnCount > maxWorkbookColumns)) {
      throw new HttpError(400, 'Workbook sheets support up to 5,000 rows and 64 columns.');
    }
    return { format, sheets: workbook.worksheets };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Upload a valid .xlsx or .xlsm workbook.');
  }
}

export function mappedValue(cell) {
  if (cell.type === ExcelJS.ValueType.Formula || cell.type === ExcelJS.ValueType.Merge) {
    throw new HttpError(400, 'Mapped cells must contain plain values, without formulas or merged values.');
  }
  const value = cell.value;
  if (value == null) return '';
  if (typeof value === 'string' && value.length <= 4096) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new HttpError(400, 'A mapped cell contains an unsupported value or exceeds 4,096 characters.');
}
