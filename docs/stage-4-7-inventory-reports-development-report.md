# JAVAPRO Stage 4.7.6?4.7.9 development report

## Delivered

The existing Reports page now offers Inventory Summary, Inventory by Category, Inventory by Storage Location, Stock Valuation, Low Stock and Out of Stock, Stock Movement History, Stock In, Stock Out, Material Usage, Material Returns, Remnant Inventory, Remnant Lifecycle, Excel Synchronization History, and Stock Reconciliation.

Applicable filters cover name or SKU, remnant ID, category, storage location, product stock status, transaction type, inclusive Singapore calendar dates, customer reference, responsible user, return disposition, and remnant status. Report dates shown in the browser use Singapore time. Workbook timestamps use UTC and identify the timezone in their headers. Each report provides complete filtered totals and 25-row pages. Print preview and Excel use the complete filtered result, subject to limits of 500 and 4,999 records respectively. Ordinary Excel reports share the existing workbook styling and keep missing cells blank, text identifiers and engineering symbols intact, and decimals to full precision. They contain no signed synchronization baseline. Print uses the existing browser print dialog.

## Calculation and reconciliation

- Current inventory includes active products. Initialization comes from recorded movements. Inactive-location stock contributes zero to availability. The storage report lists each available location balance separately and counts distinct products in its complete summary. A product can appear in several location groups. Uninitialized products retain missing quantities and never contribute to available stock or valuation.
- MySQL computes quantity times the recorded four-decimal unit cost using decimal arithmetic. The report shows the priced subtotal with a count and per-unit quantity of unvalued stock. A confirmed zero cost is tracked separately. The subtotal reconciles with the Dashboard in total and across category and location when stocked items carry verified costs. Live valuation is displayed as unavailable because all positive stock lacked costs at verification.
- Movement quantities come from the ledger's saved deltas, before values and after values. Receipts, issues and transfer sides have separate totals per unit. Material events display independently of ledger changes. Header-only historical records remain visible. Excel adjustment labels are based on posted-line links.
- Return lines distinguish unused stock, reusable remnants, unusable stock and consumed material. A full-sized restoration appears only when the posted ledger delta matches that product and destination's unused return lines. Original tracked-issue specifications and parent geometry are used when recorded. The remnant inventory and lifecycle expose lineage and supported measurements. Availability counts exclude issued, consumed, disposed and superseded pieces, as well as stock in inactive products or locations.
- The legacy single-purpose reconciliation page became a choice on Reports. Its API endpoint and the signed inventory workbook used by Excel Import remain available. The Dashboard and Main Inventory production components were left unchanged.

## Verification

| Command or check | Result |
| --- | --- |
| npm.cmd test | 39 passed. Two suites are opt-in. The current MySQL suite ran separately. The retired legacy suite requires a disposable legacy API and its import/reversal endpoints. |
| node scripts/test-product-stock-mysql.mjs | 8 passed on disposable MySQL 26.10. Verified exact four-place valuation, two locations, unique product counts, missing and zero costs, date boundaries, transfer and Excel ledger classification, restoration and lineage, authorization, workbook injection protection, matching filtered output and existing transaction regressions. |
| npm.cmd run test:e2e -- --workers=3 | 20 frontend unit cases and 45 browser cases passed. Six desktop-only cases were skipped on tablet and mobile. The suite used the deployed frontend and Express on a disposable MySQL server. The workspace tests used actual sign-in and API responses, and interaction-specific tests supplied isolated browser fixtures. |
| npm.cmd run lint and npm.cmd run build | Passed. A standalone type-check command is not configured. |
| npm.cmd run db:check | Verified all 21 live table definitions. |
| Independent read-only live SQL | The exact SKUs, names, quantities, classifications and recorded cost state of all 366 active products matched the report rows. All 348 stock movement lines and balances reconciled with zero mismatches and zero orphan pairs. There were 348 initialized products, 18 uninitialized products, 78 low-stock products and 34 out-of-stock products. There were 314 products with unpriced available stock. The exact known subtotal matched the Dashboard at 0.0000. The live report workbook contained all 366 matching records. |
| Live before-and-after verification | All 19 inspected company table row counts and fingerprints matched. No company records, alert episodes, or session data were written by verification. |

## Defects found and corrected

- The former Reports page showed only reconciliation and provided an unfiltered signed inventory export. The page now routes filter, summary, print, and workbook requests through one read-only report query path.
- Integration tests exposed truthiness of MySQL's string zero in remnant availability and manufactured restoration quantities in legacy cases with no ledger confirmation. Availability explicitly checks the numeric value and restoration checks the posted ledger line.
- Windows scrollbar width caused false browser overflow failures. The assertions now check that the document scroll width does not exceed the client width. The remnant filter regression test waits for the request carrying the new sort value.

## Limits and permissions

Historical movement records without an issue snapshot show the current catalogue stock unit, with the source indicated. Inventory valuation and classification represent current stock. Historical date filters apply to transaction, lifecycle and synchronization reports. Excel synchronization history follows the existing administrator-owned batch scope. The live database had no recorded returns, remnant events, or synchronization batches to show. Those cases were exercised in disposable MySQL. Irregular shapes, cutouts and reversals retain existing gates. Reporting requires no additional SQL, schema changes, or grants. Stage 4.8 was not started. No commits or pushes were made.

## Exact changed paths

### Modified

- `backend/src/inventory-read.js`
- `backend/src/inventory-sync.js`
- `backend/src/inventory-workbook.js`
- `backend/test/product-stock.mysql.test.js`
- `frontend/src/App.jsx`
- `frontend/src/api.js`
- `frontend/src/overview.jsx`
- `frontend/test/live-data-transition.spec.js`
- `frontend/test/remnants.spec.js`
- `frontend/test/workspace.spec.js`

### Added

- `backend/src/inventory-reports.js`
- `backend/src/report-export.js`
- `backend/src/report-queries.js`
- `backend/src/report-router.js`
- `backend/test/inventory-reports.test.js`
- `frontend/src/Reports.jsx`
- `frontend/src/reports.css`
- `frontend/test/reports.spec.js`
- `shared/inventory-reports.js`
- `docs/stage-4-7-inventory-reports-development-report.md`

## Before and after

### `backend/src/inventory-read.js`

#### Before (4,9)

```js
import { HttpError, integer } from './validation.js';
import { readUnifiedInventory } from './unified-inventory.js';
import { readDashboard } from './dashboard.js';

export function inventoryReadRouter() {
  const router = Router();
  router.get('/inventory', authenticate, async (req, res) => res.json(await readUnifiedInventory(req.query)));
  router.get('/dashboard', authenticate, async (_req, res) => res.json(await readDashboard()));
  router.get('/stock', authenticate, async (req, res) => {
```

#### After

```js
import { HttpError, integer } from './validation.js';
import { readUnifiedInventory } from './unified-inventory.js';
import { readDashboard } from './dashboard.js';
import { reportRouter } from './report-router.js';

export function inventoryReadRouter() {
  const router = Router();
  router.use(reportRouter());
  router.get('/inventory', authenticate, async (req, res) => res.json(await readUnifiedInventory(req.query)));
  router.get('/dashboard', authenticate, async (_req, res) => res.json(await readDashboard()));
  router.get('/stock', authenticate, async (req, res) => {
```

### `backend/src/inventory-sync.js`

#### Before (7,7)

```js
import { productBalances, productStockStatus } from './stock-classification.js';
import { dimensionKeys, productForms, productUnits, sameDecimal } from '../../shared/product-validation.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';
import { mappedValue, maxWorkbookColumns, maxWorkbookRows } from './inventory-workbook.js';

const maxId = 4294967295;
const ephemeralKey = randomBytes(32);
```

#### After

```js
import { productBalances, productStockStatus } from './stock-classification.js';
import { dimensionKeys, productForms, productUnits, sameDecimal } from '../../shared/product-validation.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';
import { mappedValue, maxWorkbookColumns, maxWorkbookRows, styledSheet } from './inventory-workbook.js';

const maxId = 4294967295;
const ephemeralKey = randomBytes(32);
```

#### Before (100,17)

```js
  };
}

function styledSheet(book, name, columns) {
  const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1, showGridLines: false }] });
  sheet.columns = columns.map(column => ({ header: column, width: Math.min(30, Math.max(15, column.length + 3)) }));
  sheet.getRow(1).eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5597' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  });
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return sheet;
}

const formLabel = id => productForms.find(form => form.id === id)?.name || id;

export async function exportInventoryWorkbook(snapshot) {
```

#### After

```js
  };
}

const formLabel = id => productForms.find(form => form.id === id)?.name || id;

export async function exportInventoryWorkbook(snapshot) {
```

### `backend/src/inventory-workbook.js`

#### Before (10,6)

```js
const maxExpandedBytes = 24 * 1024 * 1024;
const maxWorksheets = 12;

function inspectArchive(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (error, archive) => {
```

#### After

```js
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
```

### `backend/test/product-stock.mysql.test.js`

#### Before (817,4)

```js
      const dashboard = await get('/dashboard');
      assert.equal(dashboard.distribution.low + dashboard.distribution.out, Number(expected.total));
    });
  });
```

#### After

