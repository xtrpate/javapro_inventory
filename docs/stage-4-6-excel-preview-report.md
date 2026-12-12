# JAVAPRO Stage 4.6.1–4.6.6 development report

## Completed workflow

- Reports and Excel Import offer an Excel export from a consistent MySQL snapshot. Inventory by Location contains one row per actual balance location or a default-location placeholder for a product with no balances. Product Summary contains each aggregate once. SKU text, engineering characters, exact decimal costs and dimensions, missing values, and Not Initialized are preserved. Remnants are outside the full-sized stock quantities.
- Administrator-only workbook inspection reads XLSX and XLSM files. It checks the OOXML ZIP structure and content type, compressed and expanded sizes, encryption, archive entries, sheet sizes, XML declarations, and scalar cell types. Macros and formula caches are ignored. Formulas or unsupported values in mapped cells produce row-specific errors. Excel exports write text as typed string cells.
- The user selects a worksheet and header row. Known unambiguous headers are suggested. Manual mapping covers approved fields, including names, categories, physical and default locations, unit, dimensions, cost, reorder level and quantity. Legacy item numbers and product names are not automatically matched to MySQL products. A row must provide a stable JAVAPRO ID or a text SKU. When both are supplied they must identify the same product.
- The preview shows current and proposed quantities, signed differences, catalogue changes, and row-level status. It validates active locations, units, whole-number quantities, adjustment limits, catalogue and geometry rules, duplicate product-location rows, and contradictory edits across locations. Blank quantities and blank catalogue cells leave existing values alone. Explicit zero at an uninitialized location requires separate initialization review. Changing the default location is a catalogue proposal only.
- Signed row baselines bind product identity, location, catalogue values and update timestamp, and stock-balance state and versions across that product's locations. A modified, copied, missing, or stale baseline cannot authorize an overwrite. A changed external workbook row without a trusted baseline is a conflict and retains its proposed values for reconciliation. An unchanged row can remain unchanged with no baseline.
- Staged previews store the batch, row validation results, and audit in a single MySQL transaction under the scoped INSERT grants. They contain no approval or posting path. Exact duplicates are scoped to the same administrator, workbook bytes, worksheet, header and mapping. Duplicate requests recompute the visible preview against current inventory without creating a second staged batch. History shows the original saved validation results.

## Verified compatibility and limits

Both company workbook files were opened with the bounded reader. The macro-enabled file contains formula-driven INVENTORY and STOCK IN-OUT sheets and uses Item No. values. The newer workbook uses zero-padded Product Id text in its Product Master and formula-driven summaries. These legacy identifiers are left for manual mapping as text SKUs where they actually match. Transaction-log quantities and aggregate balance captions are deliberately not auto-mapped as physical stock counts.

The live export round-trip initially flagged legacy material forms that already matched the exported display value. Preview now preserves those values and treats MySQL numeric status flags by value, so all 366 live rows round-trip unchanged.

Supported preview limits are 4 MiB upload, 24 MiB expanded ZIP, 256 ZIP parts, 12 worksheets, 5,000 rows and 64 columns per sheet. The browser offers header rows containing text within the first 20 rows. Quantity is location-specific. Optional metadata is supplied only when a cell contains a value, so workbook blanks cannot explicitly clear optional catalogue data in this stage.

The optional private `INVENTORY_BASELINE_KEY` configuration keeps signatures verifiable across restarts and multiple backend instances. Without it, exported baselines are process-local and become unverifiable when the process changes. Existing catalogue timestamps have second resolution, so a catalogue edit and exact restoration within the same timestamp may be indistinguishable. Stock balance versions distinguish stock changes that restore the same quantity. Apply, approval, automatic synchronization, Stage 4.6.7, and prior gated inventory operations remain gated.

## Verification

| Command or check | Result |
| --- | --- |
| `npm.cmd test` | 38 passed. Two opt-in cases skipped by the default command. |
| `node scripts/test-product-stock-mysql.mjs` with `JAVAPRO_MYSQLD` set to the installed MySQL 26.10 executable | 6 passed on disposable MySQL with scoped grants. Covered authenticated export, multiple locations, stock sums, staging and audit, duplicate preview, stale equal-quantity balance, unchanged stock and movement history, and existing Stage 4.4–4.5 regressions. |
| `npm.cmd run test:e2e -- --workers=2` | 20 frontend unit tests and 29 browser tests passed across desktop, tablet and mobile. Thirteen credential- or viewport-dependent browser cases skipped. The browser suite used a dedicated loopback static server and isolated API responses. |
| `npm.cmd run lint` and `npm.cmd run build` | Passed. No standalone type-check command is configured. |
| `npm.cmd run db:check` | All 21 live schema definitions verified. |
| `git -c core.safecrlf=false diff --check` | Passed. |

## Live database reconciliation and grants

Read-only verification exported all 366 live products and 366 location or placeholder rows. The location amounts matched the product aggregates, 18 products remained Not Initialized, and all 366 missing unit costs remained blank. The in-memory live preview classified every exported row as unchanged with a verified baseline. All 348 balance rows matched the movement ledger, with zero mismatches and zero orphaned product and location pairs. All 19 examined table fingerprints, including both import tables, and 21 table definitions matched their starting snapshots.

The two scoped INSERT grants applied in Workbench were confirmed using read-only EXPLAIN. An anonymous request to the local staged history route returned HTTP 401. All staging writes were confined to disposable MySQL. No further SQL or grants are required in this stage. No live data writes, migrations, opening imports, Git commits, or pushes were performed.

## Modified paths

- `.env.example`
- `backend/package.json`
- `package-lock.json`
- `backend/src/catalogue.js`
- `backend/src/server.js`
- `backend/test/product-stock.mysql.test.js`
- `scripts/test-product-stock-mysql.mjs`
- `frontend/src/App.jsx`
- `frontend/src/api.js`
- `frontend/src/overview.jsx`
- `backend/src/inventory-workbook.js` (new)
- `backend/src/inventory-sync.js` (new)
- `backend/src/inventory-excel-router.js` (new)
- `backend/test/inventory-excel.test.js` (new)
- `frontend/src/InventoryExcel.jsx` (new)
- `frontend/test/inventory-excel.spec.js` (new)
- `shared/inventory-workbook.js` (new)
- `docs/stage-4-6-excel-preview-report.md` (this report)

## Exact code changes

Before blocks compare with the pre-task working files. Existing uncommitted changes are preserved where they appear as context. New source files are included in full.

### .env.example

**Before**

~~~~dotenv
TRUST_PROXY=false

# Supply ADMIN_PASSWORD privately at runtime for npm run db:admin.
ADMIN_USERNAME=admin
~~~~

**After**

~~~~dotenv
TRUST_PROXY=false

# Optional 64-hex-character private key for Excel baselines across server restarts.
# With no key configured, signed baselines are valid only for this server process.
INVENTORY_BASELINE_KEY=

# Supply ADMIN_PASSWORD privately at runtime for npm run db:admin.
ADMIN_USERNAME=admin
~~~~

### backend/package.json

**Before**

