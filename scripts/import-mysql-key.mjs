import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { configError, matchFingerprint, parseRsaPublicKey } from '../backend/src/db-config.js';
import { workspace } from '../backend/src/env.js';

try {
  const [source, expected] = process.argv.slice(2);
  if (!source || !expected) {
    throw configError('Usage: npm run db:key:import -- "<trusted-public-key.pem>" <trusted-sha256-fingerprint>');
  }
  const key = parseRsaPublicKey(readFileSync(resolve(source), 'utf8'));
  matchFingerprint(key.fingerprint, expected);
  const directory = resolve(workspace, '.local');
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, 'mysql-public-key.pem');
  writeFileSync(path, key.pem, { flag: 'wx', mode: 0o600 });
  console.log('Imported public key:', path);
  console.log('SHA-256 (SPKI DER):', key.fingerprint);
  console.log('Set DB_SERVER_PUBLIC_KEY_FILE=.local/mysql-public-key.pem and clear the legacy key setting, or supply the path in your process environment.');
} catch (error) {
  console.error(error.code === 'EEXIST' ? 'A local key already exists. Review and move it explicitly before importing a replacement.' :
    error.code === 'DB_CONFIG' ? error.message : 'Unable to read the trusted source or write the local key (' + (error.code || error.name) + ').');
  process.exitCode = 1;
}
