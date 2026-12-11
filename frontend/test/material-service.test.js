import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtures, demoDate } from '../src/prototype/fixtures.js';
import { matchingCut } from '../src/prototype/materialGeometry.js';
import { issueList, returnAllowance } from '../src/prototype/materialLedger.js';
import { nextReference } from '../src/prototype/referenceNumbers.js';
import { availableAt, balancesFor, createDemoService, inventoryRows, prepareMovement, stockRows, storageKey } from '../src/prototype/service.js';

function memoryStorage(raw = null) {
  return { getItem: () => raw, setItem: (key, value) => { assert.equal(key, storageKey); raw = value; } };
}

const transaction = fields => ({ requestId: crypto.randomUUID(), date: demoDate(), ...fields });
const movement = (kind, quantity, fields = {}, product = 1, location = 1) => transaction({
  kind, reason: 'Test fabrication', lines: [{ product_id: product, location_id: location, quantity }], ...fields,
});
const stock = (service, product = 1, location = 1) => availableAt(balancesFor(service.getSnapshot()), product, location);
const issueByReference = (service, reference) => issueList(service.getSnapshot()).find(row => row.reference === reference);
const remnant = (length, width, locationId = 1) => ({
  length_mm: length, width_mm: width, shape: 'rectangle', condition: 'Good', locationId,
});
const materialReturn = (issue, fields) => transaction({ issueId: issue.id, lineId: '1', piece: 1, ...fields });

test('reconciles legacy numbering and preserves opening records and product specifications', () => {
  const historical = createFixtures();
  historical.movements[1].reference = 'IN-001';
  historical.movements[3].reference = 'in-000005';
  const legacyProduct = historical.products[18];
  legacyProduct.thickness_mm = legacyProduct.wall_mm;
  delete legacyProduct.form;
  delete legacyProduct.wall_mm;
  historical.referenceCounters = { IN: '4', OUT: 'bad', RET: 2 };
  historical.remnantSequence = 7;
  const storage = memoryStorage(JSON.stringify(historical));
  let service = createDemoService(storage);
  assert.deepEqual(service.getSnapshot().movements, historical.movements);
  assert.equal(service.getSnapshot().products[18].thickness_mm, legacyProduct.thickness_mm);
  assert.equal(stock(service), 30);
  assert.equal(nextReference(service.getSnapshot(), 'REM'), 'REM-000008');
  assert.equal(nextReference(service.getSnapshot(), 'RET'), 'RET-000003');
  assert.equal(service.post(movement('in', 1)).reference, 'IN-000006');
  service = createDemoService(storage);
  assert.deepEqual(service.getSnapshot().movements.slice(0, 4), historical.movements);
  assert.equal(stock(service), 31);
  assert.equal(nextReference(service.getSnapshot(), 'IN'), 'IN-000007');
});

test('validates all receipt and release lines before advancing a sequence', () => {
  const service = createDemoService(memoryStorage());
  const initial = movement('in', 10, { receiptType: 'initial' }, 1, 2);
  const proposed = prepareMovement(service.getSnapshot(), initial);
  assert.equal(proposed.reference, 'IN-000001');
  assert.equal(nextReference(service.getSnapshot(), 'IN'), proposed.reference);
  assert.equal(service.post(initial).reference, 'IN-000001');
  assert.equal(stock(service, 1, 2), 10);
  assert.throws(() => service.post(initial), /already recorded/);
  assert.throws(() => service.post(movement('in', 1, { receiptType: 'initial' }, 1, 2)), /already has a movement/);
  assert.throws(() => service.post(movement('in', 1, { receiptType: 'other', remarks: ' ' })), /reason in Remarks/);
  const invalid = movement('in', 5);
  invalid.lines.push({ product_id: 1, location_id: 2, quantity: '1.5' });
  assert.throws(() => service.post(invalid), /whole-piece quantity/);
  assert.equal(stock(service), 30);
  assert.equal(nextReference(service.getSnapshot(), 'IN'), 'IN-000002');
  assert.equal(service.post(movement('in', 5, { receiptType: 'other', remarks: 'Approved transfer from non-stock samples',
    externalReference: 'DOC-12', reference: 'IN-999999' })).reference, 'IN-000002');
  assert.equal(service.getSnapshot().movements.at(-1).externalReference, 'DOC-12');
  assert.equal(stock(service), 35);
  assert.throws(() => service.post(movement('out', 36)), /only 35 pieces/);
  assert.equal(nextReference(service.getSnapshot(), 'OUT'), 'OUT-000001');
  service.post(movement('out', 10, {}, 1, 2));
  assert.equal(stock(service, 1, 2), 0);
  assert.throws(() => service.post(movement('in', 10, { receiptType: 'initial' }, 1, 2)), /already has a movement/);
});

