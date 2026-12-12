import { createHash } from 'node:crypto';
import { db, transaction } from './db.js';
import { reconcileStockAlerts } from './stock-alerts.js';
import { field, HttpError, integer, requestFields } from './validation.js';
import { geometryError, productUnits as receiptUnits, sameDecimal } from '../../shared/product-validation.js';

// quantity_delta is INT while stock_balances.quantity is INT UNSIGNED. Keep
// individual postings within the common positive range supported by both.
export const maxMovementQuantity = 2147483647;
const maxBalance = 4294967295;
const maxBalanceVersion = 18446744073709551615n;
const maxTrackedUnitsPerMovement = 10000;
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
const materialOnlyKinds = ['remnant_out', 'remnant_return', 'disposal'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment', 'return', ...materialOnlyKinds];
const referencePrefixes = { opening: 'IN', in: 'IN', out: 'OUT', transfer: 'TRF', adjustment: 'ADJ',
  return: 'RET', remnant_return: 'RET', remnant_out: 'ROUT', disposal: 'DSP', remnant: 'REM' };
const singaporeDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
export const adjustmentReasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
  'Warehouse material disposal', 'Other inventory correction'];

export function balanceVersion(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value) || BigInt(value) > maxBalanceVersion) {
    throw new HttpError(400, 'Refresh the balances before reviewing this transaction.');
  }
  return BigInt(value).toString();
}

export function productMovementInput(productId, body) {
  const postingFields = ['kind', 'requestId', 'reason', 'remarks'];
  const lineFields = ['locationId', 'expectedQuantity', 'expectedVersion'];
  const adjustment = ['countedQuantity', 'delta', 'requestedTotal', 'expectedTotal', 'adjustmentReason'];
  const transfer = ['quantity', 'destinationId', 'expectedDestination', 'expectedDestinationVersion'];
  requestFields(body, [...postingFields, ...lineFields, ...(body?.kind === 'transfer' ? transfer :
    body?.kind === 'adjustment' ? adjustment : ['reference', 'quantity'])]);
  const { kind } = body;
  if (kind === 'in' || kind === 'out') {
    const { locationId, quantity, expectedQuantity, expectedVersion, ...posting } = body;
    return movementInput({ ...posting, lines: [{ productId, locationId, quantity, expectedQuantity, expectedVersion }] });
  }
  if (!['transfer', 'adjustment'].includes(kind)) throw new HttpError(400, 'Invalid product movement type.');
  const locationId = integer(body.locationId, 'Storage location', { max: maxBalance });
  const expectedQuantity = integer(body.expectedQuantity, 'Current quantity', { min: 0, max: maxBalance });
  const expectedVersion = balanceVersion(body.expectedVersion);
  const reason = field(body.reason, 'Reason', 400);
  const common = { kind, requestId: movementRequestId(body.requestId), remarks: field(body.remarks, 'Remarks', 500, { optional: true }) };
  if (kind === 'transfer') {
    const destination = integer(body.destinationId, 'Destination storage location', { max: maxBalance });
    if (locationId === destination) throw new HttpError(400, 'Choose different source and destination locations.');
    const quantity = integer(body.quantity, 'Quantity', { max: maxMovementQuantity });
    return { ...common, reason, lines: movementLines(kind, [
      { productId, locationId, delta: -quantity, expectedQuantity, expectedVersion },
      { productId, locationId: destination, delta: quantity,
        expectedQuantity: integer(body.expectedDestination, 'Destination quantity', { min: 0, max: maxBalance }),
        expectedVersion: balanceVersion(body.expectedDestinationVersion) },
    ]) };
  }
  const totalAdjustment = body.requestedTotal != null || body.expectedTotal != null;
  if ([body.countedQuantity != null, body.delta != null, totalAdjustment].filter(Boolean).length !== 1) {
    throw new HttpError(400, 'Choose a physical count, an adjustment quantity, or a requested total.');
  }
  const expectedTotal = totalAdjustment ? balanceVersion(body.expectedTotal) : null;
  const change = totalAdjustment ? Number(BigInt(balanceVersion(body.requestedTotal)) - BigInt(expectedTotal)) :
    body.countedQuantity == null ? body.delta :
      integer(body.countedQuantity, 'Actual counted quantity', { min: 0, max: maxBalance }) - expectedQuantity;
  const delta = integer(change, 'Adjustment quantity', { min: -maxMovementQuantity, max: maxMovementQuantity });
  const index = adjustmentReasons.indexOf(body.adjustmentReason);
  if (index < 0 || delta === 0 || (index === 0 && delta < 0) || (index > 0 && index < 5 && delta > 0)) {
    throw new HttpError(400, 'Select a reason and a nonzero adjustment that matches it.');
  }
  return { ...common, reason: body.adjustmentReason + ' — ' + reason, ...(totalAdjustment && { expectedTotal }),
    lines: [{ productId, locationId, delta, expectedQuantity, expectedVersion }] };
}

