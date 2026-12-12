import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { compareWorksheet, exportInventoryWorkbook } from '../src/inventory-sync.js';
import { readInventoryWorkbook } from '../src/inventory-workbook.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';
import { baselineKeyState, baselineSigningKey } from '../src/baseline-key.js';

process.env.INVENTORY_BASELINE_KEY = randomBytes(32).toString('hex');

const product = { id: 10, sku: '0001', name: '=HYPERLINK("test")', category_id: 1, default_location_id: 2, material_form: 'plate',
  material_grade: 'Inox Ø', stock_unit: 'plates', active: 1, posted: 1, tracked: 0, remnant_tracking_enabled: 0,
  description: '', machinery: '', unit_cost: '123456789012.3456', reorder_level: 1, length_mm: '12.125', updated_at: '2026-12-12 00:00:00',
  available: '9', stock_status: 'in_stock' };
const snapshot = { products: [product, { ...product, id: 11, sku: 'Ø-02', name: 'New plate', posted: '0', tracked: '0', material_form: 'Plate', unit_cost: null,
  length_mm: null, available: '0', stock_status: 'not_initialized' }], categories: [{ id: 1, name: 'Plates', active: 1 }],
locations: [{ id: 2, name: 'Rack A', active: 1 }, { id: 3, name: 'Rack B', active: 1 }],
balances: [{ product_id: 10, location_id: 2, quantity: 6, version: '3', has_movement: 1 },
  { product_id: 10, location_id: 3, quantity: 3, version: '2', has_movement: 1 }] };
const col = key => Object.keys(inventoryColumns).indexOf(key) + 1;

test('signed Excel export separates location quantities, preserves exact values, and detects stale and manipulated rows', async () => {
  const bytes = await exportInventoryWorkbook(snapshot);
  const { sheets: [sheet, summary] } = await readInventoryWorkbook(bytes);
  assert.deepEqual([sheet.getRow(2), sheet.getRow(3)].map(row => row.getCell(col('quantity')).value), [6, 3]);
  assert.equal(summary.getCell('F2').value, 9);
  assert.equal(summary.getCell('F3').value, null);
  assert.equal(sheet.getRow(4).getCell(col('quantity')).value, null);
  assert.equal(sheet.getRow(4).getCell(col('unitCost')).value, null);
  assert.equal(sheet.getRow(4).getCell(col('length_mm')).value, null);
  assert.equal(sheet.getRow(2).getCell(col('sku')).value, '0001');
  assert.equal(sheet.getRow(2).getCell(col('name')).type, ExcelJS.ValueType.String);
  assert.equal(sheet.getRow(2).getCell(col('name')).value, product.name);
  assert.equal(sheet.getRow(2).getCell(col('unitCost')).value, product.unit_cost);
  assert.deepEqual(compareWorksheet(sheet, 1, undefined, snapshot).counts, { unchanged: 3 });
  sheet.getRow(2).getCell(col('quantity')).value = 7;
  sheet.getRow(3).getCell(col('quantity')).value = 0;
  sheet.getRow(4).getCell(col('quantity')).value = 0;
  let preview = compareWorksheet(sheet, 1, undefined, snapshot);
  assert.deepEqual(preview.rows.map(row => [row.status, row.delta]), [['quantity_increase', 1], ['quantity_decrease', -3], ['conflict', 0]]);
  assert.equal(preview.rows[2].stockChange, 'zero_initialization');
  const changed = { ...snapshot, balances: [{ ...snapshot.balances[0], version: '5' }, snapshot.balances[1]] };
  preview = compareWorksheet(sheet, 1, undefined, changed);
  assert.equal(preview.rows[0].baseline, 'stale');
  assert.equal(preview.rows[1].baseline, 'stale');
  assert.equal(preview.rows[0].current, 6);
  const updatedProduct = { ...snapshot, products: [{ ...product, updated_at: '2026-12-13 00:00:00' }, snapshot.products[1]] };
  assert.equal(compareWorksheet(sheet, 1, undefined, updatedProduct).rows[1].baseline, 'stale');
  const token = sheet.getRow(2).getCell(col('baseline'));
  token.value = token.value.replace(/^[A-Za-z]/, letter => letter === 'A' ? 'B' : 'A');
  assert.equal(compareWorksheet(sheet, 1, undefined, snapshot).rows[0].baseline, 'invalid');
  token.value = null;
  assert.equal(compareWorksheet(sheet, 1, undefined, snapshot).rows[0].baseline, 'missing');
});

