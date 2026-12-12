import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('bulk and tracked returns review quantities, preserve drafts and refresh history after posting', async ({ page }) => {
  const source = { id: '50', reference: 'OUT-000050', effective_at: '2026-12-12 01:00:00', processed_by: 'Test Clerk',
    customer_reference: 'Assembly customer', reason: 'Assembly project', has_remaining: true, return_status: 'open',
    quantities: [{ unit: 'pieces', issued: '4', remaining: '4' }, { unit: 'sheets', issued: '1', remaining: '1' }] };
  const bulk = { id: '51', product_id: 20, sku: 'BOLT', name: 'Hex bolt', stock_unit: 'pieces', issued: 4,
    returned: 0, remaining: 4, eligible: true, tracked: false, pieces: [] };
  const sheet = { id: '52', product_id: 21, sku: 'SHEET', name: 'Steel sheet', stock_unit: 'sheets', issued: 1,
    returned: 0, remaining: 1, eligible: true, tracked: true, pieces: [
      { id: '61', number: 1, status: 'issued', specification: { material_grade: 'A36', length_mm: '1200.125' } },
    ] };
  let posted = false;
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    switch (url.pathname) {
      case '/api/session': return route.fulfill({ json: { id: 1, name: 'Test Admin', role: 'admin' } });
      case '/api/lookups': return route.fulfill({ json: { categories: [], locations: [{ id: 3, name: 'Return Rack', active: 1 }] } });
      case '/api/material-returns/sources':
        if (url.searchParams.get('q') === 'error') return route.fulfill({ status: 503, json: { error: 'Stock Out history is unavailable.' } });
        return route.fulfill({ json: { hasNext: false, sources: ['Assembly', 'BOLT', ''].includes(url.searchParams.get('q')) &&
          url.searchParams.get('status') !== 'closed' ? [source] : [] } });
      case '/api/material-returns/sources/50':
        if (request.method() === 'POST') {
          requests.push(request.postDataJSON());
          if (requests.length === 1) return route.fulfill({ status: 409, json: { error: 'Return could not be recorded.' } });
          posted = true;
          return route.fulfill({ status: 201, json: { id: '70', reference: 'RET-000070' } });
        }
        return route.fulfill({ json: { source, balances: [{ product_id: 20, location_id: 3, quantity: posted ? 7 : 5, version: posted ? '9' : '8' }],
          lines: posted ? [{ ...bulk, remaining: 2, returned: 2 },
            { ...sheet, remaining: 0, returned: 1, pieces: [{ ...sheet.pieces[0], status: 'returned_full' }] }] : [bulk, sheet] } });
      case '/api/material-returns':
        return route.fulfill({ json: { canPost: true, hasNext: false, returns: posted && url.searchParams.get('type') !== 'remnant' &&
          ['', 'BOLT'].includes(url.searchParams.get('q')) ? [{
          ...source, id: '70', reference: 'RET-000070', source_reference: source.reference, purpose: 'Unused stock', return_type: 'full',
          lines: [{ ...bulk, quantity: '2', location: 'Return Rack', disposition: 'unused' }],
        }] : [] } });
      case '/api/material-returns/summary':
        return route.fulfill({ json: { total: posted ? 1 : 0, fullSize: posted ? 1 : 0, remnant: 0, pending: 1,
          canPost: true, canCreateRemnant: false } });
      case '/api/remnant-issues':
        return route.fulfill({ json: { issues: [], hasNext: false } });
      case '/api/remnant-lifecycle':
        return route.fulfill({ json: { canManage: true } });
      default: throw new Error('Unexpected request ' + url.pathname);
    }
  });
  await page.goto(new URL('/returns', origin).href);
  const cards = page.getByRole('region', { name: 'Material returns summary' }).getByRole('article');
  await expect(cards.getByRole('heading')).toHaveText(['Total Returns', 'Full-size Returns', 'Remnant Returns', 'Pending Returns']);
  await expect(cards.filter({ hasText: 'Pending Returns' }).locator('.dashboard-value')).toHaveText('1');
  if (page.viewportSize().width >= 1280) {
    expect(new Set(await cards.evaluateAll(items => items.map(item => item.offsetTop))).size).toBe(1);
  }
  const stockTab = page.getByRole('tab', { name: 'Original Stock Out' });
  await stockTab.focus();
  await stockTab.press('ArrowRight');
  const remnantTab = page.getByRole('tab', { name: 'Issued Remnants' });
  await expect(remnantTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('No returnable remnant issuances found.')).toBeVisible();
  await remnantTab.press('ArrowLeft');
  await expect(stockTab).toBeFocused();
  const stockTable = page.getByRole('region', { name: 'Original Stock Out transactions' });
  await page.getByRole('combobox', { name: 'Return Status' }).selectOption('closed');
  await expect(stockTable.getByRole('columnheader', { name: 'Returnable Quantity' })).toBeVisible();
  await expect(stockTable.getByText('No Stock Out transactions match these filters.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Return Status' }).selectOption('');
  const search = page.getByRole('searchbox', { name: 'Search original Stock Out' });
  await search.fill('error');
  await expect(page.getByRole('alert')).toHaveText('Stock Out history is unavailable.');
  await search.fill('BOLT');
  await expect(stockTable.getByRole('row', { name: /OUT-000050/ })).toContainText('4 pieces');
  await expect(stockTable.getByRole('row', { name: /OUT-000050/ })).toContainText('1 sheets');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Return OUT-000050' }).click();
  const quantity = page.getByRole('textbox', { name: 'Quantity to return for BOLT issue line 51' });
  await quantity.fill('5');
  await page.getByRole('combobox', { name: 'Destination storage location' }).selectOption('3');
  await page.getByRole('textbox', { name: 'Return reason' }).fill('Unused stock');
  await page.getByRole('button', { name: 'Review return' }).click();
  await expect(page.getByRole('alert')).toContainText('remaining allowance');
  await quantity.fill('2');
  await remnantTab.click();
  await stockTab.click();
  await expect(quantity).toHaveValue('2');
  await page.getByRole('checkbox', { name: /Piece 1.*Eligible/ }).check();
  await expect(page.getByText('A36 · Length 1200.125 mm')).toBeVisible();
  await page.getByRole('button', { name: 'Review return' }).click();
  const modal = page.getByRole('dialog', { name: 'Confirm Material Return' });
  await expect(modal.getByRole('row', { name: 'BOLT Hex bolt 5 2 7 pieces' })).toBeVisible();
  await modal.getByRole('button', { name: 'Back to Edit' }).click();
  await expect(quantity).toHaveValue('2');
  expect(requests).toHaveLength(0);
  await page.getByRole('button', { name: 'Review return' }).click();
  await modal.getByRole('button', { name: 'Post Material Return' }).click();
  await expect(modal.getByRole('alert')).toContainText('could not be recorded');
  await modal.getByRole('button', { name: 'Post Material Return' }).click();
  const success = page.getByRole('dialog', { name: 'Material Return Posted' });
  await expect(success).toContainText('RET-000070');
  await success.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('row', { name: /RET-000070.*OUT-000050/ })).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: 'Total Returns' })).toContainText('1');
  await page.getByRole('button', { name: 'View details for RET-000070' }).click();
  await expect(page.getByRole('dialog', { name: /Return Details.*RET-000070/ })).toContainText('Unused stock');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await page.getByRole('row', { name: /RET-000070.*OUT-000050/ }).getByRole('cell', { name: 'Test Clerk' }).click();
  await expect(page.getByRole('dialog', { name: /Return Details.*RET-000070/ })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await page.getByRole('searchbox', { name: 'Search return history' }).fill('BOLT');
  await expect(page.getByRole('row', { name: /RET-000070/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Return Type' }).selectOption('remnant');
  await expect(page.getByRole('columnheader', { name: 'Date Returned' })).toBeVisible();
  await expect(page.getByText('No material returns match these filters.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Piece 1.*returned full/ })).toBeDisabled();
  await expect(page.getByRole('row', { name: /BOLT Hex bolt pieces 4 2 2/ })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[0].lines).toEqual([
    { sourceLineId: '51', expectedQuantity: 5, expectedVersion: '8', quantity: 2 },
    { sourceLineId: '52', expectedQuantity: 0, expectedVersion: '0', pieceIds: ['61'] },
  ]);
  expect(errors).toEqual([]);
});