export function openingDate(value) {
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T00:00:00Z') : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ||
      date.getUTCFullYear() < 1000 || value > singaporeDate.format(new Date())) {
    throw new HttpError(400, 'Enter a valid opening date on or before today.');
  }
  return value;
}

export function movementRequestId(value) {
  const requestId = field(value, 'Request ID', 36).toLowerCase();
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)) {
    throw new HttpError(400, 'Request ID must be a version 4 UUID.');
  }
  return requestId;
}

export function movementInput(input) {
  requestFields(input, ['requestId', 'kind', 'reason', 'reference', 'effectiveDate', 'remarks', 'lines']);
  const requestId = movementRequestId(input.requestId);
  const kind = input.kind;
  if (!kinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
  const reason = field(input.reason, 'Reason', 500, { optional: kind === 'in' || kind === 'opening' });
  const reference = field(input.reference, 'Reference', 120, { optional: true });
  if (kind !== 'opening' && input.effectiveDate != null && input.effectiveDate !== '') {
    throw new HttpError(400, 'A cutover date is only used for Opening Stock.');
  }
  const effectiveDate = kind === 'opening' ? openingDate(input.effectiveDate) : null;
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 100) {
    throw new HttpError(400, 'Add between 1 and 100 movement lines.');
  }
  const keys = new Set();
  const lines = input.lines.map(line => {
    requestFields(line, ['productId', 'locationId', 'quantity', 'expectedVersion', 'expectedQuantity']);
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const quantity = integer(line.quantity, 'Quantity', { min: kind === 'opening' ? 0 : 1, max: maxMovementQuantity });
    const key = productId + ':' + locationId;
    if (keys.has(key)) throw new HttpError(400, 'Combine duplicate product and location lines.');
    keys.add(key);
    return { productId, locationId, delta: kind === 'out' ? -quantity : quantity,
      ...(line.expectedVersion != null && { expectedVersion: balanceVersion(line.expectedVersion) }),
      ...(line.expectedQuantity != null && { expectedQuantity: integer(line.expectedQuantity, 'Current quantity', { min: 0, max: maxBalance }) }) };
  }).sort((a, b) => a.productId - b.productId || a.locationId - b.locationId);
  return { requestId, kind, reason, reference, effectiveDate, lines,
    ...(input.remarks != null && { remarks: field(input.remarks, 'Remarks', 500, { optional: true }) }) };
}

export async function allocateReference(connection, kind) {
  const prefix = referencePrefixes[kind];
  if (!prefix) throw new HttpError(400, 'Invalid movement type.');
  const key = kind === 'remnant' ? 'remnant' : 'stock_' + prefix.toLowerCase();
  await connection.execute(`INSERT INTO reference_sequences (sequence_key,next_value) VALUES (?,2)
    ON DUPLICATE KEY UPDATE next_value=next_value+1`, [key]);
  const [[sequence]] = await connection.execute(
    'SELECT next_value-1 AS allocated FROM reference_sequences WHERE sequence_key=? FOR UPDATE', [key],
  );
  const value = BigInt(sequence.allocated);
  if (value > 999999999999n) throw new HttpError(409, 'The stock reference sequence is exhausted.');
  return prefix + '-' + value.toString().padStart(6, '0');
}

