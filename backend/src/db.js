import mysql from 'mysql2/promise';
import { configError, databaseConfig, matchFingerprint, parseRsaPublicKey } from './db-config.js';

let pool;
let trustedRsa;
const checkedConnections = new WeakSet();

function createPool() {
  const { host, port, database, user, password, ca, rsa } = databaseConfig();
  trustedRsa = rsa;
  return mysql.createPool({
    host, port, database, user, password,
    ssl: ca ? { ca, rejectUnauthorized: true, verifyIdentity: true } : undefined,
    serverPublicKey: rsa?.pem,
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
      // The driver can reuse cached MySQL authentication without exercising the RSA key.
      // Compare the published key on each new physical loopback connection when available.
      if (trustedRsa && !checkedConnections.has(connection.connection)) {
        const [[reportedKey]] = await connection.query("SHOW STATUS LIKE 'Caching_sha2_password_rsa_public_key'");
        if (reportedKey?.Value) matchFingerprint(parseRsaPublicKey(reportedKey.Value).fingerprint, trustedRsa.fingerprint);
        checkedConnections.add(connection.connection);
      }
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
  ERR_TLS_CERT_ALTNAME_INVALID: 'MySQL certificate identity did not match DB_HOST. Use the server hostname on the certificate.',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'MySQL certificate chain could not be verified. Check DB_TLS_CA.',
  CERT_HAS_EXPIRED: 'The MySQL TLS certificate has expired. Contact the server administrator.',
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
