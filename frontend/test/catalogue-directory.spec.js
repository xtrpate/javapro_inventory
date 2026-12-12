import { expect, test } from '@playwright/test';
import axe from 'axe-core';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend and isolated catalogue responses.');

function fixtureData() {
  return {
    categories: [{ id: 1, name: 'Metals', active: true, assigned: 26 }, { id: 2, name: 'Special Orders', active: false, assigned: 0 }],
    locations: [{ id: 1, name: 'Rack 1', active: true, assigned: 26, inStock: 2 },
      { id: 2, name: 'Rack 2', active: true, assigned: 0, inStock: 1 },
      { id: 3, name: 'Rack 10', active: false, assigned: 0, inStock: 0 }],
    products: Array.from({ length: 26 }, (_, offset) => ({
      id: offset + 1, sku: 'PLT-' + String(offset + 1).padStart(2, '0'), name: 'Steel Plate ' + (offset + 1),
      category: 'Metals', default_location: 'Rack 1', material_form: 'plate', stock_unit: 'plates',
      category_id: 1, default_location_id: 1, machinery: 'Press brake', active: offset !== 25 ? 1 : 0, stock: [],
    })),
  };
}

async function catalogueFixture(page, options = {}) {
  const inventory = fixtureData();
  if (options.empty) for (const rows of Object.values(inventory)) rows.length = 0;
  const requests = [];
  const changes = [];
  const metrics = entries => ({
    total: entries.length, active: entries.filter(row => row.active).length, inactive: entries.filter(row => !row.active).length,
  });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const { pathname, searchParams: params } = new URL(request.url());
    requests.push([pathname, Object.fromEntries(params)]);
    const json = data => route.fulfill({ json: data });
    if (pathname === '/api/session') return json({ id: 1, name: 'Catalogue User', role: options.staff ? 'staff' : 'admin' });
    if (pathname === '/api/lookups') return json({ ...inventory, catalogue: { forms: [], units: [], labels: {} } });
    if (pathname === '/api/products/summary') return options.summaryError
      ? route.fulfill({ status: 503, json: { error: 'Catalogue summary unavailable.' } })
      : json({ ...metrics(inventory.products), uncategorized: 0 });
    if (pathname === '/api/products') {
      const q = (params.get('q') || '').toLowerCase();
      const status = params.get('status');
      const category = params.get('category');
      const location = params.get('location');
      const size = Number(params.get('pageSize') || 25);
      const current = Number(params.get('page') || 1);
      const matches = inventory.products.filter(row => (row.sku + ' ' + row.name + ' ' + row.machinery).toLowerCase().includes(q) &&
        (!status || Boolean(row.active) === (status === 'active')) && (!category || row.category_id === Number(category)) &&
        (!location || row.default_location_id === Number(location)));
      return json({ total: matches.length, page: current, pageSize: size, products: matches.slice((current - 1) * size, current * size) });
    }
    const product = pathname.match(/^\/api\/products\/(\d+)$/);
    if (product) return json(inventory.products.find(row => row.id === Number(product[1])));
    const lookup = pathname.match(/^\/api\/(categories|locations)(?:\/(directory|\d+))?$/);
    if (lookup) {
      const [, type, action] = lookup;
      const rows = inventory[type];
      if (action === 'directory') {
        const q = (params.get('q') || '').toLowerCase();
        const status = params.get('status');
        const assignment = params.get('assignment');
        const entries = rows.filter(row => row.name.toLowerCase().includes(q) && (!status || row.active === (status === 'active')) &&
          (!assignment || Boolean(row.assigned) === (assignment === 'with')));
        return json({ entries, total: entries.length, page: 1, pageSize: 25, summary: {
          ...metrics(rows), unassigned: rows.filter(row => row.assigned === 0).length,
        } });
      }
      if (request.method() === 'POST') {
        const body = request.postDataJSON();
        const row = { id: rows.length + 1, active: true, assigned: 0, inStock: 0, ...body };
        changes.push([type, 'POST', body]);
        rows.push(row);
        return route.fulfill({ status: 201, json: { id: row.id, name: row.name } });
      }
      if (request.method() === 'PATCH') {
        const body = request.postDataJSON();
        changes.push([type, 'PATCH', body]);
        Object.assign(rows.find(row => row.id === Number(action)), body);
        return route.fulfill({ status: 204 });
      }
    }
    throw new Error('Unexpected catalogue request ' + pathname);
  });
  return { requests, changes };
}

