# JAVAPRO Stage 4.5.7–4.5.9 development report

## Completion and lifecycle

- **4.5.7 Remnant issuance.** Administrators issue available remnants from Remnant Details. The form shows the source material, dimensions and storage location, captures purpose and optional customer reference and remarks, and requires confirmation. The ledger allocates a `ROUT-` reference and records an issuance event. The locked remnant changes from Available to Issued.
- **4.5.8 Returns and lineage.** Material Returns can search active remnant issuances. A full unused return restores the same remnant to Available at the selected location. A partial return creates one Available child with its own identifier and marks the parent Replaced by children. The child retains the original issued specifications through the root and is measured against the immediate parent's geometry. Remnant Details shows the parent, root, children, and lifecycle records. Issued remnants returned unusable become Disposed.
- **4.5.9 Unusable material and disposal.** Bulk and individually tracked Stock Out items can be returned as unusable. Only the remaining issued allowance can be used. Individually tracked pieces become Disposed. Available remnants can be disposed from their existing details page. Each disposition records a reason, movement and audit, and records a lifecycle event where the item is a remnant. Bulk and piece disposals use return records because the material-events table requires a remnant ID.
- All issuance, subsequent remnant returns, and disposal operations use the shared reference allocator and movement header writer. These operations do not add full-sized movement lines or change full-sized balances. Writes run in one transaction with deterministic locks and consistent duplicate-request replay. Return requests identify the specific unprocessed issuance event, so an older issue cannot return a reissued remnant. Existing Stage 4.4 and Stage 4.5 stock posting and validation remain in use.
- Dashboard Available Remnants follows recorded availability. Returned Products retains its approved distinct-product calculation over posted stock and remnant returns. Disposal movements remain visible in history under their own classification. The eight cards and existing charts are preserved.

## Compatibility corrections and limits

The initial geometry inventory could resolve original material only through a directly issued full-sized piece. Child remnants now follow parent links to the root issued piece, so multi-generation records retain the original name, grade and dimensions when the catalogue changes. The current source return and original Stock Out remain separate references. Return history resolves the product of a remnant return through its source event. Product-specific movement history includes material event and disposal records even when a movement has no full-sized lines.

Child geometry supports measured rectangular sheet or plate and length-only stock retaining the original cross-section. The stage handles one child per partial return, with further generations created through subsequent issuances and returns. Irregular geometry, cutouts, reversals and Stage 4.6 remain gated. No stock or remnant records were deleted or overwritten for test setup on the company database.

## Verification

| Command or check | Result |
| --- | --- |
| `npm.cmd test` | 35 passed. Two opt-in cases skipped by the default command. |
| `node scripts/test-product-stock-mysql.mjs` with `JAVAPRO_MYSQLD` set to the installed MySQL 26.10 executable | 5 passed with scoped permissions on disposable MySQL. Verified authorization, issue replay and concurrency, full returns and stale issue references, multi-generation lineage, excessive and unsupported geometry, available remnant disposal, unusable stock and remnant returns, atomic rollback, Dashboard and movement history, and unchanged full-sized balances and ledger lines. |
| `npm.cmd run test:e2e -- --workers=2` | 20 frontend unit cases and 26 browser cases passed across desktop, tablet and mobile. Thirteen browser cases skipped for credential or viewport requirements. The browser suite used a dedicated loopback static server and isolated API fixtures. |
| `npm.cmd run lint` and `npm.cmd run build` | Passed. No separate type-check command is configured. |
| `npm.cmd run db:check` | All 21 live schema definitions verified. |
| `git -c core.safecrlf=false diff --check` | Passed. |

Live read-only route verification used a test identity at the session boundary and the actual company database for data and permission reads. The local running app rejected an anonymous request to the lifecycle route. No live browser login or live posting was attempted.

## Live reconciliation and permissions

The 17 inspected company table fingerprints and 21 schema definitions matched their starting snapshots. The live database has 366 products, one opening movement, and 348 balances. All 348 balances reconciled to the movement ledger, with zero mismatches or orphaned product and location pairs. There are no live remnant or return records.

The three scoped Workbench grants were verified with read-only permission probes for remnant status and child inserts, material-event origin and destination, and issue-event references in return lines. The live capability endpoint returned posting ready. No additional SQL or grants are required for the supported stage. No migrations, opening imports, commits, or pushes were performed.

## Modified paths

- `backend/src/movements.js`
- `backend/src/material-returns.js`
- `backend/src/remnants.js`
- `backend/src/inventory-read.js`
- `backend/src/server.js`
- `backend/src/validation.js`
- `backend/test/product-stock.mysql.test.js`
- `scripts/test-product-stock-mysql.mjs`
- `frontend/src/App.jsx`
- `frontend/src/MaterialReturns.jsx`
- `frontend/src/RemnantInventory.jsx`
- `frontend/src/api.js`
- `frontend/src/ui.jsx`
- `frontend/src/overview.jsx`
- `frontend/test/remnants.spec.js`
- `backend/src/remnant-lifecycle.js` (new)
- `frontend/src/RemnantActions.jsx` (new)
- `frontend/test/remnant-lifecycle.spec.js` (new)
- `docs/stage-4-5-remnant-lifecycle-report.md` (this report)

## Exact code changes

Before blocks come from the working files at the start of this task, including pre-existing changes where they appear as context. New source files are included in full.

### backend/src/movements.js

**Before**

~~~~js
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment', 'return', 'remnant_return'];
const referencePrefixes = { opening: 'IN', in: 'IN', out: 'OUT', transfer: 'TRF', adjustment: 'ADJ', return: 'RET', remnant_return: 'RET', remnant: 'REM' };
const singaporeDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
export const adjustmentReasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
~~~~

**After**

~~~~js
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
const materialOnlyKinds = ['remnant_out', 'remnant_return', 'disposal'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment', 'return', ...materialOnlyKinds];
const referencePrefixes = { opening: 'IN', in: 'IN', out: 'OUT', transfer: 'TRF', adjustment: 'ADJ',
  return: 'RET', remnant_return: 'RET', remnant_out: 'ROUT', disposal: 'DSP', remnant: 'REM' };
const singaporeDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
export const adjustmentReasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
~~~~

**Before**

~~~~js
function movementLines(kind, lines) {
  if (!ledgerKinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
  if (kind === 'remnant_return') {
    if (!Array.isArray(lines) || lines.length !== 0) throw new HttpError(400, 'Remnant returns do not post full-sized stock.');
    return lines;
  }
~~~~

**After**

~~~~js
function movementLines(kind, lines) {
  if (!ledgerKinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
  if (materialOnlyKinds.includes(kind)) {
    if (!Array.isArray(lines) || lines.length !== 0) throw new HttpError(400, 'Material-only transactions cannot post full-sized stock.');
    return lines;
  }
~~~~

**Before**

~~~~js
  await lockStockProducts(connection, linesToApply.map(line => line.productId));
  const transactionCode = await allocateReference(connection, input.kind);
  const [result] = await connection.execute(
    'INSERT INTO stock_movements (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at,remarks) ' +
    'VALUES (?,?,?,?,?,?,?,COALESCE(?,UTC_TIMESTAMP()),?)',
    [input.kind, input.requestId.toLowerCase(), requestHash, transactionCode, actorId, reference, reason,
      effectiveDate && effectiveDate + ' 00:00:00', input.remarks || null],
  );
  // Check after inserting the unique request ID so a committed retry can
~~~~

**After**

~~~~js
  await lockStockProducts(connection, linesToApply.map(line => line.productId));
  const transactionCode = await allocateReference(connection, input.kind);
  const customer = input.kind === 'remnant_out' && field(input.customerReference, 'Customer reference', 120, { optional: true });
  const [result] = await connection.execute(
    'INSERT INTO stock_movements (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at,remarks' +
    (customer ? ',customer_reference' : '') + ') VALUES (?,?,?,?,?,?,?,COALESCE(?,UTC_TIMESTAMP()),?' + (customer ? ',?' : '') + ')',
    [input.kind, input.requestId.toLowerCase(), requestHash, transactionCode, actorId, reference, reason,
      effectiveDate && effectiveDate + ' 00:00:00', input.remarks || null, ...(customer ? [customer] : [])],
  );
  // Check after inserting the unique request ID so a committed retry can
~~~~

**Before**

~~~~js
    }), JSON.stringify({
      id: String(result.insertId), kind: input.kind, transactionCode, requestId: input.requestId, reason, remarks: input.remarks || null, lines,
    })],
  );
~~~~

**After**

~~~~js
    }), JSON.stringify({
      id: String(result.insertId), kind: input.kind, transactionCode, requestId: input.requestId, reason, remarks: input.remarks || null, lines,
      ...(customer && { customerReference: customer }),
    })],
  );
~~~~

### backend/src/material-returns.js

**Before**

~~~~js
import { db, transaction } from './db.js';
import { balanceVersion, lockStockProducts, maxMovementQuantity, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, requestFields } from './validation.js';
import { productUnits } from '../../shared/product-validation.js';
import { remnantGeometry } from '../../shared/remnant-geometry.js';
~~~~

**After**

~~~~js
import { db, transaction } from './db.js';
import { balanceVersion, lockStockProducts, maxMovementQuantity, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, recordId, requestFields } from './validation.js';
import { productUnits } from '../../shared/product-validation.js';
import { remnantGeometry } from '../../shared/remnant-geometry.js';
~~~~

**Before**

~~~~js
const asPage = value => integer(value ?? 1, 'Page', { max: 100000 });

function recordId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new HttpError(400, 'Select a valid transaction, issue line, or piece.');
  }
  return value;
}