test('shares OUT and inventory records, enforces planar allowances, and retains child IDs after reload', () => {
  const storage = memoryStorage();
  const service = createDemoService(storage);
  const out = service.post(movement('out', 2));
  const issue = issueByReference(service, out.reference);
  const cuts = [remnant(900, 600), remnant(800, 400), remnant(500, 300)];
  assert.throws(() => service.returnMaterial(materialReturn(issue,
    { kind: 'reusable', remnants: [remnant(900, -1)] })), /greater than zero/);
  assert.throws(() => service.returnMaterial(materialReturn(issue,
    { kind: 'reusable', remnants: [remnant(99999, 100)] })), /at most/);
  assert.throws(() => service.returnMaterial(materialReturn(issue,
    { kind: 'reusable', manual: true, remnants: [remnant(2000, 1220), remnant(2000, 1220)] })), /remaining allowance/);
  assert.equal(service.getSnapshot().remnants.length, 0);
  assert.equal(nextReference(service.getSnapshot(), 'RET'), 'RET-000001');
  assert.equal(nextReference(service.getSnapshot(), 'REM'), 'REM-000001');

  const returned = service.returnMaterial(materialReturn(issue, { kind: 'reusable', manual: true, remnants: cuts }));
  assert.equal(returned.reference, 'RET-000001');
  const rows = inventoryRows(service.getSnapshot());
  const available = rows.filter(row => row.remnant);
  assert.deepEqual(available.map(row => row.code), ['REM-000001', 'REM-000002', 'REM-000003']);
  assert.equal(stock(service), 28);
  const original = available[0].remnant;
  const releaseDraft = transaction({ reason: 'Fixture', ids: [original.id] });
  assert.equal(service.releaseRemnants(releaseDraft).reference, 'OUT-000002');
  assert.throws(() => service.releaseRemnants(releaseDraft), /already recorded/);
  assert.throws(() => service.releaseRemnants({ ...releaseDraft, requestId: crypto.randomUUID() }), /no longer available/);
  assert.equal(inventoryRows(service.getSnapshot()).filter(row => row.remnant).length, 2);
  const remnantIssue = issueByReference(service, 'OUT-000002');
  service.returnMaterial(materialReturn(remnantIssue, { kind: 'reusable', remnants: [remnant(600, 400)] }));
  const restored = createDemoService(storage);
  const data = restored.getSnapshot();
  assert.equal(data.remnants.find(row => row.id === original.id).status, 'replaced');
  assert.equal(data.remnants.find(row => row.code === 'REM-000004').parentId, original.id);
  assert.equal(inventoryRows(data).filter(row => row.remnant).length, 3);
  assert.equal(nextReference(data, 'REM'), 'REM-000005');
  assert.equal(nextReference(data, 'OUT'), 'OUT-000003');
  assert.equal(nextReference(data, 'RET'), 'RET-000003');
  assert.equal(stock(restored), 28);
  assert.equal(stockRows(data).find(row => row.id === 1).quantity, 28);
  assert.equal(returnAllowance(data, { issueId: issue.id, lineId: '1', piece: 2 }).used.length, 0);
});

test('conserves linear stock and prevents changes to inherited cross-sections', () => {
  const service = createDemoService(memoryStorage());
  const issued = service.post(movement('out', 1, {}, 19, 3));
  const pipe = issueByReference(service, issued.reference);
  assert.throws(() => service.returnMaterial(materialReturn(pipe,
    { kind: 'reusable', remnants: [{ ...remnant(4000, null, 3), diameter_mm: 50 }] })), /cross-section/);
  assert.throws(() => service.returnMaterial(materialReturn(pipe,
    { kind: 'reusable', manual: true, remnants: [remnant(4000, null, 3), remnant(3000, null, 3)] })), /remaining allowance/);
  service.returnMaterial(materialReturn(pipe, { kind: 'reusable', remnants: [remnant(4000, null, 3)],
    extra: { kind: 'loss', amount: 2000, reason: 'Trim and consumed section' } }));
  const data = service.getSnapshot();
  assert.equal(data.returns.at(-1).remaining, 0);
  assert.equal(data.remnants[0].material.wall_mm, 3.91);
  assert.equal(matchingCut(data.remnants[0].material, { diameter_mm: 60.3, wall_mm: 3.91, length_mm: 3990, allowance: 10 }), 'candidate');
  assert.equal(matchingCut(data.remnants[0].material, { length_mm: 4000, allowance: 1 }), null);
  assert.equal(stock(service, 19, 3), 16);
  assert.throws(() => service.returnMaterial(materialReturn(pipe, { kind: 'unused' })), /fully reconciled/);
});

