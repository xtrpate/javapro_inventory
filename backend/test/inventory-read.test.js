import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { db } from '../src/db.js';
import { inventoryReadRouter } from '../src/inventory-read.js';

test('read-only inventory returns recorded balances and leaves unimplemented metrics absent', async t => {
  const reads = [];
  t.mock.method(db, 'execute', async (sql, params) => {
    reads.push(sql);
    if (sql.includes('FROM sessions')) return [[{ id: 1, username: 'test-user', role: 'staff' }]];
    assert.match(sql, /FROM stock_balances b/);
    assert.deepEqual(params, [null, null]);
    return [[]];
  });
  t.mock.method(db, 'query', async sql => {
    reads.push(sql);
    if (sql.includes('COUNT(*) AS products')) return [[{ products: '3' }]];
    if (sql.includes('SUM(b.quantity)') || sql.includes('FROM stock_movements')) return [[]];
    throw new Error('Unexpected inventory query');
  });
  const app = express();
  app.use(inventoryReadRouter());
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ error: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const headers = { Cookie: 'javapro_session=' + 'a'.repeat(64) };
  assert.equal((await fetch(base + '/stock')).status, 401);
  const stock = await fetch(base + '/stock', { headers });
  assert.equal(stock.status, 200);
  assert.deepEqual(await stock.json(), []);
  const dashboard = await fetch(base + '/dashboard', { headers });
  assert.equal(dashboard.status, 200);
  assert.deepEqual(await dashboard.json(), { products: '3', stock: [], activity: [] });
  assert.equal((await fetch(base + '/movements', { method: 'POST', headers })).status, 404);
  assert.ok(reads.every(sql => sql.startsWith('SELECT')));
});
