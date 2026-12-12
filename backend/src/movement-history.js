import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { field, HttpError, integer, queryFields, recordId } from './validation.js';
import { utcBoundary, validateDate } from './inventory-reports.js';
import { postedReturnWhere } from './return-reads.js';
import { transactionTypes } from '../../shared/inventory-reports.js';

const pageSize = 25;
const product = (query, key = 'productId') => query[key] == null || query[key] === ''
  ? null : integer(query[key], 'Product', { max: 4294967295 });
const pageNumber = value => integer(value ?? 1, 'Page', { max: 100000 });
const reference = "COALESCE(m.transaction_code,NULLIF(m.reference,''))";
const processor = "COALESCE(NULLIF(u.display_name,''),u.username)";

function materialMatches(search) {
  const productSearch = "LOCATE(?,CONCAT_WS(' ',p.sku,p.name))>0";
  return `OR EXISTS(SELECT 1 FROM material_events e JOIN remnants n ON n.id=e.remnant_id
    ${search ? 'JOIN products p ON p.id=n.product_id' : ''}
    WHERE e.movement_id=m.id AND ${search ? productSearch : 'n.product_id=?'})
    OR EXISTS(SELECT 1 FROM material_returns rt JOIN material_return_lines rl ON rl.return_id=rt.id
      JOIN stock_movement_lines src ON src.id=rl.source_movement_line_id
      ${search ? 'JOIN products p ON p.id=src.product_id' : ''}
      WHERE rt.posting_movement_id=m.id AND ${search ? productSearch : 'src.product_id=?'})`;
}

function movementFilters(query) {
  const id = product(query);
  const kind = field(query.kind, 'Movement type', 30, { optional: true });
  const q = field(query.q, 'Search movements', 120, { optional: true });
  const user = field(query.user, 'Processed by', 120, { optional: true });
  const from = field(query.from, 'Date from', 10, { optional: true });
  const to = field(query.to, 'Date to', 10, { optional: true });
  if (kind && (kind === 'excel' || !Object.hasOwn(transactionTypes, kind))) throw new HttpError(400, 'Select a supported movement type.');
  if (from) validateDate(from, 'Date from');
  if (to) validateDate(to, 'Date to');
  if (from && to && from > to) throw new HttpError(400, 'Date From must be on or before Date To.');
  const conditions = [];
  const values = [];
  function add(condition, ...parameters) { conditions.push(condition); values.push(...parameters); }
  if (id) add(`(EXISTS(SELECT 1 FROM stock_movement_lines x WHERE x.movement_id=m.id AND x.product_id=?)
    ${materialMatches(false)})`, id, id, id);
  if (kind) add('m.kind=?', kind);
  if (from) add('m.effective_at>=?', utcBoundary(from, false));
  if (to) add('m.effective_at<?', utcBoundary(to, true));
  if (user) add("LOCATE(?,CONCAT_WS(' ',u.display_name,u.username))>0", user);
  if (q) {
    const matchesProduct = "LOCATE(?,CONCAT_WS(' ',p.sku,p.name))>0";
    add(`(LOCATE(?,CONCAT_WS(' ',m.transaction_code,m.reference,u.display_name,u.username))>0
      OR EXISTS (SELECT 1 FROM stock_movement_lines x JOIN products p ON p.id=x.product_id
        WHERE x.movement_id=m.id AND ${matchesProduct})
      ${materialMatches(true)})`, q, q, q, q);
  }
  return { id, where: conditions.length ? 'WHERE ' + conditions.join(' AND ') : '', values };
}

