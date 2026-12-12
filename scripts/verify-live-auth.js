import { chromium } from '@playwright/test';
import { fork } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { checkConnection, db, withConnection } from '../backend/src/db.js';
import { verifyConsolidatedSchema } from '../backend/src/schema.js';
import { integer, password, username } from '../backend/src/validation.js';

const transitionMode = process.argv[2] === 'transition';
const catalogueMode = transitionMode || process.argv[2] === 'catalogue';
const reportName = transitionMode ? 'stage-4-3-1-live-transition.json' : catalogueMode ? 'stage-4-3-live-catalogue.json' : 'stage-4-2-live-auth.json';
const output = new URL('../test-results/' + reportName, import.meta.url);
const results = { database: 'javapro_inventory', startedAt: new Date().toISOString(), checks: [] };
const digest = token => createHash('sha256').update(token).digest();
let step = 'Local setup';
let server, exited, browser, browserDigest, expiredDigest;

function check(name, condition) {
  step = name;
  if (!condition) throw new Error('Check failed');
  results.checks.push(name);
  step = null;
}

async function reservePort() {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

async function sessionExists(tokenHash, id) {
  const [[row]] = await db.execute('SELECT EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND user_id=?) AS present', [tokenHash, id]);
  return Number(row.present) === 1;
}

function safeFields(value) {
  return !value || typeof value !== 'object' || Object.entries(value).every(([key, child]) =>
    !/password|token|hash/i.test(key) && safeFields(child));
}

async function verifyCatalogue(page, origin) {
  step = 'Read the complete imported catalogue using the authenticated API';
  const [lookups, imported] = await Promise.all([
    page.request.get('/api/lookups'),
    db.query('SELECT id,sku,name FROM products ORDER BY sku,id'),
  ]);
  const directories = await lookups.json();
  check('Authenticated catalogue lookups return categories, locations, and material fields', lookups.ok() &&
    Array.isArray(directories.categories) && Array.isArray(directories.locations) && directories.catalogue.forms.length > 0);
  const [expected] = imported;
  const received = [];
  const pages = Math.max(1, Math.ceil(expected.length / 25));
  const pageSizes = [];
  let apiTotal;
  for (let number = 1; number <= pages; number++) {
    step = 'Validate authenticated API catalogue page ' + number;
    const response = await page.request.get('/api/products?page=' + number);
    const value = await response.json();
    apiTotal = value.total;
    if (!response.ok() || apiTotal !== expected.length || value.page !== number ||
        value.products.length !== Math.min(25, Math.max(0, expected.length - (number - 1) * 25))) throw new Error('Catalogue page mismatch');
    pageSizes.push(value.products.length);
    received.push(...value.products.map(({ id, sku, name }) => ({ id, sku, name })));
  }
  const byId = new Map(received.map(row => [row.id, row]));
  results.catalogue = {
    mysqlProducts: expected.length, apiProducts: apiTotal, recordsCompared: received.length, pageSizes,
    duplicateProductIds: received.length - byId.size,
    missingProductIds: expected.filter(row => !byId.has(row.id)).length,
    changedSkuOrName: expected.filter(row => byId.has(row.id) &&
      (byId.get(row.id).sku !== row.sku || byId.get(row.id).name !== row.name)).length,
    categories: directories.categories.length, locations: directories.locations.length,
  };
  check('All imported products match the live IDs, exact SKUs, and names across catalogue pages',
    received.length === expected.length && received.every((item, index) =>
      item.id === expected[index].id && item.sku === expected[index].sku && item.name === expected[index].name));

  step = 'Render Product Master with the live catalogue table';
  await page.goto(origin + '/products');
  await page.getByRole('heading', { name: 'Product Master', exact: true }).waitFor();
  if (received.length) await page.getByRole('region', { name: 'Products', exact: true }).getByRole('table').waitFor();
  check(step, true);
  const item = received[0];
  if (item) {
    step = 'Read a live Product Master detail record';
    const detail = await page.request.get('/api/products/' + item.id);
    const product = await detail.json();
    check('A live Product Master detail shows the original SKU and catalogue fields', detail.ok() && product.sku === item.sku &&
      ['length_mm','material_form','stock_unit','default_location_id','remnant_tracking_enabled'].every(key => Object.hasOwn(product, key)));
    step = 'Open Product Search and the live product editor';
    await page.goto(origin + '/search?q=' + encodeURIComponent(item.sku));
    await page.getByRole('heading', { name: 'Product Search', exact: true }).waitFor();
    await page.getByRole('link', { name: item.sku, exact: true }).waitFor();
    await page.goto(origin + '/products/' + item.id + '/edit');
    await page.getByLabel('SKU', { exact: true }).waitFor();
    check('Product Search is separate and the editor loads the exact imported SKU without a stock quantity input',
      await page.getByLabel('SKU', { exact: true }).inputValue() === item.sku && await page.getByLabel('Quantity', { exact: true }).count() === 0);
  }
  for (const [path, title] of [['categories','Categories'], ['locations','Locations']]) {
    step = 'Render the live ' + title + ' page';
    await page.goto(origin + '/' + path);
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    await page.getByRole('button', { name: /^Add / }).waitFor();
    check(step, true);
  }
}

async function verifyTransition(page, origin) {
  step = 'Compare dashboard, stock, movements and reconciliation read APIs with MySQL';
  const [[counts]] = await db.query(`SELECT (SELECT COUNT(*) FROM products) AS products,
    (SELECT COUNT(*) FROM products WHERE active=TRUE) AS active_products,
    (SELECT COUNT(*) FROM stock_balances) AS balances, (SELECT COUNT(*) FROM stock_movements) AS movements`);
  const responses = await Promise.all(['/dashboard','/stock','/movements','/reports/reconciliation'].map(path => page.request.get('/api' + path)));
  if (responses.some(response => !response.ok())) throw new Error('Inventory read API failed');
  const [dashboard, balances, movements, reconciliation] = await Promise.all(responses.map(response => response.json()));
  const groupedCount = dashboard.activity.reduce((total, item) => total + BigInt(item.total), 0n);
  check(step, Number(dashboard.products) === Number(counts.active_products) && balances.length === Number(counts.balances) &&
    movements.movements.length === Math.min(25, Number(counts.movements)) && reconciliation.length === Number(counts.balances) &&
    groupedCount === BigInt(counts.movements));
  results.liveCounts = counts;

  step = 'Render the dashboard with the live product count and stock metrics';
  await page.goto(origin + '/');
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  await page.getByRole('article').filter({ hasText: 'Total Products' })
    .getByText(new Intl.NumberFormat('en-PH').format(counts.active_products), { exact: true }).waitFor();
  check(step, true);
  for (const [path, title, count, empty] of [
    ['inventory','Main Inventory', counts.products, 'No products are registered.'],
    ['movements','Movements', counts.movements, 'No movements have been posted.'],
    ['reports','Reports', counts.balances, 'No recorded stock balances to reconcile.'],
  ]) {
    step = 'Render the live ' + title + ' page';
    await page.goto(origin + '/' + path);
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    if (!Number(count)) await page.getByText(empty, { exact: true }).waitFor();
    else await page.getByRole('table').waitFor();
    check(step, true);
  }
  step = 'Stock In form opens alongside the live receipt history';
  await page.goto(origin + '/stock-in');
  await page.getByRole('heading', { name: 'Stock In', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Stock In History' }).waitFor();
  await page.getByRole('link', { name: 'Opening Stock' }).waitFor();
  check(step, true);
}

try {
  const secret = password(process.env.ADMIN_PASSWORD, true);
  delete process.env.ADMIN_PASSWORD;
  const account = { id: integer(process.env.ADMIN_USER_ID, 'Administrator ID', { max: 4294967295 }), username: username(process.env.ADMIN_USERNAME) };
  check('The verification target is javapro_inventory', process.env.DB_NAME === results.database);
  await withConnection(async connection => {
    await checkConnection(connection);
    const tables = await verifyConsolidatedSchema(connection);
    check('Live database and 21 schema definitions verified', tables.length === 21);
    const [[user]] = await connection.execute("SELECT display_name FROM users WHERE id=? AND username=? AND role='admin' AND active=TRUE",
      [account.id, account.username]);
    check('The selected administrator is active', Boolean(user));
    account.name = user.display_name?.trim() || account.username;
  });

  step = 'Start the integrated application';
  const port = await reservePort();
  const origin = 'http://localhost:' + port;
  server = fork(new URL('../backend/src/server.js', import.meta.url), [], {
    execArgv: [], env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  exited = once(server, 'exit');
  await Promise.race([once(server, 'message'), exited.then(() => { throw new Error('Backend exited'); })]);
  const request = (path, options) => fetch(origin + '/api' + path, { signal: AbortSignal.timeout(10000), ...options });
  check('Database health responds with HTTP 200', (await request('/health/database')).status === 200);
  check('Manual posting requires authentication and full readiness remains gated',
    (await request('/movements', { method: 'POST' })).status === 401 && (await request('/health/ready')).status === 503);
  if (catalogueMode) check('Unauthenticated catalogue read and write requests are rejected',
    (await request('/products')).status === 401 && (await request('/products', { method: 'POST' })).status === 401);
  check('Unauthenticated users cannot patch an account', (await request('/users/' + account.id, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ active: false }),
  })).status === 401);

  async function reject(name, login) {
    const response = await request('/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(login) });
    check(name, response.status === 401 && !response.headers.has('set-cookie') && (await response.json()).error === 'Invalid username or password.');
  }
  await reject('Incorrect password is rejected', { username: account.username, password: randomUUID() });
  await reject('Unknown username is rejected', { username: 'missing-' + randomUUID(), password: randomUUID() });

  step = 'The live browser renders sign-in for a protected route';
  browser = await chromium.launch();
  const context = await browser.newContext({ baseURL: origin });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + '/settings');
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  check(step, true);
  step = 'Successful administrator login through the browser';
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(secret);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  const cookie = (await context.cookies()).find(item => item.name === 'javapro_session');
  check(step, Boolean(cookie));
  browserDigest = digest(cookie.value);
  check('The login cookie is HttpOnly and SameSite Strict and maps to a session digest in MySQL',
    cookie.httpOnly && cookie.sameSite === 'Strict' && cookie.expires > Date.now() / 1000 && await sessionExists(browserDigest, account.id));

  step = 'Session persists after reload and displays the authenticated name and role';
  await page.reload();
  const profile = page.getByRole('button', { name: `Account menu for ${account.name} Administrator`, exact: true });
  await profile.waitFor();
  await profile.click();
  await page.getByRole('region', { name: 'Account menu' }).getByRole('link', { name: 'Settings' }).waitFor();
  check(step, true);
  step = 'Session and administrator user-list responses exclude credentials and identify the signed-in user';
  const me = await page.request.get('/api/session');
  const users = await page.request.get('/api/users');
  const identity = await me.json();
  const listing = await users.json();
  check(step,
    me.status() === 200 && users.status() === 200 && safeFields(identity) && safeFields(listing) &&
      identity.id === account.id && identity.name === account.name && identity.role === 'admin' &&
      Array.isArray(listing) && listing.some(row => row.id === account.id && row.active));
  step = 'The administrator is blocked from deactivating their own account';
  const self = await page.request.patch('/api/users/' + account.id, { data: { active: false } });
  check(step, self.status() === 409);
  if (catalogueMode) {
    await verifyCatalogue(page, origin);
    if (transitionMode) await verifyTransition(page, origin);
    await profile.click();
  }

  step = 'Profile logout revokes the MySQL session and blocks replay';
  await page.getByRole('region', { name: 'Account menu' }).getByRole('button', { name: 'Log Out', exact: true }).click();
  const logout = page.getByRole('dialog', { name: 'Confirm Logout' });
  await logout.getByRole('button', { name: 'Cancel', exact: true }).click();
  check('Cancelling logout preserves the live MySQL session', await sessionExists(browserDigest, account.id));
  await profile.click();
  await page.getByRole('region', { name: 'Account menu' }).getByRole('button', { name: 'Log Out', exact: true }).click();
  await logout.getByRole('button', { name: 'Log Out', exact: true }).click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  const replay = await request('/session', { headers: { Cookie: 'javapro_session=' + cookie.value } });
  check(step, replay.status === 401 && !await sessionExists(browserDigest, account.id) &&
    !(await context.cookies()).some(item => item.name === 'javapro_session'));

  step = 'An expired session is rejected while its row is present';
  const expired = randomBytes(32).toString('hex');
  expiredDigest = digest(expired);
  await db.execute('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,UTC_TIMESTAMP() - INTERVAL 1 MINUTE)', [expiredDigest, account.id]);
  const rejected = await request('/session', { headers: { Cookie: 'javapro_session=' + expired } });
  check(step, rejected.status === 401 && await sessionExists(expiredDigest, account.id));
  results.notTested = ['Inactive or staff account sign-in with a real password', 'Activation of another account', 'Changing the administrator password a second time'];
} catch {
  results.failed = step || 'Unexpected verifier error between checks';
  process.exitCode = 1;
} finally {
  try {
    for (const tokenHash of [browserDigest, expiredDigest].filter(Boolean)) {
      await db.execute('DELETE FROM sessions WHERE token_hash=?', [tokenHash]);
    }
  } catch {
    results.cleanup = 'A verification session could not be removed';
    process.exitCode = 1;
  }
  await browser?.close();
  if (server?.connected) server.send('shutdown');
  await exited;
  await db.end();
  results.finishedAt = new Date().toISOString();
  await mkdir(new URL('.', output), { recursive: true });
  await writeFile(output, JSON.stringify(results, null, 2) + '\n');
  for (const name of results.checks) console.log('PASS ' + name);
  if (results.failed) console.error('FAIL ' + results.failed);
  if (results.cleanup) console.error(results.cleanup);
  console.log('Results saved to test-results/' + reportName);
}