test('keeps a nine-sheet balance below reorder through a half-sheet return and metadata edit', () => {
  const service = createDemoService(memoryStorage());
  service.save('products', {
    ...service.getSnapshot().products[3], id: undefined, sku: 'TEST-SHEET', material: '304', reorder_level: 10,
  });
  const { id } = service.getSnapshot().products.at(-1);
  service.post(movement('in', 10, { receiptType: 'initial' }, id, 2));
  const released = service.post(movement('out', 1, {}, id, 2));
  const issue = issueByReference(service, released.reference);
  service.returnMaterial(materialReturn(issue, { kind: 'reusable', remnants: [remnant(1220, 1220, 2)] }));
  const halfSheet = service.getSnapshot().remnants[0];
  const metadata = transaction({ kind: 'metadata', condition: 'Surface marks', locationId: 1, reason: 'Moved for inspection' });
  assert.equal(service.changeRemnant(halfSheet.id, metadata).reference, 'META-000001');
  assert.equal(inventoryRows(service.getSnapshot()).find(row => row.remnant).location.id, 1);
  assert.equal(service.returnMaterial(materialReturn(issue, { kind: 'scrap', reconcile: true,
    reason: 'Other half was unusable' })).reference, 'RET-000002');
  const data = service.getSnapshot();
  assert.equal(data.returns.at(-1).remaining, 0);
  assert.equal(stock(service, id, 2), 9);
  assert.equal(stockRows(data).find(row => row.id === id).status, 'Low Stock');
  assert.equal(inventoryRows(data).filter(row => row.remnant).length, 1);
});

test('refreshes stale writers and keeps incompatible local data intact', () => {
  const storage = memoryStorage();
  const first = createDemoService(storage);
  const second = createDemoService(storage);
  assert.equal(nextReference(first.getSnapshot(), 'IN'), 'IN-000001');
  assert.equal(nextReference(second.getSnapshot(), 'IN'), 'IN-000001');
  assert.equal(first.post(movement('in', 1)).reference, 'IN-000001');
  assert.equal(second.post(movement('in', 1)).reference, 'IN-000002');
  assert.equal(first.post(movement('out', 31)).reference, 'OUT-000001');
  assert.throws(() => second.post(movement('out', 2)), /only 1 piece available/);
  const invalid = JSON.stringify({ ...createFixtures(), remnants: [null] });
  const corrupt = memoryStorage(invalid);
  const safe = createDemoService(corrupt);
  assert.equal(safe.post(movement('in', 1)).persisted, false);
  assert.equal(corrupt.getItem(), invalid);
});

test('creates product and opening boxes atomically and protects the posted unit', () => {
  const storage = memoryStorage();
  let service = createDemoService(storage);
  const original = service.getSnapshot();
  const initialStorage = storage.getItem();
  const draft = { sku: 'BOX-BOLTS', name: 'Box of hex bolts', category_id: 4, location_id: 4,
    reorder_level: 2, active: true, unit: 'boxes', initial_quantity: 3 };
  assert.throws(() => service.save('products', draft), /quantity per box/);
  assert.throws(() => service.save('products', { ...draft, quantity_per_box: 100, initial_quantity: '1.5' }), /whole starting quantity/);
  assert.deepEqual(service.getSnapshot(), original);
  assert.equal(storage.getItem(), initialStorage);
  assert.equal(service.save('products', { ...draft, quantity_per_box: 100 }).reference, 'IN-000001');
  service = createDemoService(storage);
  const product = service.getSnapshot().products.at(-1);
  assert.equal(product.unit, 'boxes');
  assert.equal(product.quantity_per_box, 100);
  assert.equal(product.initial_quantity, undefined);
  assert.equal(stock(service, product.id, 4), 3);
  assert.equal(service.getSnapshot().movements.at(-1).receiptType, 'initial');
  assert.throws(() => service.save('products', { ...product, quantity_per_box: 200 }), /fixed after a stock movement/);
  assert.throws(() => service.save('products', { ...product, initial_quantity: 4 }), /use stock in/i);
});
