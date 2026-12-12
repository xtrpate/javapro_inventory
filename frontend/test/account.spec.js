import { expect, test } from '@playwright/test';
import axe from 'axe-core';

const server = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!server, 'Requires a running integrated frontend. Account API responses are mocked.');

test('the account workspace uses server identity and preserves account routes while inventory is gated', async ({ page }) => {
  const user = { id: 7, username: 'test-admin', role: 'admin', name: 'Test Administrator', profileImage: null, inventoryAvailable: false };
  let signedIn = false;
  let logoutRequests = 0;
  let finishLogout;
  const logoutResponse = new Promise(resolve => { finishLogout = resolve; });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path === '/api/health/database') return route.fulfill({ json: { status: 'ok' } });
    if (path === '/api/dashboard') return route.fulfill({ json: { products: 0, distribution: { healthy: 0, low: 0, out: 0, notInitialized: 0 },
      totalValue: '0', missingCosts: 0, averages: [], stockHealth: null, availableRemnants: 0, returnedProducts: 0,
      categories: [], recentMovements: [] } });
    if (path === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    if (path !== '/api/session') throw new Error('Unexpected API request ' + path);
    if (method === 'POST') { signedIn = true; return route.fulfill({ json: user }); }
    if (method === 'DELETE') {
      logoutRequests++;
      if (logoutRequests === 1) return route.fulfill({ status: 503, json: { error: 'Could not end your session.' } });
      await logoutResponse;
      signedIn = false;
      return route.fulfill({ status: 204 });
    }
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
  const logout = page.getByRole('region', { name: 'Account menu' }).getByRole('button', { name: 'Log Out' });
  const dialog = page.getByRole('dialog', { name: 'Confirm Logout' });
  await page.getByLabel('New password', { exact: true }).fill('preserve-this-value');
  await logout.click();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Log Out' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(profile).toBeFocused();
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue('preserve-this-value');
  expect(logoutRequests).toBe(0);

  await profile.click();
  await logout.click();
  await dialog.getByRole('button', { name: 'Log Out' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Could not end your session.');
  await expect(page).toHaveURL(/\/settings$/);
  expect(signedIn).toBe(true);

  await dialog.getByRole('button', { name: 'Log Out' }).click();
  const pending = dialog.getByRole('button', { name: 'Logging out…' });
  await expect(pending).toBeDisabled();
  await pending.evaluate(button => button.click());
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  finishLogout();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  expect(logoutRequests).toBe(2);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(0);
});

test('account and password changes require validated confirmation', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Shared account forms are tested on desktop.');
  const actor = { id: 1, username: 'admin', name: 'Administrator', role: 'admin' };
  const records = [];
  const writes = [];
  await page.route('**/api/**', async route => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === '/api/session') return route.fulfill({ json: actor });
    if (pathname === '/api/users' && request.method() === 'GET') return route.fulfill({ json: records });
    writes.push(pathname);
    if (pathname === '/api/users') {
      const { username, displayName: name, role } = request.postDataJSON();
      records.push({ id: 2, username, name, role, active: true });
      return route.fulfill({ status: 201, json: { id: 2 } });
    }
    if (pathname === '/api/users/2') {
      records[0].active = request.postDataJSON().active;
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/account/password') return route.fulfill({ status: 204 });
    throw new Error('Unexpected API request ' + pathname);
  });
  await page.goto(new URL('/users', server).href);
  await page.getByLabel('Username').fill('new staff');
  await page.getByLabel('Temporary password').fill('test-password-123');
  const create = page.getByRole('button', { name: 'Create account', exact: true });
  await create.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Username').fill('new-staff');
  const longPassword = 'p'.repeat(129);
  await page.getByLabel('Temporary password').fill(longPassword);
  await create.click();
  await expect(page.getByLabel('Temporary password')).toHaveValue(longPassword);
  await expect(page.getByLabel('Temporary password')).toHaveAccessibleDescription('Use a password with 12 to 128 characters.');
  await page.getByLabel('Temporary password').fill('test-password-123');
  await create.click();
  const account = page.getByRole('dialog', { name: 'Add Account' });
  await account.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Username')).toHaveValue('new-staff');
  expect(writes).toEqual([]);
  await create.click();
  await account.getByRole('button', { name: 'Create Account' }).click();
  await expect(page.getByRole('row', { name: /new-staff/ })).toBeVisible();
  await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
  await page.getByRole('dialog', { name: 'Deactivate Account' }).getByRole('button', { name: 'Deactivate', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reactivate', exact: true })).toBeVisible();

  await page.goto(new URL('/settings', server).href);
  await page.getByLabel('Current password').fill('current-test-password');
  await page.getByLabel('New password', { exact: true }).fill('new-test-password');
  await page.getByLabel('Confirm new password').fill('mismatched-password');
  const update = page.getByRole('button', { name: 'Update password', exact: true });
  await update.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Confirm new password').fill('new-test-password');
  await update.click();
  const password = page.getByRole('dialog', { name: 'Change Password' });
  await expect(password).not.toContainText('new-test-password');
  await password.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue('new-test-password');
  expect(writes).toEqual(['/api/users', '/api/users/2']);
  await update.click();
  await password.getByRole('button', { name: 'Update Password' }).click();
  await expect(page.getByRole('status')).toHaveText('Password updated. Other sessions have been signed out.');
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue('');
  expect(writes).toEqual(['/api/users', '/api/users/2', '/api/account/password']);
});
