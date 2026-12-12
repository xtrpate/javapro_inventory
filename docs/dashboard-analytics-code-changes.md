# Dashboard analytics source changes

See the [development report](dashboard-analytics-report.md) for implementation and verification.

## File: `backend/src/inventory-read.js`

**Replace this:**

~~~~javascript
import { HttpError, integer } from './validation.js';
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
~~~~

**With this:**

~~~~javascript
import { HttpError, integer } from './validation.js';
import { readUnifiedInventory } from './unified-inventory.js';
import { readDashboard } from './dashboard.js';

export function inventoryReadRouter() {
  const router = Router();
  router.get('/inventory', authenticate, async (req, res) => res.json(await readUnifiedInventory(req.query)));
  router.get('/dashboard', authenticate, async (_req, res) => res.json(await readDashboard()));
  router.get('/stock', authenticate, async (req, res) => {
    const location = req.query.location ? integer(req.query.location, 'Storage location', { max: 4294967295 }) : null;
~~~~

## File: `frontend/src/overview.jsx`

**Replace this:**

~~~~jsx
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';
~~~~

**With this:**

~~~~jsx
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';
~~~~

**Replace this:**

~~~~jsx
const movementLabel = kind => movementNames[kind] || kind.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());

export function Dashboard() {
  const summary = useData('/dashboard');
  const history = useData('/movements');
  const unavailable = ['Low-stock products', 'Out-of-stock products', 'Available remnants', 'Unread alerts'];
  return <Page title="Dashboard" detail="Current catalogue and recorded inventory activity.">
    <div className="stack">
      <Data state={summary}>{data => <>
        <div className="metrics">
          <Link className="metric" to="/products"><span>Registered products</span><strong>{number(data.products)}</strong></Link>
          <Link className="metric" to="/inventory"><span>Available full-sized stock</span>
            {data.stock.length ? <ul className="metric-data" aria-label="Available quantities by unit">
              {data.stock.map(row => <li key={row.unit}>{number(row.quantity)} {row.unit}</li>)}
            </ul> : <span className="integration-status">No stock balances recorded.</span>}</Link>
          <Link className="metric" to="/movements"><span>Posted movements</span>
            <strong>{number(data.activity.reduce((sum, row) => sum + BigInt(row.total), 0n))}</strong></Link>
          {unavailable.map(label => <div className="metric" key={label}><span>{label}</span>
            <span className="integration-status">Integration pending</span></div>)}
        </div>
        <section className="panel"><h2>Inventory activity</h2>
          {data.activity.length ? <div className="bars">
            {data.activity.map(row => <div className="bar" key={row.kind}><span>{movementLabel(row.kind)}</span>
              <meter aria-label={movementLabel(row.kind)} min="0" max={Math.max(1, ...data.activity.map(item => Number(item.total)))} value={row.total} />
              <strong>{number(row.total)}</strong></div>)}
          </div> : <p className="empty">No movements have been posted.</p>}
        </section>
      </>}</Data>
      <section className="panel"><div className="section-heading"><h2>Recent movements</h2><Link to="/movements">View history</Link></div>
        <Data state={history}>{data => <Table label="Recent movements" empty="No recent movements found." columns={['Reference No.','Movement Type','Processed By','Posted at']}
          rows={data.movements.slice(0, 5).map(row => ({ key: row.id,
            cells: [row.reference || '#' + row.id, movementLabel(row.kind), row.username, displayDate(row.created_at)],
          }))} />}</Data>
      </section>
    </div>
  </Page>;
}

export function Stock() {
~~~~

**With this:**

~~~~jsx
const movementLabel = kind => movementNames[kind] || kind.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());

export { Dashboard } from './Dashboard.jsx';

export function Stock() {
~~~~

## File: `backend/test/inventory-read.test.js`

**Replace this:**

~~~~javascript
    return [[]];
  });
  t.mock.method(db, 'query', async sql => {
    reads.push(sql);
    if (sql.includes('COUNT(*) AS products')) return [[{ products: '3' }]];
    if (sql.includes('SUM(b.quantity)') || sql.includes('FROM stock_movements')) return [[]];
    throw new Error('Unexpected inventory query');
  });
  const app = express();
  app.use(inventoryReadRouter());
~~~~

**With this:**

~~~~javascript
    return [[]];
  });
  const app = express();
  app.use(inventoryReadRouter());