```js
      const dashboard = await get('/dashboard');
      assert.equal(dashboard.distribution.low + dashboard.distribution.out, Number(expected.total));
    });

    await t.test('reports reconcile full results, preserve historical materials, and export filtered non-signed data', async () => {
      const report = (type, filters = {}) => get('/reports/' + type + '/data?' + new URLSearchParams(filters));
      const request = (path, cookie = admin) => fetch(origin + '/reports/' + path, { headers: { Cookie: cookie } });
      const metric = (data, label) => data.metrics.find(row => row.label === label).value;
      assert.equal((await request('valuation/data', '')).status, 401);
      assert.equal((await request('inventory/export', '')).status, 401);
      assert.equal((await request('synchronization/data', staff)).status, 403);
      assert.equal((await request('missing/data')).status, 404);
      for (const query of ['from=2025-02-29', 'from=2026-03-01&to=2026-01-01', 'kind=other', 'user=x&user=y', 'location=0', 'bad=1']) {
        assert.equal((await request('movements/data?' + query)).status, 400);
      }
      assert.equal((await request('inventory/data?stockStatus=bogus')).status, 400);

      const [reportCategory] = await db.execute('INSERT INTO categories (name) VALUES (?)', ['Report fixtures']);
      const categoryId = reportCategory.insertId;
      const rack = location.insertId;
      const [otherRack] = await db.execute('INSERT INTO locations (name) VALUES (?)', ['Report second rack']);
      const catalogue = { ...metadata, categoryId, locationId: rack, stockUnit: 'plates', remnantTracking: false };
      for (const [sku, name, cost, quantity] of [
        ['000070', '=HYPERLINK("https://invalid.example","Ø plate")', '1.2345', 7],
        ['REPORT-MISSING', 'Unpriced plate', null, 3], ['REPORT-ZERO', 'Zero cost plate', '0', 2],
        ['REPORT-UNINITIALIZED', 'Uninitialized plate', null, 0], ['REPORT-OUT', 'Initialized zero plate', null, 0],
      ]) {
        const response = await send('/products', { ...catalogue, sku, name, quantity,
          unitCost: sku === '000070' ? '1.23' : cost ?? '0', requestId: randomUUID() });
        assert.equal(response.status, 201, sku);
        const { id: productId } = await response.json();
        if (cost === null) await db.execute('UPDATE products SET unit_cost=NULL WHERE id=?', [productId]);
        if (sku === '000070') {
          // The live schema can hold legacy four-place costs. Catalogue entry keeps its two-place rule.
          await db.execute('UPDATE products SET unit_cost=? WHERE id=?', [cost, productId]);
          const posting = await send('/products/' + productId + '/movements', {
            kind: 'transfer', locationId: rack, destinationId: otherRack.insertId, quantity: 2,
            expectedQuantity: 7, expectedVersion: '1', expectedDestination: 0, expectedDestinationVersion: '0',
            reason: 'Report rack transfer', requestId: randomUUID(),
          });
          assert.equal(posting.status, 201);
        } else if (sku === 'REPORT-OUT') {
          assert.equal((await send('/movements', { kind: 'opening', reason: 'Record physical zero',
            effectiveDate: '2020-01-02', lines: [{ productId, locationId: rack, quantity: 0 }], requestId: randomUUID() })).status, 201);
        }
      }
      const filter = { category: categoryId };
      const [valuation, byLocation, byCategory, dashboardData] = await Promise.all([
        report('valuation', filter), report('location', filter), report('category', filter), get('/dashboard'),
      ]);
      for (const data of [valuation, byLocation, byCategory]) {
        assert.equal(metric(data, 'Registered Active Products'), '5');
        assert.equal(metric(data, 'Initialized Products'), '4');
        assert.equal(metric(data, 'Products with Unvalued Stock'), '1');
        assert.equal(metric(data, 'Initialized Products with Confirmed Zero Cost'), '1');
        assert.equal(metric(data, 'Known Inventory Value'), '8.6415');
        assert.deepEqual(data.groups[0].rows.map(row => row.map(String)), [['plates', '12', '3']]);
      }
      assert.equal(valuation.total, 5);
      assert.equal(byLocation.total, 6);
      assert.equal(dashboardData.categories.find(row => row.id === categoryId).value, '8.6415');
      assert.deepEqual(byLocation.groups[1].rows.map(row => String(row[3])).sort(), ['2.4690', '6.1725']);
      const row = sku => valuation.rows.find(row => row.sku === sku);
      assert.deepEqual([row('REPORT-UNINITIALIZED').stock_status, row('REPORT-UNINITIALIZED').quantity], ['not_initialized', null]);
      assert.deepEqual([row('REPORT-OUT').stock_status, Number(row('REPORT-OUT').quantity)], ['out_of_stock', 0]);
      assert.equal(row('REPORT-MISSING').unit_cost, null);
      assert.equal(row('REPORT-ZERO').unit_cost, '0.0000');
      const specific = await report('valuation', { ...filter, location: otherRack.insertId });
      assert.equal(metric(specific, 'Known Inventory Value'), '2.4690');
      assert.deepEqual(specific.rows.map(row => [row.sku, Number(row.quantity)]), [['000070', 2]]);
      const [[independent]] = await db.execute(`SELECT CAST(SUM(b.quantity*p.unit_cost) AS DECIMAL(40,4)) AS total
        FROM stock_balances b JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id
        WHERE p.category_id=? AND p.active AND l.active AND b.has_movement`, [categoryId]);
      assert.equal(independent.total, metric(valuation, 'Known Inventory Value'));
      const transfers = await report('movements', { ...filter, kind: 'transfer', user: 'receipt-admin' });
      assert.equal(metric(transfers, 'Transactions'), '1');
      assert.deepEqual(transfers.groups[0].rows.map(row => row.map(String)), [['plates', '0', '0', '2', '2', '0', '0', '0']]);
      assert.deepEqual(transfers.rows.map(row => [row.stock_before, row.delta, row.stock_after]).sort(), [[0, 2, 2], [7, -2, 5]]);
      const opening = await report('stock-in', { ...filter, from: '2020-01-02', to: '2020-01-02' });
      assert.deepEqual(opening.rows.map(row => [row.type, row.sku, row.delta]), [['opening', 'REPORT-OUT', 0]]);
      assert.equal((await report('stock-in', { ...filter, from: '2020-01-01', to: '2020-01-01' })).total, 0);
      const previousDay = await history('opening', '2020-01-01 15:59:59');
      const startingDay = await history('opening', '2020-01-01 16:00:00');
      const day = await report('stock-in', { from: '2020-01-02', to: '2020-01-02' });
      assert.ok(day.rows.some(row => row.key.startsWith('4:' + startingDay + ':')));
      assert.ok(!day.rows.some(row => row.key.startsWith('4:' + previousDay + ':')));
      assert.equal((await report('movements', { customer: '___absent___' })).total, 0);
      const excelMoves = await report('movements', { kind: 'excel' });
      assert.ok(excelMoves.total > 0 && excelMoves.rows.every(row => row.batch && row.entry === 'Full-sized ledger'));
      const syncHistory = await report('synchronization');
      assert.ok(syncHistory.rows.some(row => row.status === 'committed' && Number(row.posted) > 0));
      const returns = await report('returns', { disposition: 'unused' });
      assert.ok(returns.rows.some(row => Number(row.restoration) > 0 && row.original_reference));
      assert.ok(returns.rows.some(row => row.reference.startsWith('TEST-RETURN-') && row.restoration === null));
      const offcuts = await report('returns', { disposition: 'remnant' });
      assert.ok(offcuts.rows.some(row => row.geometry && Number(row.restoration) === 0));
      const remnants = await report('remnants');
      assert.ok(remnants.rows.some(row => row.parent && row.original_spec));
      assert.ok(remnants.rows.filter(row => row.remnant_status !== 'available').every(row => row.available === 'No'));
      const lifecycle = await report('lifecycle');
      assert.ok(lifecycle.rows.some(row => row.event === 'disposed'));

      const snapshot = await request('inventory/print');
      assert.equal(snapshot.status, 200);
      const all = await snapshot.json();
      for (let pageNumber = 1; pageNumber <= Math.ceil(all.total / 25); pageNumber++) {
        const paged = await report('inventory', { page: pageNumber });
        assert.deepEqual(paged.metrics, all.metrics);
        assert.deepEqual(paged.rows, all.rows.slice((pageNumber - 1) * 25, pageNumber * 25));
      }
      const excel = await request('valuation/export?category=' + categoryId);
      assert.equal(excel.status, 200);
      const exported = await readInventoryWorkbook(Buffer.from(await excel.arrayBuffer()));
      const [info, records] = exported.sheets;
      assert.equal(records.rowCount, valuation.total + 1);
      const headers = records.getRow(1).values;
      const plate = records.getRows(2, valuation.total).find(record => record.getCell(1).value === '000070');
      assert.equal(plate.getCell(2).type, ExcelJS.ValueType.String);
      assert.equal(plate.getCell(2).value, row('000070').product);
      assert.equal(plate.getCell(headers.indexOf('Known Inventory Value')).value, '8.6415');
      const missing = records.getRows(2, valuation.total).find(record => record.getCell(1).value === 'REPORT-MISSING');
      assert.equal(missing.getCell(headers.indexOf('Unit Cost')).value, null);
      assert.ok(info.getColumn(2).values.includes('Report fixtures'));
      assert.ok(!headers.includes('JAVAPRO Baseline'));
    });
  });
```

### `frontend/src/App.jsx`

#### Before (3,7)

```jsx
import { api, useData } from './api.js';
import { Data, Notice, Page, useConfirmation } from './ui.jsx';
import { Brand, Workspace } from './Workspace.jsx';
import { Dashboard, History, Reports, StockInHistory } from './overview.jsx';
import { Catalogue, Product, ProductEditor } from './catalogue.jsx';
import { Inventory } from './Inventory.jsx';
import { InventoryExcel } from './InventoryExcel.jsx';
```

#### After

```jsx
import { api, useData } from './api.js';
import { Data, Notice, Page, useConfirmation } from './ui.jsx';
import { Brand, Workspace } from './Workspace.jsx';
import { Dashboard, History, StockInHistory } from './overview.jsx';
import { Reports } from './Reports.jsx';
import { Catalogue, Product, ProductEditor } from './catalogue.jsx';
import { Inventory } from './Inventory.jsx';
import { InventoryExcel } from './InventoryExcel.jsx';
```

#### Before (191,7)

```jsx
      <Route path="/search" element={<Catalogue search />} />
      <Route path="/movements" element={<History />} />
      <Route path="/import" element={restricted(<InventoryExcel />)} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/notifications" element={<Notifications admin={admin} />} />
      <Route path="/customers" element={<PendingWorkflow title="Customers" action="Add customer" detail="Customer records require an approved database structure." />} />
      <Route path="/users" element={restricted(<Users user={user} />)} />
```

#### After

```jsx
      <Route path="/search" element={<Catalogue search />} />
      <Route path="/movements" element={<History />} />
      <Route path="/import" element={restricted(<InventoryExcel />)} />
      <Route path="/reports" element={<Reports admin={admin} />} />
      <Route path="/notifications" element={<Notifications admin={admin} />} />
      <Route path="/customers" element={<PendingWorkflow title="Customers" action="Add customer" detail="Customer records require an approved database structure." />} />
      <Route path="/users" element={restricted(<Users user={user} />)} />
```

### `frontend/src/api.js`

#### Before (1,5)

```js
import { useEffect, useState } from 'react';
import { previewLabels } from '../../shared/inventory-workbook.js';

const count = value => Number.isSafeInteger(value) && value >= 0;
const unsigned = value => count(value) || typeof value === 'string' && /^\d{1,20}$/.test(value) && BigInt(value) <= 18446744073709551615n;
```

