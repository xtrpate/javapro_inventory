import { readFile, readdir } from 'node:fs/promises';
import { hashPassword } from './auth.js';
import { checkConnection, databaseIssue, db } from './db.js';
import { openingSchemaState, readInventorySchema, verifyBaseSchema, verifyInventorySchema } from './schema.js';
import { username } from './validation.js';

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

try {
  if (process.argv[2] === 'migrate') await migrate();
  if (process.argv[2] === 'check') {
    const { database_name, server_version } = await checkConnection();
    console.log('Connected to MySQL ' + server_version + ', database ' + database_name + '.');
    const tables = await verifyInventorySchema(db);
    console.log('Verified inventory tables: ' + tables.join(', '));
    console.log('Verified import_batches.payload, kind and effective_date.');
    const name = username(process.env.ADMIN_USERNAME || 'admin');
    const [[account]] = await db.execute('SELECT role,active FROM users WHERE username=?', [name]);
    console.log(!account ? 'Configured administrator username is available.' :
      account.role === 'admin' && account.active ? 'Configured administrator exists and is active.' :
        'Configured username exists with a different role or is inactive.');
  }
  if (process.argv[2] === 'admin') {
    const name = username(process.env.ADMIN_USERNAME || 'admin');
    const hash = await hashPassword(process.env.ADMIN_PASSWORD);
    const { database_name } = await checkConnection();
    await verifyInventorySchema(db);
    await db.execute("INSERT INTO users (username,password_hash,role,active) VALUES (?,?,'admin',TRUE)", [name, hash]);
    console.log('Created active administrator ' + name + ' in ' + database_name + '.');
  }
} catch (error) {
  if (error.code === 'ER_DUP_ENTRY') console.error('That username already exists. Its account and password were not changed.');
  else console.error(databaseIssue(error) || (error.code ? 'Database operation failed (' + error.code + ').' : error.message));
  process.exitCode = 1;
} finally {
  await db.end();
}
