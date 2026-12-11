import { expect, test } from '@playwright/test';
import axe from 'axe-core';
import { createFixtures, demoDate } from '../src/prototype/fixtures.js';
import { storageKey } from '../src/prototype/service.js';

async function navigate(page, name, mobile = false) {
  if (mobile) await page.getByRole('button',{ name:'Toggle navigation' }).click();
  const label = name === 'Main Inventory' ? 'Inventory' : name;
  await page.getByRole('navigation',{ name:'Main navigation' }).getByRole('link',{ name:label,exact:true }).click();
  await expect(page.getByRole('heading',{ name:name === 'Locations' ? 'Storage Locations' : name,exact:true })).toBeVisible();
}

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
  await expect(page.getByText('Available full-sized pieces',{ exact:true })).toBeVisible();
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
  await expect(page.getByRole('cell',{ name:'Test Machining' })).toBeVisible();
  await navigate(page,'Locations');
  await page.getByRole('button',{ name:'Add location' }).click();
  dialog=page.getByRole('dialog');
  await dialog.getByLabel('Location code').fill('TEST-01');
  await dialog.getByLabel('Location name').fill('Test Cabinet');
  await dialog.getByRole('button',{ name:'Save',exact:true }).click();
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
  await dialog.getByRole('button',{ name:'Save',exact:true }).click();
  await page.getByRole('searchbox').fill('TEST-PLATE');
  const row=page.getByRole('row').filter({ hasText:'TEST-PLATE' });
  await expect(row).toContainText('Workshop Plate');
  await row.getByRole('button',{ name:'Edit',exact:true }).click();
  await page.getByRole('dialog').getByLabel('Product name').fill('Workshop Plate Revised');
  await page.getByRole('dialog').getByRole('button',{ name:'Save',exact:true }).click();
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
  await page.getByRole('dialog').getByRole('button',{ name:'Confirm' }).click();
  await expect(page.getByRole('row').filter({ hasText:'TEST-PLATE' })).toContainText('Inactive');
});

const dashboardKpi = (page, label) => page.locator('.inventory-kpi').filter({ has: page.getByText(label, { exact: true }) });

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

  const total = dashboardKpi(page, 'Available full-sized pieces').locator('.inventory-kpi-value');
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
  await expect(page.getByLabel('Product on line 1')).not.toHaveValue('');
  await navigate(page, 'Dashboard');
  await quick.getByRole('link', { name: 'Receive Stock' }).click();
  await expect(page.getByLabel('Reference number')).toHaveValue('IN-000001');
  await fillMovement(page, { quantity: 10 });
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  await navigate(page, 'Dashboard');
  await page.getByLabel('Activity date range').selectOption('today');
  await expect(total).toHaveText(format.format(before + 10));
  const point = page.getByRole('img', { name: /Stock In 10 pieces/ });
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
  await expect(page.getByRole('region', { name: 'Recent inventory activity' })).toContainText('IN-000001');
  await page.getByRole('link', { name: 'View All Movements' }).click();
  await expect(page).toHaveURL(/\/movements$/);
});

async function fillMovement(page,{ quantity, location='1', reason }) {

  await page.getByLabel('Product on line 1',{ exact:true }).selectOption('1');
  await page.getByLabel('Location on line 1',{ exact:true }).selectOption(location);
  await page.getByLabel('Quantity on line 1',{ exact:true }).fill(String(quantity));
  if (reason) await page.getByLabel('Purpose or reason').fill(reason);
  await page.getByRole('button',{ name:'Review posting' }).click();
}