function movementLines(kind, lines) {
  if (!ledgerKinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
  if (materialOnlyKinds.includes(kind)) {
    if (!Array.isArray(lines) || lines.length !== 0) throw new HttpError(400, 'Material-only transactions cannot post full-sized stock.');
    return lines;
  }
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 100) {
    throw new HttpError(400, 'Add between 1 and 100 movement lines.');
  }
  const seen = new Set();
  const normalized = lines.map(line => {
    if (!line || typeof line !== 'object') throw new HttpError(400, 'Invalid movement line.');
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const delta = integer(line.delta, 'Quantity change', { min: -2147483648, max: maxMovementQuantity });
    if ((kind === 'opening' && delta < 0) || (['in', 'return'].includes(kind) && delta <= 0) ||
        (kind === 'out' && delta >= 0) || (['transfer', 'adjustment'].includes(kind) && delta === 0)) {
      throw new HttpError(400, 'The quantity change does not match the movement type.');
    }
    const key = productId + ':' + locationId;
    if (seen.has(key)) throw new HttpError(400, 'Combine duplicate product and location lines.');
    seen.add(key);
    return { productId, locationId, delta,
      ...(line.expectedVersion != null && { expectedVersion: balanceVersion(line.expectedVersion) }),
      ...(line.expectedQuantity != null && { expectedQuantity: integer(line.expectedQuantity, 'Current quantity', { min: 0, max: maxBalance }) }) };
  }).sort((a, b) => a.productId - b.productId || a.locationId - b.locationId);

  if (kind === 'transfer') {
    if (normalized.length < 2) throw new HttpError(400, 'A transfer requires source and destination lines.');
    const productTotals = new Map();
    for (const line of normalized) {
      productTotals.set(line.productId, (productTotals.get(line.productId) ?? 0n) + BigInt(line.delta));
    }
    if ([...productTotals.values()].some(total => total !== 0n)) {
      throw new HttpError(400, 'Transfer quantities must balance for each product.');
    }
  }
  return normalized;
}

async function recordIssueUnits(connection, lineId, quantity, productId, product) {
  const specification = JSON.stringify({
    product_id: productId, sku: product.sku, name: product.name, category_id: product.category_id,
    material_form: product.material_form, material_grade: product.material_grade, stock_unit: product.stock_unit,
    remnant_tracking_enabled: true, ...Object.fromEntries(issueDimensions.map(key => [key, product[key] ?? null])),
  });
  for (let start = 0; start < quantity; start += 500) {
    const batch = Array.from({ length: Math.min(500, quantity - start) }, (_, index) => start + index + 1);
    await connection.execute(`INSERT INTO material_issue_units (source_movement_line_id,piece_number,specification_json)
      SELECT ?,units.piece_number,? FROM JSON_TABLE(?, '$[*]' COLUMNS (piece_number INT PATH '$')) AS units`,
    [lineId, specification, JSON.stringify(batch)]);
  }
}

