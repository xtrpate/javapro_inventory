import assert from 'node:assert/strict';
import test from 'node:test';
import { dashboardActivity, dashboardRange, dashboardSnapshot } from '../src/prototype/dashboardData.js';
import { createFixtures, demoDate } from '../src/prototype/fixtures.js';
import { issueList } from '../src/prototype/materialLedger.js';
import { createDemoService } from '../src/prototype/service.js';

const transaction = fields => ({ requestId: crypto.randomUUID(), date: demoDate(), ...fields });
const move = (kind, product, location, quantity) => transaction({
  kind, receiptType: 'initial', reason: 'Fixture', lines: [{ product_id: product, location_id: location, quantity }],
});
const remnant = (length, width, locationId) => ({ length_mm: length, width_mm: width, shape: 'rectangle', condition: 'Good', locationId });
const setup = () => {
  let raw = null;
  const storage = { getItem: () => raw, setItem: (_key, next) => { raw = next; } };
  return { storage, service: createDemoService(storage) };
};
const after = service => dashboardSnapshot(service.getSnapshot());
const todayActivity = service => {
  const data = service.getSnapshot();
  return dashboardActivity(data, dashboardRange('today', data));
};

function returnPiece(service, source, fields) {
  const issue = issueList(service.getSnapshot()).find(row => row.reference === source);
  return service.returnMaterial(transaction({ issueId: issue.id, lineId: '1', piece: 1, ...fields }));
}

test('derives product, location, stock alerts and daily activity from successful postings', () => {
  const { service, storage } = setup();
  const before = after(service);
  service.save('products', {
    ...service.getSnapshot().products[3], id: undefined, sku: 'DASH-304', reorder_level: 5,
  });
  const { id } = service.getSnapshot().products.at(-1);
  assert.equal(after(service).registered, before.registered + 1);
  assert.equal(after(service).productsByCategory[0].count, before.productsByCategory[0].count + 1);
  assert.equal(after(service).health[2].count, before.health[2].count + 1);
  assert.equal(after(service).alerts[0].sku, 'ALS-50');
  const posted = service.post(move('in', id, 2, 10));
  assert.equal(after(service).fullPieces, before.fullPieces + 10);
  assert.equal(after(service).locations[1].pieces, before.locations[1].pieces + 10);
  assert.equal(after(service).health[0].count, before.health[0].count + 1);
  assert.equal(todayActivity(service).trend.buckets[0].initial, 10);
  assert.equal(todayActivity(service).recent[0].reference, posted.reference);

  const released = service.post(move('out', id, 2, 1));
  assert.equal(after(service).fullPieces, before.fullPieces + 9);
  assert.equal(todayActivity(service).trend.buckets[0].outgoing, 1);
  assert.ok(todayActivity(service).recent.some(row => row.reference === released.reference));
  service.post(move('out', id, 2, 4));
  assert.equal(after(service).health[1].count, before.health[1].count + 1);
  service.post(move('out', id, 2, 5));
  assert.equal(after(service).health[1].count, before.health[1].count);
  assert.equal(after(service).health[2].count, before.health[2].count + 1);
  const final = after(service);
  const activity = todayActivity(service);
  assert.throws(() => service.post(move('out', id, 2, 1)), /only 0 pieces/);
  assert.deepEqual(after(service), final);
  assert.deepEqual(todayActivity(service), activity);
  assert.deepEqual(after(createDemoService(storage)), final);
  assert.deepEqual(todayActivity(createDemoService(storage)), activity);
});

test('updates sheet and linear measures through full returns, reused remnants, children and dispositions', () => {
  const { service } = setup();
  const full = after(service).fullPieces;
  const sheetOut = service.post(move('out', 4, 2, 1));
  returnPiece(service, sheetOut.reference, { kind: 'reusable', remnants: [remnant(1220, 1220, 2)] });
  const half = service.getSnapshot().remnants[0];
  assert.deepEqual(after(service).measurements, { area: 1488400000000, linear: 0 });
  assert.equal(after(service).remnantCount, 1);
  assert.equal(after(service).fullPieces, full - 1);
  assert.equal(after(service).returnCount, 1);

  const roundBarOut = service.post(move('out', 8, 1, 1));
  returnPiece(service, roundBarOut.reference, { kind: 'reusable', remnants: [remnant(750, null, 1)] });
  assert.deepEqual(after(service).measurements, { area: 1488400000000, linear: 750000 });
  assert.equal(after(service).remnantCount, 2);
  assert.deepEqual(after(service).remnantsByCategory.slice(0, 2).map(row => row.count), [1, 1]);
  const fullAfterIssues = after(service).fullPieces;

  const release = service.releaseRemnants(transaction({ ids: [half.id], reason: 'Use offcut' }));
  assert.deepEqual(after(service).measurements, { area: 0, linear: 750000 });
  assert.equal(after(service).remnantCount, 1);
  assert.equal(after(service).fullPieces, fullAfterIssues);
  returnPiece(service, release.reference, { kind: 'reusable', remnants: [remnant(600, 400, 2)],
    extra: { kind: 'consumed', reconcile: true, reason: 'Fabricated' } });
  const child = service.getSnapshot().remnants.at(-1);
  const activity = todayActivity(service);
  assert.equal(after(service).remnantCount, 2);
  assert.equal(after(service).measurements.area, 240000000000);
  assert.equal(child.parentId, half.id);
  assert.equal(service.getSnapshot().remnants[0].status, 'replaced');
  assert.deepEqual(activity.returns[0].returned, [['area', 240000000000]]);
  assert.notEqual(activity.returns[0].accounted, 240000000000);
  assert.equal(activity.recent.filter(row => row.reference === activity.returns[0].reference).length, 1);
  assert.equal(activity.trend.buckets[0].outgoing, 2);

  const again = service.releaseRemnants(transaction({ ids: [child.id], reason: 'Test fit' }));
  returnPiece(service, again.reference, { kind: 'unused', condition: 'Good', locationId: 2 });
  assert.equal(after(service).measurements.area, 240000000000);
  service.save('products', { ...service.getSnapshot().products[3], category_id: 2 });
  assert.deepEqual(after(service).remnantsByCategory.slice(0, 2).map(row => row.count), [0, 2]);
  service.changeRemnant(child.id, transaction({ kind: 'scrap', reason: 'Warped' }));
  assert.equal(after(service).measurements.area, 0);
  assert.equal(todayActivity(service).remnantMetrics.find(([label]) => label === 'Remnants scrapped')[1], 1);
  const unused = service.post(move('out', 4, 2, 1));
  returnPiece(service, unused.reference, { kind: 'unused', condition: 'Good', locationId: 2 });
  assert.equal(after(service).fullPieces, fullAfterIssues);
  assert.equal(todayActivity(service).recent.filter(row => row.reference === todayActivity(service).returns[0].reference).length, 1);
});

