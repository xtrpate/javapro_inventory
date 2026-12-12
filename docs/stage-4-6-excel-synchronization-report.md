# JAVAPRO Stage 4.6.7–4.6.9 development report

## Completed workflow

- Administrators can reopen their saved workbook previews, approve an eligible batch, reject it with a reason, and separately confirm posting. Approval, rejection, and posting routes accept only the batch identifier and, for rejection, the reason. They do not accept replacement rows, quantities, or catalogue fields.
- Approval and posting both rerun server-side validation against the persisted input and a locked MySQL snapshot. An approval audit record binds the workbook summary and staged rows with a digest. Posting checks that digest again, then verifies each signed baseline, including product-wide balance versions and location and catalogue data. A balance correction that returns to the same quantity still invalidates the earlier baseline. The service also validates the combined catalogue changes when a product appears at several locations.
- Verified positive and negative differences post as stock adjustments through the shared engine. An initialized balance may be reduced to zero. Blank quantity leaves stock alone. Stock initialization, changes without trusted baselines, unresolved errors, and no-op batches are ineligible. To reconcile an external workbook, review its proposed values against a fresh JAVAPRO export and stage a new preview with the revised rows.
- Catalogue changes use the same transaction-aware Product Master update service. A default location change affects catalogue metadata. The stock ledger accepts physical location adjustments only from explicitly reviewed quantity rows. Catalogue-only batches create no stock movements.
- Posting uses a single transaction for catalogue changes, adjustments, movement-line links, the final batch status, and audit entries. Batches with more than 100 stock adjustments use multiple movement headers within that same transaction. Concurrent duplicate posts replay the original committed outcome. A failed posting rolls back, with a separate failure audit when supported.
- Excel Synchronization History exposes search and status filters, workbook and uploader, row counts, approval and rejection information, posted quantities and catalogue counts, movement references and failure reasons. Inventory pages and subsequent exports read the committed database.

## Verification

| Command | Result |
| --- | --- |
| `npm.cmd test` | 38 passed, 2 opt-in cases skipped in the default run. |
| `node scripts/test-product-stock-mysql.mjs` with the installed MySQL 26.10 executable set in `JAVAPRO_MYSQLD` | 6 passed. The end-to-end Excel case exercised approval and rejection, positive and negative adjustments, explicit zero, multi-product and multi-location posting, catalogue-only posting, concurrent approvals and duplicate posts, authorization, stale equal-quantity balances, modified approved payloads, rollback, history and subsequent export. Existing stock and remnant cases also passed. |
| `npm.cmd run test:e2e -- --workers=2` | 20 frontend unit cases and 32 browser cases passed across desktop, tablet and mobile. Thirteen viewport or credential cases were skipped. Browser tests used isolated API responses and a temporary loopback static server. |
| `npm.cmd run lint` and `npm.cmd run build` | Passed. There is no standalone type-check command. |
| `npm.cmd run db:check` | All 21 company database definitions verified. |
| `git -c core.safecrlf=false diff --check` | Passed. |

The updated service rejects both direct request attempts to replace a saved proposal and a changed payload discovered after approval. Isolated tests verified that a forced failure at the final batch update rolls back the prior product and ledger writes, leaving an approved batch and a separate failure record.

## Live verification and limits

The two scoped UPDATE grants applied in Workbench passed read-only EXPLAIN probes. All 19 inspected live tables, including import history and stock, matched the starting fingerprints. All 348 stock balances reconciled, with zero mismatches and zero orphaned ledger pairs. All persistent writes during verification ran on disposable MySQL. No live sign-in or posting was needed for these checks.

The workspace has no persistent `INVENTORY_BASELINE_KEY` configured. Signed workbooks therefore remain verifiable only within the process that exported them. After a restart, re-export and stage a fresh batch. Approval history remains stored. Batch review and history retain the existing uploader scope in addition to the administrator role requirement. Scheduled synchronization, reversals, unsupported geometry, and Stage 4.7 remain gated. There are no additional SQL grants or schema changes required. No commits or pushes were made.

## Modified paths

- `backend/src/catalogue.js`
- `backend/src/inventory-sync.js`
- `backend/src/inventory-excel-router.js`
- `backend/test/product-stock.mysql.test.js`
- `scripts/test-product-stock-mysql.mjs`
- `frontend/src/InventoryExcel.jsx`
- `frontend/src/api.js`
- `frontend/test/inventory-excel.spec.js`
- `backend/src/inventory-sync-posting.js` (new)
- `docs/stage-4-6-excel-synchronization-report.md` (this report)

## Exact code changes

Before blocks show the pre-task working files and include pre-existing changes where they appear as context. The new service is included in full.

### backend/src/catalogue.js

**Before**

~~~~js
}

export function newProductInput({ quantity, requestId, ...body }) {
  const product = catalogueProductInput(body);
~~~~

**After**

~~~~js
}

export function updateCatalogueProduct(connection, id, body) {
  return saveProduct(connection, null, body, id);
}

export function newProductInput({ quantity, requestId, ...body }) {
  const product = catalogueProductInput(body);
~~~~

**Before**

~~~~js
    const body = req.body ?? {};
    const id = idField(req.params.id, 'Product');
    await transaction(connection => saveProduct(connection, null, body, id));
    res.sendStatus(204);
  });
~~~~

**After**

~~~~js
    const body = req.body ?? {};
    const id = idField(req.params.id, 'Product');
    await transaction(connection => updateCatalogueProduct(connection, id, body));
    res.sendStatus(204);
  });
~~~~

### backend/src/inventory-sync.js

**Before**

~~~~js
const balanceKey = (product, location) => product + ':' + location;