async function applyLine(connection, movementId, line, kind, remainingTrackedUnits) {
  const key = [line.productId, line.locationId];
  const [[product]] = await connection.execute(
    'SELECT sku,name,category_id,material_form,material_grade,stock_unit,active,unit_cost,remnant_tracking_enabled,' +
    issueDimensions.join(',') + ' FROM products WHERE id=? FOR SHARE', [line.productId],
  );
  if (!product) throw new HttpError(400, 'The selected product does not exist.');
  if (!product.active) throw new HttpError(400, 'The selected product is inactive.');
  if (!receiptUnits.includes(product.stock_unit)) {
    throw new HttpError(400, 'The product unit is not supported for this movement.');
  }
  const issuedUnits = kind === 'out' && product.remnant_tracking_enabled ? -line.delta : 0;
  if (issuedUnits) {
    const geometryInput = product.material_form === 'square_tube' && sameDecimal(product.width_mm, product.height_mm)
      ? { ...product, height_mm: null } : product;
    const geometry = geometryError(product.material_form, true, product.material_grade?.trim(), geometryInput);
    if (geometry) throw new HttpError(409, product.sku + ': ' + geometry[1]);
  }
  if (issuedUnits > remainingTrackedUnits) {
    throw new HttpError(400, 'Post at most 10,000 individually tracked units per movement.');
  }
  const [[location]] = await connection.execute(
    'SELECT id,name,active FROM locations WHERE id=? FOR SHARE', [line.locationId],
  );
  if (!location) throw new HttpError(400, 'The selected storage location does not exist.');
  if (!location.active) throw new HttpError(400, 'The selected storage location is inactive.');

  // This unique-key upsert serializes first-time creation for a product/location
  // pair. Every multi-line request has already been sorted into the same lock order.
  await connection.execute(
    'INSERT INTO stock_balances (product_id,location_id) VALUES (?,?) ' +
    'ON DUPLICATE KEY UPDATE quantity=stock_balances.quantity', key,
  );
  const [[balance]] = await connection.execute(
    'SELECT quantity,has_movement,version FROM stock_balances WHERE product_id=? AND location_id=? FOR UPDATE', key,
  );
  if (!balance) throw new Error('The stock balance row could not be locked.');
  const before = Number(balance.quantity);
  if (!Number.isInteger(before) || before < 0 || before > maxBalance) {
    throw new HttpError(409, 'The recorded balance is outside the supported quantity range.');
  }
  const versionBefore = BigInt(balance.version).toString();
  if ((line.expectedQuantity != null && before !== line.expectedQuantity) ||
      (line.expectedVersion != null && versionBefore !== line.expectedVersion)) {
    throw new HttpError(409, 'Stock has changed since review. Refresh the balance and review the transaction again.');
  }
  if (BigInt(versionBefore) === maxBalanceVersion) {
    throw new HttpError(409, 'The stock balance version limit has been reached. Contact the inventory administrator.');
  }
  const versionAfter = (BigInt(versionBefore) + 1n).toString();
  const hasMovementBefore = Boolean(balance.has_movement);
  if (kind === 'opening' && (balance.has_movement || before !== 0)) {
    throw new HttpError(409, 'Opening stock must be the first posting for ' + product.sku + ' at ' + location.name + '.');
  }
  const after = before + line.delta;
  if (after < 0) {
    throw new HttpError(409, product.sku + ' at ' + location.name + ' has ' + before +
      ' ' + product.stock_unit + ' available. Requested: ' + Math.abs(line.delta) + '.');
  }
  if (after > maxBalance) throw new HttpError(409, 'Maximum balance exceeded for ' + product.sku + ' at ' + location.name + '.');
  const [movementLine] = await connection.execute(
    'INSERT INTO stock_movement_lines (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after) ' +
    'VALUES (?,?,?,?,?,?)', [movementId, ...key, line.delta, before, after],
  );
  if (issuedUnits) await recordIssueUnits(connection, movementLine.insertId, issuedUnits, line.productId, product);
  await connection.execute(
    'UPDATE stock_balances SET quantity=?,has_movement=TRUE,version=version+1 WHERE product_id=? AND location_id=?',
    [after, ...key],
  );
  return { productId: line.productId, sku: product.sku, locationId: line.locationId, unitCost: product.unit_cost ?? null,
    location: location.name, quantityDelta: line.delta, stockBefore: before, stockAfter: after,
    hasMovementBefore, balanceVersionBefore: versionBefore, balanceVersionAfter: versionAfter, issuedUnits };
}

export async function lockStockProducts(connection, productIds) {
  for (const productId of [...new Set(productIds)].sort((a, b) => a - b)) {
    const [[product]] = await connection.execute('SELECT id FROM products WHERE id=? FOR UPDATE', [productId]);
    if (!product) throw new HttpError(400, 'The selected product does not exist.');
  }
}