#### After

```js
import { useEffect, useState } from 'react';
import { previewLabels } from '../../shared/inventory-workbook.js';
import { reports } from '../../shared/inventory-reports.js';

const count = value => Number.isSafeInteger(value) && value >= 0;
const unsigned = value => count(value) || typeof value === 'string' && /^\d{1,20}$/.test(value) && BigInt(value) <= 18446744073709551615n;
```

#### Before (19,6)

```js
function validResponse(path, method, data) {
  if (!data || typeof data !== 'object') return false;
  const [resource, query = ''] = path.split('?');
  if (resource === '/stock-alerts/summary') return counts(data, ['active', 'resolved', 'unread']);
  const alert = row => row && identifier(row.id) && identifier(row.product_id) && typeof row.name === 'string' &&
    typeof row.sku === 'string' && count(row.revision) && timestamp(row.opened_at) &&
```

#### After

```js
function validResponse(path, method, data) {
  if (!data || typeof data !== 'object') return false;
  const [resource, query = ''] = path.split('?');
  const report = resource.match(/^\/reports\/([a-z-]+)\/(?:data|print)$/);
  if (report) {
    const columns = reports[report[1]]?.columns;
    const cell = value => value === null || ['string', 'number'].includes(typeof value);
    const pairs = row => list(row, cell) && row.length === 2;
    return !!columns && typeof data.title === 'string' && timestamp(data.generatedAt) &&
      counts(data, ['page', 'pageSize', 'total']) && data.page > 0 && data.pageSize > 0 &&
      list(data.rows, row => row && typeof row.key === 'string' && columns.every(key => cell(row[key]))) &&
      list(data.appliedFilters, pairs) && list(data.metrics, row => row && typeof row.label === 'string' && typeof row.value === 'string') &&
      list(data.groups, group => group && typeof group.title === 'string' && list(group.columns, value => typeof value === 'string') &&
        list(group.rows, row => list(row, cell) && row.length === group.columns.length));
  }
  if (resource === '/stock-alerts/summary') return counts(data, ['active', 'resolved', 'unread']);
  const alert = row => row && identifier(row.id) && identifier(row.product_id) && typeof row.name === 'string' &&
    typeof row.sku === 'string' && count(row.revision) && timestamp(row.opened_at) &&
```

#### Before (96,7)

```js
  return true;
}

export async function api(path, { body, headers, ...options } = {}) {
  const raw = body instanceof Blob;
  const isStartupRequest = path === '/session' || path === '/health/ready' || path === '/health/database';
  const signal = isStartupRequest
```

#### After

```js
  return true;
}

export async function api(path, { body, headers, download, ...options } = {}) {
  const raw = body instanceof Blob;
  const isStartupRequest = path === '/session' || path === '/health/ready' || path === '/health/database';
  const signal = isStartupRequest
```

#### Before (125,6)

```js
    if (error.status === 401 && path !== '/session') window.dispatchEvent(new Event('inventory-session-expired'));
    throw error;
  }
  const data = response.status === 204 ? undefined : await response.json().catch(() => null);
  if (response.status !== 204 && !validResponse(path, options.method || 'GET', data)) throw new Error('The inventory service returned an invalid response. Try again.');
  if (options.method && options.method !== 'GET' && affectsAlerts.test(path.split('?')[0])) {
```

#### After

```js
    if (error.status === 401 && path !== '/session') window.dispatchEvent(new Event('inventory-session-expired'));
    throw error;
  }
  if (download) {
    if (response.headers.get('Content-Type')?.split(';')[0] !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
      throw new Error('The inventory service returned an invalid Excel workbook.');
    }
    return response.blob();
  }
  const data = response.status === 204 ? undefined : await response.json().catch(() => null);
  if (response.status !== 204 && !validResponse(path, options.method || 'GET', data)) throw new Error('The inventory service returned an invalid response. Try again.');
  if (options.method && options.method !== 'GET' && affectsAlerts.test(path.split('?')[0])) {
```

### `frontend/src/overview.jsx`

#### Before (1,7)

```jsx
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { InventoryExcelExport } from './InventoryExcel.jsx';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';

const movementLabel = kind => movementNames[kind] || kind.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
```

#### After

```jsx
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';

const movementLabel = kind => movementNames[kind] || kind.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
```

#### Before (95,34)

```jsx
    </>}</Data>
  </section>;
}

const difference = row => BigInt(row.balance) - BigInt(row.ledger_quantity);

function exportReport(rows) {
  const sanitize = value => {
    const text = String(value ?? '');
    const safe = /^\s*[=+@-]/.test(text) && typeof value === 'string' ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const csv = [['SKU','Product','Location','Balance','Ledger','Difference'], ...rows.map(row => [
    row.sku,row.name,row.location,BigInt(row.balance),BigInt(row.ledger_quantity),difference(row),
  ])].map(row => row.map(sanitize).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'javapro-stock-reconciliation.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Reports() {
  const state = useData('/reports/reconciliation');
  return <Page title="Reports" action={<div className="actions"><button className="primary" disabled={!state.data?.length}
    onClick={() => exportReport(state.data)}>Export CSV</button><InventoryExcelExport /></div>}>
    <div className="panel stack"><h2>Stock reconciliation</h2>
      <Data state={state}>{rows => <Table label="Stock reconciliation" empty="No recorded stock balances to reconcile."
        columns={['SKU','Product Name','Storage Location','Balance','Ledger','Difference']}
        rows={rows.map(row => ({ key: row.sku + ':' + row.location,
          cells: [row.sku,row.name,row.location,number(row.balance),number(row.ledger_quantity),number(difference(row))],
        }))} />}</Data>
    </div>
  </Page>;
}
```

#### After

```jsx
    </>}</Data>
  </section>;
}
```

### `frontend/test/live-data-transition.spec.js`

#### Before (25,7)

```js
      summary: { registered: 0, in_stock: 0, low_stock: 0, out_of_stock: 0, not_initialized: 0 },
      products: [], total: 0, page: 1, pageSize: 25,
    } });
    if (path === '/api/reports/reconciliation') return route.fulfill({ json: [] });
    if (path === '/api/lookups') return route.fulfill({ json: { categories: [], locations: [] } });
    throw new Error('Unexpected request ' + path);
  });
```

#### After

```js
      summary: { registered: 0, in_stock: 0, low_stock: 0, out_of_stock: 0, not_initialized: 0 },
      products: [], total: 0, page: 1, pageSize: 25,
    } });
    if (path === '/api/reports/inventory/data') return route.fulfill({ json: { title: 'Inventory Summary', rows: [],
      page: 1, pageSize: 25, total: 0, generatedAt: '2026-12-12T00:00:00Z', appliedFilters: [], metrics: [], groups: [] } });
    if (path === '/api/lookups') return route.fulfill({ json: { categories: [], locations: [] } });
    throw new Error('Unexpected request ' + path);
  });
```

#### Before (54,8)

```js
  await expect(page.getByRole('heading', { name: 'Stock In History' })).toBeVisible();
  await expect(page.getByText('location is required before posting stock.', { exact: false })).toBeVisible();
  await page.goto(new URL('/reports', server).href);
  await expect(page.getByText('No recorded stock balances to reconcile.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeDisabled();

  online = false;
  await page.goto(new URL('/', server).href);
```

#### After

```js
  await expect(page.getByRole('heading', { name: 'Stock In History' })).toBeVisible();
  await expect(page.getByText('location is required before posting stock.', { exact: false })).toBeVisible();
  await page.goto(new URL('/reports', server).href);
  await expect(page.getByText('No records match this report.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export to Excel' })).toBeDisabled();

  online = false;
  await page.goto(new URL('/', server).href);
```

### `frontend/test/remnants.spec.js`

#### Before (74,7)

```js
  await page.getByRole('combobox', { name: 'Storage Location' }).selectOption('3');
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('code');
  await expect(page.getByRole('link', { name: remnant.code })).toBeVisible();
  expect(filters).toMatchObject({ q: remnant.code, status: 'available', location: '3', sort: 'code' });
  await page.getByRole('link', { name: remnant.code }).click();
  await expect(page.getByRole('heading', { name: remnant.code })).toBeVisible();
  await expect(page.getByText(source.reference, { exact: true })).toBeVisible();
```

#### After

```js
  await page.getByRole('combobox', { name: 'Storage Location' }).selectOption('3');
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('code');
  await expect(page.getByRole('link', { name: remnant.code })).toBeVisible();
  await expect.poll(() => filters).toMatchObject({ q: remnant.code, status: 'available', location: '3', sort: 'code' });
  await page.getByRole('link', { name: remnant.code }).click();
  await expect(page.getByRole('heading', { name: remnant.code })).toBeVisible();
  await expect(page.getByText(source.reference, { exact: true })).toBeVisible();
```

### `frontend/test/workspace.spec.js`

#### Before (61,7)

```js
    rule: item.id, targets: item.nodes.map(node => node.target),
  })));
  expect(violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => window.innerWidth));
  expect(errors).toEqual([]);
});

```

#### After

```js
    rule: item.id, targets: item.nodes.map(node => node.target),
  })));
  expect(violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});

```

#### Before (75,4)

```js
  const response = await page.request.get('/api/stock');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual(expect.any(Array));
});
```

#### After

```js
  const response = await page.request.get('/api/stock');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual(expect.any(Array));
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Inventory Summary', exact: true })).toBeVisible();
  const report = await page.request.get('/api/reports/inventory/data');
  const inventory = await page.request.get('/api/inventory');
  expect(report.status()).toBe(200);
  expect(inventory.status()).toBe(200);
  const { summary } = await inventory.json();
  expect((await report.json()).total).toBe(summary.registered);
});
```

## Complete new source and test files

### `backend/src/inventory-reports.js`

