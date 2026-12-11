import { createHash, randomUUID } from 'node:crypto';
import { build, parse } from 'node-xlsx';
import yauzl from 'yauzl';
import { db, transaction } from './db.js';
import { dimensions, field, HttpError, integer, productInput } from './validation.js';
import { insertProduct } from './products.js';
import { openingDate, writeMovement } from './movements.js';

export const headers = ['sku', 'name', 'category', 'description', ...dimensions, 'machinery', 'unit_cost', 'reorder_level'];
const openingHeaders = ['sku', 'location', 'quantity'];
const settings = {
  products: { sheet: 'Products', headers, required: ['sku', 'name', 'category'] },
  opening: { sheet: 'Opening Stock', headers: openingHeaders, required: openingHeaders },
};
const maxRows = 2000;

function importKind(value) {
  const kind = value ?? 'products';
  if (kind !== 'products' && kind !== 'opening') throw new HttpError(400, 'Invalid import type.');
  return kind;
}

function verifyWorkbookArchive(buffer) {
  const maxBytes = 24 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, archive) => {
      if (error) return reject(error);
      let size = 0;
      archive.once('error', reject);
      archive.once('end', resolve);
      function tooLarge() {
        archive.close();
        reject(new HttpError(400, 'The workbook exceeds the expanded file size limit.'));
      }
      if (archive.entryCount > 256) return tooLarge();
      archive.on('entry', entry => {
        size += entry.uncompressedSize;
        if (size > maxBytes) return tooLarge();
        archive.readEntry();
      });
      archive.readEntry();
    });
  });
}

export function template(req, res) {
  const kind = importKind(req.query.kind);
  const config = settings[kind];
  const workbook = build([{
    name: config.sheet,
    data: [config.headers, [{ t: 's', v: '', z: '@' }]],
    options: { '!cols': config.headers.map(() => ({ wch: 18 })) },
  }]);
  res.attachment('javapro-' + kind + '.xlsx').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .send(workbook);
}

async function parseRows(buffer, config, convert) {
  let sheet;
  try {
    await verifyWorkbookArchive(buffer);
    sheet = parse(buffer, {
      sheets: [config.sheet], sheetRows: maxRows + 2, blankrows: true,
      range(worksheet) {
        const end = (worksheet['!fullref'] || worksheet['!ref'] || 'A1').split(':').at(-1);
        const [, letters, row] = end.match(/^([A-Z]+)(\d+)$/) ?? [];
        const column = letters ? [...letters].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) : 0;
        if (Number(row) > maxRows + 1 || column > 40) {
          throw new HttpError(400, 'Import supports up to 2,000 rows and 40 columns.');
        }
        return 'A1:' + (letters ? end : 'A1');
      },
    }).find(candidate => candidate.name === config.sheet);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Upload a valid .xlsx workbook.');
  }
  if (!sheet) throw new HttpError(400, 'The workbook needs a ' + config.sheet + ' sheet.');
  const columns = new Map();
  (sheet.data[0] ?? []).forEach((cell, column) => {
    const key = String(cell ?? '').trim().toLowerCase();
    if (!config.headers.includes(key)) return;
    if (columns.has(key)) throw new HttpError(400, 'Duplicate column: ' + key + '.');
    columns.set(key, column);
  });
  for (const key of config.required) {
    if (!columns.has(key)) throw new HttpError(400, 'Missing column: ' + key + '.');
  }
  const rows = [];
  const errors = [];
  const seen = new Set();
  sheet.data.slice(1).forEach((row, index) => {
    const rowNumber = index + 2;
    const values = Object.fromEntries([...columns].map(([key, column]) => {
      const value = row[column] ?? '';
      return [key, typeof value === 'string' ? value.trim() : value];
    }));
    if (Object.values(values).every(value => value === '')) return;
    try {
      if (typeof values.sku !== 'string') throw new HttpError(400, 'Format the SKU as text to preserve leading zeros.');
      const { key, entry } = convert(values);
      if (seen.has(key)) throw new HttpError(400, 'Duplicate ' + (config === settings.opening ? 'SKU and location' : 'SKU') + ' in workbook.');
      seen.add(key);
      rows.push({ row: rowNumber, ...entry });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      errors.push({ row: rowNumber, message: error.message });
    }
  });
  if (!rows.length && !errors.length) throw new HttpError(400, 'No data rows were found.');
  return { rows, errors };
}

export async function parseProducts(buffer, categories) {
  const { rows, errors } = await parseRows(buffer, settings.products, values => {
    const category = categories.get(String(values.category || '').toLowerCase());
    if (!category) throw new HttpError(400, 'Category must match an existing category.');
    const entry = productInput({ ...values, categoryId: category, unitCost: values.unit_cost, reorderLevel: values.reorder_level });
    return { key: entry.sku, entry };
  });
  return { products: rows, errors };
}

