import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseEnv } from 'node:util';
import { databaseConfig, parseRsaPublicKey, trustPaths } from '../src/db-config.js';
import { loadEnvironment } from '../src/env.js';
import { supportedNode } from '../../scripts/node-version.mjs';
import { developmentNetwork } from '../../frontend/dev-network.js';

const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = publicKey.export({ type: 'spki', format: 'pem' });
const base = { DB_NAME: 'javapro_inventory', DB_USER: 'javapro', DB_PASSWORD: 'test-only',
  DB_SERVER_PUBLIC_KEY_FILE: 'trust files/server public.pem' };

test('relative trust paths are independent of cwd and absolute native paths are preserved', t => {
  const root = mkdtempSync(join(tmpdir(), 'javapro test root '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'trust files'));
  const file = join(root, 'trust files', 'server public.pem');
  writeFileSync(file, '\uFEFF' + pem.replaceAll('\n', '\r\n') + '\0');
  const expected = parseRsaPublicKey(pem).fingerprint;
  assert.equal(databaseConfig(base, root).rsa.fingerprint, expected);
  assert.equal(databaseConfig({ ...base, DB_SERVER_PUBLIC_KEY_FILE: file }, root).paths.key, file);
  for (const cwd of [root, join(root, 'trust files')]) {
    const script = `import { databaseConfig } from ${JSON.stringify(new URL('../src/db-config.js', import.meta.url).href)};
      console.log(databaseConfig(${JSON.stringify(base)}, process.argv[1]).rsa.fingerprint);`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, root], { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
  }
  assert.equal(loadEnvironment(join(root, '.env')), false);
  assert.throws(() => databaseConfig({ ...base, DB_SERVER_PUBLIC_KEY_FILE: 'missing.pem' }, root), /file is missing/);
  assert.throws(() => databaseConfig({ ...base, DB_SERVER_PUBLIC_KEY_SHA256: '0'.repeat(64) }, root), /fingerprint mismatch/);
  if (process.platform === 'win32') {
    assert.equal(trustPaths({ DB_SERVER_PUBLIC_KEY_FILE: 'Z:\\MySQL Keys\\server.pem' }, root).key, 'Z:\\MySQL Keys\\server.pem');
  }
});

test('RSA validation rejects incomplete, unrelated, private and malformed material', () => {
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'pem' });
  assert.equal(parseRsaPublicKey(publicKey.export({ type: 'pkcs1', format: 'pem' })).fingerprint, parseRsaPublicKey(pem).fingerprint);
  for (const invalid of ['', ec, pem.replace('END PUBLIC KEY', 'END PRIVATE KEY'), pem.split('\n').slice(0, -3).join('\n'),
    pem.replace('\n', '\n\0'), pem + pem]) {
    assert.throws(() => parseRsaPublicKey(invalid), { code: 'DB_CONFIG' });
  }
});

test('configuration rejects conflicting trust, insecure remote access and nonisolated test schemas', () => {
  assert.throws(() => databaseConfig({ ...base, DB_SERVER_PUBLIC_KEY: 'legacy.pem' }), /Set only one/);
  assert.throws(() => databaseConfig({ ...base, DB_TLS_CA: 'ca.pem' }), /Select one MySQL trust method/);
  assert.throws(() => databaseConfig({ ...base, DB_HOST: 'mysql.example.test' }), /require DB_TLS_CA/);
  assert.throws(() => databaseConfig({ ...base, NODE_ENV: 'production' }), /require DB_TLS_CA/);
  assert.throws(() => databaseConfig({ ...base, DB_ENV: 'integration' }), /dedicated javapro_test account/);
  assert.throws(() => databaseConfig({ ...base, DB_PASSWORD: '' }), /Set DB_NAME, DB_USER and DB_PASSWORD/);
  assert.throws(() => databaseConfig({ ...base, DB_USER: 'root' }), /dedicated application account/);
  assert.throws(() => databaseConfig({ ...base, DB_PORT: '99999' }), /valid TCP port/);
});

test('development network honors port overrides and loopback IPv6, and Node version checks match supported majors', () => {
  assert.deepEqual(developmentNetwork({ HOST: '::', PORT: '3100', FRONTEND_PORT: '5180' }), {
    backendHost: '::', backendPort: 3100, frontendHost: '127.0.0.1', frontendPort: 5180, proxy: 'http://[::1]:3100',
  });
  assert.throws(() => developmentNetwork({ PORT: 'x' }), /valid TCP port/);
  assert.equal(supportedNode('24.18.0'), true);
  assert.equal(supportedNode('26.14.0'), true);
  assert.equal(supportedNode('25.0.0'), false);
  assert.equal(supportedNode('27.0.0'), false);
});

test('setup helpers validate trust and preserve existing configuration in a new checkout', t => {
  const root = mkdtempSync(join(tmpdir(), 'javapro clean checkout '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'backend', 'src'), { recursive: true });
  mkdirSync(join(root, 'scripts'));
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  for (const path of ['.env.example', 'backend/src/env.js', 'backend/src/db-config.js',
    'scripts/create-local-env.mjs', 'scripts/import-mysql-key.mjs']) {
    copyFileSync(new URL('../../' + path, import.meta.url), join(root, path));
  }

  const cwd = join(root, 'backend');
  const run = (name, args, env = process.env) => spawnSync(process.execPath, [join(root, 'scripts', name), ...args],
    { cwd, env, encoding: 'utf8' });
  const source = join(root, 'trusted server public.pem');
  const destination = join(root, '.local', 'mysql-public-key.pem');
  writeFileSync(source, pem + '\0');
  assert.equal(run('import-mysql-key.mjs', [source, '0'.repeat(64)]).status, 1);
  assert.equal(existsSync(destination), false);
  const key = parseRsaPublicKey(pem);
  assert.equal(run('import-mysql-key.mjs', [source, key.fingerprint]).status, 0);
  const contents = readFileSync(destination, 'utf8');
  assert.equal(contents, key.pem);
  assert.equal(run('import-mysql-key.mjs', [source, key.fingerprint]).status, 1);
  assert.equal(readFileSync(destination, 'utf8'), contents);

  const path = join(root, '.env');
  const secret = '  fixture # with spaces  ';
  assert.equal(run('create-local-env.mjs', [], { ...process.env, JAVAPRO_SETUP_DB_PASSWORD: secret }).status, 0);
  const created = readFileSync(path, 'utf8');
  assert.equal(parseEnv(created).DB_PASSWORD, secret);
  assert.equal(run('create-local-env.mjs', [], { ...process.env, JAVAPRO_SETUP_DB_PASSWORD: 'other fixture value' }).status, 0);
  assert.equal(readFileSync(path, 'utf8'), created);
});