```js
import { withConnection } from './db.js';
import { HttpError, field, integer, requestFields } from './validation.js';
import { inventoryQuery, lifecycleQuery, movementQuery, reconciliationQuery, remnantQuery,
  returnQuery, synchronizationQuery } from './report-queries.js';
import { reportChoices, reportFilterLabels, reports, reportExportLimit, reportPrintLimit } from '../../shared/inventory-reports.js';
import { dimensionLabels, productForms } from '../../shared/product-validation.js';

const inventoryTypes = new Set(['inventory', 'category', 'location', 'valuation', 'shortages']);
const movementTypes = new Set(['movements', 'stock-in', 'stock-out', 'usage']);
const sources = { returns: returnQuery, remnants: remnantQuery, lifecycle: lifecycleQuery,
  synchronization: synchronizationQuery, reconciliation: reconciliationQuery };
const pageSize = 25;
const exportLimits = { print: reportPrintLimit, excel: reportExportLimit };
const totalsColumns = {
  units: ['Unit', 'Available Quantity', 'Quantity with Missing Cost'],
  valuation: ['Group', 'Registered Products', 'Initialized Products', 'Known Inventory Value'],
  movements: ['Unit', 'Received', 'Issued', 'Transferred In', 'Transferred Out', 'Other Additions', 'Other Deductions', 'Net Ledger Change'],
  returns: ['Unit', 'Disposition', 'Quantity Returned', 'Full-Sized Stock Restored'],
};
const datePattern = /^(?:19\d{2}|[2-9]\d{3})-\d{2}-\d{2}$/;

function validateDate(value, label) {
  const date = new Date(value + 'T00:00:00Z');
  if (!datePattern.test(value) || value >= '9999-01-01' || isNaN(date) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, label + ' must be a valid calendar date.');
  }
}

export function validateReport(type, query, mode) {
  if (!Object.hasOwn(reports, type)) throw new HttpError(404, 'Report not found.');
  const configuration = reports[type];
  requestFields(query, [...configuration.filters, ...(!mode ? ['page'] : [])]);
  const filters = {};
  for (const key of configuration.filters) {
    const label = reportFilterLabels[key];
    const value = field(query[key], label, ['q', 'customer'].includes(key) ? 200 : 160, { optional: true });
    if (!value) continue;
    if (Object.hasOwn(reportChoices, key) && !Object.hasOwn(reportChoices[key], value)) {
      throw new HttpError(400, 'Select a valid ' + label.toLowerCase() + '.');
    }
    if (key === 'category' || key === 'location') integer(value, label, { max: 4294967295 });
    if (key === 'from' || key === 'to') validateDate(value, label);
    filters[key] = value;
  }
  if (filters.from && filters.to && filters.from > filters.to) throw new HttpError(400, 'From Date must be on or before To Date.');
  return { type, filters, page: integer(query.page ?? 1, 'Page', { max: 100000 }), mode };
}

function utcBoundary(value, next) {
  const time = Date.parse(value + 'T00:00:00+08:00') + (next ? 86400000 : 0);
  return new Date(time).toISOString().slice(0, 19).replace('T', ' ');
}

function where({ type, filters }) {
  const conditions = [];
  const parameters = [];
  const filter = (sql, ...params) => { conditions.push(sql); parameters.push(...params); };
  if (type === 'shortages') filter("stock_status IN ('low_stock','out_of_stock')");
  if (filters.q) {
    const identifiers = ({ movements: ',remnant', usage: ',remnant', returns: ',source_remnant,CAST(created_ids AS CHAR)',
      remnants: ',remnant,parent', lifecycle: ',remnant,parent' })[type] || '';
    filter("LOCATE(?,CONCAT_WS(' ',sku,product" + identifiers + '))>0', filters.q);
  }
  if (filters.category) filter('category_id=?', Number(filters.category));
  if (filters.location) {
    const id = Number(filters.location);
    if (['movements', 'usage', 'lifecycle'].includes(type)) filter('(location_id=? OR from_location_id=? OR to_location_id=?)', id, id, id);
    else filter('location_id=?', id);
  }
  for (const [key, column] of [['stockStatus', 'stock_status'], ['kind', 'type'], ['disposition', 'disposition'], ['remnantStatus', 'remnant_status']]) {
    if (filters[key]) filter(column + '=?', filters[key]);
  }
  if (filters.from) filter('date>=?', utcBoundary(filters.from, false));
  if (filters.to) filter('date<?', utcBoundary(filters.to, true));
  if (filters.customer) filter('LOCATE(?,customer)>0', filters.customer);
  if (filters.user) filter("LOCATE(?,CONCAT_WS(' ',actor,user_name))>0", filters.user);
  return { clause: conditions.length ? ' WHERE ' + conditions.join(' AND ') : '', parameters };
}

const metric = (label, value) => ({ label, value: String(value ?? 0) });
const group = (title, columns, rows) => ({ title, columns, rows });
const moneySum = 'CAST(COALESCE(SUM(value),0) AS DECIMAL(40,4))';
const initialized = 'COUNT(DISTINCT IF(quantity IS NOT NULL,product_id,NULL))';

async function inventoryTotals(read, stats, type) {
  const [[s]] = await read(`SELECT COUNT(DISTINCT product_id) AS products,${initialized} AS initialized,
    COUNT(DISTINCT IF(quantity>0 AND unit_cost IS NULL,product_id,NULL)) AS unpriced,
    COUNT(DISTINCT IF(quantity IS NOT NULL AND unit_cost=0,product_id,NULL)) AS zero_cost,
    COUNT(DISTINCT IF(quantity>0 AND unit_cost IS NOT NULL,product_id,NULL)) AS priced,
    ${moneySum} AS known FROM filtered`);
  const metrics = [metric('Registered Active Products', s.products), metric('Initialized Products', s.initialized),
    metric('Not Initialized', Number(s.products) - Number(s.initialized)),
    metric('Known Inventory Value', Number(s.unpriced) && !Number(s.priced) ? 'Unavailable' : s.known),
    metric('Products with Unvalued Stock', s.unpriced), metric('Initialized Products with Confirmed Zero Cost', s.zero_cost)];
  const [units] = await read(`SELECT unit,SUM(quantity) AS quantity,
    SUM(IF(unit_cost IS NULL,quantity,0)) AS unpriced FROM filtered WHERE quantity IS NOT NULL GROUP BY unit ORDER BY unit`);
  const groups = [group('Available Stock by Unit', totalsColumns.units, units.map(row => [row.unit, row.quantity, row.unpriced]))];
  if (['category', 'location'].includes(type)) {
    const by = type === 'category' ? 'category' : 'location';
    const [rows] = await read(`SELECT ${by} AS label,COUNT(DISTINCT product_id) AS products,
      ${initialized} AS initialized,${moneySum} AS known,
      COUNT(DISTINCT IF(quantity>0 AND unit_cost IS NULL,product_id,NULL)) AS unpriced,
      COUNT(DISTINCT IF(quantity>0 AND unit_cost IS NOT NULL,product_id,NULL)) AS priced
      FROM filtered GROUP BY ${by}_id,${by} ORDER BY ${by},${by}_id`);
    groups.push(group(by === 'category' ? 'Category Totals' : 'Storage Location Totals',
      [...totalsColumns.valuation, 'Products with Unvalued Stock'],
      rows.map(row => [row.label ?? 'No active storage location', row.products, row.initialized,
        Number(row.unpriced) && !Number(row.priced) ? 'Unavailable' : row.known, row.unpriced])));
  }
  return { ...stats, metrics, groups };
}

async function movementTotals(read, stats) {
  const [[s]] = await read(`SELECT COUNT(DISTINCT transaction_id) AS transactions,COUNT(delta) AS line_count,
    COUNT(CASE WHEN sort_kind IN (2,3) THEN 1 END) AS material,
    COUNT(CASE WHEN sort_kind=4 THEN 1 END) AS header_count FROM filtered`);
  const [rows] = await read(`SELECT unit,
    SUM(IF(type IN ('opening','in'),delta,0)) AS received,
    SUM(IF(type='out',-delta,0)) AS issued,
    SUM(IF(type='transfer' AND delta>0,delta,0)) AS transfer_in,
    SUM(IF(type='transfer' AND delta<0,-delta,0)) AS transfer_out,
    SUM(IF(type NOT IN ('opening','in','out','transfer') AND delta>0,delta,0)) AS added,
    SUM(IF(type NOT IN ('opening','in','out','transfer') AND delta<0,-delta,0)) AS deducted,
    SUM(delta) AS net FROM filtered WHERE delta IS NOT NULL GROUP BY unit ORDER BY unit`);
  return { ...stats, metrics: [metric('Transactions', s.transactions), metric('Ledger Lines', s.line_count),
    metric('Material-Only Records', s.material), metric('Headers Without Detail', s.header_count)], groups: [group('Full-Sized Ledger by Unit', totalsColumns.movements,
    rows.map(row => [row.unit, row.received, row.issued, row.transfer_in, row.transfer_out, row.added, row.deducted, row.net]))] };
}

async function otherTotals(read, stats, type) {
  let metrics = [metric('Matching Records', stats.total)];
  const groups = [];
  if (type === 'returns') {
    const [[s]] = await read('SELECT COUNT(DISTINCT transaction_id) AS transactions FROM filtered');
    metrics = [metric('Return Transactions', s.transactions), metric('Return Lines', stats.total)];
    const [rows] = await read(`SELECT unit,disposition,SUM(returned) AS returned,SUM(restoration) AS restored
      FROM filtered GROUP BY unit,disposition ORDER BY unit,disposition`);
    groups.push(group('Returns by Unit and Disposition', totalsColumns.returns,
      rows.map(row => [row.unit, reportChoices.disposition[row.disposition], row.returned, row.restored])));
  } else if (type === 'remnants') {
    const [[s]] = await read('SELECT COALESCE(SUM(available),0) AS available FROM filtered');
    metrics.push(metric('Available Remnants', s.available));
  } else if (type === 'lifecycle') {
    const [rows] = await read('SELECT event,COUNT(*) AS total FROM filtered GROUP BY event ORDER BY event');
    metrics.push(...rows.map(row => metric('Events: ' + row.event, row.total)));
  } else if (type === 'synchronization') {
    const [rows] = await read('SELECT status,COUNT(*) AS total FROM filtered GROUP BY status ORDER BY status');
    metrics.push(...rows.map(row => metric('Batches: ' + row.status, row.total)));
  } else if (type === 'reconciliation') {
    const [[s]] = await read('SELECT COUNT(CASE WHEN difference<>0 THEN 1 END) AS mismatch FROM filtered');
    metrics.push(metric('Balance Mismatches', s.mismatch));
  }
  return { ...stats, metrics, groups };
}

function dimensionsText(spec) {
  if (Array.isArray(spec)) return spec.map(row => row.code + ': ' + dimensionsText(row.details)).join(' · ');
  if (!spec) return null;
  const dimensions = spec.dimensions || spec;
  const form = productForms.find(row => row.id === spec.material_form)?.name || spec.material_form;
  return [form || spec.shape, spec.material_grade,
    ...Object.entries(dimensionLabels).flatMap(([key, label]) => dimensions[key] != null ? [label + ' ' + dimensions[key] + ' mm'] : []),
    spec.usable_area_mm2 != null ? 'Usable area ' + spec.usable_area_mm2 + ' mm²' : null,
    spec.usable_length_mm != null ? 'Usable length ' + spec.usable_length_mm + ' mm' : null,
    spec.description].filter(Boolean).join(' · ') || null;
}

function reportRows(type, rows) {
  return rows.map(row => ({
    key: [row.sort_kind, row.id, row.location_id].join(':'),
    ...Object.fromEntries(reports[type].columns.map(key => {
      let value = row[key];
      if (['specification', 'geometry', 'original_spec'].includes(key)) value = dimensionsText(value);
      if (key === 'available') value = Number(value) === 1 ? 'Yes' : 'No';
      if (key === 'remnant' && row.created_ids) value = row.created_ids.join(', ');
      return [key, value ?? null];
    })),
  }));
}

export function readInventoryReport(spec, user, connect = withConnection) {
  const { type, filters, page, mode } = spec;
  if (type === 'synchronization' && user.role !== 'admin') throw new HttpError(403, 'Administrator access is required.');
  const inventory = inventoryTypes.has(type);
  const movement = movementTypes.has(type);
  const source = inventory ? inventoryQuery(type, filters.location) : movement ? movementQuery(type) : sources[type];
  const { clause, parameters } = where(spec);
  const inputs = type === 'synchronization' ? [user.id, ...parameters] : parameters;
  const ordering = inventory ? (type === 'location' ? 'location,location_id,sku,id' : type === 'category'
    ? 'category,sku,id' : type === 'valuation' ? 'value DESC,sku,id' : 'sku,id')
    : type === 'reconciliation' ? 'sku,id,location_id' : type === 'remnants' ? 'remnant,id'
      : 'date DESC,' + (movement ? 'transaction_id DESC,sort_kind,' : '') + 'id DESC';
  return connect(async connection => {
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION READ ONLY');
    try {
      const read = (sql, args = []) => connection.execute(
        'WITH source_rows AS (' + source + '),filtered AS (SELECT * FROM source_rows' + clause + ') ' + sql, [...inputs, ...args]);
      const [[{ total }]] = await read('SELECT COUNT(*) AS total FROM filtered');
      const limit = mode ? exportLimits[mode] : pageSize;
      if (mode && Number(total) > limit) throw new HttpError(400, 'This report exceeds the ' + limit + '-record limit. Narrow the filters.');
      const summary = await (inventory ? inventoryTotals : movement ? movementTotals : otherTotals)(read, { total: Number(total) }, type);
      const [rows] = await read(`SELECT * FROM filtered ORDER BY ${ordering} LIMIT ? OFFSET ?`, [limit, mode ? 0 : (page - 1) * limit]);
      const appliedFilters = [];
      for (const [key, value] of Object.entries(filters)) {
        let label = reportChoices[key]?.[value] ?? value;
        if (key === 'category' || key === 'location') {
          const table = key === 'category' ? 'categories' : 'locations';
          const [[row]] = await connection.execute('SELECT name FROM ' + table + ' WHERE id=?', [Number(value)]);
          label = row?.name ?? 'ID ' + value;
        }
        appliedFilters.push([reportFilterLabels[key], label]);
      }
      await connection.commit();
      return { title: reports[type].title, page, pageSize: limit, ...summary, appliedFilters,
        generatedAt: new Date().toISOString(), rows: reportRows(type, rows) };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}
```