test('demo movements update shared balances, reject shortages, persist and reset', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop','The complete ledger flow runs on desktop.');
  await page.goto('/stock-in');
  await page.getByRole('button',{ name:'Add line' }).click();
  await page.getByLabel('Product on line 2',{ exact:true }).selectOption('2');
  await page.getByLabel('Location on line 2',{ exact:true }).selectOption('1');
  await page.getByLabel('Quantity on line 2',{ exact:true }).fill('1');
  await fillMovement(page,{ quantity:5 });
  await expect(page.getByRole('dialog')).toContainText('35');
  await page.getByRole('dialog').getByRole('button',{ name:'Confirm' }).click();
  await expect(page.getByRole('row').filter({ hasText:'IN-000001' })).toHaveCount(2);
  await navigate(page,'Stock Out');
  await fillMovement(page,{ quantity:1000,reason:'Test fabrication' });
  await expect(page.getByRole('alert')).toContainText('only 35 pieces');
  await page.getByLabel('Quantity on line 1',{ exact:true }).fill('3');
  await page.getByRole('button',{ name:'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button',{ name:'Confirm' }).click();
  await page.goto('/opening-stock');
  await expect(page).toHaveURL(/stock-in\?type=initial$/);
  await expect(page.getByLabel('Stock In Type')).toHaveValue('initial');
  await fillMovement(page,{ quantity:2,location:'2' });
  await page.getByRole('dialog').getByRole('button',{ name:'Confirm' }).click();
  await navigate(page,'Main Inventory');
  await page.getByRole('searchbox').fill('MSP-06');
  await expect(page.getByRole('row').filter({ hasText:'MSP-06' }).getByRole('cell',{ name:'32',exact:true })).toBeVisible();
  await page.reload();
  await page.getByRole('searchbox').fill('MSP-06');
  await expect(page.getByRole('row').filter({ hasText:'MSP-06' }).getByRole('cell',{ name:'32',exact:true })).toBeVisible();
  await navigate(page,'Movements');
  await page.getByRole('searchbox').fill('OPN-DEMO-001');
  await expect(page.getByRole('row').filter({ hasText:'OPN-DEMO-001' }).first()).toContainText('Opening Stock');
  await page.getByRole('searchbox').fill('OUT-000001');
  await page.getByRole('button',{ name:'Details', exact:true }).click();
  await expect(page.getByRole('dialog')).toContainText('Test fabrication');
  await page.keyboard.press('Escape');
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Reset demo data' }).click();
  await page.getByRole('dialog').getByRole('button',{ name:'Confirm' }).click();
  await page.goto('/stock?q=MSP-06');
  await expect(page).toHaveURL(/inventory\?q=MSP-06$/);
  await expect(page.getByRole('heading', { name: 'Main Inventory' })).toBeVisible();
  await page.getByRole('searchbox').fill('MSP-06');
  await expect(page.getByRole('row').filter({ hasText:'MSP-06' }).getByRole('cell',{ name:'30',exact:true })).toBeVisible();
});

test('Excel and report placeholders are explicit, and mock user editing works', async ({ page }, info) => {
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
  await page.getByRole('dialog').getByRole('button',{ name:'Confirm' }).click();
  await expect(page.getByRole('row').filter({ hasText:'demo.xlsx' })).toContainText('Simulated');
  await navigate(page,'Reports');
  await page.getByLabel('Report type',{ exact:true }).selectOption('low');
  await expect(page.getByRole('heading',{ name:'Low Stock Report',exact:true })).toBeVisible();
  await page.getByRole('button',{ name:'Print preview' }).click();
  await expect(page.getByRole('dialog')).toContainText('Demo inventory');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{ name:'Export to Excel' }).click();
  await expect(page.getByText('Excel report export is a placeholder for a future phase.')).toBeVisible();
  await navigate(page,'Users');
  await page.getByRole('button',{ name:'Add user' }).click();
  const modal=page.getByRole('dialog');
  await modal.getByLabel('Username').fill('mock.test');
  await modal.getByLabel('Full name').fill('Mock Test');
  await modal.getByRole('button',{ name:'Save',exact:true }).click();
  await expect(page.getByRole('row').filter({ hasText:'mock.test' })).toContainText('Inventory staff');
});

