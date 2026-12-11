import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import test from 'node:test';

process.env.DB_NAME = 'javapro_inventory';
const { db } = await import('../src/db.js');
const { admin, authenticate, changePassword, hashPassword, signIn, signOut } = await import('../src/auth.js');
const secret = randomBytes(24).toString('hex');
const hash = await hashPassword(secret);
const user = { id: 7, username: 'test-admin', role: 'admin', display_name: 'Test Administrator', avatar_path: '/avatar.jpg' };

function response() {
  return {
    cookie(name, value, options) { this.setCookie = { name, value, options }; return this; },
    clearCookie(name, options) { this.cleared = { name, options }; return this; },
    json(body) { this.body = body; return this; },
    sendStatus(status) { this.status = status; return this; },
  };
}

test('login sends safe identity fields and persists a digest of the cookie with an expiration', async t => {
  const calls = [];
  t.mock.method(db, 'execute', async (sql, params) => {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT')) return [[{ ...user, password_hash: hash }]];
    return [{ affectedRows: 1 }];
  });
  const res = response();
  await signIn({ body: { username: user.username, password: secret } }, res);
  assert.deepEqual(res.body, { id: user.id, username: user.username, role: 'admin', name: user.display_name,
    profileImage: '/avatar.jpg' });
  assert.equal(res.setCookie.name, 'javapro_session');
  assert.equal(res.setCookie.options.httpOnly, true);
  assert.equal(res.setCookie.options.sameSite, 'strict');
  const insert = calls.find(call => call.sql.startsWith('INSERT'));
  assert.deepEqual(insert.params[0], createHash('sha256').update(res.setCookie.value).digest());
  assert.ok(insert.params[1].getTime() > Date.now());
  assert.match(insert.sql, /active=TRUE AND password_hash=\?/);
});

test('missing users, wrong passwords, and unusable hashes all reject login with no session writes', async t => {
  for (const stored of [undefined, hash, 'invalid-hash']) {
    const execute = t.mock.method(db, 'execute', async () => [stored ? [{ ...user, password_hash: stored }] : []]);
    const res = response();
    await assert.rejects(signIn({ body: { username: user.username, password: 'incorrect' } }, res), { status: 401 });
    assert.equal(execute.mock.callCount(), 1);
    assert.equal(res.setCookie, undefined);
    execute.mock.restore();
  }
});

test('authentication checks expiry and active state, normalizes profile fallback, and revokes a token on logout', async t => {
  const token = randomBytes(32).toString('hex');
  const request = { headers: { cookie: 'javapro_session=' + token } };
  let stored = false;
  t.mock.method(db, 'execute', async (sql, params) => {
    assert.deepEqual(params, [createHash('sha256').update(token).digest()]);
    if (sql.startsWith('DELETE')) { stored = false; return [{ affectedRows: 1 }]; }
    assert.match(sql, /expires_at > UTC_TIMESTAMP\(\) AND u.active = 1/);
    return [stored ? [{ ...user, role: 'staff', display_name: null, avatar_path: '//external.example/icon' }] : []];
  });
  await assert.rejects(authenticate(request, null, () => assert.fail()), { status: 401 });
  stored = true;
  await authenticate(request, null, () => {});
  assert.equal(request.user.name, user.username);
  assert.equal(request.user.profileImage, null);
  assert.throws(() => admin(request, null, () => assert.fail()), { status: 403 });
  const res = response();
  await signOut(request, res);
  assert.equal(res.status, 204);
  assert.equal(res.cleared.name, 'javapro_session');
  await assert.rejects(authenticate(request, null, () => assert.fail()), { status: 401 });
});

test('password rotation updates the hash and revokes other sessions in one transaction', async t => {
  t.mock.method(db, 'execute', async () => [[{ password_hash: hash }]]);
  const calls = [];
  const tokenHash = randomBytes(32);
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    release() { calls.push('release'); },
    async execute(sql, params) { calls.push({ sql, params }); return [{ affectedRows: 1 }]; },
  };
  t.mock.method(db, 'getConnection', async () => connection);
  const replacement = randomBytes(20).toString('hex');
  const res = response();
  await changePassword({ body: { current: secret, replacement }, user, tokenHash }, res);
  assert.equal(res.status, 204);
  assert.equal(calls[0], 'begin');
  assert.match(calls[1].sql, /password_hash=\?, updated_at=UTC_TIMESTAMP\(\)/);
  assert.match(calls[1].params[0], /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.notEqual(calls[1].params[0], hash);
  assert.deepEqual(calls[1].params.slice(1), [user.id, hash]);
  assert.match(calls[2].sql, /token_hash<>\?/);
  assert.deepEqual(calls[2].params, [user.id, tokenHash]);
  assert.deepEqual(calls.slice(3), ['commit', 'release']);
});
