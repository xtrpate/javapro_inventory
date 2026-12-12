import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { db, transaction } from './db.js';
import { readInventorySnapshot, recheckInventoryRows, syncCatalogueBody } from './inventory-sync.js';
import { catalogueProductInput, updateCatalogueProduct } from './catalogue.js';
import { reconcileStockAlerts } from './stock-alerts.js';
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

export async function syncPostingAvailable(reader = db) {
  try {
    await reader.execute('EXPLAIN ' + updateBatch, ['previewed', null, null, null, '{}', 0]);
    await reader.execute('EXPLAIN ' + updateRow, [null, 0]);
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
    const movement = await writeMovement(connection, input, actor, hash, true, { deferAlerts: true });
    const [lines] = await connection.execute('SELECT id,product_id,location_id FROM stock_movement_lines WHERE movement_id=?', [movement.id]);
    for (const line of lines) movementLines.set(line.product_id + ':' + line.location_id, String(line.id));
    movementReferences.push(movement.reference);
  }
  for (const row of rows.filter(row => row.raw_json.status !== 'unchanged')) {
    const lineId = row.raw_json.delta == null ? null : movementLines.get(row.product_id + ':' + row.location_id);
    if (lineId === undefined) throw new HttpError(500, 'A posted stock line could not be linked to its Excel row.');
    await connection.execute(updateRow, [lineId, row.id]);
  }
  await reconcileStockAlerts(connection, [...updates.map(([id]) => id), ...adjustments.map(row => row.product_id)], actor);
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
