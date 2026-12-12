# JAVAPRO Stage 4.5.1–4.5.3 development report

## Completion status

- **4.5.1, Material Issue Tracking.** The existing atomic issue-unit creation was preserved and reverified. Ordinary issues remain quantity-based. Tracked issues retain numbered pieces and immutable specification snapshots. The disposable test also covered rollback on failure to write an issue unit.
- **4.5.2–4.5.3, Material Returns.** The existing menu route now offers searchable original Stock Out transactions, issue quantities and allowances, saved piece specifications and eligibility, an active destination, confirmation, and posted history. A single return can include unused bulk quantities and unused tracked pieces. Posting is administrator-only and checks the live account's scoped database privileges before accepting writes.
- Existing Dashboard, Main Inventory, Product Master, inventory posting forms, and navigation were preserved. After a return, the page reloads eligibility and history. The other inventory views read the committed ledger when opened. Dashboard Returned Products continues to count distinct products from posted return records.

## Transaction integrity and corrections

Returns reuse the shared movement writer, automatic references, stock balance versions, and movement audit. The return service locks source rows and the affected products before reading allowances. Each selected piece restores one unit. Bulk quantities cannot exceed the remaining original issued quantity. The destination balance is checked against the reviewed version and quantity. One transaction writes the movement, return record and detail lines, updates piece status, and records the audit. Duplicate requests replay the same committed return. A request ID submitted with changed contents is rejected.

Isolated testing identified a MySQL signed quantity expression returned as a decimal string. The service now normalizes issued and returned counts before comparing them with the number of tracked pieces and before sending the response. This keeps a complete tracked issue eligible and avoids type mismatches in the browser.

## Verification

| Command or check | Result |
| --- | --- |
| `npm.cmd test` | 33 passed, 2 opt-in suites skipped in the default run. |
| `node scripts/test-product-stock-mysql.mjs` with the installed MySQL 26.10 executable set in `JAVAPRO_MYSQLD` | 2 passed with scoped grants in disposable MySQL. Verified bulk and individual returns, repeated returns, mixed posting, authorization, invalid references and locations, duplicate piece and request rejection, concurrent returns, stale destination versions, audit records, forced rollback, and ledger reconciliation. |
| `npm.cmd run test:e2e -- --workers=2` | 20 frontend unit cases and 20 browser cases passed at desktop, tablet, and mobile widths. Thirteen credential- or viewport-dependent browser cases were skipped. Playwright used a dedicated loopback static server with isolated API fixtures and verified confirmation, cancellation, retry, history refresh, and returned-piece state. |
| `npm.cmd run lint` and `npm.cmd run build` | Passed. No separate type-check command is configured. |
| `npm.cmd run db:check` | All 21 live MySQL table definitions verified. |
| `git -c core.safecrlf=false diff --check` | Passed. |

A read-only live route check used a test identity for the session lookup and the real company database for all data and privilege reads. It confirmed that posting privileges are available and the empty lists and KPI are accurate. The running local server also returned the expected authentication rejection for an anonymous request to the new route. No private credentials were used for live browser sign-in.

## Database reconciliation and limits

The 17 inspected live tables and all 21 schema definitions matched their starting snapshots. The database has 366 products, one opening movement, and 348 stock balances. All 348 balances reconciled to the movement ledger, with zero mismatches and zero orphaned ledger pairs. The raw balance sum was 12,632 across units. There are no live Stock Out or Material Return records, so authenticated writes ran only on disposable MySQL.

The three column-scoped grants applied in Workbench were verified with read-only `EXPLAIN` statements. No further SQL or grants are required for this stage. No live data, schema, or grants were changed by the implementation or tests.

The return form accepts full unused material only. A bulk return may use part of the original issued quantity. Individually tracked material can only be returned as complete pieces. A tracked source with missing or inconsistent issue-unit records remains unavailable for review. Each posting accepts up to 100 source lines and 1,000 individually tracked pieces at one destination. Partial reusable returns, unusable returns, remnant creation, and reversals stay gated. Stage 4.5.4 was not started. No Git commit or push was made.

## Exact files

- `backend/src/movements.js`
- `backend/src/server.js`
- `backend/test/product-stock.mysql.test.js`
- `scripts/test-product-stock-mysql.mjs`
- `frontend/src/App.jsx`
- `frontend/src/api.js`
- `frontend/src/ui.jsx`
- `backend/src/material-returns.js` (new)
- `frontend/src/MaterialReturns.jsx` (new)
- `frontend/test/material-returns.spec.js` (new)
- `docs/stage-4-5-material-returns-report.md` (this report)

## Exact code changes

The before blocks use the pre-task working files and include existing uncommitted work where it appeared as context.

### backend/src/movements.js

**Before**

~~~~js
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment'];
const referencePrefixes = { opening: 'IN', in: 'IN', out: 'OUT', transfer: 'TRF', adjustment: 'ADJ' };
const singaporeDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
export const adjustmentReasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
  'Warehouse material disposal', 'Other inventory correction'];

function balanceVersion(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new HttpError(400, 'Refresh the balances before reviewing this transaction.');
~~~~

**After**

~~~~js
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment', 'return'];
const referencePrefixes = { opening: 'IN', in: 'IN', out: 'OUT', transfer: 'TRF', adjustment: 'ADJ', return: 'RET' };
const singaporeDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
export const adjustmentReasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
  'Warehouse material disposal', 'Other inventory correction'];

