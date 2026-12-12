import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { catalogueProductInput, catalogueRouter, newProductInput } from '../src/catalogue.js';
import { db } from '../src/db.js';

const angle = { sku: '000a-08', name: 'Angle test', categoryId: '1', locationId: '2', materialForm: 'angle_bar',
  stockUnit: 'lengths', remnantTracking: true, materialGrade: 'A36', length_mm: '1000.001', width_mm: '30.250',
  second_leg_mm: '24.125', thickness_mm: '3.000', unitCost: '12.34', reorderLevel: '8' };

test('catalogue input preserves exact text SKU, decimal values, and second-leg mapping', () => {
  const result = catalogueProductInput(angle);
  assert.equal(result.values[0], '000a-08');
  assert.deepEqual(result.values.slice(9, 16), ['1000.001', '30.250', null, null, '3.000', null, '24.125']);
  assert.deepEqual(result.values.slice(-2), ['12.34', 8]);
});

test('catalogue input refuses quantity edits, unsupported packaging, and invalid specifications', () => {
  for (const [input, message] of [
    [{ ...angle, initial_quantity: 15 }, /Stock changes/],
    [{ ...angle, stockUnit: 'boxes' }, /quantity-per-box/],
    [{ ...angle, width_mm: '0.000' }, /positive/],
    [{ ...angle, thickness_mm: '24.125' }, /smaller than both legs/],
    [{ ...angle, second_leg_mm: null }, /required/],
    [{ ...angle, height_mm: '10' }, /does not apply/],
    [{ ...angle, materialForm: 'other' }, /measurable form/],
  ]) assert.throws(() => catalogueProductInput(input), { status: 400, message });
  const round = { ...angle, materialForm: 'round_pipe', width_mm: '', thickness_mm: '', second_leg_mm: '', diameter_mm: '10', wall_thickness_mm: '5' };
  assert.throws(() => catalogueProductInput(round), /half the outside/);
});

test('product registration requires a location and accepts optional whole receipt quantities', () => {
  assert.equal(newProductInput({ ...angle, quantity: '7' }).count, 7);
  assert.equal(newProductInput({ ...angle, quantity: '' }).count, 0);
  assert.equal(newProductInput(angle).count, 0);
  for (const quantity of [-1, '1.25', 1.25, 'NaN', '1e3', Infinity, null, false, 2147483648]) {
    assert.throws(() => newProductInput({ ...angle, quantity }), { status: 400, message: /Quantity/ });
  }
  assert.throws(() => newProductInput({ ...angle, quantity: 0, locationId: '' }), { field: 'locationId' });
  assert.throws(() => newProductInput({ ...angle, quantity: 1, requestId: 'invalid-request' }), /Request ID/);
  assert.throws(() => catalogueProductInput({ ...angle, quantity: 0 }), /Stock changes/);
});

test('catalogue applies text and precision boundaries while preserving unchanged legacy fields', () => {
  assert.equal(catalogueProductInput({ ...angle, sku: '  A−Ø/1  ', name: 'x'.repeat(150), description: 'x'.repeat(500),
    unitCost: '0.00', reorderLevel: '0' }).values[0], 'A−Ø/1');
  for (const [key, value] of [['name', '  '], ['sku', 'x'.repeat(51)], ['materialGrade', 'x'.repeat(101)], ['machinery', 'x'.repeat(151)],
    ['description', 'x'.repeat(501)], ['unitCost', '12.3456'], ['unitCost', ''], ['unitCost', []],
    ['categoryId', '0x1'], ['locationId', '2e0'], ['reorderLevel', '1e2'], ['materialForm', '']]) {
    assert.throws(() => catalogueProductInput({ ...angle, [key]: value }), { status: 400, field: key });
  }
  const legacy = { sku: 'x'.repeat(60), category_id: 1, name: angle.name, default_location_id: null, unit_cost: '1.2345',
    material_form: null, stock_unit: 'pieces', remnant_tracking_enabled: 0, height_mm: '2.000' };
  const update = { sku: legacy.sku, categoryId: '1', name: 'Edited', locationId: '', unitCost: '1.2345',
    materialForm: '', stockUnit: 'pieces', remnantTracking: false, active: true };
  const result = catalogueProductInput(update, legacy);
  assert.equal(result.values[0], legacy.sku);
  assert.equal(result.values[11], '2.000');
  assert.equal(result.values.at(-2), '1.2345');
  assert.equal(result.specificationChanged, false);
  assert.equal(catalogueProductInput({ ...update, unitCost: '' }, { ...legacy, unit_cost: null }).values.at(-2), null);
  assert.throws(() => catalogueProductInput({ ...update, materialForm: 'angle_bar' }, legacy), { field: 'height_mm' });
});