export function inventorySnapshot() {
  return withConnection(async connection => {
~~~~

**After**

~~~~js
const balanceKey = (product, location) => product + ':' + location;

export async function readInventorySnapshot(connection, productIds) {
  const criteria = productIds ? ' WHERE p.id IN (' + productIds.map(() => '?').join(',') + ')' : '';
  const [products] = await connection.execute(`SELECT p.*,COALESCE(b.quantity,0) AS available,
    ${productStockStatus} AS stock_status,
    EXISTS(SELECT 1 FROM stock_movement_lines x WHERE x.product_id=p.id) OR
      EXISTS(SELECT 1 FROM stock_balances s WHERE s.product_id=p.id AND (s.has_movement=TRUE OR s.quantity>0)) AS posted,
    EXISTS(SELECT 1 FROM stock_movement_lines x JOIN material_issue_units u ON u.source_movement_line_id=x.id WHERE x.product_id=p.id)
      OR EXISTS(SELECT 1 FROM remnants r WHERE r.product_id=p.id) AS tracked
    FROM products p LEFT JOIN (${productBalances}) b ON p.id=b.product_id${criteria} ORDER BY p.sku,p.id`, productIds || []);
  const [categories] = await connection.query('SELECT id,name,active FROM categories ORDER BY id');
  const [locations] = await connection.query('SELECT id,name,active FROM locations ORDER BY id');
  const [balances] = await connection.execute('SELECT product_id,location_id,quantity,version,has_movement FROM stock_balances' +
    criteria.replace('p.id', 'product_id') + ' ORDER BY product_id,location_id', productIds || []);
  return { products, categories, locations, balances };
}

export function inventorySnapshot() {
  return withConnection(async connection => {
~~~~

**Before**

~~~~js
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
~~~~

**After**

~~~~js
    await connection.query('START TRANSACTION READ ONLY, WITH CONSISTENT SNAPSHOT');
    try {
      const snapshot = await readInventorySnapshot(connection);
      await connection.commit();
      return snapshot;
    } catch (error) {
      await connection.rollback();
~~~~

**Before**

~~~~js
}

function previewRow(values, indexes, key) {
  const product = resolveProduct(values, indexes);
~~~~

**After**

~~~~js
}

export function syncCatalogueBody(product, changes, snapshot) {
  const catalogue = Object.fromEntries(Object.entries(catalogueMap).map(([key, column]) => [key, changes[key]?.proposed ?? product[column]]));
  const { category, defaultLocation, materialForm, ...editable } = catalogue;
  const lookupId = (rows, value) => typeof value === 'string' ? rows.find(row => row.name === value)?.id : value;
  return { ...editable, sku: product.sku, categoryId: lookupId(snapshot.categories, category),
    locationId: lookupId(snapshot.locations, defaultLocation), materialForm: materialForm ?? '',
    remnantTracking: Boolean(product.remnant_tracking_enabled), active: Boolean(product.active) };
}

function previewRow(values, indexes, key) {
  const product = resolveProduct(values, indexes);
~~~~

**Before**

~~~~js
}

export function compareWorksheet(sheet, header, supplied, snapshot) {
  if (!Number.isSafeInteger(header) || header < 1 || header > maxWorkbookRows) throw new HttpError(400, 'Select a valid header row.');
~~~~

**After**

~~~~js
}

export function recheckInventoryRows(rows, snapshot) {
  const indexes = makeIndexes(snapshot);
  const key = signingKey();
  return rows.map(row => previewRow(row.input, indexes, key));
}

export function compareWorksheet(sheet, header, supplied, snapshot) {
  if (!Number.isSafeInteger(header) || header < 1 || header > maxWorkbookRows) throw new HttpError(400, 'Select a valid header row.');
~~~~

### backend/src/inventory-excel-router.js

**Before**

~~~~js
import { compareWorksheet, exportInventoryWorkbook, inventorySnapshot, sheetHeaders } from './inventory-sync.js';
import { maxWorkbookBytes, readInventoryWorkbook, workbookType, workbookTypes } from './inventory-workbook.js';
import { HttpError, field, integer } from './validation.js';

const maxId = 4294967295;
~~~~

**After**

~~~~js
import { compareWorksheet, exportInventoryWorkbook, inventorySnapshot, sheetHeaders } from './inventory-sync.js';
import { maxWorkbookBytes, readInventoryWorkbook, workbookType, workbookTypes } from './inventory-workbook.js';
import { HttpError, field, integer, requestFields } from './validation.js';
import { reviewEligible, synchronizationScope as userScope, syncPostingAvailable, transitionSyncBatch } from './inventory-sync-posting.js';

const maxId = 4294967295;
~~~~

**Before**

~~~~js
const throttle = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many workbook requests. Try again in a minute.' } });
const userScope = "kind='synchronization' AND user_id=?";
const publicRow = ({ input: _input, ...row }) => row;

~~~~

**After**

~~~~js
const throttle = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many workbook requests. Try again in a minute.' } });
const publicRow = ({ input: _input, ...row }) => row;

~~~~

**Before**

~~~~js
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

**After**

~~~~js
  router.get('/inventory-excel/batches', authenticate, admin, async (req, res) => {
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const search = field(req.query.q, 'Search', 120, { optional: true });
    const status = req.query.status ?? '';
    if (!['', 'previewed', 'approved', 'committed', 'rejected', 'failed'].includes(status)) throw new HttpError(400, 'Select a valid batch status.');
    const [rows] = await db.execute(`SELECT b.id,b.source_name,b.created_at,b.status,b.payload,u.username AS uploadedBy,
      b.approved_at,b.committed_at,a.username AS approvedBy
      FROM import_batches b JOIN users u ON u.id=b.user_id LEFT JOIN users a ON a.id=b.approved_by_user_id
      WHERE b.kind='synchronization' AND b.user_id=? AND (?='' OR b.status=?)
        AND (?='' OR LOCATE(?,CONCAT_WS(' ',b.id,b.source_name,u.username))>0)
      ORDER BY b.id DESC LIMIT 21 OFFSET ?`, [req.user.id, status, status, search, search, (page - 1) * 20]);
    res.json({ batches: rows.slice(0, 20).map(({ payload, ...row }) => ({ ...row, sheet: payload.sheet, counts: payload.counts,
      applied: payload.applied, rejection: payload.rejection })),
      hasNext: rows.length > 20 });
  });
  router.get('/inventory-excel/batches/:id', authenticate, admin, async (req, res) => {
    const id = integer(req.params.id, 'Batch ID', { max: maxId });
    const [[batch]] = await db.execute(`SELECT b.id,b.payload,b.source_name,b.created_at,b.status,b.approved_at,b.committed_at,
      u.username AS uploadedBy,a.username AS approvedBy
      FROM import_batches b JOIN users u ON u.id=b.user_id LEFT JOIN users a ON a.id=b.approved_by_user_id
      WHERE b.id=? AND b.kind='synchronization' AND b.user_id=?`, [id, req.user.id]);
    if (!batch) throw new HttpError(404, 'Staged preview was not found.');
    const [rows] = await db.execute(`SELECT x.raw_json,x.validation_status,m.transaction_code AS movementReference
      FROM import_batch_rows x LEFT JOIN stock_movement_lines l ON l.id=x.posted_movement_line_id
      LEFT JOIN stock_movements m ON m.id=l.movement_id WHERE x.batch_id=? ORDER BY x.source_row_number`, [id]);
    const [[failure]] = await db.execute(`SELECT after_json,occurred_at FROM audit_events
      WHERE action='inventory_sync.post_failed' AND entity_type='import_batch' AND entity_id=? ORDER BY id DESC LIMIT 1`, [String(id)]);
    const staging = batch.status === 'previewed' || batch.status === 'approved';
    res.json({ batchId: batch.id, name: batch.source_name, createdAt: batch.created_at, status: batch.status,
      uploadedBy: batch.uploadedBy, approvedBy: batch.approvedBy, approvedAt: batch.approved_at, committedAt: batch.committed_at,
      counts: batch.payload.counts, applied: batch.payload.applied, rejection: batch.payload.rejection,
      lastFailure: failure && { message: failure.after_json.message, at: failure.occurred_at },
      canManage: staging && await syncPostingAvailable(), eligible: reviewEligible(rows.map(row => row.raw_json)),
      rows: rows.map(row => ({ ...publicRow(row.raw_json),
        ...(row.validation_status === 'posted' && { applied: true, movementReference: row.movementReference }) })) });
  });
  for (const action of ['approve', 'reject', 'post']) {
    router.post('/inventory-excel/batches/:id/' + action, authenticate, admin, async (req, res) => {
      const body = req.body ?? {};
      requestFields(body, action === 'reject' ? ['reason'] : []);
      const reason = action === 'reject' ? field(body.reason, 'Rejection reason', 500) : undefined;
      const id = integer(req.params.id, 'Batch ID', { max: maxId });
      res.json(await transitionSyncBatch(id, req.user.id, action, reason));
    });
  }
  return router;
}
~~~~

### backend/test/product-stock.mysql.test.js

**Before**

~~~~js
      assert.equal(staleRow.current, quantity);
      assert.equal(staleRow.baseline, 'stale');
    });
  });
~~~~

**After**

~~~~js
      assert.equal(staleRow.current, quantity);
      assert.equal(staleRow.baseline, 'stale');
      const action = (id, name, body = {}, cookie = admin) => send('/inventory-excel/batches/' + id + '/' + name, body, cookie);
      assert.equal((await action(preview.batchId, 'approve')).status, 409);
      assert.equal((await action(preview.batchId, 'reject', { reason: 'Stale worksheet' })).status, 200);
      assert.equal((await get('/inventory-excel/batches/' + preview.batchId)).rejection.reason, 'Stale worksheet');
      async function editAndStage(name, edit) {
        const current = new ExcelJS.Workbook();
        await current.xlsx.load(Buffer.from(await (await fetchExcel(exportPath)).arrayBuffer()));
        const sheet = current.getWorksheet('Inventory by Location');
        edit(sheet.getRows(2, sheet.rowCount - 1));
        const url = '/inventory-excel/preview?' + new URLSearchParams({ name, sheet: sheet.name, header: '1' });
        const response = await fetchExcel(url, { ...upload, body: Buffer.from(await current.xlsx.writeBuffer()) });
        assert.equal(response.status, 200);
        const result = await response.json();
        assert.equal(result.staged, true);
        return result.batchId;
      }
      const matches = (row, sku, rack) => row.getCell(columns.sku).value === sku && row.getCell(columns.storage).value === rack;
      const updateRows = (all, title) => {
        const main = all.find(row => matches(row, 'TEST-RECEIPT', 'Test Rack'));
        const second = all.find(row => matches(row, 'TEST-RECEIPT', 'Second Rack'));
        const third = all.find(row => matches(row, 'RETURN-BULK', 'Test Rack'));
        main.getCell(3).value = title;
        main.getCell(5).value = 'Second Rack';
        main.getCell(columns.quantity).value = main.getCell(columns.quantity).value + 1;
        assert.ok(second.getCell(columns.quantity).value > 0);
        second.getCell(columns.quantity).value = 0;
        third.getCell(columns.quantity).value = third.getCell(columns.quantity).value + 1;
      };
      const rollbackId = await editAndStage('rollback-sync.xlsx', rows => updateRows(rows, 'Rollback synchronization'));
      const guard = await get('/inventory?productId=' + created.id);
      const ledger = await ledgerCounts();
      assert.equal((await action(rollbackId, 'approve')).status, 200);
      assert.equal((await action(rollbackId, 'post')).status, 500);
      const rolledBack = await get('/inventory-excel/batches/' + rollbackId);
      assert.equal(rolledBack.status, 'approved');
      assert.match(rolledBack.lastFailure.message, /rolled back/);
      assert.deepEqual(await get('/inventory?productId=' + created.id), guard);
      assert.deepEqual((await ledgerCounts()).slice(0, 4), ledger.slice(0, 4));
      assert.ok(rolledBack.rows.every(row => !row.applied));
      const staleId = await editAndStage('stale-after-approval.xlsx', rows => updateRows(rows, 'Stale synchronization'));
      assert.equal((await action(staleId, 'approve')).status, 200);
      for (const kind of direction) assert.equal((await send('/products/' + created.id + '/movements', { kind,
        requestId: randomUUID(), locationId: location.insertId, quantity: 1, reason: 'Concurrent correction fixture' })).status, 201);
      assert.equal((await action(staleId, 'post')).status, 409);
      assert.match((await get('/inventory-excel/batches/' + staleId)).lastFailure.message, /refreshed preview/);
      const modifiedId = await editAndStage('modified-after-approval.xlsx', rows => updateRows(rows, 'Modified synchronization'));
      assert.equal((await action(modifiedId, 'approve')).status, 200);
      await db.execute("UPDATE import_batches SET payload=JSON_SET(payload,'$.header',7) WHERE id=?", [modifiedId]);
      assert.equal((await action(modifiedId, 'post')).status, 409);
      assert.match((await get('/inventory-excel/batches/' + modifiedId)).lastFailure.message, /approved source record has changed/);
      const goodId = await editAndStage('approved-sync.xlsx', rows => updateRows(rows, 'Approved synchronization'));
      assert.equal((await action(goodId, 'post')).status, 409);
      assert.equal((await action(goodId, 'approve', {}, staff)).status, 403);
      assert.equal((await action(goodId, 'approve', { quantity: 999 })).status, 400);
      const approvals = await Promise.all([action(goodId, 'approve'), action(goodId, 'approve')]);
      assert.deepEqual(approvals.map(row => row.status).sort(), [200, 409]);
      const posts = await Promise.all([action(goodId, 'post'), action(goodId, 'post')]);
      assert.deepEqual(posts.map(row => row.status), [200, 200]);
      const posted = await Promise.all(posts.map(row => row.json()));
      assert.deepEqual(posted.map(row => row.replayed).sort(), [false, true]);
      assert.equal(posted[0].quantityAdjustments, 3);
      assert.equal(posted[0].catalogueChanges, 1);
      const completed = await get('/inventory-excel/batches/' + goodId);
      assert.equal(completed.status, 'committed');
      assert.equal(completed.rows.filter(row => row.applied && row.movementReference).length, 3);
      assert.deepEqual(completed.applied.movementReferences, posted[0].movementReferences);
      const editedProduct = await get('/products/' + created.id);
      assert.equal(editedProduct.default_location_id, extra.insertId);
      assert.equal(editedProduct.name, 'Approved synchronization');
      assert.equal(editedProduct.stock.find(row => row.id === location.insertId).quantity, quantity + 1);
      assert.equal(editedProduct.stock.find(row => row.id === extra.insertId).quantity, 0);
      assert.equal((await get('/inventory-excel/batches?status=committed&q=approved')).batches[0].id, goodId);
      const latest = await readInventoryWorkbook(Buffer.from(await (await fetchExcel(exportPath)).arrayBuffer()));
      const updatedSheet = latest.sheets[0];
      assert.equal(updatedSheet.getRows(2, updatedSheet.rowCount - 1).find(row =>
        matches(row, 'TEST-RECEIPT', 'Test Rack')).getCell(columns.quantity).value, quantity + 1);
      assert.equal((await get('/movements?productId=' + created.id)).movements[0].reference, completed.applied.movementReferences[0]);
      const catalogueOnly = await editAndStage('catalogue-only.xlsx', rows => {
        rows.find(row => matches(row, 'TEST-RECEIPT', 'Test Rack')).getCell(3).value = 'Catalogue only';
      });
      const beforeCatalogue = (await ledgerCounts())[1];
      assert.equal((await action(catalogueOnly, 'approve')).status, 200);
      assert.equal((await action(catalogueOnly, 'post').then(row => row.json())).quantityAdjustments, 0);
      assert.equal((await ledgerCounts())[1], beforeCatalogue);
    });
  });