~~~~json
  },
  "dependencies": {
    "express": "^5.2.1",
    "express-rate-limit": "^8.0.0",
~~~~

**After**

~~~~json
  },
  "dependencies": {
    "exceljs": "4.4.0",
    "express": "^5.2.1",
    "express-rate-limit": "^8.0.0",
~~~~

### package-lock.json

**Before**

~~~~json
    "backend": {
      "dependencies": {
        "express": "^5.2.1",
        "express-rate-limit": "^8.0.0",
~~~~

**After**

~~~~json
    "backend": {
      "dependencies": {
        "exceljs": "4.4.0",
        "express": "^5.2.1",
        "express-rate-limit": "^8.0.0",
~~~~

### backend/src/catalogue.js

**Before**

~~~~js
const fields = ['sku','name','category_id','default_location_id','description','material_form','material_grade',
  'stock_unit','remnant_tracking_enabled',...keys,'machinery','unit_cost','reorder_level'];
const lookupTables = ['categories', 'locations'];
const productRequestFields = [...Object.keys(productFields), ...keys, 'categoryId', 'locationId',
~~~~

**After**

~~~~js
const fields = ['sku','name','category_id','default_location_id','description','material_form','material_grade',
  'stock_unit','remnant_tracking_enabled',...keys,'machinery','unit_cost','reorder_level'];
export { fields as catalogueColumns };
const lookupTables = ['categories', 'locations'];
const productRequestFields = [...Object.keys(productFields), ...keys, 'categoryId', 'locationId',
~~~~

### backend/src/server.js

**Before**

~~~~js
import { remnantsRouter } from './remnants.js';
import { remnantLifecycleRouter } from './remnant-lifecycle.js';

const app = express();
~~~~

**After**

~~~~js
import { remnantsRouter } from './remnants.js';
import { remnantLifecycleRouter } from './remnant-lifecycle.js';
import { inventoryExcelRouter } from './inventory-excel-router.js';

const app = express();
~~~~

**Before**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

**After**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter(), inventoryExcelRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

### backend/test/product-stock.mysql.test.js

**Before**

~~~~js
import { remnantsRouter } from '../src/remnants.js';
import { remnantLifecycleRouter } from '../src/remnant-lifecycle.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**After**

~~~~js
import { remnantsRouter } from '../src/remnants.js';
import { remnantLifecycleRouter } from '../src/remnant-lifecycle.js';
import { inventoryExcelRouter } from '../src/inventory-excel-router.js';
import { readInventoryWorkbook, workbookType } from '../src/inventory-workbook.js';
import ExcelJS from 'exceljs';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**Before**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**After**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter(), inventoryExcelRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**Before**

~~~~js
      assert.deepEqual(await Promise.all([get('/inventory?productId=' + tracked.id), get('/inventory?productId=' + bulk.id)]), before);
    });
  });
~~~~

**After**

~~~~js
      assert.deepEqual(await Promise.all([get('/inventory?productId=' + tracked.id), get('/inventory?productId=' + bulk.id)]), before);
    });

    await t.test('Excel export and staged previews use current MySQL balances without applying changes', async () => {
      const exportPath = '/inventory-excel/export';
      const fetchExcel = (path, options = {}, cookie = admin) => fetch(origin + path, {
        ...options, headers: { ...options.headers, ...(cookie && { Cookie: cookie }) },
      });
      assert.equal((await fetchExcel(exportPath, {}, '')).status, 401);
      const response = await fetchExcel(exportPath);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /spreadsheetml/);
      const bytes = Buffer.from(await response.arrayBuffer());
      const inspection = await readInventoryWorkbook(bytes);
      assert.deepEqual(inspection.sheets.map(sheet => sheet.name), ['Inventory by Location', 'Product Summary', 'Export Information']);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(bytes);
      const sheet = workbook.getWorksheet('Inventory by Location');
      const columns = { sku: 2, storage: 6, quantity: 10 };
      const apiInventory = (await get('/inventory?productId=' + created.id)).products[0];
      const data = sheet.getRows(2, sheet.rowCount - 1);
      const productRows = data.filter(row => row.getCell(columns.sku).value === 'TEST-RECEIPT');
      assert.ok(productRows.length >= 2);
      const sum = productRows.reduce((total, row) => total + (row.getCell(columns.quantity).value ?? 0), 0);
      assert.equal(sum, Number(apiInventory.available_quantity));
      assert.ok(data.some(row => row.getCell(columns.sku).value === 'TEST-PIECES' &&
        row.getCell(18).value === null));
      const selected = productRows.find(row => row.getCell(columns.storage).value === 'Test Rack');
      const quantity = selected.getCell(columns.quantity).value;
      assert.equal(typeof quantity, 'number');
      selected.getCell(columns.quantity).value = quantity + 1;
      const edited = Buffer.from(await workbook.xlsx.writeBuffer());
      const previewPath = '/inventory-excel/preview?' + new URLSearchParams({ sheet: sheet.name, header: '1', name: 'cycle-count.xlsx' });
      const upload = { method: 'POST', body: edited, headers: { 'Content-Type': workbookType } };
      assert.equal((await fetchExcel(previewPath, upload, '')).status, 401);
      assert.equal((await fetchExcel(previewPath, upload, staff)).status, 403);
      assert.equal((await fetchExcel('/inventory-excel/workbook', { ...upload, body: Buffer.from('invalid') })).status, 400);
      assert.equal((await fetchExcel('/inventory-excel/workbook', upload)).status, 200);
      const before = await get('/inventory?productId=' + created.id);
      const priorHistory = await get('/movements?productId=' + created.id);
      const stage = await fetchExcel(previewPath, upload);
      assert.equal(stage.status, 200);
      const preview = await stage.json();
      assert.equal(preview.staged, true);
      assert.equal(preview.rows.find(row => row.row === selected.number).status, 'quantity_increase');
      assert.equal(preview.rows.find(row => row.row === selected.number).delta, 1);
      const saved = await get('/inventory-excel/batches/' + preview.batchId);
      assert.deepEqual(saved.rows, preview.rows);
      assert.equal((await get('/inventory-excel/batches')).batches[0].status, 'previewed');
      assert.equal((await fetchExcel('/inventory-excel/batches/' + preview.batchId, {}, staff)).status, 403);
      const duplicate = await fetchExcel(previewPath, upload).then(r => r.json());
      assert.equal(duplicate.duplicate, true);
      assert.equal(duplicate.batchId, preview.batchId);
      const [[audit]] = await db.execute("SELECT COUNT(*) AS total FROM audit_events WHERE action='inventory_sync.previewed' AND entity_id=?", [String(preview.batchId)]);
      assert.equal(Number(audit.total), 1);
      assert.deepEqual(await get('/inventory?productId=' + created.id), before);
      assert.deepEqual(await get('/movements?productId=' + created.id), priorHistory);
      const [[balanceRow]] = await db.execute('SELECT version FROM stock_balances WHERE product_id=? AND location_id=?', [created.id, location.insertId]);
      assert.equal(typeof balanceRow.version, 'string');
      const direction = quantity > 0 ? ['out', 'in'] : ['in', 'out'];
      for (const kind of direction) assert.equal((await send('/products/' + created.id + '/movements', { kind,
        requestId: randomUUID(), locationId: location.insertId, quantity: 1, reason: 'Version-only conflict fixture' })).status, 201);
      const stale = await fetchExcel(previewPath, upload).then(r => r.json());
      const staleRow = stale.rows.find(row => row.row === selected.number);
      assert.equal(stale.duplicate, true);
      assert.equal(staleRow.status, 'conflict');
      assert.equal(staleRow.current, quantity);
      assert.equal(staleRow.baseline, 'stale');
    });
  });
~~~~

### scripts/test-product-stock-mysql.mjs

**Before**

