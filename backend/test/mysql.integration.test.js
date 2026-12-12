import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { build, parse } from 'node-xlsx';
import { headers } from '../src/imports.js';

const base = process.env.INVENTORY_LEGACY_TEST_URL;
const admin = process.env.INVENTORY_LEGACY_TEST_USERNAME || 'admin';
const password = process.env.INVENTORY_LEGACY_TEST_PASSWORD;
const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function request(path, { body, cookie, headers: extra, method = 'GET' } = {}) {
  const raw = Buffer.isBuffer(body);
  const response = await fetch(base + '/api' + path, {
    method, redirect: 'error',
    headers: { ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': raw ? xlsx : 'application/json' }), ...extra },
    body: raw ? body : JSON.stringify(body),
  });
  const type = response.headers.get('content-type') ?? '';
  const json = type.includes('json') ? await response.json() : null;
  const workbook = type.includes(xlsx) ? Buffer.from(await response.arrayBuffer()) : null;
  return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], json, workbook };
}

test('Excel to stock ledger, role gates, reversals and concurrent issues on MySQL',
  { skip: !base, timeout: 30000 }, async () => {
    assert.ok(password, 'Provide INVENTORY_LEGACY_TEST_PASSWORD for the disposable MySQL application.');
    const target = new URL(base);
    assert.ok(target.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) &&
      !target.username && !target.password && target.pathname === '/' && !target.search && !target.hash,
    'Use a loopback origin for the disposable legacy harness.');
    const attestation = await fetch(new URL('/api/health/test-database', target), { redirect: 'error' });
    assert.equal(attestation.status, 200, 'The legacy harness must expose its verified isolated database identity.');
    const identity = await attestation.json();
    assert.ok(identity.environment === 'integration' && /^javapro_inventory_test(?:_[a-z0-9_]+)?$/.test(identity.database) &&
      /^javapro_test(?:_[a-z0-9_]+)?$/.test(identity.account), 'Refusing writes outside the dedicated MySQL test schema and account.');
    const suffix = randomUUID().slice(0, 8);
    const signIn = await request('/session', { method: 'POST', body: { username: admin, password } });
    assert.equal(signIn.status, 200, JSON.stringify(signIn.json));
    const cookie = signIn.cookie;
    const get = path => request(path, { cookie });
    const post = (path, body) => request(path, { body, method: 'POST', cookie });

    assert.equal((await request('/products')).status, 401);
    const category = 'Machined ' + suffix;
    const location = await post('/locations', { name: 'Shop ' + suffix });
    assert.equal(location.status, 201);
    assert.equal((await post('/categories', { name: category })).status, 201);
    const sku = '000' + suffix.toUpperCase();
    const otherSku = 'SHAFT-' + suffix.toUpperCase();
    const template = await get('/imports/template');
    assert.equal(template.status, 200);
    assert.deepEqual(parse(template.workbook)[0].data[0], headers);
    const file = build([{ name: 'Products', data: [headers,
      [sku, 'Guide pin', category, 'Fixture material', 30, '', '', 6, '', 'Lathe', 1.5, 2],
      [otherSku, 'Guide shaft', category]] }]);
    const previewPath = '/imports/preview?name=products.xlsx';
    const preview = await post(previewPath, file);
    assert.equal(preview.status, 200, JSON.stringify(preview.json));
    assert.deepEqual(preview.json.errors, []);
    assert.equal((await get('/products?q=' + sku)).json.total, 0);
    const batchPath = '/imports/' + preview.json.id + '/commit';
    assert.deepEqual((await post(batchPath)).json, { count: 2, replayed: false });
    assert.deepEqual((await post(batchPath)).json, { count: 2, replayed: true });
    assert.equal((await post(previewPath, file)).json.alreadyCommitted, true);
    const productId = (await get('/products?q=' + sku)).json.products[0].id;
    const otherId = (await get('/products?q=' + otherSku)).json.products[0].id;
    const product = (await get('/products/' + productId)).json;
    assert.equal(product.length_mm, '30.000');
    assert.equal(product.unit_cost, '1.5000');
    const locationId = location.json.id;
    const line = (quantity, id = productId) => ({ productId: id, locationId, quantity });
    const movement = (kind, lines, extras = {}) => ({ kind, lines, requestId: randomUUID(), reason: 'Integration test', ...extras });
    const balance = async id => Number((await get('/products/' + id)).json.stock[0]?.quantity ?? 0);
    const opening = movement('opening', [line(10), line(1, otherId)], { effectiveDate: new Date().toISOString().slice(0, 10) });

    const snapshotFile = build([{ name: 'Opening Stock', data: [['sku', 'location', 'quantity'],
      [sku, location.json.name, 10], [otherSku, location.json.name, 1]] }]);
    const snapshotPath = '/imports/preview?kind=opening&name=opening.xlsx&date=' + opening.effectiveDate;
    const openingPreview = await post(snapshotPath, snapshotFile);
    assert.equal(openingPreview.status, 200, JSON.stringify(openingPreview.json));
    assert.deepEqual(openingPreview.json.errors, []);
    assert.equal(await balance(productId), 0);
    const openingBatch = '/imports/' + openingPreview.json.id + '/commit';
    assert.deepEqual((await post(openingBatch)).json, { count: 2, replayed: false });
    assert.deepEqual((await post(openingBatch)).json, { count: 2, replayed: true });
    assert.equal((await post(snapshotPath, snapshotFile)).json.alreadyCommitted, true);
    assert.equal(await balance(productId), 10);
    assert.equal((await post('/movements', movement('in', [line(5)]))).status, 201);
    const issue = movement('out', [line(4)]);
    const posted = await post('/movements', issue);
    assert.equal(posted.status, 201, JSON.stringify(posted.json));
    assert.equal(await balance(productId), 11);
    assert.equal((await post('/movements', movement('out', [line(12)]))).status, 409);
    const rejected = movement('out', [line(3), line(2, otherId)]);
    assert.equal((await post('/movements', rejected)).status, 409);
    assert.equal(await balance(productId), 11);
    assert.equal(await balance(otherId), 1);
    const replay = await post('/movements', issue);
    assert.deepEqual(replay.json, { id: posted.json.id, replayed: true });
    assert.equal((await post('/movements', { ...issue, lines: [line(2)] })).status, 409);
    assert.equal(await balance(productId), 11);
    assert.equal((await post('/movements', { ...opening, requestId: randomUUID() })).status, 409);

    const [first, second] = await Promise.all([post('/movements', movement('out', [line(1, otherId)])),
      post('/movements', movement('out', [line(1, otherId)]))]);
    assert.deepEqual([first.status, second.status].sort(), [201, 409]);
    assert.equal(await balance(otherId), 0);

    const staffUsername = 'staff-' + suffix;
    const staffPassword = randomUUID();
    assert.equal((await post('/users', { username: staffUsername, password: staffPassword, role: 'staff' })).status, 201);
    const staff = await request('/session', { method: 'POST', body: { username: staffUsername, password: staffPassword } });
    assert.equal(staff.status, 200);
    assert.equal((await request('/movements', { method: 'POST', cookie: staff.cookie, body: opening })).status, 403);
    assert.equal((await request('/imports/template', { cookie: staff.cookie })).status, 403);
    assert.equal((await request('/account/password', { method: 'PUT', cookie: staff.cookie,
      body: { current: 'incorrect', replacement: randomUUID() } })).status, 400);
    const newStaffPassword = randomUUID();
    assert.equal((await request('/account/password', { method: 'PUT', cookie: staff.cookie,
      body: { current: staffPassword, replacement: newStaffPassword } })).status, 204);
    assert.equal((await request('/session', { method: 'POST', body: { username: staffUsername, password: staffPassword } })).status, 401);

    const reversePath = '/movements/' + posted.json.id + '/reverse';
    const reversal = { requestId: randomUUID(), reason: 'Correct issue' };
    assert.equal((await post(reversePath, reversal)).status, 201);
    assert.equal((await post(reversePath, reversal)).json.replayed, true);
    assert.equal((await post(reversePath, { ...reversal, requestId: randomUUID() })).status, 409);
    assert.equal(await balance(productId), 15);
    const history = (await get('/movements')).json.movements;
    assert.ok(history.some(row => row.reversal_of === posted.json.id));
    assert.ok(history.some(row => row.id === posted.json.id && row.reversed_by));
    const reconciliation = (await get('/reports/reconciliation')).json.filter(row => row.sku === sku || row.sku === otherSku);
    assert.deepEqual(reconciliation.map(row => [Number(row.balance), Number(row.ledger_quantity)]), [[15, 15], [0, 0]]);
    const dashboard = await get('/dashboard');
    assert.equal(dashboard.status, 200, JSON.stringify(dashboard.json));
    assert.ok(Number(dashboard.json.products) >= 2);
  });