export async function writeMovement(connection, input, userId, requestHash, interactive = false, { deferAlerts = false } = {}) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Invalid movement request.');
  const actorId = integer(userId, 'User', { max: 4294967295 });
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.requestId ?? '')) {
    throw new HttpError(400, 'Request ID must be a version 4 UUID.');
  }
  if (!/^[a-f0-9]{64}$/i.test(requestHash ?? '')) throw new HttpError(400, 'Invalid request hash.');
  const linesToApply = movementLines(input.kind, input.lines);
  const reason = field(input.reason, 'Reason', 500, { optional: ['in', 'opening'].includes(input.kind) });
  const reference = field(input.reference, 'Reference', 120, { optional: true });
  const effectiveDate = input.kind === 'opening' ? openingDate(input.effectiveDate) : null;
  const [[actor]] = await connection.execute('SELECT id FROM users WHERE id=? AND active=TRUE' +
    (interactive ? " AND role='admin'" : '') + ' FOR SHARE', [actorId]);
  if (!actor) throw new HttpError(401, 'Your account is inactive. Sign in again.');
  // Serialize all stock writers for each product before checking a reviewed
  // total. Sorted product IDs retain a consistent lock order for multi-line posts.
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
  // follow the normal replay path even though its reviewed balances changed.
  if (interactive && input.kind === 'adjustment') {
    const [balances] = await connection.execute(`SELECT b.quantity,b.has_movement,l.active FROM stock_balances b
      JOIN locations l ON l.id=b.location_id WHERE b.product_id=? FOR SHARE`, [linesToApply[0].productId]);
    const initialized = balances.filter(balance => balance.has_movement);
    if (!initialized.length) throw new HttpError(409, 'Initialize stock with Stock In or Opening Stock first.');
    const total = initialized.reduce((sum, balance) => balance.active ? sum + BigInt(balance.quantity) : sum, 0n);
    if (input.expectedTotal != null && total !== BigInt(input.expectedTotal)) {
      throw new HttpError(409, 'Total available stock changed. Refresh the balances and review the adjustment again.');
    }
  }
  const lines = [];
  let remainingTrackedUnits = maxTrackedUnitsPerMovement;
  for (const line of linesToApply) {
    const posted = await applyLine(connection, result.insertId, line, input.kind, remainingTrackedUnits);
    lines.push(posted);
    remainingTrackedUnits -= posted.issuedUnits;
  }
  if (!deferAlerts) await reconcileStockAlerts(connection, linesToApply.map(line => line.productId), actorId);
  await connection.execute(
    'INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at) ' +
    'VALUES (?,?,?,?,?,?,UTC_TIMESTAMP())',
    [actorId, 'stock_movement.posted', 'stock_movement', String(result.insertId), JSON.stringify({
      kind: input.kind, transactionCode, requestId: input.requestId.toLowerCase(), lines: lines.map(line => ({
        productId: line.productId, locationId: line.locationId, hasMovement: line.hasMovementBefore,
        quantity: line.stockBefore, balanceVersion: line.balanceVersionBefore,
      })),
    }), JSON.stringify({
      id: String(result.insertId), kind: input.kind, transactionCode, requestId: input.requestId, reason, remarks: input.remarks || null, lines,
      ...(customer && { customerReference: customer }),
    })],
  );
  return { id: String(result.insertId), reference: transactionCode, replayed: false };
}

export async function postMovement(input, userId, interactive = false) {
  const requestHash = createHash('sha256').update(JSON.stringify([userId, input])).digest('hex');
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await transaction(connection => writeMovement(connection, input, userId, requestHash, interactive));
    } catch (error) {
      if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code) && attempt < 2) continue;
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const [[existing]] = await db.execute(
        'SELECT id,request_hash,transaction_code FROM stock_movements WHERE request_id=?', [input.requestId],
      );
      if (!existing) throw new HttpError(409, 'The stock request conflicts with an existing reference. Retry with a new request ID.');
      if (existing.request_hash !== requestHash) throw new HttpError(409, 'This request ID belongs to a different posting.');
      return { id: String(existing.id), reference: existing.transaction_code, replayed: true };
    }
  }
}
