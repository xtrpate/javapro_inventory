import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('product transfer reviews balances and leaves unsaved product metadata intact', async ({ page }) => {
  const locations = [{ id: 2, name: 'Rack A', active: 1 }, { id: 3, name: 'Rack B', active: 1 }];
  const item = { id: 12, sku: 'TEST-12', name: 'Test part', active: 1, stock_unit: 'pieces', category_id: 1, default_location_id: 2, stock: [] };
  let counts = [7, 2];
  let versions = ['3', '1'];
  let writes = 0;
  await page.route('**/api/**', async route => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname === '/api/session') return route.fulfill({ json: { id: 1, name: 'Test Admin', role: 'admin' } });
    if (pathname === '/api/lookups') return route.fulfill({ json: { categories: [{ id: 1, name: 'Parts', active: 1 }], locations,
      catalogue: { forms: [{ id: 'other', fields: [] }], labels: {}, units: ['pieces'] } } });
    if (pathname === '/api/products/12' && req.method() === 'GET') return route.fulfill({ json: item });
    if (pathname === '/api/inventory') return route.fulfill({ json: { products: [{ ...item, stock_status: 'in_stock',
      available_quantity: counts[0] + counts[1], locations: locations.map((row, index) => ({ ...row, quantity: counts[index], version: versions[index] })) }] } });
    if (pathname === '/api/movements/history') return route.fulfill({ json: { movements: [], hasNext: false } });
    if (pathname === '/api/products/12/movements') {
      writes++;
      if (req.postDataJSON().requestedTotal) {
        expect(req.postDataJSON()).toMatchObject({ requestedTotal: '13', expectedTotal: '11', locationId: '3',
          expectedQuantity: 5, expectedVersion: '2' });
        counts = [6, 7];
        versions = ['5', '3'];
        return route.fulfill({ status: 201, json: { id: '44', reference: 'ADJ-000044' } });
      }
      if (req.postDataJSON().kind === 'adjustment') {
        expect(req.postDataJSON()).toMatchObject({ countedQuantity: 6, expectedQuantity: 4, expectedVersion: '4',
          adjustmentReason: 'Physical count surplus' });
        counts = [6, 5];
        versions = ['5', '2'];
        return route.fulfill({ status: 201, json: { id: '43', reference: 'ADJ-000043' } });
      }
      expect(req.postDataJSON()).toMatchObject({ kind: 'transfer', locationId: '2', destinationId: '3',
        quantity: 3, expectedQuantity: 7, expectedDestination: 2, expectedVersion: '3', expectedDestinationVersion: '1', reason: 'Organize bin' });
      counts = [4, 5];
      versions = ['4', '2'];
      return route.fulfill({ status: 201, json: { id: '42', reference: 'TRF-000042' } });
    }
    throw new Error('Unexpected request ' + pathname);
  });
  await page.goto(new URL('/products/12/edit', origin).href);
  await page.getByLabel('Product name').fill('Unsaved metadata');
  await page.getByRole('button', { name: 'Transfer Location' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Destination storage location').selectOption('3');
  await modal.getByLabel('Quantity', { exact: true }).fill('8');
  await modal.getByLabel('Reason', { exact: true }).fill('Organize bin');
  await modal.getByRole('button', { name: 'Review transaction' }).click();
  await expect(modal.getByRole('alert')).toContainText('enough available stock');
  await modal.getByLabel('Quantity', { exact: true }).fill('3');
  await modal.getByRole('button', { name: 'Review transaction' }).click();
  await expect(modal.getByRole('row', { name: 'Rack A 7 4' })).toBeVisible();
  await expect(modal.getByRole('row', { name: 'Rack B 2 5' })).toBeVisible();
  expect(writes).toBe(0);
  await modal.getByRole('button', { name: 'Post transaction' }).click();
  await expect(modal).toContainText('TRF-000042');
  await modal.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('row', { name: 'Rack B 5' })).toBeVisible();
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
  expect(writes).toBe(1);
  await page.getByRole('button', { name: 'Adjust Stock' }).click();
  await modal.getByRole('button', { name: 'Cancel' }).click();
  expect(writes).toBe(1);
  await expect(page.getByRole('row', { name: 'Rack A 4' })).toBeVisible();
  await page.getByRole('button', { name: 'Adjust Stock' }).click();
  await modal.getByLabel('Adjustment reason').selectOption('Physical count surplus');
  await modal.getByLabel('Actual counted quantity', { exact: true }).fill('6');
  await modal.getByLabel('Reason', { exact: true }).fill('New count');
  await modal.getByRole('button', { name: 'Review transaction' }).click();
  await expect(modal.getByRole('row', { name: 'Rack A 4 6' })).toBeVisible();
  await modal.getByRole('button', { name: 'Post transaction' }).click();
  await expect(modal).toContainText('ADJ-000043');
  await modal.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('row', { name: 'Rack A 6' })).toBeVisible();
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
  expect(writes).toBe(2);
  const quantity = page.getByLabel('Quantity', { exact: true });
  await expect(quantity).toHaveValue('11');
  await expect(page.getByRole('button', { name: 'Review Quantity Change' })).toHaveCount(0);
  await quantity.fill('13');
  await page.getByRole('button', { name: 'Review Quantity Change' }).click();
  await expect(modal.getByLabel('Storage location')).toHaveValue('');
  await modal.getByRole('button', { name: 'Cancel' }).click();
  expect(writes).toBe(2);
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
  await page.getByRole('button', { name: 'Review Quantity Change' }).click();
  await modal.getByLabel('Storage location').selectOption('3');
  await modal.getByLabel('Adjustment reason').selectOption('Physical count surplus');
  await modal.getByLabel('Reason', { exact: true }).fill('New total after count');
  await modal.getByRole('button', { name: 'Review transaction' }).click();
  await expect(modal.getByRole('row', { name: 'Rack B 5 7' })).toBeVisible();
  await modal.getByRole('button', { name: 'Post transaction' }).click();
  await expect(modal).toContainText('ADJ-000044');
  await modal.getByRole('button', { name: 'Done' }).click();
  await expect(quantity).toHaveValue('13');
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
});
