import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { HttpError, integer } from './validation.js';
import { readUnifiedInventory } from './unified-inventory.js';
import { readDashboard } from './dashboard.js';
import { reportRouter } from './report-router.js';

export function inventoryReadRouter() {
  const router = Router();
  router.use(reportRouter());
  router.get('/inventory', authenticate, async (req, res) => res.json(await readUnifiedInventory(req.query)));
  router.get('/dashboard', authenticate, async (_req, res) => res.json(await readDashboard()));
  router.get('/stock', authenticate, async (req, res) => {
    const location = req.query.location ? integer(req.query.location, 'Storage location', { max: 4294967295 }) : null;
    const [rows] = await db.execute(`SELECT b.product_id AS id,b.location_id,l.name AS location,p.sku,p.name,p.stock_unit,b.quantity
      FROM stock_balances b JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id
      WHERE (? IS NULL OR b.location_id=?) ORDER BY p.sku,p.id,l.name,l.id`, [location, location]);
    res.json(rows);
  });
  router.get('/movements', authenticate, async (req, res) => {
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const productId = req.query.productId ? integer(req.query.productId, 'Product', { max: 4294967295 }) : null;
    const kind = req.query.kind ?? null;
    if (kind !== null && !['in', 'out'].includes(kind)) throw new HttpError(400, 'Select a supported movement filter.');
    const [result] = await db.execute(`SELECT m.id,m.kind,COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,
      m.reason,m.remarks,m.effective_at,m.created_at,m.reversal_of,u.username,r.id AS reversed_by
      FROM stock_movements m JOIN users u ON u.id=m.user_id LEFT JOIN stock_movements r ON r.reversal_of=m.id
      WHERE (? IS NULL OR m.kind=?) AND (? IS NULL OR EXISTS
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
    if (movements.length) {
      const ids = movements.map(movement => movement.id);
      const [lines] = await db.execute(`SELECT x.id,x.movement_id,x.product_id,x.location_id,p.sku,p.name,p.stock_unit,
        l.name AS location,x.quantity_delta,x.stock_before,x.stock_after
        FROM stock_movement_lines x JOIN products p ON p.id=x.product_id JOIN locations l ON l.id=x.location_id
        WHERE x.movement_id IN (${ids.map(() => '?').join(',')}) AND (? IS NULL OR x.product_id=?)
        ORDER BY x.product_id,x.location_id`, [...ids, productId, productId]);
      const costs = new Map();
      if (kind === 'in') {
        const [audit] = await db.execute(`SELECT entity_id,after_json FROM audit_events
          WHERE entity_type='stock_movement' AND action='stock_movement.posted'
          AND entity_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids.map(String));
        for (const event of audit) {
          if (!Array.isArray(event.after_json?.lines)) continue;
          for (const snapshot of event.after_json.lines) {
            if (!snapshot) continue;
            const key = event.entity_id + ':' + snapshot.productId + ':' + snapshot.locationId;
            if (!costs.has(key)) costs.set(key, snapshot.unitCost ?? null);
          }
        }
      }
      for (const line of lines) items.get(line.movement_id).push({
        ...line, ...(kind === 'in' && { unit_cost: costs.get(line.movement_id + ':' + line.product_id + ':' + line.location_id) ?? null }),
      });
    }
    res.json({ movements: movements.map(movement => ({ ...movement, lines: items.get(movement.id),
      ...(createdRemnants.has(movement.id) && { remnants: createdRemnants.get(movement.id) }),
      ...(unusableItems.has(movement.id) && { unusableItems: unusableItems.get(movement.id) }) })), hasNext: result.length > 25 });
  });
  router.get('/reports/reconciliation', authenticate, async (_req, res) => {
    const [rows] = await db.query(`SELECT p.sku,p.name,l.name AS location,b.quantity AS balance,
      COALESCE(SUM(x.quantity_delta),0) AS ledger_quantity
      FROM stock_balances b JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id
      LEFT JOIN stock_movement_lines x ON x.product_id=b.product_id AND x.location_id=b.location_id
      GROUP BY b.product_id,b.location_id,p.sku,p.name,l.name,b.quantity ORDER BY p.sku,l.name`);
    res.json(rows);
  });
  return router;
}
