import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { db } from '../src/db.js';
import { movementInput, postMovement, writeMovement } from '../src/movements.js';

function harness({ failOn, failCode = 'ER_UNKNOWN_ERROR', failOnce = false, actor = { id: 9 },
  products = null, locations = null, balances = new Map() } = {}) {
  const state = { movements: [], lines: [], balances: structuredClone(balances), audits: [], sequences: new Map(), releases: 0 };
  let failureUsed = false;
  const shouldFail = sql => {
    if (failOn && sql.includes(failOn) && (!failOnce || !failureUsed)) {
      failureUsed = true;
      throw Object.assign(new Error('simulated write failure'), { code: failCode });
    }
  };
  const connection = {
    async beginTransaction() { this.snapshot = structuredClone(state); },
    async commit() { state.commits = (state.commits ?? 0) + 1; },
    async rollback() { Object.assign(state, this.snapshot); state.rollbacks = (state.rollbacks ?? 0) + 1; },
    release() { state.releases += 1; },
    destroy() {},
    async execute(sql, params = []) {
      if (sql.includes('FROM users')) return [[actor]];
      if (sql.includes('FROM products')) return [products
        ? (products.has(params[0]) && products.get(params[0]) ? [products.get(params[0])] : [])
        : [{ sku: 'TEST-' + params[0], stock_unit: 'pieces', active: 1 }]];
      if (sql.includes('FROM locations')) return [locations
        ? (locations.has(params[0]) && locations.get(params[0]) ? [locations.get(params[0])] : [])
        : [{ id: params[0], name: 'Rack ' + params[0], active: 1 }]];
      if (sql.includes('INSERT INTO reference_sequences')) {
        const key = params[0];
        state.sequences.set(key, state.sequences.has(key) ? state.sequences.get(key) + 1 : 2);
        shouldFail(sql);
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('SELECT next_value-1')) return [[{ allocated: String(state.sequences.get(params[0]) - 1) }]];
      if (sql.includes('INSERT INTO stock_movements')) {
        if (state.movements.some(row => row.request_id === params[1])) {
          throw Object.assign(new Error('duplicate request id'), { code: 'ER_DUP_ENTRY' });
        }
        state.movements.push({ id: String(state.movements.length + 1), request_id: params[1],
          request_hash: params[2], transaction_code: params[3] });
        shouldFail(sql);
        return [{ insertId: state.movements.length }];
      }
      if (sql.includes('INSERT INTO stock_balances')) {
        const key = params.join(':');
        if (!state.balances.has(key)) state.balances.set(key, { quantity: 0, has_movement: 0, version: 0 });
        shouldFail(sql);
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('SELECT quantity,has_movement,version')) return [[state.balances.get(params.join(':'))]];
      if (sql.includes('INSERT INTO stock_movement_lines')) {
        state.lines.push(params);
        shouldFail(sql);
        return [{ insertId: state.lines.length }];
      }
      if (sql.includes('UPDATE stock_balances')) {
        const [, productId, locationId] = params;
        const key = productId + ':' + locationId;
        const old = state.balances.get(key);
        state.balances.set(key, { quantity: params[0], has_movement: 1, version: old.version + 1 });
        shouldFail(sql);
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO audit_events')) {
        state.audits.push(params);
        shouldFail(sql);
        return [{ affectedRows: 1 }];
      }
      throw new Error('Unexpected SQL in fake connection: ' + sql);
    },
  };
  return { state, connection };
}

function input(overrides = {}) {
  return movementInput({ kind: 'in', requestId: randomUUID(), reason: '', reference: '',
    lines: [{ productId: 1, locationId: 1, quantity: 7 }], ...overrides });
}

function mockDuplicateLookup(t, state) {
  t.mock.method(db, 'execute', async (_sql, [requestId]) => {
    const row = state.movements.find(movement => movement.request_id === requestId);
    return [[row ? { id: row.id, request_hash: row.request_hash, transaction_code: row.transaction_code } : undefined]];
  });
}