export function balanceVersion(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new HttpError(400, 'Refresh the balances before reviewing this transaction.');
~~~~

**Before**

~~~~js
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const delta = integer(line.delta, 'Quantity change', { min: -2147483648, max: maxMovementQuantity });
    if ((kind === 'opening' && delta < 0) || (kind === 'in' && delta <= 0) ||
        (kind === 'out' && delta >= 0) || (['transfer', 'adjustment'].includes(kind) && delta === 0)) {
      throw new HttpError(400, 'The quantity change does not match the movement type.');
~~~~

**After**

~~~~js
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const delta = integer(line.delta, 'Quantity change', { min: -2147483648, max: maxMovementQuantity });
    if ((kind === 'opening' && delta < 0) || (['in', 'return'].includes(kind) && delta <= 0) ||
        (kind === 'out' && delta >= 0) || (['transfer', 'adjustment'].includes(kind) && delta === 0)) {
      throw new HttpError(400, 'The quantity change does not match the movement type.');
~~~~

**Before**

~~~~js
}

export async function writeMovement(connection, input, userId, requestHash, interactive = false) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Invalid movement request.');
~~~~

**After**

~~~~js
}

export async function lockStockProducts(connection, productIds) {
  for (const productId of [...new Set(productIds)].sort((a, b) => a - b)) {
    const [[product]] = await connection.execute('SELECT id FROM products WHERE id=? FOR UPDATE', [productId]);
    if (!product) throw new HttpError(400, 'The selected product does not exist.');
  }
}

export async function writeMovement(connection, input, userId, requestHash, interactive = false) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Invalid movement request.');
~~~~

**Before**

~~~~js
  // Serialize all stock writers for each product before checking a reviewed
  // total. Sorted product IDs retain a consistent lock order for multi-line posts.
  for (const productId of new Set(linesToApply.map(line => line.productId))) {
    const [[product]] = await connection.execute('SELECT id FROM products WHERE id=? FOR UPDATE', [productId]);
    if (!product) throw new HttpError(400, 'The selected product does not exist.');
  }
  const transactionCode = await allocateReference(connection, input.kind);
  const [result] = await connection.execute(
~~~~

**After**

~~~~js
  // Serialize all stock writers for each product before checking a reviewed
  // total. Sorted product IDs retain a consistent lock order for multi-line posts.
  await lockStockProducts(connection, linesToApply.map(line => line.productId));
  const transactionCode = await allocateReference(connection, input.kind);
  const [result] = await connection.execute(
~~~~

### backend/src/server.js

**Before**

~~~~js
import { inventoryReadRouter } from './inventory-read.js';
import { inventoryWriteRouter } from './inventory-write.js';

const app = express();
~~~~

**After**

~~~~js
import { inventoryReadRouter } from './inventory-read.js';
import { inventoryWriteRouter } from './inventory-write.js';
import { materialReturnsRouter } from './material-returns.js';

const app = express();
~~~~

**Before**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

**After**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

### backend/test/product-stock.mysql.test.js

**Before**

~~~~js
import { inventoryReadRouter } from '../src/inventory-read.js';
import { inventoryWriteRouter } from '../src/inventory-write.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**After**

~~~~js
import { inventoryReadRouter } from '../src/inventory-read.js';
import { inventoryWriteRouter } from '../src/inventory-write.js';
import { materialReturnsRouter } from '../src/material-returns.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**Before**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**After**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**Before**

~~~~js
    assert.equal(overview.returnedProducts, 1);
    assert.deepEqual(overview.recentMovements.slice(0, 4).map(item => item.kind), ['in', 'in', 'transfer', 'reversal']);
  });
~~~~

**After**

~~~~js
    assert.equal(overview.returnedProducts, 1);
    assert.deepEqual(overview.recentMovements.slice(0, 4).map(item => item.kind), ['in', 'in', 'transfer', 'reversal']);

    await t.test('full unused returns reconcile bulk allowances, tracked pieces and destination stock', async () => {
      const bulk = await send('/products', { ...product, sku: 'RETURN-BULK', stockUnit: 'pieces', quantity: 12, requestId: randomUUID() }).then(r => r.json());
      const trackedProduct = await send('/products', { ...product, sku: 'RETURN-TRACKED', remnantTracking: true, materialGrade: 'A36',
        length_mm: '1200.125', width_mm: '100', thickness_mm: '3', quantity: 4, requestId: randomUUID() }).then(r => r.json());
      const out = await send('/movements', { kind: 'out', requestId: randomUUID(), reason: 'Assembly project return test',
        lines: [{ productId: bulk.id, locationId: location.insertId, quantity: 8 },
          { productId: trackedProduct.id, locationId: location.insertId, quantity: 3 }] });
      assert.equal(out.status, 201);
      const issue = await out.json();
      const path = '/material-returns/sources/' + issue.id;
      assert.equal((await get('/material-returns')).canPost, true);
      assert.equal((await get('/material-returns/sources?q=Assembly+project')).sources[0].id, issue.id);
      const { lines } = await get(path);
      const bulkLine = lines.find(x => x.product_id === bulk.id);
      const trackedLine = lines.find(x => x.product_id === trackedProduct.id);
      assert.equal(bulkLine.tracked, false);
      assert.equal(bulkLine.remaining, 8);
      assert.deepEqual(trackedLine.pieces.map(piece => piece.number), [1, 2, 3]);
      assert.equal(trackedLine.pieces[0].specification.length_mm, '1200.125');
      const [first, second, third] = trackedLine.pieces.map(piece => piece.id);
      const bulkItem = (quantity, expectedQuantity = 0, expectedVersion = '0') => ({ sourceLineId: bulkLine.id, quantity, expectedQuantity, expectedVersion });
      const pieceItem = (pieceIds, expectedQuantity = 0, expectedVersion = '0') => ({ sourceLineId: trackedLine.id, pieceIds, expectedQuantity, expectedVersion });
      const make = (items, overrides = {}) => ({ requestId: randomUUID(), reason: 'Unused after assembly', remarks: 'Inspected',
        destinationId: newRack.insertId, lines: items, ...overrides });
      assert.equal((await send(path, make([bulkItem(1)]), '')).status, 401);
      assert.equal((await send(path, make([bulkItem(1)]), staff)).status, 403);
      assert.equal((await send('/material-returns/sources/' + adjustmentId, make([bulkItem(1)]))).status, 404);
      assert.equal((await send(path, make([bulkItem(1)], { destinationId: inactive.insertId }))).status, 400);
      assert.equal((await send(path, make([bulkItem(1.5)]))).status, 400);
      assert.equal((await send(path, make([bulkItem(1)], { disposition: 'remnant' }))).status, 400);
      assert.equal((await send(path, make([bulkItem(9)]))).status, 409);
      assert.equal((await send(path, make([pieceItem([first, first])]))).status, 400);
      assert.equal((await send(path, make([pieceItem([String(first) + '1'])]))).status, 409);
      assert.equal((await send(path, make([{ ...bulkItem(1), sourceLineId: trackedLine.id }]))).status, 400);
      assert.equal((await send(path, make([{ ...bulkItem(1), sourceLineId: '999999999' }]))).status, 400);
      const initial = make([bulkItem(3), pieceItem([first])]);
      const initialResponses = await Promise.all([send(path, initial), send(path, initial)]);
      assert.deepEqual(initialResponses.map(response => response.status).sort(), [200, 201]);
      const receipt = await initialResponses[0].json();
      assert.deepEqual(await initialResponses[1].json().then(row => [row.id, row.reference]), [receipt.id, receipt.reference]);
      assert.match(receipt.reference, /^RET-\d+$/);
      assert.equal((await send(path, { ...initial, reason: 'Modified replay' })).status, 409);
      assert.equal((await send(path, make([pieceItem([first], 1, '1')]))).status, 409);
      assert.equal((await send(path, make([bulkItem(1, 3, '0')]))).status, 409);

      const concurrent = await Promise.all([send(path, make([bulkItem(5, 3, '1')])), send(path, make([bulkItem(5, 3, '1')]))]);
      assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
      const beforeFailure = await ledgerCounts();
      const beforeDetail = await get(path);
      const beforeHistory = await get('/material-returns');
      assert.equal((await send(path, make([pieceItem([second], 1, '1')], { reason: 'Test return rollback' }))).status, 500);
      assert.deepEqual(await ledgerCounts(), beforeFailure);
      assert.deepEqual(await get(path), beforeDetail);
      assert.deepEqual(await get('/material-returns'), beforeHistory);

      const individual = await Promise.all([send(path, make([pieceItem([second, third], 1, '1')])),
        send(path, make([pieceItem([second], 1, '1')]))]);
      assert.deepEqual(individual.map(response => response.status).sort(), [201, 409]);
      const remaining = (await get(path)).lines.find(line => line.id === trackedLine.id);
      if (remaining.remaining) assert.equal((await send(path, make([pieceItem([third], 2, '2')]))).status, 201);
      const final = await get(path);
      assert.deepEqual(final.lines.map(line => [line.issued, line.returned, line.remaining]), [[8, 8, 0], [3, 3, 0]]);
      assert.ok(final.lines[1].pieces.every(piece => piece.status === 'returned_full'));
      assert.equal(final.lines[1].pieces[0].specification.length_mm, '1200.125');
      const history = await get('/material-returns');
      assert.ok(history.returns.some(row => row.reference === receipt.reference && row.lines.length === 2));
      assert.ok((await get('/movements?productId=' + trackedProduct.id)).movements.some(row => row.kind === 'return'));
      assert.equal((await get('/dashboard')).returnedProducts, 3);
      const [ledgerRows] = await db.execute(`SELECT b.product_id,b.quantity,SUM(l.quantity_delta) AS net
        FROM stock_balances b JOIN stock_movement_lines l USING(product_id,location_id)
        WHERE b.location_id=? AND b.product_id IN (?,?) GROUP BY b.product_id,b.quantity ORDER BY b.product_id`,
      [newRack.insertId, bulk.id, trackedProduct.id]);
      assert.deepEqual(ledgerRows.map(row => [row.quantity, Number(row.net)]), [[8, 8], [3, 3]]);
      const [[audit]] = await db.execute("SELECT COUNT(*) AS total FROM audit_events WHERE action='material_return.posted' AND entity_id=?", [receipt.id]);
      assert.equal(Number(audit.total), 1);
    });
  });