~~~~mjs
const testUser = 'javapro_test_product_stock';
const writeGrants = {
  categories: 'INSERT (name)',
  locations: 'INSERT (name), UPDATE (active)',
~~~~

**After**

~~~~mjs
const testUser = 'javapro_test_product_stock';
const writeGrants = {
  import_batches: 'INSERT (digest,source_name,user_id,payload,kind)',
  import_batch_rows: 'INSERT (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message)',
  categories: 'INSERT (name)',
  locations: 'INSERT (name), UPDATE (active)',
~~~~

### frontend/src/App.jsx

**Before**

~~~~jsx
import { Catalogue, Product, ProductEditor } from './catalogue.jsx';
import { Inventory } from './Inventory.jsx';
import { Lookups, Settings, Users } from './operations.jsx';
import { AccountProfile } from './AccountProfile.jsx';
~~~~

**After**

~~~~jsx
import { Catalogue, Product, ProductEditor } from './catalogue.jsx';
import { Inventory } from './Inventory.jsx';
import { InventoryExcel } from './InventoryExcel.jsx';
import { Lookups, Settings, Users } from './operations.jsx';
import { AccountProfile } from './AccountProfile.jsx';
~~~~

**Before**

~~~~jsx
      <Route path="/search" element={<Catalogue search />} />
      <Route path="/movements" element={<History />} />
      <Route path="/import" element={restricted(<PendingWorkflow title="Excel Import" action="Preview workbook" fields={[["Excel workbook","file"]]} />)} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/notifications" element={<PendingWorkflow title="Notifications" detail="Inventory alerts and unread counts are unavailable until the notification API is connected." />} />
~~~~

**After**

~~~~jsx
      <Route path="/search" element={<Catalogue search />} />
      <Route path="/movements" element={<History />} />
      <Route path="/import" element={restricted(<InventoryExcel />)} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/notifications" element={<PendingWorkflow title="Notifications" detail="Inventory alerts and unread counts are unavailable until the notification API is connected." />} />
~~~~

### frontend/src/api.js

**Before**

~~~~js
import { useEffect, useState } from 'react';

const count = value => Number.isSafeInteger(value) && value >= 0;
~~~~

**After**

~~~~js
import { useEffect, useState } from 'react';
import { previewLabels } from '../../shared/inventory-workbook.js';

const count = value => Number.isSafeInteger(value) && value >= 0;
~~~~

**Before**

~~~~js
  if (!data || typeof data !== 'object') return false;
  const [resource, query = ''] = path.split('?');
  if (resource === '/products' && method === 'POST') return identifier(data.id) && (!data.movement || identifier(data.movement.id));
  const returnSource = row => row && identifier(row.id) && timestamp(row.effective_at) && typeof row.processed_by === 'string';
~~~~

**After**

~~~~js
  if (!data || typeof data !== 'object') return false;
  const [resource, query = ''] = path.split('?');
  if (resource === '/inventory-excel/workbook') {
    return ['xlsx', 'xlsm'].includes(data.format) && list(data.sheets, sheet => sheet && typeof sheet.name === 'string' &&
      list(sheet.headers, header => header && count(header.row) &&
        list(header.cells, cell => cell && count(cell.column) && typeof cell.value === 'string')));
  }
  if (resource === '/inventory-excel/batches') {
    return typeof data.hasNext === 'boolean' && list(data.batches, batch => batch && identifier(batch.id) && timestamp(batch.created_at));
  }
  if (resource === '/inventory-excel/preview' || /^\/inventory-excel\/batches\/\d+$/.test(resource)) {
    return data.counts && list(data.rows, row => row && count(row.row) && Object.hasOwn(previewLabels, row.status));
  }
  if (resource === '/products' && method === 'POST') return identifier(data.id) && (!data.movement || identifier(data.movement.id));
  const returnSource = row => row && identifier(row.id) && timestamp(row.effective_at) && typeof row.processed_by === 'string';
~~~~

### frontend/src/overview.jsx

**Before**

~~~~jsx
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';

~~~~

**After**

~~~~jsx
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { InventoryExcelExport } from './InventoryExcel.jsx';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';

~~~~

**Before**

~~~~jsx
export function Reports() {
  const state = useData('/reports/reconciliation');
  return <Page title="Reports" action={<button className="primary" disabled={!state.data?.length} onClick={() => exportReport(state.data)}>Export CSV</button>}>
    <div className="panel stack"><h2>Stock reconciliation</h2>
      <Data state={state}>{rows => <Table label="Stock reconciliation" empty="No recorded stock balances to reconcile."
~~~~

**After**

~~~~jsx
export function Reports() {
  const state = useData('/reports/reconciliation');
  return <Page title="Reports" action={<div className="actions"><button className="primary" disabled={!state.data?.length}
    onClick={() => exportReport(state.data)}>Export CSV</button><InventoryExcelExport /></div>}>
    <div className="panel stack"><h2>Stock reconciliation</h2>
      <Data state={state}>{rows => <Table label="Stock reconciliation" empty="No recorded stock balances to reconcile."
~~~~

**Before**

~~~~jsx
          cells: [row.sku,row.name,row.location,number(row.balance),number(row.ledger_quantity),number(difference(row))],
        }))} />}</Data>
      <p className="integration-status">Integration pending for additional reports and workbook exports.</p>
    </div>
  </Page>;
~~~~

**After**

~~~~jsx
          cells: [row.sku,row.name,row.location,number(row.balance),number(row.ledger_quantity),number(difference(row))],
        }))} />}</Data>
    </div>
  </Page>;
~~~~

### New file backend/src/inventory-workbook.js

~~~~js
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
~~~~

### New file backend/src/inventory-sync.js

~~~~js
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import ExcelJS from 'exceljs';
import { withConnection } from './db.js';
import { catalogueColumns, catalogueProductInput } from './catalogue.js';
import { HttpError, field, integer, requestFields } from './validation.js';
import { maxMovementQuantity } from './movements.js';
import { productBalances, productStockStatus } from './stock-classification.js';
import { dimensionKeys, productForms, productUnits, sameDecimal } from '../../shared/product-validation.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';
import { mappedValue, maxWorkbookColumns, maxWorkbookRows } from './inventory-workbook.js';

const maxId = 4294967295;
const ephemeralKey = randomBytes(32);
const catalogueMap = {
  name: 'name', category: 'category_id', defaultLocation: 'default_location_id', materialForm: 'material_form',
  materialGrade: 'material_grade', stockUnit: 'stock_unit', unitCost: 'unit_cost', reorderLevel: 'reorder_level',
  description: 'description', machinery: 'machinery', ...Object.fromEntries(dimensionKeys.map(key => [key, key])),
};
const normalized = value => value.normalize('NFC').trim().toLowerCase();
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const balanceKey = (product, location) => product + ':' + location;

