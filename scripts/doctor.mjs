import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { databaseConfig, trustPaths } from '../backend/src/db-config.js';
import { environmentFile, hasEnvironmentFile, workspace } from '../backend/src/env.js';
import { consolidatedDatabase, verifyConsolidatedSchema, verifyInventorySchema } from '../backend/src/schema.js';
import { checkPort, developmentNetwork } from '../frontend/dev-network.js';
import { nodeRequirement, supportedNode } from './node-version.mjs';

const env = process.env;
function fail(label, detail) {
  console.error(label + ': ' + detail);
  process.exitCode = 1;
}
console.log('Project root:', workspace);
console.log('Node.js:', process.version);
if (!supportedNode(process.versions.node)) fail('Node.js support', nodeRequirement);
const npm = env.npm_execpath ? spawnSync(process.execPath, [env.npm_execpath, '--version'], { encoding: 'utf8' })
  : process.platform === 'win32' ? spawnSync('npm.cmd --version', { encoding: 'utf8', shell: true })
    : spawnSync('npm', ['--version'], { encoding: 'utf8' });
console.log('npm:', npm.status === 0 ? npm.stdout.trim() : 'unavailable');
if (npm.status !== 0) fail('npm', 'Install Node.js with npm and verify PATH.');
const installed = [['frontend', 'vite'], ['frontend', 'react'], ['backend', 'express'], ['backend', 'mysql2']].every(([folder, name]) => {
  try { createRequire(resolve(workspace, folder, 'package.json')).resolve(name); return true; }
  catch { return false; }
});
console.log('Dependencies:', installed ? 'installed' : 'incomplete', '| root lockfile:', existsSync(resolve(workspace, 'package-lock.json')) ? 'present' : 'missing');
if (!installed) fail('Dependencies', 'Run npm ci from the project root.');
console.log('Environment file:', environmentFile, hasEnvironmentFile ? '(present)' : '(missing; process environment can supply settings)');
for (const name of ['DB_NAME', 'DB_USER', 'DB_PASSWORD']) console.log(name + ':', env[name] ? 'set' : 'missing');
console.log('Database endpoint:', env.DB_HOST || '127.0.0.1', 'port', env.DB_PORT || '3306', 'schema', env.DB_NAME || '(unset)');

async function diagnoseDatabase() {
  const { checkConnection, databaseIssue, db, withConnection } = await import('../backend/src/db.js');
  let config;
  try {
    const { key, ca } = trustPaths();
    console.log('MySQL RSA public key file:', key || '(unset)');
    console.log('MySQL TLS CA file:', ca || '(unset)');
    config = databaseConfig();
  } catch (error) {
    fail('Database configuration', databaseIssue(error) || 'Check the root .env and the setup guide.');
    return;
  }
  console.log('Database environment:', config.environment);
  if (config.rsa) console.log('RSA public key: valid; SHA-256 (SPKI DER):', config.rsa.fingerprint);
  if (config.ca) console.log('MySQL TLS CA: valid PEM; chain and hostname verification enabled.');
  let connected = false;
  try {
    await withConnection(async connection => {
      const info = await checkConnection(connection);
      connected = true;
      console.log('MySQL connectivity and account authentication: verified, server', info.server_version);
      const tables = config.database === consolidatedDatabase ? await verifyConsolidatedSchema(connection) : await verifyInventorySchema(connection);
      console.log('Schema compatibility: verified,', tables.length, 'tables');
    });
  } catch (error) {
    fail(connected ? 'Schema compatibility' : 'MySQL connection or account authentication',
      databaseIssue(error) || ('Check the MySQL service, account and schema (' + (error.code || error.name) + ').'));
  } finally {
    await db.end();
  }
}
if (installed) await diagnoseDatabase();

try {
  const network = developmentNetwork(env);
  console.log('Frontend API: same-origin /api, development proxy to', network.proxy);
  for (const [label, host, port] of [['Backend', network.backendHost, network.backendPort], ['Frontend', network.frontendHost, network.frontendPort]]) {
    try { await checkPort(host, port); console.log(label + ' port ' + port + ': available'); }
    catch (error) { console.log(label + ' port ' + port + ': ' + (error.code === 'EADDRINUSE' ? 'occupied' : error.code || 'unavailable')); }
  }
  for (const path of ['live', 'database', 'ready']) {
    try {
      const response = await fetch(network.proxy + '/api/health/' + path, { signal: AbortSignal.timeout(1500), redirect: 'error' });
      const status = await response.json().catch(() => ({}));
      const state = path === 'ready' && response.status === 503 && status.schema === 'ready' ? ' (operational workflows pending)' : '';
      console.log('Running app /api/health/' + path + ': HTTP ' + response.status + state);
    } catch { console.log('Running app /api/health/' + path + ': no response'); }
  }
} catch (error) {
  fail('Network configuration', error.message);
}
