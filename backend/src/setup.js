import { readFile, readdir } from 'node:fs/promises';
import { hashPassword } from './auth.js';
import { checkConnection, databaseIssue, db, transaction, withConnection } from './db.js';
import { consolidatedDatabase, openingSchemaState, readInventorySchema, schemaError, verifyBaseSchema,
  verifyConsolidatedSchema, verifyInventorySchema } from './schema.js';
import { field, integer, username } from './validation.js';
import { databaseConfig } from './db-config.js';

async function migrate() {
  const folder = new URL('../../database/migrations/', import.meta.url);
  const connection = await db.getConnection();
  const lockName = 'javapro_inventory_migrations';
  let locked = false;
  try {
    await checkConnection(connection);
    const [[result]] = await connection.execute('SELECT GET_LOCK(?, 15) AS locked', [lockName]);
    locked = Number(result.locked) === 1;
    if (!locked) throw new Error('Could not get the migration lock.');
    await connection.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(150) PRIMARY KEY) ENGINE=InnoDB');
    for (const name of (await readdir(folder)).filter(name => /^\d+_.*\.sql$/.test(name)).sort()) {
      const [[applied]] = await connection.execute('SELECT name FROM schema_migrations WHERE name = ?', [name]);
      if (applied) continue;
      const sql = await readFile(new URL(name, folder), 'utf8');
      let statements = sql.split(';').map(part => part.trim()).filter(Boolean);
      if (name === '001_inventory.sql') {
        const tables = await readInventorySchema(connection);
        verifyBaseSchema(tables, { allowMissing: true });
        statements = statements.filter(statement => !tables.has(statement.match(/^CREATE TABLE IF NOT EXISTS (\w+)/i)?.[1]));
      } else if (name === '002_opening_import.sql' && openingSchemaState(await readInventorySchema(connection)) === 'current') {
        statements = [];
      }
      for (const statement of statements) await connection.query(statement);
      if (name === '001_inventory.sql') verifyBaseSchema(await readInventorySchema(connection));
      if (name === '002_opening_import.sql') await verifyInventorySchema(connection);
      await connection.execute('INSERT INTO schema_migrations (name) VALUES (?)', [name]);
      console.log((statements.length ? 'Applied ' : 'Verified and recorded ') + name);
    }
    await verifyInventorySchema(connection);
  } finally {
    try { if (locked) await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]); }
    finally { connection.release(); }
  }
}

async function createInitialAdministrator(name, hash) {
  const displayName = field(process.env.ADMIN_DISPLAY_NAME || 'Javapro Administrator', 'Display name', 160);
  await withConnection(async connection => {
    await checkConnection(connection);
    await verifyConsolidatedSchema(connection);
    const lock = 'javapro_inventory_admin_bootstrap';
    const [[result]] = await connection.execute('SELECT GET_LOCK(?, 10) AS locked', [lock]);
    if (Number(result.locked) !== 1) throw schemaError('Another administrator setup is running. Try again shortly.');
    try {
      const [[account]] = await connection.execute("SELECT EXISTS(SELECT 1 FROM users WHERE role='admin' AND active=TRUE) AS present");
      if (Number(account.present)) throw schemaError('An active administrator already exists. Use the Users page to manage accounts.');
      await connection.execute("INSERT INTO users (username,password_hash,role,active,display_name) VALUES (?,?,'admin',TRUE,?)",
        [name, hash, displayName]);
    } finally {
      await connection.execute('SELECT RELEASE_LOCK(?)', [lock]);
    }
  });
}

try {
  const action = process.argv[2];
  const consolidated = process.env.DB_NAME === consolidatedDatabase;
  if (action === 'migrate' && databaseConfig().environment !== 'integration') {
    throw schemaError('Historical migrations require an isolated DB_ENV=integration target. Run npm run db:check to verify the live schema.');
  }
  if (action === 'admin-recover') {
    if (!consolidated) throw schemaError('Administrator recovery requires DB_NAME=javapro_inventory.');
    const id = integer(process.env.ADMIN_USER_ID, 'Administrator ID', { max: 4294967295 });
    const name = username(process.env.ADMIN_USERNAME);
    const hash = await hashPassword(process.env.ADMIN_PASSWORD);
    await transaction(async connection => {
      await checkConnection(connection);
      await verifyConsolidatedSchema(connection);
      const [result] = await connection.execute(`UPDATE users SET password_hash=?, updated_at=UTC_TIMESTAMP()
        WHERE id=? AND username=? AND role='admin' AND active=TRUE
        AND NOT REGEXP_LIKE(password_hash, '^[0-9a-fA-F]{32}:[0-9a-fA-F]{128}$', 'c')`, [hash, id, name]);
      if (!result.affectedRows) throw schemaError('No matching active administrator with an incompatible hash. No credentials changed.');
      await connection.execute('DELETE FROM sessions WHERE user_id=?', [id]);
    });
    console.log('Restored the login password for administrator ' + name + ' and revoked its previous sessions.');
  }
  if (action === 'migrate') await migrate();
  if (action === 'check') {
    const { database_name, server_version } = await checkConnection();
    console.log('Connected to MySQL ' + server_version + ', database ' + database_name + '.');
    if (consolidated) {
      await withConnection(async connection => {
        const tables = await verifyConsolidatedSchema(connection);
        const [[history]] = await connection.query('SELECT COUNT(*) AS entries FROM schema_migrations');
        const [[account]] = await connection.query("SELECT EXISTS(SELECT 1 FROM users WHERE role='admin' AND active=TRUE) AS present");
        console.log('Verified all ' + tables.length + ' consolidated table definitions.');
        console.log('Recorded migrations: ' + history.entries + '. Use /api/health/ready for operational status.');
        console.log(Number(account.present) ? 'An active administrator exists.' : 'No active administrator exists.');
      });
    } else {
      const tables = await verifyInventorySchema(db);
      console.log('Verified inventory tables: ' + tables.join(', '));
      console.log('Verified import_batches.payload, kind and effective_date.');
      const name = username(process.env.ADMIN_USERNAME || 'admin');
      const [[account]] = await db.execute('SELECT role,active FROM users WHERE username=?', [name]);
      console.log(!account ? 'Configured administrator username is available.' :
        account.role === 'admin' && account.active ? 'Configured administrator exists and is active.' :
          'Configured username exists with a different role or is inactive.');
    }
  }
  if (action === 'admin') {
    const name = username(process.env.ADMIN_USERNAME || 'admin');
    const hash = await hashPassword(process.env.ADMIN_PASSWORD);
    if (consolidated) await createInitialAdministrator(name, hash);
    else {
      await checkConnection();
      await verifyInventorySchema(db);
      await db.execute("INSERT INTO users (username,password_hash,role,active) VALUES (?,?,'admin',TRUE)", [name, hash]);
    }
    console.log('Created active administrator ' + name + ' in ' + process.env.DB_NAME + '.');
  }
} catch (error) {
  if (error.code === 'ER_DUP_ENTRY') console.error('That username already exists. Its account and password were not changed.');
  else console.error(databaseIssue(error) || (error.code ? 'Database operation failed (' + error.code + ').' : error.message));
  process.exitCode = 1;
} finally {
  await db.end();
}