test('Product Master combines filters, changes page size and preserves navigation as staff', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const { requests } = await catalogueFixture(page, { staff: true });
  await page.goto(new URL('/products', origin).href);
  const panel = page.getByRole('region', { name: 'Product Directory', exact: true });
  await expect(panel.getByText('Showing 1–25 of 26 products')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add Product', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
  await panel.getByRole('combobox', { name: 'Rows per page' }).selectOption('10');
  await expect(panel.getByText('Showing 1–10 of 26 products')).toBeVisible();
  await panel.getByRole('button', { name: 'Next' }).click();
  await expect(panel.getByText('Showing 11–20 of 26 products')).toBeVisible();
  await panel.getByRole('searchbox', { name: 'Search Products' }).fill('press brake');
  await panel.getByRole('combobox', { name: 'Category', exact: true }).selectOption('1');
  await panel.getByRole('combobox', { name: 'Default Storage Location' }).selectOption('1');
  await panel.getByRole('combobox', { name: 'Product Status' }).selectOption('inactive');
  await panel.getByRole('combobox', { name: 'Sort By' }).selectOption('name');
  await expect(panel.getByText('Showing 1 of 1 product')).toBeVisible();
  await expect.poll(() => requests.filter(([path]) => path === '/api/products').at(-1)[1]).toMatchObject({
    q: 'press brake', category: '1', location: '1', status: 'inactive', sort: 'name', page: '1', pageSize: '10',
  });
  const before = page.url();
  await panel.getByRole('link', { name: 'PLT-26', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Steel Plate 26' })).toBeVisible();
  await page.getByRole('link', { name: /Back to products/ }).click();
  await expect(page).toHaveURL(before);
  await panel.getByRole('button', { name: 'Clear Filters' }).click();
  await expect(panel.getByText('Showing 1–25 of 26 products')).toBeVisible();
  expect(errors).toEqual([]);
});

test('lookup directories filter assignments and use keyboard-accessible management dialogs', async ({ page }, info) => {
  const { changes, requests } = await catalogueFixture(page);
  await page.goto(new URL('/categories', origin).href);
  const categories = page.getByRole('region', { name: 'Category Directory', exact: true });
  await categories.getByRole('combobox', { name: 'Product Assignment' }).selectOption('without');
  await categories.getByRole('combobox', { name: 'Status', exact: true }).selectOption('inactive');
  await categories.getByRole('combobox', { name: 'Sort By' }).selectOption('fewest');
  await categories.getByRole('searchbox', { name: 'Search Categories' }).fill('Special');
  await expect(categories.getByRole('row', { name: /Special Orders/ })).toBeVisible();
  await expect.poll(() => requests.filter(([path]) => path === '/api/categories/directory').at(-1)[1]).toMatchObject({
    q: 'Special', status: 'inactive', assignment: 'without', sort: 'fewest',
  });
  const summary = page.getByRole('region', { name: 'Categories summary' });
  await expect(summary.getByRole('article').filter({ hasText: 'Total Categories' }).locator('.dashboard-value')).toHaveText('2');
  const edit = categories.getByRole('button', { name: 'Edit', exact: true });
  await edit.click();
  const category = page.getByRole('dialog', { name: 'Edit Category' });
  await expect(category.getByLabel('Category Name')).toBeFocused();
  if (info.project.name === 'desktop') {
    await page.evaluate(axe.source);
    const violations = await page.evaluate(async () => (await window.axe.run('dialog')).violations.map(({ id, nodes }) =>
      [id, nodes.map(node => node.target)]));
    expect(violations).toEqual([]);
  }
  await page.keyboard.press('Escape');
  await expect(category).toHaveCount(0);
  await expect(edit).toBeFocused();
  await edit.click();
  await category.getByLabel('Category Name').fill(' ');
  await category.getByRole('button', { name: 'Save Changes' }).click();
  await expect(category.getByRole('alert')).toHaveText('Enter a name with 1 to 120 characters.');
  await category.getByLabel('Category Name').fill('Special Materials');
  await category.getByRole('button', { name: 'Save Changes' }).click();
  await expect(categories.getByRole('row', { name: /Special Materials/ })).toBeVisible();
  await categories.getByRole('link', { name: '0 assigned products for Special Materials' }).click();
  await expect(page).toHaveURL(/\/products\?category=2$/);
  await expect(page.getByText('No products match the selected filters.')).toBeVisible();

  await page.goto(new URL('/locations', origin).href);
  const locations = page.getByRole('region', { name: 'Storage Location Directory', exact: true });
  const stocked = locations.getByRole('row', { name: /Rack 2/ });
  await expect(stocked.getByRole('link', { name: '0 default products for Rack 2' })).toBeVisible();
  await expect(stocked.getByRole('cell', { name: '1', exact: true })).toBeVisible();
  await locations.getByRole('combobox', { name: 'Product Assignment' }).selectOption('without');
  await locations.getByRole('combobox', { name: 'Status', exact: true }).selectOption('active');
  await locations.getByRole('combobox', { name: 'Sort By' }).selectOption('most');
  await locations.getByRole('searchbox', { name: 'Search Locations' }).fill('Rack 2');
  await expect(stocked).toBeVisible();
  await expect.poll(() => requests.filter(([path]) => path === '/api/locations/directory').at(-1)[1]).toMatchObject({
    q: 'Rack 2', status: 'active', assignment: 'without', sort: 'most',
  });
  await locations.getByRole('button', { name: 'Clear Filters' }).click();
  const add = page.getByRole('button', { name: 'Add Location', exact: true });
  await add.click();
  const location = page.getByRole('dialog', { name: 'Add Location' });
  await expect(location.getByLabel('Location Name')).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement.closest('dialog[open]')))).toBe(true);
  await location.getByRole('button', { name: 'Close Add Location' }).click();
  await expect(add).toBeFocused();
  expect(changes).toHaveLength(1);
  await add.click();
  await location.getByLabel('Location Name').fill('Rack 4');
  await location.getByRole('button', { name: 'Save Location' }).click();
  await expect(locations.getByRole('row', { name: /Rack 4/ })).toBeVisible();
  expect(changes).toEqual([['categories', 'PATCH', { name: 'Special Materials', active: false }],
    ['locations', 'POST', { name: 'Rack 4' }]]);
});

