import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeDashboard } from '../src/dashboard.js';

test('dashboard reconciles status, values and exclusive unit averages', () => {
  const output = summarizeDashboard([
    { category_id: 1, category: 'A', unit: 'pieces', products: '3', initialized: '2', quantity: '10', out_count: '1',
      low_count: '1', missing_costs: '1', priced_stock: '1', value_scaled: '123450' },
    { category_id: 1, category: 'A', unit: 'lengths', products: '2', initialized: '2', quantity: '6', out_count: '1',
      low_count: '0', missing_costs: '0', priced_stock: '1', value_scaled: '300000' },
    { category_id: 2, category: 'B', unit: 'pieces', products: '1', initialized: '1', quantity: '1', out_count: '0',
      low_count: '1', missing_costs: '0', priced_stock: '1', value_scaled: '50' },
  ]);
  assert.deepEqual(output.distribution, { healthy: 1, low: 2, out: 2, notInitialized: 1 });
  assert.equal(output.products, 6);
  assert.equal(output.stockHealth, 20);
  assert.equal(output.missingCosts, 1);
  assert.equal(output.totalValue, '42.3500');
  assert.deepEqual(output.categories.map(row => [row.name, row.value]), [['A', '42.3450'], ['B', '0.0050']]);
  assert.deepEqual(output.averages, [{ unit: 'lengths', average: '3.00' }, { unit: 'pieces', average: '3.67' }]);
  assert.equal(summarizeDashboard([]).stockHealth, null);
});
