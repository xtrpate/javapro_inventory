import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { HttpError, integer, queryFields, recordId, requestFields } from './validation.js';
import { alertWritesAvailable, markAlertRead, markAllAlertsRead, reconcileStockAlerts, stockAlertClassification } from './stock-alerts.js';

const episodeColumns = `a.id,a.product_id,a.alert_type,a.revision,a.opened_at,a.last_changed_at,a.resolved_at,p.sku,p.name,
  c.quantity,c.reorder_level,c.stock_status,COALESCE(r.read_revision>=a.revision,FALSE) AS is_read`;
const episodeJoins = `FROM stock_alerts a JOIN products p ON p.id=a.product_id
  JOIN (${stockAlertClassification}) c ON c.product_id=a.product_id
  LEFT JOIN stock_alert_reads r ON r.alert_id=a.id AND r.user_id=?`;
const visibleAlert = row => ({ ...row, is_read: Boolean(Number(row.is_read)) });

async function requireWrites() {
  if (!await alertWritesAvailable(db)) throw new HttpError(503, 'Notification updates are unavailable for the database account.');
}

export function stockAlertRouter() {
  const router = Router();
  router.get('/stock-alerts/summary', authenticate, async (req, res) => {
    const [[row]] = await db.execute(`SELECT COUNT(CASE WHEN a.resolved_at IS NULL THEN 1 END) AS active,
      COUNT(CASE WHEN a.resolved_at IS NOT NULL THEN 1 END) AS resolved,
      COUNT(CASE WHEN r.read_revision IS NULL OR r.read_revision<a.revision THEN 1 END) AS unread
      FROM stock_alerts a LEFT JOIN stock_alert_reads r ON r.alert_id=a.id AND r.user_id=?`, [req.user.id]);
    res.json({ active: Number(row.active), resolved: Number(row.resolved), unread: Number(row.unread) });
  });
  router.get('/stock-alerts', authenticate, async (req, res) => {
    queryFields(req.query, ['status', 'page']);
    const filter = req.query.status ?? '';
    if (!['', 'active', 'resolved'].includes(filter)) throw new HttpError(400, 'Select a valid notification status.');
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const predicate = filter === 'active' ? ' WHERE a.resolved_at IS NULL' : filter === 'resolved' ? ' WHERE a.resolved_at IS NOT NULL' : '';
    const [rows] = await db.execute(`SELECT ${episodeColumns} ${episodeJoins}${predicate}
      ORDER BY a.resolved_at IS NULL DESC,a.last_changed_at DESC,a.id DESC LIMIT 21 OFFSET ?`, [req.user.id, (page - 1) * 20]);
    res.json({ alerts: rows.slice(0, 20).map(visibleAlert), hasNext: rows.length > 20, canWrite: await alertWritesAvailable(db) });
  });
  router.get('/stock-alerts/:id', authenticate, async (req, res) => {
    const id = recordId(req.params.id);
    const [[row]] = await db.execute(`SELECT ${episodeColumns} ${episodeJoins} WHERE a.id=?`, [req.user.id, id]);
    if (!row) throw new HttpError(404, 'Notification was not found.');
    const [events] = await db.execute(`SELECT action,occurred_at,after_json FROM audit_events
      WHERE entity_type='stock_alert' AND entity_id=? ORDER BY id`, [id]);
    res.json({ ...visibleAlert(row), events: events.map(event => ({ action: event.action, occurred_at: event.occurred_at,
      quantity: event.after_json.quantity, reorderLevel: event.after_json.reorderLevel })) });
  });
  router.post('/stock-alerts/read-all', authenticate, async (req, res) => {
    requestFields(req.body ?? {}, []);
    await requireWrites();
    await db.execute(markAllAlertsRead, [req.user.id]);
    res.sendStatus(204);
  });
  router.post('/stock-alerts/:id/read', authenticate, async (req, res) => {
    requestFields(req.body, ['revision']);
    const id = recordId(req.params.id);
    const revision = integer(req.body.revision, 'Revision', { max: 4294967295 });
    await requireWrites();
    await transaction(async connection => {
      const [[row]] = await connection.execute('SELECT revision FROM stock_alerts WHERE id=? FOR SHARE', [id]);
      if (!row) throw new HttpError(404, 'Notification was not found.');
      if (row.revision !== revision) throw new HttpError(409, 'The notification changed. Refresh to review the latest version.');
      await connection.execute(markAlertRead, [req.user.id, id, revision]);
    });
    res.sendStatus(204);
  });
  router.post('/stock-alerts/reconcile', authenticate, admin, async (req, res) => {
    requestFields(req.body ?? {}, []);
    await requireWrites();
    const changed = await transaction(async connection => {
      const [[actor]] = await connection.execute("SELECT id FROM users WHERE id=? AND active=TRUE AND role='admin' FOR SHARE", [req.user.id]);
      if (!actor) throw new HttpError(403, 'Administrator access is required.');
      const [products] = await connection.query('SELECT id FROM products ORDER BY id FOR UPDATE');
      let count = 0;
      for (let index = 0; index < products.length; index += 200) {
        count += await reconcileStockAlerts(connection, products.slice(index, index + 200).map(row => row.id), req.user.id);
      }
      return count;
    });
    res.json({ changed });
  });
  return router;
}
