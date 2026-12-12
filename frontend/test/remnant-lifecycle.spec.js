import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('issues a remnant, reviews a child return, and disposes the available child', async ({ page }) => {
  const stamp = '2026-12-12 01:00:00';
  const original = { sku: 'PLATE', name: 'Test plate', material_form: 'plate', material_grade: 'A36',
    remnant_tracking_enabled: true, length_mm: '1000', width_mm: '200', thickness_mm: '3' };
  const root = { id: '70', code: 'REM-000001', sku: original.sku, name: original.name, material_form: 'plate',
    material_grade: 'A36', status: 'available', location: 'Rack A', location_active: 1, product_active: 1,
    created_at: stamp, returned_at: stamp, issued_at: stamp, return_reference: 'RET-000001', issue_reference: 'OUT-000001',
    original_specification: original, geometry_version: 1, children: [], events: [] };
  root.geometry = { shape: 'rectangle', dimensions: { length_mm: '100', width_mm: '50', thickness_mm: '3' } };
  const child = { ...root, id: '71', code: 'REM-000002', root_id: root.id, root_code: root.code, parent_remnant_id: root.id,
    return_reference: 'RET-000002', geometry: { shape: 'rectangle', dimensions: { length_mm: '40', width_mm: '20', thickness_mm: '3' } } };
  let issue = null;
  let created = false;
  const requests = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const json = data => route.fulfill({ json: data });
    if (path === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin' });
    if (path === '/api/lookups') return json({ categories: [], locations: [{ id: 3, name: 'Rack A', active: 1 }] });
    if (path === '/api/remnant-lifecycle') return json({ canManage: true });
    if (path === '/api/remnants') return json({ remnants: created ? [child] : [root], hasNext: false });
    if (path === '/api/remnants/summary') return json({ total: created ? 2 : 1,
      available: Number(root.status === 'available') + Number(created && child.status === 'available'), issued: Number(Boolean(issue)), consumed: 0 });
    if (path === '/api/remnants/activity') return json({ events: [], hasNext: false });
    if (path === '/api/remnants/70') return json(root);
    if (path === '/api/remnants/71') return json(child);
    if (path === '/api/material-returns/sources') return json({ sources: [], hasNext: false });
    if (path === '/api/material-returns') return json({ returns: [], hasNext: false, canPost: true, canCreateRemnant: true });
    if (path === '/api/material-returns/summary') return json({ total: 0, fullSize: 0, remnant: 0, pending: issue ? 1 : 0, canPost: true, canCreateRemnant: true });
    if (path === '/api/remnant-issues') return json({ issues: issue ? [issue] : [], hasNext: false });
    if (path.startsWith('/api/remnants/') && route.request().method() === 'POST') {
      requests.push(route.request().postDataJSON());
      if (path.endsWith('/issue')) {
        root.status = 'issued';
        issue = { id: '81', remnant_id: root.id, code: root.code, reference: 'ROUT-000001',
          effective_at: stamp, processed_by: 'Test Admin', reason: 'Fabrication', customer_reference: 'Workshop' };
        return json({ id: '91', reference: issue.reference });
      }
      if (path.endsWith('/return')) {
        root.status = 'replaced_by_children';
        root.children = [{ id: child.id, code: child.code, status: child.status }];
        issue = null;
        created = true;
        return json({ id: '92', reference: child.return_reference, remnant: child.code });
      }
      if (path.endsWith('/dispose')) {
        child.status = 'disposed';
        return json({ id: '93', reference: 'DSP-000001' });
      }
    }
    throw new Error('Unexpected endpoint ' + path);
  });
  await page.goto(new URL('/remnants/70', origin).href);
  await page.getByRole('button', { name: 'Issue Remnant', exact: true }).click();
  await page.getByRole('textbox', { name: 'Issuance purpose' }).fill('Fabrication');
  await page.getByRole('textbox', { name: 'Customer reference (optional)' }).fill('Workshop');
  await page.getByRole('button', { name: 'Review issue remnant' }).click();
  const confirmIssue = page.getByRole('dialog', { name: 'Confirm Issue Remnant' });
  await expect(confirmIssue).toContainText('Workshop');
  await confirmIssue.getByRole('button', { name: 'Back to Edit' }).click();
  await expect(page.getByRole('textbox', { name: 'Issuance purpose' })).toHaveValue('Fabrication');
  await page.getByRole('button', { name: 'Review issue remnant' }).click();
  await confirmIssue.getByRole('button', { name: 'Issue Remnant', exact: true }).click();
  const success = page.getByRole('dialog', { name: 'Remnant Transaction Posted' });
  await expect(success).toContainText('ROUT-000001');
  await success.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Issued', { exact: true })).toBeVisible();
  await page.goto(new URL('/returns', origin).href);
  await page.getByRole('tab', { name: 'Issued Remnants' }).click();
  await page.getByRole('button', { name: 'Return ROUT-000001' }).click();
  await page.getByRole('combobox', { name: 'Remnant return condition' }).selectOption('remnant');
  await page.getByRole('combobox', { name: 'Destination storage location' }).selectOption('3');
  await page.getByRole('textbox', { name: 'Reason', exact: true }).fill('Clean offcut');
  await page.getByRole('textbox', { name: 'Remaining length (mm)' }).fill('200');
  await page.getByRole('textbox', { name: 'Remaining width (mm)' }).fill('20');
  await page.getByRole('button', { name: 'Review return remnant' }).click();
  await expect(page.getByRole('alert')).toContainText('exceeds the issued dimension');
  await page.getByRole('textbox', { name: 'Remaining length (mm)' }).fill('40');
  await page.getByRole('button', { name: 'Review return remnant' }).click();
  await page.getByRole('dialog', { name: 'Confirm Return Remnant' }).getByRole('button', { name: 'Return Remnant', exact: true }).click();
  await success.getByRole('link', { name: child.code }).click();
  await page.getByRole('link', { name: 'View Details for ' + child.code }).click();
  await expect(page.getByRole('link', { name: root.code })).toBeVisible();
  await page.getByRole('button', { name: 'Dispose Remnant', exact: true }).click();
  await page.getByRole('textbox', { name: 'Reason', exact: true }).fill('Damaged');
  await page.getByRole('button', { name: 'Review dispose remnant' }).click();
  await page.getByRole('dialog', { name: 'Confirm Dispose Remnant' }).getByRole('button', { name: 'Dispose Remnant', exact: true }).click();
  await expect(success).toContainText('DSP-000001');
  await success.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Disposed', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(3);
  expect(requests[1]).toMatchObject({ issueEventId: '81', disposition: 'remnant', dimensions: { length_mm: '40', width_mm: '20' } });
});
