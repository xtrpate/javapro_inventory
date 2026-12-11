import mysql from 'mysql2/promise';
import { createPublicKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { workspace } from './env.js';

let pool;

function configError(message) {
  return Object.assign(new Error(message), { code: 'DB_CONFIG' });
}

function readSetting(name) {
  const value = process.env[name];
  if (!value) return undefined;
  try {
    return readFileSync(resolve(workspace, value), 'utf8');
  } catch (error) {
    const detail = error.code === 'ENOENT' ? 'the file was not found' :
      ['EACCES', 'EPERM'].includes(error.code) ? 'Windows denied read access' : 'the file could not be read';
    throw configError(name + ': ' + detail + '. Check the path in the root .env.');
  }
}

function createPool() {
  const { DB_NAME: database, DB_USER: user, DB_PASSWORD: password } = process.env;
  const port = Number(process.env.DB_PORT || 3306);
  if (!database?.trim() || !user?.trim() || !password) {
    throw configError('Set DB_NAME, DB_USER and DB_PASSWORD in the root .env or the process environment.');
  }
  if (user.toLowerCase() === 'root') throw configError('Set DB_USER to a dedicated application account.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw configError('DB_PORT must be a valid TCP port.');
  const configuredKey = process.env.DB_SERVER_PUBLIC_KEY;
  const configuredKeyFile = process.env.DB_SERVER_PUBLIC_KEY_FILE;
  if (configuredKey && configuredKeyFile) {
    throw configError('Set only one of DB_SERVER_PUBLIC_KEY or DB_SERVER_PUBLIC_KEY_FILE.');
  }
  const keySetting = configuredKeyFile ? 'DB_SERVER_PUBLIC_KEY_FILE' : 'DB_SERVER_PUBLIC_KEY';
  const ca = readSetting('DB_TLS_CA');
  const rawPublicKey = readSetting(keySetting);
  const serverPublicKey = rawPublicKey === undefined ? undefined : rawPublicKey
    .replace(/^\uFEFF/, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).join('\n');
  if (ca !== undefined) {
    try { new X509Certificate(ca); }
    catch { throw configError('DB_TLS_CA must contain a PEM certificate.'); }
  }
  if (serverPublicKey !== undefined) {
    try {
      const publicPem = /^-----BEGIN ((?:RSA )?PUBLIC KEY)-----[A-Za-z0-9+/=\r\n]+-----END \1-----$/;
      if (!publicPem.test(serverPublicKey) || createPublicKey(serverPublicKey).asymmetricKeyType !== 'rsa') {
        throw new Error('Expected an RSA public key');
      }
    } catch { throw configError(keySetting + ' must point to a PEM RSA public key from the MySQL server.'); }
  }
  return mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port, database, user, password,
    ssl: ca ? { ca, rejectUnauthorized: true, verifyIdentity: true } : undefined,
    serverPublicKey,
    allowPublicKeyRetrieval: false,
    connectTimeout: 4000,
    connectionLimit: 10,
    queueLimit: 20,
    timezone: 'Z',
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
}

export const db = {
  async query(...args) { return withConnection(connection => connection.query(...args)); },
  async execute(...args) { return withConnection(connection => connection.execute(...args)); },
  async getConnection() {
    const connection = await (pool ??= createPool()).getConnection();
    try {
      await connection.query("SET SESSION time_zone = '+00:00', SESSION sql_quote_show_create = 1");
      return connection;
    } catch (error) {
      connection.destroy();
      throw error;
    }
  },
  async end() { await pool?.end(); },
};

export async function withConnection(callback) {
  const connection = await db.getConnection();
  try { return await callback(connection); }
  finally { connection.release(); }
}

export async function checkConnection(connection = db) {
  const [[result]] = await connection.query(`SELECT 1 AS ok, DATABASE() AS database_name, VERSION() AS server_version,
    @@version_comment AS server_product, @@session.time_zone AS session_time_zone`);
  if (Number(result.ok) !== 1 || result.database_name !== process.env.DB_NAME) {
    throw configError('The selected database does not match DB_NAME.');
  }
  return result;
}

const connectionErrors = {
  ECONNREFUSED: 'MySQL is not accepting connections. Check the Windows MySQL service and DB_HOST/DB_PORT.',
  ETIMEDOUT: 'MySQL connection timed out. Check the service and DB_HOST/DB_PORT.',
  ENOTFOUND: 'MySQL host could not be resolved. Check DB_HOST.',
  ER_ACCESS_DENIED_ERROR: 'MySQL rejected the application account. Check DB_USER, DB_PASSWORD, the MySQL account host and the trusted key.',
  ER_DBACCESS_DENIED_ERROR: 'The MySQL application account does not have access to DB_NAME.',
  ER_TABLEACCESS_DENIED_ERROR: 'The MySQL application account lacks a required table privilege.',
  ER_COLUMNACCESS_DENIED_ERROR: 'The MySQL application account lacks a required column privilege.',
  ER_BAD_DB_ERROR: 'The configured database does not exist. Check DB_NAME in Workbench.',
  ER_NO_SUCH_TABLE: 'A required table is missing. Run npm run db:check and compare the schema.',
  ER_BAD_FIELD_ERROR: 'A required column is missing. Run npm run db:check and compare the schema.',
  PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED: 'Configure DB_SERVER_PUBLIC_KEY_FILE with the trusted MySQL RSA public key, or use verified TLS.',
  HANDSHAKE_SSL_ERROR: 'MySQL TLS verification failed. Check the CA and database hostname.',
  PROTOCOL_CONNECTION_LOST: 'The MySQL connection was lost. Check the service and retry.',
  PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR: 'The MySQL connection is unavailable. Check the service and retry.',
};

export function databaseIssue(error) {
  if (['DB_CONFIG', 'DB_SCHEMA'].includes(error.code)) return error.message;
  return Object.hasOwn(connectionErrors, error.code) ? connectionErrors[error.code] : undefined;
}

export async function transaction(callback) {
  return withConnection(async connection => {
    await connection.beginTransaction();
    try {
      const result = await callback(connection);
      await connection.commit();
      return result;
    } catch (error) {
      try { await connection.rollback(); }
      catch { connection.destroy(); }
      throw error;
    }
  });
}
