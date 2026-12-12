import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend and isolated inventory responses.');

const timestamp = '2026-12-12 04:30:00';
const header = { id: 7, kind: 'opening', reference: 'OPEN-000007', processed_by: 'Warehouse Staff',
  effective_at: timestamp, lineCount: 348 };
const remnant = { id: 9, code: 'REM-000009', sku: 'MSP-06', name: 'Mild Steel Plate', status: 'available',
  created_at: timestamp, material_form: 'plate', material_grade: 'A36', location: 'Rack A',
  location_active: 1, product_active: 1, return_reference: 'RET-000002', geometry_version: 1,
  geometry: { shape: 'rectangle', dimensions: { length_mm: '450', width_mm: '200', thickness_mm: '6' } } };
const event = { id: 10, remnant_id: 9, code: remnant.code, sku: remnant.sku, product: remnant.name,
  event_type: 'created', reference: remnant.return_reference, processed_by: 'Warehouse Staff', occurred_at: timestamp };

async function fixture(page, options = {}) {
  const requests = [];
  await page.route('**/api/**', async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const json = data => route.fulfill({ json: data });
    requests.push([pathname, Object.fromEntries(searchParams)]);
    if (pathname === '/api/session') return json({ id: 1, name: 'Warehouse Staff', role: 'staff' });
    if (pathname === '/api/lookups') return json({ categories: [], locations: [{ id: 1, name: 'Rack A' }] });
    if (pathname === '/api/movements/summary') return options.failSummary
      ? route.fulfill({ status: 503, json: { error: 'Summary unavailable.' } })
      : json({ total: Number(!options.empty), stockIn: 0, stockOut: 0, returns: 0 });
    if (pathname === '/api/movements/history') return json({
      movements: options.empty || searchParams.get('q') === 'missing' ? [] : [header], hasNext: false,
    });
    if (pathname === '/api/movements/7/lines') {
      const start = (Number(searchParams.get('page')) - 1) * 25;
      return json({ id: 7, lines: Array.from({ length: 25 }, (_, index) => ({
        id: start + index + 1, sku: 'SKU-' + (start + index + 1), name: 'Fixture product',
        location: 'Rack A', quantity_delta: 1, stock_unit: 'pieces',
        stock_before: index === 0 ? null : 0, stock_after: index === 0 ? null : 1,
      })), remnants: [], unusableItems: [], hasNext: true });
    }
    if (pathname === '/api/remnants/summary') return json({ total: Number(!options.empty), available: Number(!options.empty), issued: 0, consumed: 0 });
    if (pathname === '/api/remnants') return json({ remnants: options.empty || searchParams.get('q') === 'missing' ||
      (searchParams.get('status') && searchParams.get('status') !== 'available') ? [] : [remnant], hasNext: false });
    if (pathname === '/api/remnants/activity') return json({
      events: options.empty || searchParams.get('type') === 'issued' ? [] : [event], hasNext: false,
    });
    if (pathname === '/api/remnants/9') return json({ ...remnant, issued_at: timestamp, returned_at: timestamp,
      events: [event], children: [], issue_reference: 'OUT-000001' });
    if (pathname === '/api/material-returns/summary') return json({ total: 0, fullSize: 0, remnant: 0, pending: 0, canPost: false, canCreateRemnant: false });
    if (pathname === '/api/material-returns/sources') return json({ sources: [], hasNext: false });
    if (pathname === '/api/material-returns') return json({ returns: [], hasNext: false, canPost: false });
    throw new Error('Unexpected API ' + pathname);
  });
  return requests;
}