~~~~

### scripts/test-product-stock-mysql.mjs

**Before**

~~~~mjs
const testUser = 'javapro_test_product_stock';
const writeGrants = {
  import_batches: 'INSERT (digest,source_name,user_id,payload,kind)',
  import_batch_rows: 'INSERT (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message)',
  categories: 'INSERT (name)',
  locations: 'INSERT (name), UPDATE (active)',
~~~~

**After**

~~~~mjs
const testUser = 'javapro_test_product_stock';
const writeGrants = {
  import_batches: 'INSERT (digest,source_name,user_id,payload,kind), UPDATE (status,approved_by_user_id,approved_at,committed_at,payload)',
  import_batch_rows: 'INSERT (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message), UPDATE (validation_status,posted_movement_line_id)',
  categories: 'INSERT (name)',
  locations: 'INSERT (name), UPDATE (active)',
~~~~

**Before**

~~~~mjs
    await root.query('GRANT ' + grant + " ON ??.?? TO 'javapro_test_product_stock'@'localhost'", [database, table]);
  }
  await root.query(`CREATE TRIGGER product_stock_test_failure BEFORE INSERT ON stock_movement_lines FOR EACH ROW
    BEGIN
~~~~

**After**

~~~~mjs
    await root.query('GRANT ' + grant + " ON ??.?? TO 'javapro_test_product_stock'@'localhost'", [database, table]);
  }
  await root.query(`CREATE TRIGGER product_stock_test_sync_failure BEFORE UPDATE ON import_batches FOR EACH ROW
    BEGIN
      IF NEW.status='committed' AND OLD.source_name='rollback-sync.xlsx' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only synchronization failure';
      END IF;
    END`);
  await root.query(`CREATE TRIGGER product_stock_test_failure BEFORE INSERT ON stock_movement_lines FOR EACH ROW
    BEGIN
~~~~

### frontend/src/InventoryExcel.jsx

**Before**

~~~~jsx
import { useRef, useState } from 'react';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, Table, displayDate } from './ui.jsx';
import { inventoryColumns, previewLabels, suggestMapping } from '../../shared/inventory-workbook.js';

~~~~

**After**

~~~~jsx
import { useRef, useState } from 'react';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, Table, displayDate, useConfirmation } from './ui.jsx';
import { inventoryColumns, previewLabels, suggestMapping } from '../../shared/inventory-workbook.js';

