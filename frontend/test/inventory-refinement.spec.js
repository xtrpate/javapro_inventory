import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('inventory cards, filters, row navigation and shared Add Product route', async ({ page }, testInfo) => {
  const row = { id: 20, sku: 'TEST-020', name: 'Inventory fixture', category: 'Parts', stock_unit: 'pieces',
    stock_status: 'not_initialized', available_quantity: null, active: 1, locations: [], stock: [] };
  const productRequests = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/session') return route.fulfill({ json: { name: 'Test Admin', role: 'admin' } });
    if (url.pathname === '/api/dashboard') return route.fulfill({ json: {
      products: 26, distribution: { healthy: 15, low: 6, out: 4, notInitialized: 1 },
      totalValue: '0', missingCosts: 0, averages: [], stockHealth: 60, availableRemnants: 0, returnedProducts: 0,
      categories: [], recentMovements: [],
    } });
    if (url.pathname === '/api/inventory') {
      productRequests.push(url.searchParams);
      return route.fulfill({ json: { products: [row], total: 26, pageSize: 25,
        summary: { registered: 26, in_stock: 15, low_stock: 6, out_of_stock: 4, not_initialized: 1 } } });
    }
    if (url.pathname === '/api/lookups') return route.fulfill({ json: {
      categories: [{ id: 1, name: 'Parts', active: 1 }], locations: [{ id: 2, name: 'Rack A', active: 1 }],
    } });
    if (url.pathname === '/api/products/20') return route.fulfill({ json: row });
    if (url.pathname === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    throw new Error('Unexpected API request ' + url.pathname);
  });
  await page.goto(new URL('/', origin).href);
  await expect(page.getByRole('region', { name: 'Inventory key metrics' }).getByRole('article')).toHaveCount(8);
  await expect(page.getByRole('group', { name: 'Stock status pie chart' }).locator('path')).toHaveCount(4);
  const cardClass = await page.getByRole('article').first().getAttribute('class');
  await page.getByRole('link', { name: 'Add Product', exact: true }).click();
  await expect(page).toHaveURL(/\/inventory\/products\/new$/);
  await page.goto(new URL('/inventory?sort=name&status=inactive', origin).href);
  const metrics = page.getByRole('region', { name: 'Inventory summary' });
  await expect(metrics.getByRole('heading')).toHaveText(['Total Products', 'In Stock', 'Low Stock', 'Out of Stock']);
  await expect(metrics.getByRole('article').first()).toHaveAttribute('class', cardClass);
  if (testInfo.project.name === 'desktop') {
    const cardTopPositions = await metrics.getByRole('article').evaluateAll(cards => cards.map(card => card.offsetTop));
    expect(new Set(cardTopPositions).size).toBe(1);
  }
  await expect(page.locator('.inventory-filters label')).toHaveCount(4);
  expect(productRequests.at(-1).has('sort')).toBe(false);
  expect(productRequests.at(-1).has('status')).toBe(false);
  await page.getByLabel('Category', { exact: true }).selectOption('1');
  await page.getByLabel('Storage Location', { exact: true }).selectOption('2');
  await page.getByLabel('Stock Status', { exact: true }).selectOption('not_initialized');
  await page.getByLabel('Search', { exact: true }).fill('TEST');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  expect(productRequests.at(-1).get('stockStatus')).toBe('not_initialized');
  expect(productRequests.at(-1).get('q')).toBe('TEST');
  expect(productRequests.at(-1).get('category')).toBe('1');
  expect(productRequests.at(-1).get('location')).toBe('2');
  const product = page.getByRole('row', { name: /TEST-020/ });
  await expect(product.getByText('TEST-020')).toHaveCSS('text-decoration-line', 'none');
  await expect(product.getByText('Pieces', { exact: true })).toHaveCSS('white-space', 'nowrap');
  await expect(product.getByRole('link', { name: 'Edit' })).toHaveCount(1);
  await product.getByText('TEST-020').click();
  await expect(page).toHaveURL(/\/inventory\/products\/20$/);
  await page.goBack();
  const details = product.getByRole('link', { name: row.name });
  await details.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/inventory\/products\/20$/);
  await page.goBack();
  await product.getByRole('link', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/inventory\/products\/20\/edit$/);
});
