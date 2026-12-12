import { expect, test } from '@playwright/test';

const server = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!server, 'Requires a running app to serve the deployed frontend assets.');

test('the signed-in UI ignores retired browser records and distinguishes empty, pending and API failure', async ({ page }) => {
  let online = true;
  let empty = false;
  let malformed = false;
  await page.addInitScript(() => {
    localStorage.setItem('javapro.inventory.prototype.v1', JSON.stringify({ products: [{ id: 1, sku: 'RETIRED-LOCAL-ROW', name: 'Retired local product' }] }));
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: { id: 1, username: 'test-admin', name: 'Test Administrator', role: 'admin' } });
    if (path === '/api/dashboard') return online ? route.fulfill({ json: {
      products: empty ? 0 : 7, distribution: empty ? { healthy: 0, low: 0, out: 0, notInitialized: 0 }
        : { healthy: 4, low: 1, out: 1, notInitialized: 1 },
      totalValue: malformed ? 'invalid' : '0', missingCosts: empty ? 0 : 1, averages: empty ? [] : [{ unit: 'pieces', average: '3.33' }],
      stockHealth: empty ? null : 4 / 6 * 100, availableRemnants: 0, returnedProducts: 0, categories: [], recentMovements: [],
    } })
      : route.fulfill({ status: 503, json: { error: 'The inventory database is unavailable.' } });
    if (path === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    if (path === '/api/inventory') return route.fulfill({ json: {
      summary: { registered: 0, in_stock: 0, low_stock: 0, out_of_stock: 0, not_initialized: 0 },
      products: [], total: 0, page: 1, pageSize: 25,
    } });
    if (path === '/api/reports/inventory/data') return route.fulfill({ json: { title: 'Inventory Summary', rows: [],
      page: 1, pageSize: 25, total: 0, generatedAt: '2026-12-12T00:00:00Z', appliedFilters: [], metrics: [], groups: [] } });
    if (path === '/api/lookups') return route.fulfill({ json: { categories: [], locations: [] } });
    throw new Error('Unexpected request ' + path);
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
  await expect(pie.locator('path')).toHaveCount(4);
  await expect(pie.locator('path.notInitialized')).toHaveAttribute('aria-label', 'Not Initialized: 1 (14.3%)');
  await expect(pie.locator('path').first()).toHaveAttribute('aria-label', 'In Stock: 4 (57.1%)');
  await expect(cards.getByRole('article').filter({ hasText: 'Stock Health' })).toContainText('66.7%');
  await expect(page.getByText('Retired local product')).toHaveCount(0);

  await page.goto(new URL('/inventory', server).href);
  await expect(page.getByText('No products are registered.')).toBeVisible();
  await page.goto(new URL('/stock-in', server).href);
  await expect(page.getByRole('heading', { name: 'Stock In History' })).toBeVisible();
  await expect(page.getByText('location is required before posting stock.', { exact: false })).toBeVisible();
  await page.goto(new URL('/reports', server).href);
  await expect(page.getByText('No records match this report.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export to Excel' })).toBeDisabled();

  online = false;
  await page.goto(new URL('/', server).href);
  await expect(page.getByRole('alert')).toHaveText('The inventory database is unavailable.');
  await expect(cards).toHaveCount(0);
  await expect(page.getByText('Retired local product')).toHaveCount(0);
  online = true;
  empty = true;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(cards.getByRole('article').filter({ hasText: 'Total Products' })).toContainText('0');
  await expect(page.getByText('No active products to classify.')).toBeVisible();
  malformed = true;
  await page.reload();
  await expect(page.getByRole('alert')).toHaveText('The inventory service returned an invalid response. Try again.');
  await expect(cards).toHaveCount(0);
  await expect(pie).toHaveCount(0);
});