~~~~

### scripts/test-product-stock-mysql.mjs

**Before**

~~~~mjs
  stock_movement_lines: 'INSERT (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after)',
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
  material_returns: 'INSERT',
  material_issue_units: 'INSERT (source_movement_line_id,piece_number,specification_json)',
  material_return_lines: 'INSERT',
  remnants: 'INSERT',
};
~~~~

**After**

~~~~mjs
  stock_movement_lines: 'INSERT (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after)',
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
  material_returns: 'INSERT (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,purpose,effective_at)',
  material_issue_units: 'INSERT (source_movement_line_id,piece_number,specification_json), UPDATE (unit_status)',
  material_return_lines: 'INSERT (return_id,source_movement_line_id,issued_unit_id,destination_location_id,quantity,disposition)',
  remnants: 'INSERT',
};
~~~~

**Before**

~~~~mjs
      END IF;
    END`);
}

~~~~

**After**

~~~~mjs
      END IF;
    END`);
  await root.query(`CREATE TRIGGER product_stock_test_return_failure BEFORE UPDATE ON material_issue_units FOR EACH ROW
    BEGIN
      IF NEW.unit_status='returned_full' AND EXISTS(SELECT 1 FROM material_return_lines x
        JOIN material_returns r ON r.id=x.return_id WHERE x.issued_unit_id=NEW.id AND r.purpose='Test return rollback') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only return status write failure';
      END IF;
    END`);
}

~~~~

### frontend/src/App.jsx

**Before**

~~~~jsx
import { AccountProfile } from './AccountProfile.jsx';
import { PendingWorkflow } from './PendingWorkflow.jsx';
import { Posting } from './posting.jsx';
import IconBell from '@tabler/icons-react/icons/IconBell';
~~~~

**After**

~~~~jsx
import { AccountProfile } from './AccountProfile.jsx';
import { PendingWorkflow } from './PendingWorkflow.jsx';
import { MaterialReturns } from './MaterialReturns.jsx';
import { Posting } from './posting.jsx';
import IconBell from '@tabler/icons-react/icons/IconBell';
~~~~

**Before**

~~~~jsx
}

const returnConditions = [['unused', 'Full unused material'], ['remnant', 'Partially used reusable material'], ['unusable', 'Damaged or unusable material']];

function StockIn({ admin }) {
  const [params] = useSearchParams();
~~~~

**After**

~~~~jsx
}

