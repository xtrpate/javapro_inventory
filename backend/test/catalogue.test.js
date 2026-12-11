import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { catalogueProductInput, catalogueRouter } from '../src/catalogue.js';
import { db } from '../src/db.js';

const angle = { sku: '000a-08', name: 'Angle test', categoryId: '1', locationId: '2', materialForm: 'angle_bar',
  stockUnit: 'lengths', remnantTracking: true, materialGrade: 'A36', length_mm: '1000.001', width_mm: '30.250',
  second_leg_mm: '24.125', thickness_mm: '3.000', unitCost: '12.3456', reorderLevel: '8' };

test('catalogue input preserves exact text SKU, decimal values, and second-leg mapping', () => {
  const result = catalogueProductInput(angle);
  assert.equal(result.values[0], '000a-08');
  assert.deepEqual(result.values.slice(9, 16), ['1000.001', '30.250', null, null, '3.000', null, '24.125']);
  assert.deepEqual(result.values.slice(-2), ['12.3456', 8]);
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

test('catalogue routes enforce administrator writes and keep product status changes out of the ledger', async t => {
  let role = 'staff';
  let posted = false;
  const writes = [];
  const execute = async (sql, args) => {
    if (sql.includes('FROM sessions')) return [[{ id: 1, username: 'fixture', role }]];
    if (sql.includes('stock_movement_lines')) return [[{ posted }]];
    if (sql.startsWith('SELECT sku,name')) return [[{ sku: angle.sku, name: angle.name, category_id: 1, default_location_id: 2, stock_unit: 'lengths' }]];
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