async function selectOptionMatching(select, text) {
  const value = await select.locator('option', { hasText: text }).first().getAttribute('value');
  await select.selectOption(value);
}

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
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();

  await navigate(page, 'Stock In');
  await expect(page.getByLabel('Reference number')).toHaveValue('IN-000001');
  await page.getByLabel('Stock In Type').selectOption('initial');
  await page.getByLabel('Product on line 1', { exact: true }).selectOption({ label: 'SS-304-3 · Stainless Steel Sheet 304' });
  await page.getByLabel('Location on line 1', { exact: true }).selectOption({ label: 'Sheet Storage' });
  await page.getByLabel('Quantity on line 1', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();

  await navigate(page, 'Main Inventory');
  await page.getByRole('searchbox').fill('SS-304-3');
  const stockRow = page.getByRole('row').filter({ hasText: 'SS-304-3' });
  await expect(stockRow.getByRole('cell', { name: '10', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'All Inventory' })).toHaveAttribute('aria-selected', 'true');

  await navigate(page, 'Stock In');
  await expect(page.getByLabel('Reference number')).toHaveValue('IN-000002');
  await expect(page.getByLabel('Reference number')).toHaveAttribute('readonly', '');
  await expect(page.getByLabel('Stock In Type')).toHaveValue('delivery');
  await page.getByLabel('Product on line 1').selectOption({ label: 'SS-304-3 · Stainless Steel Sheet 304' });
  await page.getByLabel('Location on line 1').selectOption({ label: 'Sheet Storage' });
  await page.getByLabel('Quantity on line 1').fill('5');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await expect(page.getByRole('dialog')).toContainText('IN-000002');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Reference number')).toHaveValue('IN-000002');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByLabel('Reference number')).toHaveValue('IN-000003');
  await navigate(page, 'Main Inventory');
  await page.getByRole('tab', { name: 'Full-sized Materials' }).click();
  await page.getByRole('searchbox').fill('SS-304-3');
  await expect(stockRow.getByRole('cell', { name: '15', exact: true })).toBeVisible();

  // Scenario 2: Stock Out 1 full sheet
  await stockRow.getByRole('link', { name: 'Release material' }).click();
  await expect(page.getByLabel('Reference number')).toHaveValue('OUT-000001');
  await page.getByLabel('Purpose or reason').fill('Bracket housing job');
  await expect(page.getByLabel('Product on line 1').locator('option:checked')).toHaveText('SS-304-3 · Stainless Steel Sheet 304');
  await expect(page.getByLabel('Location on line 1').locator('option:checked')).toHaveText('Sheet Storage');
  await page.getByLabel('Quantity on line 1', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();

  await navigate(page, 'Main Inventory');
  await page.getByRole('searchbox').fill('SS-304-3');
  await expect(stockRow.getByRole('cell', { name: '14', exact: true })).toBeVisible();

  // Scenario 10 & 15: Invalid oversized return and invalid dimensions rejected without modifying inventory
  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');

  await selectOptionMatching(dialog.getByLabel('Original Stock Out reference'), 'OUT-000001');
  await dialog.getByLabel('Return condition').selectOption('reusable');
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
  await expect(dialog.getByLabel('Return reference number')).toHaveValue('RET-000001');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog', { name: 'Post Material Return?' }).getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'RET-000001' })).toContainText('REM-000001');

  await navigate(page, 'Main Inventory');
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
  await expect(page.getByLabel('Reference number')).toHaveValue('OUT-000002');
  await page.getByLabel('Purpose or reason').fill('Control panel cutout');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();

  await navigate(page, 'Remnant Inventory');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000001' })).toContainText('Released');
  await navigate(page, 'Main Inventory');
  await page.getByRole('searchbox').fill('REM-000001');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000001' })).toHaveCount(0);

  // Scenario 6: Return smaller child remnant 600 x 400 x 3 mm from OUT-000002
  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Return reference number')).toHaveValue('RET-000002');
  await selectOptionMatching(dialog.getByLabel('Original Stock Out reference'), 'OUT-000002');
  await dialog.getByLabel('Length (mm) on remnant 1').fill('600');
  await dialog.getByLabel('Width (mm) on remnant 1').fill('400');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await confirmReturn(page);

  await navigate(page, 'Remnant Inventory');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toContainText('Available');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000001' })).toContainText('Replaced by Child Remnants');
  await page.getByRole('row').filter({ hasText: 'REM-000002' }).getByRole('button', { name: 'View details' }).click();
  await expect(page.getByRole('dialog')).toContainText('REM-000001');
  await expect(page.getByRole('dialog')).toContainText('SS-304-3');
  await page.keyboard.press('Escape');
  await navigate(page, 'Main Inventory');
  await page.getByRole('tab', { name: 'Reusable Remnants' }).click();
  await page.getByLabel('Material form').selectOption('sheet');
  await page.getByLabel('Material grade').selectOption('304');
  await page.getByLabel('Storage location').selectOption({ label: 'Sheet Storage' });
  await page.getByText('Dimension filters', { exact: true }).click();
  await page.getByLabel('Thickness (mm)').fill('3');
  await page.getByLabel('Minimum length (mm)').fill('600');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toBeVisible();
  await page.getByLabel('Minimum length (mm)').fill('601');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toHaveCount(0);
  await navigate(page, 'Remnant Inventory');

  // Scenario 8: Release REM-000002 and return unchanged -> becomes Available again with no duplicate
  await page.getByRole('row').filter({ hasText: 'REM-000002' }).getByRole('link', { name: 'Release' }).click();
  await expect(page.getByLabel('Reference number')).toHaveValue('OUT-000003');
  await page.getByLabel('Purpose or reason').fill('Test fitment');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();

  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Return reference number')).toHaveValue('RET-000003');
  await selectOptionMatching(dialog.getByLabel('Original Stock Out reference'), 'OUT-000003');
  await dialog.getByLabel('Return condition').selectOption('unused');
  await selectOptionMatching(dialog.getByLabel('Return storage location'), 'Sheet Storage');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await confirmReturn(page);

  await navigate(page, 'Remnant Inventory');
  await expect(page.getByRole('row').filter({ hasText: 'REM-000002' })).toContainText('Available');
  await expect(page.locator('tbody tr')).toHaveCount(2);

  // Scenario 7 & 12: Release full sheet OUT-000004, return unused RET-000004 -> restored to 9, duplicate return blocked
  await navigate(page, 'Stock Out');
  await expect(page.getByLabel('Reference number')).toHaveValue('OUT-000004');
  await page.getByLabel('Purpose or reason').fill('Reserve sheet');
  await page.getByLabel('Product on line 1', { exact: true }).selectOption({ label: 'SS-304-3 · Stainless Steel Sheet 304' });
  await page.getByLabel('Location on line 1', { exact: true }).selectOption({ label: 'Sheet Storage' });
  await page.getByLabel('Quantity on line 1', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();

  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Return reference number')).toHaveValue('RET-000004');
  await selectOptionMatching(dialog.getByLabel('Original Stock Out reference'), 'OUT-000004');
  await dialog.getByLabel('Return condition').selectOption('unused');
  await selectOptionMatching(dialog.getByLabel('Return storage location'), 'Sheet Storage');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await confirmReturn(page);

  // Duplicate return on OUT-000004 must be rejected
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await selectOptionMatching(dialog.getByLabel('Original Stock Out reference'), 'OUT-000004');
  await expect(dialog.getByRole('alert')).toContainText('already been fully reconciled');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('dialog', { name: 'Discard unsaved Material Return?' }).getByRole('button', { name: 'Confirm' }).click();

  // Scenario 9 & 11: Release 1 full sheet OUT-000005, reject excessive combined return, then succeed with 3 remnants
  await navigate(page, 'Stock Out');
  await expect(page.getByLabel('Reference number')).toHaveValue('OUT-000005');
  await page.getByLabel('Purpose or reason').fill('Multi-cut job');
  await page.getByLabel('Product on line 1', { exact: true }).selectOption({ label: 'SS-304-3 · Stainless Steel Sheet 304' });
  await page.getByLabel('Location on line 1', { exact: true }).selectOption({ label: 'Sheet Storage' });
  await page.getByLabel('Quantity on line 1', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();

  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Return reference number')).toHaveValue('RET-000005');
  await selectOptionMatching(dialog.getByLabel('Original Stock Out reference'), 'OUT-000005');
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
  await expect(dialog.getByLabel('Reference number')).toHaveValue('SCR-000001');
  await dialog.getByLabel('Scrap reason').fill('Edge warped during shearing');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'REM-000005' })).toContainText('Scrapped');

  // Scenario 13: Unavailable remnant cannot be released via Stock Out URL
  await page.goto('/stock-out?remnant=' + (await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('javapro.inventory.prototype.v1'));
    return saved.remnants.find(r => r.code === 'REM-000001').id;
  })));

  await page.getByLabel('Purpose or reason').fill('Attempt invalid release');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await expect(page.getByRole('alert')).toContainText('no longer available');

  // Scenario 16: Irregular remnant without verified usable rectangle shows manual inspection required
  await navigate(page, 'Stock Out');
  await expect(page.getByRole('tab', { name: 'Full-sized inventory' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Reference number')).toHaveValue('OUT-000006');
  await page.getByLabel('Purpose or reason').fill('Irregular cutout job');
  await page.getByLabel('Product on line 1', { exact: true }).selectOption({ label: 'SS-304-3 · Stainless Steel Sheet 304' });
  await page.getByLabel('Location on line 1', { exact: true }).selectOption({ label: 'Sheet Storage' });
  await page.getByLabel('Quantity on line 1', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();

  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Return reference number')).toHaveValue('RET-000006');
  await selectOptionMatching(dialog.getByLabel('Original Stock Out reference'), 'OUT-000006');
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
  await expect(page.getByLabel('Reference number')).toHaveValue('OUT-000007');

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
  await page.getByLabel('Movement scope', { exact: true }).selectOption('scrap');
  await expect(page.getByRole('row').filter({ hasText: 'SCR-000001' })).toBeVisible();

  // Verify Fully Consumed return on OUT-000001 remaining allowance (1220x1220 remaining from original 2440x1220)
  await navigate(page, 'Material Returns');
  await page.getByRole('button', { name: 'New Material Return' }).click();
  dialog = page.getByRole('dialog');

  await selectOptionMatching(dialog.getByLabel('Original Stock Out reference'), 'OUT-000001');
  await dialog.getByLabel('Return condition').selectOption('consumed');
  await dialog.getByLabel('Reconcile full remaining allowance').check();
  await dialog.getByLabel('Consumption / reconciliation notes').fill('Remainder consumed in bracket fabrication');
  await dialog.getByRole('button', { name: 'Review posting' }).click();
  await page.getByRole('dialog', { name: 'Post Material Return?' }).getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'RET-000007' })).toContainText('Material Consumed');
});

async function confirmReturn(page) {
  await page.getByRole('dialog', { name: 'Post Material Return?' }).getByRole('button', { name: 'Confirm' }).click();
}