function StockIn({ admin }) {
  const [params] = useSearchParams();
~~~~

**Before**

~~~~jsx
      <Route path="/stock-in" element={<StockIn admin={admin} />} />
      <Route path="/stock-out" element={<StockOut admin={admin} />} />
      <Route path="/returns" element={<PendingWorkflow title="Material Returns" action="New Material Return"
        detail="Unused material returns to full stock. Reusable offcuts go to remnant inventory. Unusable returns require a disposal reason and are recorded against the original Stock Out without a second stock deduction."
        fields={[['Source Stock Out Reference No.'], ['Return Condition','select','',returnConditions], ['Quantity to Return','number'], ['Disposal Reason']]} />} />
      <Route path="/remnants" element={<PendingWorkflow title="Remnant Inventory" action="Release remnant" />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
~~~~

**After**

~~~~jsx
      <Route path="/stock-in" element={<StockIn admin={admin} />} />
      <Route path="/stock-out" element={<StockOut admin={admin} />} />
      <Route path="/returns" element={<MaterialReturns admin={admin} />} />
      <Route path="/remnants" element={<PendingWorkflow title="Remnant Inventory" action="Release remnant" />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
~~~~

### frontend/src/api.js

**Before**

~~~~js
  const [resource, query = ''] = path.split('?');
  if (resource === '/products' && method === 'POST') return identifier(data.id) && (!data.movement || identifier(data.movement.id));
  if (method === 'POST' && /^\/(?:products\/\d+\/)?movements$/.test(resource)) return identifier(data.id);
  if (method !== 'GET') return true;
~~~~

**After**

~~~~js
  const [resource, query = ''] = path.split('?');
  if (resource === '/products' && method === 'POST') return identifier(data.id) && (!data.movement || identifier(data.movement.id));
  const returnSource = row => row && identifier(row.id) && timestamp(row.effective_at) && typeof row.processed_by === 'string';
  if (/^\/material-returns\/sources\/\d+$/.test(resource)) {
    if (method === 'POST') return identifier(data.id) && typeof data.reference === 'string';
    return returnSource(data.source) && list(data.balances, row => row && identifier(row.product_id) && identifier(row.location_id) &&
      count(row.quantity) && typeof row.version === 'string' && unsigned(row.version)) &&
      list(data.lines, row => product(row) && identifier(row.product_id) && counts(row, ['issued', 'returned', 'remaining']) &&
        typeof row.eligible === 'boolean' && typeof row.tracked === 'boolean' && list(row.pieces, piece =>
        piece && identifier(piece.id) && count(piece.number) && typeof piece.status === 'string'));
  }
  if (resource === '/material-returns/sources') return typeof data.hasNext === 'boolean' && list(data.sources, returnSource);
  if (resource === '/material-returns') return typeof data.hasNext === 'boolean' && typeof data.canPost === 'boolean' &&
    list(data.returns, row => returnSource(row) && typeof row.reference === 'string' &&
      list(row.lines, line => line && unsigned(line.quantity)));
  if (method === 'POST' && /^\/(?:products\/\d+\/)?movements$/.test(resource)) return identifier(data.id);
  if (method !== 'GET') return true;
~~~~

### frontend/src/ui.jsx

**Before**

~~~~jsx
  out: 'Stock Out',
  reversal: 'Reversal',
  transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment',
~~~~

**After**

~~~~jsx
  out: 'Stock Out',
  reversal: 'Reversal',
  return: 'Material Return',
  transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment',
~~~~

### New file backend/src/material-returns.js

~~~~js
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { balanceVersion, lockStockProducts, maxMovementQuantity, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, requestFields } from './validation.js';
import { productUnits } from '../../shared/product-validation.js';

const pageSize = 20;
const maxPieces = 1000;
const maxBalance = 4294967295;
const returnHeader = 'INSERT INTO material_returns (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,purpose,effective_at) ' +
  'VALUES (?,?,?,?,?,(SELECT effective_at FROM stock_movements WHERE id=?))';
const returnLines = 'INSERT INTO material_return_lines (return_id,source_movement_line_id,issued_unit_id,destination_location_id,quantity,disposition) VALUES ';
const markPieces = "UPDATE material_issue_units SET unit_status='returned_full' WHERE unit_status='issued' AND id IN ";
const placeholders = values => values.map(() => '?').join(',');
const asPage = value => integer(value ?? 1, 'Page', { max: 100000 });

function recordId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new HttpError(400, 'Select a valid transaction, issue line, or piece.');
  }
  return value;
}

function returnInput(sourceId, body) {
  requestFields(body, ['requestId', 'destinationId', 'reason', 'remarks', 'lines']);
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) {
    throw new HttpError(400, 'Select between 1 and 100 issued lines.');
  }
  const seen = new Set();
  const pieces = new Set();
  const lines = body.lines.map(line => {
    requestFields(line, ['sourceLineId', 'quantity', 'pieceIds', 'expectedQuantity', 'expectedVersion']);
    const sourceLineId = recordId(line.sourceLineId);
    const base = { sourceLineId,
      expectedQuantity: integer(line.expectedQuantity, 'Stock Before', { min: 0, max: maxBalance }),
      expectedVersion: balanceVersion(line.expectedVersion) };
    if (seen.has(sourceLineId)) throw new HttpError(400, 'Select each issue line only once.');
    seen.add(sourceLineId);
    if (!Object.hasOwn(line, 'pieceIds')) return { ...base, quantity: integer(line.quantity, 'Quantity to return', { max: maxMovementQuantity }) };
    if (Object.hasOwn(line, 'quantity') || !Array.isArray(line.pieceIds) || !line.pieceIds.length || line.pieceIds.length > maxPieces) {
      throw new HttpError(400, 'Select eligible pieces or enter a bulk quantity.');
    }
    const pieceIds = line.pieceIds.map(recordId).sort();
    for (const id of pieceIds) {
      if (pieces.has(id)) throw new HttpError(400, 'Select each issued piece only once.');
      pieces.add(id);
    }
    if (pieces.size > maxPieces) throw new HttpError(400, 'Return at most 1,000 individual pieces per posting.');
    return { ...base, pieceIds };
  }).sort((a, b) => a.sourceLineId.localeCompare(b.sourceLineId));
  return { sourceId: recordId(sourceId), requestId: movementRequestId(body.requestId),
    destinationId: integer(body.destinationId, 'Destination location', { max: maxBalance }),
    reason: field(body.reason, 'Return reason', 500), remarks: field(body.remarks, 'Remarks', 500, { optional: true }), lines };
}

const sourceColumns = `m.id,COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,m.effective_at,
  m.reason,m.customer_reference,m.external_reference,COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by`;
const sourceEligible = "m.kind='out' AND m.reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM stock_movements rev WHERE rev.reversal_of=m.id)";
const sourceLineQuery = `SELECT l.id,l.product_id,-l.quantity_delta AS issued,p.sku,p.name,p.stock_unit,p.active,p.remnant_tracking_enabled,
  (SELECT COALESCE(SUM(r.quantity),0) FROM material_return_lines r WHERE r.source_movement_line_id=l.id) AS returned
  FROM stock_movement_lines l JOIN products p ON p.id=l.product_id
  WHERE l.movement_id=? AND l.quantity_delta<0 ORDER BY l.id`;

async function sourceLines(reader, sourceId, includeSpecifications) {
  const [lines] = await reader.execute(sourceLineQuery, [sourceId]);
  const [pieces] = await reader.execute(`SELECT u.id,u.source_movement_line_id,u.piece_number,u.unit_status${includeSpecifications ? ',u.specification_json' : ''}
    FROM material_issue_units u JOIN stock_movement_lines l ON l.id=u.source_movement_line_id
    WHERE l.movement_id=? ORDER BY l.id,u.piece_number`, [sourceId]);
  const grouped = new Map(lines.map(line => [String(line.id), []]));
  for (const piece of pieces) grouped.get(String(piece.source_movement_line_id))?.push({
    id: String(piece.id), number: piece.piece_number, status: piece.unit_status,
    ...(includeSpecifications && { specification: piece.specification_json }),
  });
  return lines.map(({ remnant_tracking_enabled, ...line }) => {
    const units = grouped.get(String(line.id));
    const tracked = units.length > 0 || Boolean(remnant_tracking_enabled);
    const issued = Number(line.issued);
    const returned = Number(line.returned);
    const remaining = Math.max(0, issued - returned);
    const eligible = Boolean(line.active) && productUnits.includes(line.stock_unit) &&
      (!tracked || (units.length === issued && units.filter(piece => piece.status === 'issued').length === remaining));
    return { ...line, id: String(line.id), tracked, eligible, issued, returned, remaining, pieces: units };
  });
}