~~~~

**Replace this:**

~~~~javascript
  assert.equal(stock.status, 200);
  assert.deepEqual(await stock.json(), []);
  const dashboard = await fetch(base + '/dashboard', { headers });
  assert.equal(dashboard.status, 200);
  assert.deepEqual(await dashboard.json(), { products: '3', stock: [], activity: [] });
  assert.equal((await fetch(base + '/movements', { method: 'POST', headers })).status, 404);
  assert.ok(reads.every(sql => sql.startsWith('SELECT')));
~~~~

**With this:**

~~~~javascript
  assert.equal(stock.status, 200);
  assert.deepEqual(await stock.json(), []);
  assert.equal((await fetch(base + '/dashboard')).status, 401);
  assert.equal((await fetch(base + '/movements', { method: 'POST', headers })).status, 404);
  assert.ok(reads.every(sql => sql.startsWith('SELECT')));
~~~~

## File: `backend/test/product-stock.mysql.test.js`

**Replace this:**

~~~~javascript
    assert.equal((await failed.json()).code, 'ER_SIGNAL_EXCEPTION');
    assert.deepEqual(await ledgerCounts(), [2, 1, 1, 1, 1, 2]);
  });
~~~~

**With this:**

~~~~javascript
    assert.equal((await failed.json()).code, 'ER_SIGNAL_EXCEPTION');
    assert.deepEqual(await ledgerCounts(), [2, 1, 1, 1, 1, 2]);

    const [extra] = await db.query("INSERT INTO locations (name) VALUES ('Second Rack')");
    await db.execute('INSERT INTO stock_balances (product_id,location_id,quantity) VALUES (?,?,2)', [created.id, extra.insertId]);
    await db.execute('UPDATE products SET reorder_level=9 WHERE id=?', [created.id]);
    const pieces = await send('/products', { ...product, requestId: randomUUID(), sku: 'TEST-PIECES', stockUnit: 'pieces', unitCost: '', quantity: 3 });
    assert.equal(pieces.status, 201);
    const piecesId = (await pieces.json()).id;
    const [[actor]] = await db.query("SELECT id FROM users WHERE username='receipt-admin'");
    async function history(kind, posted, reversed = null) {
      const [result] = await db.execute(`INSERT INTO stock_movements (kind,request_id,request_hash,user_id,effective_at,created_at,reversal_of)
        VALUES (?,?,?,?,?,?,?)`, [kind, randomUUID(), 'a'.repeat(64), actor.id, posted, posted, reversed]);
      return result.insertId;
    }
    const issued = await history('out', '2020-01-01 03:00:00');
    async function returned(productId, reversed) {
      const [source] = await db.execute(`INSERT INTO stock_movement_lines (movement_id,product_id,location_id,quantity_delta)
        VALUES (?,?,?,-2)`, [issued, productId, location.insertId]);
      const posting = await history('return', '2020-01-02 03:00:00');
      const [entry] = await db.execute(`INSERT INTO material_returns (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,effective_at)
        VALUES (?,?,?,?, '2020-01-02 03:00:00')`, ['TEST-RETURN-' + productId, issued, posting, actor.id]);
      const [line] = await db.execute(`INSERT INTO material_return_lines (return_id,source_movement_line_id,destination_location_id,quantity,disposition)
        VALUES (?,?,?,1,'remnant'),(?,?,?,1,'unused')`,
      [entry.insertId, source.insertId, location.insertId, entry.insertId, source.insertId, location.insertId]);
      if (reversed) await history('reversal', '2020-01-03 03:00:00', posting);
      return line.insertId;
    }
    const lineId = await returned(created.id, false);
    await returned(piecesId, true);
    await db.execute(`INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,status)
      VALUES ('TEST-AVAILABLE',?,?,?,'available'),('TEST-DISPOSED',?,?,?,'disposed')`,
    [created.id, lineId, location.insertId, created.id, lineId, location.insertId]);
    await history('transfer', '2020-01-04 03:00:00');
    await history('disposal', '2019-01-04 03:00:00');
    const overview = await get('/dashboard');
    assert.equal(overview.products, 3);
    assert.deepEqual(overview.distribution, { healthy: 1, low: 1, out: 1 });
    assert.equal(overview.stockHealth, 1 / 3 * 100);
    assert.deepEqual(overview.averages, [{ unit: 'pieces', average: '3.00' }, { unit: 'plates', average: '4.50' }]);
    assert.equal(overview.totalValue, '891.0000');
    assert.equal(overview.categories[0].value, overview.totalValue);
    assert.equal(overview.missingCosts, 1);
    assert.equal(overview.availableRemnants, 1);
    assert.equal(overview.returnedProducts, 1);
    assert.deepEqual(overview.recentMovements.slice(0, 4).map(item => item.kind), ['in', 'in', 'transfer', 'reversal']);
  });
