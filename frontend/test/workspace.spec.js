import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import axe from 'axe-core';
import ExcelJS from 'exceljs';

test.skip(!process.env.INVENTORY_TEST_URL || !process.env.ADMIN_PASSWORD, 'Requires a disposable inventory instance.');

async function signIn(page) {
  await page.goto('/');
  await page.getByLabel('Username').fill(process.env.ADMIN_USERNAME || 'admin');
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
}

test('login rejects bad credentials and preserves a valid session through refresh and logout', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Session behavior is shared across viewports.');
  await page.goto('/products');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const username = process.env.ADMIN_USERNAME || 'admin';
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(randomUUID());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Invalid username or password.');
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Product Master', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Product Master', exact: true })).toBeVisible();
  const session = await page.request.get('/api/session');
  expect(session.status()).toBe(200);
  expect(await session.json()).toMatchObject({ username, role: 'admin' });
  const cookie = (await page.context().cookies()).find(item => item.name === 'javapro_session');
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  await page.getByRole('button', { name: /^Account menu/ }).click();
  await page.getByRole('button', { name: 'Log Out', exact: true }).click();
  await page.getByRole('dialog', { name: 'Confirm Logout' }).getByRole('button', { name: 'Log Out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect((await page.request.get('/api/products')).status()).toBe(401);
  expect((await page.request.get('/api/products', { headers: { Cookie: cookie.name + '=' + cookie.value } })).status()).toBe(401);
});

test('workspace adapts and has no detected accessibility violations on the dashboard', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await signIn(page);
  await expect(page.locator('html')).toHaveJSProperty('lang', 'en');
  const sidebar = page.getByRole('navigation', { name: 'Main navigation' });
  if (info.project.name === 'mobile') {
    await expect(sidebar).toBeHidden();
    await page.getByRole('button', { name: 'Toggle navigation' }).click();
    await expect(sidebar).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sidebar).toBeHidden();
  } else {
    const width = await page.locator('.sidebar').evaluate(element => element.getBoundingClientRect().width);
    expect(width).toBe(info.project.name === 'desktop' ? 245 : 112);
  }
  await expect(page.getByRole('heading', { name: 'Recent Movement History' })).toBeVisible();
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(item => ({
    rule: item.id, targets: item.nodes.map(node => node.target),
  })));
  expect(violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('stock posting and recorded inventory are available to the administrator', async ({ page }) => {
  await signIn(page);
  await page.goto('/stock-in');
  await expect(page.getByRole('heading', { name: 'Stock In', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review posting' })).toBeEnabled();
  await page.goto('/inventory');
  await expect(page.getByRole('heading', { name: 'Main Inventory', exact: true })).toBeVisible();
  const response = await page.request.get('/api/stock');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual(expect.any(Array));
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Inventory Summary', exact: true })).toBeVisible();
  const report = await page.request.get('/api/reports/inventory/data');
  const inventory = await page.request.get('/api/inventory');
  expect(report.status()).toBe(200);
  expect(inventory.status()).toBe(200);
  const { summary } = await inventory.json();
  expect((await report.json()).total).toBe(summary.registered);
});

test('the production API rejects malformed payloads with safe validation responses', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Direct HTTP validation does not depend on the viewport.');
  expect((await page.request.get('/api/products?bad=1')).status()).toBe(401);
  await signIn(page);
  const invalidQueries = [
    '/products?active=true&status=inactive', '/categories/directory?sort=none',
    '/inventory?sort=unsupported', '/stock?location=1&location=2',
    '/movements/history?from=2025-02-29', '/movements/1/lines?extra=1',
    '/material-returns/sources?status=unknown', '/material-returns?type=full&type=remnant',
    '/remnants?location[]=1', '/remnant-issues?page=0',
    '/stock-alerts?status=bad', '/reports/inventory/data?page=100001',
    '/inventory-excel/batches?unknown=1',
  ];
  for (const path of invalidQueries) {
    const response = await page.request.get('/api' + path);
    expect(response.status(), path).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String) });
  }
  const inappropriate = await page.request.post('/api/inventory-excel/workbook', {
    headers: { 'Content-Type': 'text/plain' }, data: 'not a workbook',
  });
  expect(inappropriate.status()).toBe(415);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Fixture');
  sheet.addRows([['SKU'], ['TEST']]);
  const payload = Buffer.from(await workbook.xlsx.writeBuffer());
  const preview = '/api/inventory-excel/preview?sheet=Fixture&header=1&name=fixture.xlsx';
  for (const path of [preview + '&mapping=null', preview + '&mapping=%7B%22other%22%3A1%7D',
    preview.replace('.xlsx', '.xlsm'), preview + '&header=2']) {
    const response = await page.request.post(path, { data: payload, headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    } });
    expect(response.status(), path).toBe(400);
  }
  const malformed = await page.request.post('/api/users', {
    headers: { 'Content-Type': 'application/json' }, data: '{',
  });
  expect(malformed.status()).toBe(400);
  expect(await malformed.json()).toEqual({ error: 'Invalid request data.' });
  for (const data of [{ role: 'owner' }, { role: 'staff', username: {}, password: 'Invalid type' }, { active: true }]) {
    expect((await page.request.post('/api/users', { data })).status()).toBe(400);
  }
  expect((await page.request.delete('/api/session', { data: { active: false } })).status()).toBe(400);
  expect((await page.request.get('/api/session')).status()).toBe(200);
  const session = await page.request.get('/api/session');
  expect(Object.keys(await session.json()).sort()).toEqual(['id', 'name', 'profileImage', 'role', 'stockAlerts', 'username']);
});