async function returnAccess() {
  try {
    await db.execute('EXPLAIN ' + returnHeader, ['RET-PREVIEW', '0', '0', 0, '', '0']);
    await db.execute('EXPLAIN ' + returnLines + "(?,?,?,?,?,'unused')", ['0', '0', null, 0, 1]);
    await db.execute('EXPLAIN ' + markPieces + '(?)', ['0']);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
  }
}

async function replay(reader, requestId, hash) {
  const [[record]] = await reader.execute(`SELECT m.request_hash,r.id,r.reference_no AS reference
    FROM stock_movements m LEFT JOIN material_returns r ON r.posting_movement_id=m.id WHERE m.request_id=?`, [requestId]);
  if (!record) return null;
  if (!record.id || record.request_hash !== hash) throw new HttpError(409, 'This request ID belongs to a different posting.');
  return { id: String(record.id), reference: record.reference, replayed: true };
}

async function writeReturn(connection, input, actor, hash) {
  const [[source]] = await connection.execute("SELECT id FROM stock_movements WHERE id=? AND kind='out' AND reversal_of IS NULL FOR SHARE", [input.sourceId]);
  if (!source) throw new HttpError(404, 'An eligible original Stock Out was not found.');
  const [selected] = await connection.execute(`SELECT id,product_id FROM stock_movement_lines
    WHERE movement_id=? AND quantity_delta<0 AND id IN (${placeholders(input.lines)}) FOR SHARE`,
  [input.sourceId, ...input.lines.map(line => line.sourceLineId)]);
  if (selected.length !== input.lines.length) throw new HttpError(400, 'Select issue lines from the original Stock Out.');
  // Once the same product locks used by the ledger are held, the first consistent
  // read sees every committed return affecting these source lines.
  await lockStockProducts(connection, selected.map(line => line.product_id));
  const existing = await replay(connection, input.requestId, hash);
  if (existing) return existing;
  const [[reversed]] = await connection.execute('SELECT id FROM stock_movements WHERE reversal_of=? LIMIT 1', [input.sourceId]);
  if (reversed) throw new HttpError(409, 'A reversed Stock Out cannot be returned.');
  const issued = new Map((await sourceLines(connection, input.sourceId, false)).map(line => [line.id, line]));
  const restoration = new Map();
  const postedLines = [];
  for (const line of input.lines) {
    const original = issued.get(line.sourceLineId);
    if (!original?.eligible) throw new HttpError(409, 'This issue line is no longer eligible for return.');
    if (original.tracked !== Boolean(line.pieceIds)) throw new HttpError(400, 'Use the return method shown for each issue line.');
    const quantity = line.pieceIds?.length ?? line.quantity;
    if (quantity > original.remaining) throw new HttpError(409, 'Return quantity exceeds the remaining issued quantity.');
    if (line.pieceIds) {
      const eligible = new Set(original.pieces.filter(piece => piece.status === 'issued').map(piece => piece.id));
      if (!line.pieceIds.every(id => eligible.has(id))) throw new HttpError(409, 'An issued piece is no longer eligible for return.');
    }
    const stock = restoration.get(original.product_id) ?? { productId: original.product_id, locationId: input.destinationId,
      delta: 0, expectedQuantity: line.expectedQuantity, expectedVersion: line.expectedVersion };
    if (stock.expectedQuantity !== line.expectedQuantity || stock.expectedVersion !== line.expectedVersion) {
      throw new HttpError(400, 'Refresh destination stock and review the return again.');
    }
    stock.delta += quantity;
    restoration.set(original.product_id, stock);
    if (line.pieceIds) for (const pieceId of line.pieceIds) postedLines.push({ sourceLineId: line.sourceLineId, pieceId, quantity: 1 });
    else postedLines.push({ sourceLineId: line.sourceLineId, pieceId: null, quantity });
  }
  const movement = await writeMovement(connection, { kind: 'return', requestId: input.requestId,
    reason: input.reason, remarks: input.remarks, lines: [...restoration.values()] }, actor, hash, true);
  const [receipt] = await connection.execute(returnHeader, [movement.reference, input.sourceId, movement.id, actor, input.reason, movement.id]);
  const id = String(receipt.insertId);
  await connection.execute(returnLines + postedLines.map(() => "(?,?,?,?,?,'unused')").join(','),
    postedLines.flatMap(line => [id, line.sourceLineId, line.pieceId, input.destinationId, line.quantity]));
  const pieces = postedLines.flatMap(line => line.pieceId ? [line.pieceId] : []);
  if (pieces.length) {
    const [updated] = await connection.execute(markPieces + '(' + placeholders(pieces) + ')', pieces);
    if (updated.affectedRows !== pieces.length) throw new HttpError(409, 'An issued piece is no longer eligible for return.');
  }
  await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,after_json,occurred_at)
    VALUES (?,'material_return.posted','material_return',?,?,UTC_TIMESTAMP())`, [actor, id, JSON.stringify({
    sourceId: input.sourceId, postingMovementId: movement.id, reference: movement.reference, destinationId: input.destinationId, lines: postedLines,
  })]);
  return { id, reference: movement.reference, replayed: false };
}

async function postReturn(input, actor) {
  const hash = createHash('sha256').update(JSON.stringify(['material-return', actor, input])).digest('hex');
  const existing = await replay(db, input.requestId, hash);
  if (existing) return existing;
  for (let attempt = 0; ; attempt++) {
    try { return await transaction(connection => writeReturn(connection, input, actor, hash)); }
    catch (error) {
      if (attempt < 2 && ['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) continue;
      if (error.code === 'ER_DUP_ENTRY') {
        const replayed = await replay(db, input.requestId, hash);
        if (replayed) return replayed;
        throw new HttpError(409, 'This return conflicts with an existing record. Refresh the original Stock Out.');
      }
      throw error;
    }
  }
}

export function materialReturnsRouter() {
  const router = Router();
  router.get('/material-returns/sources', authenticate, async (req, res) => {
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const page = asPage(req.query.page);
    const [sources] = await db.execute(`SELECT ${sourceColumns} FROM stock_movements m JOIN users u ON u.id=m.user_id
      WHERE ${sourceEligible} AND (?='' OR LOCATE(?,CONCAT_WS(' ',m.transaction_code,m.reference,m.reason,m.customer_reference,m.external_reference,u.display_name,u.username))>0)
      ORDER BY m.id DESC LIMIT ? OFFSET ?`, [q, q, pageSize + 1, (page - 1) * pageSize]);
    res.json({ sources: sources.slice(0, pageSize), hasNext: sources.length > pageSize });
  });
  router.get('/material-returns/sources/:id', authenticate, async (req, res) => {
    const id = recordId(req.params.id);
    const [[source]] = await db.execute(`SELECT ${sourceColumns} FROM stock_movements m JOIN users u ON u.id=m.user_id
      WHERE m.id=? AND ${sourceEligible}`, [id]);
    if (!source) throw new HttpError(404, 'An eligible original Stock Out was not found.');
    const [balances] = await db.execute(`SELECT b.product_id,b.location_id,b.quantity,CAST(b.version AS CHAR) AS version
      FROM stock_balances b JOIN locations d ON d.id=b.location_id AND d.active=TRUE
      WHERE EXISTS(SELECT 1 FROM stock_movement_lines x WHERE x.movement_id=? AND x.product_id=b.product_id)`, [id]);
    res.json({ source, balances, lines: await sourceLines(db, id, true) });
  });
  router.get('/material-returns', authenticate, async (req, res) => {
    const page = asPage(req.query.page);
    const [rows] = await db.execute(`SELECT r.id,r.reference_no AS reference,r.effective_at,r.purpose,m.remarks,
      COALESCE(o.transaction_code,NULLIF(o.reference,'')) AS source_reference,COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by
      FROM material_returns r JOIN stock_movements m ON m.id=r.posting_movement_id JOIN stock_movements o ON o.id=r.source_stock_out_id
      JOIN users u ON u.id=r.processed_by_user_id ORDER BY r.id DESC LIMIT ? OFFSET ?`, [pageSize + 1, (page - 1) * pageSize]);
    const returns = rows.slice(0, pageSize).map(row => ({ ...row, lines: [] }));
    if (returns.length) {
      const [lines] = await db.execute(`SELECT r.return_id,p.sku,p.name,p.stock_unit,d.name AS location,r.disposition,
        SUM(r.quantity) AS quantity,COUNT(r.issued_unit_id) AS pieces
        FROM material_return_lines r JOIN locations d ON d.id=r.destination_location_id
        LEFT JOIN stock_movement_lines x ON x.id=r.source_movement_line_id LEFT JOIN products p ON p.id=x.product_id
        WHERE r.return_id IN (${placeholders(returns)})
        GROUP BY r.return_id,p.id,p.sku,p.name,p.stock_unit,d.id,d.name,r.disposition ORDER BY r.return_id,p.sku,d.name`,
      returns.map(row => row.id));
      const byId = new Map(returns.map(row => [String(row.id), row]));
      for (const line of lines) byId.get(String(line.return_id)).lines.push(line);
    }
    res.json({ returns, hasNext: rows.length > pageSize, canPost: req.user.role === 'admin' && await returnAccess() });
  });
  router.post('/material-returns/sources/:id', authenticate, admin, async (req, res) => {
    const input = returnInput(req.params.id, req.body);
    if (!await returnAccess()) throw new HttpError(503, 'Material Return posting is awaiting database permissions.');
    const result = await postReturn(input, req.user.id);
    res.status(result.replayed ? 200 : 201).json(result);
  });
  return router;
}
~~~~

### New file frontend/src/MaterialReturns.jsx

~~~~jsx
import { useRef, useState } from 'react';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Page, Pager, Table, displayDate, number, useConfirmation } from './ui.jsx';
import { dimensionKeys, dimensionLabel } from '../../shared/product-validation.js';

const sourcePath = '/material-returns/sources';
const emptyBalance = { quantity: 0, version: '0' };
const text = value => value || 'Not provided';
const status = value => value.replaceAll('_', ' ');

export function MaterialReturns({ admin }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [source, setSource] = useState(null);
  const sources = useData(sourcePath + '?' + new URLSearchParams({ q: search, page }));
  const history = useData('/material-returns?page=' + historyPage);
  const lookups = useData('/lookups');
  function refresh() {
    sources.retry();
    if (historyPage === 1) history.retry();
    else setHistoryPage(1);
  }
  return <Page title="Material Returns" detail="Return unused bulk stock or individually tracked pieces against an original Stock Out.">
    <section className="panel stack" aria-label="Original Stock Out">
      <label>Search original Stock Out<input type="search" placeholder="Reference, customer, reason, or processed by"
        maxLength={120} value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
      <Data state={sources}>{data => <>
        <Table label="Original Stock Out transactions" columns={['Reference No.', 'Transaction Date', 'Customer', 'Purpose / Reason', 'Processed By', 'Actions']}
          empty="No eligible Stock Out transactions found." rows={data.sources.map(row => ({ key: row.id, cells: [
            row.reference || '#' + row.id, displayDate(row.effective_at), text(row.customer_reference), text(row.reason), row.processed_by,
            <button type="button" aria-pressed={source === String(row.id)} onClick={() => setSource(String(row.id))}>
              Select {row.reference || '#' + row.id}
            </button>,
          ] }))} />
        {(page > 1 || data.hasNext) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
      </>}</Data>
    </section>
    {source && <ReturnEditor key={source} sourceId={source} readiness={history} admin={admin} lookups={lookups} onPosted={refresh} />}
    <section className="panel spaced" aria-label="Material Return History">
      <h2>Material Return History</h2>
      <Data state={history}>{data => <>
        <Table label="Posted material returns" columns={['Reference No.', 'Original Stock Out', 'Transaction Date', 'Processed By', 'Return Reason', 'Remarks', 'Returned Stock']}
          empty="No material returns have been posted." rows={data.returns.map(row => ({ key: row.id, cells: [
            row.reference, text(row.source_reference), displayDate(row.effective_at), row.processed_by, text(row.purpose), text(row.remarks),
            <details><summary>View Details</summary><ul>{row.lines.map((line, index) => <li key={index}>
              {line.sku && line.sku + ' · '}{line.name || 'Material'} · {number(line.quantity)} {line.stock_unit} · {line.location}
              {line.disposition !== 'unused' && ' · ' + status(line.disposition)}
            </li>)}</ul></details>,
          ] }))} />
        {(historyPage > 1 || data.hasNext) && <Pager page={historyPage} hasNext={data.hasNext} onChange={setHistoryPage} />}
      </>}</Data>
    </section>
  </Page>;
}

function Pieces({ line, reference, selected, onChange, disabled }) {
  const [page, setPage] = useState(1);
  const pageSize = 25;
  return <fieldset className="stack">
    <legend>{line.sku} · Issued pieces</legend>
    {line.pieces.slice((page - 1) * pageSize, page * pageSize).map(piece => {
      const spec = piece.specification || {};
      const dimensions = dimensionKeys.flatMap(key => spec[key] != null
        ? [dimensionLabel(spec.material_form, key) + ' ' + spec[key] + ' mm'] : []);
      return <div key={piece.id}>
        <label className="catalogue-checkbox"><input type="checkbox" disabled={disabled || piece.status !== 'issued'}
          checked={selected.includes(piece.id) && piece.status === 'issued'}
          onChange={event => onChange(event.target.checked ? [...selected, piece.id] : selected.filter(id => id !== piece.id))} />
          {reference} · Piece {piece.number} · {spec.sku || line.sku} · {spec.name || line.name} · {piece.status === 'issued'
            ? line.eligible ? 'Eligible' : 'Unavailable' : status(piece.status)}
        </label>
        <small>{[spec.material_grade, spec.material_form && status(spec.material_form), ...dimensions].filter(Boolean).join(' · ')}</small>
      </div>;
    })}
    {!line.pieces.length && <p>No individual issue records are available for this line.</p>}
    {(page > 1 || line.pieces.length > pageSize) && <Pager page={page} hasNext={line.pieces.length > page * pageSize} onChange={setPage} />}
  </fieldset>;
}

function ReturnEditor({ sourceId, readiness, admin, lookups, onPosted }) {
  const state = useData(sourcePath + '/' + sourceId);
  const [bulk, setBulk] = useState({});
  const [pieces, setPieces] = useState({});
  const [destination, setDestination] = useState('');
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const retry = useRef(null);
  const confirmation = useConfirmation();
  const locations = lookups.data?.locations.filter(location => location.active) || [];
  const canPost = admin && readiness.data?.canPost === true;

  function review(event, data) {
    event.preventDefault();
    setError('');
    if (!canPost) return;
    const location = locations.find(item => String(item.id) === destination);
    if (!location || !reason.trim()) return setError('Select a destination and enter a return reason.');
    const lines = [];
    const summary = new Map();
    let pieceCount = 0;
    for (const line of data.lines) {
      const selected = pieces[line.id] ?? [];
      const count = bulk[line.id]?.trim() || '';
      if (!selected.length && !count) continue;
      if (!line.eligible || (line.tracked && selected.some(id => !line.pieces.some(piece => piece.id === id && piece.status === 'issued')))) {
        return setError('A selected line or piece is no longer eligible. Refresh and review the return.');
      }
      const quantity = line.tracked ? selected.length : Number(count);
      if ((!line.tracked && !/^\d+$/.test(count)) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > line.remaining || quantity > 2147483647) {
        return setError('Enter a positive whole quantity within the remaining allowance for ' + line.sku + '.');
      }
      pieceCount += selected.length;
      const balance = data.balances.find(row => row.product_id === line.product_id && row.location_id === location.id) || emptyBalance;
      const item = summary.get(line.product_id) || { key: line.product_id, sku: line.sku, name: line.name, unit: line.stock_unit,
        before: balance.quantity, returned: 0 };
      item.returned += quantity;
      if (item.returned > 2147483647 || item.before + item.returned > 4294967295) return setError('The return exceeds the supported stock limit for ' + line.sku + '.');
      summary.set(line.product_id, item);
      lines.push({ sourceLineId: line.id, expectedQuantity: balance.quantity, expectedVersion: balance.version,
        ...(line.tracked ? { pieceIds: selected } : { quantity }) });
    }
    if (!lines.length) return setError('Enter a return quantity or select eligible issued pieces.');
    if (pieceCount > 1000 || lines.length > 100) return setError('Return at most 1,000 pieces or 100 issue lines per posting.');
    const body = { destinationId: location.id, reason: reason.trim(), remarks: remarks.trim(), lines };
    const signature = JSON.stringify(body);
    if (retry.current?.signature !== signature) retry.current = { signature, id: crypto.randomUUID() };
    confirmation.review({ title: 'Confirm Material Return', confirmLabel: 'Post Material Return', backLabel: 'Back to Edit',
      message: 'Confirm the unused stock being restored to ' + location.name + '.',
      children: <>
        <p>Original Stock Out {data.source.reference || '#' + sourceId} · {body.reason}</p>
        <Table label="Return balance preview" columns={['SKU', 'Product Name', 'Stock Before', 'Quantity to Return', 'Stock After', 'Stock Unit']}
          rows={[...summary.values()].map(item => ({ key: item.key, cells: [item.sku, item.name, number(item.before),
            number(item.returned), number(item.before + item.returned), item.unit] }))} />
        {body.remarks && <p>{body.remarks}</p>}
      </>,
    }, async () => {
      const receipt = await api(sourcePath + '/' + sourceId, { method: 'POST', body: { ...body, requestId: retry.current.id } });
      setResult(receipt);
      setBulk({});
      setPieces({});
      setReason('');
      setRemarks('');
      retry.current = null;
      state.retry();
      onPosted();
    });
  }

  return <section className="panel spaced stack" aria-label="Prepare Material Return">
    <div className="section-heading"><h2>Prepare Material Return</h2>
      <button type="button" onClick={() => { setError(''); state.retry(); }}>Refresh eligibility</button>
    </div>
    {!admin && <p>Only administrators can post material returns.</p>}
    {admin && readiness.data && !canPost && <Notice message="Material Return posting is awaiting database permissions." />}
    {lookups.error && <Data state={lookups} />}
    <Data state={state}>{data => <form className="stack" onSubmit={event => review(event, data)}>
      <p>{data.source.reference || '#' + sourceId} · {displayDate(data.source.effective_at)} · {data.source.processed_by}
        {data.source.external_reference && ' · External Reference No. ' + data.source.external_reference}</p>
      <Table label="Issued stock and return allowances" columns={['SKU', 'Product Name', 'Stock Unit', 'Quantity Issued', 'Previously Returned', 'Remaining', 'Quantity to Return']}
        rows={data.lines.map(line => ({ key: line.id, cells: [line.sku, line.name, line.stock_unit, number(line.issued),
          number(line.returned), number(line.remaining), !line.eligible ? 'Unavailable' : line.tracked
            ? number(pieces[line.id]?.length ?? 0) + ' pieces selected'
            : <input type="text" inputMode="numeric" maxLength={10} aria-label={'Quantity to return for ' + line.sku + ' issue line ' + line.id}
              disabled={!canPost || !line.remaining} value={bulk[line.id] ?? ''}
              onChange={event => setBulk({ ...bulk, [line.id]: event.target.value })} />,
        ] }))} />
      {data.lines.filter(line => line.tracked).map(line => <Pieces key={line.id} line={line} reference={data.source.reference || '#' + sourceId}
        selected={pieces[line.id] ?? []} disabled={!canPost || !line.eligible || !line.remaining}
        onChange={selection => setPieces({ ...pieces, [line.id]: selection })} />)}
      <fieldset disabled={!canPost} className="form-grid">
        <legend>Return details</legend>
        <label>Destination storage location<select aria-label="Destination storage location" required value={destination} onChange={event => setDestination(event.target.value)}>
          <option value="">Select location</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select></label>
        <label>Return reason<input required value={reason} maxLength={500} onChange={event => setReason(event.target.value)} /></label>
        <label className="full">Remarks (optional)<textarea value={remarks} maxLength={500} onChange={event => setRemarks(event.target.value)} /></label>
      </fieldset>
      <Notice error={error} />
      <div className="actions"><button type="submit" className="primary" disabled={!canPost || confirmation.busy}>Review return</button></div>
    </form>}</Data>
    {confirmation.dialog}
    {result && <Confirm title="Material Return Posted" message={'Return ' + result.reference + ' was recorded.'}
      backLabel="Close" confirmLabel="Done" onClose={() => setResult(null)} onConfirm={() => setResult(null)} />}
  </section>;
}
~~~~

### New file frontend/test/material-returns.spec.js

~~~~js
import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('bulk and tracked returns review quantities, preserve drafts and refresh history after posting', async ({ page }) => {
  const source = { id: '50', reference: 'OUT-000050', effective_at: '2026-12-12 01:00:00', processed_by: 'Test Clerk',
    customer_reference: 'Assembly customer', reason: 'Assembly project' };
  const bulk = { id: '51', product_id: 20, sku: 'BOLT', name: 'Hex bolt', stock_unit: 'pieces', issued: 4,
    returned: 0, remaining: 4, eligible: true, tracked: false, pieces: [] };
  const sheet = { id: '52', product_id: 21, sku: 'SHEET', name: 'Steel sheet', stock_unit: 'sheets', issued: 1,
    returned: 0, remaining: 1, eligible: true, tracked: true, pieces: [
      { id: '61', number: 1, status: 'issued', specification: { material_grade: 'A36', length_mm: '1200.125' } },
    ] };
  let posted = false;
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    switch (url.pathname) {
      case '/api/session': return route.fulfill({ json: { id: 1, name: 'Test Admin', role: 'admin' } });
      case '/api/lookups': return route.fulfill({ json: { categories: [], locations: [{ id: 3, name: 'Return Rack', active: 1 }] } });
      case '/api/material-returns/sources':
        return route.fulfill({ json: { hasNext: false, sources: ['Assembly', ''].includes(url.searchParams.get('q')) ? [source] : [] } });
      case '/api/material-returns/sources/50':
        if (request.method() === 'POST') {
          requests.push(request.postDataJSON());
          if (requests.length === 1) return route.fulfill({ status: 409, json: { error: 'Return could not be recorded.' } });
          posted = true;
          return route.fulfill({ status: 201, json: { id: '70', reference: 'RET-000070' } });
        }
        return route.fulfill({ json: { source, balances: [{ product_id: 20, location_id: 3, quantity: posted ? 7 : 5, version: posted ? '9' : '8' }],
          lines: posted ? [{ ...bulk, remaining: 2, returned: 2 },
            { ...sheet, remaining: 0, returned: 1, pieces: [{ ...sheet.pieces[0], status: 'returned_full' }] }] : [bulk, sheet] } });
      case '/api/material-returns':
        return route.fulfill({ json: { canPost: true, hasNext: false, returns: posted ? [{
          ...source, id: '70', reference: 'RET-000070', source_reference: source.reference, purpose: 'Unused stock',
          lines: [{ ...bulk, quantity: '2', location: 'Return Rack', disposition: 'unused' }],
        }] : [] } });
      default: throw new Error('Unexpected request ' + url.pathname);
    }
  });
  await page.goto(new URL('/returns', origin).href);
  await page.getByRole('searchbox', { name: 'Search original Stock Out' }).fill('Assembly');
  await page.getByRole('button', { name: 'Select OUT-000050' }).click();
  const quantity = page.getByRole('textbox', { name: 'Quantity to return for BOLT issue line 51' });
  await quantity.fill('5');
  await page.getByRole('combobox', { name: 'Destination storage location' }).selectOption('3');
  await page.getByRole('textbox', { name: 'Return reason' }).fill('Unused stock');
  await page.getByRole('button', { name: 'Review return' }).click();
  await expect(page.getByRole('alert')).toContainText('remaining allowance');
  await quantity.fill('2');
  await page.getByRole('checkbox', { name: /Piece 1.*Eligible/ }).check();
  await expect(page.getByText('A36 · Length 1200.125 mm')).toBeVisible();
  await page.getByRole('button', { name: 'Review return' }).click();
  const modal = page.getByRole('dialog', { name: 'Confirm Material Return' });
  await expect(modal.getByRole('row', { name: 'BOLT Hex bolt 5 2 7 pieces' })).toBeVisible();
  await modal.getByRole('button', { name: 'Back to Edit' }).click();
  await expect(quantity).toHaveValue('2');
  expect(requests).toHaveLength(0);
  await page.getByRole('button', { name: 'Review return' }).click();
  await modal.getByRole('button', { name: 'Post Material Return' }).click();
  await expect(modal.getByRole('alert')).toContainText('could not be recorded');
  await modal.getByRole('button', { name: 'Post Material Return' }).click();
  const success = page.getByRole('dialog', { name: 'Material Return Posted' });
  await expect(success).toContainText('RET-000070');
  await success.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('row', { name: /RET-000070.*OUT-000050/ })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Piece 1.*returned full/ })).toBeDisabled();
  await expect(page.getByRole('row', { name: /BOLT Hex bolt pieces 4 2 2/ })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[0].lines).toEqual([
    { sourceLineId: '51', expectedQuantity: 5, expectedVersion: '8', quantity: 2 },
    { sourceLineId: '52', expectedQuantity: 0, expectedVersion: '0', pieceIds: ['61'] },
  ]);
  expect(errors).toEqual([]);
});
~~~~