export async function readMovementExtras(movements, productId) {
  const remnantEvents = new Map();
  const unusableItems = new Map();
  const materialMovements = movements.filter(row => ['remnant_return', 'remnant_out', 'remnant_transfer', 'disposal'].includes(row.kind));
  if (materialMovements.length) {
    const ids = materialMovements.map(row => row.id);
    const [rows] = await db.execute(`SELECT e.movement_id,n.id,n.remnant_code AS code,e.event_type AS event
      FROM material_events e JOIN remnants n ON n.id=e.remnant_id
      WHERE e.movement_id IN (${ids.map(() => '?').join(',')}) AND (? IS NULL OR n.product_id=?) ORDER BY e.id`,
    [...ids, productId, productId]);
    for (const { movement_id, ...event } of rows) {
      if (!remnantEvents.has(movement_id)) remnantEvents.set(movement_id, []);
      remnantEvents.get(movement_id).push(event);
    }
  }
  const disposals = materialMovements.filter(row => row.kind === 'disposal').map(row => row.id);
  if (disposals.length) {
    const [rows] = await db.execute(`SELECT r.posting_movement_id AS movement_id,x.id,p.sku,p.name,x.quantity,p.stock_unit
      FROM material_returns r JOIN material_return_lines x ON x.return_id=r.id
      JOIN stock_movement_lines s ON s.id=x.source_movement_line_id JOIN products p ON p.id=s.product_id
      WHERE r.posting_movement_id IN (${disposals.map(() => '?').join(',')}) AND x.disposition='unusable'
      AND (? IS NULL OR p.id=?) ORDER BY x.id`, [...disposals, productId, productId]);
    for (const item of rows) {
      if (!unusableItems.has(item.movement_id)) unusableItems.set(item.movement_id, []);
      unusableItems.get(item.movement_id).push(item);
    }
  }
  return { remnantEvents, unusableItems };
}

export function movementHistoryRouter() {
  const router = Router();
  router.get('/movements/summary', authenticate, async (_req, res) => {
    const [[counts]] = await db.query(`SELECT COUNT(*) AS total,COUNT(CASE WHEN kind='in' THEN 1 END) AS stockIn,
      COUNT(CASE WHEN kind='out' THEN 1 END) AS stockOut,
      (SELECT COUNT(*) FROM material_returns rt JOIN stock_movements m ON m.id=rt.posting_movement_id
        WHERE ${postedReturnWhere}) AS returns FROM stock_movements`);
    res.json(Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)])));
  });
  router.get('/movements/history', authenticate, async (req, res) => {
    queryFields(req.query, ['page', 'productId', 'kind', 'q', 'user', 'from', 'to']);
    const page = pageNumber(req.query.page);
    const { id, values, where } = movementFilters(req.query);
    const [rows] = await db.execute(`SELECT m.id,m.kind,${reference} AS reference,m.effective_at,${processor} AS processed_by,
      (SELECT COUNT(*) FROM stock_movement_lines x WHERE x.movement_id=m.id AND (? IS NULL OR x.product_id=?)) AS lineCount
      FROM stock_movements m JOIN users u ON u.id=m.user_id ${where} ORDER BY m.id DESC LIMIT ? OFFSET ?`,
    [id, id, ...values, pageSize + 1, (page - 1) * pageSize]);
    res.json({ movements: rows.slice(0, pageSize).map(row => ({ ...row, lineCount: Number(row.lineCount) })), hasNext: rows.length > pageSize });
  });
  router.get('/movements/:id/lines', authenticate, async (req, res) => {
    queryFields(req.query, ['page', 'productId']);
    const id = recordId(req.params.id);
    const productId = product(req.query);
    const page = pageNumber(req.query.page);
    const [[movement]] = await db.execute(`SELECT m.id,m.kind,m.reason,m.remarks,m.reversal_of,rev.id AS reversed_by
      FROM stock_movements m LEFT JOIN stock_movements rev ON rev.reversal_of=m.id WHERE m.id=?`, [id]);
    if (!movement) throw new HttpError(404, 'Movement was not found.');
    const [lines] = await db.execute(`SELECT x.id,p.sku,p.name,p.stock_unit,l.name AS location,
      x.quantity_delta,x.stock_before,x.stock_after,x.remarks
      FROM stock_movement_lines x JOIN products p ON p.id=x.product_id JOIN locations l ON l.id=x.location_id
      WHERE x.movement_id=? AND (? IS NULL OR x.product_id=?) ORDER BY x.product_id,x.location_id LIMIT ? OFFSET ?`,
    [id, productId, productId, pageSize + 1, (page - 1) * pageSize]);
    const { remnantEvents, unusableItems } = await readMovementExtras([movement], productId);
    res.json({ ...movement, lines: lines.slice(0, pageSize), hasNext: lines.length > pageSize,
      remnants: remnantEvents.get(movement.id) ?? [], unusableItems: unusableItems.get(movement.id) ?? [] });
  });
  return router;
}
