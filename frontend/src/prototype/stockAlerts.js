import { stockQuantity, stockUnit } from './stockUnits.js';

export const stockAlertTypes = {
  OUT_OF_STOCK: { label: 'Out of Stock', severity: 'critical' },
  LOW_STOCK: { label: 'Low Stock', severity: 'warning' },
};

export function reconcileStockAlerts(previous, stock, now) {
  const shortages = new Map(stock.filter(row => row.status !== 'In Stock').map(row => [row.id, row]));
  const alerts = previous.map(alert => {
    if (alert.resolvedAt) return alert;
    const product = shortages.get(alert.productId);
    if (!product) return { ...alert, resolvedAt: now, updatedAt: now };
    shortages.delete(alert.productId);
    const next = alertDetails(product);
    if (Object.keys(next).every(key => alert[key] === next[key])) return alert;
    const escalated = alert.type !== next.type && next.type === 'OUT_OF_STOCK';
    return { ...alert, ...next, updatedAt: now, readAt: escalated ? null : alert.readAt };
  });
  for (const product of shortages.values()) {
    alerts.push({ id: crypto.randomUUID(), ...alertDetails(product), createdAt: now, updatedAt: now, readAt: null, resolvedAt: null });
  }
  return alerts.length === previous.length && alerts.every((alert, index) => alert === previous[index]) ? previous : alerts;
}

function alertDetails(product) {
  const type = product.status === 'Out of Stock' ? 'OUT_OF_STOCK' : 'LOW_STOCK';
  const { label, severity } = stockAlertTypes[type];
  return {
    type, severity, productId: product.id, productName: product.name, sku: product.sku,
    unit: stockUnit(product).id, available: product.quantity, reorderLevel: product.reorder_level,
    title: label + ' — ' + product.name,
    message: type === 'OUT_OF_STOCK' ? 'This product has no available full-sized stock and requires replenishment.' :
      'Available stock is ' + stockQuantity(product, product.quantity) + '. The reorder level is ' +
      stockQuantity(product, product.reorder_level) + '. Replenishment is required.',
  };
}

export function orderedStockAlerts(alerts) {
  const priority = alert => alert.resolvedAt ? 2 : alert.severity === 'critical' ? 0 : 1;
  return alerts.toSorted((a, b) => priority(a) - priority(b) || b.updatedAt.localeCompare(a.updatedAt) || a.productName.localeCompare(b.productName));
}
