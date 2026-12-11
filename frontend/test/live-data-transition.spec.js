import { expect, test } from '@playwright/test';

const server = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!server, 'Requires a running app to serve the deployed frontend assets.');

test('the signed-in UI ignores retired browser records and distinguishes empty, pending and API failure', async ({ page }) => {
  let online = true;
  await page.addInitScript(() => {
    localStorage.setItem('javapro.inventory.prototype.v1', JSON.stringify({ products: [{ id: 1, sku: 'RETIRED-LOCAL-ROW', name: 'Retired local product' }] }));
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: { id: 1, username: 'test-admin', name: 'Test Administrator', role: 'admin' } });
    if (path === '/api/dashboard') return online ? route.fulfill({ json: { products: '7', stock: [], activity: [] } })
      : route.fulfill({ status: 503, json: { error: 'The inventory database is unavailable.' } });
    if (path === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    if (path === '/api/stock' || path === '/api/reports/reconciliation') return route.fulfill({ json: [] });
    if (path === '/api/lookups') return route.fulfill({ json: { categories: [], locations: [] } });
    throw new Error('Unexpected request ' + path);
  });
  await page.goto(new URL('/', server).href);
  await expect(page.getByRole('link', { name: /Registered products/ })).toContainText('7');
  await expect(page.getByText('No stock balances recorded.')).toBeVisible();
  await expect(page.getByText('Low-stock products').locator('..')).toContainText('Integration pending');
  await expect(page.getByText('Retired local product')).toHaveCount(0);

  await page.goto(new URL('/inventory', server).href);
  await expect(page.getByText('No stock balances have been recorded for this selection.')).toBeVisible();
  await page.goto(new URL('/stock-in', server).href);
  await expect(page.getByRole('button', { name: 'Review posting' })).toBeDisabled();
  await expect(page.getByLabel('Quantity', { exact: true })).toBeDisabled();
  await page.goto(new URL('/reports', server).href);
  await expect(page.getByText('No recorded stock balances to reconcile.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeDisabled();

  online = false;
  await page.goto(new URL('/', server).href);
  await expect(page.getByRole('alert')).toHaveText('The inventory database is unavailable.');
  await expect(page.getByRole('link', { name: /Registered products/ })).toHaveCount(0);
  await expect(page.getByText('Retired local product')).toHaveCount(0);
  online = true;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('link', { name: /Registered products/ })).toContainText('7');
});