### `backend/src/report-export.js`

```js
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
```

### `backend/src/report-queries.js`

```js
import { productBalances, productStockStatus } from './stock-classification.js';

const product = 'p.id AS product_id,p.sku,p.name AS product,p.category_id,c.name AS category';
const catalogue = 'JOIN products p ON p.id='; // The remaining expression is fixed by each report.
const reference = alias => `COALESCE(${alias}.transaction_code,NULLIF(${alias}.reference,''))`;
const actor = alias => `COALESCE(NULLIF(${alias}.display_name,''),${alias}.username)`;
const historicalProduct = `p.id AS product_id,
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.specification_json,'$.sku')),p.sku) AS sku,
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.specification_json,'$.name')),p.name) AS product,p.category_id,c.name AS category`;
const specifications = `JSON_OBJECT('material_form',p.material_form,'material_grade',p.material_grade,
  'length_mm',p.length_mm,'width_mm',p.width_mm,'height_mm',p.height_mm,'diameter_mm',p.diameter_mm,
  'thickness_mm',p.thickness_mm,'wall_thickness_mm',p.wall_thickness_mm,'second_leg_mm',p.second_leg_mm,
  'description',NULLIF(p.description,''))`;

export function inventoryQuery(type, location) {
  const byLocation = type === 'location' || !!location;
  const quantity = byLocation ? 'IF(b.product_id IS NULL,NULL,COALESCE(s.quantity,0))' : 'b.quantity';
  const storage = byLocation ? 'COALESCE(s.location_id,IF(b.product_id IS NULL,p.default_location_id,NULL))' : 'p.default_location_id';
  return `SELECT p.id,${product},${storage} AS location_id,l.name AS location,
    default_storage.name AS default_location,${specifications} AS specification,p.stock_unit AS unit,${quantity} AS quantity,p.reorder_level AS reorder,
    ${productStockStatus} AS stock_status,p.unit_cost,CAST(${quantity}*p.unit_cost AS DECIMAL(40,4)) AS value,
    CASE WHEN b.product_id IS NULL THEN 'Not initialized' WHEN p.unit_cost IS NULL THEN 'Missing unit cost'
      WHEN p.unit_cost=0 THEN 'Confirmed zero cost' ELSE 'Known unit cost' END AS valuation
    FROM products p JOIN categories c ON c.id=p.category_id
    LEFT JOIN (${productBalances}) b ON b.product_id=p.id
    ${byLocation ? `LEFT JOIN (SELECT sb.product_id,sb.location_id,sb.quantity FROM stock_balances sb
      JOIN locations active_location ON active_location.id=sb.location_id AND active_location.active=TRUE
      WHERE sb.has_movement=TRUE) s ON s.product_id=p.id` : ''}
    LEFT JOIN locations l ON l.id=${storage}
    LEFT JOIN locations default_storage ON default_storage.id=p.default_location_id WHERE p.active=TRUE`;
}

const header = `m.id AS transaction_id,${reference('m')} AS reference,m.effective_at AS date,
  m.reason,m.remarks,m.customer_reference AS customer,m.external_reference,m.user_id,u.username AS user_name,${actor('u')} AS actor`;
const movementJoins = 'JOIN users u ON u.id=m.user_id';
const eventJoins = `JOIN remnants n ON n.id=e.remnant_id ${catalogue}n.product_id JOIN categories c ON c.id=p.category_id
  LEFT JOIN remnants parent ON parent.id=n.parent_remnant_id
  LEFT JOIN remnant_geometries g ON g.remnant_id=n.id
  LEFT JOIN locations origin ON origin.id=e.from_location_id LEFT JOIN locations destination ON destination.id=e.to_location_id`;

export function movementQuery(type) {
  const movementFilter = ({ 'stock-in': "m.kind IN ('opening','in')", 'stock-out': "m.kind='out'", usage: "m.kind='out'" })[type];
  const ledger = `SELECT x.id,1 AS sort_kind,${header},${historicalProduct},x.location_id,l.name AS location,
    NULL AS from_location_id,NULL AS to_location_id,IF(imported.id IS NULL,m.kind,'excel') AS type,
    'Full-sized ledger' AS entry,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.specification_json,'$.stock_unit')),p.stock_unit) AS unit,
    IF(i.id IS NULL,'Current catalogue','Issue snapshot') AS unit_basis,
    x.quantity_delta AS delta,x.stock_before,x.stock_after,
    NULL AS remnant,i.specification_json AS original_spec,imported.batch_id AS batch
    FROM stock_movements m JOIN stock_movement_lines x ON x.movement_id=m.id ${movementJoins}
    ${catalogue}x.product_id JOIN categories c ON c.id=p.category_id JOIN locations l ON l.id=x.location_id
    LEFT JOIN material_issue_units i ON i.source_movement_line_id=x.id AND i.piece_number=1
    LEFT JOIN (SELECT posted_movement_line_id,MIN(id) AS id,MIN(batch_id) AS batch_id FROM import_batch_rows
      WHERE posted_movement_line_id IS NOT NULL GROUP BY posted_movement_line_id) imported ON imported.posted_movement_line_id=x.id
    ${movementFilter ? 'WHERE ' + movementFilter : ''}`;
  const headerOnly = `SELECT m.id,4,${header},NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,m.kind,
    'Movement header',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL
    FROM stock_movements m ${movementJoins}
    WHERE NOT EXISTS(SELECT 1 FROM stock_movement_lines line WHERE line.movement_id=m.id)
    AND NOT EXISTS(SELECT 1 FROM material_events event_row WHERE event_row.movement_id=m.id)
    AND NOT EXISTS(SELECT 1 FROM material_returns r JOIN material_return_lines x ON x.return_id=r.id
      WHERE r.posting_movement_id=m.id AND x.source_movement_line_id IS NOT NULL AND x.disposition IN ('unusable','consumed'))
    ${movementFilter ? 'AND ' + movementFilter : ''}`;
  if (type === 'stock-in' || type === 'stock-out') return ledger + ' UNION ALL ' + headerOnly;
  const events = `SELECT e.id,2,${header},${product},COALESCE(e.to_location_id,e.from_location_id),
    COALESCE(destination.name,origin.name),e.from_location_id,e.to_location_id,m.kind,
    CONCAT('Remnant event: ',REPLACE(e.event_type,'_',' ')),NULL,NULL,NULL,NULL,NULL,n.remnant_code,g.geometry_json,NULL
    FROM stock_movements m JOIN material_events e ON e.movement_id=m.id ${movementJoins} ${eventJoins}
    ${type === 'usage' ? "WHERE e.event_type='issued'" : ''}`;
  if (type === 'usage') return [ledger, events, headerOnly].join(' UNION ALL ');
  // Full restoration has a ledger row and remnant creation has an event. Add only
  // return outcomes that lack either representation to this combined history.
  const materialOnly = `SELECT rline.id,3,${header},${product},rline.destination_location_id,l.name,NULL,NULL,m.kind,
    CONCAT('Material disposition: ',rline.disposition),NULL,NULL,NULL,NULL,NULL,NULL,i.specification_json,NULL
    FROM stock_movements m ${movementJoins} JOIN material_returns r ON r.posting_movement_id=m.id
    JOIN material_return_lines rline ON rline.return_id=r.id
    JOIN stock_movement_lines source ON source.id=rline.source_movement_line_id ${catalogue}source.product_id
    JOIN categories c ON c.id=p.category_id JOIN locations l ON l.id=rline.destination_location_id
    LEFT JOIN material_issue_units i ON i.id=rline.issued_unit_id
    WHERE rline.disposition IN ('unusable','consumed')`;
  return [ledger, events, materialOnly, headerOnly].join(' UNION ALL ');
}

export const returnQuery = `SELECT x.id,r.id AS transaction_id,r.reference_no AS reference,${reference('original')} AS original_reference,
  ${historicalProduct},x.destination_location_id AS location_id,l.name AS location,r.effective_at AS date,r.effective_at AS return_date,
  original.customer_reference AS customer,r.processed_by_user_id AS user_id,u.username AS user_name,${actor('u')} AS actor,
  x.quantity AS returned,x.disposition,IF(n.id IS NULL,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.specification_json,'$.stock_unit')),p.stock_unit),'remnants') AS unit,
  CASE WHEN x.source_movement_line_id IS NULL OR x.disposition<>'unused' THEN 0
    WHEN posted.quantity_delta=(
      SELECT SUM(unused.quantity) FROM material_return_lines unused
      JOIN stock_movement_lines issued ON issued.id=unused.source_movement_line_id
      WHERE unused.return_id=r.id AND unused.destination_location_id=x.destination_location_id
        AND issued.product_id=line.product_id AND unused.disposition='unused'
    ) THEN x.quantity END AS restoration,
  CAST(i.id AS CHAR) AS issued_piece,n.remnant_code AS source_remnant,
  (SELECT JSON_ARRAYAGG(child.remnant_code) FROM remnants child WHERE child.source_return_line_id=x.id) AS created_ids,
  COALESCE(i.specification_json,source_geometry.geometry_json) AS original_spec,
  COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('code',child.remnant_code,'details',g.geometry_json))
    FROM remnants child JOIN remnant_geometries g ON g.remnant_id=child.id WHERE child.source_return_line_id=x.id),
    IF(x.disposition='unused',source_geometry.geometry_json,NULL)) AS geometry,
  COALESCE(r.purpose,NULLIF(m.reason,'')) AS reason,COALESCE(x.condition_notes,m.remarks) AS remarks
  FROM material_returns r JOIN stock_movements m ON m.id=r.posting_movement_id
  JOIN stock_movements original ON original.id=r.source_stock_out_id JOIN users u ON u.id=r.processed_by_user_id
  JOIN material_return_lines x ON x.return_id=r.id
  LEFT JOIN stock_movement_lines line ON line.id=x.source_movement_line_id LEFT JOIN material_issue_units i ON i.id=x.issued_unit_id
  LEFT JOIN material_events e ON e.id=x.source_remnant_issue_event_id LEFT JOIN remnants n ON n.id=e.remnant_id
  ${catalogue}COALESCE(line.product_id,n.product_id) JOIN categories c ON c.id=p.category_id
  JOIN locations l ON l.id=x.destination_location_id
  LEFT JOIN stock_movement_lines posted ON posted.movement_id=m.id AND posted.product_id=line.product_id
    AND posted.location_id=x.destination_location_id
  LEFT JOIN remnant_geometries source_geometry ON source_geometry.remnant_id=n.id`;

const remnantOriginJoins = `JOIN material_return_lines creation ON creation.id=n.source_return_line_id
  LEFT JOIN material_issue_units issued_piece ON issued_piece.id=creation.issued_unit_id
  LEFT JOIN remnant_geometries parent_geometry ON parent_geometry.remnant_id=n.parent_remnant_id`;
const originalRemnantSpecification = 'COALESCE(issued_piece.specification_json,parent_geometry.geometry_json) AS original_spec';

export const remnantQuery = `SELECT n.id,${product},n.location_id,l.name AS location,n.remnant_code AS remnant,
  parent.remnant_code AS parent,${reference('m')} AS original_reference,n.status AS remnant_status,
  (n.status='available' AND l.active AND p.active) AS available,g.geometry_json AS geometry,${originalRemnantSpecification}
  FROM remnants n ${catalogue}n.product_id JOIN categories c ON c.id=p.category_id JOIN locations l ON l.id=n.location_id
  LEFT JOIN remnants parent ON parent.id=n.parent_remnant_id
  LEFT JOIN remnant_geometries g ON g.remnant_id=n.id
  ${remnantOriginJoins} JOIN material_returns r ON r.id=creation.return_id
  JOIN stock_movements m ON m.id=r.source_stock_out_id`;

export const lifecycleQuery = `SELECT e.id,m.id AS transaction_id,${reference('m')} AS reference,${product},
  COALESCE(e.to_location_id,e.from_location_id) AS location_id,e.from_location_id,e.to_location_id,
  origin.name AS from_location,destination.name AS to_location,m.effective_at AS date,
  m.kind AS type,e.event_type AS event,n.remnant_code AS remnant,parent.remnant_code AS parent,n.status AS remnant_status,
  g.geometry_json AS geometry,${originalRemnantSpecification},m.customer_reference AS customer,
  e.actor_user_id AS user_id,u.username AS user_name,${actor('u')} AS actor,
  m.reason,COALESCE(e.remarks,m.remarks) AS remarks
  FROM material_events e JOIN stock_movements m ON m.id=e.movement_id JOIN users u ON u.id=e.actor_user_id
  ${eventJoins} ${remnantOriginJoins}`;

export const synchronizationQuery = `SELECT b.id,b.id AS batch,b.source_name AS source,b.status,b.created_at AS date,
  b.user_id,u.username AS user_name,${actor('u')} AS actor,${actor('approver')} AS approved_by,b.approved_at,b.committed_at,
  (SELECT COUNT(*) FROM import_batch_rows x WHERE x.batch_id=b.id) AS uploaded,
  (SELECT COUNT(*) FROM import_batch_rows x WHERE x.batch_id=b.id AND x.posted_movement_line_id IS NOT NULL) AS posted,
  NULLIF(JSON_UNQUOTE(JSON_EXTRACT(b.payload,'$.applied.catalogueChanges')),'null') AS catalogue_changes
  FROM import_batches b JOIN users u ON u.id=b.user_id LEFT JOIN users approver ON approver.id=b.approved_by_user_id
  WHERE b.kind='synchronization' AND b.user_id=?`;

export const reconciliationQuery = `SELECT b.product_id AS id,${product},b.location_id,l.name AS location,p.stock_unit AS unit,
  b.quantity AS balance,COALESCE(ledger_lines.ledger,0) AS ledger,CAST(b.quantity AS SIGNED)-COALESCE(ledger_lines.ledger,0) AS difference
  FROM stock_balances b ${catalogue}b.product_id JOIN categories c ON c.id=p.category_id JOIN locations l ON l.id=b.location_id
  LEFT JOIN (SELECT product_id,location_id,SUM(quantity_delta) AS ledger FROM stock_movement_lines GROUP BY product_id,location_id) ledger_lines
    ON ledger_lines.product_id=b.product_id AND ledger_lines.location_id=b.location_id`;
```

