import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('notification bell follows user reads and the history keeps resolved episodes', async ({ page }) => {
  const stamp = '2026-12-12 01:00:00';
  const open = { id: '4', product_id: 20, sku: 'PLATE', name: 'Plate', alert_type: 'low_stock', revision: 3,
    opened_at: stamp, last_changed_at: stamp, resolved_at: null, quantity: 2, reorder_level: 5, stock_status: 'low_stock', is_read: false };
  const earlier = { ...open, id: '3', revision: 1, resolved_at: stamp, is_read: true };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let reconciles = 0;
  let summaryRequests = 0;
  await page.route('**/api/**', async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    const json = data => route.fulfill({ json: data });
    if (pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin', stockAlerts: true });
    if (pathname === '/api/stock-alerts/summary') {
      summaryRequests++;
      return json({ active: 1, resolved: 1, unread: Number(!open.is_read) });
    }
    if (pathname === '/api/stock-alerts') {
      const filter = searchParams.get('status');
      return json({ alerts: filter === 'resolved' ? [earlier] : filter === 'active' ? [open] : [open, earlier], hasNext: false, canWrite: true });
    }
    if (pathname === '/api/stock-alerts/4') return json({ ...open, events: [{ action: 'stock_alert.de_escalated',
      occurred_at: stamp, quantity: 2, reorderLevel: 5 }] });
    if (pathname === '/api/stock-alerts/4/read') {
      expect(request.postDataJSON()).toEqual({ revision: 3 });
      open.is_read = true;
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/stock-alerts/read-all') {
      open.is_read = true;
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/stock-alerts/reconcile') {
      reconciles++;
      open.is_read = false;
      return json({ changed: 1 });
    }
    throw new Error('Unexpected request ' + pathname);
  });
  await page.goto(new URL('/notifications', origin).href);
  await expect(page.getByRole('link', { name: 'Notifications, 1 unread' })).toBeVisible();
  expect(summaryRequests).toBe(1);
  await page.getByRole('combobox', { name: 'Alert Status' }).selectOption('active');
  const table = page.getByRole('region', { name: 'Notification history' });
  await table.getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('dialog')).toContainText('De-escalated');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await table.getByRole('button', { name: 'Mark as Read', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
  await expect.poll(() => summaryRequests).toBe(2);
  await expect(table.getByRole('row', { name: /PLATE/ })).toContainText('Active');
  await page.getByRole('combobox', { name: 'Alert Status' }).selectOption('resolved');
  await expect(table.getByRole('row', { name: /PLATE/ })).toContainText('Resolved');
  await expect(table.getByRole('link', { name: /PLATE/ })).toHaveAttribute('href', '/inventory/products/20');
  await page.getByRole('button', { name: 'Reconcile Alerts' }).click();
  expect(reconciles).toBe(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Reconcile Alerts' }).click();
  await expect(page.getByText('1 alert episode updated.')).toBeVisible();
  await page.getByRole('button', { name: 'Mark All as Read' }).click();
  await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
  expect(reconciles).toBe(1);
  expect(errors).toEqual([]);
});