~~~~

**Before**

~~~~jsx
const workbookMime = 'application/octet-stream';
const value = (item, fallback = 'Not provided') => item == null || item === '' ? fallback : String(item);

export function InventoryExcelExport() {
~~~~

**After**

~~~~jsx
const workbookMime = 'application/octet-stream';
const value = (item, fallback = 'Not provided') => item == null || item === '' ? fallback : String(item);
const batchStatuses = { previewed: 'Previewed', approved: 'Approved', committed: 'Posted', rejected: 'Rejected', failed: 'Failed' };

export function InventoryExcelExport() {
~~~~

**Before**

~~~~jsx
  const [historyId, setHistoryId] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const history = useData(base + '/batches?page=' + historyPage);
  const sheet = workbook?.sheets.find(item => item.name === sheetName);
  const columns = sheet?.headers.find(item => item.row === header)?.cells || [];
~~~~

**After**

~~~~jsx
  const [historyId, setHistoryId] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const history = useData(base + '/batches?' + new URLSearchParams({ page: historyPage, q: historySearch, status: historyStatus }));
  const sheet = workbook?.sheets.find(item => item.name === sheetName);
  const columns = sheet?.headers.find(item => item.row === header)?.cells || [];
~~~~

**Before**

~~~~jsx
    });
  }
  return <Page title="Excel Import" detail="Compare a workbook with current inventory. A preview never posts stock or edits Product Master."
    action={<InventoryExcelExport />}>
    <section className="panel stack" aria-label="Workbook upload and mapping">