### `backend/src/report-router.js`

```js
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from './auth.js';
import { readInventoryReport, validateReport } from './inventory-reports.js';
import { workbookType } from './inventory-workbook.js';
import { reportWorkbook } from './report-export.js';

export function reportRouter() {
  const router = Router();
  const exportLimit = rateLimit({ windowMs: 60000, limit: 12, keyGenerator: req => String(req.user.id),
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many report exports. Try again in a minute.' } });
  router.get('/reports/:type/data', authenticate, async (req, res) => {
    res.json(await readInventoryReport(validateReport(req.params.type, req.query), req.user));
  });
  router.get('/reports/:type/print', authenticate, exportLimit, async (req, res) => {
    res.json(await readInventoryReport(validateReport(req.params.type, req.query, 'print'), req.user));
  });
  router.get('/reports/:type/export', authenticate, exportLimit, async (req, res) => {
    const spec = validateReport(req.params.type, req.query, 'excel');
    res.attachment('javapro-report-' + spec.type + '.xlsx').type(workbookType)
      .send(await reportWorkbook(spec.type, await readInventoryReport(spec, req.user)));
  });
  return router;
}
```

### `backend/test/inventory-reports.test.js`

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { readInventoryReport, validateReport } from '../src/inventory-reports.js';
import { reportExportLimit, reportPrintLimit } from '../../shared/inventory-reports.js';

test('report output rejects oversized snapshots before reading rows and rolls back the read transaction', async () => {
  for (const [mode, limit] of [['print', reportPrintLimit], ['excel', reportExportLimit]]) {
    const calls = [];
    const connect = callback => callback({
      async query(sql) { calls.push(sql); },
      async execute(sql) { calls.push(sql); return [[{ total: limit + 1 }]]; },
      async rollback() { calls.push('rollback'); },
    });
    await assert.rejects(readInventoryReport(validateReport('inventory', {}, mode), { role: 'staff' }, connect),
      { status: 400, message: 'This report exceeds the ' + limit + '-record limit. Narrow the filters.' });
    assert.equal(calls[1], 'START TRANSACTION READ ONLY');
    assert.match(calls[2], /SELECT COUNT\(\*\) AS total FROM filtered$/);
    assert.deepEqual(calls.slice(3), ['rollback']);
  }
});
```

### `frontend/src/Reports.jsx`

```jsx
import { useState } from 'react';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Page, Pager, Table, displayDate, number } from './ui.jsx';
import { reportChoices, reportColumns, reportExportLimit, reportFilterLabels, reportPrintLimit, reports,
  reportValue } from '../../shared/inventory-reports.js';
import './reports.css';

const dates = new Set(['date', 'return_date', 'approved_at', 'committed_at']);
const numeric = new Set(['quantity', 'reorder', 'delta', 'stock_before', 'stock_after', 'returned',
  'restoration', 'uploaded', 'posted', 'catalogue_changes', 'balance', 'ledger', 'difference']);
const money = value => {
  const [whole, fraction = ''] = String(value).split('.');
  return '₱' + number(BigInt(whole)) + '.' + fraction.padEnd(4, '0');
};

