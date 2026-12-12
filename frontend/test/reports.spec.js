import { expect, test } from '@playwright/test';
import { reports } from '../../shared/inventory-reports.js';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated report responses.');

test('filters, pages, downloads and prints the full report across viewports', async ({ page }) => {
  let fail = false;
  const errors = [];
  const outputQueries = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { window.print = () => { document.body.dataset.printed = 'true'; }; });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/session') return route.fulfill({ json: { id: 1, username: 'test-admin', name: 'Test Administrator', role: 'admin' } });
    if (url.pathname === '/api/lookups') return route.fulfill({ json: {
      categories: [{ id: 3, name: 'Plates' }], locations: [],
    } });
    const [, type, mode] = url.pathname.match(/\/api\/reports\/([a-z-]+)\/(data|export|print)$/);
    if (mode !== 'data') outputQueries.push([mode, Object.fromEntries(url.searchParams)]);
    if (mode === 'export') return route.fulfill({ body: 'Workbook fixture',
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (fail) return route.fulfill({ status: 503, json: { error: 'The inventory database is unavailable.' } });
    const current = Number(url.searchParams.get('page') || 1);
    const category = url.searchParams.get('category');
    const total = type === 'valuation' ? 26 : 0;
    const offset = mode === 'print' || current === 1 ? 0 : 25;
    const rows = Array.from({ length: mode === 'print' ? total : Math.min(25, Math.max(total - offset, 0)) }, (_, index) => ({
      ...Object.fromEntries(reports[type].columns.map(key => [key, null])),
      key: String(offset + index), sku: String(offset + index).padStart(4, '0'), product: 'Ø Plate ' + (offset + index),
      quantity: '1', unit_cost: '1.2345', stock_status: 'in_stock',
    }));
    return route.fulfill({ json: { title: reports[type].title, page: current, pageSize: 25, total, rows,
      generatedAt: '2026-12-12T00:00:00Z', appliedFilters: category ? [['Category', 'Plates']] : [],
      metrics: [{ label: 'Known Inventory Value', value: '32.0970' }], groups: [] } });
  });

  await page.goto(new URL('/reports', origin).href);
  await expect(page.getByText('No records match this report.')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'SKU', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export to Excel' })).toBeDisabled();
  await page.getByLabel('Report Type').selectOption('valuation');
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption('3');
  await page.getByRole('button', { name: 'Apply Filters' }).click();
  await expect(page.getByText(/Category — Plates/)).toBeVisible();
  await expect(page.getByText('26 matching records')).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  const table = page.getByRole('region', { name: 'Stock Valuation', exact: true });
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByText('Ø Plate 25')).toBeVisible();
  await expect(page.getByText('₱32.0970')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export to Excel' }).click();
  expect((await downloaded).suggestedFilename()).toBe('javapro-report-valuation.xlsx');
  await page.getByRole('button', { name: 'Print Preview' }).click();
  const preview = page.getByRole('dialog', { name: 'Stock Valuation Print Preview' });
  await expect(preview.getByRole('row')).toHaveCount(27);
  await preview.getByRole('button', { name: 'Print', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'true');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.printable-report')).toBeVisible();
  await expect(page.locator('.printable-report').getByText('Ø Plate 0', { exact: true })).toBeVisible();
  await expect(page.locator('.report-preview')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await preview.getByRole('button', { name: 'Close', exact: true }).click();
  expect(outputQueries).toEqual([['export', { category: '3' }], ['print', { category: '3' }]]);
  fail = true;
  await page.getByLabel('Report Type').selectOption('movements');
  await expect(page.getByRole('alert')).toContainText('The inventory database is unavailable.');
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Stock Movement History' })).toBeVisible();
  expect(errors).toEqual([]);
});