test('catalogue empty, unavailable and customer-pending states remain accessible at all six sizes', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Sets all six requested sizes explicitly.');
  const options = { empty: true, staff: true, summaryError: true };
  const { requests } = await catalogueFixture(page, options);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('/products', origin).href);
  await expect(page.getByText('Unavailable', { exact: true })).toHaveCount(4);
  options.summaryError = false;
  await page.getByRole('button', { name: 'Retry summary' }).click();
  await expect(page.locator('.dashboard-value').first()).toHaveText('0');
  for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [1024, 768], [768, 1024], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const [path, empty] of [['products', 'No products have been registered.'], ['categories', 'No categories have been created.'],
      ['locations', 'No storage locations have been created.'], ['customers', 'Customer directory preview. Records are unavailable.']]) {
      await page.goto(new URL('/' + path, origin).href);
      await expect(page.getByText(empty)).toBeVisible();
      const cards = page.locator('.return-kpis');
      await expect(cards.getByRole('article')).toHaveCount(4);
      expect(await cards.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(width >= 1280 ? 4 : 2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      if (path === 'customers') {
        const add = page.getByRole('button', { name: 'Add Customer' });
        await expect(add).toBeDisabled();
        await expect(add).toHaveAccessibleDescription(/Integration Pending/);
        await expect(page.getByRole('searchbox', { name: 'Search Customer' })).toBeDisabled();
        await expect(cards.getByText('Unavailable', { exact: true })).toHaveCount(4);
      } else await expect(page.getByRole('button', { name: /^Add / })).toHaveCount(0);
      if (width === 1440) {
        await page.evaluate(axe.source);
        const violations = await page.evaluate(async () => (await window.axe.run('main')).violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)]));
        expect(violations).toEqual([]);
      }
    }
  }
  expect(requests.some(([path]) => path.startsWith('/api/customers'))).toBe(false);
  expect(errors).toEqual([]);
});