~~~~

## File: `frontend/test/account.spec.js`

**Replace this:**

~~~~javascript
    const method = route.request().method();
    if (path === '/api/health/database') return route.fulfill({ json: { status: 'ok' } });
    if (path === '/api/dashboard') return route.fulfill({ json: { products: '15', stock: [], activity: [] } });
    if (path === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    if (path !== '/api/session') throw new Error('Unexpected API request ' + path);
~~~~

**With this:**

~~~~javascript
    const method = route.request().method();
    if (path === '/api/health/database') return route.fulfill({ json: { status: 'ok' } });
    if (path === '/api/dashboard') return route.fulfill({ json: { products: 0, distribution: { healthy: 0, low: 0, out: 0 },
      totalValue: '0', missingCosts: 0, averages: [], stockHealth: null, availableRemnants: 0, returnedProducts: 0,
      categories: [], recentMovements: [] } });
    if (path === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    if (path !== '/api/session') throw new Error('Unexpected API request ' + path);
~~~~

## File: `frontend/test/live-data-transition.spec.js`

**Replace this:**

~~~~javascript
test('the signed-in UI ignores retired browser records and distinguishes empty, pending and API failure', async ({ page }) => {
  let online = true;
  await page.addInitScript(() => {
    localStorage.setItem('javapro.inventory.prototype.v1', JSON.stringify({ products: [{ id: 1, sku: 'RETIRED-LOCAL-ROW', name: 'Retired local product' }] }));
~~~~

**With this:**

~~~~javascript
test('the signed-in UI ignores retired browser records and distinguishes empty, pending and API failure', async ({ page }) => {
  let online = true;
  let empty = false;
  await page.addInitScript(() => {
    localStorage.setItem('javapro.inventory.prototype.v1', JSON.stringify({ products: [{ id: 1, sku: 'RETIRED-LOCAL-ROW', name: 'Retired local product' }] }));
~~~~

**Replace this:**

~~~~javascript
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: { id: 1, username: 'test-admin', name: 'Test Administrator', role: 'admin' } });
    if (path === '/api/dashboard') return online ? route.fulfill({ json: { products: '7', stock: [], activity: [] } })
      : route.fulfill({ status: 503, json: { error: 'The inventory database is unavailable.' } });
    if (path === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
~~~~

**With this:**

~~~~javascript
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: { id: 1, username: 'test-admin', name: 'Test Administrator', role: 'admin' } });
    if (path === '/api/dashboard') return online ? route.fulfill({ json: {
      products: empty ? 0 : 7, distribution: empty ? { healthy: 0, low: 0, out: 0 } : { healthy: 4, low: 1, out: 2 },
      totalValue: '0', missingCosts: empty ? 0 : 1, averages: empty ? [] : [{ unit: 'pieces', average: '3.33' }],
      stockHealth: empty ? null : 4 / 7 * 100, availableRemnants: 0, returnedProducts: 0, categories: [], recentMovements: [],
    } })
      : route.fulfill({ status: 503, json: { error: 'The inventory database is unavailable.' } });
    if (path === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
~~~~

**Replace this:**

~~~~javascript
  });
  await page.goto(new URL('/', server).href);
  await expect(page.getByRole('link', { name: /Registered products/ })).toContainText('7');
  await expect(page.getByText('No stock balances recorded.')).toBeVisible();
  await expect(page.getByText('Low-stock products').locator('..')).toContainText('Integration pending');
  await expect(page.getByText('Retired local product')).toHaveCount(0);

~~~~

**With this:**

~~~~javascript
  });
  await page.goto(new URL('/', server).href);
  const cards = page.getByRole('region', { name: 'Inventory key metrics' });
  await expect(cards.getByRole('article')).toHaveCount(8);
  const width = page.viewportSize().width;
  const columns = await cards.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length);
  expect(columns).toBe(width >= 1280 ? 4 : 2);
  const categoryBox = await page.getByRole('region', { name: 'Inventory by Category' }).boundingBox();
  const distributionBox = await page.getByRole('region', { name: 'Stock Status Distribution' }).boundingBox();
  if (width >= 1024) expect(categoryBox.y).toBe(distributionBox.y);
  else expect(distributionBox.y).toBeGreaterThan(categoryBox.y);
  await expect(cards.locator('svg')).toHaveCount(0);
  await expect(cards.getByRole('article').filter({ hasText: 'Total Products' })).toContainText('7');
  const pie = page.getByRole('group', { name: 'Stock status pie chart' });
  await expect(pie.locator('path')).toHaveCount(3);
  await expect(pie.locator('path').first()).toHaveAttribute('aria-label', 'In Stock: 4 (57.1%)');
  await expect(cards.getByRole('article').filter({ hasText: 'Stock Health' })).toContainText('57.1%');
  await expect(page.getByText('Retired local product')).toHaveCount(0);

~~~~

**Replace this:**

~~~~javascript
  await page.goto(new URL('/', server).href);
  await expect(page.getByRole('alert')).toHaveText('The inventory database is unavailable.');
  await expect(page.getByRole('link', { name: /Registered products/ })).toHaveCount(0);
  await expect(page.getByText('Retired local product')).toHaveCount(0);
  online = true;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('link', { name: /Registered products/ })).toContainText('7');
});
~~~~

