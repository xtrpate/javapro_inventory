import { withConnection } from './db.js';
import { productBalances, productStockStatus } from './stock-classification.js';

const decimal = (amount, digits) => {
  const text = amount.toString().padStart(digits + 1, '0');
  return text.slice(0, -digits) + '.' + text.slice(-digits);
};

export async function readDashboard() {
  return withConnection(async connection => {
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION READ ONLY');
    try {
      const [groups] = await connection.query(`WITH available AS (
        ${productBalances}
      ), inventory AS (
        SELECT p.category_id,p.stock_unit,p.unit_cost,b.quantity,${productStockStatus} AS stock_status
        FROM products p LEFT JOIN available b ON b.product_id=p.id WHERE p.active=TRUE
      )
      SELECT c.id AS category_id,COALESCE(c.name,'Uncategorized') AS category,i.stock_unit AS unit,
        COUNT(*) AS products,COALESCE(SUM(i.quantity),0) AS quantity,COUNT(i.quantity) AS initialized,
        COUNT(CASE WHEN i.stock_status='out_of_stock' THEN 1 END) AS out_count,
        COUNT(CASE WHEN i.stock_status='low_stock' THEN 1 END) AS low_count,
        COUNT(CASE WHEN i.quantity>0 AND i.unit_cost IS NULL THEN 1 END) AS missing_costs,
        COUNT(CASE WHEN i.quantity>0 AND i.unit_cost IS NOT NULL THEN 1 END) AS priced_stock,
        CAST(COALESCE(SUM(i.quantity*i.unit_cost),0)*10000 AS DECIMAL(65,0)) AS value_scaled
      FROM inventory i LEFT JOIN categories c ON c.id=i.category_id GROUP BY c.id,c.name,i.stock_unit`);
      const [[counts]] = await connection.query(`SELECT
        (SELECT COUNT(*) FROM remnants n JOIN locations l ON l.id=n.location_id AND l.active=TRUE
         JOIN products p ON p.id=n.product_id AND p.active=TRUE WHERE n.status='available') AS available_remnants,
        (SELECT COUNT(DISTINCT COALESCE(line.product_id,remnant.product_id))
         FROM material_returns r JOIN stock_movements m ON m.id=r.posting_movement_id AND m.kind IN ('return','remnant_return')
         JOIN material_return_lines x ON x.return_id=r.id
         LEFT JOIN stock_movement_lines line ON line.id=x.source_movement_line_id
         LEFT JOIN material_events e ON e.id=x.source_remnant_issue_event_id
         LEFT JOIN remnants remnant ON remnant.id=e.remnant_id
         WHERE NOT EXISTS(SELECT 1 FROM stock_movements rev WHERE rev.reversal_of=m.id)) AS returned_products`);
      const [recentMovements] = await connection.query(`SELECT m.id,m.kind,COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,
        u.username,m.created_at FROM stock_movements m JOIN users u ON u.id=m.user_id
        ORDER BY m.created_at DESC,m.id DESC LIMIT 10`);
      const [activity] = await connection.query('SELECT kind,COUNT(*) AS total FROM stock_movements GROUP BY kind ORDER BY kind');
      const summary = summarizeDashboard(groups);
      await connection.commit();
      return { ...summary, availableRemnants: Number(counts.available_remnants), returnedProducts: Number(counts.returned_products),
        recentMovements, activity, retrievedAt: new Date().toISOString() };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}

export function summarizeDashboard(groups) {
  const byCategory = new Map();
  const byUnit = new Map();
  let products = 0;
  let initialized = 0;
  let low = 0;
  let out = 0;
  let missingCosts = 0;
  let pricedStock = 0;
  let value = 0n;
  for (const row of groups) {
    const count = Number(row.products);
    const quantity = BigInt(row.quantity);
    const amount = BigInt(row.value_scaled);
    products += count;
    initialized += Number(row.initialized);
    low += Number(row.low_count);
    out += Number(row.out_count);
    missingCosts += Number(row.missing_costs);
    pricedStock += Number(row.priced_stock);
    value += amount;
    if (!byCategory.has(row.category_id)) byCategory.set(row.category_id, {
      id: row.category_id, name: row.category, products: 0, value: 0n, missingCosts: 0, quantities: [],
    });
    const category = byCategory.get(row.category_id);
    category.products += count;
    category.value += amount;
    category.missingCosts += Number(row.missing_costs);
    category.quantities.push({ unit: row.unit, quantity: String(quantity) });
    if (!byUnit.has(row.unit)) byUnit.set(row.unit, { products: 0, quantity: 0n });
    const unit = byUnit.get(row.unit);
    unit.products += Number(row.initialized);
    unit.quantity += quantity;
  }
  const units = [...byUnit].sort(([a], [b]) => a.localeCompare(b));
  const healthy = initialized - low - out;
  return {
    products, initialized, distribution: { healthy, low, out, notInitialized: products - initialized },
    stockHealth: initialized ? healthy / initialized * 100 : null,
    totalValue: decimal(value, 4), missingCosts, pricedStock,
    averages: units.filter(([, row]) => row.products > 0)
      .map(([unit, row]) => ({ unit, average: decimal((row.quantity * 200n + BigInt(row.products)) / (2n * BigInt(row.products)), 2) })),
    stock: units.filter(([, row]) => row.quantity > 0n).map(([unit, row]) => ({ unit, quantity: String(row.quantity) })),
    categories: [...byCategory.values()].sort((a, b) => a.value === b.value ? a.name.localeCompare(b.name) : a.value > b.value ? -1 : 1)
      .map(category => ({ ...category, value: decimal(category.value, 4), quantities: category.quantities.sort((a, b) => a.unit.localeCompare(b.unit)) })),
  };
}