test('movement input rejects unsupported kinds, invalid IDs, duplicate lines and invalid quantities', () => {
  const base = { kind: 'out', requestId: randomUUID(), reason: 'Production', lines: [{ productId: 1, locationId: 1, quantity: 1 }] };
  for (const quantity of [0, -1, 1.5, 2147483648, '']) {
    assert.throws(() => movementInput({ ...base, lines: [{ ...base.lines[0], quantity }] }), /whole number/);
  }
  assert.throws(() => movementInput({ ...base, kind: 'transfer' }), /Invalid movement type/);
  assert.throws(() => movementInput({ ...base, lines: [{ ...base.lines[0], productId: 0 }] }), /whole number/);
  assert.throws(() => movementInput({ ...base, lines: [base.lines[0], base.lines[0]] }), /duplicate/);
});

test('valid posting uses one connection and reconciles movement, balance version, audit before/after', async t => {
  const { state, connection } = harness();
  t.mock.method(db, 'getConnection', async () => connection);
  const result = await postMovement(input(), 9);
  assert.deepEqual(result, { id: '1', reference: 'IN-000001', replayed: false });
  assert.deepEqual(state.balances.get('1:1'), { quantity: 7, has_movement: 1, version: 1 });
  assert.deepEqual(state.lines[0].slice(-3), [7, 0, 7]);
  assert.equal(state.lines[0][3], state.lines[0][5] - state.lines[0][4]);
  assert.equal(state.audits.length, 1);
  assert.notEqual(state.audits[0][4], null);
  assert.ok(JSON.parse(state.audits[0][4]).lines[0].quantity === 0);
  assert.ok(JSON.parse(state.audits[0][5]).lines[0].stockAfter === 7);
  assert.equal(state.commits, 1);
  assert.equal(state.releases, 1);
});

test('multiple lines are sorted and independently reconciled', async t => {
  const { state, connection } = harness();
  t.mock.method(db, 'getConnection', async () => connection);
  const request = input({ lines: [
    { productId: 2, locationId: 2, quantity: 4 },
    { productId: 1, locationId: 1, quantity: 7 },
  ] });
  await postMovement(request, 9);
  assert.deepEqual(state.lines.map(line => [line[1], line[2], line[3], line[4], line[5]]), [
    [1, 1, 7, 0, 7], [2, 2, 4, 0, 4],
  ]);
  assert.equal(state.audits.length, 1);
});

test('an explicit zero opening initializes its balance', async t => {
  const { state, connection } = harness();
  t.mock.method(db, 'getConnection', async () => connection);
  const request = input({ kind: 'opening', effectiveDate: new Date().toISOString().slice(0, 10),
    lines: [{ productId: 1, locationId: 1, quantity: 0 }] });
  await postMovement(request, 9);
  assert.deepEqual(state.balances.get('1:1'), { quantity: 0, has_movement: 1, version: 1 });
  assert.deepEqual(state.lines[0].slice(-3), [0, 0, 0]);
});

test('actor, product and location eligibility are checked before ledger writes', async t => {
  const invalid = [
    { actor: null },
    { products: new Map([[1, { sku: 'TEST-1', stock_unit: 'pieces', active: 0 }]]) },
    { products: new Map() },
    { locations: new Map([[1, { id: 1, name: 'Rack A', active: 0 }]]) },
    { locations: new Map([[1, null]]) },
  ];
  for (const [index, options] of invalid.entries()) {
    const { state, connection } = harness(options);
    t.mock.method(db, 'getConnection', async () => connection);
    await assert.rejects(postMovement(input(), 9), error => error.status >= 400, 'invalid setup ' + index + ' should be rejected');
    assert.equal(state.movements.length, 0);
    assert.equal(state.lines.length, 0);
    assert.equal(state.releases, 1);
    t.mock.restoreAll();
  }
});

test('stock out prevents negative stock and balance overflow rolls back', async t => {
  const initial = new Map([['1:1', { quantity: 3, has_movement: 1, version: 4 }]]);
  const { state, connection } = harness({ balances: initial });
  t.mock.method(db, 'getConnection', async () => connection);
  await assert.rejects(postMovement(input({ kind: 'out', reason: 'Issue',
    lines: [{ productId: 1, locationId: 1, quantity: 4 }] }), 9), /pieces available/);
  assert.equal(state.movements.length, 0);
  assert.equal(state.balances.get('1:1').quantity, 3);
  assert.equal(state.releases, 1);
  t.mock.restoreAll();

  const full = new Map([['1:1', { quantity: 4294967295, has_movement: 1, version: 0 }]]);
  const overflow = harness({ balances: full });
  t.mock.method(db, 'getConnection', async () => overflow.connection);
  await assert.rejects(postMovement(input(), 9), /Maximum balance exceeded/);
  assert.equal(overflow.state.movements.length, 0);
  assert.equal(overflow.state.balances.get('1:1').quantity, 4294967295);
});

