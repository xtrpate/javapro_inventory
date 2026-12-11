import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import axe from 'axe-core';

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
  await expect(page.getByRole('heading', { name: 'Product Master' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Product Master' })).toBeVisible();
  const session = await page.request.get('/api/session');
  expect(session.status()).toBe(200);
  expect(await session.json()).toMatchObject({ username, role: 'admin' });
  const cookie = (await page.context().cookies()).find(item => item.name === 'javapro_session');
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  await page.getByRole('button', { name: 'Sign out' }).click();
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
  await expect(page.getByRole('heading', { name: 'Recent movements' })).toBeVisible();
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(item => ({
    rule: item.id, targets: item.nodes.map(node => node.target),
  })));
  expect(violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => window.innerWidth));
  expect(errors).toEqual([]);
});

test('operator can review a stock receipt and see it in history', async ({ page }, info) => {
  await signIn(page);
  const suffix = randomUUID().slice(0, 8);
  const call = async (path, data) => {
    const response = await page.request.post('/api/' + path, { data });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const category = await call('categories', { name: 'Browser check ' + suffix });
  const location = await call('locations', { name: 'Store ' + suffix });
  const sku = 'PW-' + suffix.toUpperCase();
  await call('products', { sku, name: 'Mounting bracket', categoryId: category.id });
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Toggle navigation' }).click();
  await page.getByRole('link', { name: 'Stock In', exact: true }).click();
  await page.getByLabel('Find product on line 1').fill(sku);
  await page.getByLabel('Product on line 1', { exact: true }).selectOption({ label: sku + ' · Mounting bracket' });
  await page.getByLabel('Location on line 1', { exact: true }).selectOption(String(location.id));
  await page.getByLabel('Quantity (pieces)').fill('7');
  await page.getByLabel('Reference').fill(sku);
  await page.getByRole('button', { name: 'Review posting' }).click();
  const dialog = page.getByRole('dialog', { name: 'Post Stock In?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(sku + ' · ' + location.name + ' · 7 pieces')).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText(/Movement #\d+ posted/)).toBeVisible();
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Toggle navigation' }).click();
  await page.getByRole('link', { name: 'Movements', exact: true }).click();
  await expect(page.getByRole('cell', { name: sku, exact: true })).toBeVisible();
});
