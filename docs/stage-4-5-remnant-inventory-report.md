# JAVAPRO Stage 4.5.4–4.5.6 development report

## Completion

- **4.5.4 Partial reusable returns.** The existing Material Returns page supports one eligible issued piece per partial posting. The administrator reviews the original specification, remaining dimensions, active destination, reason, and optional remarks. Full unused and bulk returns still use their existing workflow.
- **4.5.5 Remnant creation and geometry.** Each successful partial return records a unique `REM-` reference, a return line with remnant disposition, immutable issued-piece lineage, geometry and a hash, an availability record, a creation event, and audit entries. These writes and the issued-piece status update are atomic. The shared movement engine records a `remnant_return` header without full-sized stock lines. Product and global movement history link to the created remnant.
- **4.5.6 Remnant Inventory.** The page is database-backed and read-only. It supports search, status and location filters, sorting, pagination, and detail views showing recorded geometry, original specifications, source references and events. Recorded geometry uses dimension labels and schematics marked as not to scale. The Dashboard counts actual available remnants in active locations for active products. Its existing cards and charts are preserved.

## Supported geometry and corrections

| Material | Remaining measurements | Inherited from issue |
| --- | --- | --- |
| Sheet, plate | Length and width of a measured rectangle in the original orientation | Grade, form and thickness |
| Round, flat and square bar | Remaining length | Grade, form and original cross-section |
| Round pipe, square and rectangular tube, angle bar | Remaining length | Grade, form, wall or section thickness, and original cross-sectional dimensions |

The shared validator rejects unsupported geometry fields, missing or nonpositive dimensions, precision beyond three decimal places, invalid hollow sections and angle thickness, excess dimensions, and records whose dimensions equal the original. Planar area is calculated from the measured rectangle and stored at the existing database precision. Linear remnants store their measured usable length. Reporting keeps these measures separate from full-sized stock.

The repository's prototype has measured bounds and verified area for irregular shapes. It contains no approved positional rectangle or circle cutout model. Irregular remnants and cutout rendering remain gated. A versioned cutout and containment contract requires approval before implementation. Bounds alone provide no basis for validating an irregular shape. Remnant issuance, disposal, child creation, deletion, geometry edits, unusable returns and reversals remain gated.

Global and product-specific history previously depended on full-sized movement lines for the product lookup. The history reader now includes remnant creation events and exposes the corresponding links, with no invented quantity changes. The immutable issue snapshot remains the display source for original material details after subsequent catalogue edits.

## Verification

| Check | Result |
| --- | --- |
| `npm.cmd test` | 35 passed. Two opt-in cases skipped by the default command. |
| `node scripts/test-product-stock-mysql.mjs` with `JAVAPRO_MYSQLD` set to the installed MySQL 26.10 executable | 3 passed on disposable MySQL with scoped permissions. Verified full-return regression, partial processing, duplicate and concurrent attempts, geometry and traceability, original specification preservation after a catalogue rename, stock invariance, history and Dashboard updates, and rollback after a forced creation-event failure. |
| `npm.cmd run test:e2e -- --workers=2` | 20 frontend unit cases and 23 browser cases passed across desktop, tablet and mobile. Thirteen viewport- or credential-dependent browser cases skipped. The browser suite used a dedicated loopback static server and isolated API fixtures. |
| `npm.cmd run lint`, `npm.cmd run build` | Passed. No standalone type-checking command is configured. |
| `npm.cmd run db:check` | Verified all 21 live MySQL schema definitions. |
| `git -c core.safecrlf=false diff --check` | Passed. |

Read-only route verification used a test identity for the session lookup and real MySQL reads. The live server also rejected an unauthenticated request to the new route. No live browser sign-in was needed for these checks.

## Live reconciliation and approval

All 17 inspected table fingerprints and all 21 schema definitions matched their starting snapshots. The company database contains 366 products, one opening movement, and 348 stock balances. Every balance reconciled to the movement ledger, with zero discrepancies and zero orphaned product/location pairs. There are no live Stock Out, return, or remnant records. All return and remnant writes were tested on disposable MySQL.

The three grants applied in Workbench were verified using read-only `EXPLAIN` checks for inserts into `remnants`, `remnant_geometries`, and `material_events`. The live permission check reports partial posting ready. No further SQL or database grants are required for the supported geometry. No schema changes, live data writes, opening imports, commits, or pushes were performed. Stage 4.5.7 was not started.

## Modified paths

- `backend/src/movements.js`
- `backend/src/material-returns.js`
- `backend/src/inventory-read.js`
- `backend/src/dashboard.js`
- `backend/src/server.js`
- `backend/test/product-stock.mysql.test.js`
- `scripts/test-product-stock-mysql.mjs`
- `frontend/src/App.jsx`
- `frontend/src/MaterialReturns.jsx`
- `frontend/src/MaterialPreview.jsx`
- `frontend/src/api.js`
- `frontend/src/ui.jsx`
- `frontend/src/overview.jsx`
- `backend/src/remnants.js` (new)
- `backend/test/remnant-geometry.test.js` (new)
- `frontend/src/RemnantInventory.jsx` (new)
- `frontend/test/remnants.spec.js` (new)
- `shared/remnant-geometry.js` (new)
- `docs/stage-4-5-remnant-inventory-report.md` (this report)

## Exact code changes

The before blocks show the pre-task working files, including pre-existing uncommitted work where it appears as context.

### backend/src/movements.js

**Before**

~~~~js
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment', 'return'];
const referencePrefixes = { opening: 'IN', in: 'IN', out: 'OUT', transfer: 'TRF', adjustment: 'ADJ', return: 'RET' };
const singaporeDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
export const adjustmentReasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
~~~~

**After**

~~~~js
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment', 'return', 'remnant_return'];
const referencePrefixes = { opening: 'IN', in: 'IN', out: 'OUT', transfer: 'TRF', adjustment: 'ADJ', return: 'RET', remnant_return: 'RET', remnant: 'REM' };
const singaporeDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
export const adjustmentReasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
~~~~

**Before**

~~~~js
}

async function allocateReference(connection, kind) {
  const prefix = referencePrefixes[kind];
  if (!prefix) throw new HttpError(400, 'Invalid movement type.');
  const key = 'stock_' + prefix.toLowerCase();
  await connection.execute(`INSERT INTO reference_sequences (sequence_key,next_value) VALUES (?,2)
    ON DUPLICATE KEY UPDATE next_value=next_value+1`, [key]);
~~~~

**After**

~~~~js
}

