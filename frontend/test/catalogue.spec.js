import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires a running integrated frontend. Catalogue responses are mocked.');

test('integrated catalogue forms submit specifications and metadata-only changes', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Catalogue editing uses the desktop project.');
  const data = { categories: [{ id: 1, name: 'Test category', active: 1 }], locations: [{ id: 2, name: 'Test rack', active: 1 }],
    catalogue: { units: ['pieces','plates'], forms: [{ id: 'plate', name: 'Plate', fields: ['length_mm','width_mm','thickness_mm'], planar: true },
      { id: 'other', name: 'Other', fields: ['length_mm','width_mm','thickness_mm'] }],
    labels: { length_mm: 'Length', width_mm: 'Width', thickness_mm: 'Thickness' } } };
  const changes = [];
  let categoryAttempts = 0;
  let product;
  let receipt;
  let finishCreate;
  const createResponse = new Promise(resolve => { finishCreate = resolve; });
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: { id: 1, role: 'admin', name: 'Test Administrator', inventoryAvailable: false } });
    if (path === '/api/lookups') return route.fulfill({ json: data });
    if (path === '/api/inventory') return route.fulfill({ json: { products: product ? [{
      ...product, available_quantity: 7, stock_status: 'in_stock', locations: [{ id: 2, quantity: 7, version: '1' }],
    }] : [] } });
    if (path === '/api/products' && req.method() === 'GET') return route.fulfill({ json: { products: product ? [product] : [] } });
    if (path === '/api/categories' && req.method() === 'POST') {
      categoryAttempts++;
      if (categoryAttempts === 1) return route.fulfill({ status: 409, json: { error: 'That record already exists.' } });
      data.categories.push({ id: 4, name: req.postDataJSON().name, active: 1 });
      return route.fulfill({ status: 201, json: { id: 4 } });
    }
    if (path === '/api/products' && req.method() === 'POST') {
      const input = req.postDataJSON();
      if (input.sku === 'DUPLICATE') return route.fulfill({ status: 409, json: { error: 'That SKU already exists.', field: 'sku' } });
      changes.push(input);
      product = { id: 3, sku: input.sku, name: input.name, category_id: Number(input.categoryId), category: data.categories[0].name,
        default_location_id: Number(input.locationId), default_location: data.locations[0].name, material_form: input.materialForm,
        material_grade: input.materialGrade, stock_unit: input.stockUnit, remnant_tracking_enabled: Number(input.remnantTracking),
        length_mm: input.length_mm, width_mm: input.width_mm, thickness_mm: input.thickness_mm, unit_cost: '12.5000', active: 1,
        stock: [{ id: 2, location: data.locations[0].name, quantity: Number(input.quantity) }] };
      receipt = { id: '16', kind: 'in', reference: 'IN-000016', username: 'test-admin',
        effective_at: '2026-12-12 04:30:00', lines: [{ id: 19, sku: product.sku, name: product.name, location: data.locations[0].name,
          stock_unit: input.stockUnit, quantity_delta: Number(input.quantity), stock_before: 0, stock_after: Number(input.quantity) }] };
      await createResponse;
      return route.fulfill({ status: 201, json: { id: product.id, movement: { id: receipt.id, reference: receipt.reference } } });
    }
    if (path === '/api/movements') return route.fulfill({ json: { movements: [receipt], hasNext: false } });
    if (path === '/api/products/3/status') {
      product.active = Number(req.postDataJSON().active);
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/products/3' && req.method() === 'PUT') {
      const input = req.postDataJSON();
      changes.push(input);
      product.name = input.name;
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/products/3') return route.fulfill({ json: product });
    if (path === '/api/locations/2') {
      const { name, active } = req.postDataJSON();
      Object.assign(data.locations[0], { name, active });
      return route.fulfill({ status: 204 });
    }
    throw new Error('Unexpected catalogue request ' + path);
  });

  await page.goto(new URL('/products/new', origin).href);
  const saveProduct = page.getByRole('button', { name: 'Save product' });
  await saveProduct.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('SKU')).toBeFocused();
  await expect(page.getByLabel('SKU')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('SKU').fill('000x-1');
  await page.getByLabel('Product name').fill('Sample plate');
  await page.getByLabel('Category', { exact: true }).selectOption('1');
  await page.getByLabel('Material form').selectOption('plate');
  await page.getByLabel('Material grade').fill('A36');
  await page.getByLabel('Unit', { exact: true }).selectOption('plates');
  await page.getByLabel('Remnant tracking supported').check();
  await page.getByLabel('Length (mm)').fill('1000.125');
  await page.getByLabel('Width (mm)').fill('500.250');
  await page.getByLabel('Thickness (mm)').fill('6.000');
  const quantity = page.getByLabel('Quantity', { exact: true });
  await expect(quantity).toHaveValue('');
  await page.getByLabel('Default storage location').selectOption('2');
  await saveProduct.click();
  await expect(page.getByLabel('Unit cost')).toBeFocused();
  await page.getByLabel('Unit cost').fill('12.50');
  for (const invalid of ['-1', '1.5', '1e2']) {
    await quantity.fill(invalid);
    await saveProduct.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await quantity.fill('7');
  const add = page.getByRole('dialog', { name: 'Add Product' });
  await page.getByLabel('SKU').fill('DUPLICATE');
  await saveProduct.click();
  await add.getByRole('button', { name: 'Add Product' }).click();
  await expect(page.getByLabel('SKU')).toBeFocused();
  await expect(page.getByRole('alert')).toHaveText('That SKU already exists.');
  await expect(quantity).toHaveValue('7');
  await page.getByLabel('SKU').fill('000x-1');
  await saveProduct.click();
  await expect(add).toContainText('000x-1 · Sample plate');
  await expect(add).toContainText('Stock In · 7 plates · Test rack');
  await add.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('SKU')).toHaveValue('000x-1');
  await expect(quantity).toHaveValue('7');
  expect(changes).toHaveLength(0);
  await saveProduct.click();
  await add.getByRole('button', { name: 'Add Product' }).click();
  const processing = add.getByRole('button', { name: 'Submitting…' });
  await expect(processing).toBeDisabled();
  await processing.evaluate(button => button.click());
  finishCreate();
  await expect(page.getByRole('heading', { name: 'Sample plate' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Stock In IN-000016 recorded.');
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({ sku: '000x-1', stockUnit: 'plates', remnantTracking: true, length_mm: '1000.125', locationId: '2', quantity: '7' });
  await expect(page.getByRole('row', { name: 'Test rack 7' })).toBeVisible();
  await page.goto(new URL('/stock-in', origin).href);
  const receiptRow = page.getByRole('row', { name: /IN-000016/ });
  await expect(receiptRow).toContainText('Sample plate');
  await expect(receiptRow).toContainText('Test rack');
  await expect(receiptRow).toContainText('Posted');
  await page.goto(new URL('/movements', origin).href);
  await expect(receiptRow).toContainText('Stock In');
  await receiptRow.getByText('View 1 line').click();
  await expect(receiptRow).toContainText('+7 plates');
  await page.goto(new URL('/products/3', origin).href);
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog', { name: 'Archive Product' }).getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Activate', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Activate', exact: true }).click();
  await page.getByRole('dialog', { name: 'Restore Product' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('link', { name: 'Edit product' }).click();
  await expect(quantity).toHaveValue('7');
  await page.getByLabel('Product name').fill('Updated plate');
  await page.getByRole('button', { name: 'Save Product Changes' }).click();
  await page.getByRole('dialog', { name: 'Confirm Changes' }).getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('heading', { name: 'Updated plate' })).toBeVisible();
  expect(changes).toHaveLength(2);
  expect(changes[1]).not.toHaveProperty('quantity');

  await page.goto(new URL('/locations', origin).href);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Renamed rack');
  await page.getByLabel('Status', { exact: true }).selectOption('false');
  await page.getByRole('button', { name: 'Save location', exact: true }).click();
  await page.getByRole('dialog', { name: 'Archive Location' }).getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('row', { name: /Renamed rack/ })).toContainText('Inactive');

  await page.goto(new URL('/categories', origin).href);
  await page.getByLabel('Name', { exact: true }).fill('New category');
  const addCategory = page.getByRole('button', { name: 'Add category', exact: true });
  await addCategory.click();
  const category = page.getByRole('dialog', { name: 'Add Category' });
  await category.getByRole('button', { name: 'Add Category' }).click();
  await expect(category.getByRole('alert')).toHaveText('That record already exists.');
  await expect(page.getByText('Added New category.')).toHaveCount(0);
  await category.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('New category');
  await addCategory.click();
  await category.getByRole('button', { name: 'Add Category' }).click();
  await expect(page.getByRole('row', { name: /New category/ })).toBeVisible();
  expect(categoryAttempts).toBe(2);
});