test('movement KPIs stay independent of filters and 348 lines open by keyboard in pages', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const requests = await fixture(page);
  await page.goto(new URL('/movements', origin).href);
  const summary = page.getByRole('region', { name: 'Movement summary' });
  const details = page.getByRole('button', { name: 'View 348 lines' });
  await expect(summary.getByRole('article')).toHaveCount(4);
  await expect(summary.getByRole('article').filter({ hasText: 'Total Movements' }).locator('.dashboard-value')).toHaveText('1');
  await expect(summary.getByRole('article').filter({ hasText: 'Stock In' }).locator('.dashboard-value')).toHaveText('0');
  await expect(details).toBeVisible();
  expect(requests.some(([path]) => path.endsWith('/lines'))).toBe(false);
  await details.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Hide Details' })).toHaveAttribute('aria-expanded', 'true');
  const expanded = page.getByRole('region', { name: 'Details for OPEN-000007' });
  await expect(expanded.getByRole('row')).toHaveCount(26);
  await expect(expanded.getByRole('cell', { name: 'SKU-1', exact: true })).toBeVisible();
  await expanded.getByRole('button', { name: 'Next' }).click();
  await expect(expanded.getByRole('cell', { name: 'SKU-26', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Hide Details' }).click();
  await expect(expanded).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Movement Type' }).selectOption('opening');
  await page.getByLabel('Date From').fill('2026-12-12');
  await page.getByLabel('Date To').fill('2026-12-12');
  await page.getByRole('searchbox', { name: 'Processed By' }).fill('staff');
  await page.getByRole('searchbox', { name: 'Search movements' }).fill('missing');
  await expect(page.getByText('No movements match the selected filters.')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Total Lines' })).toBeVisible();
  expect(requests.filter(([path]) => path === '/api/movements/history').at(-1)[1]).toMatchObject({
    kind: 'opening', from: '2026-12-12', to: '2026-12-12', user: 'staff', q: 'missing',
  });
  await expect(summary.getByRole('article').filter({ hasText: 'Total Movements' }).locator('.dashboard-value')).toHaveText('1');
  await page.getByRole('button', { name: 'Clear Filters' }).click();
  await expect(details).toBeVisible();
  expect(errors).toEqual([]);
});

test('remnant filters share state and the activity history links to the actual record', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const requests = await fixture(page);
  await page.goto(new URL('/remnants', origin).href);
  const quick = page.getByRole('group', { name: 'Quick availability filters' });
  await quick.getByRole('button', { name: 'Issued' }).focus();
  await page.keyboard.press('Space');
  await expect(quick.getByRole('button', { name: 'Issued' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('combobox', { name: 'Availability' })).toHaveValue('issued');
  await expect(page.getByText('No remnants match the selected filters.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Availability' }).selectOption('available');
  await expect(quick.getByRole('button', { name: 'Available' })).toHaveClass('primary');
  await page.getByRole('combobox', { name: 'Storage Location' }).selectOption('1');
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('oldest');
  await page.getByRole('searchbox', { name: 'Search', exact: true }).fill('RET-000002');
  await expect.poll(() => requests.filter(([path]) => path === '/api/remnants').at(-1)[1]).toMatchObject({
    status: 'available', location: '1', sort: 'oldest', q: 'RET-000002',
  });
  await page.getByRole('button', { name: 'Clear Filters' }).click();
  await expect(quick.getByRole('button', { name: 'All Remnants' })).toHaveAttribute('aria-pressed', 'true');
  const activity = page.getByRole('region', { name: 'Recorded remnant activity' });
  await page.getByRole('searchbox', { name: 'Search activity history' }).fill('RET-000002');
  await page.getByRole('combobox', { name: 'Activity Type' }).selectOption('issued');
  await expect(activity).toContainText('No remnant activity matches the selected filters.');
  expect(requests.filter(([path]) => path === '/api/remnants/activity').at(-1)[1]).toMatchObject({ q: 'RET-000002', type: 'issued' });
  await page.getByRole('combobox', { name: 'Activity Type' }).selectOption('created');
  await expect(activity.getByRole('link', { name: remnant.code })).toBeVisible();
  await page.getByRole('link', { name: 'View Details for ' + remnant.code }).click();
  await expect(page.getByRole('heading', { name: remnant.code, exact: true })).toBeVisible();
  await expect(page.getByText('OUT-000001')).toBeVisible();
  expect(errors).toEqual([]);
});

test('empty and error states stay structured and both grids match Material Returns at six sizes', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'This case sets every requested viewport explicitly.');
  const options = { empty: true, failSummary: true };
  await fixture(page, options);
  await page.goto(new URL('/movements', origin).href);
  await expect(page.getByRole('button', { name: 'Retry summary' })).toBeVisible();
  await expect(page.getByText('Unavailable', { exact: true })).toHaveCount(4);
  options.failSummary = false;
  await page.getByRole('button', { name: 'Retry summary' }).click();
  await expect(page.getByText('No inventory movements have been recorded.')).toBeVisible();
  for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [1024, 768], [768, 1024], [390, 844]]) {
    await page.setViewportSize({ width, height });
    let reference;
    for (const path of ['returns', 'movements', 'remnants']) {
      await page.goto(new URL('/' + path, origin).href);
      const kpis = page.locator('.return-kpis');
      await expect(kpis.getByRole('article')).toHaveCount(4);
      const styling = await kpis.evaluate(grid => {
        const card = getComputedStyle(grid.querySelector('article'));
        return { columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length, gap: getComputedStyle(grid).gap,
          background: card.backgroundColor, radius: card.borderRadius, shadow: card.boxShadow };
      });
      if (path === 'returns') reference = styling;
      else expect(styling).toEqual(reference);
      expect(styling.columns).toBe(width >= 1280 ? 4 : 2);
      await expect(page.locator('main').getByRole('columnheader').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
  }
  await expect(page.getByText('No remnants have been recorded.')).toBeVisible();
  await expect(page.getByText('No remnant activity has been recorded.')).toBeVisible();
});
