import assert from 'node:assert/strict';
import test from 'node:test';
import { demoDate } from '../src/prototype/fixtures.js';
import { issuedPieceLedger, issueList, returnAllowance } from '../src/prototype/materialLedger.js';
import { countPieces } from '../src/prototype/pieceRanges.js';
import { availableAt, balancesFor, createDemoService } from '../src/prototype/service.js';

const request = () => ({ date: demoDate(), requestId: crypto.randomUUID() });
const balance = (service, product = 21, location = 4) => availableAt(balancesFor(service.getSnapshot()), product, location);
function setup() {
  let stored = null;
  const storage = { getItem: () => stored, setItem: (_key, value) => { stored = value; } };
  return { service: createDemoService(storage), storage };
}
function issue(service, quantity, product = 21, location = 4) {
  const { movement } = service.post({ ...request(), kind: 'out', reason: 'Bulk return test',
    lines: [{ product_id: product, location_id: location, quantity }] });
  return issueList(service.getSnapshot()).find(row => row.reference === movement.reference);
}
const draft = (source, ranges, overrides = {}) => ({
  ...request(), issueId: source.id, lineId: '1', kind: 'unused', condition: 'Good', locationId: source.lines[0].location_id,
  selection: { issueId: source.id, lineId: '1', ranges }, ...overrides,
});
const offcut = (length_mm, width_mm) => ({ length_mm, width_mm, shape: 'rectangle', condition: 'Good', locationId: 1 });

test('restores five bearings from one issue in a single posting and retains outstanding allowances', () => {
  const { service, storage } = setup();
  service.save('products', { sku: 'TEST-BEARINGS', name: 'Test Bearings', category_id: 4, location_id: 4,
    reorder_level: 0, active: true, initial_quantity: 30 });
  const id = service.getSnapshot().products.at(-1).id;
  const source = issue(service, 20, id);
  assert.equal(balance(service, id), 10);
  const returned = draft(source, [[2, 4], [7, 8]]);
  const result = service.returnMaterial(returned);
  assert.equal(result.reference, 'RET-000001');
  assert.equal(balance(service, id), 15);
  assert.equal(result.returned.remainingReturnable, 15);
  assert.deepEqual(result.returned.pieceRanges, [[2, 4], [7, 8]]);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].previous, 10);
  assert.equal(result.events[0].balance, 15);
  assert.equal(service.getSnapshot().movements.at(-1).lines[0].quantity, 5);
  assert.equal(service.getSnapshot().remnants.length, 0);
  assert.throws(() => service.returnMaterial(returned), /already recorded/);
  const restored = createDemoService(storage);
  const ledger = issuedPieceLedger(restored.getSnapshot(), source, source.lines[0]);
  assert.equal(ledger.previouslyReturned, 5);
  assert.equal(countPieces(ledger.unused), 15);
  assert.equal(returnAllowance(restored.getSnapshot(), { issueId: source.id, lineId: '1', piece: 7 }).remaining, 0);
  assert.equal(balance(restored, id), 15);
  assert.equal(restored.getSnapshot().returns.length, 1);
});

test('rejects invalid selections, dates, conditions and locations without partially updating stock', () => {
  const { service } = setup();
  const source = issue(service, 20);
  for (const bad of [[], [[0, 0]], [[-1, 1]], [[1.5, 2]], [['1', 2]], [[1, 21]], [[1, 3], [3, 4]]]) {
    const unchanged = service.getSnapshot();
    assert.throws(() => service.returnMaterial(draft(source, bad)), /at least one|invalid piece|only once/);
    assert.equal(service.getSnapshot(), unchanged);
  }
  assert.throws(() => service.returnMaterial(draft(source, [[1, 5]], { selection: { issueId: source.id, lineId: '2', ranges: [[1, 5]] } })), /different Stock Out/);
  assert.throws(() => service.returnMaterial(draft(source, [[1, 5]], { date: demoDate(-1) })), /cannot precede/);
  assert.throws(() => service.returnMaterial(draft(source, [[1, 5]], { locationId: 9000 })), /active storage location/);
  assert.throws(() => service.returnMaterial(draft(source, [[1, 5]], { condition: 'Needs inspection' })), /acceptable condition/);
  assert.throws(() => service.returnMaterial(draft(source, [[1, 5]], { kind: 'reusable' })), /does not support/);
  service.returnMaterial(draft(source, [[1, 5]]));
  const before = service.getSnapshot();
  assert.throws(() => service.returnMaterial(draft(source, [[5, 9]])), /already returned/);
  assert.equal(service.getSnapshot(), before);
  const scrap = service.returnMaterial(draft(source, [[6, 8]], { kind: 'scrap', reason: 'Damaged bearings' }));
  assert.equal(scrap.events[0].amount, 3);
  assert.equal(balance(service), balance({ getSnapshot: () => before }));
  assert.throws(() => service.returnMaterial(draft(source, [[6, 9]])), /already returned or accounted/);
});