test('Excel baseline survives a process restart with the same key and rejects rotated or altered signatures', async () => {
  const { sheets: [sheet] } = await readInventoryWorkbook(await exportInventoryWorkbook(snapshot));
  sheet.getRow(2).getCell(col('quantity')).value = 7;
  const workbook = sheet.workbook;
  const input = () => workbook.xlsx.writeBuffer();
  const child = `
    import { readFileSync } from 'node:fs';
    import { compareWorksheet } from ${JSON.stringify(new URL('../src/inventory-sync.js', import.meta.url).href)};
    import { readInventoryWorkbook } from ${JSON.stringify(new URL('../src/inventory-workbook.js', import.meta.url).href)};
    const { sheets: [first] } = await readInventoryWorkbook(readFileSync(0));
    const row = compareWorksheet(first, 1, undefined, ${JSON.stringify(snapshot)}).rows[0];
    console.log(row.baseline, row.status);
  `;
  const verify = async key => execFileSync(process.execPath, ['--input-type=module', '-e', child], {
    input: await input(), env: { ...process.env, INVENTORY_BASELINE_KEY: key }, encoding: 'utf8',
  }).trim();
  const key = process.env.INVENTORY_BASELINE_KEY;
  assert.equal(await verify(key), 'verified quantity_increase');
  assert.equal(await verify(randomBytes(32).toString('hex')), 'invalid conflict');
  const cell = sheet.getRow(2).getCell(col('baseline'));
  cell.value = (cell.value.startsWith('A') ? 'B' : 'A') + cell.value.slice(1);
  assert.equal(await verify(key), 'invalid conflict');
  for (const configuration of ['', 'bad', '00'.repeat(32), 'abcd'.repeat(16)]) {
    const env = { INVENTORY_BASELINE_KEY: configuration };
    assert.notEqual(baselineKeyState(env), 'configured');
    assert.throws(() => baselineSigningKey(env), { status: 503 });
  }
});

test('column mapping and row validation reject guessing, duplicate locations, formulas and unsupported quantities', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Manual mapping');
  sheet.addRows([
    ['Legacy Product ID', 'SKU', 'Storage Location', 'Quantity', 'Unit Cost', 'Product Name'],
    ['0001', '0001', 'Rack A', 12, '12.50', 'Renamed'],
    [1, '0001', 'Rack A', 12],
    [2, 'unknown', 'Rack B', 0],
    [3, '0001', 'Rack B', 1.5],
    [4, 'Ø-02', 'Rack B', { formula: '5+1', result: 6 }],
    [5, 'Ø-02', 'Rack B', null, '1.123'],
    [6, 'Ø-02', 'Rack A', 0],
    [7, 'Ø-02', null, null, null, 'Rename external'],
  ]);
  assert.deepEqual(suggestMapping([{ column: 1, value: 'Product ID' }, { column: 2, value: 'Item No.' }]), {});
  assert.deepEqual(suggestMapping([{ column: 1, value: 'SKU' }, { column: 2, value: 'SKU' }]), {});
  assert.throws(() => compareWorksheet(sheet, 1, { productId: 1, quantity: 1 }, snapshot), /different named/);
  assert.throws(() => compareWorksheet(sheet, 1, { name: 6 }, snapshot), /Map JAVAPRO Product ID or SKU/);
  const result = compareWorksheet(sheet, 1, undefined, snapshot);
  assert.deepEqual(result.rows.map(row => row.status), ['invalid', 'invalid', 'unknown_product', 'invalid',
    'invalid', 'invalid', 'conflict', 'conflict']);
  assert.equal(result.rows.at(-1).changes.name.proposed, 'Rename external');
  assert.match(result.rows[4].message, /formulas/);
  assert.match(result.rows[5].message, /two decimal/);
  assert.equal(result.rows[6].quantity, 0);
  assert.equal(result.rows[7].quantity, null);
});

test('workbook reader rejects invalid content, admits the actual company macro workbook, and never uses formula caches', async () => {
  await assert.rejects(readInventoryWorkbook(Buffer.from('PK a spreadsheet name is not a workbook')), { status: 400 });
  const macro = await readFile(new URL('../../frontend/src/inventory_initial/INVENTORY%20SYSTEM%202024.xlsm', import.meta.url));
  const workbook = await readInventoryWorkbook(macro);
  assert.equal(workbook.format, 'xlsm');
  const sheet = workbook.sheets.find(item => item.name === 'INVENTORY');
  const preview = compareWorksheet(sheet, 1, { productId: 10, quantity: 5 }, snapshot);
  assert.match(preview.rows[0].message, /formulas/);
});
