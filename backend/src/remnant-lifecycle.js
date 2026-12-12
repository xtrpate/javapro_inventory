import { createHash } from 'node:crypto';
import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { movementRequestId, writeMovement } from './movements.js';
import { canCreateRemnant, createRemnant, insertChildRemnant, remnantOrigins } from './remnants.js';
import { field, HttpError, integer, queryFields, recordId, requestFields } from './validation.js';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { sameDecimal } from '../../shared/product-validation.js';
import { openRemnantIssue } from './return-reads.js';

const updateRemnant = 'UPDATE remnants SET status=?,location_id=?,updated_at=UTC_TIMESTAMP() WHERE id=?';
const logEvent = `INSERT INTO material_events (remnant_id,movement_id,actor_user_id,event_type,from_location_id,to_location_id,remarks)
  VALUES (?,?,?,?,?,?,?)`;
const insertReturn = `INSERT INTO material_returns (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,purpose,effective_at)
  VALUES (?,?,?,?,?,(SELECT effective_at FROM stock_movements WHERE id=?))`;
const insertLine = `INSERT INTO material_return_lines (return_id,source_remnant_issue_event_id,destination_location_id,quantity,disposition)
  VALUES (?,?,?,1,?)`;
const dispositions = ['unused', 'remnant', 'unusable'];

export async function canManageRemnantLifecycle(reader = db, creationAccess) {
  try {
    await reader.execute('EXPLAIN ' + updateRemnant, ['available', 0, '0']);
    await reader.execute('EXPLAIN ' + logEvent, ['0', '0', 0, 'issued', 0, null, null]);
    await reader.execute('EXPLAIN ' + insertReturn, ['RET-CHECK', '0', '0', 0, '', '0']);
    await reader.execute('EXPLAIN ' + insertLine, ['0', '0', 0, 'unused']);
    await reader.execute('EXPLAIN ' + insertChildRemnant, ['REM-CHECK', 0, '0', 0, '0']);
    return creationAccess ?? await canCreateRemnant(reader);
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
    res.json({ canManage: req.user.role === 'admin' && await canManageRemnantLifecycle() });
  });
  router.get('/remnant-issues', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'page']);
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [issues] = await db.execute(`SELECT e.id,r.id AS remnant_id,r.remnant_code AS code,m.transaction_code AS reference,
      m.effective_at,m.reason,m.customer_reference,COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by
      FROM material_events e JOIN remnants r ON r.id=e.remnant_id JOIN stock_movements m ON m.id=e.movement_id
      JOIN users u ON u.id=e.actor_user_id JOIN products p ON p.id=r.product_id
      WHERE ${openRemnantIssue}
        AND (?='' OR LOCATE(?,CONCAT_WS(' ',r.remnant_code,m.transaction_code,p.sku,p.name,m.reason,m.customer_reference))>0)
      ORDER BY e.id DESC LIMIT 21 OFFSET ?`, [q, q, (page - 1) * 20]);
    res.json({ issues: issues.slice(0, 20), hasNext: issues.length > 20 });
  });
  for (const action of ['issue', 'dispose', 'return']) {
    router.post('/remnants/:id/' + action, authenticate, admin, async (req, res) => {
      const input = inputFor(action, req.params.id, req.body);
      if (!await canManageRemnantLifecycle()) throw new HttpError(503, 'Remnant lifecycle posting is awaiting database permissions.');
      const result = await submit(input, req.user.id);
      res.status(result.replayed ? 200 : 201).json(result);
    });
  }
  return router;
}