test('restores three tracked sheets as whole pieces after physical verification', () => {
  const { service } = setup();
  const source = issue(service, 3, 1, 1);
  assert.throws(() => service.returnMaterial(draft(source, [[1, 3]])), /verify.*physical/i);
  const before = balance(service, 1, 1);
  const result = service.returnMaterial(draft(source, [[1, 3]], { verifyPieces: true }));
  assert.equal(balance(service, 1, 1), before + 3);
  assert.equal(result.created.length, 0);
  assert.equal(result.returned.remainingReturnable, 0);
  assert.equal(returnAllowance(service.getSnapshot(), { issueId: source.id, lineId: '1', piece: 2 }).remaining, 0);
});

test('keeps independent remnant geometry, allowances and lineage in an atomic grouped return', () => {
  const { service, storage } = setup();
  const source = issue(service, 3, 1, 1);
  const before = balance(service, 1, 1);
  const grouped = draft(source, [[1, 2]], { kind: 'reusable', verifyPieces: true,
    details: [{ piece: 1, remnants: [offcut(1000, 600)] }, { piece: 2, remnants: [offcut(3000, 400)] }] });
  assert.throws(() => service.returnMaterial(grouped), /exceeds the issued length/);
  assert.equal(service.getSnapshot().returns.length, 0);
  assert.equal(service.getSnapshot().remnants.length, 0);
  grouped.details[1].remnants[0].length_mm = 1200;
  const result = service.returnMaterial(grouped);
  assert.deepEqual(result.created.map(row => [row.code, row.material.length_mm, row.material.width_mm]),
    [['REM-000001', 1000, 600], ['REM-000002', 1200, 400]]);
  assert.deepEqual(result.created.map(row => row.rootId.split(':').at(-1)), ['1', '2']);
  assert.equal(new Set(result.events.map(row => row.returnId)).size, 1);
  assert.equal(balance(service, 1, 1), before);
  const restored = createDemoService(storage);
  const ledger = issuedPieceLedger(restored.getSnapshot(), source, source.lines[0]);
  assert.equal(ledger.previouslyAccounted, 2);
  assert.equal(ledger.remainingReturnable, 3);
  assert.deepEqual(ledger.unused, [[3, 3]]);
  assert.throws(() => restored.returnMaterial(draft(source, [[1, 1]])), /already returned or accounted/);
  assert.notEqual(...[1, 2].map(piece => returnAllowance(restored.getSnapshot(), { issueId: source.id, lineId: '1', piece }).remaining));
});

test('stores very large interchangeable selections as compact ranges', () => {
  const { service } = setup();
  service.save('products', { sku: 'LARGE-ISSUE', name: 'Large issue', category_id: 4, location_id: 4,
    reorder_level: 0, active: true, initial_quantity: 2000000 });
  const id = service.getSnapshot().products.at(-1).id;
  const source = issue(service, 2000000, id);
  const result = service.returnMaterial(draft(source, [[1, 2000000]]));
  assert.deepEqual(result.returned.pieceRanges, [[1, 2000000]]);
  assert.equal(result.returned.allocations, undefined);
  assert.equal(result.events.length, 1);
  assert.equal(balance(service, id), 2000000);
});