**With this:**

~~~~javascript
  await page.goto(new URL('/', server).href);
  await expect(page.getByRole('alert')).toHaveText('The inventory database is unavailable.');
  await expect(cards).toHaveCount(0);
  await expect(page.getByText('Retired local product')).toHaveCount(0);
  online = true;
  empty = true;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(cards.getByRole('article').filter({ hasText: 'Total Products' })).toContainText('0');
  await expect(page.getByText('No active products to classify.')).toBeVisible();
  await expect(pie).toHaveCount(0);
});
~~~~

## File: `frontend/test/workspace.spec.js`

**Replace this:**

~~~~javascript
﻿import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import axe from 'axe-core';
~~~~

**With this:**

~~~~javascript
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import axe from 'axe-core';
~~~~

**Replace this:**

~~~~javascript
    expect(width).toBe(info.project.name === 'desktop' ? 245 : 112);
  }
  await expect(page.getByRole('heading', { name: 'Recent movements' })).toBeVisible();
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(item => ({
~~~~

**With this:**

~~~~javascript
    expect(width).toBe(info.project.name === 'desktop' ? 245 : 112);
  }
  await expect(page.getByRole('heading', { name: 'Recent Movement History' })).toBeVisible();
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(item => ({
~~~~

## File: `scripts/verify-live-auth.js`

**Replace this:**

~~~~javascript
  step = 'Compare dashboard, stock, movements and reconciliation read APIs with MySQL';
  const [[counts]] = await db.query(`SELECT (SELECT COUNT(*) FROM products) AS products,
    (SELECT COUNT(*) FROM stock_balances) AS balances, (SELECT COUNT(*) FROM stock_movements) AS movements`);
  const responses = await Promise.all(['/dashboard','/stock','/movements','/reports/reconciliation'].map(path => page.request.get('/api' + path)));
~~~~

**With this:**

~~~~javascript
  step = 'Compare dashboard, stock, movements and reconciliation read APIs with MySQL';
  const [[counts]] = await db.query(`SELECT (SELECT COUNT(*) FROM products) AS products,
    (SELECT COUNT(*) FROM products WHERE active=TRUE) AS active_products,
    (SELECT COUNT(*) FROM stock_balances) AS balances, (SELECT COUNT(*) FROM stock_movements) AS movements`);
  const responses = await Promise.all(['/dashboard','/stock','/movements','/reports/reconciliation'].map(path => page.request.get('/api' + path)));
~~~~

**Replace this:**

~~~~javascript
  const [dashboard, balances, movements, reconciliation] = await Promise.all(responses.map(response => response.json()));
  const groupedCount = dashboard.activity.reduce((total, item) => total + BigInt(item.total), 0n);
  check(step, Number(dashboard.products) === Number(counts.products) && balances.length === Number(counts.balances) &&
    movements.movements.length === Math.min(25, Number(counts.movements)) && reconciliation.length === Number(counts.balances) &&
    groupedCount === BigInt(counts.movements));
  results.liveCounts = counts;

  step = 'Render the dashboard with the live product count and pending alert metrics';
  await page.goto(origin + '/');
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  await page.getByRole('link', { name: /Registered products/ }).getByText(new Intl.NumberFormat().format(counts.products), { exact: true }).waitFor();
  await page.getByText('Integration pending', { exact: true }).first().waitFor();
  check(step, true);
  for (const [path, title, count, empty] of [
~~~~

**With this:**

~~~~javascript
  const [dashboard, balances, movements, reconciliation] = await Promise.all(responses.map(response => response.json()));
  const groupedCount = dashboard.activity.reduce((total, item) => total + BigInt(item.total), 0n);
  check(step, Number(dashboard.products) === Number(counts.active_products) && balances.length === Number(counts.balances) &&
    movements.movements.length === Math.min(25, Number(counts.movements)) && reconciliation.length === Number(counts.balances) &&
    groupedCount === BigInt(counts.movements));
  results.liveCounts = counts;

  step = 'Render the dashboard with the live product count and stock metrics';
  await page.goto(origin + '/');
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  await page.getByRole('article').filter({ hasText: 'Total Products' })
    .getByText(new Intl.NumberFormat('en-PH').format(counts.active_products), { exact: true }).waitFor();
  check(step, true);
  for (const [path, title, count, empty] of [
~~~~

## File: `scripts/test-product-stock-mysql.mjs`

**Replace this:**

~~~~javascript
  reference_sequences: 'INSERT (sequence_key,next_value), UPDATE (next_value)',
  stock_balances: 'INSERT (location_id,product_id,quantity,has_movement,version), UPDATE (quantity,has_movement,version)',
  stock_movements: 'INSERT (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at)',
  stock_movement_lines: 'INSERT (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after)',
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
};

~~~~

**With this:**

~~~~javascript
  reference_sequences: 'INSERT (sequence_key,next_value), UPDATE (next_value)',
  stock_balances: 'INSERT (location_id,product_id,quantity,has_movement,version), UPDATE (quantity,has_movement,version)',
  stock_movements: 'INSERT (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at,created_at,reversal_of)',
  stock_movement_lines: 'INSERT (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after)',
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
  material_returns: 'INSERT',
  material_return_lines: 'INSERT',
  remnants: 'INSERT',
};

~~~~

## File: `backend/src/dashboard.js`

New file, complete contents.

~~~~javascript
import { withConnection } from './db.js';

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
        CAST(COALESCE(SUM(i.quantity*i.unit_cost),0)*10000 AS DECIMAL(65,0)) AS value_scaled
      FROM inventory i LEFT JOIN categories c ON c.id=i.category_id GROUP BY c.id,c.name,i.stock_unit`);
      const [[counts]] = await connection.query(`SELECT
        (SELECT COUNT(*) FROM remnants WHERE status='available') AS available_remnants,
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
      .map(category => ({ ...category, value: decimal(category.value, 4), quantities: category.quantities.sort((a, b) => a.unit.localeCompare(b.unit)) })),
  };
}
~~~~

## File: `frontend/src/Dashboard.jsx`

New file, complete contents.

~~~~jsx
import { Link } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Page, Table, displayDate, movementNames } from './ui.jsx';
import './dashboard.css';

const numeric = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const percent = new Intl.NumberFormat('en-PH', { style: 'percent', maximumFractionDigits: 1 });
const statuses = [
  ['healthy', 'In Stock', 'Healthy Stock'],
  ['low', 'Low Stock', 'Need Attention'],
  ['out', 'Out of Stock', 'Urgent'],
];

function Metric({ title, value, children, tone = '' }) {
  return <article className={'metric dashboard-metric ' + tone}>
    <h2>{title}</h2><div className="dashboard-value">{value}</div><div className="dashboard-description">{children}</div>
  </article>;
}

function Categories({ rows }) {
  const largest = Number(rows[0]?.value ?? 0);
  return <section className="panel" aria-labelledby="dashboard-categories">
    <h2 id="dashboard-categories">Inventory by Category</h2>
    {rows.length ? <ul className="category-values" tabIndex={0} aria-label="Category inventory values">
      {rows.map(row => <li key={row.id ?? 'uncategorized'}>
        <div className="category-heading"><strong>{row.name}</strong><strong>{currency.format(row.value)}</strong></div>
        <div className="category-bar" aria-hidden="true"><div style={{ width: (largest ? Number(row.value) / largest * 100 : 0) + '%' }} /></div>
        <small>{numeric.format(row.products)} products · {row.quantities.map(({ unit, quantity }) => numeric.format(BigInt(quantity)) + ' ' + unit).join(' · ')}
          {row.missingCosts > 0 && ' · ' + numeric.format(row.missingCosts) + ' missing unit cost'}</small>
      </li>)}
    </ul> : <p className="empty">No active products to group by category.</p>}
  </section>;
}

function Distribution({ counts, total }) {
  let offset = 0;
  return <section className="panel" aria-labelledby="dashboard-distribution">
    <h2 id="dashboard-distribution">Stock Status Distribution</h2>
    {total ? <div className="stock-pie-layout">
      <svg viewBox="0 0 204 204" role="group" aria-label="Stock status pie chart" className="stock-pie">
        {statuses.map(([key, label]) => {
          const count = counts[key];
          if (!count) return null;
          const start = offset / total * 2 * Math.PI;
          offset += count;
          const end = offset / total * 2 * Math.PI;
          const point = angle => (102 + 98 * Math.sin(angle)) + ' ' + (102 - 98 * Math.cos(angle));
          const description = label + ': ' + numeric.format(count) + ' (' + percent.format(count / total) + ')';
          const tooltip = <title>{description}</title>;
          const props = { tabIndex: 0, 'aria-label': description, className: key };
          return count === total
            ? <circle key={key} cx="102" cy="102" r="98" {...props}>{tooltip}</circle>
            : <path key={key} d={`M 102 102 L ${point(start)} A 98 98 0 ${count > total / 2 ? 1 : 0} 1 ${point(end)} Z`} {...props}>{tooltip}</path>;
        })}
      </svg>
      <ul className="stock-legend">{statuses.map(([key, label]) => <li key={key}>
        <span className={key} aria-hidden="true" /><span>{label}</span>
        <strong>{numeric.format(counts[key])}</strong><small>{percent.format(counts[key] / total)}</small>
      </li>)}</ul>
    </div> : <p className="empty">No active products to classify.</p>}
    <dl className="stock-summaries">{statuses.map(([key, , label]) => <div key={key}>
      <dt>{label}</dt><dd>{numeric.format(counts[key])}</dd>
    </div>)}</dl>
  </section>;
}

export function Dashboard() {
  const summary = useData('/dashboard');
  return <Page title="Dashboard">
    <Data state={summary}>{data => <div className="stack inventory-dashboard">
      <section className="dashboard-kpis" aria-label="Inventory key metrics">
        <Metric title="Total Products" value={numeric.format(data.products)}>Registered products</Metric>
        <Metric title="Low Stock Alerts" value={numeric.format(data.distribution.low)} tone="low">Products at reorder level</Metric>
        <Metric title="Out of Stock" value={numeric.format(data.distribution.out)} tone="out">Products with no stock</Metric>
        <Metric title="Total Value" value={data.missingCosts > 0 && data.pricedStock === 0 ? '—' : currency.format(data.totalValue)}>Current inventory value
          {data.missingCosts > 0 && <small>Incomplete · {numeric.format(data.missingCosts)} stocked products missing unit cost</small>}
        </Metric>
        <Metric title="Avg Stock Level" value={data.averages.length ? <ul className="dashboard-averages">{data.averages.map(row =>
          <li key={row.unit}>{numeric.format(row.average)} <small>{row.unit}</small></li>)}</ul> : '—'}>Average stock per product</Metric>
        <Metric title="Stock Health" value={data.stockHealth == null ? '—' : percent.format(data.stockHealth / 100)} tone="healthy">Products with healthy stock</Metric>
        <Metric title="Available Remnants" value={numeric.format(data.availableRemnants)}>Reusable material remnants</Metric>
        <Metric title="Returned Products" value={numeric.format(data.returnedProducts)}>Products with posted returns</Metric>
      </section>
      <div className="dashboard-analytics">
        <Categories rows={data.categories} />
        <Distribution counts={data.distribution} total={data.products} />
      </div>
      <section className="panel"><div className="section-heading"><h2>Recent Movement History</h2><Link to="/movements">View history</Link></div>
        <Table label="Recent movement history" empty="No recent movements found." columns={['Reference No.', 'Movement Type', 'Processed By', 'Posted At']}
          rows={data.recentMovements.map(row => ({ key: row.id, cells: [
            row.reference || '#' + row.id,
            movementNames[row.kind] || row.kind.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase()),
            row.username, displayDate(row.created_at),
          ] }))} />
      </section>
    </div>}</Data>
  </Page>;
}
~~~~

## File: `frontend/src/dashboard.css`

New file, complete contents.

~~~~css
.inventory-dashboard { container-type: inline-size; }
.dashboard-kpis, .dashboard-analytics { display: grid; gap: 15px; }
.dashboard-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.dashboard-metric { align-content: start; grid-template-rows: auto 1fr auto; gap: 7px; overflow-wrap: anywhere; }
.dashboard-metric h2 { font: 600 .9rem 'DM Sans', sans-serif; color: var(--navy); }
.dashboard-value { align-self: center; color: var(--navy); font: 700 clamp(1.3rem, 2.4vw, 1.9rem) 'Plus Jakarta Sans', sans-serif; }
.dashboard-description { font-size: .79rem; }
.dashboard-description small { display: block; margin-top: .2rem; color: #754b05; }
.dashboard-metric.low .dashboard-value { color: #825201; }
.dashboard-metric.out .dashboard-value { color: #a42828; }
.dashboard-metric.healthy .dashboard-value { color: #18634a; }
.dashboard-averages { list-style: none; padding: 0; margin: 0; }
.dashboard-averages small { font-size: .8rem; color: var(--muted); }
.category-values { list-style: none; padding: 2px 5px 2px 0; margin: 0; max-height: 24rem; overflow: auto; }
.category-values li + li { margin-top: 13px; }
.category-heading { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .35rem; overflow-wrap: anywhere; font-size: .86rem; }
.category-values small { color: var(--muted); }
.category-bar { height: 8px; background: #edf1f7; border-radius: 5px; margin: 5px 0 2px; }
.category-bar div { background: #284e7b; height: 100%; border-radius: inherit; }
.stock-pie-layout { display: grid; gap: 15px; align-items: center; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); }
.stock-pie { display: block; width: min(100%, 218px); margin: auto; }
.stock-pie :is(circle,path):is(:hover,:focus-visible) { stroke: var(--navy); stroke-width: 3; outline: none; }
.stock-pie .healthy, .stock-legend .healthy { fill: #24855f; background: #24855f; }
.stock-pie .low, .stock-legend .low { fill: #e9ae3d; background: #e9ae3d; }
.stock-pie .out, .stock-legend .out { fill: #c14e4d; background: #c14e4d; }
.stock-legend { list-style: none; margin: 0; padding: 0; }
.stock-legend li { display: grid; grid-template-columns: 10px 1fr auto auto; gap: 7px; align-items: center; margin-bottom: 9px; font-size: .82rem; }
.stock-legend li > :first-child { width: 10px; height: 10px; border-radius: 3px; }
.stock-legend small { color: var(--muted); }
.stock-summaries { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 7px; margin: 14px 0 0; }
.stock-summaries div { background: #f3f6fa; padding: .55rem; border-radius: var(--control); overflow-wrap: anywhere; }
.stock-summaries dt { font-size: .73rem; color: var(--muted); }
.stock-summaries dd { margin: 3px 0 0; font-weight: 700; }
@container (min-width: 780px) { .dashboard-analytics { grid-template-columns: minmax(0,1fr) minmax(0,1fr); } }
@container (min-width: 960px) { .dashboard-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
~~~~

## File: `backend/test/dashboard.test.js`

New file, complete contents.

~~~~javascript
import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeDashboard } from '../src/dashboard.js';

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
