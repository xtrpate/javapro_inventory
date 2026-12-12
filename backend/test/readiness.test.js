import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { inventoryReadiness, operationalCapabilities } from '../src/readiness.js';
import { configureStockAlerts } from '../src/stock-alerts.js';

test('capability checks report denied grants and signing prerequisites without writing', async () => {
  process.env.INVENTORY_BASELINE_KEY = randomBytes(32).toString('hex');
  configureStockAlerts();
  const reader = {
    async query(sql, parameters) {
      if (sql.startsWith('SELECT EXISTS(')) return [[{ present: 1 }]];
      assert.match(sql, /^EXPLAIN /);
      if (sql.startsWith('EXPLAIN UPDATE ') && parameters[0] === 'products') {
        throw Object.assign(new Error('permission denied'), { code: 'ER_COLUMNACCESS_DENIED_ERROR' });
      }
    },
    async execute(sql) { assert.match(sql, /^EXPLAIN /); },
  };
  const capabilities = await operationalCapabilities(reader, ['products', 'stock_balances']);
  assert.equal(capabilities.catalogue, false);
  assert.equal(capabilities.excelPosting, false);
  assert.equal(capabilities.excelStaging, true);
  assert.equal(capabilities.stockTransactions, true);
  assert.equal(capabilities.stockAlerts, true);

  delete process.env.INVENTORY_BASELINE_KEY;
  const withoutKey = await operationalCapabilities(reader, ['products']);
  assert.equal(withoutKey.excelSigning, false);
  assert.equal(withoutKey.excelStaging, false);
});

test('readiness reports an unavailable connection without including driver details', async () => {
  const connect = async () => { throw new Error('private driver details'); };
  for (const databaseOnly of [true, false]) {
    assert.deepEqual(await inventoryReadiness(databaseOnly, connect), {
      status: 'unavailable', database: 'unavailable', schema: 'unchecked', error: 'The inventory database or schema is unavailable.',
    });
  }
});