export function inventorySnapshot() {
  return withConnection(async connection => {
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION READ ONLY, WITH CONSISTENT SNAPSHOT');
    try {
      const [products] = await connection.query(`SELECT p.*,COALESCE(b.quantity,0) AS available,
        ${productStockStatus} AS stock_status,
        EXISTS(SELECT 1 FROM stock_movement_lines x WHERE x.product_id=p.id) OR
          EXISTS(SELECT 1 FROM stock_balances s WHERE s.product_id=p.id AND (s.has_movement=TRUE OR s.quantity>0)) AS posted,
        EXISTS(SELECT 1 FROM stock_movement_lines x JOIN material_issue_units u ON u.source_movement_line_id=x.id WHERE x.product_id=p.id)
          OR EXISTS(SELECT 1 FROM remnants r WHERE r.product_id=p.id) AS tracked
        FROM products p LEFT JOIN (${productBalances}) b ON p.id=b.product_id ORDER BY p.sku,p.id`);
      const [categories] = await connection.query('SELECT id,name,active FROM categories ORDER BY id');
      const [locations] = await connection.query('SELECT id,name,active FROM locations ORDER BY id');
      const [balances] = await connection.query('SELECT product_id,location_id,quantity,version,has_movement FROM stock_balances ORDER BY product_id,location_id');
      await connection.commit();
      return { products, categories, locations, balances };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}

function signingKey() {
  const configured = process.env.INVENTORY_BASELINE_KEY;
  if (!configured) return ephemeralKey;
  if (!/^[a-f0-9]{64}$/i.test(configured)) throw new HttpError(503, 'The Excel baseline signing key is misconfigured.');
  return Buffer.from(configured, 'hex');
}
const sign = (payload, key) => createHmac('sha256', key).update('javapro-inventory-v1:').update(payload).digest();

function signRow(values, key) {
  const encoded = Buffer.from(JSON.stringify(values)).toString('base64url');
  return encoded + '.' + sign(encoded, key).toString('base64url');
}

function verifyRow(token, key) {
  if (typeof token !== 'string' || !/^[\w-]{1,600}\.[\w-]{43}$/.test(token)) return null;
  const [encoded, mac] = token.split('.');
  const decoded = Buffer.from(mac, 'base64url');
  if (decoded.toString('base64url') !== mac || !timingSafeEqual(sign(encoded, key), decoded)) return null;
  try { return JSON.parse(Buffer.from(encoded, 'base64url')); } catch { return null; }
}

const catalogFingerprint = (p, category, defaultLocation) => digest([
  ...catalogueColumns.map(column => p[column]), p.active, p.updated_at, category?.name, category?.active, defaultLocation?.name, defaultLocation?.active,
]);
const quantityAt = (balance, location) => balance?.has_movement && location?.active ? Number(balance.quantity) : null;
const balanceFingerprint = (balance, location) => [
  balance ? String(balance.version) : null, balance?.quantity ?? null, Boolean(balance?.has_movement),
  location?.name ?? null, Boolean(location?.active),
];

function makeIndexes(snapshot) {
  const locations = new Map(snapshot.locations.map(row => [row.id, row]));
  const productBalances = new Map();
  for (const row of snapshot.balances) {
    if (!productBalances.has(row.product_id)) productBalances.set(row.product_id, []);
    productBalances.get(row.product_id).push([row.location_id, balanceFingerprint(row, locations.get(row.location_id))]);
  }
  return {
    products: new Map(snapshot.products.map(p => [p.id, p])),
    skus: new Map(snapshot.products.map(p => [normalized(p.sku), p])),
    categories: new Map(snapshot.categories.map(row => [row.id, row])),
    locations,
    categoryNames: new Map(snapshot.categories.map(row => [normalized(row.name), row])),
    locationNames: new Map(snapshot.locations.map(row => [normalized(row.name), row])),
    balances: new Map(snapshot.balances.map(row => [balanceKey(row.product_id, row.location_id), row])),
    stockRevisions: new Map([...productBalances].map(([id, rows]) => [id, digest(rows.sort((a, b) => a[0] - b[0]))])),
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
  const secret = signingKey();
  const indexes = makeIndexes(snapshot);
  const book = new ExcelJS.Workbook();
  book.creator = 'JAVAPRO Inventory';
  const exportId = randomUUID();
  const exportedAt = new Date().toISOString();
  const inventory = styledSheet(book, 'Inventory by Location', [...Object.values(inventoryColumns), 'Stock Status']);
  inventory.getColumn(Object.keys(inventoryColumns).indexOf('baseline') + 1).hidden = true;
  inventory.getColumn(2).numFmt = '@';
  const summary = styledSheet(book, 'Product Summary', ['JAVAPRO Product ID', 'SKU', 'Product Name', 'Category', 'Stock Unit', 'Total Available Across Locations', 'Stock Status']);
  summary.getColumn(2).numFmt = '@';
  const notes = styledSheet(book, 'Export Information', ['Field', 'Value']);
  notes.addRows([['Export ID', exportId], ['Exported at UTC', exportedAt], ['Baseline format', 'JAVAPRO signed row v1'],
    ['Editable sheet', 'Inventory by Location'], ['Quantity meaning', 'Inventory rows show location quantities. Product Summary shows the aggregate.'],
    ['Blank values', 'Blank quantity is not zero. Missing costs and dimensions remain blank.']]);
  const byProduct = new Map();
  for (const balance of snapshot.balances) {
    if (!byProduct.has(balance.product_id)) byProduct.set(balance.product_id, []);
    byProduct.get(balance.product_id).push(balance.location_id);
  }
  for (const p of snapshot.products) {
    const category = indexes.categories.get(p.category_id);
    const defaultLocation = indexes.locations.get(p.default_location_id);
    const productRevision = catalogFingerprint(p, category, defaultLocation);
    summary.addRow([p.id, p.sku, p.name, category?.name, p.stock_unit, p.stock_status === 'not_initialized' ? null : Number(p.available), p.stock_status]);
    const locations = byProduct.get(p.id) || [];
    if (!locations.length) locations.push(p.default_location_id ?? null);
    for (const locationId of locations) {
      const location = indexes.locations.get(locationId);
      const balance = indexes.balances.get(balanceKey(p.id, locationId));
      const quantity = quantityAt(balance, location);
      const metadata = Object.fromEntries(Object.entries(catalogueMap).map(([key, column]) => [key, p[column]]));
      const values = { ...metadata, productId: p.id, sku: p.sku, category: category?.name, defaultLocation: defaultLocation?.name,
        location: location?.name, materialForm: formLabel(p.material_form), quantity,
        baseline: signRow([1, exportId, p.id, locationId, productRevision, balanceFingerprint(balance, location), quantity,
          indexes.stockRevisions.get(p.id) ?? null], secret) };
      inventory.addRow([...Object.keys(inventoryColumns).map(key => values[key] ?? null), p.stock_status]);
    }
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function sheetHeaders(sheet, row) {
  const cells = [];
  sheet.getRow(row).eachCell((cell, column) => {
    if (cell.type === ExcelJS.ValueType.String && typeof cell.value === 'string' && cell.value.trim()) {
      cells.push({ column, value: cell.value.trim().slice(0, 120) });
    }
  });
  return cells;
}

function validatedMapping(sheet, header, supplied) {
  const cells = sheetHeaders(sheet, header);
  const mapping = supplied ?? suggestMapping(cells);
  requestFields(mapping, Object.keys(inventoryColumns));
  const columns = new Set(cells.map(cell => cell.column));
  const used = new Set();
  for (const [key, value] of Object.entries(mapping)) {
    if (typeof value !== 'string' && typeof value !== 'number') throw new HttpError(400, 'Select a valid worksheet column.');
    const column = integer(value, 'Column', { max: maxWorkbookColumns });
    if (!columns.has(column) || used.has(column)) throw new HttpError(400, 'Map each field to a different named worksheet column.');
    used.add(column);
    mapping[key] = column;
  }
  if (!mapping.productId && !mapping.sku) throw new HttpError(400, 'Map JAVAPRO Product ID or SKU. Legacy item numbers and product names are not identifiers.');
  return mapping;
}

function resolveProduct(values, indexes) {
  if (values.productId === '' && !values.sku) throw new HttpError(400, 'Enter a product ID or SKU.');
  if (values.productId != null && values.productId !== '' && !/^[1-9]\d*$/.test(String(values.productId))) {
    throw new HttpError(400, 'Use an exact JAVAPRO product ID without zero padding, or map the SKU.');
  }
  const id = values.productId ? integer(values.productId, 'Product ID', { max: maxId }) : null;
  if (values.sku != null && typeof values.sku !== 'string') throw new HttpError(400, 'Store SKU as text to preserve its formatting.');
  const sku = values.sku ? field(values.sku, 'SKU', 80) : '';
  if (!id && !sku) throw new HttpError(400, 'Enter a product ID or SKU.');
  const byId = id && indexes.products.get(id);
  const bySku = sku && indexes.skus.get(normalized(sku));
  if (id && sku && (!byId || !bySku || byId.id !== bySku.id)) throw new HttpError(400, 'Product ID and SKU do not identify the same existing product.');
  return byId || bySku;
}

function catalogueChanges(values, product, indexes) {
  const catalogue = Object.fromEntries(Object.entries(catalogueMap).map(([key, column]) => [key, product[column]]));
  const changes = {};
  const oldCategory = indexes.categories.get(product.category_id);
  const oldDefault = indexes.locations.get(product.default_location_id);
  for (const [fieldName, column] of Object.entries(catalogueMap)) {
    const value = values[fieldName];
    if (value == null || value === '') continue;
    const current = product[column];
    if (fieldName === 'materialForm' && value === formLabel(current)) continue;
    if (fieldName === 'stockUnit' && value === current) continue;
    let next = value;
    if (fieldName === 'category' || fieldName === 'defaultLocation') {
      if (typeof value !== 'string') throw new HttpError(400, 'Use the exact existing category or location name.');
      const choices = fieldName === 'category' ? indexes.categoryNames : indexes.locationNames;
      const row = choices.get(normalized(value));
      if (!row || (!row.active && row.id !== current)) throw new HttpError(400, 'Select an existing active category or default location.');
      next = row.id;
    }
    if (fieldName === 'materialForm' && typeof value === 'string') {
      const form = productForms.find(entry => [entry.id, normalized(entry.name)].includes(normalized(value)));
      next = form?.id ?? value;
    }
    if (fieldName === 'stockUnit' && typeof value === 'string') next = normalized(value);
    if ([...dimensionKeys, 'unitCost', 'reorderLevel'].includes(fieldName) ? sameDecimal(next, current) :
      next === (typeof current === 'string' ? current.trim() : current)) continue;
    catalogue[fieldName] = next;
    changes[fieldName] = { current: fieldName === 'category' ? oldCategory?.name ?? null :
      fieldName === 'defaultLocation' ? oldDefault?.name ?? null : current, proposed: next };
  }
  if (!Object.keys(changes).length) return changes;
  const { category, defaultLocation, materialForm, ...editable } = catalogue;
  const validated = catalogueProductInput({ ...editable, sku: product.sku, categoryId: category, locationId: defaultLocation,
    materialForm: materialForm ?? '', remnantTracking: Boolean(product.remnant_tracking_enabled) }, product);
  if ((changes.stockUnit && Number(product.posted)) || (validated.specificationChanged && Number(product.tracked))) {
    throw new HttpError(400, 'Posted inventory or tracked material prevents this unit or specification change.');
  }
  for (const [key, change] of Object.entries(changes)) {
    const candidate = validated.values[catalogueColumns.indexOf(catalogueMap[key])];
    change.proposed = key === 'category' ? indexes.categories.get(candidate)?.name :
      key === 'defaultLocation' ? indexes.locations.get(candidate)?.name : candidate;
  }
  return changes;
}

function previewRow(values, indexes, key) {
  const product = resolveProduct(values, indexes);
  if (!product) return { status: 'unknown_product', message: 'No existing product matches the selected identifier.' };
  const locationName = field(values.location, 'Storage location', 120, { optional: true });
  const location = locationName ? indexes.locationNames.get(normalized(locationName)) : null;
  if (locationName && !location) throw new HttpError(400, 'Storage location does not match an existing location.');
  const balance = indexes.balances.get(balanceKey(product.id, location?.id));
  const current = quantityAt(balance, location);
  const quantity = values.quantity == null || values.quantity === '' ? null :
    integer(values.quantity, 'Quantity', { min: 0, max: maxId });
  if (quantity != null && (!product.active || !location?.active || !productUnits.includes(product.stock_unit))) {
    throw new HttpError(400, 'Quantity requires an active product, active storage location, and a supported unit.');
  }
  const changes = catalogueChanges(values, product, indexes);
  const doesChangeQuantity = quantity !== null && quantity !== current;
  const delta = doesChangeQuantity ? quantity - (current ?? 0) : null;
  if (delta != null && Math.abs(delta) > maxMovementQuantity) {
    throw new HttpError(400, 'The quantity difference exceeds the supported limit for one stock adjustment.');
  }
  const stockChange = doesChangeQuantity ? delta < 0 ? 'quantity_decrease' : delta > 0 ? 'quantity_increase' : 'zero_initialization' : null;
  const proposed = stockChange && stockChange !== 'zero_initialization' ? stockChange :
    Object.keys(changes).length ? 'product_change' : 'unchanged';
  const token = values.baseline;
  const baseline = verifyRow(token, key);
  const sameRow = baseline?.[0] === 1 && baseline[2] === product.id && baseline[3] === (location?.id ?? null);
  const fingerprintsMatch = sameRow && baseline[4] === catalogFingerprint(product,
    indexes.categories.get(product.category_id), indexes.locations.get(product.default_location_id)) &&
    JSON.stringify(baseline[5]) === JSON.stringify(balanceFingerprint(balance, location)) &&
    baseline[7] === (indexes.stockRevisions.get(product.id) ?? null);
  const hasChanges = doesChangeQuantity || Object.keys(changes).length > 0;
  let message;
  if (token && !sameRow) message = 'The baseline signature is invalid or belongs to another product or location.';
  else if (sameRow && !fingerprintsMatch) message = 'Catalogue information or a stock balance version changed after export.';
  else if (!token && hasChanges) message = 'No verifiable export baseline. Reconcile the proposed change before future approval.';
  else if (stockChange === 'zero_initialization') message = 'Explicit zero at an uninitialized location requires a separate initialization review.';
  return {
    status: message ? 'conflict' : proposed, proposed, message: message ?? null,
    productId: product.id, sku: product.sku, name: product.name, locationId: location?.id ?? null, location: location?.name ?? null,
    current, quantity, delta, changes, stockChange, baseline: fingerprintsMatch ? 'verified' : sameRow ? 'stale' : token ? 'invalid' : 'missing',
    exportedQuantity: sameRow ? baseline[6] : null, baselineVersion: sameRow ? baseline[5][0] : null,
  };
}

export function compareWorksheet(sheet, header, supplied, snapshot) {
  if (!Number.isSafeInteger(header) || header < 1 || header > maxWorkbookRows) throw new HttpError(400, 'Select a valid header row.');
  const mapping = validatedMapping(sheet, header, supplied);
  const indexes = makeIndexes(snapshot);
  const key = signingKey();
  const rows = [];
  const seen = new Map();
  const metadata = new Map();
  for (let number = header + 1; number <= sheet.rowCount; number++) {
    const row = sheet.getRow(number);
    const values = {};
    let preview;
    let cellError;
    for (const [name, column] of Object.entries(mapping)) {
      try { values[name] = mappedValue(row.getCell(column)); }
      catch (error) {
        if (!(error instanceof HttpError)) throw error;
        cellError ??= error;
      }
    }
    try {
      if (cellError) throw cellError;
      if (Object.values(values).every(value => value === '')) continue;
      preview = previewRow(values, indexes, key);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      preview = { status: 'invalid', message: error.message };
    }
    const entry = { row: number, sku: typeof values.sku === 'string' ? values.sku : '', ...preview, input: values };
    rows.push(entry);
    let identity;
    try {
      const productId = entry.productId ?? resolveProduct(values, indexes)?.id;
      if (productId && (values.location == null || typeof values.location === 'string')) {
        const location = values.location ? indexes.locationNames.get(normalized(values.location)) : null;
        if (!values.location || location) identity = balanceKey(productId, location?.id);
      }
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
    }
    if (!identity) continue;
    if (seen.has(identity)) {
      for (const item of [entry, seen.get(identity)]) {
        if (item.status !== 'invalid') Object.assign(item, { status: 'invalid', message: 'Duplicate product and location row in workbook.' });
      }
    } else seen.set(identity, entry);
    for (const [fieldName, change] of Object.entries(entry.changes || {})) {
      const group = entry.productId + ':' + fieldName;
      if (!metadata.has(group)) metadata.set(group, []);
      metadata.get(group).push([entry, change.proposed]);
    }
  }
  if (!rows.length) throw new HttpError(400, 'No rows contain mapped values below the header.');
  for (const group of metadata.values()) {
    if (new Set(group.map(([, value]) => JSON.stringify(value))).size < 2) continue;
    for (const [row] of group) {
      if (row.status !== 'invalid') Object.assign(row, { status: 'conflict', message: 'This workbook proposes different catalogue values for the same product.' });
    }
  }
  return { mapping, rows, counts: rows.reduce((counts, row) => ({ ...counts, [row.status]: (counts[row.status] || 0) + 1 }), {}) };
}
~~~~

### New file backend/src/inventory-excel-router.js

~~~~js
import { createHash } from 'node:crypto';
import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { compareWorksheet, exportInventoryWorkbook, inventorySnapshot, sheetHeaders } from './inventory-sync.js';
import { maxWorkbookBytes, readInventoryWorkbook, workbookType, workbookTypes } from './inventory-workbook.js';
import { HttpError, field, integer } from './validation.js';

const maxId = 4294967295;
const batchInsert = `INSERT INTO import_batches (digest,source_name,user_id,payload,kind) VALUES (?,?,?,?,'synchronization')`;
const rowInsert = `INSERT INTO import_batch_rows (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,
  exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message) VALUES `;
const rowPlaceholders = '(?,?,?,?,?,?,?,?,?,?,?,?)';
const upload = express.raw({ limit: maxWorkbookBytes, type: workbookTypes, inflate: false });
const throttle = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many workbook requests. Try again in a minute.' } });
const userScope = "kind='synchronization' AND user_id=?";
const publicRow = ({ input: _input, ...row }) => row;

async function stagingAvailable(reader) {
  try {
    await reader.execute('EXPLAIN ' + batchInsert, ['0'.repeat(64), 'preview.xlsx', 0, '{}']);
    await reader.execute('EXPLAIN ' + rowInsert + rowPlaceholders, [0, 'Inventory', 2, '{}', null, null, null, null, null, null, 'pending', null]);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
  }
}

function previewStatus(row) {
  if (row.status === 'unchanged') return 'skipped';
  if (row.status === 'invalid' || row.status === 'unknown_product') return 'invalid';
  if (row.status === 'conflict') return 'conflict';
  return 'valid';
}

async function stagePreview(name, actor, workbookBytes, sheet, header, preview) {
  const workbookDigest = createHash('sha256').update(workbookBytes).digest('hex');
  // A worksheet with a different mapping is a separate proposal.
  const batchDigest = createHash('sha256').update(JSON.stringify([
    'javapro-synchronization-v1', actor, workbookDigest, sheet, header, Object.entries(preview.mapping).sort(),
  ])).digest('hex');
  const available = await stagingAvailable(db);
  if (!available) return { staged: false, historyAvailable: false };
  const find = async () => {
    const [[batch]] = await db.execute(`SELECT id FROM import_batches WHERE digest=? AND ${userScope}`, [batchDigest, actor]);
    return batch;
  };
  const existing = await find();
  if (existing) return { staged: false, duplicate: true, batchId: existing.id, historyAvailable: true };
  try {
    return await transaction(async connection => {
      const summary = { workbookDigest, sheet, header, mapping: preview.mapping, counts: preview.counts };
      const [batch] = await connection.execute(batchInsert, [batchDigest, name, actor, JSON.stringify(summary)]);
      for (let offset = 0; offset < preview.rows.length; offset += 40) {
        const rows = preview.rows.slice(offset, offset + 40);
        await connection.execute(rowInsert + rows.map(() => rowPlaceholders).join(','),
          rows.flatMap(row => [batch.insertId, sheet, row.row, JSON.stringify(row), row.productId ?? null, row.locationId ?? null,
            row.exportedQuantity ?? null, row.quantity ?? null, row.baselineVersion ?? null, row.delta ?? null, previewStatus(row), row.message ?? null]));
      }
      await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,after_json,occurred_at)
        VALUES (?,'inventory_sync.previewed','import_batch',?,?,UTC_TIMESTAMP())`,
      [actor, String(batch.insertId), JSON.stringify({ name, sheet, counts: preview.counts })]);
      return { staged: true, batchId: batch.insertId, historyAvailable: true };
    });
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    const duplicate = await find();
    if (!duplicate) throw error;
    return { staged: false, duplicate: true, batchId: duplicate.id, historyAvailable: true };
  }
}

function parseMapping(value) {
  if (value == null) return undefined;
  if (typeof value !== 'string' || value.length > 4096) throw new HttpError(400, 'Invalid column mapping.');
  try { return JSON.parse(value); } catch { throw new HttpError(400, 'Invalid column mapping.'); }
}

export function inventoryExcelRouter() {
  const router = Router();
  router.get('/inventory-excel/export', authenticate, throttle, async (_req, res) => {
    const workbook = await exportInventoryWorkbook(await inventorySnapshot());
    res.attachment('javapro-inventory.xlsx').type(workbookType).send(workbook);
  });
  router.post('/inventory-excel/workbook', authenticate, admin, throttle, upload, async (req, res) => {
    const workbook = await readInventoryWorkbook(req.body);
    res.json({ format: workbook.format, sheets: workbook.sheets.map(sheet => ({
      name: sheet.name, rowCount: sheet.rowCount,
      headers: Array.from({ length: Math.min(20, sheet.rowCount) }, (_, index) => ({
        row: index + 1, cells: sheetHeaders(sheet, index + 1),
      })).filter(candidate => candidate.cells.length),
    })) });
  });
  router.post('/inventory-excel/preview', authenticate, admin, throttle, upload, async (req, res) => {
    const { sheets } = await readInventoryWorkbook(req.body);
    const selected = field(req.query.sheet, 'Worksheet', 128);
    const sheet = sheets.find(row => row.name === selected);
    if (!sheet) throw new HttpError(400, 'Select a worksheet from the uploaded workbook.');
    const header = integer(req.query.header, 'Header row', { max: sheet.rowCount });
    const name = field(req.query.name, 'Workbook name', 255);
    const preview = compareWorksheet(sheet, header, parseMapping(req.query.mapping), await inventorySnapshot());
    const staged = await stagePreview(name, req.user.id, req.body, sheet.name, header, preview);
    res.json({ rows: preview.rows.map(publicRow), counts: preview.counts, ...staged });
  });
  router.get('/inventory-excel/batches', authenticate, admin, async (req, res) => {
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [rows] = await db.execute(`SELECT id,source_name,created_at,status,payload FROM import_batches
      WHERE ${userScope} ORDER BY id DESC LIMIT 21 OFFSET ?`, [req.user.id, (page - 1) * 20]);
    res.json({ batches: rows.slice(0, 20).map(({ payload, ...row }) => ({ ...row, sheet: payload.sheet, counts: payload.counts })),
      hasNext: rows.length > 20 });
  });
  router.get('/inventory-excel/batches/:id', authenticate, admin, async (req, res) => {
    const id = integer(req.params.id, 'Batch ID', { max: maxId });
    const [[batch]] = await db.execute(`SELECT id,payload,source_name,created_at FROM import_batches WHERE id=? AND ${userScope}`, [id, req.user.id]);
    if (!batch) throw new HttpError(404, 'Staged preview was not found.');
    const [rows] = await db.execute('SELECT raw_json FROM import_batch_rows WHERE batch_id=? ORDER BY source_row_number', [id]);
    res.json({ batchId: batch.id, name: batch.source_name, createdAt: batch.created_at, counts: batch.payload.counts,
      rows: rows.map(row => publicRow(row.raw_json)) });
  });
  return router;
}
~~~~

### New file backend/test/inventory-excel.test.js

~~~~js
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { compareWorksheet, exportInventoryWorkbook } from '../src/inventory-sync.js';
import { readInventoryWorkbook } from '../src/inventory-workbook.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';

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
~~~~

### New file frontend/src/InventoryExcel.jsx

~~~~jsx
import { useRef, useState } from 'react';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, Table, displayDate } from './ui.jsx';
import { inventoryColumns, previewLabels, suggestMapping } from '../../shared/inventory-workbook.js';

const base = '/inventory-excel';
const pageSize = 25;
const workbookMime = 'application/octet-stream';
const value = (item, fallback = 'Not provided') => item == null || item === '' ? fallback : String(item);

export function InventoryExcelExport() {
  return <a className="button" href={'/api' + base + '/export'} download="javapro-inventory.xlsx">Export to Excel</a>;
}

export function InventoryExcel() {
  const [file, setFile] = useState(null);
  const [workbook, setWorkbook] = useState(null);
  const [sheetName, setSheetName] = useState('');
  const [header, setHeader] = useState(0);
  const [mapping, setMapping] = useState({});
  const [result, setResult] = useState(null);
  const [historyId, setHistoryId] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const history = useData(base + '/batches?page=' + historyPage);
  const sheet = workbook?.sheets.find(item => item.name === sheetName);
  const columns = sheet?.headers.find(item => item.row === header)?.cells || [];

  function chooseHeader(currentSheet, row) {
    const cells = currentSheet.headers.find(candidate => candidate.row === row)?.cells || [];
    setHeader(row);
    setMapping(suggestMapping(cells));
    setResult(null);
  }
  function chooseSheet(currentSheet) {
    if (!currentSheet) return;
    setSheetName(currentSheet.name);
    const suggested = currentSheet.headers.find(candidate => {
      const recognized = suggestMapping(candidate.cells);
      return recognized.productId || recognized.sku;
    });
    chooseHeader(currentSheet, suggested?.row ?? currentSheet.headers[0]?.row ?? 0);
  }
  async function request(work) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try { await work(); }
    catch (failure) { setError(failure.message); }
    finally { pending.current = false; setBusy(false); }
  }
  function inspect(event) {
    event.preventDefault();
    if (!file) return;
    if (!/\.(xlsx|xlsm)$/i.test(file.name) || file.size > 4 * 1024 * 1024) {
      setError('Choose an .xlsx or .xlsm workbook up to 4 MiB.');
      return;
    }
    request(async () => {
      const data = await api(base + '/workbook', { method: 'POST', body: file, headers: { 'Content-Type': workbookMime } });
      setWorkbook(data);
      chooseSheet(data.sheets.find(item => item.name === 'Inventory by Location') || data.sheets[0]);
    });
  }
  function compare(event) {
    event.preventDefault();
    if (!mapping.productId && !mapping.sku) {
      setError('Map JAVAPRO Product ID or SKU before previewing.');
      return;
    }
    request(async () => {
      const params = new URLSearchParams({ sheet: sheetName, header, name: file.name, mapping: JSON.stringify(mapping) });
      const data = await api(base + '/preview?' + params, { method: 'POST', body: file, headers: { 'Content-Type': workbookMime } });
      setHistoryId(null);
      setResult(data);
      if (historyPage === 1) history.retry();
      else setHistoryPage(1);
    });
  }
  return <Page title="Excel Import" detail="Compare a workbook with current inventory. A preview never posts stock or edits Product Master."
    action={<InventoryExcelExport />}>
    <section className="panel stack" aria-label="Workbook upload and mapping">
      <form className="inline-form" onSubmit={inspect}>
        <label>Excel workbook<input type="file" accept=".xlsx,.xlsm" required disabled={busy} onChange={event => {
          setFile(event.target.files[0] ?? null);
          setWorkbook(null);
          setResult(null);
          setError('');
        }} /></label>
        <button type="submit" disabled={busy || !file}>Inspect workbook</button>
      </form>
      {workbook && <form className="stack" onSubmit={compare}>
        <div className="form-grid">
          <label>Worksheet<select aria-label="Worksheet" value={sheetName} disabled={busy}
            onChange={event => chooseSheet(workbook.sheets.find(item => item.name === event.target.value))}>
            {workbook.sheets.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
          </select></label>
          <label>Header row<select aria-label="Header row" value={header} disabled={busy || !sheet?.headers.length}
            onChange={event => chooseHeader(sheet, Number(event.target.value))}>
            {sheet?.headers.map(item => <option key={item.row} value={item.row}>Row {item.row} · {item.cells.slice(0, 4).map(cell => cell.value).join(', ')}</option>)}
          </select></label>
        </div>
        {workbook.format === 'xlsm' && <p>Macros are ignored. Mapped formulas are flagged for correction.</p>}
        {columns.length ? <fieldset className="form-grid" disabled={busy}>
          <legend>Column mapping</legend>
          {Object.entries(inventoryColumns).map(([key, label]) => <label key={key}>{label}
            <select aria-label={'Map ' + label} value={mapping[key] || ''} onChange={event => {
              const column = Number(event.target.value);
              setMapping(previous => Object.fromEntries([...Object.entries(previous).filter(([field]) => field !== key),
                ...(column ? [[key, column]] : [])]));
              setResult(null);
            }}>
              <option value="">Do not map</option>{columns.map(cell => <option key={cell.column} value={cell.column}
                disabled={Object.entries(mapping).some(([field, selected]) => field !== key && selected === cell.column)}>
                {cell.column} · {cell.value}
              </option>)}
            </select>
          </label>)}
        </fieldset> : <Notice message="This worksheet has no plain text headers in its first 20 rows." />}
        <div className="actions"><button type="submit" className="primary" disabled={busy || !columns.length}>Preview changes</button></div>
      </form>}
      {busy && <Notice message="Reading workbook…" />}
      <Notice error={error} />
    </section>
    {result && historyId == null && <WorkbookPreview key={String(result.batchId ?? 'live') + ':' + result.rows.length} data={result} />}
    <section className="panel spaced stack">
      <h2>Staged preview history</h2>
      <Data state={history}>{data => <>
        <Table label="Staged preview history" empty="No staged Excel previews found." columns={['Workbook', 'Worksheet', 'Status', 'Created', 'Actions']}
          rows={data.batches.map(row => ({ key: row.id, cells: [row.source_name, row.sheet, 'Previewed', displayDate(row.created_at),
            <button type="button" onClick={() => setHistoryId(row.id)}>View preview</button>,
          ] }))} />
        {(historyPage > 1 || data.hasNext) && <Pager page={historyPage} hasNext={data.hasNext} onChange={setHistoryPage} />}
      </>}</Data>
    </section>
    {historyId != null && <SavedPreview id={historyId} />}
  </Page>;
}

function SavedPreview({ id }) {
  const state = useData(base + '/batches/' + id);
  return <Data state={state}>{data => <WorkbookPreview key={id} data={data} />}</Data>;
}

function WorkbookPreview({ data }) {
  const [q, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = q.trim().toLowerCase();
  const filtered = data.rows.filter(row => (!status || status === row.status) &&
    [row.row, row.sku, row.name, row.location, row.message].some(item => String(item ?? '').toLowerCase().includes(query)));
  const statusLabel = row => previewLabels[row.status] +
    (row.status === 'conflict' && row.proposed && row.proposed !== 'unchanged' ? ' · ' + previewLabels[row.proposed] : '');
  return <section className="panel spaced stack" aria-label="Change preview">
    <h2>{data.name ? 'Staged preview · ' + data.name : 'Change preview'}</h2>
    <Notice message={data.duplicate ? 'This workbook and mapping were already staged. The visible preview uses current inventory.' :
      data.staged ? 'Preview staged. No changes were applied.' : data.historyAvailable === false ? 'Read-only preview. Staging permissions are unavailable.' :
        data.createdAt ? 'Saved validation results as of ' + displayDate(data.createdAt) + '.' : undefined} />
    <dl className="specs">{Object.entries(previewLabels).map(([key, label]) => <div key={key}>
      <dt>{label}</dt><dd>{data.counts[key] ?? 0}</dd>
    </div>)}</dl>
    <div className="filters">
      <label>Search preview<input type="search" value={q} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
      <label>Validation status<select aria-label="Validation status" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="">All statuses</option>{Object.entries(previewLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </div>
    <Table label="Workbook change preview" columns={['Excel Row', 'Product', 'Storage Location', 'Current Quantity', 'Proposed Quantity',
      'Difference', 'Catalogue Changes', 'Validation Status']}
      empty="No rows match these filters." rows={filtered.slice((page - 1) * pageSize, page * pageSize).map(row => ({ key: row.row, cells: [
        row.row, [row.sku, row.name, row.productId && 'ID ' + row.productId].filter(Boolean).join(' · ') || 'Not identified', value(row.location),
        value(row.current, 'No available balance'), value(row.quantity, 'Unspecified'),
        row.delta == null ? '—' : (row.delta > 0 ? '+' : '') + row.delta,
        Object.keys(row.changes || {}).length ? <details><summary>View changes</summary>
          <ul>{Object.entries(row.changes).map(([key, change]) => <li key={key}>{inventoryColumns[key]} · {value(change.current)} → {value(change.proposed)}</li>)}</ul>
        </details> : '—',
        <><Badge>{statusLabel(row)}</Badge>{row.message && <p>{row.message}</p>}</>,
      ] }))} />
    {(page > 1 || filtered.length > pageSize) && <Pager page={page} hasNext={filtered.length > page * pageSize} onChange={setPage} />}
  </section>;
}
~~~~

### New file frontend/test/inventory-excel.spec.js

~~~~js
import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend and isolated browser responses.');

test('Excel preview selects a sheet, maps legacy identifiers, and displays staged conflicts', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let previewQuery;
  let staged = false;
  const counts = { unchanged: 0, quantity_increase: 1, conflict: 1, invalid: 1 };
  const rows = [
    { row: 2, sku: '0001', name: 'Plate Ø', productId: 10, location: 'Rack A', current: 5, quantity: 7, delta: 2, status: 'quantity_increase' },
    { row: 3, sku: '0002', name: 'Other plate', productId: 11, location: 'Rack A', current: 4, quantity: 0, delta: -4,
      status: 'conflict', proposed: 'quantity_decrease', message: 'Catalogue information or the location balance version changed after export.' },
    { row: 4, sku: '0003', status: 'invalid', message: 'Mapped cells must contain plain values, without formulas or merged values.' },
  ];
  await page.route('**/api/**', async route => {
    const query = new URL(route.request().url());
    const json = data => route.fulfill({ json: data });
    if (query.pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (query.pathname === '/api/inventory-excel/workbook') return json({ format: 'xlsm', sheets: [
      { name: 'Cover', headers: [{ row: 1, cells: [{ column: 1, value: 'Inventory workbook' }] }] },
      { name: 'Stock Count', headers: [{ row: 1, cells: [
        { column: 1, value: 'Product ID' }, { column: 2, value: 'Storage Location' }, { column: 3, value: 'Quantity' },
      ] }] },
    ] });
    if (query.pathname === '/api/inventory-excel/preview') {
      previewQuery = Object.fromEntries(query.searchParams);
      staged = true;
      return json({ rows, counts, staged: true, historyAvailable: true, batchId: 24 });
    }
    if (query.pathname === '/api/inventory-excel/batches') return json({ hasNext: false, batches: staged ? [
      { id: 24, source_name: 'company-count.xlsm', created_at: '2026-12-12 01:00:00', sheet: 'Stock Count' },
    ] : [] });
    if (query.pathname === '/api/inventory-excel/batches/24') return json({ batchId: 24, name: 'company-count.xlsm',
      createdAt: '2026-12-12 01:00:00', rows, counts });
    throw new Error('Unexpected endpoint ' + query.pathname);
  });
  await page.goto(new URL('/import', origin).href);
  await expect(page.getByRole('link', { name: 'Export to Excel' })).toHaveAttribute('href', '/api/inventory-excel/export');
  await page.getByLabel('Excel workbook').setInputFiles({ name: 'company-count.xlsm', mimeType: 'application/octet-stream', buffer: Buffer.from('fixture') });
  await page.getByRole('button', { name: 'Inspect workbook' }).click();
  await page.getByRole('combobox', { name: 'Worksheet', exact: true }).selectOption('Stock Count');
  await expect(page.getByRole('combobox', { name: 'Map SKU', exact: true })).toHaveValue('');
  await expect(page.getByRole('combobox', { name: 'Map Location Quantity', exact: true })).toHaveValue('3');
  await page.getByRole('button', { name: 'Preview changes' }).click();
  await expect(page.getByRole('alert')).toContainText('Map JAVAPRO Product ID or SKU');
  await page.getByRole('combobox', { name: 'Map SKU', exact: true }).selectOption('1');
  await page.getByRole('button', { name: 'Preview changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Preview staged' })).toBeVisible();
  await expect(page.getByRole('row', { name: /0001.*Plate Ø/ })).toContainText('+2');
  await expect(page.getByRole('row', { name: /0002.*Other plate/ })).toContainText('Conflicting change');
  await page.getByRole('combobox', { name: 'Validation status' }).selectOption('conflict');
  await expect(page.getByRole('row', { name: /Plate Ø/ })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Other plate/ })).toBeVisible();
  expect(JSON.parse(previewQuery.mapping)).toMatchObject({ sku: 1, location: 2, quantity: 3 });
  await page.getByRole('button', { name: 'View preview', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Staged preview.*company-count/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /approve|apply|post stock/i })).toHaveCount(0);
  expect(errors).toEqual([]);
});
~~~~

### New file shared/inventory-workbook.js

~~~~js
import { dimensionLabels } from './product-validation.js';

export const inventoryColumns = {
  productId: 'JAVAPRO Product ID', sku: 'SKU', name: 'Product Name', category: 'Category',
  defaultLocation: 'Default Storage Location', location: 'Storage Location', materialForm: 'Material Form',
  materialGrade: 'Material Grade', stockUnit: 'Stock Unit', quantity: 'Location Quantity',
  ...Object.fromEntries(Object.entries(dimensionLabels).map(([key, label]) => [key, label + ' (mm)'])),
  unitCost: 'Unit Cost', reorderLevel: 'Reorder Level', description: 'Description', machinery: 'Machinery',
  baseline: 'JAVAPRO Baseline',
};

const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const aliases = new Map(Object.entries(inventoryColumns).map(([field, label]) => [normalize(label), field]));
for (const [label, field] of [['Cost per unit', 'unitCost'], ['Grade', 'materialGrade'], ['Unit', 'stockUnit'],
  ['Warehouse', 'location'], ['Material Description', 'description'], ['Stock Keeping Unit', 'sku'],
  ['Quantity', 'quantity'], ['Location Quantity On Hand', 'quantity']]) aliases.set(normalize(label), field);

export function suggestMapping(cells) {
  const groups = new Map();
  for (const { column, value } of cells) {
    const field = typeof value === 'string' && aliases.get(normalize(value));
    if (field) groups.set(field, [...(groups.get(field) || []), column]);
  }
  return Object.fromEntries([...groups].filter(([, columns]) => columns.length === 1)
    .map(([field, [column]]) => [field, column]));
}

export const previewLabels = {
  unchanged: 'Unchanged', quantity_increase: 'Quantity increase', quantity_decrease: 'Quantity decrease',
  product_change: 'Product information change', unknown_product: 'Unknown product', invalid: 'Invalid row',
  conflict: 'Conflicting change',
};
~~~~
