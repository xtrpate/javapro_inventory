import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { integer } from './validation.js';
import { readUnifiedInventory } from './unified-inventory.js';

export function inventoryReadRouter() {
  const router = Router();
  router.get('/inventory', authenticate, async (req, res) => res.json(await readUnifiedInventory(req.query)));
  router.get('/dashboard', authenticate, async (_req, res) => {
    const [[[{ products }]], [stock], [activity]] = await Promise.all([
      db.query('SELECT COUNT(*) AS products FROM products'),
      db.query(`SELECT p.stock_unit AS unit, SUM(b.quantity) AS quantity FROM stock_balances b
        JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id
        WHERE p.active=TRUE AND l.active=TRUE GROUP BY p.stock_unit ORDER BY p.stock_unit`),
      db.query('SELECT kind,COUNT(*) AS total FROM stock_movements GROUP BY kind ORDER BY kind'),
    ]);
    res.json({ products, stock, activity });
  });
  router.get('/stock', authenticate, async (req, res) => {
    const location = req.query.location ? integer(req.query.location, 'Storage location', { max: 4294967295 }) : null;
    const [rows] = await db.execute(`SELECT b.product_id AS id,b.location_id,l.name AS location,p.sku,p.name,p.stock_unit,b.quantity
      FROM stock_balances b JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id
      WHERE (? IS NULL OR b.location_id=?) ORDER BY p.sku,p.id,l.name,l.id`, [location, location]);
    res.json(rows);
  });
  router.get('/movements', authenticate, async (req, res) => {
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [result] = await db.execute(`SELECT m.id,m.kind,COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,
      m.reason,m.effective_at,m.created_at,m.reversal_of,u.username,r.id AS reversed_by
      FROM stock_movements m JOIN users u ON u.id=m.user_id LEFT JOIN stock_movements r ON r.reversal_of=m.id
      ORDER BY m.id DESC LIMIT 26 OFFSET ?`, [(page - 1) * 25]);
    const movements = result.slice(0, 25);
    const items = new Map(movements.map(movement => [movement.id, []]));
    if (movements.length) {
      const ids = movements.map(movement => movement.id);
      const [lines] = await db.execute(`SELECT x.movement_id,p.sku,l.name AS location,x.quantity_delta,x.stock_before,x.stock_after
        FROM stock_movement_lines x JOIN products p ON p.id=x.product_id JOIN locations l ON l.id=x.location_id
        WHERE x.movement_id IN (${ids.map(() => '?').join(',')}) ORDER BY x.product_id,x.location_id`, ids);
      for (const line of lines) items.get(line.movement_id).push(line);
    }
    res.json({ movements: movements.map(movement => ({ ...movement, lines: items.get(movement.id) })), hasNext: result.length > 25 });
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
