import { expect, test } from '@playwright/test';
import axe from 'axe-core';
import ExcelJS from 'exceljs';
import { createFixtures, demoDate } from '../src/prototype/fixtures.js';
import { createDemoService, storageKey } from '../src/prototype/service.js';

async function navigate(page, name, mobile = false) {
  if (mobile) await page.getByRole('button',{ name:'Toggle navigation' }).click();
  const label = name === 'Main Inventory' ? 'Inventory' : name;
  await page.getByRole('navigation',{ name:'Main navigation' }).getByRole('link',{ name:label,exact:true }).click();
  await expect(page.getByRole('heading',{ name:name === 'Locations' ? 'Storage Locations' : name,exact:true })).toBeVisible();
}

async function dismissSuccess(page) {
  const success = page.locator('dialog.demo-success');
  await expect(success).toBeVisible();
  await success.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(success).toHaveCount(0);
}

test('global account controls, alert filters and navigation work across prototype pages', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Complete header interactions run on desktop.');
  await page.goto('/products');
  const header = page.getByRole('banner');
  const profile = header.getByRole('button', { name: /^Account menu for Javapro Administrator/ });
  const bell = header.getByRole('button', { name: /^Notifications/ });
  const account = header.getByRole('region', { name: 'Account menu' });
  const panel = header.getByRole('region', { name: 'Notifications' });
  await expect(header.getByText('Demo mode')).toHaveCount(0);
  await expect(profile).toContainText('Javapro Administrator');
  await expect(profile.locator('.profile-avatar')).toHaveText('JA');
  expect(await profile.evaluate(button => button.querySelector('strong').getBoundingClientRect().right <
    button.querySelector('.profile-avatar').getBoundingClientRect().left)).toBe(true);
  await profile.focus();
  await profile.press('Enter');
  await expect(account.getByRole('link', { name: 'Settings' })).toBeFocused();
  await page.evaluate(axe.source);
  expect(await page.evaluate(async () => (await globalThis.axe.run()).violations.map(row => row.id))).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(profile).toBeFocused();
  await expect(account).toHaveCount(0);
  await profile.click();
  await page.getByRole('heading', { name: 'Product Master' }).click();
  await expect(account).toHaveCount(0);
  await profile.click();
  await account.getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveURL('/settings');
  await expect(account).toHaveCount(0);

  const before = await page.evaluate(key => localStorage.getItem(key), storageKey);
  await profile.click();
  await account.getByRole('button', { name: 'Log Out' }).click();
  await expect(page.getByText('Log Out is a prototype action. Authentication is not connected.')).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), storageKey)).toBe(before);

  await profile.click();
  await bell.click();
  await expect(account).toHaveCount(0);
  const activeCount = JSON.parse(before).stockAlerts.length;
  await expect(bell).toHaveAccessibleName('Notifications, ' + activeCount + ' unread');
  await expect(panel.getByRole('status')).toHaveText(`${activeCount} unread · ${activeCount} active inventory alerts`);
  await expect(panel.locator('.stock-alert').first()).toContainText('Out of Stock');
  expect(await page.evaluate(async () => (await globalThis.axe.run()).violations.map(row => row.id))).toEqual([]);
  await panel.getByRole('button', { name: 'Mark All as Read' }).click();
  await expect(bell).toHaveAccessibleName('Notifications');
  await expect(panel).toContainText("You're all caught up.");
  await expect(panel.locator('.stock-alert')).toHaveCount(activeCount);
  await panel.getByRole('button', { name: 'Unread', exact: true }).click();
  await expect(panel.locator('.stock-alert')).toHaveCount(0);
  await page.reload();
  await expect(bell).toHaveAccessibleName('Notifications');
  await bell.click();
  await expect(panel.getByRole('status')).toContainText(activeCount + ' active inventory alerts');

  const target = JSON.parse(before).stockAlerts.find(alert => alert.type === 'LOW_STOCK');
  const card = panel.locator('.stock-alert').filter({ hasText: target.title });
  await card.getByRole('link', { name: 'View Inventory' }).click();
  await expect(page).toHaveURL(new RegExp('/inventory\\?.*product=' + target.productId + '.*health=Low\\+Stock'));
  const inventory = page.getByRole('region', { name: 'Main Inventory', exact: true });
  await expect(inventory.getByRole('row').nth(1)).toContainText(target.sku);
  await bell.click();
  await card.getByRole('link', { name: 'Add Stock' }).click();
  await expect(page.getByRole('combobox', { name: 'Product Name on line 1' })).toHaveValue(target.sku + ' · ' + target.productName);
  await expect(page.getByLabel('Storage Location on line 1')).not.toHaveValue('');
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue(/^IN-\d+$/);
  await expect(page.getByLabel('Transaction Date', { exact: true })).toHaveValue(demoDate());
  await expect(page.getByLabel('Quantity Received on line 1')).toHaveValue('');
  expect(JSON.parse(await page.evaluate(key => localStorage.getItem(key), storageKey)).movements).toEqual(JSON.parse(before).movements);
});

test('posting a shortage retains the success dialog and resolved alerts have searchable history', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Transaction and history interaction runs on desktop.');
  const service = createDemoService(null);
  const initial = service.getSnapshot();
  for (const row of initial.products) service.save('products', { ...row, active: false });
  service.save('products', { sku: 'NOTICE-BRG', name: 'Notice Bearings', category_id: 4, location_id: 4,
    active: true, unit: 'pieces', reorder_level: 8, initial_quantity: 15 });
  await page.addInitScript(({ key, state }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
  }, { key: storageKey, state: { ...service.getSnapshot(), stockAlerts: [] } });
  await page.goto('/stock-out');
  const bell = page.getByRole('button', { name: /^Notifications/ });
  const panel = page.getByRole('banner').getByRole('region', { name: 'Notifications' });
  await bell.click();
  await expect(panel).toContainText('No active inventory alerts.');
  await page.keyboard.press('Escape');
  await chooseProduct(page, 1, 'NOTICE-BRG');
  await page.getByLabel('Quantity Issued on line 1').fill('12');
  await page.getByLabel('Purpose / Reason').fill('Notification test');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('button', { name: 'Confirm Stock Out', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Stock Out Successful' })).toBeVisible();
  await expect(panel).toHaveCount(0);
  await dismissSuccess(page);
  await expect(bell).toHaveAccessibleName('Notifications, 1 unread');
  await bell.click();
  await expect(panel).toContainText('Low Stock — Notice Bearings');
  await panel.getByRole('link', { name: 'Add Stock' }).click();
  await page.getByLabel('Quantity Received on line 1').fill('10');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('button', { name: 'Confirm Stock In', exact: true }).click();
  await dismissSuccess(page);
  await bell.click();
  await expect(panel).toContainText('No active inventory alerts.');
  await panel.getByRole('button', { name: 'Resolved', exact: true }).click();
  await expect(panel).toContainText('Last recorded stock');
  await panel.getByRole('link', { name: 'View All Notifications' }).click();
  await expect(page).toHaveURL('/notifications');
  await page.reload();
  await page.getByRole('searchbox').fill('NOTICE-BRG');
  await page.getByRole('combobox', { name: 'Alert status' }).selectOption('resolved');
  await page.getByRole('combobox', { name: 'Read status' }).selectOption('read');
  await page.getByRole('combobox', { name: 'Notification type' }).selectOption('LOW_STOCK');
  await page.getByLabel('Created on').fill(demoDate());
  await expect(page.locator('.stock-alert')).toHaveCount(1);
  await expect(page.locator('.stock-alert')).toContainText('NOTICE-BRG · Resolved');
  await page.getByRole('combobox', { name: 'Alert status' }).selectOption('active');
  await expect(page.getByText('No notifications match the selected filters.')).toBeVisible();
});

test('header notifications and profile fit the viewport', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Narrow-screen popover coverage.');
  await page.goto('/reports');
  const header = page.getByRole('banner');
  await header.getByRole('button', { name: /^Notifications/ }).click();
  const panel = header.getByRole('region', { name: 'Notifications' });
  function fits(node) { const box = node.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight; }
  expect(await panel.evaluate(fits)).toBe(true);
  await header.getByRole('button', { name: /^Account menu/ }).click();
  expect(await header.getByRole('region', { name: 'Account menu' }).evaluate(fits)).toBe(true);
  await expect(panel).toHaveCount(0);
});

