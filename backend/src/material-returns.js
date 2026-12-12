import { createHash } from 'node:crypto';
import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { balanceVersion, lockStockProducts, maxMovementQuantity, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, queryFields, recordId, requestFields } from './validation.js';
import { productUnits } from '../../shared/product-validation.js';
import { remnantGeometry } from '../../shared/remnant-geometry.js';
import { canCreateRemnant, createRemnant } from './remnants.js';
import { canManageRemnantLifecycle } from './remnant-lifecycle.js';
import { readReturnHistory, readReturnMetrics, stockIssueSource, stockReturnProjection, stockReturnProjectionParams } from './return-reads.js';

const pageSize = 20;
const maxPieces = 1000;
const maxBalance = 4294967295;
const returnHeader = 'INSERT INTO material_returns (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,purpose,effective_at) ' +
  'VALUES (?,?,?,?,?,(SELECT effective_at FROM stock_movements WHERE id=?))';
const returnLines = 'INSERT INTO material_return_lines (return_id,source_movement_line_id,issued_unit_id,destination_location_id,quantity,disposition) VALUES ';
const markPieces = "UPDATE material_issue_units SET unit_status=? WHERE unit_status='issued' AND id IN ";
const placeholders = values => values.map(() => '?').join(',');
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
    requestFields(dimensions, ['length_mm', 'width_mm']);
    const measurements = Object.fromEntries(Object.entries(dimensions).sort());
    return { ...common, partial: true, lines: [{ sourceLineId: recordId(sourceLineId), pieceIds: [recordId(pieceId)], dimensions: measurements }] };
  }
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) {
    throw new HttpError(400, 'Select between 1 and 100 issued lines.');
  }
  const seen = new Set();
  const pieces = new Set();
  const lines = body.lines.map(line => {
    requestFields(line, ['sourceLineId', 'quantity', 'pieceIds', ...(unusable ? [] : ['expectedQuantity', 'expectedVersion'])]);
    const sourceLineId = recordId(line.sourceLineId);
    const base = unusable ? { sourceLineId } : { sourceLineId,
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
  return { ...common, lines, ...(unusable && { unusable }) };
}

const sourceColumns = `m.id,COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,m.effective_at,
  m.reason,m.customer_reference,m.external_reference,COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by`;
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

export async function returnAccess(reader = db) {
  try {
    await reader.execute('EXPLAIN ' + returnHeader, ['RET-PREVIEW', '0', '0', 0, '', '0']);
    await reader.execute('EXPLAIN ' + returnLines + "(?,?,?,?,?,'unused')", ['0', '0', null, 0, 1]);
    await reader.execute('EXPLAIN ' + markPieces + '(?)', ['returned_full', '0']);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
  }
}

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
  const issued = new Map((await sourceLines(connection, input.sourceId, input.partial)).map(line => [line.id, line]));
  if (input.partial) return writePartialReturn(connection, input, actor, hash, issued.get(input.lines[0].sourceLineId));
  if (input.unusable) {
    const [[location]] = await connection.execute('SELECT id FROM locations WHERE id=? AND active=TRUE FOR SHARE', [input.destinationId]);
    if (!location) throw new HttpError(400, 'Select an active destination location.');
  }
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
    queryFields(req.query, ['q', 'status', 'page']);
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const page = asPage(req.query.page);
    const status = req.query.status ?? '';
    if (!['', 'open', 'partial', 'closed', 'unavailable'].includes(status)) throw new HttpError(400, 'Select a supported return status.');
    const [sources] = await db.execute(`${stockReturnProjection}
      SELECT ${sourceColumns},s.return_status,s.quantities,s.has_remaining
      FROM issue_summary s JOIN stock_movements m ON m.id=s.movement_id JOIN users u ON u.id=m.user_id
      WHERE (?='' OR s.return_status=?) AND (?='' OR LOCATE(?,CONCAT_WS(' ',m.transaction_code,m.reference,m.reason,
        m.customer_reference,m.external_reference,u.display_name,u.username))>0 OR EXISTS (
        SELECT 1 FROM allowances a JOIN products p ON p.id=a.product_id WHERE a.movement_id=m.id
          AND LOCATE(?,CONCAT_WS(' ',p.sku,p.name))>0))
      ORDER BY m.id DESC LIMIT ? OFFSET ?`, [...stockReturnProjectionParams, status, status, q, q, q, pageSize + 1, (page - 1) * pageSize]);
    res.json({ sources: sources.slice(0, pageSize).map(row => ({ ...row, has_remaining: Boolean(Number(row.has_remaining)) })),
      hasNext: sources.length > pageSize });
  });
  router.get('/material-returns/sources/:id', authenticate, async (req, res) => {
    const id = recordId(req.params.id);
    const [[source]] = await db.execute(`SELECT ${sourceColumns} FROM stock_movements m JOIN users u ON u.id=m.user_id
      WHERE m.id=? AND ${stockIssueSource}`, [id]);
    if (!source) throw new HttpError(404, 'An eligible original Stock Out was not found.');
    const [balances] = await db.execute(`SELECT b.product_id,b.location_id,b.quantity,CAST(b.version AS CHAR) AS version
      FROM stock_balances b JOIN locations d ON d.id=b.location_id AND d.active=TRUE
      WHERE EXISTS(SELECT 1 FROM stock_movement_lines x WHERE x.movement_id=? AND x.product_id=b.product_id)`, [id]);
    res.json({ source, balances, lines: await sourceLines(db, id, true) });
  });
  router.get('/material-returns/summary', authenticate, async (req, res) => {
    const [metrics, stockReady, remnantsReady] = await Promise.all([readReturnMetrics(), returnAccess(), canManageRemnantLifecycle()]);
    const canPost = req.user.role === 'admin' && stockReady;
    res.json({ ...metrics, pending: stockReady && remnantsReady ? metrics.pending : null,
      canPost, canCreateRemnant: canPost && await canCreateRemnant() });
  });
  router.get('/material-returns', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'type', 'page']);
    const page = asPage(req.query.page);
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const type = req.query.type ?? '';
    if (!['', 'full', 'remnant', 'unusable', 'other'].includes(type)) throw new HttpError(400, 'Select a supported return type.');
    const rows = await readReturnHistory(q, type, page, pageSize);
    const returns = rows.slice(0, pageSize).map(row => ({ ...row, lines: [] }));
    if (returns.length) {
      const [lines] = await db.execute(`SELECT r.return_id,p.sku,p.name,
        CASE WHEN r.source_remnant_issue_event_id IS NOT NULL OR r.disposition='remnant' THEN 'remnants' ELSE p.stock_unit END AS stock_unit,
        d.name AS location,r.disposition,
        SUM(r.quantity) AS quantity,COUNT(r.issued_unit_id) AS pieces
        FROM material_return_lines r JOIN locations d ON d.id=r.destination_location_id
        LEFT JOIN stock_movement_lines x ON x.id=r.source_movement_line_id
        LEFT JOIN material_events e ON e.id=r.source_remnant_issue_event_id LEFT JOIN remnants n ON n.id=e.remnant_id
        LEFT JOIN products p ON p.id=COALESCE(x.product_id,n.product_id)
        WHERE r.return_id IN (${placeholders(returns)})
        GROUP BY r.return_id,p.id,p.sku,p.name,
          CASE WHEN r.source_remnant_issue_event_id IS NOT NULL OR r.disposition='remnant' THEN 'remnants' ELSE p.stock_unit END,
          d.id,d.name,r.disposition ORDER BY r.return_id,p.sku,d.name`,
      returns.map(row => row.id));
      const byId = new Map(returns.map(row => [String(row.id), row]));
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
  });
  return router;
}
