import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend. Inventory API responses are mocked.');

test('sidebar retains the approved order and retired routes leave movement history accessible', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/session') return route.fulfill({ json: { id: 1, name: 'Test Administrator', role: 'admin' } });
    if (pathname === '/api/lookups') return route.fulfill({ json: { categories: [], locations: [] } });
    if (pathname === '/api/products') return route.fulfill({ json: { products: [], total: 0 } });
    if (pathname === '/api/movements') return route.fulfill({ json: {
      movements: ['transfer', 'adjustment', 'disposal'].map((kind, index) => ({
        id: index + 1, kind, reference: 'HISTORY-' + index, username: 'staff', effective_at: '2026-12-01 04:30:00',
        lines: [{ sku: 'HISTORY-SKU', location: 'Historical Rack', quantity_delta: -1, stock_before: 4, stock_after: 3 }],
      })), hasNext: false,
    } });
    throw new Error('Unexpected request ' + pathname);
  });
  await page.goto(new URL('/stock-out', origin).href);
  const menu = page.getByRole('navigation', { name: 'Main navigation', includeHidden: true });
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Toggle navigation' }).click();
  await expect(menu).toBeVisible();
  expect(await menu.locator('.nav-text').allTextContents()).toEqual([
    'Dashboard', 'Product Master', 'Categories', 'Locations', 'Inventory', 'Stock In',
    'Stock Out', 'Movements', 'Material Returns', 'Remnant Inventory', 'Product Search',
    'Customers', 'Excel Import', 'Reports', 'Users', 'Settings',
  ]);
  await expect(menu.getByRole('link', { name: 'Stock Out', exact: true })).toHaveAttribute('aria-current', 'page');
  if (info.project.name !== 'mobile') {
    const toggle = page.getByRole('button', { name: /sidebar/ });
    const initiallyExpanded = await toggle.getAttribute('aria-expanded');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', String(initiallyExpanded !== 'true'));
  }
  await menu.getByRole('link', { name: 'Movements', exact: true }).click();
  for (const label of ['Storage Transfer', 'Stock Adjustment', 'Material Disposal']) {
    await expect(page.getByRole('row', { name: new RegExp(label) })).toBeVisible();
  }
  await page.getByText('View 1 line', { exact: true }).first().click();
  await expect(page.getByText(/Historical Rack.*Stock Before 4.*Stock After 3/).first()).toBeVisible();

  for (const route of ['/transfers', '/adjustments', '/disposal']) {
    await page.goto(new URL(route, origin).href);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  }
  for (const [path, title] of [['products', 'Product Master'], ['search','Product Search'], ['opening-stock','Stock In']]) {
    await page.goto(new URL('/' + path, origin).href);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  await expect(page).toHaveURL(/\/stock-in\?type=opening$/);
  await expect(page.getByRole('link', { name: 'Receive stock' })).toBeVisible();
  expect(errors).toEqual([]);
});