function returnInput(sourceId, body) {
  requestFields(body, ['requestId', 'destinationId', 'reason', 'remarks', 'lines', 'remnant']);
  const common = { sourceId: recordId(sourceId), requestId: movementRequestId(body.requestId),
    destinationId: integer(body.destinationId, 'Destination location', { max: maxBalance }),
    reason: field(body.reason, 'Return reason', 500), remarks: field(body.remarks, 'Remarks', 500, { optional: true }) };
  if (Object.hasOwn(body, 'remnant')) {
    if (Object.hasOwn(body, 'lines')) throw new HttpError(400, 'Review a partial return independently of full returns.');
    requestFields(body.remnant, ['sourceLineId', 'pieceId', 'dimensions']);
    const { sourceLineId, pieceId, dimensions } = body.remnant;
~~~~

**After**

~~~~js
const asPage = value => integer(value ?? 1, 'Page', { max: 100000 });

function returnInput(sourceId, body) {
  requestFields(body, ['requestId', 'destinationId', 'reason', 'remarks', 'lines', 'remnant', 'disposition']);
  const unusable = body.disposition === 'unusable';
  if (Object.hasOwn(body, 'disposition') && !unusable) throw new HttpError(400, 'Select a supported material disposition.');
  const common = { sourceId: recordId(sourceId), requestId: movementRequestId(body.requestId),
    destinationId: integer(body.destinationId, 'Destination location', { max: maxBalance }),
    reason: field(body.reason, 'Return reason', 500), remarks: field(body.remarks, 'Remarks', 500, { optional: true }) };
  if (Object.hasOwn(body, 'remnant')) {
    if (Object.hasOwn(body, 'lines') || unusable) throw new HttpError(400, 'Review a partial return independently of other returns.');
    requestFields(body.remnant, ['sourceLineId', 'pieceId', 'dimensions']);
    const { sourceLineId, pieceId, dimensions } = body.remnant;
~~~~

**Before**

~~~~js
  const pieces = new Set();
  const lines = body.lines.map(line => {
    requestFields(line, ['sourceLineId', 'quantity', 'pieceIds', 'expectedQuantity', 'expectedVersion']);
    const sourceLineId = recordId(line.sourceLineId);
    const base = { sourceLineId,
      expectedQuantity: integer(line.expectedQuantity, 'Stock Before', { min: 0, max: maxBalance }),
      expectedVersion: balanceVersion(line.expectedVersion) };
~~~~

**After**

~~~~js
  const pieces = new Set();
  const lines = body.lines.map(line => {
    requestFields(line, ['sourceLineId', 'quantity', 'pieceIds', ...(unusable ? [] : ['expectedQuantity', 'expectedVersion'])]);
    const sourceLineId = recordId(line.sourceLineId);
    const base = unusable ? { sourceLineId } : { sourceLineId,
      expectedQuantity: integer(line.expectedQuantity, 'Stock Before', { min: 0, max: maxBalance }),
      expectedVersion: balanceVersion(line.expectedVersion) };
~~~~

**Before**

~~~~js
    return { ...base, pieceIds };
  }).sort((a, b) => a.sourceLineId.localeCompare(b.sourceLineId));
  return { ...common, lines };
}

~~~~

**After**

~~~~js
    return { ...base, pieceIds };
  }).sort((a, b) => a.sourceLineId.localeCompare(b.sourceLineId));
  return { ...common, lines, ...(unusable && { unusable }) };
}

~~~~

**Before**

~~~~js
  const issued = new Map((await sourceLines(connection, input.sourceId, input.partial)).map(line => [line.id, line]));
  if (input.partial) return writePartialReturn(connection, input, actor, hash, issued.get(input.lines[0].sourceLineId));
  const restoration = new Map();
  const postedLines = [];
~~~~

**After**

~~~~js
  const issued = new Map((await sourceLines(connection, input.sourceId, input.partial)).map(line => [line.id, line]));
  if (input.partial) return writePartialReturn(connection, input, actor, hash, issued.get(input.lines[0].sourceLineId));
  if (input.unusable) {
    const [[location]] = await connection.execute('SELECT id FROM locations WHERE id=? AND active=TRUE FOR SHARE', [input.destinationId]);
    if (!location) throw new HttpError(400, 'Select an active destination location.');
  }
  const restoration = new Map();
  const postedLines = [];
~~~~

**Before**

~~~~js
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
    const [updated] = await connection.execute(markPieces + '(' + placeholders(pieces) + ')', ['returned_full', ...pieces]);
    if (updated.affectedRows !== pieces.length) throw new HttpError(409, 'An issued piece is no longer eligible for return.');
  }
  await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,after_json,occurred_at)
    VALUES (?,'material_return.posted','material_return',?,?,UTC_TIMESTAMP())`, [actor, id, JSON.stringify({
    sourceId: input.sourceId, postingMovementId: movement.id, reference: movement.reference, destinationId: input.destinationId, lines: postedLines,
  })]);
  return { id, reference: movement.reference, replayed: false };
~~~~

**After**

~~~~js
      if (!line.pieceIds.every(id => eligible.has(id))) throw new HttpError(409, 'An issued piece is no longer eligible for return.');
    }
    if (!input.unusable) {
      const stock = restoration.get(original.product_id) ?? { productId: original.product_id, locationId: input.destinationId,
        delta: 0, expectedQuantity: line.expectedQuantity, expectedVersion: line.expectedVersion };
      if (stock.expectedQuantity !== line.expectedQuantity || stock.expectedVersion !== line.expectedVersion) {
        throw new HttpError(400, 'Refresh destination stock and review the return again.');
      }
      stock.delta += quantity;
      restoration.set(original.product_id, stock);
    }
    if (line.pieceIds) for (const pieceId of line.pieceIds) postedLines.push({ sourceLineId: line.sourceLineId, pieceId, quantity: 1 });
    else postedLines.push({ sourceLineId: line.sourceLineId, pieceId: null, quantity });
  }
  const movement = await writeMovement(connection, { kind: input.unusable ? 'disposal' : 'return', requestId: input.requestId,
    reason: input.reason, remarks: input.remarks, lines: [...restoration.values()] }, actor, hash, true);
  const [receipt] = await connection.execute(returnHeader, [movement.reference, input.sourceId, movement.id, actor, input.reason, movement.id]);
  const id = String(receipt.insertId);
  const disposition = input.unusable ? 'unusable' : 'unused';
  await connection.execute(returnLines + postedLines.map(() => '(?,?,?,?,?,?)').join(','),
    postedLines.flatMap(line => [id, line.sourceLineId, line.pieceId, input.destinationId, line.quantity, disposition]));
  const pieces = postedLines.flatMap(line => line.pieceId ? [line.pieceId] : []);
  if (pieces.length) {
    const [updated] = await connection.execute(markPieces + '(' + placeholders(pieces) + ')', [input.unusable ? 'disposed' : 'returned_full', ...pieces]);
    if (updated.affectedRows !== pieces.length) throw new HttpError(409, 'An issued piece is no longer eligible for return.');
  }
  await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,after_json,occurred_at)
    VALUES (?,'material_return.posted','material_return',?,?,UTC_TIMESTAMP())`, [actor, id, JSON.stringify({
    sourceId: input.sourceId, postingMovementId: movement.id, reference: movement.reference, destinationId: input.destinationId, disposition, lines: postedLines,
  })]);
  return { id, reference: movement.reference, replayed: false };
~~~~

**Before**

~~~~js
        SUM(r.quantity) AS quantity,COUNT(r.issued_unit_id) AS pieces
        FROM material_return_lines r JOIN locations d ON d.id=r.destination_location_id
        LEFT JOIN stock_movement_lines x ON x.id=r.source_movement_line_id LEFT JOIN products p ON p.id=x.product_id
        WHERE r.return_id IN (${placeholders(returns)})
        GROUP BY r.return_id,p.id,p.sku,p.name,p.stock_unit,d.id,d.name,r.disposition ORDER BY r.return_id,p.sku,d.name`,
~~~~

**After**

~~~~js
        SUM(r.quantity) AS quantity,COUNT(r.issued_unit_id) AS pieces
        FROM material_return_lines r JOIN locations d ON d.id=r.destination_location_id
        LEFT JOIN stock_movement_lines x ON x.id=r.source_movement_line_id
        LEFT JOIN material_events e ON e.id=r.source_remnant_issue_event_id LEFT JOIN remnants n ON n.id=e.remnant_id
        LEFT JOIN products p ON p.id=COALESCE(x.product_id,n.product_id)
        WHERE r.return_id IN (${placeholders(returns)})
        GROUP BY r.return_id,p.id,p.sku,p.name,p.stock_unit,d.id,d.name,r.disposition ORDER BY r.return_id,p.sku,d.name`,
~~~~

### backend/src/remnants.js

**Before**

~~~~js
import { db } from './db.js';
import { allocateReference } from './movements.js';
import { field, HttpError, integer } from './validation.js';

const insertRemnant = `INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,status)
  VALUES (?,?,?,?,'available')`;
const insertGeometry = `INSERT INTO remnant_geometries (remnant_id,shape,length_mm,width_mm,thickness_mm,
  usable_area_mm2,usable_length_mm,geometry_json,geometry_hash) VALUES (?,?,?,?,?,?,?,?,?)`;
~~~~

**After**

~~~~js
import { db } from './db.js';
import { allocateReference } from './movements.js';
import { field, HttpError, integer, recordId } from './validation.js';

const insertRemnant = `INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,status)
  VALUES (?,?,?,?,'available')`;
export const insertChildRemnant = `INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,parent_remnant_id,status)
  VALUES (?,?,?,?,?,'available')`;
const insertGeometry = `INSERT INTO remnant_geometries (remnant_id,shape,length_mm,width_mm,thickness_mm,
  usable_area_mm2,usable_length_mm,geometry_json,geometry_hash) VALUES (?,?,?,?,?,?,?,?,?)`;
~~~~

**Before**

~~~~js
}

export async function createRemnant(connection, { productId, sourceLineId, locationId, movementId, actor, remarks, geometry }) {
  const code = await allocateReference(connection, 'remnant');
  const [result] = await connection.execute(insertRemnant, [code, productId, sourceLineId, locationId]);
  const id = String(result.insertId);
  const json = JSON.stringify(geometry);
~~~~

**After**

~~~~js
}