export async function allocateReference(connection, kind) {
  const prefix = referencePrefixes[kind];
  if (!prefix) throw new HttpError(400, 'Invalid movement type.');
  const key = kind === 'remnant' ? 'remnant' : 'stock_' + prefix.toLowerCase();
  await connection.execute(`INSERT INTO reference_sequences (sequence_key,next_value) VALUES (?,2)
    ON DUPLICATE KEY UPDATE next_value=next_value+1`, [key]);
~~~~

**Before**

~~~~js
function movementLines(kind, lines) {
  if (!ledgerKinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 100) {
    throw new HttpError(400, 'Add between 1 and 100 movement lines.');
~~~~

**After**

~~~~js
function movementLines(kind, lines) {
  if (!ledgerKinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
  if (kind === 'remnant_return') {
    if (!Array.isArray(lines) || lines.length !== 0) throw new HttpError(400, 'Remnant returns do not post full-sized stock.');
    return lines;
  }
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 100) {
    throw new HttpError(400, 'Add between 1 and 100 movement lines.');
~~~~

### backend/src/material-returns.js

**Before**

~~~~js
import { field, HttpError, integer, requestFields } from './validation.js';
import { productUnits } from '../../shared/product-validation.js';

const pageSize = 20;
~~~~

**After**

~~~~js
import { field, HttpError, integer, requestFields } from './validation.js';
import { productUnits } from '../../shared/product-validation.js';
import { remnantGeometry } from '../../shared/remnant-geometry.js';
import { canCreateRemnant, createRemnant } from './remnants.js';

const pageSize = 20;
~~~~

**Before**

~~~~js
  'VALUES (?,?,?,?,?,(SELECT effective_at FROM stock_movements WHERE id=?))';
const returnLines = 'INSERT INTO material_return_lines (return_id,source_movement_line_id,issued_unit_id,destination_location_id,quantity,disposition) VALUES ';
const markPieces = "UPDATE material_issue_units SET unit_status='returned_full' WHERE unit_status='issued' AND id IN ";
const placeholders = values => values.map(() => '?').join(',');
const asPage = value => integer(value ?? 1, 'Page', { max: 100000 });
~~~~

**After**

~~~~js
  'VALUES (?,?,?,?,?,(SELECT effective_at FROM stock_movements WHERE id=?))';
const returnLines = 'INSERT INTO material_return_lines (return_id,source_movement_line_id,issued_unit_id,destination_location_id,quantity,disposition) VALUES ';
const markPieces = "UPDATE material_issue_units SET unit_status=? WHERE unit_status='issued' AND id IN ";
const placeholders = values => values.map(() => '?').join(',');
const asPage = value => integer(value ?? 1, 'Page', { max: 100000 });
~~~~

**Before**

~~~~js

function returnInput(sourceId, body) {
  requestFields(body, ['requestId', 'destinationId', 'reason', 'remarks', 'lines']);
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) {
    throw new HttpError(400, 'Select between 1 and 100 issued lines.');
~~~~

**After**

~~~~js

function returnInput(sourceId, body) {
  requestFields(body, ['requestId', 'destinationId', 'reason', 'remarks', 'lines', 'remnant']);
  const common = { sourceId: recordId(sourceId), requestId: movementRequestId(body.requestId),
    destinationId: integer(body.destinationId, 'Destination location', { max: maxBalance }),
    reason: field(body.reason, 'Return reason', 500), remarks: field(body.remarks, 'Remarks', 500, { optional: true }) };
  if (Object.hasOwn(body, 'remnant')) {
    if (Object.hasOwn(body, 'lines')) throw new HttpError(400, 'Review a partial return independently of full returns.');
    requestFields(body.remnant, ['sourceLineId', 'pieceId', 'dimensions']);
    const { sourceLineId, pieceId, dimensions } = body.remnant;
    requestFields(dimensions, ['length_mm', 'width_mm']);
    const measurements = Object.fromEntries(Object.entries(dimensions).sort());
    return { ...common, partial: true, lines: [{ sourceLineId: recordId(sourceLineId), pieceIds: [recordId(pieceId)], dimensions: measurements }] };
  }
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) {
    throw new HttpError(400, 'Select between 1 and 100 issued lines.');
~~~~

**Before**

~~~~js
    return { ...base, pieceIds };
  }).sort((a, b) => a.sourceLineId.localeCompare(b.sourceLineId));
  return { sourceId: recordId(sourceId), requestId: movementRequestId(body.requestId),
    destinationId: integer(body.destinationId, 'Destination location', { max: maxBalance }),
    reason: field(body.reason, 'Return reason', 500), remarks: field(body.remarks, 'Remarks', 500, { optional: true }), lines };
}

~~~~

**After**

~~~~js
    return { ...base, pieceIds };
  }).sort((a, b) => a.sourceLineId.localeCompare(b.sourceLineId));
  return { ...common, lines };
}

~~~~

**Before**

~~~~js
    await db.execute('EXPLAIN ' + returnHeader, ['RET-PREVIEW', '0', '0', 0, '', '0']);
    await db.execute('EXPLAIN ' + returnLines + "(?,?,?,?,?,'unused')", ['0', '0', null, 0, 1]);
    await db.execute('EXPLAIN ' + markPieces + '(?)', ['0']);
    return true;
  } catch (error) {
~~~~

**After**

~~~~js
    await db.execute('EXPLAIN ' + returnHeader, ['RET-PREVIEW', '0', '0', 0, '', '0']);
    await db.execute('EXPLAIN ' + returnLines + "(?,?,?,?,?,'unused')", ['0', '0', null, 0, 1]);
    await db.execute('EXPLAIN ' + markPieces + '(?)', ['returned_full', '0']);
    return true;
  } catch (error) {
~~~~

**Before**

~~~~js

async function replay(reader, requestId, hash) {
  const [[record]] = await reader.execute(`SELECT m.request_hash,r.id,r.reference_no AS reference
    FROM stock_movements m LEFT JOIN material_returns r ON r.posting_movement_id=m.id WHERE m.request_id=?`, [requestId]);
  if (!record) return null;
  if (!record.id || record.request_hash !== hash) throw new HttpError(409, 'This request ID belongs to a different posting.');
  return { id: String(record.id), reference: record.reference, replayed: true };
}

~~~~

**After**

~~~~js

async function replay(reader, requestId, hash) {
  const [[record]] = await reader.execute(`SELECT m.request_hash,r.id,r.reference_no AS reference,
    (SELECT n.remnant_code FROM material_return_lines x JOIN remnants n ON n.source_return_line_id=x.id
      WHERE x.return_id=r.id ORDER BY n.id LIMIT 1) AS remnant
    FROM stock_movements m LEFT JOIN material_returns r ON r.posting_movement_id=m.id WHERE m.request_id=?`, [requestId]);
  if (!record) return null;
  if (!record.id || record.request_hash !== hash) throw new HttpError(409, 'This request ID belongs to a different posting.');
  return { id: String(record.id), reference: record.reference, replayed: true, ...(record.remnant && { remnant: record.remnant }) };
}

async function writePartialReturn(connection, input, actor, hash, original) {
  const [[location]] = await connection.execute('SELECT id FROM locations WHERE id=? AND active=TRUE FOR SHARE', [input.destinationId]);
  if (!location) throw new HttpError(400, 'Select an active destination location.');
  const line = input.lines[0];
  const piece = original?.pieces.find(item => item.id === line.pieceIds[0] && item.status === 'issued');
  if (!original?.eligible || !original.remaining || !piece) throw new HttpError(409, 'This issued piece is no longer eligible for return.');
  let geometry;
  try { geometry = remnantGeometry(piece.specification, line.dimensions); }
  catch (error) { throw new HttpError(400, error.message); }
  const movement = await writeMovement(connection, { kind: 'remnant_return', requestId: input.requestId,
    reason: input.reason, remarks: input.remarks, lines: [] }, actor, hash, true);
  const [receipt] = await connection.execute(returnHeader, [movement.reference, input.sourceId, movement.id, actor, input.reason, movement.id]);
  const id = String(receipt.insertId);
  const [returned] = await connection.execute(returnLines + "(?,?,?,?,?,'remnant')", [id, line.sourceLineId, piece.id, location.id, 1]);
  const remnant = await createRemnant(connection, { productId: original.product_id, sourceLineId: String(returned.insertId),
    locationId: location.id, movementId: movement.id, actor, remarks: input.remarks, geometry });
  const [updated] = await connection.execute(markPieces + '(?)', ['remnant_created', piece.id]);
  if (updated.affectedRows !== 1) throw new HttpError(409, 'This issued piece is no longer eligible for return.');
  await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,after_json,occurred_at)
    VALUES (?,'remnant.created','remnant',?,?,UTC_TIMESTAMP())`, [actor, remnant.id, JSON.stringify({
    remnant: remnant.code, sourceStockOut: input.sourceId, issuedPieceId: piece.id, returnId: id, postingMovementId: movement.id,
    locationId: location.id, geometry,
  })]);
  return { id, reference: movement.reference, replayed: false, remnant: remnant.code };
}

~~~~

**Before**

~~~~js
  const [[reversed]] = await connection.execute('SELECT id FROM stock_movements WHERE reversal_of=? LIMIT 1', [input.sourceId]);
  if (reversed) throw new HttpError(409, 'A reversed Stock Out cannot be returned.');
  const issued = new Map((await sourceLines(connection, input.sourceId, false)).map(line => [line.id, line]));
  const restoration = new Map();
  const postedLines = [];
~~~~

**After**

~~~~js
  const [[reversed]] = await connection.execute('SELECT id FROM stock_movements WHERE reversal_of=? LIMIT 1', [input.sourceId]);
  if (reversed) throw new HttpError(409, 'A reversed Stock Out cannot be returned.');
  const issued = new Map((await sourceLines(connection, input.sourceId, input.partial)).map(line => [line.id, line]));
  if (input.partial) return writePartialReturn(connection, input, actor, hash, issued.get(input.lines[0].sourceLineId));
  const restoration = new Map();
  const postedLines = [];
~~~~

**Before**

~~~~js
  const pieces = postedLines.flatMap(line => line.pieceId ? [line.pieceId] : []);
  if (pieces.length) {
    const [updated] = await connection.execute(markPieces + '(' + placeholders(pieces) + ')', pieces);
    if (updated.affectedRows !== pieces.length) throw new HttpError(409, 'An issued piece is no longer eligible for return.');
  }
~~~~

**After**

~~~~js
  const pieces = postedLines.flatMap(line => line.pieceId ? [line.pieceId] : []);
  if (pieces.length) {
    const [updated] = await connection.execute(markPieces + '(' + placeholders(pieces) + ')', ['returned_full', ...pieces]);
    if (updated.affectedRows !== pieces.length) throw new HttpError(409, 'An issued piece is no longer eligible for return.');
  }
~~~~

**Before**

~~~~js
      for (const line of lines) byId.get(String(line.return_id)).lines.push(line);
    }
    res.json({ returns, hasNext: rows.length > pageSize, canPost: req.user.role === 'admin' && await returnAccess() });
  });
  router.post('/material-returns/sources/:id', authenticate, admin, async (req, res) => {
    const input = returnInput(req.params.id, req.body);
    if (!await returnAccess()) throw new HttpError(503, 'Material Return posting is awaiting database permissions.');
    const result = await postReturn(input, req.user.id);
    res.status(result.replayed ? 200 : 201).json(result);
~~~~

**After**

~~~~js
      for (const line of lines) byId.get(String(line.return_id)).lines.push(line);
    }
    const canPost = req.user.role === 'admin' && await returnAccess();
    res.json({ returns, hasNext: rows.length > pageSize, canPost, canCreateRemnant: canPost && await canCreateRemnant() });
  });
  router.post('/material-returns/sources/:id', authenticate, admin, async (req, res) => {
    const input = returnInput(req.params.id, req.body);
    if (!await returnAccess()) throw new HttpError(503, 'Material Return posting is awaiting database permissions.');
    if (input.partial && !await canCreateRemnant()) throw new HttpError(503, 'Partial returns are awaiting remnant creation permissions.');
    const result = await postReturn(input, req.user.id);
    res.status(result.replayed ? 200 : 201).json(result);
~~~~

### backend/src/inventory-read.js

**Before**

~~~~js
      FROM stock_movements m JOIN users u ON u.id=m.user_id LEFT JOIN stock_movements r ON r.reversal_of=m.id
      WHERE (? IS NULL OR m.kind=?) AND (? IS NULL OR EXISTS
        (SELECT 1 FROM stock_movement_lines line WHERE line.movement_id=m.id AND line.product_id=?))
      ORDER BY m.id DESC LIMIT 26 OFFSET ?`, [kind, kind, productId, productId, (page - 1) * 25]);
    const movements = result.slice(0, 25);
    const items = new Map(movements.map(movement => [movement.id, []]));
    if (movements.length) {
      const ids = movements.map(movement => movement.id);
~~~~

**After**

~~~~js
      FROM stock_movements m JOIN users u ON u.id=m.user_id LEFT JOIN stock_movements r ON r.reversal_of=m.id
      WHERE (? IS NULL OR m.kind=?) AND (? IS NULL OR EXISTS
        (SELECT 1 FROM stock_movement_lines line WHERE line.movement_id=m.id AND line.product_id=?) OR EXISTS
        (SELECT 1 FROM material_events e JOIN remnants n ON n.id=e.remnant_id
          WHERE e.movement_id=m.id AND e.event_type='created' AND n.product_id=?))
      ORDER BY m.id DESC LIMIT 26 OFFSET ?`, [kind, kind, productId, productId, productId, (page - 1) * 25]);
    const movements = result.slice(0, 25);
    const items = new Map(movements.map(movement => [movement.id, []]));
    const createdRemnants = new Map();
    if (movements.some(movement => movement.kind === 'remnant_return')) {
      const ids = movements.filter(movement => movement.kind === 'remnant_return').map(row => row.id);
      const [records] = await db.execute(`SELECT e.movement_id,n.id,n.remnant_code AS code
        FROM material_events e JOIN remnants n ON n.id=e.remnant_id
        WHERE e.event_type='created' AND e.movement_id IN (${ids.map(() => '?').join(',')}) AND (? IS NULL OR n.product_id=?)
        ORDER BY n.id`, [...ids, productId, productId]);
      for (const record of records) {
        if (!createdRemnants.has(record.movement_id)) createdRemnants.set(record.movement_id, []);
        createdRemnants.get(record.movement_id).push({ id: record.id, code: record.code });
      }
    }
    if (movements.length) {
      const ids = movements.map(movement => movement.id);
~~~~

**Before**

~~~~js
      });
    }
    res.json({ movements: movements.map(movement => ({ ...movement, lines: items.get(movement.id) })), hasNext: result.length > 25 });
  });
  router.get('/reports/reconciliation', authenticate, async (_req, res) => {
~~~~

**After**

~~~~js
      });
    }
    res.json({ movements: movements.map(movement => ({ ...movement, lines: items.get(movement.id),
      ...(createdRemnants.has(movement.id) && { remnants: createdRemnants.get(movement.id) }) })), hasNext: result.length > 25 });
  });
  router.get('/reports/reconciliation', authenticate, async (_req, res) => {
~~~~

### backend/src/dashboard.js

**Before**

~~~~js
      FROM inventory i LEFT JOIN categories c ON c.id=i.category_id GROUP BY c.id,c.name,i.stock_unit`);
      const [[counts]] = await connection.query(`SELECT
        (SELECT COUNT(*) FROM remnants WHERE status='available') AS available_remnants,
        (SELECT COUNT(DISTINCT COALESCE(line.product_id,remnant.product_id))
         FROM material_returns r JOIN stock_movements m ON m.id=r.posting_movement_id AND m.kind IN ('return','remnant_return')
~~~~

**After**

~~~~js
      FROM inventory i LEFT JOIN categories c ON c.id=i.category_id GROUP BY c.id,c.name,i.stock_unit`);
      const [[counts]] = await connection.query(`SELECT
        (SELECT COUNT(*) FROM remnants n JOIN locations l ON l.id=n.location_id AND l.active=TRUE
         JOIN products p ON p.id=n.product_id AND p.active=TRUE WHERE n.status='available') AS available_remnants,
        (SELECT COUNT(DISTINCT COALESCE(line.product_id,remnant.product_id))
         FROM material_returns r JOIN stock_movements m ON m.id=r.posting_movement_id AND m.kind IN ('return','remnant_return')
~~~~

### backend/src/server.js

**Before**

~~~~js
import { inventoryWriteRouter } from './inventory-write.js';
import { materialReturnsRouter } from './material-returns.js';

const app = express();
~~~~

**After**

~~~~js
import { inventoryWriteRouter } from './inventory-write.js';
import { materialReturnsRouter } from './material-returns.js';
import { remnantsRouter } from './remnants.js';

const app = express();
~~~~

**Before**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

**After**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

### backend/test/product-stock.mysql.test.js

**Before**

~~~~js
import { inventoryWriteRouter } from '../src/inventory-write.js';
import { materialReturnsRouter } from '../src/material-returns.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**After**

~~~~js
import { inventoryWriteRouter } from '../src/inventory-write.js';
import { materialReturnsRouter } from '../src/material-returns.js';
import { remnantsRouter } from '../src/remnants.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**Before**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**After**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**Before**

~~~~js
      assert.equal(Number(audit.total), 1);
    });
  });
~~~~

**After**

~~~~js
      assert.equal(Number(audit.total), 1);
    });

    await t.test('partial returns preserve full-sized stock and create geometry, traceability and audit atomically', async () => {
      const trackedProduct = await send('/products', { ...product, name: 'Original plate name', sku: 'REM-TRK', remnantTracking: true,
        materialGrade: 'A36', length_mm: '1000', width_mm: '200', thickness_mm: '3', quantity: 4, requestId: randomUUID() }).then(r => r.json());
      const out = await send('/movements', { kind: 'out', requestId: randomUUID(), reason: 'Cut plate',
        lines: [{ productId: trackedProduct.id, locationId: location.insertId, quantity: 2 }] });
      assert.equal(out.status, 201);
      const issue = await out.json();
      const path = '/material-returns/sources/' + issue.id;
      const [line] = (await get(path)).lines;
      const [first, second] = line.pieces;
      const partial = (piece, extraFields = {}) => ({ requestId: randomUUID(), destinationId: newRack.insertId,
        reason: 'Reusable plate offcut', remnant: { sourceLineId: line.id, pieceId: piece.id,
          dimensions: { length_mm: '125.125', width_mm: '50.250' } }, ...extraFields });
      const beforeStock = await get('/inventory?productId=' + trackedProduct.id);
      const beforeDashboard = await get('/dashboard');
      assert.equal((await get('/material-returns')).canCreateRemnant, true);
      assert.equal((await send(path, partial(first), staff)).status, 403);
      assert.equal((await send(path, partial(first), '')).status, 401);
      assert.equal((await send(path, partial(first, { destinationId: inactive.insertId }))).status, 400);
      assert.equal((await send(path, partial(first, { remnant: { ...partial(first).remnant, sourceLineId: '9999' } }))).status, 400);
      assert.equal((await send(path, partial(first, { remnant: { ...partial(first).remnant, dimensions: { length_mm: '1001', width_mm: '20' } } }))).status, 400);
      assert.equal((await send(path, partial(first, { remnant: { ...partial(first).remnant,
        dimensions: { length_mm: '100', width_mm: '20', cutouts: [] } } }))).status, 400);
      const beforeLedger = await ledgerCounts();
      const beforeRemnants = await get('/remnants');
      assert.equal((await send(path, partial(first, { remarks: 'Test geometry rollback' }))).status, 500);
      assert.deepEqual(await ledgerCounts(), beforeLedger);
      assert.deepEqual(await get('/remnants'), beforeRemnants);
      assert.equal((await get(path)).lines[0].pieces[0].status, 'issued');
      const input = partial(first);
      const outcomes = await Promise.all([send(path, input), send(path, input)]);
      assert.deepEqual(outcomes.map(response => response.status).sort(), [200, 201]);
      const [posted, repeated] = await Promise.all(outcomes.map(response => response.json()));
      assert.match(posted.remnant, /^REM-\d+$/);
      assert.equal(repeated.remnant, posted.remnant);
      assert.equal((await send(path, partial(first))).status, 409);
      assert.equal((await send(path, { requestId: randomUUID(), destinationId: newRack.insertId, reason: 'Return unused',
        lines: [{ sourceLineId: line.id, pieceIds: [first.id], expectedQuantity: 0, expectedVersion: '0' }] })).status, 409);
      const simultaneous = await Promise.all([send(path, partial(second)), send(path, partial(second))]);
      assert.deepEqual(simultaneous.map(response => response.status).sort(), [201, 409]);
      assert.deepEqual(await get('/inventory?productId=' + trackedProduct.id), beforeStock);
      const remnants = await get('/remnants?q=REM-TRK&status=available&location=' + newRack.insertId + '&sort=code');
      assert.equal(remnants.remnants.length, 2);
      assert.equal(new Set(remnants.remnants.map(row => row.code)).size, 2);
      const item = remnants.remnants.find(row => row.code === posted.remnant);
      assert.equal(item.geometry.usable_area_mm2, '6287.531');
      assert.deepEqual(item.geometry.dimensions, { length_mm: '125.125', width_mm: '50.250', thickness_mm: '3.000' });
      const detail = await get('/remnants/' + item.id);
      assert.equal(detail.original_specification.name, 'Original plate name');
      assert.equal(detail.original_specification.length_mm, '1000.000');
      assert.equal((await send('/products/' + trackedProduct.id, { ...metadata, name: 'Renamed plate after issue', sku: 'REM-TRK',
        active: true, remnantTracking: true, materialGrade: 'A36', length_mm: '1000', width_mm: '200', thickness_mm: '3' }, admin, 'PUT')).status, 204);
      assert.equal((await get('/remnants/' + item.id)).name, 'Original plate name');
      assert.equal(detail.parent_remnant_id, null);
      assert.equal(detail.issue_reference, issue.reference);
      assert.equal(detail.events[0].event_type, 'created');
      const movements = (await get('/movements?productId=' + trackedProduct.id)).movements;
      const rel = movements.find(row => row.reference === posted.reference);
      assert.deepEqual(rel.lines, []);
      assert.equal(rel.remnants[0].code, posted.remnant);
      const [[audit]] = await db.execute("SELECT COUNT(*) AS total FROM audit_events WHERE action='remnant.created' AND entity_id=?", [item.id]);
      assert.equal(Number(audit.total), 1);
      const afterDashboard = await get('/dashboard');
      assert.equal(afterDashboard.availableRemnants, beforeDashboard.availableRemnants + 2);
      assert.equal(afterDashboard.returnedProducts, beforeDashboard.returnedProducts + 1);
    });
  });
~~~~

### scripts/test-product-stock-mysql.mjs

**Before**

~~~~mjs
  material_issue_units: 'INSERT (source_movement_line_id,piece_number,specification_json), UPDATE (unit_status)',
  material_return_lines: 'INSERT (return_id,source_movement_line_id,issued_unit_id,destination_location_id,quantity,disposition)',
  remnants: 'INSERT',
};

~~~~

**After**

~~~~mjs
  material_issue_units: 'INSERT (source_movement_line_id,piece_number,specification_json), UPDATE (unit_status)',
  material_return_lines: 'INSERT (return_id,source_movement_line_id,issued_unit_id,destination_location_id,quantity,disposition)',
  remnants: 'INSERT (remnant_code,product_id,source_return_line_id,location_id,status)',
  remnant_geometries: 'INSERT (remnant_id,shape,length_mm,width_mm,thickness_mm,usable_area_mm2,usable_length_mm,geometry_json,geometry_hash)',
  material_events: 'INSERT (remnant_id,movement_id,actor_user_id,event_type,to_location_id,remarks)',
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
  await root.query(`CREATE TRIGGER product_stock_test_remnant_failure BEFORE INSERT ON material_events FOR EACH ROW
    BEGIN
      IF NEW.remarks='Test geometry rollback' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only remnant event failure';
      END IF;
    END`);
}

~~~~

### frontend/src/App.jsx

**Before**

~~~~jsx
import { PendingWorkflow } from './PendingWorkflow.jsx';
import { MaterialReturns } from './MaterialReturns.jsx';
import { Posting } from './posting.jsx';
import IconBell from '@tabler/icons-react/icons/IconBell';
~~~~

**After**

~~~~jsx
import { PendingWorkflow } from './PendingWorkflow.jsx';
import { MaterialReturns } from './MaterialReturns.jsx';
import { RemnantDetails, RemnantInventory } from './RemnantInventory.jsx';
import { Posting } from './posting.jsx';
import IconBell from '@tabler/icons-react/icons/IconBell';
~~~~

**Before**

~~~~jsx
      <Route path="/stock-out" element={<StockOut admin={admin} />} />
      <Route path="/returns" element={<MaterialReturns admin={admin} />} />
      <Route path="/remnants" element={<PendingWorkflow title="Remnant Inventory" action="Release remnant" />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
      <Route path="/stock" element={<LegacyStock />} />
~~~~

**After**

~~~~jsx
      <Route path="/stock-out" element={<StockOut admin={admin} />} />
      <Route path="/returns" element={<MaterialReturns admin={admin} />} />
      <Route path="/remnants" element={<RemnantInventory />} />
      <Route path="/remnants/:id" element={<RemnantDetails />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
      <Route path="/stock" element={<LegacyStock />} />
~~~~

### frontend/src/MaterialReturns.jsx

**Before**

~~~~jsx
import { useRef, useState } from 'react';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Page, Pager, Table, displayDate, number, useConfirmation } from './ui.jsx';
import { dimensionKeys, dimensionLabel } from '../../shared/product-validation.js';

const sourcePath = '/material-returns/sources';
~~~~

**After**

~~~~jsx
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Page, Pager, Table, displayDate, number, useConfirmation } from './ui.jsx';
import { dimensionKeys, dimensionLabel } from '../../shared/product-validation.js';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { RecordedGeometry } from './MaterialPreview.jsx';

const sourcePath = '/material-returns/sources';
~~~~

**Before**

~~~~jsx
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const retry = useRef(null);
  const confirmation = useConfirmation();
  const locations = lookups.data?.locations.filter(location => location.active) || [];
  const canPost = admin && readiness.data?.canPost === true;

  function review(event, data) {
~~~~

**After**

~~~~jsx
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [method, setMethod] = useState('full');
  const [pieceId, setPieceId] = useState('');
  const [measurements, setMeasurements] = useState({ length_mm: '', width_mm: '' });
  const retry = useRef(null);
  const confirmation = useConfirmation();
  const locations = lookups.data?.locations.filter(location => location.active) || [];
  const canPost = admin && readiness.data?.canPost === true;
  const canCreate = canPost && readiness.data?.canCreateRemnant === true;

  function confirmReturn(body, dialog) {
    const signature = JSON.stringify(body);
    if (retry.current?.signature !== signature) retry.current = { signature, id: crypto.randomUUID() };
    confirmation.review({ title: 'Confirm Material Return', confirmLabel: 'Post Material Return', backLabel: 'Back to Edit', ...dialog }, async () => {
      const receipt = await api(sourcePath + '/' + sourceId, { method: 'POST', body: { ...body, requestId: retry.current.id } });
      setResult(receipt);
      setBulk({});
      setPieces({});
      setReason('');
      setRemarks('');
      setPieceId('');
      setMethod('full');
      setMeasurements({ length_mm: '', width_mm: '' });
      retry.current = null;
      state.retry();
      onPosted();
    });
  }

  function review(event, data) {
~~~~

**Before**

~~~~jsx
    const location = locations.find(item => String(item.id) === destination);
    if (!location || !reason.trim()) return setError('Select a destination and enter a return reason.');
    const lines = [];
    const summary = new Map();
~~~~

**After**

~~~~jsx
    const location = locations.find(item => String(item.id) === destination);
    if (!location || !reason.trim()) return setError('Select a destination and enter a return reason.');
    const details = { destinationId: location.id, reason: reason.trim(), remarks: remarks.trim() };
    if (method === 'partial') {
      if (!canCreate) return;
      const line = data.lines.find(row => row.eligible && row.remaining && row.pieces.some(piece => piece.id === pieceId && piece.status === 'issued'));
      const piece = line?.pieces.find(item => item.id === pieceId);
      if (!piece) return setError('Select an eligible issued piece.');
      const dimensions = remnantForm(piece.specification)?.planar ? measurements : { length_mm: measurements.length_mm };
      let geometry;
      try { geometry = remnantGeometry(piece.specification, dimensions); }
      catch (failure) { return setError(failure.message); }
      return confirmReturn({ ...details, remnant: { sourceLineId: line.id, pieceId, dimensions } }, {
        message: 'Create an available remnant at ' + location.name + '. Full-sized stock will stay the same.',
        children: <><p>{data.source.reference || '#' + sourceId} · Piece {piece.number} · {piece.specification.sku || line.sku} · {details.reason}</p>
          <RecordedGeometry geometry={geometry} form={piece.specification.material_form} />
          {details.remarks && <p>{details.remarks}</p>}</>,
      });
    }
    const lines = [];
    const summary = new Map();
~~~~

**Before**

~~~~jsx
    if (!lines.length) return setError('Enter a return quantity or select eligible issued pieces.');
    if (pieceCount > 1000 || lines.length > 100) return setError('Return at most 1,000 pieces or 100 issue lines per posting.');
    const body = { destinationId: location.id, reason: reason.trim(), remarks: remarks.trim(), lines };
    const signature = JSON.stringify(body);
    if (retry.current?.signature !== signature) retry.current = { signature, id: crypto.randomUUID() };
    confirmation.review({ title: 'Confirm Material Return', confirmLabel: 'Post Material Return', backLabel: 'Back to Edit',
      message: 'Confirm the unused stock being restored to ' + location.name + '.',
      children: <>
~~~~

**After**

~~~~jsx
    if (!lines.length) return setError('Enter a return quantity or select eligible issued pieces.');
    if (pieceCount > 1000 || lines.length > 100) return setError('Return at most 1,000 pieces or 100 issue lines per posting.');
    const body = { ...details, lines };
    confirmReturn(body, {
      message: 'Confirm the unused stock being restored to ' + location.name + '.',
      children: <>
~~~~

**Before**

~~~~jsx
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
~~~~

**After**

~~~~jsx
        {body.remarks && <p>{body.remarks}</p>}
      </>,
    });
  }
~~~~

**Before**

~~~~jsx
      <p>{data.source.reference || '#' + sourceId} · {displayDate(data.source.effective_at)} · {data.source.processed_by}
        {data.source.external_reference && ' · External Reference No. ' + data.source.external_reference}</p>
      <Table label="Issued stock and return allowances" columns={['SKU', 'Product Name', 'Stock Unit', 'Quantity Issued', 'Previously Returned', 'Remaining', 'Quantity to Return']}
        rows={data.lines.map(line => ({ key: line.id, cells: [line.sku, line.name, line.stock_unit, number(line.issued),
~~~~

**After**

~~~~jsx
      <p>{data.source.reference || '#' + sourceId} · {displayDate(data.source.effective_at)} · {data.source.processed_by}
        {data.source.external_reference && ' · External Reference No. ' + data.source.external_reference}</p>
      {(method === 'partial' || data.lines.some(line => line.tracked && line.eligible && line.remaining)) && <label>Return condition
        <select aria-label="Return condition" value={method} onChange={event => { setMethod(event.target.value); setError(''); }}>
          <option value="full">Full unused return</option>
          <option value="partial" disabled={!canCreate}>Partial reusable return</option>
        </select>
      </label>}
      {admin && canPost && !canCreate && readiness.data?.canCreateRemnant === false &&
        <Notice message="Partial returns are awaiting remnant creation permissions." />}
      {method === 'partial' ? <PartialPiece data={data} pieceId={pieceId} select={id => {
        setPieceId(id); setMeasurements({ length_mm: '', width_mm: '' }); setError('');
      }} measurements={measurements} setMeasurements={setMeasurements} /> : <>
      <Table label="Issued stock and return allowances" columns={['SKU', 'Product Name', 'Stock Unit', 'Quantity Issued', 'Previously Returned', 'Remaining', 'Quantity to Return']}
        rows={data.lines.map(line => ({ key: line.id, cells: [line.sku, line.name, line.stock_unit, number(line.issued),
~~~~

**Before**

~~~~jsx
        selected={pieces[line.id] ?? []} disabled={!canPost || !line.eligible || !line.remaining}
        onChange={selection => setPieces({ ...pieces, [line.id]: selection })} />)}
      <fieldset disabled={!canPost} className="form-grid">
        <legend>Return details</legend>
~~~~

**After**

~~~~jsx
        selected={pieces[line.id] ?? []} disabled={!canPost || !line.eligible || !line.remaining}
        onChange={selection => setPieces({ ...pieces, [line.id]: selection })} />)}
      </>}
      <fieldset disabled={!canPost} className="form-grid">
        <legend>Return details</legend>
~~~~

**Before**

~~~~jsx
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

**After**

~~~~jsx
      </fieldset>
      <Notice error={error} />
      <div className="actions"><button type="submit" className="primary" disabled={!canPost || (method === 'partial' && !canCreate) || confirmation.busy}>Review return</button></div>
    </form>}</Data>
    {confirmation.dialog}
    {result && <Confirm title="Material Return Posted" message={'Return ' + result.reference + ' was recorded.'}
      backLabel="Close" confirmLabel="Done" onClose={() => setResult(null)} onConfirm={() => setResult(null)}>
      {result.remnant && <p>Remnant {result.remnant} is available. <Link to={'/remnants?q=' + encodeURIComponent(result.remnant)}>View Remnant Inventory</Link></p>}
    </Confirm>}
  </section>;
}

function PartialPiece({ data, pieceId, select, measurements, setMeasurements }) {
  const options = data.lines.filter(line => line.eligible && line.remaining).flatMap(line =>
    line.pieces.filter(piece => piece.status === 'issued' && remnantForm(piece.specification)).map(piece => ({
      ...piece, lineId: line.id, sku: piece.specification.sku || line.sku,
    })));
  const piece = options.find(option => option.id === pieceId);
  const spec = piece?.specification;
  const form = remnantForm(spec);
  const editable = form?.planar ? ['length_mm', 'width_mm'] : ['length_mm'];
  return <>
    <label>Issued piece<select aria-label="Issued piece" required value={pieceId} onChange={event => select(event.target.value)}>
      <option value="">Select issued piece</option>
      {options.map(option => <option key={option.id} value={option.id}>{option.sku} · Issue line {option.lineId} · Piece {option.number}</option>)}
    </select></label>
    {form && <>
      <h3>Original material specifications</h3>
      <p>{form.name} · {spec.material_grade}</p>
      <RecordedGeometry geometry={{ shape: form.planar ? 'rectangle' : 'linear', dimensions: spec }} form={form.id} />
      <fieldset className="form-grid"><legend>Remaining dimensions</legend>
        {editable.map(key => <label key={key}>Remaining {dimensionLabel(form.id, key).toLowerCase()} (mm)
          <input required inputMode="decimal" maxLength={15} value={measurements[key]}
            onChange={event => setMeasurements({ ...measurements, [key]: event.target.value })} />
        </label>)}
      </fieldset>
    </>}
  </>;
}
~~~~

### frontend/src/MaterialPreview.jsx

**Before**

~~~~jsx
export function MaterialPreview({ length, width, planar, irregular }) {
  if (!length || Number(length) <= 0 || (planar && (!width || Number(width) <= 0))) return null;
  return <figure className="material-preview">
    <div aria-hidden="true" className={'dimension-preview ' + (irregular ? 'irregular' : '')}
      style={{ aspectRatio: planar ? Math.max(0.7, Math.min(5, Number(length) / Number(width))) : 6 }} />
    <figcaption>{length} mm{planar ? ' × ' + width + ' mm' : ''} · Illustrative dimensions</figcaption>
  </figure>;
}
~~~~

**After**

~~~~jsx
import { dimensionKeys, dimensionLabel } from '../../shared/product-validation.js';

export function MaterialPreview({ length, width, planar, irregular, schematic }) {
  if (!length || Number(length) <= 0 || (planar && (!width || Number(width) <= 0))) return null;
  return <figure className="material-preview">
    <div aria-hidden="true" className={'dimension-preview ' + (irregular ? 'irregular' : '')}
      style={{ aspectRatio: planar ? Math.max(0.7, Math.min(5, Number(length) / Number(width))) : 6 }} />
    <figcaption>{length} mm{planar ? ' × ' + width + ' mm' : ''} · {schematic ? 'Schematic, not to scale' : 'Illustrative dimensions'}</figcaption>
  </figure>;
}
export function RecordedGeometry({ geometry, form }) {
  if (!geometry || !['rectangle', 'linear'].includes(geometry.shape) || !geometry.dimensions) {
    return <p className="muted">A supported geometry preview is unavailable.</p>;
  }
  const { dimensions } = geometry;
  return <>
    <MaterialPreview length={dimensions.length_mm} width={dimensions.width_mm} planar={geometry.shape === 'rectangle'} schematic />
    <dl className="specs">{dimensionKeys.filter(key => dimensions[key] != null).map(key => <div key={key}>
      <dt>{dimensionLabel(form, key)}</dt><dd>{dimensions[key]} mm</dd>
    </div>)}
      {geometry.usable_area_mm2 && <div><dt>Usable area</dt><dd>{geometry.usable_area_mm2} mm²</dd></div>}
      {geometry.usable_length_mm && <div><dt>Usable length</dt><dd>{geometry.usable_length_mm} mm</dd></div>}
    </dl>
  </>;
}
~~~~

### frontend/src/api.js

**Before**

~~~~js
    list(data.returns, row => returnSource(row) && typeof row.reference === 'string' &&
      list(row.lines, line => line && unsigned(line.quantity)));
  if (method === 'POST' && /^\/(?:products\/\d+\/)?movements$/.test(resource)) return identifier(data.id);
  if (method !== 'GET') return true;
~~~~

**After**

~~~~js
    list(data.returns, row => returnSource(row) && typeof row.reference === 'string' &&
      list(row.lines, line => line && unsigned(line.quantity)));
  const remnant = row => row && identifier(row.id) && typeof row.code === 'string' && typeof row.sku === 'string' &&
    typeof row.name === 'string' && timestamp(row.created_at);
  if (resource === '/remnants') return typeof data.hasNext === 'boolean' && list(data.remnants, remnant);
  if (/^\/remnants\/\d+$/.test(resource)) return remnant(data) && list(data.events, row => row && identifier(row.id) && timestamp(row.occurred_at));
  if (method === 'POST' && /^\/(?:products\/\d+\/)?movements$/.test(resource)) return identifier(data.id);
  if (method !== 'GET') return true;
~~~~

### frontend/src/ui.jsx

**Before**

~~~~jsx
  reversal: 'Reversal',
  return: 'Material Return',
  transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment',
~~~~

**After**

~~~~jsx
  reversal: 'Reversal',
  return: 'Material Return',
  remnant_return: 'Partial Material Return',
  transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment',
~~~~

### frontend/src/overview.jsx

**Before**

~~~~jsx
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';
~~~~

**After**

~~~~jsx
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';
~~~~

**Before**

~~~~jsx
          rows={data.movements.map(row => ({ key: row.id, cells: [row.reference || '#' + row.id, movementLabel(row.kind),
            displayDate(row.effective_at), row.username,
            <details><summary>View {row.lines.length} {row.lines.length === 1 ? 'line' : 'lines'}</summary>
              <ul>{row.lines.map(line => <li key={line.id ?? line.sku + ':' + line.location}>{line.sku}{line.name && ' · ' + line.name} · {line.location} · {line.quantity_delta > 0 ? '+' : ''}{line.quantity_delta}
                {line.stock_unit && ' ' + line.stock_unit}
                {line.stock_before != null && <> · Stock Before {number(line.stock_before)} · Stock After {number(line.stock_after)}</>}</li>)}</ul>
              {row.reason && <p>{row.reason}</p>}
              {row.remarks && <p>{row.remarks}</p>}
              {row.reversal_of && <p>Reverses #{row.reversal_of}</p>}
~~~~

**After**

~~~~jsx
          rows={data.movements.map(row => ({ key: row.id, cells: [row.reference || '#' + row.id, movementLabel(row.kind),
            displayDate(row.effective_at), row.username,
            <details><summary>{row.remnants?.length ? 'View remnant return' : 'View ' + row.lines.length + (row.lines.length === 1 ? ' line' : ' lines')}</summary>
              <ul>{row.lines.map(line => <li key={line.id ?? line.sku + ':' + line.location}>{line.sku}{line.name && ' · ' + line.name} · {line.location} · {line.quantity_delta > 0 ? '+' : ''}{line.quantity_delta}
                {line.stock_unit && ' ' + line.stock_unit}
                {line.stock_before != null && <> · Stock Before {number(line.stock_before)} · Stock After {number(line.stock_after)}</>}</li>)}</ul>
              {row.reason && <p>{row.reason}</p>}
              {row.remnants?.map(remnant => <p key={remnant.id}>Remnant created <Link to={'/remnants/' + remnant.id}>{remnant.code}</Link></p>)}
              {row.remarks && <p>{row.remarks}</p>}
              {row.reversal_of && <p>Reverses #{row.reversal_of}</p>}
~~~~

### New file backend/src/remnants.js

~~~~js
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { allocateReference } from './movements.js';
import { field, HttpError, integer } from './validation.js';

const insertRemnant = `INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,status)
  VALUES (?,?,?,?,'available')`;
const insertGeometry = `INSERT INTO remnant_geometries (remnant_id,shape,length_mm,width_mm,thickness_mm,
  usable_area_mm2,usable_length_mm,geometry_json,geometry_hash) VALUES (?,?,?,?,?,?,?,?,?)`;
const insertEvent = `INSERT INTO material_events (remnant_id,movement_id,actor_user_id,event_type,to_location_id,remarks)
  VALUES (?,?,?,'created',?,?)`;

export async function canCreateRemnant() {
  try {
    await db.execute('EXPLAIN ' + insertRemnant, ['REM-CHECK', 0, '0', 0]);
    await db.execute('EXPLAIN ' + insertGeometry, ['0', 'linear', '1', null, null, null, '1', '{}', '0'.repeat(64)]);
    await db.execute('EXPLAIN ' + insertEvent, ['0', '0', 0, 0, null]);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
  }
}

export async function createRemnant(connection, { productId, sourceLineId, locationId, movementId, actor, remarks, geometry }) {
  const code = await allocateReference(connection, 'remnant');
  const [result] = await connection.execute(insertRemnant, [code, productId, sourceLineId, locationId]);
  const id = String(result.insertId);
  const json = JSON.stringify(geometry);
  const { length_mm, width_mm, thickness_mm } = geometry.dimensions;
  await connection.execute(insertGeometry, [id, geometry.shape, length_mm, width_mm ?? null, thickness_mm ?? null,
    geometry.usable_area_mm2, geometry.usable_length_mm, json, createHash('sha256').update(json).digest('hex')]);
  await connection.execute(insertEvent, [id, movementId, actor, locationId, remarks || null]);
  return { id, code };
}

const statuses = ['available', 'issued', 'consumed', 'disposed', 'replaced_by_children'];
const orders = { newest: 'created_at DESC,id DESC', oldest: 'created_at,id', code: 'code,id' };
const from = `FROM remnants r JOIN products p ON p.id=r.product_id JOIN locations l ON l.id=r.location_id
  JOIN material_return_lines x ON x.id=r.source_return_line_id JOIN material_returns rt ON rt.id=x.return_id
  LEFT JOIN material_issue_units u ON u.id=x.issued_unit_id LEFT JOIN remnant_geometries g ON g.remnant_id=r.id`;
const columns = `r.id,r.remnant_code AS code,r.product_id,r.status,r.created_at,r.parent_remnant_id,
  l.name AS location,l.active AS location_active,p.active AS product_active,rt.reference_no AS return_reference,
  COALESCE(u.specification_json->>'$.sku',p.sku) AS sku,COALESCE(u.specification_json->>'$.name',p.name) AS name,
  COALESCE(NULLIF(u.specification_json->>'$.material_form','null'),p.material_form) AS material_form,
  COALESCE(NULLIF(u.specification_json->>'$.material_grade','null'),p.material_grade) AS material_grade,
  g.geometry_version,g.geometry_json AS geometry`;

export function remnantsRouter() {
  const router = Router();
  router.get('/remnants', authenticate, async (req, res) => {
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const status = req.query.status ?? '';
    const order = req.query.sort ?? 'newest';
    if (status !== '' && !statuses.includes(status)) throw new HttpError(400, 'Select a supported remnant status.');
    if (typeof order !== 'string' || !Object.hasOwn(orders, order)) throw new HttpError(400, 'Select a supported sort order.');
    const location = req.query.location ? integer(req.query.location, 'Storage location', { max: 4294967295 }) : null;
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [rows] = await db.execute(`SELECT * FROM (SELECT ${columns} ${from}
      WHERE (?='' OR r.status=?) AND (? IS NULL OR r.location_id=?)) listing
      WHERE (?='' OR LOCATE(?,CONCAT_WS(' ',code,sku,name,REPLACE(material_form,'_',' '),material_grade,return_reference,location))>0)
      ORDER BY ${orders[order]} LIMIT 21 OFFSET ?`,
    [status, status, location, location, q, q, (page - 1) * 20]);
    res.json({ remnants: rows.slice(0, 20), hasNext: rows.length > 20 });
  });
  router.get('/remnants/:id', authenticate, async (req, res) => {
    const { id } = req.params;
    if (!/^[1-9]\d{0,19}$/.test(id) || BigInt(id) > 18446744073709551615n) throw new HttpError(400, 'Select a valid remnant.');
    const [[remnant]] = await db.execute(`SELECT ${columns},u.piece_number,u.specification_json AS original_specification,
      COALESCE(o.transaction_code,NULLIF(o.reference,'')) AS issue_reference,o.effective_at AS issued_at,
      rt.effective_at AS returned_at,rt.purpose AS return_reason ${from}
      JOIN stock_movements o ON o.id=rt.source_stock_out_id WHERE r.id=?`, [id]);
    if (!remnant) throw new HttpError(404, 'Remnant was not found.');
    const [events] = await db.execute(`SELECT e.id,e.event_type,e.occurred_at,e.remarks,
      COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by,m.transaction_code AS reference
      FROM material_events e JOIN users u ON u.id=e.actor_user_id JOIN stock_movements m ON m.id=e.movement_id
      WHERE e.remnant_id=? ORDER BY e.occurred_at,e.id`, [id]);
    res.json({ ...remnant, events });
  });
  return router;
}
~~~~

### New file backend/test/remnant-geometry.test.js

~~~~js
import assert from 'node:assert/strict';
import test from 'node:test';
import { remnantGeometry } from '../../shared/remnant-geometry.js';

test('planar remnants retain thickness and calculate usable area to schema precision', () => {
  for (const material_form of ['sheet', 'plate']) {
    const original = { material_form, material_grade: 'A36', remnant_tracking_enabled: true,
      length_mm: '1000.000', width_mm: '400.000', thickness_mm: '2.500' };
    const geometry = remnantGeometry(original, { length_mm: '120.125', width_mm: '100.250' });
    assert.deepEqual(geometry, { shape: 'rectangle', dimensions: { length_mm: '120.125', width_mm: '100.250', thickness_mm: '2.500' },
      usable_area_mm2: '12042.531', usable_length_mm: null });
    for (const input of [
      { length_mm: '1000', width_mm: '400' },
      { length_mm: '120', width_mm: '400.001' },
      { length_mm: '120.0001', width_mm: '40' },
      { length_mm: '0', width_mm: '30' },
      { length_mm: '20', width_mm: '20', cutouts: [] },
      { length_mm: '20', width_mm: '20', thickness_mm: '1' },
    ]) assert.throws(() => remnantGeometry(original, input));
  }
});

test('linear remnants preserve each original cross-section and reject invalid hollow or angle geometry', () => {
  const specifications = {
    round_bar: { diameter_mm: '25' },
    flat_bar: { width_mm: '50', thickness_mm: '3' },
    square_bar: { width_mm: '25' },
    round_pipe: { diameter_mm: '40', wall_thickness_mm: '2.500' },
    square_tube: { width_mm: '30', wall_thickness_mm: '2' },
    rectangular_tube: { width_mm: '40', height_mm: '30', wall_thickness_mm: '3' },
    angle_bar: { width_mm: '40', second_leg_mm: '35', thickness_mm: '3' },
  };
  for (const [material_form, crossSection] of Object.entries(specifications)) {
    const source = { material_form, material_grade: 'A36', remnant_tracking_enabled: true, length_mm: '1000', ...crossSection };
    const geometry = remnantGeometry(source, { length_mm: '300.125' });
    assert.equal(geometry.shape, 'linear');
    assert.equal(geometry.usable_length_mm, '300.125');
    for (const [key, value] of Object.entries(crossSection)) assert.equal(Number(geometry.dimensions[key]), Number(value));
    assert.throws(() => remnantGeometry(source, { length_mm: '1000.001' }), /exceeds/);
    assert.throws(() => remnantGeometry(source, { length_mm: '30', width_mm: '10' }), /only/);
    if (source.wall_thickness_mm) assert.throws(() => remnantGeometry({ ...source, wall_thickness_mm: '100' }, { length_mm: '40' }), /half/);
    if (material_form === 'angle_bar') assert.throws(() => remnantGeometry({ ...source, thickness_mm: '35' }, { length_mm: '40' }), /smaller/);
  }
});
~~~~

### New file frontend/src/RemnantInventory.jsx

~~~~jsx
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Badge, Data, Page, Pager, Table, displayDate } from './ui.jsx';
import { RecordedGeometry } from './MaterialPreview.jsx';
import { dimensionLabel, productForms } from '../../shared/product-validation.js';

const statuses = { available: 'Available', issued: 'Issued', consumed: 'Consumed', disposed: 'Disposed', replaced_by_children: 'Replaced by children' };
const formName = form => productForms.find(item => item.id === form)?.name || 'Not provided';
const recorded = row => row.geometry_version === 1 ? row.geometry : null;
const optional = value => value || 'Not provided';

function RemnantStatus({ row }) {
  return <Badge>{statuses[row.status]}{row.status === 'available' && !row.location_active && ' · Inactive location'}
    {row.status === 'available' && row.product_active === 0 && ' · Inactive product'}</Badge>;
}

export function RemnantInventory() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const status = params.get('status') || '';
  const location = params.get('location') || '';
  const sort = params.get('sort') || 'newest';
  const requested = Number(params.get('page') || 1);
  const page = Number.isInteger(requested) && requested >= 1 && requested <= 100000 ? requested : 1;
  const state = useData('/remnants?' + new URLSearchParams({ q, status, location, sort, page }));
  const lookups = useData('/lookups');
  const back = '/remnants' + (params.size ? '?' + params : '');
  function change(key, value) {
    setParams(current => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: key === 'q' });
  }
  return <Page title="Remnant Inventory">
    <section className="panel stack">
      <div className="filters">
        <label>Search<input type="search" placeholder="Remnant ID, SKU, material, or reference" maxLength={120} value={q}
          onChange={event => change('q', event.target.value)} /></label>
        <label>Availability<select aria-label="Availability" value={status} onChange={event => change('status', event.target.value)}>
          <option value="">All statuses</option>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Storage Location<select aria-label="Storage Location" value={location} onChange={event => change('location', event.target.value)}>
          <option value="">All locations</option>{lookups.data?.locations.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
        <label>Sort by<select aria-label="Sort by" value={sort} onChange={event => change('sort', event.target.value)}>
          <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="code">Remnant ID</option>
        </select></label>
      </div>
      {lookups.error && <Data state={lookups} />}
      <Data state={state}>{data => <>
        <Table label="Remnant inventory" columns={['Remnant ID', 'SKU', 'Product Name', 'Material Form', 'Grade', 'Remaining Dimensions',
          'Storage Location', 'Availability', 'Source Return', 'Created']}
          empty={q || status || location ? 'No remnants match the filters.' : 'No remnants have been recorded.'}
          rows={data.remnants.map(row => ({ key: row.id, cells: [
            <Link to={'/remnants/' + row.id} state={{ back }}>{row.code}</Link>, row.sku, row.name,
            formName(row.material_form), optional(row.material_grade), recorded(row)?.dimensions
              ? Object.entries(recorded(row).dimensions).map(([key, value]) => dimensionLabel(row.material_form, key) + ' ' + value + ' mm').join(' · ')
              : 'Not provided',
            row.location, <RemnantStatus row={row} />, row.return_reference, displayDate(row.created_at),
          ] }))} />
        {(page > 1 || data.hasNext) && <Pager page={page} hasNext={data.hasNext} onChange={value => change('page', value)} />}
      </>}</Data>
    </section>
  </Page>;
}

export function RemnantDetails() {
  const { id } = useParams();
  const { state: navigation } = useLocation();
  const state = useData('/remnants/' + encodeURIComponent(id));
  return <Page title={state.data?.code || 'Remnant Details'}
    action={<Link className="button" to={navigation?.back || '/remnants'}>Back to Remnant Inventory</Link>}>
    <Data state={state}>{row => {
      const original = row.original_specification;
      const form = productForms.find(item => item.id === original?.material_form);
      return <div className="stack">
        <section className="panel"><h2>Remnant geometry</h2>
          <dl className="specs">
            <div><dt>Original product</dt><dd>{row.sku} · {row.name}</dd></div>
            <div><dt>Material form</dt><dd>{formName(row.material_form)}</dd></div>
            <div><dt>Grade</dt><dd>{optional(row.material_grade)}</dd></div>
            <div><dt>Storage location</dt><dd>{row.location}</dd></div>
            <div><dt>Availability</dt><dd><RemnantStatus row={row} /></dd></div>
            <div><dt>Created</dt><dd>{displayDate(row.created_at)}</dd></div>
            {row.parent_remnant_id && <div><dt>Parent remnant</dt><dd><Link to={'/remnants/' + row.parent_remnant_id}>View parent remnant</Link></dd></div>}
          </dl>
          <RecordedGeometry geometry={recorded(row)} form={row.material_form} />
        </section>
        <section className="panel"><h2>Original material specifications</h2>
          {form ? <RecordedGeometry geometry={{ shape: form.planar ? 'rectangle' : 'linear', dimensions: original }} form={form.id} />
            : <p>Not provided</p>}
        </section>
        <section className="panel"><h2>Source transaction history</h2>
          <dl className="specs">
            <div><dt>Original Stock Out</dt><dd>{optional(row.issue_reference)}</dd></div>
            <div><dt>Issued date</dt><dd>{displayDate(row.issued_at)}</dd></div>
            <div><dt>Issued piece</dt><dd>{row.piece_number ?? 'Not provided'}</dd></div>
            <div><dt>Source Material Return</dt><dd>{row.return_reference}</dd></div>
            <div><dt>Return date</dt><dd>{displayDate(row.returned_at)}</dd></div>
            <div><dt>Return reason</dt><dd>{optional(row.return_reason)}</dd></div>
          </dl>
          <Table label="Remnant events" columns={['Transaction Date', 'Event', 'Reference No.', 'Processed By', 'Remarks']}
            rows={row.events.map(event => ({ key: event.id, cells: [displayDate(event.occurred_at),
              event.event_type.replaceAll('_', ' '), optional(event.reference), event.processed_by, optional(event.remarks)] }))} />
        </section>
      </div>;
    }}</Data>
  </Page>;
}
~~~~

### New file frontend/test/remnants.spec.js

~~~~js
import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('partial return validates geometry and refreshes the remnant view and Dashboard', async ({ page }) => {
  const stamp = '2026-12-12 01:00:00';
  const source = { id: '50', reference: 'OUT-000050', effective_at: stamp, processed_by: 'Test Clerk' };
  const spec = { sku: 'PLATE', name: 'Original plate', material_form: 'plate', material_grade: 'A36', remnant_tracking_enabled: true,
    length_mm: '1000.000', width_mm: '200.000', thickness_mm: '3.000' };
  const remnant = { id: '71', code: 'REM-000001', sku: spec.sku, name: spec.name, material_form: 'plate', material_grade: 'A36',
    status: 'available', location: 'Rack A', location_active: 1, created_at: stamp, return_reference: 'RET-000001',
    geometry_version: 1, geometry: { shape: 'rectangle', dimensions: { length_mm: '100.000', width_mm: '50.000', thickness_mm: '3.000' },
      usable_area_mm2: '5000.000' } };
  let posted = false;
  let submitted;
  let filters;
  await page.route('**/api/**', async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const json = data => route.fulfill({ json: data });
    if (pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (pathname === '/api/lookups') return json({ categories: [], locations: [{ id: 3, name: 'Rack A', active: 1 }] });
    if (pathname === '/api/material-returns/sources') return json({ sources: [source], hasNext: false });
    if (pathname === '/api/material-returns') return json({ returns: [], hasNext: false, canPost: true, canCreateRemnant: true });
    if (pathname === '/api/material-returns/sources/50') {
      if (route.request().method() === 'POST') {
        submitted = route.request().postDataJSON();
        posted = true;
        return route.fulfill({ status: 201, json: { id: '70', reference: remnant.return_reference, remnant: remnant.code } });
      }
      return json({ source, balances: [], lines: [{ id: '52', product_id: 21, sku: spec.sku, name: spec.name,
        stock_unit: 'plates', issued: 1, remaining: posted ? 0 : 1, returned: posted ? 1 : 0, eligible: true, tracked: true,
        pieces: [{ id: '61', number: 1, status: posted ? 'remnant_created' : 'issued', specification: spec }] }] });
    }
    if (pathname === '/api/remnants') {
      filters = Object.fromEntries(searchParams);
      return json({ remnants: posted ? [remnant] : [], hasNext: false });
    }
    if (pathname === '/api/remnants/71') return json({ ...remnant, issue_reference: source.reference, issued_at: stamp,
      returned_at: stamp, return_reason: 'Reusable offcut', piece_number: 1, original_specification: spec,
      events: [{ id: '72', event_type: 'created', occurred_at: stamp, processed_by: source.processed_by, reference: remnant.return_reference }] });
    if (pathname === '/api/dashboard') return json({ products: 1, missingCosts: 0, availableRemnants: posted ? 1 : 0,
      returnedProducts: posted ? 1 : 0, totalValue: '0', stockHealth: 100,
      distribution: { healthy: 1, low: 0, out: 0, notInitialized: 0 }, averages: [], categories: [], recentMovements: [] });
    throw new Error('Unexpected endpoint ' + pathname);
  });
  await page.goto(new URL('/returns', origin).href);
  await page.getByRole('button', { name: 'Select OUT-000050' }).click();
  await page.getByRole('combobox', { name: 'Return condition' }).selectOption('partial');
  await page.getByRole('combobox', { name: 'Issued piece' }).selectOption('61');
  const length = page.getByRole('textbox', { name: 'Remaining length (mm)' });
  await length.fill('1001');
  await page.getByRole('textbox', { name: 'Remaining width (mm)' }).fill('50');
  await page.getByRole('combobox', { name: 'Destination storage location' }).selectOption('3');
  await page.getByRole('textbox', { name: 'Return reason' }).fill('Reusable offcut');
  await page.getByRole('button', { name: 'Review return' }).click();
  await expect(page.getByRole('alert')).toContainText('exceeds the issued dimension');
  await length.fill('100');
  await page.getByRole('button', { name: 'Review return' }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirm Material Return' });
  await expect(confirm).toContainText('5000.000');
  await confirm.getByRole('button', { name: 'Back to Edit' }).click();
  await expect(length).toHaveValue('100');
  await page.getByRole('button', { name: 'Review return' }).click();
  await confirm.getByRole('button', { name: 'Post Material Return' }).click();
  const success = page.getByRole('dialog', { name: 'Material Return Posted' });
  await expect(success).toContainText(remnant.code);
  expect(submitted.remnant).toEqual({ sourceLineId: '52', pieceId: '61', dimensions: { length_mm: '100', width_mm: '50' } });
  expect(submitted).not.toHaveProperty('lines');
  await success.getByRole('link', { name: 'View Remnant Inventory' }).click();
  await page.getByRole('combobox', { name: 'Availability' }).selectOption('available');
  await page.getByRole('combobox', { name: 'Storage Location' }).selectOption('3');
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('code');
  await expect(page.getByRole('link', { name: remnant.code })).toBeVisible();
  expect(filters).toMatchObject({ q: remnant.code, status: 'available', location: '3', sort: 'code' });
  await page.getByRole('link', { name: remnant.code }).click();
  await expect(page.getByRole('heading', { name: remnant.code })).toBeVisible();
  await expect(page.getByText(source.reference, { exact: true })).toBeVisible();
  await expect(page.getByText('1000.000 mm', { exact: true })).toBeVisible();
  await expect(page.getByText('5000.000 mm²', { exact: true })).toBeVisible();
  await page.goto(new URL('/', origin).href);
  await expect(page.getByRole('article').filter({ hasText: 'Available Remnants' })).toContainText('1');
});
~~~~

### New file shared/remnant-geometry.js

~~~~js
import { dimensionLabel, geometryError, productForms, sameDecimal } from './product-validation.js';

export function remnantForm(specification) {
  return productForms.find(form => form.id === specification?.material_form && form.id !== 'other');
}

const decimalPattern = /^\d{1,11}(?:\.\d{1,3})?$/;
const scaled = value => {
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
};
const decimal = value => (value / 1000n).toString() + '.' + (value % 1000n).toString().padStart(3, '0');

export function remnantGeometry(specification, measurements) {
  const form = remnantForm(specification);
  if (!form || !specification.remnant_tracking_enabled) throw new Error('This piece has no supported issued geometry.');
  const editable = form.planar ? ['length_mm', 'width_mm'] : ['length_mm'];
  if (!measurements || typeof measurements !== 'object' || Array.isArray(measurements) ||
      Object.keys(measurements).some(key => !editable.includes(key))) {
    throw new Error('Supply only the measured remaining dimensions.');
  }
  const original = Object.fromEntries(form.fields.map(key => [key, specification[key]]));
  if (form.id === 'square_tube' && specification.height_mm != null && !sameDecimal(original.width_mm, specification.height_mm)) {
    throw new Error('The issued square tube has incompatible outside dimensions.');
  }
  const error = geometryError(form.id, true, specification.material_grade?.trim(), original);
  if (error) throw new Error('Issued geometry is incomplete or invalid. ' + error[1]);
  const dimensions = Object.fromEntries(form.fields.map(key => {
    if (!editable.includes(key)) return [key, decimal(scaled(original[key]))];
    const value = measurements[key];
    const label = dimensionLabel(form.id, key);
    if (typeof value !== 'string' || !decimalPattern.test(value) || scaled(value) === 0n) {
      throw new Error('Enter a positive remaining ' + label.toLowerCase() + ' with up to three decimal places.');
    }
    if (scaled(value) > scaled(original[key])) throw new Error('Remaining ' + label.toLowerCase() + ' exceeds the issued dimension.');
    return [key, decimal(scaled(value))];
  }));
  if (editable.every(key => sameDecimal(dimensions[key], original[key]))) {
    throw new Error('Choose a full unused return when no measured dimension changed.');
  }
  const area = form.planar ? (scaled(dimensions.length_mm) * scaled(dimensions.width_mm) + 500n) / 1000n : null;
  if (area !== null && (area === 0n || area >= 10n ** 20n)) throw new Error('The usable area is outside the supported precision.');
  return {
    shape: form.planar ? 'rectangle' : 'linear',
    dimensions,
    usable_area_mm2: area === null ? null : decimal(area),
    usable_length_mm: form.planar ? null : dimensions.length_mm,
  };
}
~~~~
