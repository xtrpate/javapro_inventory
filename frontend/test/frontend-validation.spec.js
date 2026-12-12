import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated validation fixtures.');

const user = { id: 1, username: 'fixture-admin', name: 'Fixture Admin', role: 'admin' };
const lookups = { categories: [{ id: 1, name: 'Parts', active: 1 }],
  locations: [{ id: 1, name: 'Rack A', active: 1 }, { id: 2, name: 'Closed rack', active: 0 }] };

test('recorded material forms expose valid dimensions and keep their exact stored names', async ({ page }) => {
  const rows = [
    { id: 1, sku: 'OTHER', name: 'Recorded Other', material_form: 'Other', diameter_mm: '20.000' },
    { id: 2, sku: 'BAR', name: 'Recorded bar', material_form: 'Round Bar', diameter_mm: '20.000', length_mm: '300.000' },
    { id: 3, sku: 'NULL', name: 'Optional specifications', material_form: null },
  ].map(row => ({ ...row, category_id: 1, stock_unit: 'pieces', active: 1, unit_cost: null, stock: [] }));
  const writes = [];
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: user });
    if (path === '/api/lookups') return route.fulfill({ json: lookups });
    if (path === '/api/inventory') return route.fulfill({ json: { products: [] } });
    if (path === '/api/movements/history') return route.fulfill({ json: { movements: [], hasNext: false } });
    const [, id] = path.match(/^\/api\/products\/(\d+)$/) || [];
    if (req.method() === 'PUT') {
      writes.push(req.postDataJSON());
      return route.fulfill({ status: 204 });
    }
    if (id) return route.fulfill({ json: rows[Number(id) - 1] });
    throw new Error('Unexpected path ' + path);
  });
  for (const row of rows) {
    await page.goto(new URL('/products/' + row.id + '/edit', origin).href);
    await expect(page.getByLabel('Material form')).toHaveValue(row.material_form ?? '');
    if (row.material_form) {
      await expect(page.getByLabel('Diameter (mm)')).toHaveValue('20.000');
      await page.getByLabel('Diameter (mm)').fill('0');
      await page.getByRole('button', { name: 'Save Product Changes' }).click();
      await expect(page.getByLabel('Diameter (mm)')).toHaveAttribute('aria-invalid', 'true');
      await page.getByLabel('Diameter (mm)').fill('22.125');
    } else {
      await expect(page.getByLabel('Diameter (mm)')).toHaveCount(0);
      await page.getByLabel('Description').fill('Optional fields remain blank');
    }
    await expect(page.getByLabel('Unit cost')).toHaveValue('');
    await page.getByRole('button', { name: 'Save Product Changes' }).click();
    await page.getByRole('dialog', { name: 'Confirm Changes' }).getByRole('button', { name: 'Save Changes' }).click();
    await expect(page).toHaveURL(new URL('/products/' + row.id, origin).href);
  }
  expect(writes.map(row => row.materialForm)).toEqual(['Other', 'Round Bar', '']);
  expect(writes.slice(0, 2).map(row => row.diameter_mm)).toEqual(['22.125', '22.125']);
  expect(writes[2]).not.toHaveProperty('diameter_mm');
});

test('Product Master preserves an overlong paste and maps duplicate SKU feedback without losing edits', async ({ page }) => {
  let posts = 0;
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: user });
    if (path === '/api/lookups') return route.fulfill({ json: lookups });
    if (path === '/api/products' && req.method() === 'POST') {
      posts++;
      return route.fulfill({ status: 409, json: { error: 'That SKU already exists.', field: 'sku' } });
    }
    throw new Error('Unexpected path ' + path);
  });
  await page.goto(new URL('/products/new', origin).href);
  const sku = page.getByLabel('SKU', { exact: true });
  const save = page.getByRole('button', { name: 'Save product', exact: true });
  const long = 'X'.repeat(51);
  await sku.fill(long);
  await save.click();
  await expect(sku).toHaveValue(long);
  await expect(sku).toHaveAttribute('aria-invalid', 'true');
  await sku.fill('DUPLICATE');
  await page.getByLabel('Product name', { exact: true }).fill('Original draft');
  await page.getByLabel('Category', { exact: true }).selectOption('1');
  await page.getByLabel('Default storage location').selectOption('1');
  await page.getByLabel('Material form').selectOption('other');
  await page.getByLabel('Unit', { exact: true }).selectOption('pieces');
  await page.getByLabel('Unit cost').fill('0');
  await page.getByLabel('Quantity', { exact: true }).fill('21474836470');
  await save.click();
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveValue('21474836470');
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Quantity', { exact: true }).fill('0');
  await save.click();
  await page.getByRole('dialog', { name: 'Add Product' }).getByRole('button', { name: 'Add Product', exact: true }).click();
  await expect(sku).toHaveAccessibleDescription('That SKU already exists.');
  await expect(page.getByLabel('Product name', { exact: true })).toHaveValue('Original draft');
  expect(posts).toBe(1);
});