~~~~

**After**

~~~~jsx
    });
  }
  return <Page title="Excel Import" detail="Compare a workbook with current inventory, then review and post verified changes."
    action={<InventoryExcelExport />}>
    <section className="panel stack" aria-label="Workbook upload and mapping">
~~~~

**Before**

~~~~jsx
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
~~~~

**After**

~~~~jsx
      <Notice error={error} />
    </section>
    {result && historyId == null && <>
      <WorkbookPreview key={String(result.batchId ?? 'live') + ':' + result.rows.length} data={result} />
      {result.batchId && <div className="actions"><button type="button" onClick={() => setHistoryId(result.batchId)}>Review Batch #{result.batchId}</button></div>}
    </>}
    <section className="panel spaced stack">
      <h2>Excel Synchronization History</h2>
      <div className="filters">
        <label>Search synchronization history<input type="search" value={historySearch} maxLength={120}
          onChange={event => { setHistorySearch(event.target.value); setHistoryPage(1); }} /></label>
        <label>Batch Status<select aria-label="Batch Status" value={historyStatus}
          onChange={event => { setHistoryStatus(event.target.value); setHistoryPage(1); }}>
          <option value="">All statuses</option>{Object.entries(batchStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>
      <Data state={history}>{data => <>
        <Table label="Excel Synchronization History" empty="No Excel batches match these filters." showEmptyHeader
          columns={['Batch', 'Workbook', 'Worksheet', 'Status', 'Uploaded', 'Uploaded By', 'Rows', 'Actions']}
          rows={data.batches.map(row => ({ key: row.id, cells: ['#' + row.id, row.source_name, row.sheet, batchStatuses[row.status] || 'Previewed',
            displayDate(row.created_at), row.uploadedBy, Object.values(row.counts ?? {}).reduce((sum, count) => sum + count, 0),
            <button type="button" onClick={() => setHistoryId(row.id)}>View preview</button>,
          ] }))} />
~~~~

**Before**

~~~~jsx
      </>}</Data>
    </section>
    {historyId != null && <SavedPreview id={historyId} />}
  </Page>;
}

function SavedPreview({ id }) {
  const state = useData(base + '/batches/' + id);
  return <Data state={state}>{data => <WorkbookPreview key={id} data={data} />}</Data>;
}

~~~~

**After**

~~~~jsx
      </>}</Data>
    </section>
    {historyId != null && <SavedPreview key={historyId} id={historyId} onChanged={history.retry} />}
  </Page>;
}

