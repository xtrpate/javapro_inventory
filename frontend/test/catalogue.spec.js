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
  let product;
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: { id: 1, role: 'admin', name: 'Test Administrator', inventoryAvailable: false } });
    if (path === '/api/lookups') return route.fulfill({ json: data });
    if (path === '/api/products' && req.method() === 'POST') {
      const input = req.postDataJSON();
      changes.push(input);
      product = { id: 3, sku: input.sku, name: input.name, category_id: Number(input.categoryId), category: data.categories[0].name,
        default_location_id: Number(input.locationId), default_location: data.locations[0].name, material_form: input.materialForm,
        material_grade: input.materialGrade, stock_unit: input.stockUnit, remnant_tracking_enabled: Number(input.remnantTracking),
        length_mm: input.length_mm, width_mm: input.width_mm, thickness_mm: input.thickness_mm, active: 1, stock: [] };
      return route.fulfill({ status: 201, json: { id: product.id } });
    }
    if (path === '/api/products/3/status') {
      product.active = Number(req.postDataJSON().active);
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
  await page.getByLabel('SKU').fill('000x-1');
  await page.getByLabel('Product name').fill('Sample plate');
  await page.getByLabel('Category', { exact: true }).selectOption('1');
  await page.getByLabel('Default storage location').selectOption('2');
  await page.getByLabel('Material form').selectOption('plate');
  await page.getByLabel('Material grade').fill('A36');
  await page.getByLabel('Unit', { exact: true }).selectOption('plates');
  await page.getByLabel('Remnant tracking supported').check();
  await page.getByLabel('Length (mm)').fill('1000.125');
  await page.getByLabel('Width (mm)').fill('500.250');
  await page.getByLabel('Thickness (mm)').fill('6.000');
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByRole('heading', { name: 'Sample plate' })).toBeVisible();
  expect(changes[0]).toMatchObject({ sku: '000x-1', stockUnit: 'plates', remnantTracking: true, length_mm: '1000.125', locationId: '2' });
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Activate', exact: true })).toBeVisible();

  await page.goto(new URL('/locations', origin).href);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Renamed rack');
  await page.getByLabel('Status', { exact: true }).selectOption('false');
  await page.getByRole('button', { name: 'Save location', exact: true }).click();
  await expect(page.getByRole('row', { name: /Renamed rack/ })).toContainText('Inactive');
});