test('stock forms reject ineligible balances and keep one request identity after a conflict', async ({ page }) => {
  const requests = [];
  const product = { id: 3, sku: 'STOCK', name: 'Stock fixture', active: 1, stock_unit: 'pieces' };
  await page.route('**/api/**', async route => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const json = data => route.fulfill({ json: data });
    if (pathname === '/api/session') return json(user);
    if (pathname === '/api/lookups') return json(lookups);
    if (pathname === '/api/products') return json({ products: [product], total: 1 });
    if (pathname === '/api/products/3') return json({ ...product, stock: [{ id: 1, location: 'Rack A', active: 1, has_movement: 1, quantity: 2 }] });
    if (pathname === '/api/movements' && req.method() === 'POST') {
      requests.push(req.postDataJSON());
      if (requests.length === 1) return route.fulfill({ status: 409, json: { error: 'Insufficient stock after concurrent posting.' } });
      return route.fulfill({ status: 201, json: { id: '81', reference: 'OUT-000081' } });
    }
    if (pathname === '/api/movements' && searchParams.has('kind')) return json({ movements: [], hasNext: false });
    throw new Error('Unexpected path ' + pathname);
  });
  const review = page.getByRole('button', { name: 'Review posting' });
  const fillLine = async (line, amount) => {
    await page.getByLabel('Product on line ' + line, { exact: true }).selectOption('3');
    await page.getByLabel('Location on line ' + line).selectOption('1');
    await page.getByRole('group', { name: 'Line ' + line, exact: true }).getByLabel(/Quantity/).fill(amount);
  };
  await page.goto(new URL('/stock-in?type=opening', origin).href);
  await page.getByLabel('Cutover date').fill('2020-01-01');
  await fillLine(1, '0');
  await expect(page.getByText('Available: 2 pieces')).toBeVisible();
  await review.click();
  await expect(page.getByRole('alert')).toHaveText('Opening Stock requires an uninitialized balance at this location.');

  await page.goto(new URL('/stock-out', origin).href);
  await page.getByLabel(/Reason/).fill('Workshop');
  await fillLine(1, '3');
  await expect(page.getByText('Available: 2 pieces')).toBeVisible();
  await review.click();
  await expect(page.getByRole('alert')).toHaveText('The selected location does not have enough available stock.');
  await page.getByRole('group', { name: 'Line 1', exact: true }).getByLabel(/Quantity/).fill('1');
  await page.getByRole('button', { name: 'Add line' }).click();
  await fillLine(2, '1');
  await review.click();
  await expect(page.getByRole('alert')).toHaveText('Combine duplicate product and location lines.');
  await page.getByRole('button', { name: 'Remove line 2' }).click();
  await review.click();
  const confirm = page.getByRole('dialog', { name: 'Confirm Stock Out' });
  const post = confirm.getByRole('button', { name: 'Confirm Stock Out' });
  await post.evaluate(button => { button.click(); button.click(); });
  await expect(confirm.getByRole('alert')).toContainText('Insufficient stock');
  expect(requests).toHaveLength(1);
  await post.click();
  await expect(page.getByRole('status').filter({ hasText: 'OUT-000081' })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].requestId).toBe(requests[1].requestId);
});

test('invalid report dates and workbook sizes never issue their requests', async ({ page }) => {
  const calls = [];
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = data => route.fulfill({ json: data });
    calls.push(path);
    if (path === '/api/session') return json(user);
    if (path === '/api/lookups') return json(lookups);
    if (path.startsWith('/api/reports/')) return json({ title: 'Report fixture', generatedAt: '2026-12-12T01:00:00Z', page: 1,
      pageSize: 25, total: 0, rows: [], appliedFilters: [], metrics: [], groups: [] });
    if (path === '/api/inventory-excel/batches') return json({ batches: [], hasNext: false });
    if (path === '/api/inventory-excel/workbook') return json({ format: 'xlsx', sheets: [
      { name: 'Fixture', rowCount: 2, headers: [{ row: 1, cells: [{ column: 1, value: 'SKU' }] }] },
    ] });
    throw new Error('Unexpected path ' + path);
  });
  await page.goto(new URL('/reports', origin).href);
  await page.getByLabel('Report Type').selectOption('movements');
  await expect(page.getByText('No records match this report.')).toBeVisible();
  const count = calls.filter(path => path === '/api/reports/movements/data').length;
  await page.getByLabel('From Date').fill('2020-01-02');
  await page.getByLabel('To Date').fill('2020-01-01');
  await page.getByRole('button', { name: 'Apply Filters' }).click();
  await expect(page.getByLabel('To Date')).toHaveAccessibleDescription('To Date must be on or after From Date.');
  expect(calls.filter(path => path === '/api/reports/movements/data')).toHaveLength(count);
  await expect(page.getByRole('button', { name: 'Print Preview' })).toBeDisabled();

  await page.goto(new URL('/import', origin).href);
  const file = page.getByLabel('Excel workbook');
  const inspect = page.getByRole('button', { name: 'Inspect workbook' });
  for (const [name, size] of [['empty.xlsx', 0], ['oversize.xlsx', 4 * 1024 * 1024 + 1], ['wrong.csv', 1]]) {
    await file.setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.alloc(size) });
    await inspect.click();
    await expect(page.getByRole('alert')).toContainText('nonempty .xlsx or .xlsm workbook');
  }
  expect(calls.filter(path => path === '/api/inventory-excel/workbook')).toHaveLength(0);
  await file.setInputFiles({ name: 'valid.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(4 * 1024 * 1024) });
  await inspect.click();
  await expect(page.getByLabel('Worksheet')).toHaveValue('Fixture');
  expect(calls.filter(path => path === '/api/inventory-excel/workbook')).toHaveLength(1);
});
