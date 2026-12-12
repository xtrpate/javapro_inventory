import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend and isolated browser responses.');

test('Excel preview selects a sheet, maps legacy identifiers, and displays staged conflicts', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let previewQuery;
  let staged = false;
  const counts = { unchanged: 0, quantity_increase: 1, conflict: 1, invalid: 1 };
  const rows = [
    { row: 2, sku: '0001', name: 'Plate Ø', productId: 10, location: 'Rack A', current: 5, quantity: 7, delta: 2, status: 'quantity_increase' },
    { row: 3, sku: '0002', name: 'Other plate', productId: 11, location: 'Rack A', current: 4, quantity: 0, delta: -4,
      status: 'conflict', proposed: 'quantity_decrease', message: 'Catalogue information or the location balance version changed after export.' },
    { row: 4, sku: '0003', status: 'invalid', message: 'Mapped cells must contain plain values, without formulas or merged values.' },
  ];
  await page.route('**/api/**', async route => {
    const query = new URL(route.request().url());
    const json = data => route.fulfill({ json: data });
    if (query.pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (query.pathname === '/api/inventory-excel/workbook') return json({ format: 'xlsm', sheets: [
      { name: 'Cover', headers: [{ row: 1, cells: [{ column: 1, value: 'Inventory workbook' }] }] },
      { name: 'Stock Count', headers: [{ row: 1, cells: [
        { column: 1, value: 'Product ID' }, { column: 2, value: 'Storage Location' }, { column: 3, value: 'Quantity' },
      ] }] },
    ] });
    if (query.pathname === '/api/inventory-excel/preview') {
      previewQuery = Object.fromEntries(query.searchParams);
      staged = true;
      return json({ rows, counts, staged: true, historyAvailable: true, batchId: 24 });
    }
    if (query.pathname === '/api/inventory-excel/batches') return json({ hasNext: false, batches: staged ? [
      { id: 24, source_name: 'company-count.xlsm', created_at: '2026-12-12 01:00:00', sheet: 'Stock Count' },
    ] : [] });
    if (query.pathname === '/api/inventory-excel/batches/24') return json({ batchId: 24, name: 'company-count.xlsm',
      createdAt: '2026-12-12 01:00:00', rows, counts });
    throw new Error('Unexpected endpoint ' + query.pathname);
  });
  await page.goto(new URL('/import', origin).href);
  await expect(page.getByRole('link', { name: 'Export to Excel' })).toHaveAttribute('href', '/api/inventory-excel/export');
  await page.getByLabel('Excel workbook').setInputFiles({ name: 'company-count.xlsm', mimeType: 'application/octet-stream', buffer: Buffer.from('fixture') });
  await page.getByRole('button', { name: 'Inspect workbook' }).click();
  await page.getByRole('combobox', { name: 'Worksheet', exact: true }).selectOption('Stock Count');
  await expect(page.getByRole('combobox', { name: 'Map SKU', exact: true })).toHaveValue('');
  await expect(page.getByRole('combobox', { name: 'Map Location Quantity', exact: true })).toHaveValue('3');
  await page.getByRole('button', { name: 'Preview changes' }).click();
  await expect(page.getByRole('alert')).toContainText('Map JAVAPRO Product ID or SKU');
  await page.getByRole('combobox', { name: 'Map SKU', exact: true }).selectOption('1');
  await page.getByRole('button', { name: 'Preview changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Preview staged' })).toBeVisible();
  await expect(page.getByRole('row', { name: /0001.*Plate Ø/ })).toContainText('+2');
  await expect(page.getByRole('row', { name: /0002.*Other plate/ })).toContainText('Conflicting change');
  await page.getByRole('combobox', { name: 'Validation status' }).selectOption('conflict');
  await expect(page.getByRole('row', { name: /Plate Ø/ })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Other plate/ })).toBeVisible();
  expect(JSON.parse(previewQuery.mapping)).toMatchObject({ sku: 1, location: 2, quantity: 3 });
  await page.getByRole('button', { name: 'View preview', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Staged preview.*company-count/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /approve|apply|post stock/i })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Excel review keeps approval separate from confirmed posting', async ({ page }) => {
  let status = 'previewed';
  const data = { batchId: 25, name: 'stock-count.xlsx', counts: { quantity_decrease: 1 },
    createdAt: '2026-12-12 01:00:00', uploadedBy: 'admin', eligible: true,
    rows: [{ row: 2, sku: '0001', name: 'Plate', current: 4, quantity: 0, delta: -4, status: 'quantity_decrease' }] };
  const actions = [];
  await page.route('**/api/**', async route => {
    const { pathname } = new URL(route.request().url());
    const json = body => route.fulfill({ json: body });
    if (pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (pathname === '/api/inventory-excel/batches') return json({ batches: [{ id: 25, source_name: data.name, status,
      created_at: data.createdAt, uploadedBy: data.uploadedBy, counts: data.counts, sheet: 'Inventory by Location' }], hasNext: false });
    if (pathname === '/api/inventory-excel/batches/25') return json({ ...data, status, canManage: status !== 'committed',
      ...(status === 'committed' && { applied: { quantityAdjustments: 1, catalogueChanges: 0, movementReferences: ['ADJ-000007'] } }) });
    if (pathname.endsWith('/approve') || pathname.endsWith('/post')) {
      expect(route.request().postDataJSON()).toEqual({});
      const action = pathname.split('/').at(-1);
      actions.push(action);
      status = action === 'approve' ? 'approved' : 'committed';
      return json({ status, batchId: 25 });
    }
    throw new Error('Unexpected endpoint ' + pathname);
  });
  await page.goto(new URL('/import', origin).href);
  await page.getByRole('button', { name: 'View preview' }).click();
  await expect(page.getByRole('button', { name: 'Post Synchronization' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve Batch' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  expect(actions).toEqual([]);
  await page.getByRole('button', { name: 'Approve Batch' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve Batch' }).click();
  await page.getByRole('button', { name: 'Post Synchronization' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Post Synchronization' }).click();
  await expect(page.getByText('ADJ-000007')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Post Synchronization' })).toHaveCount(0);
  expect(actions).toEqual(['approve', 'post']);
});