function SavedPreview({ id, onChanged }) {
  const state = useData(base + '/batches/' + id);
  const confirmation = useConfirmation();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  function review(action, data) {
    const labels = { approve: 'Approve Batch', reject: 'Reject Batch', post: 'Post Synchronization' };
    const messages = {
      approve: 'Approve the saved proposal after checking it against current inventory.',
      reject: 'Reject this synchronization batch. Its history will be retained.',
      post: 'Recheck the signed baselines and apply the approved changes in one transaction.',
    };
    confirmation.review({ title: labels[action], confirmLabel: labels[action], message: messages[action],
      variant: action === 'reject' ? 'destructive' : 'normal',
      children: <><p>Batch #{id} · {data.name}</p>{action === 'reject' && <p>{reason.trim()}</p>}</> }, async () => {
      const result = await api(base + '/batches/' + id + '/' + action, {
        method: 'POST', body: action === 'reject' ? { reason: reason.trim() } : {},
      });
      setMessage('Batch #' + id + ' ' + batchStatuses[result.status].toLowerCase() + '.');
      setReason('');
      state.retry();
      onChanged();
    });
  }
  return <>
    <Notice message={message} />
    <Data state={state}>{data => <>
      {data.status && <section className="panel spaced stack" aria-label="Batch details">
        <h2>Batch #{id}</h2>
        <dl className="specs">
          <div><dt>Status</dt><dd>{batchStatuses[data.status]}</dd></div>
          <div><dt>Uploaded By</dt><dd>{value(data.uploadedBy)}</dd></div>
          <div><dt>Approved By</dt><dd>{value(data.approvedBy)}</dd></div>
          <div><dt>Approved At</dt><dd>{data.approvedAt ? displayDate(data.approvedAt) : 'Not provided'}</dd></div>
          {data.committedAt && <div><dt>Posted At</dt><dd>{displayDate(data.committedAt)}</dd></div>}
          {data.applied && <>
            <div><dt>Quantity Adjustments</dt><dd>{data.applied.quantityAdjustments}</dd></div>
            <div><dt>Products Updated</dt><dd>{data.applied.catalogueChanges}</dd></div>
            <div><dt>Movement References</dt><dd>{data.applied.movementReferences.join(', ') || 'None'}</dd></div>
          </>}
        </dl>
        {data.rejection && <p>Rejection reason · {data.rejection.reason}</p>}
        {data.lastFailure && <Notice message={'Last failed attempt · ' + displayDate(data.lastFailure.at) + ' · ' + data.lastFailure.message} />}
        {['previewed', 'approved'].includes(data.status) && (data.canManage ? <>
          {!data.eligible && <p>Resolve the validation issues against a fresh JAVAPRO export and stage a new preview before approval.</p>}
          <div className="actions">
            {data.status === 'previewed' && <button type="button" className="primary" disabled={!data.eligible || confirmation.busy}
              onClick={() => review('approve', data)}>Approve Batch</button>}
            {data.status === 'approved' && <button type="button" className="primary" disabled={!data.eligible || confirmation.busy}
              onClick={() => review('post', data)}>Post Synchronization</button>}
          </div>
          <form className="inline-form" onSubmit={event => { event.preventDefault(); if (reason.trim()) review('reject', data); }}>
            <label>Rejection reason<input required value={reason} maxLength={500} onChange={event => setReason(event.target.value)} /></label>
            <button type="submit" disabled={!reason.trim() || confirmation.busy}>Reject Batch</button>
          </form>
        </> : <Notice message="Approval and posting await database permissions." />)}
      </section>}
      <WorkbookPreview key={id} data={data} />
    </>}</Data>
    {confirmation.dialog}
  </>;
}

~~~~

**Before**

~~~~jsx
          <ul>{Object.entries(row.changes).map(([key, change]) => <li key={key}>{inventoryColumns[key]} · {value(change.current)} → {value(change.proposed)}</li>)}</ul>
        </details> : '—',
        <><Badge>{statusLabel(row)}</Badge>{row.message && <p>{row.message}</p>}</>,
      ] }))} />
    {(page > 1 || filtered.length > pageSize) && <Pager page={page} hasNext={filtered.length > page * pageSize} onChange={setPage} />}
~~~~

**After**

~~~~jsx
          <ul>{Object.entries(row.changes).map(([key, change]) => <li key={key}>{inventoryColumns[key]} · {value(change.current)} → {value(change.proposed)}</li>)}</ul>
        </details> : '—',
        <><Badge>{statusLabel(row)}</Badge>{row.message && <p>{row.message}</p>}
          {row.applied && <p>{row.movementReference || 'Catalogue changes posted'}</p>}</>,
      ] }))} />
    {(page > 1 || filtered.length > pageSize) && <Pager page={page} hasNext={filtered.length > page * pageSize} onChange={setPage} />}
~~~~

### frontend/src/api.js

**Before**

~~~~js
    return data.counts && list(data.rows, row => row && count(row.row) && Object.hasOwn(previewLabels, row.status));
  }
  if (resource === '/products' && method === 'POST') return identifier(data.id) && (!data.movement || identifier(data.movement.id));
  const returnSource = row => row && identifier(row.id) && timestamp(row.effective_at) && typeof row.processed_by === 'string';
~~~~

**After**

~~~~js
    return data.counts && list(data.rows, row => row && count(row.row) && Object.hasOwn(previewLabels, row.status));
  }
  if (/^\/inventory-excel\/batches\/\d+\/(approve|reject|post)$/.test(resource)) {
    return identifier(data.batchId) && ['approved', 'rejected', 'committed'].includes(data.status);
  }
  if (resource === '/products' && method === 'POST') return identifier(data.id) && (!data.movement || identifier(data.movement.id));
  const returnSource = row => row && identifier(row.id) && timestamp(row.effective_at) && typeof row.processed_by === 'string';
~~~~

### frontend/test/inventory-excel.spec.js

**Before**

~~~~js
  expect(errors).toEqual([]);
});
~~~~

**After**

~~~~js
  expect(errors).toEqual([]);
});