test('internal transfer deltas are balanced and applied atomically', async () => {
  const initial = new Map([['1:1', { quantity: 5, has_movement: 1, version: 0 }]]);
  const { state, connection } = harness({ balances: initial });
  await connection.beginTransaction();
  await writeMovement(connection, { kind: 'transfer', requestId: randomUUID(), reason: 'Move rack', reference: '',
    lines: [{ productId: 1, locationId: 1, delta: -2 }, { productId: 1, locationId: 2, delta: 2 }] },
  9, 'a'.repeat(64));
  await connection.commit();
  assert.equal(state.balances.get('1:1').quantity, 3);
  assert.equal(state.balances.get('1:2').quantity, 2);
  assert.deepEqual(state.lines.map(line => line[3]), [-2, 2]);
  assert.equal(state.movements[0].transaction_code, 'TRF-000001');
});

test('internal transfer rejects unbalanced quantities and adjustments preserve signed-delta semantics', async () => {
  const invalid = harness();
  await invalid.connection.beginTransaction();
  await assert.rejects(writeMovement(invalid.connection, { kind: 'transfer', requestId: randomUUID(), reason: 'Move', reference: '',
    lines: [{ productId: 1, locationId: 1, delta: -2 }, { productId: 1, locationId: 2, delta: 1 }] },
  9, 'b'.repeat(64)), /balance for each product/);
  await invalid.connection.rollback();
  assert.equal(invalid.state.movements.length, 0);

  const initial = new Map([['1:1', { quantity: 10, has_movement: 1, version: 0 }]]);
  const adjusted = harness({ balances: initial });
  await adjusted.connection.beginTransaction();
  await writeMovement(adjusted.connection, { kind: 'adjustment', requestId: randomUUID(), reason: 'Count correction', reference: '',
    lines: [{ productId: 1, locationId: 1, delta: -3 }] }, 9, 'c'.repeat(64));
  await adjusted.connection.commit();
  assert.equal(adjusted.state.balances.get('1:1').quantity, 7);
});

test('identical request IDs replay and changed payloads conflict', async t => {
  const { state, connection } = harness();
  t.mock.method(db, 'getConnection', async () => connection);
  mockDuplicateLookup(t, state);
  const request = input();
  const first = await postMovement(request, 9);
  const replay = await postMovement(request, 9);
  assert.deepEqual(replay, { ...first, replayed: true });
  assert.equal(state.movements.length, 1);
  assert.equal(state.lines.length, 1);
  const changed = { ...request, lines: [{ ...request.lines[0], delta: 8 }] };
  await assert.rejects(postMovement(changed, 9), error => error.status === 409 && /different posting/.test(error.message));
  assert.equal(state.movements.length, 1);
  assert.equal(state.balances.get('1:1').quantity, 7);
  assert.equal(state.releases, 3);
});

test('movement, line, balance, and audit write failures roll back and release connections', async t => {
  for (const failOn of ['INSERT INTO stock_movements', 'INSERT INTO stock_movement_lines',
    'UPDATE stock_balances', 'INSERT INTO audit_events']) {
    const { state, connection } = harness({ failOn });
    t.mock.method(db, 'getConnection', async () => connection);
    await assert.rejects(postMovement(input(), 9), /simulated write failure/);
    assert.equal(state.movements.length, 0, failOn);
    assert.equal(state.lines.length, 0, failOn);
    assert.equal(state.balances.size, 0, failOn);
    assert.equal(state.audits.length, 0, failOn);
    assert.equal(state.releases, 1, failOn);
    t.mock.restoreAll();
  }
});

test('deadlocks and lock-wait timeouts retry only after rollback', async t => {
  for (const code of ['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']) {
    const { state, connection } = harness({ failOn: 'UPDATE stock_balances', failCode: code, failOnce: true });
    t.mock.method(db, 'getConnection', async () => connection);
    await postMovement(input(), 9);
    assert.equal(state.movements.length, 1);
    assert.equal(state.balances.get('1:1').quantity, 7);
    assert.equal(state.rollbacks, 1);
    assert.equal(state.commits, 1);
    assert.equal(state.releases, 2);
    t.mock.restoreAll();
  }
});
