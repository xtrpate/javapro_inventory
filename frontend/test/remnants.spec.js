import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('partial return validates geometry and refreshes the remnant view and Dashboard', async ({ page }) => {
  const stamp = '2026-12-12 01:00:00';
  const source = { id: '50', reference: 'OUT-000050', effective_at: stamp, processed_by: 'Test Clerk', has_remaining: true };
  const spec = { sku: 'PLATE', name: 'Original plate', material_form: 'plate', material_grade: 'A36', remnant_tracking_enabled: true,
    length_mm: '1000.000', width_mm: '200.000', thickness_mm: '3.000' };
  const remnant = { id: '71', code: 'REM-000001', sku: spec.sku, name: spec.name, material_form: 'plate', material_grade: 'A36',
    status: 'available', location: 'Rack A', location_active: 1, created_at: stamp, return_reference: 'RET-000001',
    geometry_version: 1, geometry: { shape: 'rectangle', dimensions: { length_mm: '100.000', width_mm: '50.000', thickness_mm: '3.000' },
      usable_area_mm2: '5000.000' } };
  let posted = false;
  let submitted;
  let filters;
  await page.route('**/api/**', async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const json = data => route.fulfill({ json: data });
    if (pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (pathname === '/api/lookups') return json({ categories: [], locations: [{ id: 3, name: 'Rack A', active: 1 }] });
    if (pathname === '/api/remnant-lifecycle') return json({ canManage: true });
    if (pathname === '/api/material-returns/sources') return json({ sources: [source], hasNext: false });
    if (pathname === '/api/material-returns') return json({ returns: [], hasNext: false, canPost: true, canCreateRemnant: true });
    if (pathname === '/api/material-returns/summary') return json({ total: 0, fullSize: 0, remnant: 0, pending: 1, canPost: true, canCreateRemnant: true });
    if (pathname === '/api/material-returns/sources/50') {
      if (route.request().method() === 'POST') {
        submitted = route.request().postDataJSON();
        posted = true;
        return route.fulfill({ status: 201, json: { id: '70', reference: remnant.return_reference, remnant: remnant.code } });
      }
      return json({ source, balances: [], lines: [{ id: '52', product_id: 21, sku: spec.sku, name: spec.name,
        stock_unit: 'plates', issued: 1, remaining: posted ? 0 : 1, returned: posted ? 1 : 0, eligible: true, tracked: true,
        pieces: [{ id: '61', number: 1, status: posted ? 'remnant_created' : 'issued', specification: spec }] }] });
    }
    if (pathname === '/api/remnants') {
      filters = Object.fromEntries(searchParams);
      return json({ remnants: posted ? [remnant] : [], hasNext: false });
    }
    if (pathname === '/api/remnants/summary') return json({ total: Number(posted), available: Number(posted), issued: 0, consumed: 0 });
    if (pathname === '/api/remnants/activity') return json({ events: [], hasNext: false });
    if (pathname === '/api/remnants/71') return json({ ...remnant, issue_reference: source.reference, issued_at: stamp,
      returned_at: stamp, return_reason: 'Reusable offcut', piece_number: 1, original_specification: spec,
      events: [{ id: '72', event_type: 'created', occurred_at: stamp, processed_by: source.processed_by, reference: remnant.return_reference }] });
    if (pathname === '/api/dashboard') return json({ products: 1, missingCosts: 0, availableRemnants: posted ? 1 : 0,
      returnedProducts: posted ? 1 : 0, totalValue: '0', stockHealth: 100,
      distribution: { healthy: 1, low: 0, out: 0, notInitialized: 0 }, averages: [], categories: [], recentMovements: [] });
    throw new Error('Unexpected endpoint ' + pathname);
  });
  await page.goto(new URL('/returns', origin).href);
  await page.getByRole('button', { name: 'Return OUT-000050' }).click();
  await page.getByRole('combobox', { name: 'Return condition' }).selectOption('partial');
  await page.getByRole('combobox', { name: 'Issued piece' }).selectOption('61');
  const length = page.getByRole('textbox', { name: 'Remaining length (mm)' });
  await length.fill('1001');
  await page.getByRole('textbox', { name: 'Remaining width (mm)' }).fill('50');
  await page.getByRole('combobox', { name: 'Destination storage location' }).selectOption('3');
  await page.getByRole('textbox', { name: 'Return reason' }).fill('Reusable offcut');
  await page.getByRole('button', { name: 'Review return' }).click();
  await expect(page.getByRole('alert')).toContainText('exceeds the issued dimension');
  await length.fill('100');
  await page.getByRole('button', { name: 'Review return' }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirm Material Return' });
  await expect(confirm).toContainText('5000.000');
  await confirm.getByRole('button', { name: 'Back to Edit' }).click();
  await expect(length).toHaveValue('100');
  await page.getByRole('button', { name: 'Review return' }).click();
  await confirm.getByRole('button', { name: 'Post Material Return' }).click();
  const success = page.getByRole('dialog', { name: 'Material Return Posted' });
  await expect(success).toContainText(remnant.code);
  expect(submitted.remnant).toEqual({ sourceLineId: '52', pieceId: '61', dimensions: { length_mm: '100', width_mm: '50' } });
  expect(submitted).not.toHaveProperty('lines');
  await success.getByRole('link', { name: 'View Remnant Inventory' }).click();
  await page.getByRole('combobox', { name: 'Availability' }).selectOption('available');
  await page.getByRole('combobox', { name: 'Storage Location' }).selectOption('3');
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('code');
  await expect(page.getByRole('link', { name: remnant.code, exact: true })).toBeVisible();
  await expect.poll(() => filters).toMatchObject({ q: remnant.code, status: 'available', location: '3', sort: 'code' });
  await page.getByRole('link', { name: remnant.code, exact: true }).click();
  await expect(page.getByRole('heading', { name: remnant.code })).toBeVisible();
  await expect(page.getByText(source.reference, { exact: true })).toBeVisible();
  await expect(page.getByText('1000.000 mm', { exact: true })).toBeVisible();
  await expect(page.getByText('5000.000 mm²', { exact: true })).toBeVisible();
  await page.goto(new URL('/', origin).href);
  await expect(page.getByRole('article').filter({ hasText: 'Available Remnants' })).toContainText('1');
});