async function readProducts(buffer) {
  const [[categories], [catalog]] = await Promise.all([
    db.query('SELECT id, name FROM categories'),
    db.query('SELECT sku FROM products'),
  ]);
  const { products, errors } = await parseProducts(buffer, new Map(categories.map(row => [row.name.toLowerCase(), row.id])));
  const skus = new Set(catalog.map(product => product.sku));
  for (const product of products) {
    if (skus.has(product.sku)) errors.push({ row: product.row, message: 'SKU already exists: ' + product.sku });
  }
  return { rows: products, errors };
}

async function readOpening(buffer) {
  const [[products], [locations], [balances]] = await Promise.all([
    db.query('SELECT id,sku FROM products WHERE active=TRUE'),
    db.query('SELECT id,name FROM locations'),
    db.query('SELECT product_id,location_id FROM stock_balances WHERE has_movement=TRUE'),
  ]);
  const productIds = new Map(products.map(product => [product.sku, product.id]));
  const locationIds = new Map(locations.map(location => [location.name.toLowerCase(), location.id]));
  const posted = new Set(balances.map(balance => balance.product_id + ':' + balance.location_id));
  return parseRows(buffer, settings.opening, values => {
    const sku = field(values.sku, 'SKU', 80).normalize('NFC').toUpperCase();
    const location = field(values.location, 'Location', 120);
    const productId = productIds.get(sku);
    const locationId = locationIds.get(location.toLowerCase());
    const delta = integer(values.quantity, 'Quantity', { min: 0 });
    if (!productId) throw new HttpError(400, 'SKU must match an active product.');
    if (!locationId) throw new HttpError(400, 'Location must match an existing location.');
    const key = productId + ':' + locationId;
    if (posted.has(key)) throw new HttpError(400, 'Stock was already posted for this SKU and location.');
    return { key, entry: { sku, location, delta, productId, locationId } };
  });
}

export async function preview(req, res) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Choose an .xlsx workbook.');
  const kind = importKind(req.query.kind);
  const date = kind === 'opening' ? openingDate(req.query.date) : null;
  const name = field(req.query.name, 'Workbook name', 255);
  const digest = createHash('sha256').update(kind + ':' + (date ?? '') + ':').update(req.body).digest('hex');
  const [[existing]] = await db.execute('SELECT id, committed_at FROM import_batches WHERE digest = ?', [digest]);
  if (existing?.committed_at) return res.json({ id: existing.id, alreadyCommitted: true });
  const { rows, errors } = await (kind === 'opening' ? readOpening(req.body) : readProducts(req.body));
  let id = null;
  if (!errors.length) {
    try {
      const [result] = await db.execute('INSERT INTO import_batches (digest, source_name, user_id, payload, kind, effective_date) VALUES (?,?,?,?,?,?)',
        [digest, name, req.user.id, JSON.stringify(rows), kind, date]);
      id = result.insertId;
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const [[batch]] = await db.execute('SELECT id, committed_at FROM import_batches WHERE digest = ?', [digest]);
      if (batch.committed_at) return res.json({ id: batch.id, alreadyCommitted: true });
      id = batch.id;
    }
  }
  res.json({ id, kind, products: rows, errors: errors.sort((a, b) => a.row - b.row) });
}

export async function commitImport(id, userId) {
  return transaction(async connection => {
    const [[batch]] = await connection.execute(
      'SELECT payload, digest, kind, effective_date, committed_at FROM import_batches WHERE id = ? FOR UPDATE', [id],
    );
    if (!batch) throw new HttpError(404, 'Import batch was not found.');
    const rows = typeof batch.payload === 'string' ? JSON.parse(batch.payload) : batch.payload;
    const result = { count: rows.length, replayed: Boolean(batch.committed_at) };
    if (result.replayed) return result;
    if (batch.kind === 'opening') {
      const lines = rows.sort((a, b) => a.productId - b.productId || a.locationId - b.locationId);
      await writeMovement(connection, {
        kind: 'opening', requestId: randomUUID(), reason: 'Opening balance workbook', reference: 'Excel batch #' + id,
        effectiveDate: batch.effective_date, reversalOf: null, lines,
      }, userId, batch.digest);
    } else {
      for (const product of rows.sort((a, b) => a.sku.localeCompare(b.sku))) {
        try {
          await insertProduct(connection, product);
        } catch (error) {
          if (error.code === 'ER_DUP_ENTRY') {
            throw new HttpError(409, 'Workbook row ' + product.row + ' conflicts with an existing SKU. No rows were imported.');
          }
          throw error;
        }
      }
    }
    await connection.execute('UPDATE import_batches SET committed_at = UTC_TIMESTAMP() WHERE id = ?', [id]);
    return result;
  });
}