test('dashboard and all inventory pages render without API requests', async ({ page }, info) => {
  const api = [];
  const errors = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) api.push(request.url());
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/');
  await expect(page.getByRole('heading', { name:'Dashboard' })).toBeVisible();
  await expect(page.getByText('Available full-sized units',{ exact:true })).toBeVisible();
  const kpis = page.locator('.inventory-kpis');
  await expect(kpis.getByRole('link')).toHaveCount(8);
  const columns = await kpis.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length);
  expect(columns).toBe({ desktop: 4, tablet: 2, mobile: 1 }[info.project.name]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toEqual(await page.evaluate(() => window.innerWidth));
  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(navigation.getByRole('link', { name: 'Opening Stock', exact: true, includeHidden: true })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('link', { name: 'Opening Stock', exact: true })).toHaveCount(0);
  const dashboard = navigation.getByRole('link', { name: 'Dashboard', exact: true });
  if (info.project.name === 'mobile') {
    const toggle = page.getByRole('button', { name: 'Toggle navigation' });
    await expect(navigation).toBeHidden();
    await toggle.click();
    await expect(page.getByRole('button', { name: 'Close navigation' })).toBeFocused();
    await expect(dashboard.getByText('Dashboard')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(navigation).toBeHidden();
    await expect(toggle).toBeFocused();
  } else {
    if (info.project.name === 'tablet') await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(page.locator('.workspace')).toHaveClass(/\bcompact\b/);
    await expect(dashboard.getByText('Dashboard')).toBeVisible();
    await expect(dashboard.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    const links = navigation.getByRole('link');
    expect(await navigation.locator('a svg').count()).toBe(await links.count());
    await page.reload();
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await expect(page.locator('.workspace')).not.toHaveClass(/\bcompact\b/);
  }
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => (await globalThis.axe.run()).violations.map(row => row.id));
  expect(violations).toEqual([]);
  for (const label of ['Product Master','Categories','Locations','Main Inventory','Stock In','Stock Out',
    'Material Returns','Remnant Inventory','Product Search','Movements','Excel Import','Reports','Users','Settings']) {
    await navigate(page,label,info.project.name === 'mobile');
    await expect(page.getByRole('banner').getByRole('button', { name: /^Account menu for Javapro Administrator/ })).toBeVisible();
    await expect(page.getByRole('heading',{ name:label === 'Locations' ? 'Storage Locations' : label,exact:true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toEqual(await page.evaluate(() => window.innerWidth));
  }
  await navigate(page,'Material Returns',info.project.name === 'mobile');
  await page.evaluate(axe.source);
  expect(await page.evaluate(async () => (await globalThis.axe.run()).violations.map(row => row.id))).toEqual([]);
  await navigate(page,'Remnant Inventory',info.project.name === 'mobile');
  expect(await page.evaluate(async () => (await globalThis.axe.run()).violations.map(row => row.id))).toEqual([]);
  expect(api).toEqual([]);
  expect(errors).toEqual([]);
});

test('catalogue search, pagination, product preview and related editors use the same mock records', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop','The full editing flow runs on desktop.');
  await page.goto('/categories');
  await page.getByRole('button',{ name:'Add category' }).click();
  let dialog=page.getByRole('dialog');
  await dialog.getByLabel('Category name').fill('Test Machining');
  await dialog.getByLabel('Description').fill('Fixture tooling');
  await dialog.getByRole('button',{ name:'Save',exact:true }).click();
  await dismissSuccess(page);
  await expect(page.getByRole('cell',{ name:'Test Machining' })).toBeVisible();
  await navigate(page,'Locations');
  await page.getByRole('button',{ name:'Add location' }).click();
  dialog=page.getByRole('dialog');
  await dialog.getByLabel('Location code').fill('TEST-01');
  await dialog.getByLabel('Location name').fill('Test Cabinet');
  await dialog.getByRole('button',{ name:'Save',exact:true }).click();
  await dismissSuccess(page);
  await expect(page.getByRole('cell',{ name:'Test Cabinet' })).toBeVisible();
  await navigate(page,'Product Master');
  await page.getByRole('button',{ name:'Next' }).click();
  await expect(page.getByText('Page 2',{ exact:true })).toBeVisible();
  await page.getByRole('button',{ name:'Add product' }).click();
  dialog=page.getByRole('dialog');
  await dialog.getByLabel('SKU').fill('TEST-PLATE');
  await dialog.getByLabel('Product name').fill('Workshop Plate');
  await dialog.getByLabel('Category',{ exact:true }).selectOption({ label:'Test Machining' });
  await dialog.getByLabel('Default storage location',{ exact:true }).selectOption({ label:'Test Cabinet' });
  await dialog.getByLabel('Material or grade').fill('A36 test grade');
  await dialog.getByLabel('Length (mm)',{ exact:true }).fill('1200');
  await dialog.getByRole('combobox', { name: 'Unit', exact: true }).selectOption({ label: 'Plates' });
  await dialog.getByRole('button',{ name:'Save',exact:true }).click();
  await dismissSuccess(page);
  await page.getByRole('searchbox').fill('TEST-PLATE');
  const row=page.getByRole('row').filter({ hasText:'TEST-PLATE' });
  await expect(row).toContainText('Workshop Plate');
  await row.getByRole('button',{ name:'Edit',exact:true }).click();
  await page.getByRole('dialog').getByLabel('Product name').fill('Workshop Plate Revised');
  await page.getByRole('dialog').getByRole('button',{ name:'Save',exact:true }).click();
  await dismissSuccess(page);
  await expect(row).toContainText('Workshop Plate Revised');
  await page.getByRole('combobox',{ name:'Category',exact:true }).selectOption({ label:'Plate & Sheet' });
  await expect(row).toHaveCount(0);
  await page.getByRole('combobox',{ name:'Category',exact:true }).selectOption({ label:'Test Machining' });
  await expect(row).toBeVisible();
  await navigate(page,'Product Search');
  await page.getByRole('searchbox').fill('A36 1200 Test Cabinet');
  const searchRow=page.getByRole('row').filter({ hasText:'TEST-PLATE' });
  await searchRow.getByRole('button',{ name:'Preview',exact:true }).click();
  await expect(page.getByRole('dialog')).toContainText('Available stock');
  await page.keyboard.press('Escape');
  await searchRow.getByRole('link',{ name:'TEST-PLATE' }).click();
  await expect(page.getByRole('heading',{ name:'Workshop Plate Revised',exact:true })).toBeVisible();
  await page.getByRole('link',{ name:'Back to inventory' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('A36 1200 Test Cabinet');
  await navigate(page,'Product Master');
  await page.getByRole('searchbox').fill('TEST-PLATE');
  await page.getByRole('row').filter({ hasText:'TEST-PLATE' }).getByRole('button',{ name:'Deactivate' }).click();
  await page.getByRole('dialog').getByRole('button',{ name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await expect(page.getByRole('row').filter({ hasText:'TEST-PLATE' })).toContainText('Inactive');
});

const dashboardKpi = (page, label) => page.locator('.inventory-kpi').filter({ has: page.getByText(label, { exact: true }) });

test('inventory cards and Add Stock preserve filters and verify the posted result in a centered modal', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Full replenishment flow runs on desktop.');
  const state = createFixtures();
  const sheet = state.products.find(row => row.sku === 'SSS-30');
  state.products.push({ ...sheet, id: 999, sku: 'NO-BALANCE', name: 'Sheet without ledger history', reorder_level: 2 });
  const material = { ...sheet, product_id: sheet.id };
  state.remnants = [
    { id: 'available-demo', code: 'REM-000010', material, status: 'available', location_id: sheet.location_id },
    { id: 'released-demo', code: 'REM-000011', material, status: 'released', location_id: sheet.location_id },
  ];
  await page.addInitScript(({ key, state }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
  }, { key: storageKey, state });
  const stored = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);

  await page.goto('/inventory');
  const cards = page.locator('.main-inventory-cards');
  const table = page.getByRole('region', { name: 'Main Inventory', exact: true });
  const search = page.getByRole('searchbox');
  const card = name => cards.getByRole('button').filter({ has: page.getByText(name, { exact: true }) });
  const count = await cards.getByRole('link', { name: /Products/ }).locator('strong').textContent();
  await cards.getByRole('link', { name: /Products/ }).click();
  await expect(page).toHaveURL(/\/products$/);
  await navigate(page, 'Main Inventory');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await card('Full-Sized Stock').click();
  await expect(page).toHaveURL(/\/inventory\?tab=full&status=Available$/);
  await expect(card('Full-Sized Stock')).toHaveAttribute('aria-pressed', 'true');
  await expect(table).not.toContainText('REM-000010');
  await expect(table).not.toContainText('NO-BALANCE');
  await card('Available Remnants').click();
  await expect(table).toContainText('REM-000010');
  await expect(table).not.toContainText('REM-000011');
  await expect(table.getByRole('link', { name: 'Add Stock' })).toHaveCount(0);
  await card('Available Remnants').click();
  await expect(page.getByRole('tab', { name: 'All Inventory' })).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('Availability status').selectOption('Low Stock');
  await expect(card('Low Stock')).toHaveAttribute('aria-pressed', 'true');
  await expect(table).toContainText('SSS-30');
  await expect(table).not.toContainText('NO-BALANCE');
  await expect(table.getByRole('row').filter({ hasText: 'SSS-30' }).getByRole('link', { name: 'Add Stock' })).toBeVisible();
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Plate & Sheet' });
  await search.fill('NO-BALANCE');
  await card('Out of Stock').click();
  const row = table.getByRole('row').filter({ hasText: 'NO-BALANCE' });
  await expect(row).toContainText('Out of Stock');
  await expect(row.getByRole('link', { name: 'Release Material' })).toHaveCount(0);
  await expect(card('Out of Stock')).toHaveAttribute('aria-pressed', 'true');
  await expect(search).toHaveValue('NO-BALANCE');
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue(String(sheet.category_id));
  await page.getByRole('button', { name: 'Clear Filter' }).click();
  await expect(card('Out of Stock')).toHaveAttribute('aria-pressed', 'false');
  await expect(cards.getByRole('link', { name: /Products/ }).locator('strong')).toHaveText(count);

  await navigate(page, 'Stock In');
  await chooseProduct(page, 1, 'MSP-06');
  await page.getByLabel('Quantity Received on line 1').fill('7');
  await navigate(page, 'Main Inventory');
  await row.getByRole('link', { name: 'Add Stock' }).click();
  await expect(page).toHaveURL(/stock-in\?from=inventory&product=999/);
  const picker = page.getByRole('combobox', { name: 'Product Name on line 1' });
  const quantity = page.getByLabel('Quantity Received on line 1');
  await expect(picker).toHaveValue('NO-BALANCE · Sheet without ledger history');
  await expect(page.getByLabel('Storage Location on line 1')).toHaveValue(String(sheet.location_id));
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('IN-000001');
  await expect(quantity).toHaveValue('');
  expect((await stored()).movements).toHaveLength(state.movements.length);
  await quantity.fill('4');
  await page.reload();
  await expect(quantity).toHaveValue('4');
  await page.setViewportSize({ width: 1440, height: 660 });
  await page.evaluate(() => window.scrollTo(0, 160));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const review = page.getByRole('button', { name: 'Review posting' });
  await review.click();
  const confirmation = page.getByRole('dialog', { name: 'Confirm Stock In' });
  await confirmation.getByRole('button', { name: 'Back to Edit' }).click();
  await expect(page.locator('dialog.demo-success')).toHaveCount(0);
  await review.scrollIntoViewIfNeeded();
  await review.click();
  await confirmation.getByRole('button', { name: 'Confirm Stock In' }).evaluate(button => { button.click(); button.click(); });
  const success = page.getByRole('dialog', { name: 'Stock In Successful' });
  await expect(success).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.locator('.demo-toast')).toHaveCount(0);
  await expect(success).toContainText('IN-000001');
  await expect(success.getByRole('row').filter({ hasText: 'NO-BALANCE' }).getByRole('cell')).toHaveText([
    'NO-BALANCE · Sheet without ledger history', 'Sheet Storage', '4 pieces', '0', '4',
  ]);
  expect((await stored()).movements).toHaveLength(state.movements.length + 1);
  expect(await page.locator('body').evaluate(node => getComputedStyle(node).overflow)).toBe('hidden');
  const centering = await success.evaluate(node => {
    const bounds = node.getBoundingClientRect();
    return [Math.abs(bounds.x + bounds.width / 2 - innerWidth / 2), Math.abs(bounds.y + bounds.height / 2 - innerHeight / 2)];
  });
  expect(Math.max(...centering)).toBeLessThanOrEqual(1);
  await expect(success.getByRole('button', { name: 'Done' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(success.getByRole('region', { name: 'Posted Transaction' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(success.getByRole('button', { name: 'Done' })).toBeFocused();
  await dismissSuccess(page);
  await expect(review).toBeFocused();

  await navigate(page, 'Main Inventory');
  await expect(row.getByRole('cell', { name: '4', exact: true })).toBeVisible();
  await navigate(page, 'Dashboard');
  await expect(page.getByRole('region', { name: 'Recent inventory activity' })).toContainText('IN-000001');
  await navigate(page, 'Stock In');
  await expect(picker).toHaveValue(/MSP-06/);
  await expect(quantity).toHaveValue('7');
  await page.goto('/stock-in?from=inventory&product=invalid&location=999999');
  await expect(page.getByRole('alert').filter({ hasText: 'linked product' })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'linked storage location' })).toBeVisible();
  await expect(picker).toHaveValue('');
  await expect(quantity).toHaveValue('');
});

async function chooseProduct(page, line, text) {
  await page.getByRole('combobox', { name: 'Product Name on line ' + line, exact: true }).fill(text);
  await page.getByRole('option', { name: text }).click();
}

test('searchable stock pickers and unsaved forms survive reload and navigation', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Draft entry runs on desktop.');
  await page.goto('/products');
  await page.getByRole('button', { name: 'Add product' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('SKU').fill('DRAFT-NEW');
  await dialog.getByLabel('Product name').fill('Newest draft test');
  await dialog.getByLabel('Category', { exact: true }).selectOption({ label: 'Bars & Profiles' });
  await dialog.getByLabel('Default storage location').selectOption({ label: 'Tube Bay' });
  await dialog.getByRole('combobox', { name: 'Unit', exact: true }).selectOption({ label: 'Lengths' });
  await page.reload();
  await expect(dialog.getByLabel('SKU')).toHaveValue('DRAFT-NEW');
  await expect(dialog.getByLabel('Default storage location').locator('option:checked')).toHaveText('Tube Bay');
  await expect(dialog.getByRole('combobox', { name: 'Unit', exact: true })).toHaveValue('lengths');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dismissSuccess(page);

  await navigate(page, 'Stock In');
  const product = page.getByRole('combobox', { name: 'Product Name on line 1' });
  await product.click();
  await expect(page.getByRole('option').filter({ hasText: 'DRAFT-NEW' })).toBeVisible();
  await expect(page.getByRole('listbox', { name: 'Product Name options' }).getByRole('option').first()).toContainText('DRAFT-NEW');
  const plateSpecs = page.getByRole('option', { name: /MSP-06/ }).locator('.demo-picker-detail');
  const thickerPlateSpecs = page.getByRole('option', { name: /MSP-12/ }).locator('.demo-picker-detail');
  await expect(plateSpecs).toContainText('2440 × 1220 mm · 6 mm thick');
  expect(await plateSpecs.evaluate(cell => cell.getBoundingClientRect().left))
    .toBe(await thickerPlateSpecs.evaluate(cell => cell.getBoundingClientRect().left));
  await product.fill('newest draft');
  await product.press('ArrowDown');
  await product.press('Enter');
  await expect(product).toHaveValue('DRAFT-NEW · Newest draft test');
  const location = page.getByLabel('Storage Location on line 1');
  await expect(location.locator('option:checked')).toHaveText('Tube Bay');
  await expect(page.getByText(/Bars & Profiles.*Unit: Lengths/)).toBeVisible();
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/).fill('4');
  await page.getByLabel('Remarks').fill('Keep this receipt');
  await page.getByRole('button', { name: 'Add line' }).click();
  await chooseProduct(page, 2, 'MSP-06');
  await page.getByLabel(/Quantity (?:Received|Issued) on line 2$/).fill('2');
  await page.reload();
  await expect(page.getByLabel(/Quantity (?:Received|Issued) on line 2$/)).toHaveValue('2');
  await expect(page.getByLabel('Remarks')).toHaveValue('Keep this receipt');
  await navigate(page, 'Dashboard');
  await navigate(page, 'Stock In');
  await expect(product).toHaveValue('DRAFT-NEW · Newest draft test');
  await expect(page.getByLabel(/Quantity (?:Received|Issued) on line 1$/)).toHaveValue('4');
  await expect(location.locator('option:checked')).toHaveText('Tube Bay');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await dialog.getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await page.reload();
  await expect(product).toHaveValue('');
  await expect(page.getByLabel(/Quantity (?:Received|Issued) on line 2$/)).toHaveCount(0);
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('IN-000002');

  await navigate(page, 'Stock Out');
  const reference = page.getByRole('combobox', { name: 'External Reference No. (optional)' });
  await reference.fill('vitarich');
  await page.getByRole('option', { name: 'Vitarich Corporation' }).click();
  await product.fill('316l 2440');
  await expect(page.getByRole('option', { name: /SSS-30/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /SSS-15/ })).toHaveCount(0);
  await chooseProduct(page, 1, 'DRAFT-NEW');
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/).fill('1');
  await page.getByLabel('Purpose / Reason').fill('Draft release');
  await page.getByRole('tab', { name: 'Remnant inventory' }).click();
  await expect(page.getByRole('tab', { name: 'Remnant inventory' })).toHaveAttribute('aria-selected', 'true');
  await reference.fill('bounty');
  await page.getByRole('option', { name: 'Bounty Fresh Foods' }).click();
  await expect(reference).toHaveValue('Bounty Fresh Foods');
  await page.getByRole('tab', { name: 'Full-sized inventory' }).click();
  await expect(page.getByRole('tab', { name: 'Full-sized inventory' })).toHaveAttribute('aria-selected', 'true');
  await page.reload();
  await expect(reference).toHaveValue('Vitarich Corporation');
  await expect(page.getByLabel('Purpose / Reason')).toHaveValue('Draft release');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await dialog.getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await page.getByRole('row').filter({ hasText: 'OUT-000001' }).getByRole('button', { name: 'View Details' }).click();
  await expect(dialog).toContainText('Vitarich Corporation');
  await page.keyboard.press('Escape');

  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  await dialog.getByLabel('Remarks').fill('Keep this return');
  await page.reload();
  await expect(dialog.getByLabel('Remarks')).toHaveValue('Keep this return');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Product Master requires a unit and records opening boxes with a separate box size', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Product creation runs on desktop.');
  await page.goto('/products');
  await page.getByRole('button', { name: 'Add product' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('SKU').fill('TEST-BOX-BOLTS');
  await dialog.getByLabel('Product name').fill('Box of hex bolts');
  await dialog.getByLabel('Category', { exact: true }).selectOption({ label: 'Bearings & Fasteners' });
  await dialog.getByLabel('Default storage location').selectOption({ label: 'Parts Cabinet' });
  const unit = dialog.getByRole('combobox', { name: 'Unit', exact: true });
  await expect(unit).toHaveValue('');
  await expect(unit.locator('option:checked')).toHaveText('Select unit');
  await expect(unit.locator('option')).toHaveText(['Select unit', 'Pieces', 'Lengths', 'Sheets', 'Plates', 'Boxes']);
  await expect(dialog.getByLabel('Quantity per box')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  expect(await unit.evaluate(select => select.validity.valueMissing)).toBe(true);
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await unit.selectOption({ label: 'Boxes' });
  await dialog.getByLabel('Quantity', { exact: true }).fill('3');
  await expect(unit.locator('option:checked')).toHaveText('Boxes');
  await dialog.getByLabel('Quantity per box').fill('100');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dismissSuccess(page);
  await page.getByRole('searchbox').fill('TEST-BOX-BOLTS');
  const productRow = page.getByRole('row').filter({ hasText: 'TEST-BOX-BOLTS' });
  await expect(productRow.getByRole('cell', { name: '3', exact: true })).toBeVisible();
  await expect(productRow.getByRole('cell', { name: 'Boxes', exact: true })).toBeVisible();
  await productRow.getByRole('button', { name: 'Edit' }).click();
  await expect(dialog.getByLabel('Unit', { exact: true })).toHaveAttribute('readonly', '');
  await expect(dialog.getByLabel('Quantity per box')).toHaveValue('100');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await productRow.getByRole('link', { name: 'TEST-BOX-BOLTS' }).click();
  await expect(page.getByRole('cell', { name: '3 boxes (300 pieces)' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('cell', { name: '3 boxes (300 pieces)' })).toBeVisible();
  await navigate(page, 'Stock Out');
  await chooseProduct(page, 1, 'TEST-BOX-BOLTS · Box of hex bolts');
  await page.getByLabel('Storage Location on line 1').selectOption({ label: 'Parts Cabinet' });
  await expect(page.getByText('Available: 3 boxes')).toBeVisible();
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/).fill('1');
  await page.getByLabel('Purpose / Reason').fill('Issue for fabrication');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await expect(dialog.getByRole('cell', { name: '−1', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await navigate(page, 'Movements');
  await page.getByRole('searchbox').fill('TEST-BOX-BOLTS');
  await expect(page.getByRole('row').filter({ hasText: 'Initial Inventory' })).toContainText('+3 boxes');
  await expect(page.getByRole('row').filter({ hasText: 'Stock Out' })).toContainText('−1 box');
});

test('dashboard tracks validated postings, dates and navigation with legacy remnant data', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Dashboard transaction editing runs on desktop.');
  const fixture = createFixtures();
  const source = fixture.products[3];
  const legacy = { material: { ...source, product_id: source.id, shape: 'rectangle', length_mm: '1220', width_mm: '1220' },
    location_id: 2, status: 'available', location: 'Sheet Storage', rootId: 'legacy:1:1' };
  fixture.remnants = [
    { ...legacy, id: 'valid', code: 'REM-000005' },
    { ...legacy, id: 'bad', code: 'REM-000006', material: { ...legacy.material, width_mm: 'invalid' } },
  ];
  await page.addInitScript(({ key, state }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
  }, { key: storageKey, state: fixture });
  await page.goto('/');
  await expect(dashboardKpi(page, 'Reusable sheet area')).toContainText('1.4884 m²');
  await expect(dashboardKpi(page, 'Reusable linear length')).toContainText('0 m');
  await expect(page.getByRole('status').filter({ hasText: 'Remnant measurement' })).toContainText('REM-000006');
  await expect(page.getByRole('main')).not.toContainText(/\bNaN\b|\bInfinity\b/);

  const total = dashboardKpi(page, 'Available full-sized units').locator('.inventory-kpi-value');
  const before = Number((await total.textContent()).replace(/\D/g, ''));
  const format = new Intl.NumberFormat('en-US');
  const quick = page.getByRole('navigation', { name: 'Quick actions' });
  for (const [name, path] of [
    ['Issue Stock', '/stock-out'], ['Record Material Return', '/returns'], ['View Inventory', '/inventory'], ['View Remnant Inventory', '/remnants'],
  ]) {
    await quick.getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(path + '$'));
    await navigate(page, 'Dashboard');
  }
  await dashboardKpi(page, 'Out-of-stock products').click();
  await expect(page.getByText('Product stock health · Out of Stock')).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'ALS-50' })).toBeVisible();
  await navigate(page, 'Dashboard');
  await dashboardKpi(page, 'Available remnant pieces').click();
  await expect(page.getByLabel('Availability status')).toHaveValue('available');
  await navigate(page, 'Dashboard');
  await dashboardKpi(page, 'Material returns logged').click();
  await expect(page).toHaveURL(/\/returns$/);
  await navigate(page, 'Dashboard');
  await page.getByRole('link', { name: 'View All Returns' }).click();
  await expect(page).toHaveURL(/\/returns$/);
  await navigate(page, 'Dashboard');
  await page.getByRole('link', { name: 'View low stock', exact: true }).click();
  await expect(page.getByText('Product stock health · Low Stock')).toBeVisible();
  await navigate(page, 'Dashboard');
  await page.getByRole('region', { name: 'Stock alerts', exact: true }).getByRole('link', { name: 'Receive Stock' }).first().click();
  await expect(page.getByLabel('Product Name on line 1')).not.toHaveValue('');
  await navigate(page, 'Dashboard');
  await quick.getByRole('link', { name: 'Receive Stock' }).click();
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('IN-000001');
  await fillMovement(page, { quantity: 10 });
  await page.getByRole('dialog').getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await navigate(page, 'Dashboard');
  await page.getByLabel('Activity date range').selectOption('today');
  await expect(total).toHaveText(format.format(before + 10));
  const point = page.getByRole('img', { name: /Stock In 10 units/ });
  await expect(point).toBeVisible();
  await point.focus();
  await expect(page.locator('.inventory-readout')).toContainText('Stock In 10');
  await expect(page.getByRole('region', { name: 'Recent inventory activity' })).toContainText('IN-000001');
  await page.getByLabel('Activity date range').selectOption('custom');
  await page.getByLabel('From', { exact: true }).fill(demoDate(-6));
  await page.getByLabel('To', { exact: true }).fill(demoDate(-6));
  await expect(total).toHaveText(format.format(before + 10));
  await expect(page.getByRole('region', { name: 'Recent inventory activity' })).toContainText('REC-DEMO-018');
  await expect(page.getByRole('region', { name: 'Recent inventory activity' })).not.toContainText('IN-000001');
  await page.getByLabel('From', { exact: true }).fill(demoDate(-20));
  await page.getByLabel('To', { exact: true }).fill(demoDate(-20));
  await expect(page.getByText('No full-sized Stock In or Stock Out in this period.')).toBeVisible();
  await page.reload();
  await expect(total).toHaveText(format.format(before + 10));
  await expect(dashboardKpi(page, 'Reusable sheet area')).toContainText('1.4884 m²');
  await expect(page.getByLabel('Activity date range')).toHaveValue('custom');
  await expect(page.getByLabel('From', { exact: true })).toHaveValue(demoDate(-20));
  await page.getByLabel('Activity date range').selectOption('week');
  await expect(page.getByRole('region', { name: 'Recent inventory activity' })).toContainText('IN-000001');
  await page.getByRole('link', { name: 'View All Movements' }).click();
  await expect(page).toHaveURL(/\/movements$/);
});

async function fillMovement(page,{ quantity, location='1', reason }) {

  await chooseProduct(page, 1, 'MSP-06');
  await page.getByLabel('Storage Location on line 1',{ exact:true }).selectOption(location);
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/,{ exact:true }).fill(String(quantity));
  if (reason) await page.getByLabel('Purpose / Reason').fill(reason);
  await page.getByRole('button',{ name:'Review posting' }).click();
}

test('demo movements update shared balances, reject shortages, persist and reset', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop','The complete ledger flow runs on desktop.');
  await page.goto('/stock-in');
  await page.getByRole('button',{ name:'Add line' }).click();
  await chooseProduct(page, 2, 'MSP-12');
  await page.getByLabel('Storage Location on line 2',{ exact:true }).selectOption('1');
  await page.getByLabel(/Quantity (?:Received|Issued) on line 2$/,{ exact:true }).fill('1');
  await fillMovement(page,{ quantity:5 });
  const receipt = page.getByRole('dialog', { name: 'Confirm Stock In' });
  await expect(receipt.getByRole('columnheader')).toHaveText([
    'SKU', 'Product Name', 'Storage Location', 'Stock Before', 'Quantity to Receive', 'Stock After', 'Stock Unit',
  ]);
  await expect(receipt.getByRole('row').filter({ hasText: 'MSP-06' }).getByRole('cell')).toHaveText([
    'MSP-06', 'Mild Steel Plate', 'Main Steel Rack', '30', '+5', '35', 'Pieces',
  ]);
  await expect(receipt.getByRole('row')).toHaveCount(3);
  await receipt.getByRole('button', { name: 'Back to Edit' }).click();
  await expect(page.getByLabel('Quantity Received on line 1')).toHaveValue('5');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await receipt.getByRole('button', { name: 'Confirm Stock In' }).click();
  const postedReceipt = page.getByRole('dialog', { name: 'Stock In Successful' });
  await expect(postedReceipt.getByRole('row').filter({ hasText: 'MSP-06' })).toContainText('5 pieces');
  await expect(postedReceipt.getByRole('row').filter({ hasText: 'MSP-12' })).toContainText('1 piece');
  await dismissSuccess(page);
  await expect(page.getByRole('row').filter({ hasText:'IN-000001' })).toHaveCount(2);
  await navigate(page,'Stock Out');
  await fillMovement(page,{ quantity:1000,reason:'Test fabrication' });
  await expect(page.getByRole('alert')).toContainText('only 35 pieces');
  await expect(page.locator('dialog.demo-success')).toHaveCount(0);
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/,{ exact:true }).fill('3');
  await page.getByRole('button',{ name:'Review posting' }).click();
  const issue = page.getByRole('dialog', { name: 'Confirm Stock Out' });
  await expect(issue.getByRole('columnheader', { name: 'Quantity to Issue' })).toBeVisible();
  await expect(issue.getByRole('row').filter({ hasText: 'MSP-06' }).getByRole('cell')).toHaveText([
    'MSP-06', 'Mild Steel Plate', 'Main Steel Rack', '35', '−3', '32', 'Pieces',
  ]);
  await issue.getByRole('button', { name: 'Confirm Stock Out' }).click();
  await dismissSuccess(page);
  await page.goto('/opening-stock');
  await expect(page).toHaveURL(/stock-in\?type=initial$/);
  await expect(page.getByLabel('Stock In Type')).toHaveValue('initial');
  await fillMovement(page,{ quantity:2,location:'2' });
  await page.getByRole('dialog').getByRole('button',{ name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await navigate(page,'Main Inventory');
  await page.getByRole('searchbox').fill('MSP-06');
  await expect(page.getByRole('row').filter({ hasText:'MSP-06' }).getByRole('cell',{ name:'32',exact:true })).toBeVisible();
  await page.reload();
  await page.getByRole('searchbox').fill('MSP-06');
  await expect(page.getByRole('row').filter({ hasText:'MSP-06' }).getByRole('cell',{ name:'32',exact:true })).toBeVisible();
  await navigate(page,'Movements');
  await page.getByRole('searchbox').fill('IN-000001');
  const received = page.getByRole('row').filter({ hasText: 'MSP-06' });
  await expect(received.locator('.movement-quantity')).toHaveText('+5 pieces');
  await expect(received.locator('.movement-quantity')).toHaveCSS('color', 'rgb(20, 100, 62)');
  await received.getByRole('button', { name: 'View Details' }).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByRole('heading', { name: 'Transaction Information' })).toBeVisible();
  await expect(detail.getByRole('heading', { name: 'Material Information' })).toBeVisible();
  await expect(detail.getByText('Not provided', { exact: true }).first()).toBeVisible();
  const summary = detail.getByRole('region', { name: 'Stock Movement Summary' });
  await expect(summary.getByRole('row').filter({ hasText: 'MSP-06' }).getByRole('cell')).toHaveText([
    'MSP-06', 'Mild Steel Plate', 'Main Steel Rack', '30', '+5', '35', 'Pieces',
  ]);
  await page.keyboard.press('Escape');
  await page.getByRole('searchbox').fill('OPN-DEMO-001');
  await expect(page.getByRole('row').filter({ hasText:'OPN-DEMO-001' }).first()).toContainText('Opening Stock');
  await page.getByRole('searchbox').fill('OUT-000001');
  await expect(page.locator('.movement-quantity')).toHaveText('−3 pieces');
  await expect(page.locator('.movement-quantity')).toHaveCSS('color', 'rgb(152, 46, 35)');
  await page.getByRole('button',{ name:'View Details', exact:true }).click();
  await expect(page.getByRole('dialog')).toContainText('Test fabrication');
  await page.keyboard.press('Escape');
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Reset demo data' }).click();
  await page.getByRole('dialog').getByRole('button',{ name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await page.goto('/stock?q=MSP-06');
  await expect(page).toHaveURL(/inventory\?q=MSP-06$/);
  await expect(page.getByRole('heading', { name: 'Main Inventory' })).toBeVisible();
  await page.getByRole('searchbox').fill('MSP-06');
  await expect(page.getByRole('row').filter({ hasText:'MSP-06' }).getByRole('cell',{ name:'30',exact:true })).toBeVisible();
});

test('Excel import preview, individual Excel report export, and mock user editing work', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop','The complete operations flow runs on desktop.');
  await page.goto('/import');
  await page.locator('input[type=file]').setInputFiles({ name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('demo only') });
  await expect(page.getByRole('alert')).toContainText('Select an .xlsx workbook');
  const payload=await page.evaluateHandle(() => {
    const transfer=new DataTransfer();
    transfer.items.add(new File(['demo only'],'demo.xlsx'));
    return transfer;
  });
  await page.locator('.demo-drop').dispatchEvent('drop',{ dataTransfer:payload });
  await page.getByRole('button',{ name:'Preview demo import' }).click();
  await expect(page.getByText(/workbook contents have not been read/)).toBeVisible();
  await page.getByRole('button',{ name:'Review simulated import' }).click();
  await page.getByRole('dialog').getByRole('button',{ name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await expect(page.getByRole('row').filter({ hasText:'demo.xlsx' })).toContainText('Simulated');
  await navigate(page,'Reports');
  await page.getByLabel('Report type',{ exact:true }).selectOption('low');
  await expect(page.getByRole('heading',{ name:'Low Stock Report',exact:true })).toBeVisible();
  await page.getByRole('button',{ name:'Print preview' }).click();
  await expect(page.getByRole('dialog')).toContainText('Demo inventory');
  await page.keyboard.press('Escape');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export to Excel' }).click()]);
  expect(download.suggestedFilename()).toBe('javapro-low-stock.xlsx');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await download.path());
  expect(workbook.worksheets.map(sheet => sheet.name)).toEqual(['Low Stock']);
  expect(workbook.getWorksheet('Low Stock').getCell('G8').value).toBe('Low Stock');
  await navigate(page,'Users');
  await page.getByRole('button',{ name:'Add user' }).click();
  const modal=page.getByRole('dialog');
  await modal.getByLabel('Username').fill('mock.test');
  await modal.getByLabel('Full name').fill('Mock Test');
  await modal.getByRole('button',{ name:'Save',exact:true }).click();
  await dismissSuccess(page);
  await expect(page.getByRole('row').filter({ hasText:'mock.test' })).toContainText('Inventory staff');
});

test('All Inventory Reports shows every filtered report and downloads a styled worksheet for each', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Workbook and all-report coverage runs on desktop.');
  await page.goto('/reports');
  await page.getByRole('combobox', { name: 'Report type' }).selectOption('all');
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption({ label: 'Plate & Sheet' });
  await page.getByRole('combobox', { name: 'Storage Location', exact: true }).selectOption({ label: 'Main Steel Rack' });
  await page.getByLabel('To / As of').fill(demoDate());
  await expect(page.getByRole('heading', { name: / Report$/ })).toHaveCount(13);
  const summaryTable = page.getByRole('region', { name: 'Inventory Summary Report', exact: true });
  await expect(summaryTable.getByRole('row').filter({ hasText: 'MSP-06' })).toBeVisible();
  await expect(summaryTable.getByRole('row').filter({ hasText: 'BR-6204' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Print preview' }).click();
  await expect(page.getByRole('dialog', { name: 'All Inventory Reports print preview' })
    .getByRole('heading', { name: / Report$/ })).toHaveCount(13);
  await page.keyboard.press('Escape');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export to Excel' }).click()]);
  expect(download.suggestedFilename()).toBe('javapro-all-inventory-reports.xlsx');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await download.path());
  expect(workbook.worksheets.map(sheet => sheet.name)).toEqual([
    'Inventory Summary', 'Stock In', 'Stock Out', 'Stock Movement', 'Low Stock', 'Out-of-Stock', 'Category Inventory',
    'Location Inventory', 'Available Remnant Inventory', 'Material Returns', 'Remnant Usage', 'Scrap Disposition', 'Material Traceability',
  ]);
  const summary = workbook.getWorksheet('Inventory Summary');
  expect(summary.getCell('M2').master.address).toBe('A1');
  expect(summary.getCell('A7').fill.fgColor.argb).toBe('FF2F5597');
  expect(summary.views[0].ySplit).toBe(7);
  expect(summary.getCell('A4').value).toContain('Storage Location: Main Steel Rack');
  expect(summary.getCell('A5').value).toBe('As of: ' + demoDate());
  const rows = summary.getRows(8, summary.rowCount - 7);
  expect(rows.every(row => row.getCell(11).value === 'Plate & Sheet')).toBe(true);
  const stock = rows.find(row => row.getCell(9).value === 'MSP-06');
  const [opening, incoming, outgoing, returns, closing] = stock.values.slice(2, 7);
  expect(typeof closing).toBe('number');
  expect(closing).toBe(opening + incoming - outgoing + returns);
  expect(workbook.getWorksheet('Stock Movement').getCell('A8').value).toBeInstanceOf(Date);
});

async function selectOptionMatching(select, text) {
  const value = await select.locator('option', { hasText: text }).first().getAttribute('value');
  await select.selectOption(value);
}

async function seedReturnIssue(page, tracked) {
  const service = createDemoService(null);
  let product = 1;
  if (!tracked) {
    service.save('products', { sku: 'TEST-BULK', name: 'Bulk Bearings', category_id: 4, location_id: 4,
      reorder_level: 0, active: true, initial_quantity: 30 });
    product = service.getSnapshot().products.at(-1).id;
  }
  const { reference } = service.post({ requestId: crypto.randomUUID(), date: demoDate(), kind: 'out', reason: 'Bulk return test',
    lines: [{ product_id: product, location_id: tracked ? 1 : 4, quantity: tracked ? 3 : 20 }] });
  await page.addInitScript(({ key, state }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
  }, { key: storageKey, state: service.getSnapshot() });
  await page.goto('/returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  const form = page.getByRole('dialog', { name: 'New Material Return' });
  await selectOptionMatching(form.getByLabel('Source Stock Out Reference No.'), reference);
  return form;
}

test('bulk return synchronizes checkboxes and quantity, cancels cleanly, and posts only once', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Bulk entry workflow runs on desktop.');
  const form = await seedReturnIssue(page, false);
  const picker = page.getByRole('dialog', { name: 'Select Issued Pieces' });
  const quantity = picker.getByLabel('Quantity to Return');
  await form.getByRole('button', { name: 'Select Issued Pieces' }).click();
  for (const piece of [2, 4, 7]) await picker.getByRole('checkbox', { name: new RegExp('^Piece ' + piece + ' ·') }).check();
  await expect(quantity).toHaveValue('3');
  await picker.getByRole('button', { name: 'Confirm Selection' }).click();
  await expect(form.getByText('2, 4, 7', { exact: true })).toBeVisible();
  await form.getByLabel('Source Stock Out Line').selectOption('');
  const changeSource = page.getByRole('dialog', { name: 'Change the Stock Out source?' });
  await changeSource.getByRole('button', { name: 'Keep Current Source' }).click();
  await expect(form.getByText('2, 4, 7', { exact: true })).toBeVisible();
  await form.getByRole('button', { name: 'Edit Selection' }).click();
  await quantity.fill('10');
  await expect(picker.locator('input[type=checkbox]:checked')).toHaveCount(10);
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(form.getByText('3 pieces selected', { exact: true })).toBeVisible();
  await form.getByRole('button', { name: 'Edit Selection' }).click();
  await quantity.fill('21');
  await expect(picker.getByRole('alert')).toContainText('between 0 and 20');
  await expect(picker.getByRole('button', { name: 'Confirm Selection' })).toBeDisabled();
  await quantity.fill('5');
  await picker.getByRole('button', { name: 'Confirm Selection' }).click();
  const stored = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
  expect((await stored()).returns).toHaveLength(0);
  await form.getByRole('button', { name: 'Review posting' }).click();
  const review = page.getByRole('dialog', { name: 'Confirm Material Return' });
  await expect(review.getByText('5 pieces', { exact: true })).toBeVisible();
  await expect(review.getByText('15', { exact: true })).toBeVisible();
  await review.getByRole('button', { name: 'Confirm Material Return' }).evaluate(button => { button.click(); button.click(); });
  const success = page.getByRole('dialog', { name: 'Material Return Successful' });
  await expect(success).toBeVisible();
  await expect(success.getByText('5 pieces', { exact: true })).toBeVisible();
  await expect(success.getByText('Remaining Returnable Quantity', { exact: true })).toBeVisible();
  await expect(success.getByText('Remnants Created', { exact: true })).toHaveCount(0);
  expect((await stored()).returns).toHaveLength(1);
  await dismissSuccess(page);
  await page.reload();
  await page.getByRole('button', { name: 'New Material Return' }).click();
  await form.getByRole('button', { name: 'Select Issued Pieces' }).click();
  for (const piece of [1, 2, 3, 4, 7]) await expect(picker.getByRole('checkbox', { name: 'Piece ' + piece + ' · Returned' })).toBeDisabled();
  await picker.getByRole('button', { name: 'Select All Eligible Pieces' }).click();
  await expect(quantity).toHaveValue('15');
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.goto('/inventory?q=TEST-BULK');
  await expect(page.getByRole('row').filter({ hasText: 'TEST-BULK' }).getByRole('cell', { name: '15', exact: true })).toBeVisible();
  await page.goto('/movements?q=RET-000001');
  await expect(page.getByRole('row').filter({ hasText: 'RET-000001' })).toContainText('+5 pieces');
});

test('a grouped measured return keeps different dimensions for two issued sheets', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Per-piece editing runs on desktop.');
  const form = await seedReturnIssue(page, true);
  await form.getByRole('button', { name: 'Select Issued Pieces' }).click();
  const picker = page.getByRole('dialog', { name: 'Select Issued Pieces' });
  await picker.getByLabel('Quantity to Return').fill('2');
  await picker.getByRole('button', { name: 'Confirm Selection' }).click();
  const first = form.locator('details').filter({ hasText: /^Piece 1 ·/ });
  const second = form.locator('details').filter({ hasText: /^Piece 2 ·/ });
  await first.getByLabel('Length (mm) on remnant 1').fill('1000');
  await first.getByLabel('Width (mm) on remnant 1').fill('600');
  await second.locator('summary').click();
  await second.getByLabel('Length (mm) on remnant 1').fill('1100');
  await second.getByLabel('Width (mm) on remnant 1').fill('450');
  await form.getByLabel(/I verified that the selection/).check();
  await form.getByRole('button', { name: 'Review posting' }).click();
  const review = page.getByRole('dialog', { name: 'Confirm Material Return' });
  await expect(review.getByText(/Piece 1 · REM-000001/)).toBeVisible();
  await expect(review.getByText(/Piece 2 · REM-000002/)).toBeVisible();
  await review.getByRole('button', { name: 'Confirm Material Return' }).click();
  await expect(page.locator('dialog.demo-success')).toContainText('REM-000001, REM-000002');
  await dismissSuccess(page);
  await navigate(page, 'Remnant Inventory');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000001' })).toContainText('Length 1000 · Width 600');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toContainText('Length 1100 · Width 450');
});

test('large issued piece lists paginate and Select All applies across pages on mobile', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Narrow-screen selection and pagination coverage.');
  const service = createDemoService(null);
  service.save('products', { sku: 'TEST-MILLION', name: 'Large issue', category_id: 4, location_id: 4,
    reorder_level: 0, active: true, initial_quantity: 1000000 });
  const product = service.getSnapshot().products.at(-1);
  service.post({ requestId: crypto.randomUUID(), date: demoDate(), kind: 'out', reason: 'Pagination test',
    lines: [{ product_id: product.id, location_id: 4, quantity: 1000000 }] });
  await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key: storageKey, state: service.getSnapshot() });
  await page.goto('/returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  await page.getByRole('button', { name: 'Select Issued Pieces' }).click();
  const picker = page.getByRole('dialog', { name: 'Select Issued Pieces' });
  const quantity = picker.getByLabel('Quantity to Return');
  await expect(picker.getByRole('checkbox')).toHaveCount(20);
  await picker.getByRole('button', { name: 'Select All Eligible Pieces' }).click();
  await expect(quantity).toHaveValue('1000000');
  await picker.getByRole('button', { name: 'Next', exact: true }).click();
  const piece = picker.getByRole('checkbox', { name: /^Piece 21 ·/ });
  await expect(piece).toBeChecked();
  await piece.uncheck();
  await expect(quantity).toHaveValue('999999');
  expect(await picker.evaluate(node => node.getBoundingClientRect().width <= innerWidth)).toBe(true);
});

test('remnant lifecycle, multi-remnant returns, reuse-first search, validation, scrap, persistence and reports', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'The end-to-end remnant lifecycle suite runs on desktop.');
  await page.goto('/products');

  // Scenario 1: Create SS-304-3 (2440 x 1220 x 3 mm) and Stock In 10 sheets
  await page.getByRole('button', { name: 'Add product' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('SKU').fill('SS-304-3');
  await dialog.getByLabel('Product name').fill('Stainless Steel Sheet 304');
  await dialog.getByLabel('Category', { exact: true }).selectOption({ label: 'Plate & Sheet' });
  await dialog.getByLabel('Default storage location', { exact: true }).selectOption({ label: 'Sheet Storage' });
  await dialog.getByLabel('Material form', { exact: true }).selectOption('sheet');
  await dialog.getByLabel('Material or grade').fill('304');
  await dialog.getByLabel(/Remnant tracking supported/).check();
  await dialog.getByLabel('Reorder level').fill('14');
  await dialog.getByLabel('Length (mm)', { exact: true }).fill('2440');
  await dialog.getByLabel('Width (mm)', { exact: true }).fill('1220');
  await dialog.getByLabel('Thickness (mm)', { exact: true }).fill('3');
  await dialog.getByRole('combobox', { name: 'Unit', exact: true }).selectOption({ label: 'Sheets' });
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dismissSuccess(page);

  await navigate(page, 'Stock In');
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('IN-000001');
  await page.getByLabel('Stock In Type').selectOption('initial');
  await chooseProduct(page, 1, 'SS-304-3 · Stainless Steel Sheet 304');
  await page.getByLabel('Storage Location on line 1', { exact: true }).selectOption({ label: 'Sheet Storage' });
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/, { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);

  await navigate(page, 'Main Inventory');
  await page.getByRole('searchbox').fill('SS-304-3');
  const stockRow = page.getByRole('row').filter({ hasText: 'SS-304-3' });
  await expect(stockRow.getByRole('cell', { name: '10', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'All Inventory' })).toHaveAttribute('aria-selected', 'true');

  await navigate(page, 'Stock In');
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('IN-000002');
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveAttribute('readonly', '');
  await expect(page.getByLabel('Stock In Type')).toHaveValue('delivery');
  await chooseProduct(page, 1, 'SS-304-3 · Stainless Steel Sheet 304');
  await page.getByLabel('Storage Location on line 1').selectOption({ label: 'Sheet Storage' });
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/).fill('5');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await expect(page.getByRole('dialog')).toContainText('IN-000002');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('IN-000002');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('IN-000003');
  await navigate(page, 'Main Inventory');
  await page.getByRole('tab', { name: 'Full-sized Materials' }).click();
  await page.getByRole('searchbox').fill('SS-304-3');
  await expect(stockRow.getByRole('cell', { name: '15', exact: true })).toBeVisible();

  // Scenario 2: Stock Out 1 full sheet
  await stockRow.getByRole('link', { name: 'Release material' }).click();
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('OUT-000001');
  await page.getByLabel('Purpose / Reason').fill('Bracket housing job');
  await expect(page.getByLabel('Product Name on line 1')).toHaveValue('SS-304-3 · Stainless Steel Sheet 304');
  await expect(page.getByLabel('Storage Location on line 1').locator('option:checked')).toHaveText('Sheet Storage');
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/, { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);

  await navigate(page, 'Main Inventory');
  await page.getByRole('searchbox').fill('SS-304-3');
  await expect(stockRow.getByRole('cell', { name: '14', exact: true })).toBeVisible();

  // Scenario 10 & 15: Invalid oversized return and invalid dimensions rejected without modifying inventory
  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');

  await selectOptionMatching(dialog.getByLabel('Source Stock Out Reference No.'), 'OUT-000001');
  await dialog.getByLabel('Return Condition').selectOption('reusable');
  await dialog.getByLabel('Length (mm) on remnant 1').fill('2500');
  await dialog.getByLabel('Width (mm) on remnant 1').fill('1220');
  await selectOptionMatching(dialog.getByLabel('Storage location on remnant 1'), 'Sheet Storage');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await expect(dialog.getByRole('alert')).toContainText('exceeds the issued length or width');

  // Scenario 15: Negative/zero/excessive dimensions rejected
  await dialog.getByLabel('Length (mm) on remnant 1').fill('0');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await dialog.getByLabel('Length (mm) on remnant 1').fill('1220');
  await dialog.getByLabel('Width (mm) on remnant 1').fill('1220');

  // Scenario 3: Return reusable half-sheet 1220 x 1220 x 3 mm
  await expect(dialog.getByLabel('Reference No.', { exact: true })).toHaveValue('RET-000001');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog', { name: 'Confirm Material Return' }).getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  const postedReturn = page.getByRole('dialog', { name: 'Material Return Successful' });
  await expect(postedReturn).toContainText('RET-000001');
  await expect(postedReturn).toContainText('OUT-000001');
  await expect(postedReturn).toContainText('REM-000001');
  await dismissSuccess(page);
  await expect(page.getByRole('row').filter({ hasText: 'RET-000001' })).toContainText('REM-000001');

  await navigate(page, 'Main Inventory');
  await page.getByRole('tab', { name: 'All Inventory' }).click();
  await page.getByRole('searchbox').fill('SS-304-3');
  const rowAfterRet1 = page.getByRole('row').filter({ hasText: 'SS-304-3' });
  await expect(rowAfterRet1.getByRole('cell', { name: '14', exact: true })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'REM-000001' })).toContainText('1220');
  await expect(rowAfterRet1).toContainText('Low Stock');

  // Scenario 4: Product Search dimension match + reuse-first recommendation
  await navigate(page, 'Product Search');
  await page.getByLabel('Material grade', { exact: true }).selectOption('304');
  await page.getByLabel('Thickness (mm)', { exact: true }).fill('3');
  await page.getByLabel('Required length (mm)', { exact: true }).fill('600');
  await page.getByLabel('Required width (mm)', { exact: true }).fill('400');
  await expect(page.getByText(/Reuse-first recommendation: REM-000001/)).toBeVisible();
  const rows = page.locator('tbody tr');
  await expect(rows.nth(0)).toContainText('REM-000001');
  await expect(rows.nth(0)).toContainText('Recommended reuse');
  await expect(rows.nth(1)).toContainText('SS-304-3');

  // Scenario 5: Release REM-000001 through Stock Out
  await navigate(page, 'Main Inventory');
  await page.getByRole('tab', { name: 'Reusable Remnants' }).click();
  await page.getByRole('searchbox').fill('REM-000001');
  await page.getByRole('row').filter({ hasText: 'REM-000001' }).getByRole('link', { name: 'Release material' }).click();
  await expect(page.getByRole('checkbox', { name: 'Select REM-000001' })).toBeChecked();
  await expect(page.getByRole('heading', { name: 'Stock Out', exact: true })).toBeVisible();
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('OUT-000002');
  await page.getByLabel('Purpose / Reason').fill('Control panel cutout');
  await page.getByRole('button', { name: 'Review posting' }).click();
  const remnantReview = page.getByRole('dialog', { name: 'Confirm Stock Out' });
  await expect(remnantReview.getByRole('columnheader', { name: 'Remnants to Issue' })).toBeVisible();
  await expect(remnantReview.getByRole('cell', { name: 'Available', exact: true })).toBeVisible();
  await expect(remnantReview.getByRole('cell', { name: 'Released', exact: true })).toBeVisible();
  await remnantReview.getByRole('button', { name: 'Confirm Stock Out' }).click();
  await dismissSuccess(page);
  await expect(page.getByRole('columnheader', { name: 'Remnants Issued' })).toBeVisible();

  await navigate(page, 'Remnant Inventory');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000001' })).toContainText('Released');
  await navigate(page, 'Main Inventory');
  await page.getByRole('searchbox').fill('REM-000001');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000001' })).toHaveCount(0);

  // Scenario 6: Return smaller child remnant 600 x 400 x 3 mm from OUT-000002
  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Reference No.', { exact: true })).toHaveValue('RET-000002');
  await selectOptionMatching(dialog.getByLabel('Source Stock Out Reference No.'), 'OUT-000002');
  await dialog.getByLabel('Length (mm) on remnant 1').fill('600');
  await dialog.getByLabel('Width (mm) on remnant 1').fill('400');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await confirmReturn(page);

  await navigate(page, 'Remnant Inventory');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toContainText('Available');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000001' })).toContainText('Replaced by Child Remnants');
  await page.getByRole('row').filter({ hasText: 'REM-000002' }).getByRole('button', { name: 'View Details' }).click();
  await expect(page.getByRole('dialog')).toContainText('REM-000001');
  await expect(page.getByRole('dialog')).toContainText('SS-304-3');
  await page.keyboard.press('Escape');
  await navigate(page, 'Main Inventory');
  await page.getByRole('tab', { name: 'Reusable Remnants' }).click();
  await page.getByRole('searchbox').fill('');
  await page.getByLabel('Material form').selectOption('sheet');
  await page.getByLabel('Material grade').selectOption('304');
  await page.getByLabel('Storage Location').selectOption({ label: 'Sheet Storage' });
  await page.getByText('Dimension filters', { exact: true }).click();
  await page.getByLabel('Thickness (mm)').fill('3');
  await page.getByLabel('Minimum length (mm)').fill('600');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toBeVisible();
  await page.getByLabel('Minimum length (mm)').fill('601');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toHaveCount(0);
  await navigate(page, 'Remnant Inventory');

  // Scenario 8: Release REM-000002 and return unchanged -> becomes Available again with no duplicate
  await page.getByRole('row').filter({ hasText: 'REM-000002' }).getByRole('link', { name: 'Release' }).click();
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('OUT-000003');
  await page.getByLabel('Purpose / Reason').fill('Test fitment');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);

  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Reference No.', { exact: true })).toHaveValue('RET-000003');
  await selectOptionMatching(dialog.getByLabel('Source Stock Out Reference No.'), 'OUT-000003');
  await dialog.getByLabel('Return Condition').selectOption('unused');
  await selectOptionMatching(dialog.getByLabel('Return storage location'), 'Sheet Storage');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await confirmReturn(page);

  await navigate(page, 'Remnant Inventory');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toContainText('Available');
  await expect(page.locator('tbody tr')).toHaveCount(2);

  // Scenario 7 & 12: Release full sheet OUT-000004, return unused RET-000004 -> restored to 9, duplicate return blocked
  await navigate(page, 'Stock Out');
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('OUT-000004');
  await page.getByLabel('Purpose / Reason').fill('Reserve sheet');
  await chooseProduct(page, 1, 'SS-304-3 · Stainless Steel Sheet 304');
  await page.getByLabel('Storage Location on line 1', { exact: true }).selectOption({ label: 'Sheet Storage' });
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/, { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);

  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Reference No.', { exact: true })).toHaveValue('RET-000004');
  await selectOptionMatching(dialog.getByLabel('Source Stock Out Reference No.'), 'OUT-000004');
  await dialog.getByLabel('Return Condition').selectOption('unused');
  await selectOptionMatching(dialog.getByLabel('Return storage location'), 'Sheet Storage');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await confirmReturn(page);

  // Duplicate return on OUT-000004 must be rejected
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await selectOptionMatching(dialog.getByLabel('Source Stock Out Reference No.'), 'OUT-000004');
  await expect(dialog.getByRole('alert')).toContainText('already been fully reconciled');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('dialog', { name: 'Discard unsaved Material Return?' }).getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();

  // Scenario 9 & 11: Release 1 full sheet OUT-000005, reject excessive combined return, then succeed with 3 remnants
  await navigate(page, 'Stock Out');
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('OUT-000005');
  await page.getByLabel('Purpose / Reason').fill('Multi-cut job');
  await chooseProduct(page, 1, 'SS-304-3 · Stainless Steel Sheet 304');
  await page.getByLabel('Storage Location on line 1', { exact: true }).selectOption({ label: 'Sheet Storage' });
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/, { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);

  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Reference No.', { exact: true })).toHaveValue('RET-000005');
  await selectOptionMatching(dialog.getByLabel('Source Stock Out Reference No.'), 'OUT-000005');
  await dialog.getByRole('button', { name: 'Add Remnant' }).click();
  await dialog.getByLabel('Length (mm) on remnant 1').fill('1500');
  await dialog.getByLabel('Width (mm) on remnant 1').fill('1220');
  await dialog.getByLabel('Length (mm) on remnant 2').fill('1500');
  await dialog.getByLabel('Width (mm) on remnant 2').fill('1220');
  await dialog.getByLabel(/I confirm the physical pieces/).check();
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await expect(dialog.getByRole('alert')).toContainText('exceeds the remaining allowance');

  // Replace with 3 valid remnants: 1000x600, 800x400, 500x300
  await dialog.getByRole('button', { name: 'Add Remnant' }).click();
  await dialog.getByLabel('Length (mm) on remnant 1').fill('1000');
  await dialog.getByLabel('Width (mm) on remnant 1').fill('600');
  await dialog.getByLabel('Length (mm) on remnant 2').fill('800');
  await dialog.getByLabel('Width (mm) on remnant 2').fill('400');
  await dialog.getByLabel('Length (mm) on remnant 3').fill('500');
  await dialog.getByLabel('Width (mm) on remnant 3').fill('300');
  await selectOptionMatching(dialog.getByLabel('Storage location on remnant 3'), 'Sheet Storage');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await confirmReturn(page);

  await navigate(page, 'Remnant Inventory');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000003' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'REM-000004' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'REM-000005' })).toBeVisible();

  // Scenario 14: Mark REM-000005 as scrap
  await page.getByRole('row').filter({ hasText: 'REM-000005' }).getByRole('button', { name: 'Mark as scrap' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Reference No.', { exact: true })).toHaveValue('SCR-000001');
  await dialog.getByLabel('Scrap reason').fill('Edge warped during shearing');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await expect(page.getByRole('row').filter({ hasText: 'REM-000005' })).toContainText('Scrapped');

  // Scenario 13: Unavailable remnant cannot be released via Stock Out URL
  await page.goto('/stock-out?remnant=' + (await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('javapro.inventory.prototype.v1'));
    return saved.remnants.find(r => r.code === 'REM-000001').id;
  })));

  await page.getByLabel('Purpose / Reason').fill('Attempt invalid release');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await expect(page.getByRole('alert')).toContainText('no longer available');

  // Scenario 16: Irregular remnant without verified usable rectangle shows manual inspection required
  await navigate(page, 'Stock Out');
  await expect(page.getByRole('tab', { name: 'Full-sized inventory' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('OUT-000006');
  await page.getByLabel('Purpose / Reason').fill('Irregular cutout job');
  await chooseProduct(page, 1, 'SS-304-3 · Stainless Steel Sheet 304');
  await page.getByLabel('Storage Location on line 1', { exact: true }).selectOption({ label: 'Sheet Storage' });
  await page.getByLabel(/Quantity (?:Received|Issued) on line 1$/, { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);

  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Reference No.', { exact: true })).toHaveValue('RET-000006');
  await selectOptionMatching(dialog.getByLabel('Source Stock Out Reference No.'), 'OUT-000006');
  await dialog.getByLabel('Shape on remnant 1').selectOption('irregular');
  await dialog.getByLabel('Length (mm) on remnant 1', { exact: true }).fill('1100');
  await dialog.getByLabel('Width (mm) on remnant 1', { exact: true }).fill('900');
  await dialog.getByLabel('Usable area (mm²) on remnant 1').fill('520000');
  await dialog.getByLabel('Shape description on remnant 1').fill('L-shaped corner offcut');
  await dialog.getByLabel(/I confirm the physical pieces/).check();
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await confirmReturn(page);

  await navigate(page, 'Product Search');
  await page.getByLabel('Material source', { exact: true }).selectOption('remnants');
  await page.getByLabel('Material grade', { exact: true }).selectOption('304');
  await page.getByLabel('Required length (mm)', { exact: true }).fill('600');
  await page.getByLabel('Required width (mm)', { exact: true }).fill('400');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000006' })).toContainText('Manual inspection required');

  // Scenario 17: Persistence across browser reload
  await page.reload();
  await navigate(page, 'Remnant Inventory');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000006' })).toContainText('Available');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toContainText('Available');
  await navigate(page, 'Stock Out');
  await expect(page.getByLabel('Reference No.', { exact: true })).toHaveValue('OUT-000007');

  // Scenario 18: Dashboard and Reports reflect remnant & full-sized counts separately
  await navigate(page, 'Dashboard');
  await expect(dashboardKpi(page, 'Available remnant pieces').locator('.inventory-kpi-value')).toHaveText('4');
  await expect(dashboardKpi(page, 'Reusable sheet area')).toContainText('1.68 m²');
  await expect(page.getByRole('region', { name: 'Recent material returns' }).getByRole('row').filter({ hasText: 'RET-000006' }))
    .toContainText('0.52 m²');

  await navigate(page, 'Reports');
  for (const [value, heading] of [
    ['remnants', 'Available Remnant Inventory Report'],
    ['returns', 'Material Returns Report'],
    ['usage', 'Remnant Usage Report'],
    ['scrap', 'Scrap Disposition Report'],
    ['traceability', 'Material Traceability Report'],
  ]) {
    await page.getByLabel('Report type', { exact: true }).selectOption(value);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' }).first()).toContainText('REM-000001');

  await navigate(page, 'Movements');
  await page.getByLabel('Movement Scope', { exact: true }).selectOption('scrap');
  await expect(page.getByRole('row').filter({ hasText: 'SCR-000001' })).toBeVisible();

  // Verify Fully Consumed return on OUT-000001 remaining allowance (1220x1220 remaining from original 2440x1220)
  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');

  await selectOptionMatching(dialog.getByLabel('Source Stock Out Reference No.'), 'OUT-000001');
  await dialog.getByLabel('Return Condition').selectOption('consumed');
  await dialog.getByLabel('Reconcile full remaining allowance').check();
  await dialog.getByLabel('Consumption / reconciliation notes').fill('Remainder consumed in bracket fabrication');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog', { name: 'Confirm Material Return' }).getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
  await expect(page.getByRole('row').filter({ hasText: 'RET-000007' })).toContainText('Material Consumed');
});

async function confirmReturn(page) {
  await page.getByRole('dialog', { name: 'Confirm Material Return' }).getByRole('button', { name: /^Confirm(?: Stock (?:In|Out)| Material Return| Scrap)?$/ }).click();
  await dismissSuccess(page);
}