function textValue(key, value) {
  const label = reportValue(key, value);
  if (label === null) return '—';
  if (dates.has(key)) return displayDate(label);
  if (['unit_cost', 'value'].includes(key)) return money(label);
  if (numeric.has(key)) return (key === 'delta' && Number(label) > 0 ? '+' : '') + number(BigInt(label));
  if (['status', 'event'].includes(key)) return label.replaceAll('_', ' ').replace(/^./, char => char.toUpperCase());
  return label;
}

function ReportFilter({ name, value, onChange, lookups, type }) {
  const options = name === 'category' ? lookups?.categories?.map(row => [row.id, row.name])
    : name === 'location' ? lookups?.locations?.map(row => [row.id, row.name])
      : Object.hasOwn(reportChoices, name) ? Object.entries(reportChoices[name]) : undefined;
  const allowed = name === 'kind' ? ({ 'stock-in': ['opening', 'in'], 'stock-out': ['out'], usage: ['out', 'remnant_out'],
    lifecycle: ['remnant_out', 'remnant_return', 'remnant_transfer', 'return', 'disposal'] })[type]
    : name === 'stockStatus' && type === 'shortages' ? ['low_stock', 'out_of_stock'] : undefined;
  const select = options || name === 'category' || name === 'location';
  const inputType = ['from', 'to'].includes(name) ? 'date' : 'search';
  return <label>{reportFilterLabels[name]}
    {select ? <select value={value} onChange={onChange}>
      <option value="">All</option>
      {options?.filter(([key]) => !allowed || allowed.includes(key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select> : <input type={inputType} value={value} onChange={onChange}
      maxLength={name === 'user' ? 160 : 200} />}
  </label>;
}

function FilterSummary({ result }) {
  return <p className="report-filter-summary">Generated {displayDate(result.generatedAt.slice(0, 19))} (Singapore time)
    {result.appliedFilters.length ? ' · ' + result.appliedFilters.map(([label, value]) => label + ' — ' + value).join(' · ') : ' · All applicable records'}</p>;
}

function ReportTotals({ result }) {
  return <>
    <section className="report-metrics" aria-label="Filtered report totals">{result.metrics.map(({ label, value }) =>
      <article className="metric dashboard-metric" key={label}>
        <h2>{label}</h2>
        <strong className="dashboard-value">{/^\d+$/.test(value) ? number(BigInt(value))
          : /^\d+\.\d{4}$/.test(value) ? money(value) : value}</strong>
      </article>)}</section>
    {result.groups.map(group => <section className="panel stack" key={group.title}>
      <h2>{group.title}</h2><Table label={group.title} className="report-table" columns={group.columns} showEmptyHeader
        rows={group.rows.map((cells, index) => ({ key: index,
          cells: cells.map((value, column) => /^\d+\.\d{4}$/.test(value) && group.columns[column] === 'Known Inventory Value' ? money(value) : value) }))} />
    </section>)}
  </>;
}

function ReportTable({ result, columns }) {
  return <Table label={result.title} className="report-table" columns={columns.map(key => reportColumns[key])}
    empty="No records match this report." showEmptyHeader
    rows={result.rows.map(row => ({ key: row.key,
      cells: columns.map(key => <span className={['remarks', 'reason', 'specification', 'original_spec', 'geometry'].includes(key)
        ? 'report-long-cell' : key === 'delta' && Number(row.delta) !== 0 && row.delta != null
          ? (Number(row.delta) > 0 ? 'report-positive' : 'report-negative') : undefined}>{textValue(key, row[key])}</span>) }))} />;
}

function PrintableReport({ result, columns }) {
  return <section className="printable-report" aria-hidden="true">
    <h1>{result.title}</h1><FilterSummary result={result} /><ReportTotals result={result} />
    {columns.length <= 12 ? <ReportTable result={result} columns={columns} />
      : result.rows.map(row => <dl className="print-record" key={row.key}>{columns.map(key => row[key] != null &&
        <div key={key}><dt>{reportColumns[key]}</dt><dd>{textValue(key, row[key])}</dd></div>)}</dl>)}
  </section>;
}

export function Reports({ admin }) {
  const [type, setType] = useState('inventory');
  const [draft, setDraft] = useState({});
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [print, setPrint] = useState(null);
  const { columns, title, filters: filterKeys } = reports[type];
  const lookup = useData('/lookups');
  const path = '/reports/' + type;
  const search = new URLSearchParams(filters);
  const dataSearch = new URLSearchParams(search);
  dataSearch.set('page', page);
  const result = useData(path + '/data?' + dataSearch);
  const query = search.size ? '?' + search : '';

  function apply(values) {
    setError('');
    setPage(1);
    setFilters(Object.fromEntries(filterKeys.filter(key => values[key]?.trim()).map(key => [key, values[key].trim()])));
  }

  async function output(mode) {
    setBusy(mode);
    setError('');
    try {
      if (mode === 'print') {
        setPrint(await api(path + '/print' + query));
      } else {
        const blob = await api(path + '/export' + query, { download: true });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'javapro-report-' + type + '.xlsx';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch (failure) { setError(failure.message); }
    finally { setBusy(''); }
  }

  const total = result.data?.total;
  return <section className="inventory-reports"><Page title="Reports"
    detail="Review current stock, historical movements, material records, and Excel synchronization.">
    <form className="panel stack" onSubmit={event => { event.preventDefault(); apply(draft); }}>
      <div className="report-filters">
        <label className="report-kind">Report Type<select value={type} disabled={!!busy} onChange={event => {
          setType(event.target.value); setDraft({}); setFilters({}); setPage(1); setError('');
        }}>
          {Object.entries(reports).filter(([key]) => admin || key !== 'synchronization').map(([key, row]) =>
            <option key={key} value={key}>{row.title}</option>)}
        </select></label>
        {filterKeys.map(name => <ReportFilter key={name} name={name} type={type} lookups={lookup.data}
          value={draft[name] ?? ''} onChange={event => setDraft(previous => ({ ...previous, [name]: event.target.value }))} />)}
      </div>
      {filterKeys.includes('from') && <small>Date filters use Singapore time.</small>}
      {lookup.error && filterKeys.includes('location') && <div><Notice error={lookup.error} />
        <button type="button" onClick={lookup.retry}>Retry filter options</button></div>}
      <div className="report-controls">
        <div className="actions"><button type="button" disabled={!!busy} onClick={() => { setDraft({}); apply({}); }}>Clear Filters</button>
          <button className="primary" disabled={!!busy}>Apply Filters</button></div>
        <div className="actions">
          <button type="button" disabled={!total || !!busy || total > reportPrintLimit} onClick={() => output('print')}>Print Preview</button>
          <button type="button" disabled={!total || !!busy || total > reportExportLimit} onClick={() => output('excel')}>Export to Excel</button>
        </div>
      </div>
      {busy && <p role="status">{busy === 'print' ? 'Preparing print preview…' : 'Preparing Excel workbook…'}</p>}
      {total > reportPrintLimit && <small>Narrow the filters for {total > reportExportLimit ? 'printing or Excel export' : 'printing'}.</small>}
      <Notice error={error} />
    </form>
    <Data state={result}>{data => <>
      <ReportTotals result={data} />
      <section className="panel stack">
        <h2>{title}</h2><FilterSummary result={data} />
        {columns.includes('unit_cost') && <p className="report-filter-summary">
          Known value covers priced full-sized stock in active locations. Quantities without recorded costs are shown separately.
        </p>}
        {columns.includes('unit_basis') && <p className="report-filter-summary">
          Ledger lines use recorded balances. Transfers and material-only records are shown separately from receipts and issues.
        </p>}
        {columns.includes('restoration') && <p className="report-filter-summary">
          Full-sized restoration is shown when the recorded ledger matches the unused return lines.
        </p>}
        <ReportTable result={data} columns={columns} />
        <div className="report-controls">
          <p>{number(data.total)} matching {data.total === 1 ? 'record' : 'records'}</p>
          <Pager page={page} hasNext={page * data.pageSize < data.total} onChange={setPage} />
        </div>
      </section>
    </>}</Data>
    {print && <>
      <Confirm title={title + ' Print Preview'} className="report-preview" backLabel="Close" confirmLabel="Print"
        onClose={() => setPrint(null)} onConfirm={() => window.print()}>
        <FilterSummary result={print} /><p>{number(print.total)} matching records</p>
        <ReportTable result={print} columns={columns} />
      </Confirm>
      <PrintableReport result={print} columns={columns} />
    </>}
  </Page></section>;
}
```

### `frontend/src/reports.css`

```css
.inventory-reports { display: grid; gap: 16px; min-width: 0; }
.inventory-reports .page-heading { margin-bottom: 0; }
.report-filters, .report-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap: 12px; }
.report-kind { grid-column: span 2; }
.report-controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
.report-filter-summary { color: var(--muted); font-size: .9rem; }
.report-table th, .report-table td { white-space: nowrap; vertical-align: top; }
.report-long-cell { display: block; min-width: 12em; max-width: 27em; white-space: normal; overflow-wrap: anywhere; }
.report-positive { color: #18634a; }
.report-negative { color: #a42828; }
.confirmation-dialog.report-preview { width: min(90vw, 1150px); }
.printable-report { display: none; }
@media (max-width: 540px) { .report-kind { grid-column: auto; } }
@media print {
  @page javapro-report { size: landscape; margin: 12mm; }
  body:has(.printable-report), body:has(.printable-report) .workspace,
  body:has(.printable-report) .workspace > main, .inventory-reports:has(.printable-report) {
    display: block; padding: 0; margin: 0; width: auto; min-height: 0; background: white;
  }
  .workspace:has(.printable-report) > :not(main), .inventory-reports:has(.printable-report) > :not(.printable-report) {
    display: none !important;
  }
  .report-preview::backdrop { display: none; }
  .printable-report { display: block; color: black; font-size: 10pt; page: javapro-report; }
  .printable-report .panel, .printable-report .metric { box-shadow: none; padding: .4rem; }
  .printable-report .table-wrap { overflow: visible; }
  .printable-report th, .printable-report td { white-space: normal; overflow-wrap: anywhere; padding: .25rem; }
  .printable-report .report-long-cell { min-width: 0; }
  .printable-report tr, .print-record { break-inside: avoid; }
  .print-record { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .4rem 1rem; padding: .55rem 0; border-top: 1px solid #999; }
  .print-record div { overflow-wrap: anywhere; }
  .print-record dt { font-weight: 700; }
  .print-record dd { margin: 0; }
}
```

### `frontend/test/reports.spec.js`

```js
import { expect, test } from '@playwright/test';
import { reports } from '../../shared/inventory-reports.js';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated report responses.');

test('filters, pages, downloads and prints the full report across viewports', async ({ page }) => {
  let fail = false;
  const errors = [];
  const outputQueries = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { window.print = () => { document.body.dataset.printed = 'true'; }; });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/session') return route.fulfill({ json: { id: 1, username: 'test-admin', name: 'Test Administrator', role: 'admin' } });
    if (url.pathname === '/api/lookups') return route.fulfill({ json: {
      categories: [{ id: 3, name: 'Plates' }], locations: [],
    } });
    const [, type, mode] = url.pathname.match(/\/api\/reports\/([a-z-]+)\/(data|export|print)$/);
    if (mode !== 'data') outputQueries.push([mode, Object.fromEntries(url.searchParams)]);
    if (mode === 'export') return route.fulfill({ body: 'Workbook fixture',
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (fail) return route.fulfill({ status: 503, json: { error: 'The inventory database is unavailable.' } });
    const current = Number(url.searchParams.get('page') || 1);
    const category = url.searchParams.get('category');
    const total = type === 'valuation' ? 26 : 0;
    const offset = mode === 'print' || current === 1 ? 0 : 25;
    const rows = Array.from({ length: mode === 'print' ? total : Math.min(25, Math.max(total - offset, 0)) }, (_, index) => ({
      ...Object.fromEntries(reports[type].columns.map(key => [key, null])),
      key: String(offset + index), sku: String(offset + index).padStart(4, '0'), product: 'Ø Plate ' + (offset + index),
      quantity: '1', unit_cost: '1.2345', stock_status: 'in_stock',
    }));
    return route.fulfill({ json: { title: reports[type].title, page: current, pageSize: 25, total, rows,
      generatedAt: '2026-12-12T00:00:00Z', appliedFilters: category ? [['Category', 'Plates']] : [],
      metrics: [{ label: 'Known Inventory Value', value: '32.0970' }], groups: [] } });
  });

  await page.goto(new URL('/reports', origin).href);
  await expect(page.getByText('No records match this report.')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'SKU', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export to Excel' })).toBeDisabled();
  await page.getByLabel('Report Type').selectOption('valuation');
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption('3');
  await page.getByRole('button', { name: 'Apply Filters' }).click();
  await expect(page.getByText(/Category — Plates/)).toBeVisible();
  await expect(page.getByText('26 matching records')).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  const table = page.getByRole('region', { name: 'Stock Valuation', exact: true });
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByText('Ø Plate 25')).toBeVisible();
  await expect(page.getByText('₱32.0970')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export to Excel' }).click();
  expect((await downloaded).suggestedFilename()).toBe('javapro-report-valuation.xlsx');
  await page.getByRole('button', { name: 'Print Preview' }).click();
  const preview = page.getByRole('dialog', { name: 'Stock Valuation Print Preview' });
  await expect(preview.getByRole('row')).toHaveCount(27);
  await preview.getByRole('button', { name: 'Print', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'true');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.printable-report')).toBeVisible();
  await expect(page.locator('.printable-report').getByText('Ø Plate 0', { exact: true })).toBeVisible();
  await expect(page.locator('.report-preview')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await preview.getByRole('button', { name: 'Close', exact: true }).click();
  expect(outputQueries).toEqual([['export', { category: '3' }], ['print', { category: '3' }]]);
  fail = true;
  await page.getByLabel('Report Type').selectOption('movements');
  await expect(page.getByRole('alert')).toContainText('The inventory database is unavailable.');
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Stock Movement History' })).toBeVisible();
  expect(errors).toEqual([]);
});
```

### `shared/inventory-reports.js`

```js
export const reportColumns = {
  sku: 'SKU', product: 'Product Name', category: 'Category', location: 'Storage Location', default_location: 'Default Storage Location',
  specification: 'Current Specifications', original_spec: 'Original Specifications', geometry: 'Remnant Specifications',
  unit: 'Unit', quantity: 'Available Quantity', reorder: 'Reorder Level', stock_status: 'Stock Status',
  unit_cost: 'Unit Cost', value: 'Known Inventory Value', valuation: 'Valuation Status',
  reference: 'Reference No.', original_reference: 'Original Issue Reference', date: 'Transaction Date',
  return_date: 'Date Returned', type: 'Movement Type', entry: 'Record Type', delta: 'Movement Quantity',
  stock_before: 'Stock Before', stock_after: 'Stock After', reason: 'Purpose / Reason', remarks: 'Remarks',
  customer: 'Customer Reference', external_reference: 'External Reference No.', actor: 'Processed By',
  remnant: 'Remnant ID', source_remnant: 'Source Remnant', parent: 'Parent Remnant',
  remnant_status: 'Remnant Status', available: 'Available for Use', event: 'Lifecycle Event',
  from_location: 'From Storage Location', to_location: 'To Storage Location', issued_piece: 'Issued Piece ID',
  disposition: 'Return Disposition', returned: 'Quantity Returned', restoration: 'Full-Sized Stock Restored',
  batch: 'Batch ID', source: 'Workbook', status: 'Batch Status', approved_by: 'Approved By',
  approved_at: 'Approved At', committed_at: 'Posted At', uploaded: 'Uploaded Rows', posted: 'Posted Stock Rows',
  catalogue_changes: 'Catalogue Changes Posted',
  balance: 'Recorded Balance', ledger: 'Ledger Quantity', difference: 'Difference', unit_basis: 'Unit Source',
};

const inventoryFilters = ['q', 'category', 'location', 'stockStatus'];
const transactionFilters = ['q', 'category', 'location', 'from', 'to', 'kind', 'customer', 'user'];
const inventory = ['sku', 'product', 'category', 'specification', 'unit', 'quantity', 'reorder', 'stock_status'];
const valuation = ['unit_cost', 'value', 'valuation'];
const movement = ['reference', 'date', 'type', 'entry', 'sku', 'product', 'location', 'unit', 'unit_basis',
  'delta', 'stock_before', 'stock_after', 'remnant', 'original_spec', 'reason', 'customer', 'external_reference', 'actor', 'remarks', 'batch'];
const report = (title, filters, columns) => ({ title, filters, columns });

export const reports = {
  inventory: report('Inventory Summary', inventoryFilters, [...inventory.slice(0, 3), 'default_location', ...inventory.slice(3), ...valuation]),
  category: report('Inventory by Category', inventoryFilters, [...inventory.slice(0, 3), 'default_location', ...inventory.slice(3), ...valuation]),
  location: report('Inventory by Storage Location', inventoryFilters, ['location', ...inventory, ...valuation]),
  valuation: report('Stock Valuation', inventoryFilters, [...inventory.slice(0, 3), 'default_location', ...inventory.slice(3), ...valuation]),
  shortages: report('Low Stock and Out of Stock', inventoryFilters, [...inventory.slice(0, 3), 'default_location', ...inventory.slice(3)]),
  movements: report('Stock Movement History', transactionFilters, movement),
  'stock-in': report('Stock In', transactionFilters, movement),
  'stock-out': report('Stock Out', transactionFilters, movement),
  usage: report('Material Usage', transactionFilters, movement),
  returns: report('Material Returns', ['q', 'category', 'location', 'from', 'to', 'disposition', 'customer', 'user'],
    ['reference', 'original_reference', 'return_date', 'sku', 'product', 'issued_piece', 'source_remnant', 'disposition',
      'returned', 'unit', 'restoration', 'remnant', 'location', 'original_spec', 'geometry', 'reason', 'customer', 'actor', 'remarks']),
  remnants: report('Remnant Inventory', ['q', 'category', 'location', 'remnantStatus'],
    ['remnant', 'parent', 'original_reference', 'sku', 'product', 'category', 'location', 'remnant_status', 'available', 'original_spec', 'geometry']),
  lifecycle: report('Remnant Lifecycle', [...transactionFilters, 'remnantStatus'],
    ['remnant', 'parent', 'reference', 'date', 'type', 'event', 'sku', 'product', 'from_location', 'to_location',
      'remnant_status', 'original_spec', 'geometry', 'reason', 'customer', 'actor', 'remarks']),
  synchronization: report('Excel Synchronization History', ['from', 'to', 'user'],
    ['batch', 'source', 'status', 'date', 'actor', 'approved_by', 'approved_at', 'committed_at', 'uploaded', 'posted', 'catalogue_changes']),
  reconciliation: report('Stock Reconciliation', ['q', 'category', 'location'],
    ['sku', 'product', 'location', 'unit', 'balance', 'ledger', 'difference']),
};

export const stockStatuses = {
  in_stock: 'In Stock', low_stock: 'Low Stock', out_of_stock: 'Out of Stock', not_initialized: 'Not Initialized',
};
export const transactionTypes = {
  opening: 'Opening Stock', in: 'Stock In', out: 'Stock Out', transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment', excel: 'Excel Adjustment', return: 'Material Return',
  remnant_out: 'Remnant Issuance', remnant_return: 'Remnant Return', remnant_transfer: 'Remnant Transfer',
  disposal: 'Material Disposal', reversal: 'Reversal',
};
export const dispositions = {
  unused: 'Unused', remnant: 'Reusable Remnant', unusable: 'Unusable', consumed: 'Consumed',
};
export const remnantStatuses = {
  available: 'Available', issued: 'Issued', consumed: 'Consumed', disposed: 'Disposed',
  replaced_by_children: 'Replaced by Children',
};
export const reportChoices = { stockStatus: stockStatuses, kind: transactionTypes, disposition: dispositions, remnantStatus: remnantStatuses };
export const reportFilterLabels = {
  q: 'Product, SKU or Remnant ID', category: 'Category', location: 'Storage Location', stockStatus: 'Stock Status',
  from: 'From Date', to: 'To Date', kind: 'Transaction Type', customer: 'Customer Reference',
  user: 'Responsible User', disposition: 'Return Disposition', remnantStatus: 'Remnant Status',
};
export const reportExportLimit = 4999;
export const reportPrintLimit = 500;

export function reportValue(key, value) {
  if (value == null || value === '') return null;
  return ({ stock_status: stockStatuses, type: transactionTypes, disposition: dispositions,
    remnant_status: remnantStatuses })[key]?.[value] ?? value;
}
```