test('hollow-section validation uses width for square tube and both sides for rectangular tube', () => {
  const pipe = { sku: 'PIPE', name: 'Hollow section', categoryId: '1', locationId: '2', unitCost: '0',
    stockUnit: 'lengths', materialGrade: 'A36', remnantTracking: true, materialForm: 'square_tube',
    length_mm: '100', width_mm: '20', wall_thickness_mm: '9.999' };
  assert.doesNotThrow(() => catalogueProductInput(pipe));
  assert.throws(() => catalogueProductInput({ ...pipe, wall_thickness_mm: '10' }), { field: 'wall_thickness_mm' });
  assert.throws(() => catalogueProductInput({ ...pipe, materialForm: 'rectangular_tube', height_mm: '10' }), { field: 'wall_thickness_mm' });
});

test('recorded Other and Round Bar forms validate changed dimensions without rewriting the form', () => {
  for (const form of ['Other', 'Round Bar']) {
    const stored = { material_form: form, category_id: 1, default_location_id: 2,
      stock_unit: 'pieces', remnant_tracking_enabled: 0, diameter_mm: '20.000', unit_cost: null };
    const body = { sku: 'RECORDED', name: 'Recorded material', categoryId: '1', locationId: '2', active: true,
      materialForm: form, remnantTracking: false, stockUnit: 'pieces', diameter_mm: '22.125', unitCost: '' };
    const update = catalogueProductInput(body, stored);
    assert.equal(update.values[5], form);
    assert.equal(update.values[12], '22.125');
    assert.equal(update.specificationChanged, true);
    assert.throws(() => catalogueProductInput({ ...body, diameter_mm: '0' }, stored), { field: 'diameter_mm' });
    assert.throws(() => catalogueProductInput({ ...body, remnantTracking: true }, stored), { field: 'materialForm' });
    if (form === 'Round Bar') assert.throws(() => catalogueProductInput({ ...body, width_mm: '5' }, stored), { field: 'width_mm' });
  }
});

test('catalogue routes enforce administrator writes and keep product status changes out of the ledger', async t => {
  let role = 'staff';
  let posted = false;
  const writes = [];
  const execute = async (sql, args) => {
    if (sql.includes('FROM sessions')) return [[{ id: 1, username: 'fixture', role }]];
    if (sql.includes('stock_movement_lines')) return [[{ posted, tracked: false }]];
    if (sql.startsWith('SELECT sku,name')) return [[{ sku: angle.sku, name: angle.name, category_id: 1, default_location_id: 2, stock_unit: 'lengths',
      material_form: 'angle_bar', material_grade: 'A36', remnant_tracking_enabled: true }]];
    if (sql.includes('FOR SHARE')) return [[{ id: args[0] }]];
    if (/^(UPDATE|INSERT)/.test(sql)) {
      writes.push({ sql, args });
      return [{ insertId: 72, affectedRows: 1 }];
    }
    throw new Error('Unexpected query');
  };
  t.mock.method(db, 'execute', execute);
  t.mock.method(db, 'getConnection', async () => ({ async beginTransaction() {}, async commit() {}, async rollback() {}, release() {}, execute }));
  const app = express();
  app.use(express.json(), catalogueRouter());
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ error: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  const request = (path, method, payload, signed = true) => fetch(url + path, {
    method, headers: { 'Content-Type': 'application/json', ...(signed ? { Cookie: 'javapro_session=' + 'a'.repeat(64) } : {}) },
    body: JSON.stringify(payload),
  });
  assert.equal((await request('/products/7/status', 'PATCH', { active: false }, false)).status, 401);
  assert.equal((await request('/products/7/status', 'PATCH', { active: false })).status, 403);
  assert.deepEqual(writes, []);
  role = 'admin';
  for (const [table, name] of [['categories','Named category'], ['locations','Named location']]) {
    assert.equal((await request('/' + table, 'POST', { name })).status, 201);
    assert.equal((await request('/' + table + '/72', 'PATCH', { name, active: false })).status, 204);
    assert.equal((await request('/' + table + '/72', 'PATCH', { name, active: true })).status, 204);
  }
  assert.equal((await request('/products/7/status', 'PATCH', { active: false })).status, 204);
  assert.equal((await request('/products/7/status', 'PATCH', { active: true })).status, 204);
  assert.deepEqual(writes.at(-1).args, [true, 7]);
  const created = await request('/products', 'POST', angle);
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { id: 72 });
  assert.match(writes.at(-1).sql, /INSERT INTO products/);
  assert.equal((await request('/products/72', 'PUT', { ...angle, active: true, thickness_mm: '4.100' })).status, 204);
  assert.match(writes.at(-1).sql, /UPDATE products SET .*second_leg_mm=/);
  posted = true;
  assert.equal((await request('/products/72', 'PUT', { ...angle, active: true, stockUnit: 'sheets' })).status, 409);
  assert.ok(writes.every(call => !/stock_balances|stock_movements/i.test(call.sql)));
});
