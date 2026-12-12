# Stage 4.4 compatibility source changes

See the [compatibility report](stage-4-4-compatibility-report.md) for findings and verification.

## File: `backend/src/dashboard.js`

**Replace this:**

~~~~javascript
import { withConnection } from './db.js';

const decimal = (amount, digits) => {
~~~~

**With this:**

~~~~javascript
import { withConnection } from './db.js';
import { productBalances, productStockStatus } from './stock-classification.js';

const decimal = (amount, digits) => {
~~~~

**Replace this:**

~~~~javascript
    try {
      const [groups] = await connection.query(`WITH available AS (
        SELECT b.product_id,SUM(b.quantity) AS quantity FROM stock_balances b
        JOIN locations l ON l.id=b.location_id AND l.active=TRUE GROUP BY b.product_id
      ), inventory AS (
        SELECT p.category_id,p.stock_unit,p.unit_cost,p.reorder_level,COALESCE(a.quantity,0) AS quantity
        FROM products p LEFT JOIN available a ON a.product_id=p.id WHERE p.active=TRUE
      )
      SELECT c.id AS category_id,COALESCE(c.name,'Uncategorized') AS category,i.stock_unit AS unit,
        COUNT(*) AS products,SUM(i.quantity) AS quantity,
        COUNT(CASE WHEN i.quantity=0 THEN 1 END) AS out_count,
        COUNT(CASE WHEN i.quantity>0 AND i.quantity<=COALESCE(i.reorder_level,0) THEN 1 END) AS low_count,
        COUNT(CASE WHEN i.quantity>0 AND i.unit_cost IS NULL THEN 1 END) AS missing_costs,
        COUNT(CASE WHEN i.quantity>0 AND i.unit_cost IS NOT NULL THEN 1 END) AS priced_stock,
~~~~

**With this:**

~~~~javascript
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
~~~~

**Replace this:**

~~~~javascript
  const byUnit = new Map();
  let products = 0;
  let low = 0;
  let out = 0;
~~~~

**With this:**

~~~~javascript
  const byUnit = new Map();
  let products = 0;
  let initialized = 0;
  let low = 0;
  let out = 0;
~~~~

**Replace this:**

~~~~javascript
    const amount = BigInt(row.value_scaled);
    products += count;
    low += Number(row.low_count);
    out += Number(row.out_count);
~~~~

**With this:**

~~~~javascript
    const amount = BigInt(row.value_scaled);
    products += count;
    initialized += Number(row.initialized);
    low += Number(row.low_count);
    out += Number(row.out_count);
~~~~

**Replace this:**

~~~~javascript
    if (!byUnit.has(row.unit)) byUnit.set(row.unit, { products: 0, quantity: 0n });
    const unit = byUnit.get(row.unit);
    unit.products += count;
    unit.quantity += quantity;
  }
  const units = [...byUnit].sort(([a], [b]) => a.localeCompare(b));
  const healthy = products - low - out;
  return {
    products, distribution: { healthy, low, out }, stockHealth: products ? healthy / products * 100 : null,
    totalValue: decimal(value, 4), missingCosts, pricedStock,
    averages: units.map(([unit, row]) => ({ unit, average: decimal((row.quantity * 200n + BigInt(row.products)) / (2n * BigInt(row.products)), 2) })),
    stock: units.filter(([, row]) => row.quantity > 0n).map(([unit, row]) => ({ unit, quantity: String(row.quantity) })),
    categories: [...byCategory.values()].sort((a, b) => a.value === b.value ? a.name.localeCompare(b.name) : a.value > b.value ? -1 : 1)
~~~~

**With this:**

~~~~javascript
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
~~~~

## File: `backend/src/unified-inventory.js`

**Replace this:**

~~~~javascript
import { db } from './db.js';
import { field, HttpError, integer } from './validation.js';

const pageSize = 25;
~~~~

**With this:**

~~~~javascript
import { db } from './db.js';
import { field, HttpError, integer } from './validation.js';
import { productBalances, productStockStatus } from './stock-classification.js';

const pageSize = 25;
~~~~

**Replace this:**

~~~~javascript

  const [rows] = await reader.execute(`WITH balances AS (
    SELECT product_id,SUM(quantity) AS available_quantity FROM stock_balances GROUP BY product_id
  ), inventory AS (
    SELECT p.id,p.sku,p.name,p.category_id,c.name AS category,p.default_location_id,
      l.name AS default_location,p.material_form,p.stock_unit,p.reorder_level,p.active,b.available_quantity,
      CASE WHEN b.product_id IS NULL THEN 'not_initialized'
        WHEN b.available_quantity=0 THEN 'out_of_stock'
        WHEN b.available_quantity<=p.reorder_level THEN 'low_stock'
        ELSE 'in_stock' END AS stock_status
    FROM products p LEFT JOIN categories c ON c.id=p.category_id
    LEFT JOIN locations l ON l.id=p.default_location_id LEFT JOIN balances b ON b.product_id=p.id
~~~~

**With this:**

~~~~javascript

  const [rows] = await reader.execute(`WITH balances AS (
    ${productBalances}
  ), inventory AS (
    SELECT p.id,p.sku,p.name,p.category_id,c.name AS category,p.default_location_id,
      l.name AS default_location,p.material_form,p.stock_unit,p.reorder_level,p.active,b.quantity AS available_quantity,
      ${productStockStatus} AS stock_status
    FROM products p LEFT JOIN categories c ON c.id=p.category_id
    LEFT JOIN locations l ON l.id=p.default_location_id LEFT JOIN balances b ON b.product_id=p.id
~~~~

**Replace this:**

~~~~javascript
      AND (?='' OR i.stock_status=?)
      AND (? IS NULL OR EXISTS (
        SELECT 1 FROM stock_balances b WHERE b.product_id=i.id AND b.location_id=?
      ) OR (i.available_quantity IS NULL AND i.default_location_id=?))
  ), paged AS (
~~~~

**With this:**

~~~~javascript
      AND (?='' OR i.stock_status=?)
      AND (? IS NULL OR EXISTS (
        SELECT 1 FROM stock_balances b WHERE b.product_id=i.id AND b.location_id=? AND b.has_movement=TRUE
      ) OR (i.available_quantity IS NULL AND i.default_location_id=?))
  ), paged AS (
~~~~

**Replace this:**

~~~~javascript
  SELECT summary.*, (SELECT COUNT(*) FROM matches) AS total, paged.*,
    (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',l.id,'name',l.name,'quantity',b.quantity))
      FROM stock_balances b JOIN locations l ON l.id=b.location_id WHERE b.product_id=paged.id) AS stock_locations
  FROM summary LEFT JOIN paged ON TRUE ORDER BY ${sort}`,
  [search, search, search, category, category, active, active, stockStatus, stockStatus,
~~~~

**With this:**

~~~~javascript
  SELECT summary.*, (SELECT COUNT(*) FROM matches) AS total, paged.*,
    (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',l.id,'name',l.name,'quantity',b.quantity))
      FROM stock_balances b JOIN locations l ON l.id=b.location_id AND l.active=TRUE
      WHERE b.product_id=paged.id AND b.has_movement=TRUE) AS stock_locations
  FROM summary LEFT JOIN paged ON TRUE ORDER BY ${sort}`,
  [search, search, search, category, category, active, active, stockStatus, stockStatus,
~~~~

## File: `frontend/src/Dashboard.jsx`

**Replace this:**

~~~~jsx
  ['low', 'Low Stock', 'Need Attention'],
  ['out', 'Out of Stock', 'Urgent'],
];

~~~~

**With this:**

~~~~jsx
  ['low', 'Low Stock', 'Need Attention'],
  ['out', 'Out of Stock', 'Urgent'],
  ['notInitialized', 'Not Initialized', 'Not Initialized'],
];

~~~~

**Replace this:**

~~~~jsx
        </Metric>
        <Metric title="Avg Stock Level" value={data.averages.length ? <ul className="dashboard-averages">{data.averages.map(row =>
          <li key={row.unit}>{numeric.format(row.average)} <small>{row.unit}</small></li>)}</ul> : '—'}>Average stock per product</Metric>
        <Metric title="Stock Health" value={data.stockHealth == null ? '—' : percent.format(data.stockHealth / 100)} tone="healthy">Products with healthy stock</Metric>
        <Metric title="Available Remnants" value={numeric.format(data.availableRemnants)}>Reusable material remnants</Metric>
        <Metric title="Returned Products" value={numeric.format(data.returnedProducts)}>Products with posted returns</Metric>
~~~~

**With this:**

~~~~jsx
        </Metric>
        <Metric title="Avg Stock Level" value={data.averages.length ? <ul className="dashboard-averages">{data.averages.map(row =>
          <li key={row.unit}>{numeric.format(row.average)} <small>{row.unit}</small></li>)}</ul> : '—'}>Average per initialized product</Metric>
        <Metric title="Stock Health" value={data.stockHealth == null ? '—' : percent.format(data.stockHealth / 100)} tone="healthy">Healthy share of initialized products</Metric>
        <Metric title="Available Remnants" value={numeric.format(data.availableRemnants)}>Reusable material remnants</Metric>
        <Metric title="Returned Products" value={numeric.format(data.returnedProducts)}>Products with posted returns</Metric>
~~~~

## File: `frontend/src/dashboard.css`

**Replace this:**

~~~~css
.stock-pie .low, .stock-legend .low { fill: #e9ae3d; background: #e9ae3d; }
.stock-pie .out, .stock-legend .out { fill: #c14e4d; background: #c14e4d; }
.stock-legend { list-style: none; margin: 0; padding: 0; }
.stock-legend li { display: grid; grid-template-columns: 10px 1fr auto auto; gap: 7px; align-items: center; margin-bottom: 9px; font-size: .82rem; }
.stock-legend li > :first-child { width: 10px; height: 10px; border-radius: 3px; }
.stock-legend small { color: var(--muted); }
.stock-summaries { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 7px; margin: 14px 0 0; }
.stock-summaries div { background: #f3f6fa; padding: .55rem; border-radius: var(--control); overflow-wrap: anywhere; }
.stock-summaries dt { font-size: .73rem; color: var(--muted); }
~~~~

**With this:**

~~~~css
.stock-pie .low, .stock-legend .low { fill: #e9ae3d; background: #e9ae3d; }
.stock-pie .out, .stock-legend .out { fill: #c14e4d; background: #c14e4d; }
.stock-pie .notInitialized, .stock-legend .notInitialized { fill: #788391; background: #788391; }
.stock-legend { list-style: none; margin: 0; padding: 0; }
.stock-legend li { display: grid; grid-template-columns: 10px 1fr auto auto; gap: 7px; align-items: center; margin-bottom: 9px; font-size: .82rem; }
.stock-legend li > :first-child { width: 10px; height: 10px; border-radius: 3px; }
.stock-legend small { color: var(--muted); }
.stock-summaries { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%, 90px),1fr)); gap: 7px; margin: 14px 0 0; }
.stock-summaries div { background: #f3f6fa; padding: .55rem; border-radius: var(--control); overflow-wrap: anywhere; }
.stock-summaries dt { font-size: .73rem; color: var(--muted); }
~~~~

## File: `backend/test/dashboard.test.js`

**Replace this:**

~~~~javascript
test('dashboard reconciles status, values and exclusive unit averages', () => {
  const output = summarizeDashboard([
    { category_id: 1, category: 'A', unit: 'pieces', products: '3', quantity: '10', out_count: '1',
      low_count: '1', missing_costs: '1', priced_stock: '1', value_scaled: '123450' },
    { category_id: 1, category: 'A', unit: 'lengths', products: '2', quantity: '6', out_count: '1',
      low_count: '0', missing_costs: '0', priced_stock: '1', value_scaled: '300000' },
    { category_id: 2, category: 'B', unit: 'pieces', products: '1', quantity: '1', out_count: '0',
      low_count: '1', missing_costs: '0', priced_stock: '1', value_scaled: '50' },
  ]);
  assert.deepEqual(output.distribution, { healthy: 2, low: 2, out: 2 });
  assert.equal(output.products, 6);
  assert.equal(output.stockHealth, 2 / 6 * 100);
  assert.equal(output.missingCosts, 1);
  assert.equal(output.totalValue, '42.3500');
  assert.deepEqual(output.categories.map(row => [row.name, row.value]), [['A', '42.3450'], ['B', '0.0050']]);
  assert.deepEqual(output.averages, [{ unit: 'lengths', average: '3.00' }, { unit: 'pieces', average: '2.75' }]);
  assert.equal(summarizeDashboard([]).stockHealth, null);
});
~~~~

**With this:**

~~~~javascript
test('dashboard reconciles status, values and exclusive unit averages', () => {
  const output = summarizeDashboard([
    { category_id: 1, category: 'A', unit: 'pieces', products: '3', initialized: '2', quantity: '10', out_count: '1',
      low_count: '1', missing_costs: '1', priced_stock: '1', value_scaled: '123450' },
    { category_id: 1, category: 'A', unit: 'lengths', products: '2', initialized: '2', quantity: '6', out_count: '1',
      low_count: '0', missing_costs: '0', priced_stock: '1', value_scaled: '300000' },
    { category_id: 2, category: 'B', unit: 'pieces', products: '1', initialized: '1', quantity: '1', out_count: '0',
      low_count: '1', missing_costs: '0', priced_stock: '1', value_scaled: '50' },
  ]);
  assert.deepEqual(output.distribution, { healthy: 1, low: 2, out: 2, notInitialized: 1 });
  assert.equal(output.products, 6);
  assert.equal(output.stockHealth, 20);
  assert.equal(output.missingCosts, 1);
  assert.equal(output.totalValue, '42.3500');
  assert.deepEqual(output.categories.map(row => [row.name, row.value]), [['A', '42.3450'], ['B', '0.0050']]);
  assert.deepEqual(output.averages, [{ unit: 'lengths', average: '3.00' }, { unit: 'pieces', average: '3.67' }]);
  assert.equal(summarizeDashboard([]).stockHealth, null);
});
~~~~

## File: `backend/test/product-stock.mysql.test.js`

**Replace this:**

~~~~javascript

    const [extra] = await db.query("INSERT INTO locations (name) VALUES ('Second Rack')");
    await db.execute('INSERT INTO stock_balances (product_id,location_id,quantity) VALUES (?,?,2)', [created.id, extra.insertId]);
    await db.execute('UPDATE products SET reorder_level=9 WHERE id=?', [created.id]);
    const pieces = await send('/products', { ...product, requestId: randomUUID(), sku: 'TEST-PIECES', stockUnit: 'pieces', unitCost: '', quantity: 3 });
~~~~

**With this:**

~~~~javascript

    const [extra] = await db.query("INSERT INTO locations (name) VALUES ('Second Rack')");
    await db.execute('INSERT INTO stock_balances (product_id,location_id,quantity,has_movement) VALUES (?,?,2,TRUE)', [created.id, extra.insertId]);
    await db.execute('INSERT INTO stock_balances (product_id,location_id,quantity,has_movement) VALUES (?,?,80,TRUE)', [created.id, inactive.insertId]);
    await db.execute('UPDATE products SET reorder_level=9 WHERE id=?', [created.id]);
    const pieces = await send('/products', { ...product, requestId: randomUUID(), sku: 'TEST-PIECES', stockUnit: 'pieces', unitCost: '', quantity: 3 });
~~~~

**Replace this:**

~~~~javascript
    const overview = await get('/dashboard');
    assert.equal(overview.products, 3);
    assert.deepEqual(overview.distribution, { healthy: 1, low: 1, out: 1 });
    assert.equal(overview.stockHealth, 1 / 3 * 100);
    assert.deepEqual(overview.averages, [{ unit: 'pieces', average: '3.00' }, { unit: 'plates', average: '4.50' }]);
    assert.equal(overview.totalValue, '891.0000');
    assert.equal(overview.categories[0].value, overview.totalValue);
~~~~

**With this:**

~~~~javascript
    const overview = await get('/dashboard');
    assert.equal(overview.products, 3);
    assert.deepEqual(overview.distribution, { healthy: 1, low: 1, out: 0, notInitialized: 1 });
    assert.equal(overview.stockHealth, 50);
    assert.deepEqual(overview.averages, [{ unit: 'pieces', average: '3.00' }, { unit: 'plates', average: '9.00' }]);
    const updated = await get('/inventory?status=active');
    assert.deepEqual(updated.products.map(row => row.stock_status).sort(), ['in_stock', 'low_stock', 'not_initialized']);
    assert.equal(Number(updated.products.find(row => row.id === created.id).available_quantity), 9);
    const zeroId = updated.products.find(row => row.sku === 'TEST-ZERO').id;
    await db.execute('INSERT INTO stock_balances (product_id,location_id,quantity) VALUES (?,?,0)', [zeroId, inactive.insertId]);
    assert.equal((await get('/dashboard')).distribution.notInitialized, 1);
    await db.execute('UPDATE stock_balances SET has_movement=TRUE WHERE product_id=? AND location_id=?', [zeroId, inactive.insertId]);
    assert.deepEqual((await get('/dashboard')).distribution, { healthy: 1, low: 1, out: 1, notInitialized: 0 });
    assert.equal((await get('/inventory?stockStatus=out_of_stock')).products[0].id, zeroId);
    assert.equal(overview.totalValue, '891.0000');
    assert.equal(overview.categories[0].value, overview.totalValue);
~~~~

## File: `frontend/test/live-data-transition.spec.js`

**Replace this:**

~~~~javascript
    if (path === '/api/session') return route.fulfill({ json: { id: 1, username: 'test-admin', name: 'Test Administrator', role: 'admin' } });
    if (path === '/api/dashboard') return online ? route.fulfill({ json: {
      products: empty ? 0 : 7, distribution: empty ? { healthy: 0, low: 0, out: 0 } : { healthy: 4, low: 1, out: 2 },
      totalValue: '0', missingCosts: empty ? 0 : 1, averages: empty ? [] : [{ unit: 'pieces', average: '3.33' }],
      stockHealth: empty ? null : 4 / 7 * 100, availableRemnants: 0, returnedProducts: 0, categories: [], recentMovements: [],
    } })
      : route.fulfill({ status: 503, json: { error: 'The inventory database is unavailable.' } });
~~~~

**With this:**

~~~~javascript
    if (path === '/api/session') return route.fulfill({ json: { id: 1, username: 'test-admin', name: 'Test Administrator', role: 'admin' } });
    if (path === '/api/dashboard') return online ? route.fulfill({ json: {
      products: empty ? 0 : 7, distribution: empty ? { healthy: 0, low: 0, out: 0, notInitialized: 0 }
        : { healthy: 4, low: 1, out: 1, notInitialized: 1 },
      totalValue: '0', missingCosts: empty ? 0 : 1, averages: empty ? [] : [{ unit: 'pieces', average: '3.33' }],
      stockHealth: empty ? null : 4 / 6 * 100, availableRemnants: 0, returnedProducts: 0, categories: [], recentMovements: [],
    } })
      : route.fulfill({ status: 503, json: { error: 'The inventory database is unavailable.' } });
~~~~

**Replace this:**

~~~~javascript
  await expect(cards.getByRole('article').filter({ hasText: 'Total Products' })).toContainText('7');
  const pie = page.getByRole('group', { name: 'Stock status pie chart' });
  await expect(pie.locator('path')).toHaveCount(3);
  await expect(pie.locator('path').first()).toHaveAttribute('aria-label', 'In Stock: 4 (57.1%)');
  await expect(cards.getByRole('article').filter({ hasText: 'Stock Health' })).toContainText('57.1%');
  await expect(page.getByText('Retired local product')).toHaveCount(0);

~~~~

**With this:**

~~~~javascript
  await expect(cards.getByRole('article').filter({ hasText: 'Total Products' })).toContainText('7');
  const pie = page.getByRole('group', { name: 'Stock status pie chart' });
  await expect(pie.locator('path')).toHaveCount(4);
  await expect(pie.locator('path.notInitialized')).toHaveAttribute('aria-label', 'Not Initialized: 1 (14.3%)');
  await expect(pie.locator('path').first()).toHaveAttribute('aria-label', 'In Stock: 4 (57.1%)');
  await expect(cards.getByRole('article').filter({ hasText: 'Stock Health' })).toContainText('66.7%');
  await expect(page.getByText('Retired local product')).toHaveCount(0);

~~~~

## File: `frontend/test/account.spec.js`

**Replace this:**

~~~~javascript
    const method = route.request().method();
    if (path === '/api/health/database') return route.fulfill({ json: { status: 'ok' } });
    if (path === '/api/dashboard') return route.fulfill({ json: { products: 0, distribution: { healthy: 0, low: 0, out: 0 },
      totalValue: '0', missingCosts: 0, averages: [], stockHealth: null, availableRemnants: 0, returnedProducts: 0,
      categories: [], recentMovements: [] } });
~~~~

**With this:**

~~~~javascript
    const method = route.request().method();
    if (path === '/api/health/database') return route.fulfill({ json: { status: 'ok' } });
    if (path === '/api/dashboard') return route.fulfill({ json: { products: 0, distribution: { healthy: 0, low: 0, out: 0, notInitialized: 0 },
      totalValue: '0', missingCosts: 0, averages: [], stockHealth: null, availableRemnants: 0, returnedProducts: 0,
      categories: [], recentMovements: [] } });
~~~~

## File: `backend/src/stock-classification.js`

New file, complete contents.

~~~~javascript
// Deactivating a location preserves initialization and removes its quantity
// from stock available for active operations.
export const productBalances = `SELECT b.product_id,
  SUM(CASE WHEN l.active=TRUE THEN b.quantity ELSE 0 END) AS quantity
  FROM stock_balances b JOIN locations l ON l.id=b.location_id
  WHERE b.has_movement=TRUE GROUP BY b.product_id`;

// Both readers alias their product row as p and the grouped balance as b.
export const productStockStatus = `CASE WHEN b.product_id IS NULL THEN 'not_initialized'
  WHEN b.quantity=0 THEN 'out_of_stock'
  WHEN b.quantity<=COALESCE(p.reorder_level,0) THEN 'low_stock'
  ELSE 'in_stock' END`;
~~~~