test('normalizes legacy dimensions, preserves valid subtotals and lists invalid available records by unit', () => {
  const data = createFixtures();
  const sheet = { product_id: 4, form: 'sheet', shape: 'rectangle', width_mm: '1220', length_mm: '1220' };
  const round = { product_id: 8, form: 'round_bar', length_mm: '750' };
  const values = [undefined, null, '', 'invalid', NaN, Infinity, -100];
  const record = (code, material, status = 'available') => ({ code, material, status, location_id: 2 });
  data.remnants = [record('valid-sheet', sheet), record('valid-bar', round),
    record('irregular', { ...sheet, shape: 'irregular', usable_area_mm2: '250000' }),
    record('missing-usable', { ...sheet, shape: 'irregular' }),
    record('too-large', { ...sheet, shape: 'irregular', usable_area_mm2: '2000000' }),
    record('wrong-form', { ...sheet, form: 'legacy-form' }),
    record('not-planar-or-linear', { ...sheet, form: 'other' }),
    ...values.map((value, index) => record('invalid-sheet-' + index, { ...sheet, length_mm: value })),
    ...values.map((value, index) => record('invalid-linear-' + index, { ...round, length_mm: value })),
    ...['released', 'consumed', 'scrapped', 'replaced'].map(status => record(status, sheet, status)),
  ];
  const snapshot = dashboardSnapshot(data);
  assert.deepEqual(snapshot.measurements, { area: 1738400000000, linear: 750000 });
  assert.deepEqual(snapshot.invalid.area.slice(0, 2), ['missing-usable', 'too-large']);
  assert.equal(snapshot.invalid.area.length, 9);
  assert.equal(snapshot.invalid.linear.length, 7);
  assert.deepEqual(snapshot.invalid.unknown, ['wrong-form']);
  assert.equal(snapshot.remnantCount, data.remnants.length - 4);
  assert.deepEqual(dashboardSnapshot({ ...data, remnants: [] }).measurements, { area: 0, linear: 0 });
});

test('period buckets include quiet days, keep opening records separate, and recover from empty or invalid ranges', () => {
  const data = createFixtures();
  data.movements = [
    { id: 1, kind: 'opening', date: '2026-01-01', reference: 'LEGACY', lines: [{ quantity: 500 }] },
    { id: 2, kind: 'in', receiptType: 'initial', date: '2026-01-02', reference: 'IN-1', lines: [{ quantity: '10' }] },
    { id: 3, kind: 'out', date: '2026-01-04', reference: 'OUT-1', lines: [{ quantity: 3 }] },
  ];
  const date = '2026-01-06';
  const range = dashboardRange('all', data, {}, date);
  assert.deepEqual(range, { from: '2026-01-01', to: date });
  const activity = dashboardActivity(data, range);
  assert.equal(activity.trend.period, 'day');
  assert.deepEqual(activity.trend.buckets.map(row => [row.incoming, row.outgoing]), [[0,0],[10,0],[0,0],[0,3],[0,0],[0,0]]);
  assert.equal(activity.recent.at(-1).type, 'Historical Opening Stock');
  assert.equal(dashboardActivity(data, dashboardRange('today', data, {}, date)).recent.length, 0);
  assert.equal(dashboardActivity(data, dashboardRange('custom', data, { from: '2025-12-01', to: date }, date)).trend.period, 'week');
  assert.equal(dashboardActivity(data, dashboardRange('custom', data, { from: '2025-01-01', to: date }, date)).trend.period, 'month');
  assert.equal(dashboardActivity(data, dashboardRange('custom', data, { from: '2026-02-31', to: date }, date)), null);
  assert.equal(dashboardActivity(data, dashboardRange('custom', data, { from: date, to: '2026-01-01' }, date)), null);
});
