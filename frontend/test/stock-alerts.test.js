import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFixtures, demoDate } from '../src/prototype/fixtures.js';
import { createDemoService, stockRows } from '../src/prototype/service.js';
import { orderedStockAlerts } from '../src/prototype/stockAlerts.js';

function setup(seed = createFixtures()) {
  let raw = JSON.stringify(seed);
  const storage = { getItem: () => raw, setItem: (_key, next) => { raw = next; } };
  return { storage, service: createDemoService(storage) };
}

function component(service, { initial_quantity = 15, reorder_level = 8 } = {}) {
  service.save('products', { sku: 'ALERT-TEST', name: 'Test Bearings', category_id: 4, location_id: 4,
    active: true, initial_quantity, reorder_level, unit: 'pieces' });
  return service.getSnapshot().products.at(-1);
}

const entries = (service, product) => service.getSnapshot().stockAlerts.filter(alert => alert.productId === product.id);
const current = (service, product) => entries(service, product).find(alert => !alert.resolvedAt);
const post = (service, product, kind, quantity, location_id = product.location_id) => service.post({
  requestId: crypto.randomUUID(), kind, date: demoDate(), reason: 'Fixture issue',
  lines: [{ product_id: product.id, location_id, quantity }],
});

test('initial alerts match the product-level stock list and survive reload with the original IDs', () => {
  const seed = createFixtures();
  const { service, storage } = setup(seed);
  const active = service.getSnapshot().stockAlerts;
  const stock = stockRows(service.getSnapshot());
  assert.equal(active.length, stock.filter(row => row.status !== 'In Stock').length);
  assert.ok(active.some(alert => alert.type === 'LOW_STOCK'));
  assert.ok(active.some(alert => alert.type === 'OUT_OF_STOCK'));
  assert.equal(orderedStockAlerts(active)[0].type, 'OUT_OF_STOCK');
  for (const alert of active) {
    const row = stock.find(product => product.id === alert.productId);
    assert.equal(alert.available, row.quantity);
    assert.equal(alert.reorderLevel, row.reorder_level);
  }
  assert.deepEqual(createDemoService(storage).getSnapshot().stockAlerts, active);
  assert.deepEqual(service.getSnapshot().movements, seed.movements);
});

test('threshold crossings, escalation, read status, partial and complete restocks, and new episodes persist', () => {
  const { service, storage } = setup();
  const product = component(service);
  assert.equal(current(service, product), undefined);
  post(service, product, 'out', 10);
  const low = current(service, product);
  assert.equal(low.type, 'LOW_STOCK');
  service.readStockAlerts(low.id);
  post(service, product, 'out', 2);
  assert.equal(current(service, product).id, low.id);
  assert.ok(current(service, product).readAt);
  assert.equal(current(service, product).available, 3);
  post(service, product, 'out', 3);
  assert.equal(current(service, product).type, 'OUT_OF_STOCK');
  assert.equal(current(service, product).readAt, null);
  assert.equal(entries(service, product).length, 1);
  post(service, product, 'in', 8, 1);
  assert.equal(current(service, product).type, 'LOW_STOCK');
  assert.equal(current(service, product).available, 8);
  post(service, product, 'in', 12);
  assert.equal(current(service, product), undefined);
  const old = entries(createDemoService(storage), product)[0];
  assert.ok(old.resolvedAt);
  post(service, product, 'out', 12);
  assert.notEqual(current(service, product).id, old.id);
  assert.equal(current(service, product).readAt, null);
  assert.equal(entries(service, product).length, 2);
});

test('returns, reorder level and activation reevaluate stock without affecting unrelated alerts', () => {
  const { service, storage } = setup();
  const product = component(service);
  const unrelated = service.getSnapshot().stockAlerts[0];
  const issue = post(service, product, 'out', 12).movement;
  service.returnMaterial({ requestId: crypto.randomUUID(), issueId: 'full-' + issue.id, lineId: '1',
    selection: { issueId: 'full-' + issue.id, lineId: '1', ranges: [[1, 6]] },
    date: demoDate(), kind: 'unused', locationId: product.location_id, condition: 'Good', actorId: 1 });
  assert.equal(current(service, product), undefined);
  service.save('products', { ...product, reorder_level: 9 });
  assert.equal(current(service, product).available, 9);
  const before = service.getSnapshot();
  service.readStockAlerts();
  const after = createDemoService(storage).getSnapshot();
  assert.ok(after.stockAlerts.every(alert => alert.readAt));
  assert.equal(current(service, product).resolvedAt, null);
  assert.deepEqual(after.movements, before.movements);
  assert.deepEqual(after.products, before.products);
  service.save('products', { ...product, active: false });
  assert.equal(current(service, product), undefined);
  service.save('products', { ...product, active: true, reorder_level: 9 });
  assert.equal(current(service, product).readAt, null);
  assert.deepEqual(service.getSnapshot().stockAlerts.find(alert => alert.id === unrelated.id),
    { ...unrelated, readAt: after.stockAlerts.find(alert => alert.id === unrelated.id).readAt });
});

test('reusable remnants do not mask zero full-sized stock and inactive products do not alert', () => {
  const seed = createFixtures();
  const product = seed.products[0];
  seed.movements = seed.movements.map(movement => ({ ...movement, lines: movement.lines.filter(line => line.product_id !== product.id) }));
  seed.remnants.push({ id: 'test-remnant', status: 'available', location_id: product.location_id, material: { product_id: product.id } });
  const { service } = setup(seed);
  assert.equal(current(service, product).type, 'OUT_OF_STOCK');
  assert.equal(current(service, product).available, 0);
  const inactive = { ...product, active: false };
  service.save('products', inactive);
  assert.equal(current(service, product), undefined);
});
