import { productBalances, productStockStatus } from './stock-classification.js';

const insertAlert = 'INSERT INTO stock_alerts (product_id,alert_type) VALUES (?,?)';
const changeAlert = 'UPDATE stock_alerts SET alert_type=?,revision=revision+1,last_changed_at=UTC_TIMESTAMP() WHERE id=?';
const resolveAlert = 'UPDATE stock_alerts SET resolved_at=UTC_TIMESTAMP(),last_changed_at=UTC_TIMESTAMP() WHERE id=?';
const upsertReads = ' ON DUPLICATE KEY UPDATE read_at=IF(incoming.revision>stock_alert_reads.read_revision,UTC_TIMESTAMP(),stock_alert_reads.read_at), ' +
  'read_revision=GREATEST(stock_alert_reads.read_revision,incoming.revision)';
export const markAlertRead = 'INSERT INTO stock_alert_reads (alert_id,user_id,read_revision) ' +
  'SELECT incoming.id,incoming.user_id,incoming.revision FROM (SELECT id,? AS user_id,revision FROM stock_alerts WHERE id=? AND revision=?) incoming' + upsertReads;
export const markAllAlertsRead = 'INSERT INTO stock_alert_reads (alert_id,user_id,read_revision) ' +
  'SELECT incoming.id,incoming.user_id,incoming.revision FROM (SELECT id,? AS user_id,revision FROM stock_alerts) incoming' + upsertReads;

let configured = false;
let readiness;

export function configureStockAlerts() {
  configured = true;
  readiness = undefined;
}

export async function alertWritesAvailable(reader, { fresh = false } = {}) {
  if (!configured) return false;
  if (!fresh && readiness && Date.now() < readiness.until) return readiness.available;
  let available;
  try {
    await reader.execute('EXPLAIN ' + insertAlert, [0, 'low_stock']);
    await reader.execute('EXPLAIN ' + changeAlert, ['low_stock', '0']);
    await reader.execute('EXPLAIN ' + resolveAlert, ['0']);
    await reader.execute('EXPLAIN ' + markAlertRead, [0, '0', 1]);
    available = true;
  } catch (error) {
    if (!['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) throw error;
    available = false;
  }
  readiness = { available, until: Date.now() + 30_000 };
  return available;
}

export const stockAlertClassification = `SELECT p.id AS product_id,p.active,p.reorder_level,b.quantity,
  ${productStockStatus} AS stock_status FROM products p LEFT JOIN (${productBalances}) b ON b.product_id=p.id`;

// Callers hold the same product locks used by the stock writer and evaluate
// only after the final balance and catalogue changes in the transaction.
export async function reconcileStockAlerts(connection, productIds, actor) {
  const ids = [...new Set(productIds)].sort((a, b) => a - b);
  if (!ids.length || !await alertWritesAvailable(connection)) return 0;
  const placeholders = ids.map(() => '?').join(',');
  const [states] = await connection.execute(stockAlertClassification + ` WHERE p.id IN (${placeholders}) ORDER BY p.id`, ids);
  const [active] = await connection.execute(`SELECT id,product_id,alert_type,revision FROM stock_alerts
    WHERE active_product_id IN (${placeholders}) ORDER BY product_id`, ids);
  const episodes = new Map(active.map(row => [row.product_id, row]));
  let changed = 0;
  for (const state of states) {
    const before = episodes.get(state.product_id);
    const type = state.active && ['low_stock', 'out_of_stock'].includes(state.stock_status) ? state.stock_status : null;
    if ((before?.alert_type ?? null) === type) continue;
    let id = before?.id;
    let action;
    if (!before) {
      const [result] = await connection.execute(insertAlert, [state.product_id, type]);
      id = result.insertId;
      action = 'opened';
    } else if (type) {
      await connection.execute(changeAlert, [type, id]);
      action = type === 'out_of_stock' ? 'escalated' : 'de_escalated';
    } else {
      await connection.execute(resolveAlert, [id]);
      action = 'resolved';
    }
    await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)
      VALUES (?,?,'stock_alert',?,?,?,UTC_TIMESTAMP())`, [actor, 'stock_alert.' + action, String(id),
      before ? JSON.stringify({ alertType: before.alert_type, revision: before.revision }) : null,
      JSON.stringify({ productId: state.product_id, alertType: type, stockStatus: state.stock_status, active: Boolean(state.active),
        quantity: state.quantity, reorderLevel: state.reorder_level })]);
    changed++;
  }
  return changed;
}