test('Excel review keeps approval separate from confirmed posting', async ({ page }) => {
  let status = 'previewed';
  const data = { batchId: 25, name: 'stock-count.xlsx', counts: { quantity_decrease: 1 },
    createdAt: '2026-12-12 01:00:00', uploadedBy: 'admin', eligible: true,
    rows: [{ row: 2, sku: '0001', name: 'Plate', current: 4, quantity: 0, delta: -4, status: 'quantity_decrease' }] };
  const actions = [];
  await page.route('**/api/**', async route => {
    const { pathname } = new URL(route.request().url());
    const json = body => route.fulfill({ json: body });
    if (pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (pathname === '/api/inventory-excel/batches') return json({ batches: [{ id: 25, source_name: data.name, status,
      created_at: data.createdAt, uploadedBy: data.uploadedBy, counts: data.counts, sheet: 'Inventory by Location' }], hasNext: false });
    if (pathname === '/api/inventory-excel/batches/25') return json({ ...data, status, canManage: status !== 'committed',
      ...(status === 'committed' && { applied: { quantityAdjustments: 1, catalogueChanges: 0, movementReferences: ['ADJ-000007'] } }) });
    if (pathname.endsWith('/approve') || pathname.endsWith('/post')) {
      expect(route.request().postDataJSON()).toEqual({});
      const action = pathname.split('/').at(-1);
      actions.push(action);
      status = action === 'approve' ? 'approved' : 'committed';
      return json({ status, batchId: 25 });
    }
    throw new Error('Unexpected endpoint ' + pathname);
  });
  await page.goto(new URL('/import', origin).href);
  await page.getByRole('button', { name: 'View preview' }).click();
  await expect(page.getByRole('button', { name: 'Post Synchronization' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve Batch' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  expect(actions).toEqual([]);
  await page.getByRole('button', { name: 'Approve Batch' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve Batch' }).click();
  await page.getByRole('button', { name: 'Post Synchronization' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Post Synchronization' }).click();
  await expect(page.getByText('ADJ-000007')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Post Synchronization' })).toHaveCount(0);
  expect(actions).toEqual(['approve', 'post']);
});
~~~~

### New file backend/src/inventory-sync-posting.js

~~~~js
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { db, transaction } from './db.js';
import { readInventorySnapshot, recheckInventoryRows, syncCatalogueBody } from './inventory-sync.js';
import { catalogueProductInput, updateCatalogueProduct } from './catalogue.js';
import { lockStockProducts, writeMovement } from './movements.js';
import { HttpError } from './validation.js';

export const synchronizationScope = "kind='synchronization' AND user_id=?";
const updateBatch = 'UPDATE import_batches SET status=?,approved_by_user_id=?,approved_at=?,committed_at=?,payload=? WHERE id=?';
const updateRow = "UPDATE import_batch_rows SET validation_status='posted',posted_movement_line_id=? WHERE id=?";
const allowedStatuses = new Set(['quantity_increase', 'quantity_decrease', 'product_change', 'unchanged']);

function proposalDigest(payload, rows) {
  const source = [payload.workbookDigest, payload.sheet, payload.header, payload.mapping, payload.counts,
    rows.map(row => [row.id, row.product_id, row.location_id, row.raw_json])];
  return createHash('sha256').update(JSON.stringify(source, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b, 'en')))
      : value)).digest('hex');
}

export async function syncPostingAvailable() {
  try {
    await db.execute('EXPLAIN ' + updateBatch, ['previewed', null, null, null, '{}', 0]);
    await db.execute('EXPLAIN ' + updateRow, [null, 0]);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
  }
}

export function reviewEligible(rows) {
  const proposals = rows.filter(row => row.status !== 'unchanged');
  return proposals.length > 0 && rows.every(row => allowedStatuses.has(row.status) && row.input && row.productId) &&
    proposals.every(row => row.baseline === 'verified' && (row.delta == null ||
      (row.current != null && row.baselineVersion != null && row.delta !== 0)));
}

function catalogueUpdates(rows, snapshot) {
  const changesByProduct = new Map();
  for (const row of rows) {
    if (!Object.keys(row.changes).length) continue;
    const changes = changesByProduct.get(row.productId) ?? {};
    changesByProduct.set(row.productId, Object.assign(changes, row.changes));
  }
  const products = new Map(snapshot.products.map(product => [product.id, product]));
  return [...changesByProduct].sort(([left], [right]) => left - right).map(([id, changes]) => {
    const product = products.get(id);
    const body = syncCatalogueBody(product, changes, snapshot);
    const validated = catalogueProductInput(body, product);
    if (validated.specificationChanged && Number(product.tracked)) {
      throw new HttpError(400, 'Tracked material prevents this specification change.');
    }
    return [id, body];
  });
}

async function lockAdmin(connection, actor) {
  const [[admin]] = await connection.execute("SELECT id FROM users WHERE id=? AND active=TRUE AND role='admin' FOR SHARE", [actor]);
  if (!admin) throw new HttpError(403, 'Administrator access is required.');
}

async function audit(connection, actor, batch, action, details) {
  await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,after_json,occurred_at)
    VALUES (? ,?,'import_batch',?,?,UTC_TIMESTAMP())`, [actor, 'inventory_sync.' + action, String(batch), JSON.stringify(details)]);
}

async function revalidate(connection, rows) {
  if (!reviewEligible(rows)) {
    throw new HttpError(409, 'This batch has no eligible changes, has unresolved issues, or would initialize stock. Reconcile and stage a new preview.');
  }
  const ids = [...new Set(rows.map(row => row.productId))];
  let snapshot;
  let current;
  try {
    // Inventory and catalogue writers use the same product locks. Lock reference
    // tables before the first consistent read so lookup activity cannot race it.
    await lockStockProducts(connection, ids);
    await connection.query('SELECT id FROM categories ORDER BY id FOR SHARE');
    await connection.query('SELECT id FROM locations ORDER BY id FOR SHARE');
    snapshot = await readInventorySnapshot(connection, ids);
    current = recheckInventoryRows(rows, snapshot);
  } catch (error) {
    if (!(error instanceof HttpError) || error.status >= 500) throw error;
    throw new HttpError(409, 'The saved proposal no longer matches inventory. Export again and stage a refreshed preview.');
  }
  const unchangedReview = rows.every((saved, i) => {
    const row = current[i];
    return row.status === saved.status && row.productId === saved.productId && row.locationId === saved.locationId &&
      row.quantity === saved.quantity && row.current === saved.current && row.delta === saved.delta &&
      row.baselineVersion === saved.baselineVersion && isDeepStrictEqual(row.changes, saved.changes);
  });
  if (!unchangedReview) throw new HttpError(409, 'The saved proposal no longer matches inventory. Export again and stage a refreshed preview.');
  try { return catalogueUpdates(current, snapshot); }
  catch (error) {
    if (!(error instanceof HttpError) || error.status >= 500) throw error;
    throw new HttpError(409, 'The combined catalogue edits are invalid. ' + error.message);
  }
}

async function applyRows(connection, batch, actor, rows, updates) {
  for (const [id, body] of updates) await updateCatalogueProduct(connection, id, body);
  const adjustments = rows.filter(({ raw_json: row }) => row.delta != null)
    .sort((a, b) => a.product_id - b.product_id || a.location_id - b.location_id);
  const movementReferences = [];
  const movementLines = new Map();
  for (let offset = 0; offset < adjustments.length; offset += 100) {
    const chunk = adjustments.slice(offset, offset + 100);
    const input = { kind: 'adjustment', requestId: randomUUID(), reason: 'Approved Excel inventory synchronization',
      reference: 'Excel synchronization batch #' + batch, lines: chunk.map(({ raw_json: row }) => ({
        productId: row.productId, locationId: row.locationId, delta: row.delta,
        expectedQuantity: row.current, expectedVersion: row.baselineVersion,
      })) };
    const hash = createHash('sha256').update(JSON.stringify(['inventory_sync', batch, actor, input])).digest('hex');
    const movement = await writeMovement(connection, input, actor, hash, true);
    const [lines] = await connection.execute('SELECT id,product_id,location_id FROM stock_movement_lines WHERE movement_id=?', [movement.id]);
    for (const line of lines) movementLines.set(line.product_id + ':' + line.location_id, String(line.id));
    movementReferences.push(movement.reference);
  }
  for (const row of rows.filter(row => row.raw_json.status !== 'unchanged')) {
    const lineId = row.raw_json.delta == null ? null : movementLines.get(row.product_id + ':' + row.location_id);
    if (lineId === undefined) throw new HttpError(500, 'A posted stock line could not be linked to its Excel row.');
    await connection.execute(updateRow, [lineId, row.id]);
  }
  return { quantityAdjustments: adjustments.length, catalogueChanges: updates.length, movementReferences };
}

export async function transitionSyncBatch(id, actor, action, reason) {
  if (!await syncPostingAvailable()) throw new HttpError(503, 'Excel synchronization approval and posting await database permissions.');
  for (let attempt = 0; ; attempt++) {
    try {
      return await transaction(async connection => {
        await lockAdmin(connection, actor);
        const [[batch]] = await connection.execute(`SELECT status,payload,approved_by_user_id,approved_at
          FROM import_batches WHERE id=? AND ${synchronizationScope} FOR UPDATE`, [id, actor]);
        if (!batch) throw new HttpError(404, 'Staged preview was not found.');
        if (action === 'post' && batch.status === 'committed') {
          return { batchId: id, status: 'committed', ...batch.payload.applied, replayed: true };
        }
        const permitted = action === 'approve' ? ['previewed'] : action === 'post' ? ['approved'] : ['previewed', 'approved'];
        if (!permitted.includes(batch.status)) throw new HttpError(409, 'This batch cannot transition from its current status.');
        const payload = { ...batch.payload };
        const date = new Date();
        if (action === 'reject') {
          payload.rejection = { actor, reason, at: date.toISOString() };
          await connection.execute(updateBatch, ['rejected', batch.approved_by_user_id, batch.approved_at, null, JSON.stringify(payload), id]);
          await audit(connection, actor, id, 'rejected', payload.rejection);
          return { batchId: id, status: 'rejected' };
        }
        const [rows] = await connection.execute(`SELECT id,product_id,location_id,raw_json FROM import_batch_rows
          WHERE batch_id=? ORDER BY source_row_number FOR UPDATE`, [id]);
        const digest = proposalDigest(payload, rows);
        if (action === 'post') {
          const [[approval]] = await connection.execute(`SELECT actor_user_id,after_json FROM audit_events
            WHERE entity_type='import_batch' AND entity_id=? AND action='inventory_sync.approved' ORDER BY id DESC LIMIT 1 FOR SHARE`, [String(id)]);
          if (approval?.actor_user_id !== batch.approved_by_user_id || approval?.after_json?.proposalDigest !== digest) {
            throw new HttpError(409, 'The approved source record has changed. Stage and approve a refreshed preview.');
          }
        }
        const updates = await revalidate(connection, rows.map(row => row.raw_json));
        if (action === 'approve') {
          await connection.execute(updateBatch, ['approved', actor, date, null, JSON.stringify(payload), id]);
          await audit(connection, actor, id, 'approved', { rows: rows.length, proposalDigest: digest });
          return { batchId: id, status: 'approved' };
        }
        payload.applied = await applyRows(connection, id, actor, rows, updates);
        await connection.execute(updateBatch, ['committed', batch.approved_by_user_id, batch.approved_at, date, JSON.stringify(payload), id]);
        await audit(connection, actor, id, 'committed', payload.applied);
        return { batchId: id, status: 'committed', ...payload.applied, replayed: false };
      });
    } catch (error) {
      if (attempt < 2 && ['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) continue;
      if (action === 'post' && (error.status === 409 || !error.status)) {
        const message = error.status === 409 ? error.message : 'Posting failed and was rolled back.';
        await transaction(async connection => {
          const [[batch]] = await connection.execute(`SELECT id FROM import_batches WHERE id=? AND status='approved'
            AND ${synchronizationScope} FOR SHARE`, [id, actor]);
          if (batch) await audit(connection, actor, id, 'post_failed', { message });
        }).catch(failure => console.error('Excel synchronization failure audit:', failure.code || failure.name));
      }
      throw error;
    }
  }
}
~~~~
