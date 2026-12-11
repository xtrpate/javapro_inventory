import { createHash } from 'node:crypto';
import { db, transaction } from './db.js';
import { field, HttpError, integer } from './validation.js';

// quantity_delta is INT while stock_balances.quantity is INT UNSIGNED. Keep
// individual postings within the common positive range supported by both.
const maxQuantity = 2147483647;
const maxBalance = 4294967295;
const kinds = ['opening', 'in', 'out'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment'];
const referencePrefixes = { opening: 'IN', in: 'IN', out: 'OUT', transfer: 'TRF', adjustment: 'ADJ' };
const singaporeDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });

export function openingDate(value) {
  const date = new Date(value + 'T00:00:00Z');
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ||
      date.getUTCFullYear() < 1000 || value > singaporeDate.format(new Date())) {
    throw new HttpError(400, 'Enter a valid opening date on or before today.');
  }
  return value;
}

export function movementInput(input) {
  const requestId = field(input.requestId, 'Request ID', 36).toLowerCase();
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)) {
    throw new HttpError(400, 'Request ID must be a version 4 UUID.');
  }
  const kind = input.kind;
  if (!kinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
  const reason = field(input.reason, 'Reason', 500, { optional: kind === 'in' || kind === 'opening' });
  const reference = field(input.reference, 'Reference', 120, { optional: true });
  const effectiveDate = kind === 'opening' ? openingDate(input.effectiveDate) : null;
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 100) {
    throw new HttpError(400, 'Add between 1 and 100 movement lines.');
  }
  const keys = new Set();
  const lines = input.lines.map(line => {
    if (!line || typeof line !== 'object') throw new HttpError(400, 'Invalid movement line.');
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const quantity = integer(line.quantity, 'Quantity', { min: kind === 'opening' ? 0 : 1, max: maxQuantity });
    const key = productId + ':' + locationId;
    if (keys.has(key)) throw new HttpError(400, 'Combine duplicate product and location lines.');
    keys.add(key);
    return { productId, locationId, delta: kind === 'out' ? -quantity : quantity };
  }).sort((a, b) => a.productId - b.productId || a.locationId - b.locationId);
  return { requestId, kind, reason, reference, effectiveDate, lines };
}

async function allocateReference(connection, kind) {
  const prefix = referencePrefixes[kind];
  if (!prefix) throw new HttpError(400, 'Invalid movement type.');
  const key = 'stock_' + prefix.toLowerCase();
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
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 100) {
    throw new HttpError(400, 'Add between 1 and 100 movement lines.');
  }
  const seen = new Set();
  const normalized = lines.map(line => {
    if (!line || typeof line !== 'object') throw new HttpError(400, 'Invalid movement line.');
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const delta = integer(line.delta, 'Quantity change', { min: -2147483648, max: maxQuantity });
    if ((kind === 'opening' && delta < 0) || (kind === 'in' && delta <= 0) ||
        (kind === 'out' && delta >= 0) || (['transfer', 'adjustment'].includes(kind) && delta === 0)) {
      throw new HttpError(400, 'The quantity change does not match the movement type.');
    }
    const key = productId + ':' + locationId;
    if (seen.has(key)) throw new HttpError(400, 'Combine duplicate product and location lines.');
    seen.add(key);
    return { productId, locationId, delta };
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

async function applyLine(connection, movementId, line, kind) {
  const key = [line.productId, line.locationId];
  const [[product]] = await connection.execute(
    'SELECT sku,stock_unit,active FROM products WHERE id=? FOR SHARE', [line.productId],
  );
  if (!product) throw new HttpError(400, 'The selected product does not exist.');
  if (!product.active) throw new HttpError(400, 'The selected product is inactive.');
  if (product.stock_unit !== 'pieces') throw new HttpError(400, 'Only products measured in pieces can be posted.');
  const [[location]] = await connection.execute(
    'SELECT id,name,active FROM locations WHERE id=? FOR SHARE', [line.locationId],
  );
  if (!location) throw new HttpError(400, 'The selected storage location does not exist.');
  if (!location.active) throw new HttpError(400, 'The selected storage location is inactive.');

  // This unique-key upsert serializes first-time creation for a product/location
  // pair. Every multi-line request has already been sorted into the same lock order.
  await connection.execute(
    'INSERT INTO stock_balances (product_id,location_id) VALUES (?,?) ' +
    'ON DUPLICATE KEY UPDATE product_id=stock_balances.product_id', key,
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
  const versionAfter = (BigInt(versionBefore) + 1n).toString();
  const hasMovementBefore = Boolean(balance.has_movement);
  if (kind === 'opening' && balance.has_movement) {
    throw new HttpError(409, 'Opening stock must be the first posting for ' + product.sku + ' at ' + location.name + '.');
  }
  const after = before + line.delta;
  if (after < 0) {
    throw new HttpError(409, product.sku + ' at ' + location.name + ' has ' + before +
      ' pieces available. Requested: ' + Math.abs(line.delta) + '.');
  }
  if (after > maxBalance) throw new HttpError(409, 'Maximum balance exceeded for ' + product.sku + ' at ' + location.name + '.');
  await connection.execute(
    'INSERT INTO stock_movement_lines (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after) ' +
    'VALUES (?,?,?,?,?,?)', [movementId, ...key, line.delta, before, after],
  );
  await connection.execute(
    'UPDATE stock_balances SET quantity=?,has_movement=TRUE,version=version+1 WHERE product_id=? AND location_id=?',
    [after, ...key],
  );
  return { productId: line.productId, sku: product.sku, locationId: line.locationId,
    location: location.name, quantityDelta: line.delta, stockBefore: before, stockAfter: after,
    hasMovementBefore, balanceVersionBefore: versionBefore, balanceVersionAfter: versionAfter };
}

export async function writeMovement(connection, input, userId, requestHash) {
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
  const [[actor]] = await connection.execute('SELECT id FROM users WHERE id=? AND active=TRUE FOR SHARE', [actorId]);
  if (!actor) throw new HttpError(401, 'Your account is inactive. Sign in again.');
  const transactionCode = await allocateReference(connection, input.kind);
  const [result] = await connection.execute(
    'INSERT INTO stock_movements (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at,created_at) ' +
    'VALUES (?,?,?,?,?,?,?,COALESCE(?,UTC_TIMESTAMP()),UTC_TIMESTAMP())',
    [input.kind, input.requestId.toLowerCase(), requestHash, transactionCode, actorId, reference, reason,
      effectiveDate && effectiveDate + ' 00:00:00'],
  );
  const lines = [];
  for (const line of linesToApply) lines.push(await applyLine(connection, result.insertId, line, input.kind));
  await connection.execute(
    'INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at) ' +
    'VALUES (?,?,?,?,?,?,UTC_TIMESTAMP())',
    [actorId, 'stock_movement.posted', 'stock_movement', String(result.insertId), JSON.stringify({
      kind: input.kind, transactionCode, requestId: input.requestId.toLowerCase(), lines: lines.map(line => ({
        productId: line.productId, locationId: line.locationId, hasMovement: line.hasMovementBefore,
        quantity: line.stockBefore, balanceVersion: line.balanceVersionBefore,
      })),
    }), JSON.stringify({
      id: String(result.insertId), kind: input.kind, transactionCode, requestId: input.requestId, lines,
    })],
  );
  return { id: String(result.insertId), reference: transactionCode, replayed: false };
}

export async function postMovement(input, userId) {
  const requestHash = createHash('sha256').update(JSON.stringify([userId, input])).digest('hex');
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await transaction(connection => writeMovement(connection, input, userId, requestHash));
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
