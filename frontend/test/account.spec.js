import { expect, test } from '@playwright/test';
import axe from 'axe-core';

const server = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!server, 'Requires a running integrated frontend. Account API responses are mocked.');

test('the account workspace uses server identity and preserves account routes while inventory is gated', async ({ page }) => {
  const user = { id: 7, username: 'test-admin', role: 'admin', name: 'Test Administrator', profileImage: null, inventoryAvailable: false };
  let signedIn = false;
  let loggedOut = false;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path === '/api/health/database') return route.fulfill({ json: { status: 'ok' } });
    if (path === '/api/dashboard') return route.fulfill({ json: { products: '15', stock: [], activity: [] } });
    if (path === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    if (path !== '/api/session') throw new Error('Unexpected API request ' + path);
    if (method === 'POST') { signedIn = true; return route.fulfill({ json: user }); }
    if (method === 'DELETE') { signedIn = false; loggedOut = true; return route.fulfill({ status: 204 }); }
    return signedIn ? route.fulfill({ json: user }) : route.fulfill({ status: 401, json: { error: 'Sign in to continue.' } });
  });

  await page.goto(new URL('/', server).href);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Username').fill(user.username);
  await page.getByLabel('Password').fill('browser-test-only');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  const profile = page.getByRole('button', { name: /^Account menu for Test Administrator/ });
  await expect(profile).toContainText('TA');
  await page.reload();
  await profile.click();
  await page.getByRole('region', { name: 'Account menu' }).getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
  await expect(page.getByText('Test Administrator', { exact: true }).last()).toBeVisible();
  await profile.click();
  await page.evaluate(axe.source);
  expect(await page.evaluate(async () => (await window.axe.run()).violations.map(item => item.id))).toEqual([]);
  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(loggedOut).toBe(true);
});