export async function createRemnant(connection, { productId, sourceLineId, locationId, movementId, actor, remarks, geometry, parentId }) {
  const code = await allocateReference(connection, 'remnant');
  const values = [code, productId, sourceLineId, locationId];
  const [result] = await connection.execute(parentId ? insertChildRemnant : insertRemnant, parentId ? [...values, parentId] : values);
  const id = String(result.insertId);
  const json = JSON.stringify(geometry);
~~~~

**Before**

~~~~js
const statuses = ['available', 'issued', 'consumed', 'disposed', 'replaced_by_children'];
const orders = { newest: 'created_at DESC,id DESC', oldest: 'created_at,id', code: 'code,id' };
const from = `FROM remnants r JOIN products p ON p.id=r.product_id JOIN locations l ON l.id=r.location_id
  JOIN material_return_lines x ON x.id=r.source_return_line_id JOIN material_returns rt ON rt.id=x.return_id
  LEFT JOIN material_issue_units u ON u.id=x.issued_unit_id LEFT JOIN remnant_geometries g ON g.remnant_id=r.id`;
const columns = `r.id,r.remnant_code AS code,r.product_id,r.status,r.created_at,r.parent_remnant_id,
  l.name AS location,l.active AS location_active,p.active AS product_active,rt.reference_no AS return_reference,
~~~~

**After**

~~~~js
const statuses = ['available', 'issued', 'consumed', 'disposed', 'replaced_by_children'];
const orders = { newest: 'created_at DESC,id DESC', oldest: 'created_at,id', code: 'code,id' };
export const remnantOrigins = `WITH RECURSIVE origins (id,root_id) AS (
  SELECT id,id FROM remnants WHERE parent_remnant_id IS NULL UNION ALL
  SELECT child.id,origins.root_id FROM remnants child JOIN origins ON origins.id=child.parent_remnant_id
)`;
const from = `FROM remnants r JOIN products p ON p.id=r.product_id JOIN locations l ON l.id=r.location_id
  JOIN origins lineage ON lineage.id=r.id JOIN remnants root ON root.id=lineage.root_id
  JOIN material_return_lines x ON x.id=r.source_return_line_id JOIN material_returns rt ON rt.id=x.return_id
  JOIN material_return_lines original_line ON original_line.id=root.source_return_line_id
  JOIN material_returns original_return ON original_return.id=original_line.return_id
  LEFT JOIN material_issue_units u ON u.id=original_line.issued_unit_id LEFT JOIN remnant_geometries g ON g.remnant_id=r.id`;
const columns = `r.id,r.remnant_code AS code,r.product_id,r.status,r.created_at,r.parent_remnant_id,
  l.name AS location,l.active AS location_active,p.active AS product_active,rt.reference_no AS return_reference,
~~~~

**Before**

~~~~js
    const location = req.query.location ? integer(req.query.location, 'Storage location', { max: 4294967295 }) : null;
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [rows] = await db.execute(`SELECT * FROM (SELECT ${columns} ${from}
      WHERE (?='' OR r.status=?) AND (? IS NULL OR r.location_id=?)) listing
      WHERE (?='' OR LOCATE(?,CONCAT_WS(' ',code,sku,name,REPLACE(material_form,'_',' '),material_grade,return_reference,location))>0)
~~~~

**After**

~~~~js
    const location = req.query.location ? integer(req.query.location, 'Storage location', { max: 4294967295 }) : null;
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [rows] = await db.execute(`${remnantOrigins} SELECT * FROM (SELECT ${columns} ${from}
      WHERE (?='' OR r.status=?) AND (? IS NULL OR r.location_id=?)) listing
      WHERE (?='' OR LOCATE(?,CONCAT_WS(' ',code,sku,name,REPLACE(material_form,'_',' '),material_grade,return_reference,location))>0)
~~~~

**Before**

~~~~js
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
~~~~

**After**

~~~~js
  });
  router.get('/remnants/:id', authenticate, async (req, res) => {
    const id = recordId(req.params.id);
    const [[remnant]] = await db.execute(`${remnantOrigins} SELECT ${columns},u.piece_number,u.specification_json AS original_specification,
      root.id AS root_id,root.remnant_code AS root_code,
      COALESCE(o.transaction_code,NULLIF(o.reference,'')) AS issue_reference,o.effective_at AS issued_at,
      rt.effective_at AS returned_at,rt.purpose AS return_reason ${from}
      JOIN stock_movements o ON o.id=original_return.source_stock_out_id WHERE r.id=?`, [id]);
    if (!remnant) throw new HttpError(404, 'Remnant was not found.');
    const [events] = await db.execute(`SELECT e.id,e.event_type,e.occurred_at,e.remarks,
      COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by,m.transaction_code AS reference,m.reason,m.customer_reference
      FROM material_events e JOIN users u ON u.id=e.actor_user_id JOIN stock_movements m ON m.id=e.movement_id
      WHERE e.remnant_id=? ORDER BY e.occurred_at,e.id`, [id]);
    const [children] = await db.execute('SELECT id,remnant_code AS code,status FROM remnants WHERE parent_remnant_id=? ORDER BY id', [id]);
    res.json({ ...remnant, events, children });
  });
  return router;
~~~~

### backend/src/inventory-read.js

**Before**

~~~~js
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
~~~~

**After**

