import { createHash } from 'node:crypto';
import { db, transaction } from './db.js';
import { field, HttpError, integer } from './validation.js';

const maxQuantity = 2147483647;
const kinds = ['opening', 'in', 'out'];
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

export function movementInput(input, reversalOf = null) {
  const requestId = field(input.requestId, 'Request ID', 36).toLowerCase();
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)) {
    throw new HttpError(400, 'Request ID must be a version 4 UUID.');
  }
  const kind = reversalOf === null ? input.kind : 'reversal';
  if (reversalOf === null && !kinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
  const reason = field(input.reason, 'Reason', 500, { optional: kind === 'in' || kind === 'opening' });
  const reference = field(input.reference, 'Reference', 120, { optional: true });
  const effectiveDate = kind === 'opening' ? openingDate(input.effectiveDate) : null;
  let lines = [];
  if (reversalOf === null) {
    if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 100) {
      throw new HttpError(400, 'Add between 1 and 100 movement lines.');
    }
    const keys = new Set();
    lines = input.lines.map(line => {
      if (!line || typeof line !== 'object') throw new HttpError(400, 'Invalid movement line.');
      const productId = integer(line.productId, 'Product');
      const locationId = integer(line.locationId, 'Location');
      const quantity = integer(line.quantity, 'Quantity', { min: kind === 'opening' ? 0 : 1 });
      const key = productId + ':' + locationId;
      if (keys.has(key)) throw new HttpError(400, 'Combine duplicate product and location lines.');
      keys.add(key);
      return { productId, locationId, delta: kind === 'out' ? -quantity : quantity };
    }).sort((a, b) => a.productId - b.productId || a.locationId - b.locationId);
  }
  return { requestId, kind, reason, reference, effectiveDate, reversalOf, lines };
}

async function applyLine(connection, movementId, line, kind) {
  const key = [line.productId, line.locationId];
  const [[product]] = await connection.execute('SELECT active, sku FROM products WHERE id = ? FOR SHARE', [line.productId]);
  const [[location]] = await connection.execute('SELECT name FROM locations WHERE id = ?', [line.locationId]);
  if (!product || !location || (!product.active && kind !== 'reversal')) {
    throw new HttpError(400, 'Select an active product and a valid location.');
  }
  await connection.execute(
    'INSERT INTO stock_balances (product_id, location_id) VALUES (?,?) ' +
    'ON DUPLICATE KEY UPDATE product_id = stock_balances.product_id', key,
  );
  const [[balance]] = await connection.execute(
    'SELECT quantity, has_movement FROM stock_balances WHERE product_id = ? AND location_id = ? FOR UPDATE', key,
  );
  const label = product.sku + ' at ' + location.name;
  if (kind === 'opening' && balance.has_movement) {
    throw new HttpError(409, 'Opening stock must be the first posting for ' + label + '.');
  }
  const delta = Number(line.delta);
  const next = balance.quantity + delta;
  if (next < 0) {
    throw new HttpError(409, label + ' has ' + balance.quantity + ' pieces available. Requested: ' + Math.abs(line.delta) + '.');
  }
  if (next > maxQuantity) throw new HttpError(409, 'Maximum balance exceeded for ' + label + '.');
  await connection.execute(
    'INSERT INTO stock_movement_lines (movement_id, product_id, location_id, quantity_delta) VALUES (?,?,?,?)',
    [movementId, ...key, delta],
  );
  await connection.execute(
    'UPDATE stock_balances SET quantity = ?, has_movement = TRUE WHERE product_id = ? AND location_id = ?',
    [next, ...key],
  );
}

export async function writeMovement(connection, input, userId, requestHash) {
  let lines = input.lines;
  if (input.reversalOf !== null) {
    const [[original]] = await connection.execute('SELECT kind FROM stock_movements WHERE id = ?', [input.reversalOf]);
    if (!original) throw new HttpError(404, 'Movement was not found.');
    if (original.kind === 'reversal') throw new HttpError(409, 'A reversal cannot be reversed.');
    [lines] = await connection.execute(
      'SELECT product_id AS productId, location_id AS locationId, -quantity_delta AS delta ' +
      'FROM stock_movement_lines WHERE movement_id = ? ORDER BY product_id, location_id', [input.reversalOf],
    );
  }
  const [result] = await connection.execute(
    'INSERT INTO stock_movements (kind, request_id, request_hash, user_id, reference, reason, effective_at, reversal_of, created_at) ' +
    'VALUES (?,?,?,?,?,?,COALESCE(?, UTC_TIMESTAMP()),?,UTC_TIMESTAMP())',
    [input.kind, input.requestId, requestHash, userId, input.reference, input.reason,
      input.effectiveDate && input.effectiveDate + ' 00:00:00', input.reversalOf],
  );
  for (const line of lines) await applyLine(connection, result.insertId, line, input.kind);
  return { id: String(result.insertId), replayed: false };
}

export async function postMovement(input, userId) {
  const requestHash = createHash('sha256').update(JSON.stringify([userId, input])).digest('hex');
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await transaction(connection => writeMovement(connection, input, userId, requestHash));
    } catch (error) {
      if (error.code === 'ER_LOCK_DEADLOCK' && attempt < 2) continue;
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const [[existing]] = await db.execute(
        'SELECT id, request_hash FROM stock_movements WHERE request_id = ?', [input.requestId],
      );
      if (!existing) throw new HttpError(409, 'This movement has already been reversed.');
      if (existing.request_hash !== requestHash) throw new HttpError(409, 'This request ID belongs to a different posting.');
      return { id: existing.id, replayed: true };
    }
  }
}