~~~~js
        (SELECT 1 FROM stock_movement_lines line WHERE line.movement_id=m.id AND line.product_id=?) OR EXISTS
        (SELECT 1 FROM material_events e JOIN remnants n ON n.id=e.remnant_id
          WHERE e.movement_id=m.id AND n.product_id=?) OR EXISTS
        (SELECT 1 FROM material_returns rt JOIN material_return_lines rl ON rl.return_id=rt.id
          JOIN stock_movement_lines src ON src.id=rl.source_movement_line_id
          WHERE rt.posting_movement_id=m.id AND src.product_id=?))
      ORDER BY m.id DESC LIMIT 26 OFFSET ?`, [kind, kind, productId, productId, productId, productId, (page - 1) * 25]);
    const movements = result.slice(0, 25);
    const items = new Map(movements.map(movement => [movement.id, []]));
    const createdRemnants = new Map();
    const unusableItems = new Map();
    const materialMovements = movements.filter(movement => ['remnant_return', 'remnant_out', 'disposal'].includes(movement.kind));
    if (materialMovements.length) {
      const ids = materialMovements.map(row => row.id);
      const [records] = await db.execute(`SELECT e.movement_id,n.id,n.remnant_code AS code,e.event_type AS event
        FROM material_events e JOIN remnants n ON n.id=e.remnant_id
        WHERE e.movement_id IN (${ids.map(() => '?').join(',')}) AND (? IS NULL OR n.product_id=?)
        ORDER BY e.id`, [...ids, productId, productId]);
      for (const record of records) {
        if (!createdRemnants.has(record.movement_id)) createdRemnants.set(record.movement_id, []);
        createdRemnants.get(record.movement_id).push({ id: record.id, code: record.code, event: record.event });
      }
    }
    const disposals = materialMovements.filter(row => row.kind === 'disposal').map(row => row.id);
    if (disposals.length) {
      const [records] = await db.execute(`SELECT r.posting_movement_id AS movement_id,x.id,p.sku,p.name,x.quantity,p.stock_unit
        FROM material_returns r JOIN material_return_lines x ON x.return_id=r.id
        JOIN stock_movement_lines s ON s.id=x.source_movement_line_id JOIN products p ON p.id=s.product_id
        WHERE r.posting_movement_id IN (${disposals.map(() => '?').join(',')}) AND x.disposition='unusable'
          AND (? IS NULL OR p.id=?) ORDER BY x.id`, [...disposals, productId, productId]);
      for (const item of records) {
        if (!unusableItems.has(item.movement_id)) unusableItems.set(item.movement_id, []);
        unusableItems.get(item.movement_id).push(item);
      }
    }
~~~~

**Before**

~~~~js
    }
    res.json({ movements: movements.map(movement => ({ ...movement, lines: items.get(movement.id),
      ...(createdRemnants.has(movement.id) && { remnants: createdRemnants.get(movement.id) }) })), hasNext: result.length > 25 });
  });
  router.get('/reports/reconciliation', authenticate, async (_req, res) => {
~~~~

**After**

~~~~js
    }
    res.json({ movements: movements.map(movement => ({ ...movement, lines: items.get(movement.id),
      ...(createdRemnants.has(movement.id) && { remnants: createdRemnants.get(movement.id) }),
      ...(unusableItems.has(movement.id) && { unusableItems: unusableItems.get(movement.id) }) })), hasNext: result.length > 25 });
  });
  router.get('/reports/reconciliation', authenticate, async (_req, res) => {
~~~~

### backend/src/server.js

**Before**

~~~~js
import { materialReturnsRouter } from './material-returns.js';
import { remnantsRouter } from './remnants.js';

const app = express();
~~~~

**After**

~~~~js
import { materialReturnsRouter } from './material-returns.js';
import { remnantsRouter } from './remnants.js';
import { remnantLifecycleRouter } from './remnant-lifecycle.js';

const app = express();
~~~~

**Before**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

**After**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

### backend/src/validation.js

**Before**

~~~~js
}


export function username(value) {
~~~~

**After**

~~~~js
}

export function recordId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new HttpError(400, 'Select a valid transaction, issue line, or material record.');
  }
  return value;
}

export function username(value) {
~~~~

### backend/test/product-stock.mysql.test.js

**Before**

~~~~js
import { materialReturnsRouter } from '../src/material-returns.js';
import { remnantsRouter } from '../src/remnants.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**After**

~~~~js
import { materialReturnsRouter } from '../src/material-returns.js';
import { remnantsRouter } from '../src/remnants.js';
import { remnantLifecycleRouter } from '../src/remnant-lifecycle.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**Before**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**After**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**Before**

~~~~js
      assert.equal(afterDashboard.returnedProducts, beforeDashboard.returnedProducts + 1);
    });
  });
~~~~

**After**

~~~~js
      assert.equal(afterDashboard.returnedProducts, beforeDashboard.returnedProducts + 1);
    });

    await t.test('remnant issuance, returns, lineage and disposal keep the full-sized ledger unchanged', async () => {
      assert.equal((await get('/remnant-lifecycle')).canManage, true);
      const [root, secondRoot] = (await get('/remnants?q=REM-TRK&status=available&sort=code')).remnants;
      const productId = root.product_id;
      const stockBefore = await get('/inventory?productId=' + productId);
      const ledgerBefore = (await ledgerCounts())[2];
      const dashboardBefore = await get('/dashboard');
      const action = (row, type, payload, cookie) => send('/remnants/' + row.id + '/' + type, payload, cookie);
      const body = (extra = {}) => ({ requestId: randomUUID(), reason: 'Lifecycle verification', ...extra });
      const issueOf = async row => (await get('/remnant-issues?q=' + row.code)).issues.find(issue => issue.code === row.code);
      const issueBody = body({ customerReference: 'Workshop project' });
      assert.equal((await action(root, 'issue', issueBody, '')).status, 401);
      assert.equal((await action(root, 'issue', issueBody, staff)).status, 403);
      assert.equal((await action(root, 'issue', { ...issueBody, reason: '' })).status, 400);
      const concurrent = await Promise.all([action(root, 'issue', issueBody), action(root, 'issue', body())]);
      assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
      const issued = await issueOf(root);
      assert.equal(issued.customer_reference, 'Workshop project');
      assert.match(issued.reference, /^ROUT-\d+$/);
      assert.equal((await action(root, 'issue', concurrent[0].status === 201 ? issueBody : body())).status, concurrent[0].status === 201 ? 200 : 409);
      assert.equal((await get('/dashboard')).availableRemnants, dashboardBefore.availableRemnants - 1);
      const returnBody = (issue, disposition, extra = {}) => body({ issueEventId: issue.id, destinationId: location.insertId, disposition, ...extra });
      const full = returnBody(issued, 'unused');
      assert.equal((await action(root, 'return', { ...full, destinationId: inactive.insertId })).status, 400);
      const returned = await Promise.all([action(root, 'return', full), action(root, 'return', full)]);
      assert.deepEqual(returned.map(response => response.status).sort(), [200, 201]);
      const restored = await get('/remnants/' + root.id);
      assert.equal(restored.status, 'available');
      assert.equal(restored.location, 'Test Rack');
      assert.deepEqual(restored.geometry, root.geometry);
      assert.deepEqual(restored.children, []);
      assert.equal((await action(root, 'issue', body())).status, 201);
      const newIssue = await issueOf(root);
      assert.notEqual(newIssue.id, issued.id);
      assert.equal((await action(root, 'return', returnBody(issued, 'unused'))).status, 409);
      assert.equal((await action(root, 'return', returnBody(newIssue, 'remnant', { dimensions: { length_mm: '200', width_mm: '15' } }))).status, 400);
      assert.equal((await action(root, 'return', returnBody(newIssue, 'remnant', { dimensions: { length_mm: '20', width_mm: '15', cutouts: [] } }))).status, 400);
      const partial = async (row, issue, length) => {
        const response = await action(row, 'return', returnBody(issue, 'remnant', { dimensions: { length_mm: length, width_mm: '15' } }));
        assert.equal(response.status, 201);
        const receipt = await response.json();
        return (await get('/remnants?q=' + receipt.remnant)).remnants.find(item => item.code === receipt.remnant);
      };
      const child = await partial(root, newIssue, '60');
      assert.equal(child.parent_remnant_id, root.id);
      assert.equal((await action(child, 'issue', body())).status, 201);
      const grandchild = await partial(child, await issueOf(child), '20');
      const detail = await get('/remnants/' + grandchild.id);
      assert.equal(detail.root_id, root.id);
      assert.equal(detail.parent_remnant_id, child.id);
      assert.equal(detail.original_specification.length_mm, '1000.000');
      assert.equal((await get('/remnants/' + root.id)).status, 'replaced_by_children');
      assert.equal((await get('/remnants/' + child.id)).children[0].id, grandchild.id);
      assert.equal((await action(child, 'dispose', body())).status, 409);
      assert.equal((await action(grandchild, 'dispose', body({ remarks: 'Test geometry rollback' }))).status, 500);
      assert.equal((await get('/remnants/' + grandchild.id)).status, 'available');
      assert.equal((await action(grandchild, 'dispose', body())).status, 201);
      assert.equal((await get('/remnants/' + grandchild.id)).status, 'disposed');
      assert.equal((await action(grandchild, 'dispose', body())).status, 409);
      assert.equal((await action(secondRoot, 'issue', body())).status, 201);
      assert.equal((await action(secondRoot, 'return', returnBody(await issueOf(secondRoot), 'unusable'))).status, 201);
      assert.equal((await get('/remnants/' + secondRoot.id)).status, 'disposed');
      const history = (await get('/movements?productId=' + productId)).movements.filter(row => ['remnant_out', 'remnant_return', 'disposal'].includes(row.kind));
      assert.ok(history.some(row => row.remnants?.some(item => item.code === grandchild.code && item.event === 'disposed')));
      assert.ok(history.every(row => row.lines.length === 0));
      assert.deepEqual(await get('/inventory?productId=' + productId), stockBefore);
      assert.equal((await ledgerCounts())[2], ledgerBefore);
      assert.equal((await get('/dashboard')).availableRemnants, dashboardBefore.availableRemnants - 2);
      assert.equal((await get('/dashboard')).returnedProducts, dashboardBefore.returnedProducts);
    });

    await t.test('unusable ordinary stock and tracked pieces consume only the issued allowance', async () => {
      const tracked = (await get('/products?q=REM-TRK')).products[0];
      const bulk = (await get('/products?q=RETURN-BULK')).products[0];
      const out = await send('/movements', { kind: 'out', requestId: randomUUID(), reason: 'Material lifecycle fixture',
        lines: [{ productId: tracked.id, locationId: location.insertId, quantity: 1 }, { productId: bulk.id, locationId: location.insertId, quantity: 2 }] });
      assert.equal(out.status, 201);
      const path = '/material-returns/sources/' + (await out.json()).id;
      const { lines } = await get(path);
      const ordinary = lines.find(line => line.product_id === bulk.id);
      const piece = lines.find(line => line.product_id === tracked.id);
      const request = { requestId: randomUUID(), destinationId: newRack.insertId, reason: 'Damaged at job site', disposition: 'unusable',
        lines: [{ sourceLineId: ordinary.id, quantity: 1 }, { sourceLineId: piece.id, pieceIds: [piece.pieces[0].id] }] };
      const before = await Promise.all([get('/inventory?productId=' + tracked.id), get('/inventory?productId=' + bulk.id)]);
      assert.equal((await send(path, { ...request, lines: [{ sourceLineId: ordinary.id, quantity: 3 }] })).status, 409);
      const results = await Promise.all([send(path, request), send(path, request)]);
      assert.deepEqual(results.map(response => response.status).sort(), [200, 201]);
      const receipt = await results[0].json();
      assert.match(receipt.reference, /^DSP-\d+$/);
      const refreshed = (await get(path)).lines;
      assert.equal(refreshed.find(line => line.id === ordinary.id).remaining, 1);
      assert.equal(refreshed.find(line => line.id === piece.id).pieces[0].status, 'disposed');
      assert.equal((await send(path, { ...request, requestId: randomUUID() })).status, 409);
      const history = await get('/material-returns');
      assert.ok(history.returns.find(row => row.reference === receipt.reference).lines.every(line => line.disposition === 'unusable'));
      const disposal = (await get('/movements?productId=' + bulk.id)).movements.find(row => row.reference === receipt.reference);
      assert.deepEqual(disposal.lines, []);
      assert.deepEqual(disposal.unusableItems.map(row => [row.sku, row.quantity]), [[bulk.sku, 1]]);
      assert.deepEqual(await Promise.all([get('/inventory?productId=' + tracked.id), get('/inventory?productId=' + bulk.id)]), before);
    });
  });
~~~~

### scripts/test-product-stock-mysql.mjs

**Before**

~~~~mjs
  reference_sequences: 'INSERT (sequence_key,next_value), UPDATE (next_value)',
  stock_balances: 'INSERT (location_id,product_id,quantity,has_movement,version), UPDATE (quantity,has_movement,version)',
  stock_movements: 'INSERT (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at,created_at,reversal_of,remarks)',
  stock_movement_lines: 'INSERT (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after)',
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
  material_returns: 'INSERT (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,purpose,effective_at)',
  material_issue_units: 'INSERT (source_movement_line_id,piece_number,specification_json), UPDATE (unit_status)',
  material_return_lines: 'INSERT (return_id,source_movement_line_id,issued_unit_id,destination_location_id,quantity,disposition)',
  remnants: 'INSERT (remnant_code,product_id,source_return_line_id,location_id,status)',
  remnant_geometries: 'INSERT (remnant_id,shape,length_mm,width_mm,thickness_mm,usable_area_mm2,usable_length_mm,geometry_json,geometry_hash)',
  material_events: 'INSERT (remnant_id,movement_id,actor_user_id,event_type,to_location_id,remarks)',
};

~~~~

**After**

~~~~mjs
  reference_sequences: 'INSERT (sequence_key,next_value), UPDATE (next_value)',
  stock_balances: 'INSERT (location_id,product_id,quantity,has_movement,version), UPDATE (quantity,has_movement,version)',
  stock_movements: 'INSERT (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at,created_at,reversal_of,remarks,customer_reference)',
  stock_movement_lines: 'INSERT (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after)',
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
  material_returns: 'INSERT (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,purpose,effective_at)',
  material_issue_units: 'INSERT (source_movement_line_id,piece_number,specification_json), UPDATE (unit_status)',
  material_return_lines: 'INSERT (return_id,source_movement_line_id,source_remnant_issue_event_id,issued_unit_id,destination_location_id,quantity,disposition)',
  remnants: 'INSERT (remnant_code,product_id,source_return_line_id,location_id,status,parent_remnant_id), UPDATE (status,location_id,updated_at)',
  remnant_geometries: 'INSERT (remnant_id,shape,length_mm,width_mm,thickness_mm,usable_area_mm2,usable_length_mm,geometry_json,geometry_hash)',
  material_events: 'INSERT (remnant_id,movement_id,actor_user_id,event_type,from_location_id,to_location_id,remarks)',
};

~~~~

### frontend/src/App.jsx

**Before**

~~~~jsx
      <Route path="/returns" element={<MaterialReturns admin={admin} />} />
      <Route path="/remnants" element={<RemnantInventory />} />
      <Route path="/remnants/:id" element={<RemnantDetails />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
      <Route path="/stock" element={<LegacyStock />} />
~~~~

**After**

~~~~jsx
      <Route path="/returns" element={<MaterialReturns admin={admin} />} />
      <Route path="/remnants" element={<RemnantInventory />} />
      <Route path="/remnants/:id" element={<RemnantDetails admin={admin} />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
      <Route path="/stock" element={<LegacyStock />} />
~~~~

### frontend/src/MaterialReturns.jsx

**Before**

~~~~jsx
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { RecordedGeometry } from './MaterialPreview.jsx';

const sourcePath = '/material-returns/sources';
~~~~

**After**

~~~~jsx
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { RecordedGeometry } from './MaterialPreview.jsx';
import { IssuedRemnantReturns } from './RemnantActions.jsx';

const sourcePath = '/material-returns/sources';
~~~~

**Before**

~~~~jsx

export function MaterialReturns({ admin }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
~~~~

**After**

~~~~jsx

export function MaterialReturns({ admin }) {
  const [workflow, setWorkflow] = useState('stock');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
~~~~

**Before**

~~~~jsx
  }
  return <Page title="Material Returns" detail="Return unused bulk stock or individually tracked pieces against an original Stock Out.">
    <section className="panel stack" aria-label="Original Stock Out">
      <label>Search original Stock Out<input type="search" placeholder="Reference, customer, reason, or processed by"
~~~~

**After**

~~~~jsx
  }
  return <Page title="Material Returns" detail="Return unused bulk stock or individually tracked pieces against an original Stock Out.">
    <div className="actions spaced" aria-label="Return source">
      <button type="button" className={workflow === 'stock' ? 'primary' : undefined} aria-pressed={workflow === 'stock'}
        onClick={() => setWorkflow('stock')}>Original Stock Out</button>
      <button type="button" className={workflow === 'remnants' ? 'primary' : undefined} aria-pressed={workflow === 'remnants'}
        onClick={() => setWorkflow('remnants')}>Issued Remnants</button>
    </div>
    {workflow === 'stock' ? <>
    <section className="panel stack" aria-label="Original Stock Out">
      <label>Search original Stock Out<input type="search" placeholder="Reference, customer, reason, or processed by"
~~~~

**Before**

~~~~jsx
    </section>
    {source && <ReturnEditor key={source} sourceId={source} readiness={history} admin={admin} lookups={lookups} onPosted={refresh} />}
    <section className="panel spaced" aria-label="Material Return History">
      <h2>Material Return History</h2>
~~~~

**After**

~~~~jsx
    </section>
    {source && <ReturnEditor key={source} sourceId={source} readiness={history} admin={admin} lookups={lookups} onPosted={refresh} />}
    </> : <IssuedRemnantReturns admin={admin} lookups={lookups} onPosted={refresh} />}
    <section className="panel spaced" aria-label="Material Return History">
      <h2>Material Return History</h2>
~~~~

**Before**

~~~~jsx
    const lines = [];
    const summary = new Map();
    let pieceCount = 0;
    for (const line of data.lines) {
~~~~

**After**

~~~~jsx
    const lines = [];
    const summary = new Map();
    const unusable = method === 'unusable';
    let pieceCount = 0;
    for (const line of data.lines) {
~~~~

**Before**

~~~~jsx
        before: balance.quantity, returned: 0 };
      item.returned += quantity;
      if (item.returned > 2147483647 || item.before + item.returned > 4294967295) return setError('The return exceeds the supported stock limit for ' + line.sku + '.');
      summary.set(line.product_id, item);
      lines.push({ sourceLineId: line.id, expectedQuantity: balance.quantity, expectedVersion: balance.version,
        ...(line.tracked ? { pieceIds: selected } : { quantity }) });
    }
    if (!lines.length) return setError('Enter a return quantity or select eligible issued pieces.');
    if (pieceCount > 1000 || lines.length > 100) return setError('Return at most 1,000 pieces or 100 issue lines per posting.');
    const body = { ...details, lines };
    confirmReturn(body, {
      message: 'Confirm the unused stock being restored to ' + location.name + '.',
      children: <>
        <p>Original Stock Out {data.source.reference || '#' + sourceId} · {body.reason}</p>
        <Table label="Return balance preview" columns={['SKU', 'Product Name', 'Stock Before', 'Quantity to Return', 'Stock After', 'Stock Unit']}
          rows={[...summary.values()].map(item => ({ key: item.key, cells: [item.sku, item.name, number(item.before),
            number(item.returned), number(item.before + item.returned), item.unit] }))} />
        {body.remarks && <p>{body.remarks}</p>}
      </>,
~~~~

**After**

~~~~jsx
        before: balance.quantity, returned: 0 };
      item.returned += quantity;
      if (!unusable && (item.returned > 2147483647 || item.before + item.returned > 4294967295)) return setError('The return exceeds the supported stock limit for ' + line.sku + '.');
      summary.set(line.product_id, item);
      lines.push({ sourceLineId: line.id, ...(!unusable && { expectedQuantity: balance.quantity, expectedVersion: balance.version }),
        ...(line.tracked ? { pieceIds: selected } : { quantity }) });
    }
    if (!lines.length) return setError('Enter a return quantity or select eligible issued pieces.');
    if (pieceCount > 1000 || lines.length > 100) return setError('Return at most 1,000 pieces or 100 issue lines per posting.');
    const body = { ...details, lines, ...(unusable && { disposition: 'unusable' }) };
    confirmReturn(body, {
      message: unusable ? 'Record these issued materials as unusable. Full-sized stock quantities will stay the same.' :
        'Confirm the unused stock being restored to ' + location.name + '.',
      children: <>
        <p>Original Stock Out {data.source.reference || '#' + sourceId} · {body.reason}</p>
        <Table label="Return balance preview" columns={['SKU', 'Product Name', 'Stock Before', 'Quantity to Return', 'Stock After', 'Stock Unit']}
          rows={[...summary.values()].map(item => ({ key: item.key, cells: [item.sku, item.name, number(item.before),
            number(item.returned), number(item.before + (unusable ? 0 : item.returned)), item.unit] }))} />
        {body.remarks && <p>{body.remarks}</p>}
      </>,
~~~~

**Before**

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
~~~~

**After**

~~~~jsx
      <p>{data.source.reference || '#' + sourceId} · {displayDate(data.source.effective_at)} · {data.source.processed_by}
        {data.source.external_reference && ' · External Reference No. ' + data.source.external_reference}</p>
      <label>Return condition
        <select aria-label="Return condition" value={method} onChange={event => { setMethod(event.target.value); setError(''); }}>
          <option value="full">Full unused return</option>
          <option value="partial" disabled={!canCreate || !data.lines.some(line => line.tracked && line.eligible && line.remaining)}>Partial reusable return</option>
          <option value="unusable">Unusable return</option>
        </select>
      </label>
      {admin && canPost && !canCreate && readiness.data?.canCreateRemnant === false &&
        <Notice message="Partial returns are awaiting remnant creation permissions." />}
~~~~

### frontend/src/RemnantInventory.jsx

**Before**

~~~~jsx
import { Badge, Data, Page, Pager, Table, displayDate } from './ui.jsx';
import { RecordedGeometry } from './MaterialPreview.jsx';
import { dimensionLabel, productForms } from '../../shared/product-validation.js';

~~~~

**After**

~~~~jsx
import { Badge, Data, Page, Pager, Table, displayDate } from './ui.jsx';
import { RecordedGeometry } from './MaterialPreview.jsx';
import { RemnantActions } from './RemnantActions.jsx';
import { dimensionLabel, productForms } from '../../shared/product-validation.js';

~~~~

**Before**

~~~~jsx
}

export function RemnantDetails() {
  const { id } = useParams();
  const { state: navigation } = useLocation();
~~~~

**After**

~~~~jsx
}

export function RemnantDetails({ admin }) {
  const { id } = useParams();
  const { state: navigation } = useLocation();
~~~~

**Before**

~~~~jsx
          <RecordedGeometry geometry={recorded(row)} form={row.material_form} />
        </section>
        <section className="panel"><h2>Original material specifications</h2>
          {form ? <RecordedGeometry geometry={{ shape: form.planar ? 'rectangle' : 'linear', dimensions: original }} form={form.id} />
~~~~

**After**

~~~~jsx
          <RecordedGeometry geometry={recorded(row)} form={row.material_form} />
        </section>
        {admin && row.status === 'available' && Boolean(row.location_active) && <RemnantActions key={row.id} remnant={row} onPosted={state.retry} />}
        {(row.parent_remnant_id || row.children?.length > 0) && <section className="panel">
          <h2>Remnant lineage</h2>
          {row.parent_remnant_id && row.root_code && <p>Original remnant <Link to={'/remnants/' + row.root_id}>{row.root_code}</Link></p>}
          {row.children?.length > 0 && <ul>{row.children.map(child => <li key={child.id}>
            <Link to={'/remnants/' + child.id}>{child.code}</Link> · {statuses[child.status]}
          </li>)}</ul>}
        </section>}
        <section className="panel"><h2>Original material specifications</h2>
          {form ? <RecordedGeometry geometry={{ shape: form.planar ? 'rectangle' : 'linear', dimensions: original }} form={form.id} />
~~~~

**Before**

~~~~jsx
            <div><dt>Return reason</dt><dd>{optional(row.return_reason)}</dd></div>
          </dl>
          <Table label="Remnant events" columns={['Transaction Date', 'Event', 'Reference No.', 'Processed By', 'Remarks']}
            rows={row.events.map(event => ({ key: event.id, cells: [displayDate(event.occurred_at),
              event.event_type.replaceAll('_', ' '), optional(event.reference), event.processed_by, optional(event.remarks)] }))} />
        </section>
      </div>;
~~~~

**After**

~~~~jsx
            <div><dt>Return reason</dt><dd>{optional(row.return_reason)}</dd></div>
          </dl>
          <Table label="Remnant events" columns={['Transaction Date', 'Event', 'Reference No.', 'Processed By', 'Purpose / Reason', 'Customer', 'Remarks']}
            rows={row.events.map(event => ({ key: event.id, cells: [displayDate(event.occurred_at),
              event.event_type.replaceAll('_', ' '), optional(event.reference), event.processed_by,
              optional(event.reason), optional(event.customer_reference), optional(event.remarks)] }))} />
        </section>
      </div>;
~~~~

### frontend/src/api.js

**Before**

~~~~js
  if (resource === '/remnants') return typeof data.hasNext === 'boolean' && list(data.remnants, remnant);
  if (/^\/remnants\/\d+$/.test(resource)) return remnant(data) && list(data.events, row => row && identifier(row.id) && timestamp(row.occurred_at));
  if (method === 'POST' && /^\/(?:products\/\d+\/)?movements$/.test(resource)) return identifier(data.id);
  if (method !== 'GET') return true;
~~~~

**After**

~~~~js
  if (resource === '/remnants') return typeof data.hasNext === 'boolean' && list(data.remnants, remnant);
  if (/^\/remnants\/\d+$/.test(resource)) return remnant(data) && list(data.events, row => row && identifier(row.id) && timestamp(row.occurred_at));
  if (/^\/remnants\/\d+\/(issue|dispose|return)$/.test(resource)) return identifier(data.id) && typeof data.reference === 'string';
  if (resource === '/remnant-lifecycle') return typeof data.canManage === 'boolean';
  if (resource === '/remnant-issues') return typeof data.hasNext === 'boolean' &&
    list(data.issues, row => returnSource(row) && identifier(row.remnant_id) && typeof row.code === 'string');
  if (method === 'POST' && /^\/(?:products\/\d+\/)?movements$/.test(resource)) return identifier(data.id);
  if (method !== 'GET') return true;
~~~~

### frontend/src/ui.jsx

**Before**

~~~~jsx
  return: 'Material Return',
  remnant_return: 'Partial Material Return',
  transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment',
~~~~

**After**

~~~~jsx
  return: 'Material Return',
  remnant_return: 'Partial Material Return',
  remnant_out: 'Remnant Issue',
  transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment',
~~~~

### frontend/src/overview.jsx

**Before**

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

**After**

~~~~jsx
          rows={data.movements.map(row => ({ key: row.id, cells: [row.reference || '#' + row.id, movementLabel(row.kind),
            displayDate(row.effective_at), row.username,
            <details><summary>{row.lines.length ? 'View ' + row.lines.length + (row.lines.length === 1 ? ' line' : ' lines') : 'View Details'}</summary>
              <ul>{row.lines.map(line => <li key={line.id ?? line.sku + ':' + line.location}>{line.sku}{line.name && ' · ' + line.name} · {line.location} · {line.quantity_delta > 0 ? '+' : ''}{line.quantity_delta}
                {line.stock_unit && ' ' + line.stock_unit}
                {line.stock_before != null && <> · Stock Before {number(line.stock_before)} · Stock After {number(line.stock_after)}</>}</li>)}</ul>
              {row.reason && <p>{row.reason}</p>}
              {row.remnants?.map(remnant => <p key={remnant.id + ':' + remnant.event}>
                <Link to={'/remnants/' + remnant.id}>{remnant.code}</Link> · {remnant.event}
              </p>)}
              {row.unusableItems?.map(item => <p key={item.id}>{item.sku} · {item.name} · Quantity scrapped {number(item.quantity)} {item.stock_unit}</p>)}
              {row.remarks && <p>{row.remarks}</p>}
              {row.reversal_of && <p>Reverses #{row.reversal_of}</p>}
~~~~

### frontend/test/remnants.spec.js

**Before**

~~~~js
    if (pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (pathname === '/api/lookups') return json({ categories: [], locations: [{ id: 3, name: 'Rack A', active: 1 }] });
    if (pathname === '/api/material-returns/sources') return json({ sources: [source], hasNext: false });
    if (pathname === '/api/material-returns') return json({ returns: [], hasNext: false, canPost: true, canCreateRemnant: true });
~~~~

**After**

~~~~js
    if (pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (pathname === '/api/lookups') return json({ categories: [], locations: [{ id: 3, name: 'Rack A', active: 1 }] });
    if (pathname === '/api/remnant-lifecycle') return json({ canManage: true });
    if (pathname === '/api/material-returns/sources') return json({ sources: [source], hasNext: false });
    if (pathname === '/api/material-returns') return json({ returns: [], hasNext: false, canPost: true, canCreateRemnant: true });
~~~~

### New file backend/src/remnant-lifecycle.js

~~~~js
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { movementRequestId, writeMovement } from './movements.js';
import { canCreateRemnant, createRemnant, insertChildRemnant, remnantOrigins } from './remnants.js';
import { field, HttpError, integer, recordId, requestFields } from './validation.js';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { sameDecimal } from '../../shared/product-validation.js';

const updateRemnant = 'UPDATE remnants SET status=?,location_id=?,updated_at=UTC_TIMESTAMP() WHERE id=?';
const logEvent = `INSERT INTO material_events (remnant_id,movement_id,actor_user_id,event_type,from_location_id,to_location_id,remarks)
  VALUES (?,?,?,?,?,?,?)`;
const insertReturn = `INSERT INTO material_returns (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,purpose,effective_at)
  VALUES (?,?,?,?,?,(SELECT effective_at FROM stock_movements WHERE id=?))`;
const insertLine = `INSERT INTO material_return_lines (return_id,source_remnant_issue_event_id,destination_location_id,quantity,disposition)
  VALUES (?,?,?,1,?)`;
const dispositions = ['unused', 'remnant', 'unusable'];

async function canManage() {
  try {
    await db.execute('EXPLAIN ' + updateRemnant, ['available', 0, '0']);
    await db.execute('EXPLAIN ' + logEvent, ['0', '0', 0, 'issued', 0, null, null]);
    await db.execute('EXPLAIN ' + insertLine, ['0', '0', 0, 'unused']);
    await db.execute('EXPLAIN ' + insertChildRemnant, ['REM-CHECK', 0, '0', 0, '0']);
    return await canCreateRemnant();
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
  }
}

function inputFor(action, id, body) {
  const keys = ['requestId', 'reason', 'remarks'];
  const extra = action === 'issue' ? ['customerReference'] :
    action === 'return' ? ['issueEventId', 'destinationId', 'disposition', 'dimensions'] : [];
  requestFields(body, [...keys, ...extra]);
  const input = { action, id: recordId(id), requestId: movementRequestId(body.requestId), reason: field(body.reason, 'Reason', 500),
    remarks: field(body.remarks, 'Remarks', 500, { optional: true }) };
  if (action === 'issue') return { ...input, customerReference: field(body.customerReference, 'Customer reference', 120, { optional: true }) };
  if (action !== 'return') return input;
  if (!dispositions.includes(body.disposition)) throw new HttpError(400, 'Select a valid return condition.');
  if (body.disposition === 'remnant') requestFields(body.dimensions, ['length_mm', 'width_mm']);
  else if (Object.hasOwn(body, 'dimensions')) throw new HttpError(400, 'Dimensions apply only to a partial reusable return.');
  return { ...input, issueEventId: recordId(body.issueEventId), disposition: body.disposition,
    destinationId: integer(body.destinationId, 'Destination', { max: 4294967295 }),
    ...(body.disposition === 'remnant' && { dimensions: Object.fromEntries(Object.entries(body.dimensions).sort()) }) };
}

async function verifyGeometry(connection, current, dimensions) {
  const [[row]] = await connection.execute(`${remnantOrigins}
    SELECT u.specification_json AS original FROM origins o JOIN remnants root ON root.id=o.root_id
    JOIN material_return_lines x ON x.id=root.source_return_line_id JOIN material_issue_units u ON u.id=x.issued_unit_id
    WHERE o.id=?`, [current.id]);
  const original = row?.original;
  const form = remnantForm(original);
  const geometry = current.geometry_json;
  if (!form || !geometry || current.geometry_version !== 1 || !geometry.dimensions ||
      geometry.shape !== (form.planar ? 'rectangle' : 'linear')) {
    throw new HttpError(409, 'This remnant has no supported recorded geometry or original specification.');
  }
  const keys = form.planar ? ['length_mm', 'width_mm'] : ['length_mm'];
  try {
    const measured = Object.fromEntries(keys.map(key => [key, geometry.dimensions[key]]));
    const verified = remnantGeometry(original, measured);
    if (form.fields.some(key => !sameDecimal(verified.dimensions[key], geometry.dimensions[key]))) {
      throw new Error('The remnant cross-section differs from the original material.');
    }
    if (dimensions) return remnantGeometry({ ...original, ...verified.dimensions }, dimensions);
  } catch (error) { throw new HttpError(dimensions ? 400 : 409, error.message); }
}

async function replay(reader, input, hash) {
  const [[row]] = await reader.execute(`SELECT m.id,m.transaction_code AS reference,m.request_hash,
    (SELECT n.remnant_code FROM material_events e JOIN remnants n ON n.id=e.remnant_id
      WHERE e.movement_id=m.id AND e.event_type='created' LIMIT 1) AS remnant
    FROM stock_movements m WHERE m.request_id=?`, [input.requestId]);
  if (!row) return null;
  if (row.request_hash !== hash) throw new HttpError(409, 'This request ID belongs to a different posting.');
  return { id: String(row.id), reference: row.reference, replayed: true, ...(row.remnant && { remnant: row.remnant }) };
}

async function openIssue(connection, input) {
  const [[issue]] = await connection.execute(`SELECT e.id,e.movement_id,
      EXISTS(SELECT 1 FROM material_return_lines x WHERE x.source_remnant_issue_event_id=e.id) AS processed,
      EXISTS(SELECT 1 FROM stock_movements rev WHERE rev.reversal_of=m.id) AS reversed
    FROM material_events e JOIN stock_movements m ON m.id=e.movement_id
    WHERE e.remnant_id=? AND e.event_type='issued' AND m.kind='remnant_out'
    ORDER BY e.id DESC LIMIT 1`, [input.id]);
  if (String(issue?.id) !== input.issueEventId || Number(issue.processed) || Number(issue.reversed)) {
    throw new HttpError(409, 'Select the current unprocessed remnant issuance.');
  }
  return issue;
}

async function postLifecycle(connection, input, actor, hash) {
  const [[row]] = await connection.execute('SELECT id,product_id,status,location_id FROM remnants WHERE id=? FOR UPDATE', [input.id]);
  if (!row) throw new HttpError(404, 'Remnant was not found.');
  const existing = await replay(connection, input, hash);
  if (existing) return existing;
  const returning = input.action === 'return';
  if (row.status !== (returning ? 'issued' : 'available')) throw new HttpError(409, 'The remnant is no longer eligible for this action.');
  const destination = returning ? input.destinationId : row.location_id;
  const [[location]] = await connection.execute('SELECT id FROM locations WHERE id=? AND active=TRUE FOR SHARE', [destination]);
  if (!location) throw new HttpError(400, 'Select an active storage location.');
  const issue = returning ? await openIssue(connection, input) : null;
  let childGeometry;
  if (input.action === 'issue' || input.disposition === 'remnant') {
    const [[geometry]] = await connection.execute(`SELECT g.geometry_json,g.geometry_version,p.active FROM remnants r
      JOIN products p ON p.id=r.product_id LEFT JOIN remnant_geometries g ON g.remnant_id=r.id WHERE r.id=? FOR SHARE`, [input.id]);
    if (!geometry.active) throw new HttpError(409, 'The remnant product is inactive.');
    childGeometry = await verifyGeometry(connection, { ...geometry, id: input.id }, input.dimensions);
  }
  const replaced = input.disposition === 'remnant';
  const issuing = input.action === 'issue';
  const disposed = input.action === 'dispose' || input.disposition === 'unusable';
  const kind = issuing ? 'remnant_out' : disposed ? 'disposal' : 'remnant_return';
  const nextStatus = issuing ? 'issued' : disposed ? 'disposed' : replaced ? 'replaced_by_children' : 'available';
  const event = issuing ? 'issued' : disposed ? 'disposed' : replaced ? 'replaced' : 'returned';
  const movement = await writeMovement(connection, { ...input, kind, lines: [] }, actor, hash, true);
  let child;
  let returnId;
  if (returning) {
    const [receipt] = await connection.execute(insertReturn, [movement.reference, issue.movement_id, movement.id, actor, input.reason, movement.id]);
    returnId = String(receipt.insertId);
    const [line] = await connection.execute(insertLine, [returnId, input.issueEventId, destination, input.disposition]);
    if (replaced) child = await createRemnant(connection, { productId: row.product_id, sourceLineId: String(line.insertId), parentId: input.id,
      locationId: destination, movementId: movement.id, actor, remarks: input.remarks, geometry: childGeometry });
  }
  const newLocation = replaced ? row.location_id : destination;
  await connection.execute(updateRemnant, [nextStatus, newLocation, input.id]);
  await connection.execute(logEvent, [input.id, movement.id, actor, event, returning ? null : row.location_id,
    returning && !replaced ? destination : null, input.remarks || null]);
  await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)
    VALUES (?,?,'remnant',?,?,?,UTC_TIMESTAMP())`, [actor, 'remnant.' + event, input.id,
    JSON.stringify({ status: row.status, locationId: row.location_id }), JSON.stringify({
      status: nextStatus, locationId: newLocation, movementId: movement.id, reason: input.reason,
      issueEventId: input.issueEventId, returnId, childId: child?.id, childGeometry,
    })]);
  return { ...movement, ...(child && { remnant: child.code }) };
}

async function submit(input, actor) {
  const hash = createHash('sha256').update(JSON.stringify(['remnant-lifecycle', actor, input])).digest('hex');
  const prior = await replay(db, input, hash);
  if (prior) return prior;
  for (let attempt = 0; ; attempt++) {
    try { return await transaction(connection => postLifecycle(connection, input, actor, hash)); }
    catch (error) {
      if (attempt < 2 && ['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) continue;
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const repeated = await replay(db, input, hash);
      if (repeated) return repeated;
      throw new HttpError(409, 'This remnant transaction conflicts with a recorded transaction. Refresh and review again.');
    }
  }
}

export function remnantLifecycleRouter() {
  const router = Router();
  router.get('/remnant-lifecycle', authenticate, async (req, res) => {
    res.json({ canManage: req.user.role === 'admin' && await canManage() });
  });
  router.get('/remnant-issues', authenticate, async (req, res) => {
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [issues] = await db.execute(`SELECT e.id,r.id AS remnant_id,r.remnant_code AS code,m.transaction_code AS reference,
      m.effective_at,m.reason,m.customer_reference,COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by
      FROM material_events e JOIN remnants r ON r.id=e.remnant_id JOIN stock_movements m ON m.id=e.movement_id
      JOIN users u ON u.id=e.actor_user_id
      WHERE r.status='issued' AND e.event_type='issued' AND m.kind='remnant_out'
        AND NOT EXISTS(SELECT 1 FROM material_return_lines x WHERE x.source_remnant_issue_event_id=e.id)
        AND NOT EXISTS(SELECT 1 FROM stock_movements rev WHERE rev.reversal_of=m.id)
        AND NOT EXISTS(SELECT 1 FROM material_events later WHERE later.remnant_id=r.id AND later.event_type='issued' AND later.id>e.id)
        AND (?='' OR LOCATE(?,CONCAT_WS(' ',r.remnant_code,m.transaction_code,m.reason,m.customer_reference))>0)
      ORDER BY e.id DESC LIMIT 21 OFFSET ?`, [q, q, (page - 1) * 20]);
    res.json({ issues: issues.slice(0, 20), hasNext: issues.length > 20 });
  });
  for (const action of ['issue', 'dispose', 'return']) {
    router.post('/remnants/:id/' + action, authenticate, admin, async (req, res) => {
      const input = inputFor(action, req.params.id, req.body);
      if (!await canManage()) throw new HttpError(503, 'Remnant lifecycle posting is awaiting database permissions.');
      const result = await submit(input, req.user.id);
      res.status(result.replayed ? 200 : 201).json(result);
    });
  }
  return router;
}
~~~~

### New file frontend/src/RemnantActions.jsx

~~~~jsx
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Pager, Table, displayDate, useConfirmation } from './ui.jsx';
import { RecordedGeometry } from './MaterialPreview.jsx';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { dimensionLabel } from '../../shared/product-validation.js';

const actionLabels = { issue: 'Issue Remnant', dispose: 'Dispose Remnant', return: 'Return Remnant' };

export function RemnantActions({ remnant, onPosted }) {
  const readiness = useData('/remnant-lifecycle');
  const [action, setAction] = useState('');
  const [receipt, setReceipt] = useState(null);
  return <section className="panel stack" aria-label="Remnant actions">
    <Data state={readiness}>{data => data.canManage ? <div className="actions">
      <button type="button" disabled={!remnant.geometry || remnant.product_active === 0} onClick={() => setAction('issue')}>Issue Remnant</button>
      <button type="button" onClick={() => setAction('dispose')}>Dispose Remnant</button>
    </div> : <Notice message="Remnant lifecycle posting is awaiting database permissions." />}</Data>
    {action && <ActionForm key={action} remnant={remnant} action={action} onCancel={() => setAction('')} onPosted={result => {
      setAction('');
      setReceipt(result);
    }} />}
    {receipt && <Posted receipt={receipt} close={() => { setReceipt(null); onPosted(); }} />}
  </section>;
}

export function IssuedRemnantReturns({ admin, lookups, onPosted }) {
  const [q, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [issue, setIssue] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const state = useData('/remnant-issues?' + new URLSearchParams({ q, page }));
  const readiness = useData('/remnant-lifecycle');
  return <section className="panel stack" aria-label="Issued Remnants">
    <h2>Issued Remnants</h2>
    <label>Search issued remnants<input type="search" maxLength={120} value={q} placeholder="Remnant ID, issue reference, or customer"
      onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
    <Data state={state}>{data => <>
      <Table label="Returnable remnant issues" columns={['Issue Reference', 'Remnant ID', 'Transaction Date', 'Customer', 'Purpose', 'Processed By', 'Actions']}
        empty="No returnable remnant issuances found." rows={data.issues.map(row => ({ key: row.id, cells: [
          row.reference, row.code, displayDate(row.effective_at), row.customer_reference || 'Not provided', row.reason,
          row.processed_by, <button type="button" onClick={() => setIssue(row)}>Select {row.reference}</button>,
        ] }))} />
      {(page > 1 || data.hasNext) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
    </>}</Data>
    {issue && <Data state={readiness}>{data => admin && data.canManage
      ? <SelectedIssue key={issue.id} issue={issue} lookups={lookups} onCancel={() => setIssue(null)} onPosted={result => {
        setIssue(null); setReceipt(result); state.retry(); onPosted();
      }} /> : <Notice message={admin ? 'Remnant lifecycle posting is awaiting database permissions.' : 'Only administrators can post remnant returns.'} />}</Data>}
    {receipt && <Posted receipt={receipt} close={() => setReceipt(null)} />}
  </section>;
}

function SelectedIssue({ issue, lookups, onPosted, onCancel }) {
  const state = useData('/remnants/' + issue.remnant_id);
  return <Data state={state}>{remnant => remnant.status === 'issued' ?
    <ActionForm remnant={remnant} issue={issue} action="return" locations={lookups.data?.locations.filter(row => row.active) || []}
      onPosted={onPosted} onCancel={onCancel} /> : <Notice error="This remnant is no longer issued. Refresh the issue list." />}</Data>;
}

function Posted({ receipt, close }) {
  return <Confirm title="Remnant Transaction Posted" message={'Reference ' + receipt.reference + ' was recorded.'}
    backLabel="Close" confirmLabel="Done" onClose={close} onConfirm={close}>
    {receipt.remnant && <p>Created <Link to={'/remnants?q=' + encodeURIComponent(receipt.remnant)}>{receipt.remnant}</Link></p>}
  </Confirm>;
}

function ActionForm({ action, remnant, issue, locations = [], onPosted, onCancel }) {
  const [disposition, setDisposition] = useState('unused');
  const [error, setError] = useState('');
  const request = useRef(null);
  const confirmation = useConfirmation();
  const returning = action === 'return';
  const partial = returning && disposition === 'remnant';
  const original = remnant.original_specification;
  const form = remnantForm(original);
  const geometry = remnant.geometry_version === 1 ? remnant.geometry : null;
  const keys = form?.planar ? ['length_mm', 'width_mm'] : ['length_mm'];
  const label = actionLabels[action];
  function review(event) {
    event.preventDefault();
    setError('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const body = { reason: fields.reason.trim(), remarks: fields.remarks.trim() };
    if (!body.reason) return setError('Enter a purpose or reason.');
    let preview;
    if (action === 'issue') body.customerReference = fields.customerReference.trim();
    const destination = returning ? locations.find(row => String(row.id) === fields.destinationId) : null;
    if (returning) {
      if (!destination) return setError('Select an active storage location.');
      Object.assign(body, { issueEventId: String(issue.id), destinationId: destination.id, disposition });
    }
    if (partial || action === 'issue') {
      if (!form || !geometry?.dimensions || geometry.shape !== (form.planar ? 'rectangle' : 'linear')) {
        return setError('This remnant has no supported recorded geometry.');
      }
      try {
        const measurements = Object.fromEntries(keys.map(key => [key, geometry.dimensions[key]]));
        const parent = remnantGeometry(original, measurements);
        if (partial) {
          body.dimensions = Object.fromEntries(keys.map(key => [key, fields[key].trim()]));
          preview = remnantGeometry({ ...original, ...parent.dimensions }, body.dimensions);
        } else preview = parent;
      } catch (failure) { return setError(failure.message); }
    }
    const signature = JSON.stringify(body);
    if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() };
    confirmation.review({
      title: 'Confirm ' + label, confirmLabel: label, backLabel: 'Back to Edit',
      message: 'Full-sized stock quantities will stay the same.',
      children: <>
        <p>{remnant.code} · {remnant.sku} · {remnant.name}</p>
        <p>{issue && issue.reference + ' · '}{destination?.name || remnant.location} · {body.reason}</p>
        {returning && <p>{({ unused: 'Full unused return', remnant: 'Create child remnant', unusable: 'Unusable return' })[disposition]}</p>}
        {body.customerReference && <p>{body.customerReference}</p>}
        {body.remarks && <p>{body.remarks}</p>}
        {preview && <RecordedGeometry geometry={preview} form={form.id} />}
      </>,
    }, async () => {
      const receipt = await api('/remnants/' + remnant.id + '/' + action, { method: 'POST', body: { ...body, requestId: request.current.id } });
      onPosted(receipt);
    });
  }
  return <form className="stack" onSubmit={review}>
    <h3>{label} · {remnant.code}</h3>
    <p>{remnant.sku} · {remnant.name} · {remnant.material_grade || 'Grade not provided'} · {remnant.location}</p>
    {returning && <RecordedGeometry geometry={geometry} form={remnant.material_form} />}
    <div className="form-grid">
      {returning && <>
        <label>Remnant return condition<select aria-label="Remnant return condition" value={disposition} onChange={event => setDisposition(event.target.value)}>
          <option value="unused">Full unused return</option><option value="remnant">Partial reusable return</option><option value="unusable">Unusable return</option>
        </select></label>
        <label>Destination storage location<select aria-label="Destination storage location" name="destinationId" required>
          <option value="">Select location</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select></label>
      </>}
      {partial && keys.map(key => <label key={key}>Remaining {dimensionLabel(form?.id, key).toLowerCase()} (mm)
        <input name={key} required inputMode="decimal" maxLength={15} />
      </label>)}
      <label>{action === 'issue' ? 'Issuance purpose' : 'Reason'}<input name="reason" required maxLength={500} /></label>
      {action === 'issue' && <label>Customer reference (optional)<input name="customerReference" maxLength={120} /></label>}
      <label className="full">Remarks (optional)<textarea name="remarks" maxLength={500} /></label>
    </div>
    <Notice error={error} />
    <div className="actions"><button type="button" disabled={confirmation.busy} onClick={onCancel}>Cancel</button>
      <button type="submit" className="primary" disabled={confirmation.busy}>Review {label.toLowerCase()}</button></div>
    {confirmation.dialog}
  </form>;
}
~~~~

### New file frontend/test/remnant-lifecycle.spec.js

~~~~js
import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('issues a remnant, reviews a child return, and disposes the available child', async ({ page }) => {
  const stamp = '2026-12-12 01:00:00';
  const original = { sku: 'PLATE', name: 'Test plate', material_form: 'plate', material_grade: 'A36',
    remnant_tracking_enabled: true, length_mm: '1000', width_mm: '200', thickness_mm: '3' };
  const root = { id: '70', code: 'REM-000001', sku: original.sku, name: original.name, material_form: 'plate',
    material_grade: 'A36', status: 'available', location: 'Rack A', location_active: 1, product_active: 1,
    created_at: stamp, returned_at: stamp, issued_at: stamp, return_reference: 'RET-000001', issue_reference: 'OUT-000001',
    original_specification: original, geometry_version: 1, children: [], events: [] };
  root.geometry = { shape: 'rectangle', dimensions: { length_mm: '100', width_mm: '50', thickness_mm: '3' } };
  const child = { ...root, id: '71', code: 'REM-000002', root_id: root.id, root_code: root.code, parent_remnant_id: root.id,
    return_reference: 'RET-000002', geometry: { shape: 'rectangle', dimensions: { length_mm: '40', width_mm: '20', thickness_mm: '3' } } };
  let issue = null;
  let created = false;
  const requests = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const json = data => route.fulfill({ json: data });
    if (path === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (path === '/api/lookups') return json({ categories: [], locations: [{ id: 3, name: 'Rack A', active: 1 }] });
    if (path === '/api/remnant-lifecycle') return json({ canManage: true });
    if (path === '/api/remnants') return json({ remnants: created ? [child] : [root], hasNext: false });
    if (path === '/api/remnants/70') return json(root);
    if (path === '/api/remnants/71') return json(child);
    if (path === '/api/material-returns/sources') return json({ sources: [], hasNext: false });
    if (path === '/api/material-returns') return json({ returns: [], hasNext: false, canPost: true, canCreateRemnant: true });
    if (path === '/api/remnant-issues') return json({ issues: issue ? [issue] : [], hasNext: false });
    if (path.startsWith('/api/remnants/') && route.request().method() === 'POST') {
      requests.push(route.request().postDataJSON());
      if (path.endsWith('/issue')) {
        root.status = 'issued';
        issue = { id: '81', remnant_id: root.id, code: root.code, reference: 'ROUT-000001',
          effective_at: stamp, processed_by: 'Test Admin', reason: 'Fabrication', customer_reference: 'Workshop' };
        return json({ id: '91', reference: issue.reference });
      }
      if (path.endsWith('/return')) {
        root.status = 'replaced_by_children';
        root.children = [{ id: child.id, code: child.code, status: child.status }];
        issue = null;
        created = true;
        return json({ id: '92', reference: child.return_reference, remnant: child.code });
      }
      if (path.endsWith('/dispose')) {
        child.status = 'disposed';
        return json({ id: '93', reference: 'DSP-000001' });
      }
    }
    throw new Error('Unexpected endpoint ' + path);
  });
  await page.goto(new URL('/remnants/70', origin).href);
  await page.getByRole('button', { name: 'Issue Remnant', exact: true }).click();
  await page.getByRole('textbox', { name: 'Issuance purpose' }).fill('Fabrication');
  await page.getByRole('textbox', { name: 'Customer reference (optional)' }).fill('Workshop');
  await page.getByRole('button', { name: 'Review issue remnant' }).click();
  const confirmIssue = page.getByRole('dialog', { name: 'Confirm Issue Remnant' });
  await expect(confirmIssue).toContainText('Workshop');
  await confirmIssue.getByRole('button', { name: 'Back to Edit' }).click();
  await expect(page.getByRole('textbox', { name: 'Issuance purpose' })).toHaveValue('Fabrication');
  await page.getByRole('button', { name: 'Review issue remnant' }).click();
  await confirmIssue.getByRole('button', { name: 'Issue Remnant', exact: true }).click();
  const success = page.getByRole('dialog', { name: 'Remnant Transaction Posted' });
  await expect(success).toContainText('ROUT-000001');
  await success.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Issued', { exact: true })).toBeVisible();
  await page.goto(new URL('/returns', origin).href);
  await page.getByRole('button', { name: 'Issued Remnants' }).click();
  await page.getByRole('button', { name: 'Select ROUT-000001' }).click();
  await page.getByRole('combobox', { name: 'Remnant return condition' }).selectOption('remnant');
  await page.getByRole('combobox', { name: 'Destination storage location' }).selectOption('3');
  await page.getByRole('textbox', { name: 'Reason', exact: true }).fill('Clean offcut');
  await page.getByRole('textbox', { name: 'Remaining length (mm)' }).fill('200');
  await page.getByRole('textbox', { name: 'Remaining width (mm)' }).fill('20');
  await page.getByRole('button', { name: 'Review return remnant' }).click();
  await expect(page.getByRole('alert')).toContainText('exceeds the issued dimension');
  await page.getByRole('textbox', { name: 'Remaining length (mm)' }).fill('40');
  await page.getByRole('button', { name: 'Review return remnant' }).click();
  await page.getByRole('dialog', { name: 'Confirm Return Remnant' }).getByRole('button', { name: 'Return Remnant', exact: true }).click();
  await success.getByRole('link', { name: child.code }).click();
  await page.getByRole('link', { name: child.code }).click();
  await expect(page.getByRole('link', { name: root.code })).toBeVisible();
  await page.getByRole('button', { name: 'Dispose Remnant', exact: true }).click();
  await page.getByRole('textbox', { name: 'Reason', exact: true }).fill('Damaged');
  await page.getByRole('button', { name: 'Review dispose remnant' }).click();
  await page.getByRole('dialog', { name: 'Confirm Dispose Remnant' }).getByRole('button', { name: 'Dispose Remnant', exact: true }).click();
  await expect(success).toContainText('DSP-000001');
  await success.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Disposed', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(3);
  expect(requests[1]).toMatchObject({ issueEventId: '81', disposition: 'remnant', dimensions: { length_mm: '40', width_mm: '20' } });
});
~~~~
