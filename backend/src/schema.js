import { readFile } from 'node:fs/promises';

export const consolidatedDatabase = 'javapro_inventory';
const contractFile = new URL('../../database/schema/javapro_inventory.sql', import.meta.url);

const columns = {
  users: 'id username password_hash role active created_at',
  sessions: 'token_hash user_id expires_at',
  categories: 'id name',
  locations: 'id name',
  products: 'id sku name category_id description length_mm width_mm height_mm diameter_mm thickness_mm machinery unit_cost reorder_level active',
  stock_balances: 'product_id location_id quantity has_movement',
  stock_movements: 'id kind request_id request_hash user_id reference reason effective_at created_at reversal_of',
  stock_movement_lines: 'movement_id product_id location_id quantity_delta',
  import_batches: 'id digest source_name user_id committed_at created_at',
};

const primaryKeys = {
  users: 'id', sessions: 'token_hash', categories: 'id', locations: 'id', products: 'id',
  stock_balances: 'product_id,location_id', stock_movements: 'id',
  stock_movement_lines: 'movement_id,product_id,location_id', import_batches: 'id',
};
const uniqueKeys = {
  users: ['username'], categories: ['name'], locations: ['name'], products: ['sku'],
  stock_movements: ['request_id', 'reversal_of'], import_batches: ['digest'],
};

export function schemaError(message) {
  return Object.assign(new Error(message), { code: 'DB_SCHEMA' });
}

export async function readInventorySchema(connection) {
  const [tableColumns] = await connection.query(`
    SELECT t.TABLE_NAME AS table_name, t.ENGINE AS engine, c.COLUMN_NAME AS column_name,
      c.COLUMN_TYPE AS column_type, c.IS_NULLABLE AS nullable, c.COLUMN_DEFAULT AS default_value
    FROM information_schema.TABLES t
    JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA=t.TABLE_SCHEMA AND c.TABLE_NAME=t.TABLE_NAME
    WHERE t.TABLE_SCHEMA=DATABASE() AND t.TABLE_TYPE='BASE TABLE'`);
  const [indexColumns] = await connection.query(`
    SELECT TABLE_NAME AS table_name, INDEX_NAME AS index_name, COLUMN_NAME AS column_name, NON_UNIQUE AS non_unique
    FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE()
    ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`);
  const tables = new Map();
  for (const row of tableColumns) {
    if (!Object.hasOwn(columns, row.table_name)) continue;
    if (!tables.has(row.table_name)) tables.set(row.table_name, { engine: row.engine, columns: new Map(), indexes: new Map() });
    tables.get(row.table_name).columns.set(row.column_name, row);
  }
  for (const row of indexColumns) {
    const table = tables.get(row.table_name);
    if (!table || Number(row.non_unique) !== 0) continue;
    if (!table.indexes.has(row.index_name)) table.indexes.set(row.index_name, []);
    table.indexes.get(row.index_name).push(row.column_name);
  }
  return tables;
}

export function verifyBaseSchema(tables, { allowMissing = false } = {}) {
  for (const [name, required] of Object.entries(columns)) {
    const table = tables.get(name);
    if (!table && allowMissing) continue;
    if (!table) throw schemaError('Missing table ' + name + '. Review migration 001_inventory.sql.');
    const missing = required.split(' ').filter(column => !table.columns.has(column));
    if (missing.length) throw schemaError('Missing columns in ' + name + ': ' + missing.join(', ') + '. Review migration 001_inventory.sql.');
    const unique = [...table.indexes.values()].map(parts => parts.join(','));
    if (table.engine !== 'InnoDB' || table.indexes.get('PRIMARY')?.join(',') !== primaryKeys[name] ||
        (uniqueKeys[name] ?? []).some(key => !unique.includes(key))) {
      throw schemaError('Unexpected engine or keys on ' + name + '. Compare SHOW CREATE TABLE with migration 001_inventory.sql.');
    }
  }
}

export function openingSchemaState(tables) {
  const fields = tables.get('import_batches')?.columns;
  const hasColumn = (name, type, nullable, defaultValue) => {
    const field = fields?.get(name);
    return field?.column_type === type && field.nullable === nullable && field.default_value === defaultValue;
  };
  if (hasColumn('payload', 'json', 'NO', null) &&
      hasColumn('kind', "enum('products','opening')", 'NO', 'products') &&
      hasColumn('effective_date', 'date', 'YES', null) && !fields.has('products')) return 'current';
  if (hasColumn('products', 'json', 'NO', null) && !['payload', 'kind', 'effective_date'].some(name => fields.has(name))) return 'legacy';
  throw schemaError('import_batches has an unexpected schema. Compare SHOW CREATE TABLE with 002_opening_import.sql before changing it.');
}

export async function verifyInventorySchema(connection) {
  const tables = await readInventorySchema(connection);
  verifyBaseSchema(tables);
  if (openingSchemaState(tables) !== 'current') throw schemaError('Migration 002_opening_import.sql is pending. Run npm run db:migrate.');
  return [...tables.keys()].sort();
}

function normalizedDDL(text) {
  return text.trim().replaceAll('\r\n', '\n').replace(/;$/, '')
    .replace(/^(\) ENGINE=\w+) AUTO_INCREMENT=\d+(?= )/m, '$1')
    // MySQL 8.4 emits the inherited table charset explicitly beside a column
    // collation; earlier server releases omit the redundant charset token.
    .replaceAll(' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', ' COLLATE utf8mb4_unicode_ci');
}

export async function verifyConsolidatedSchema(connection) {
  const baseline = await readFile(contractFile, 'utf8');
  const definitions = new Map(baseline.trim().split(/\r?\n\r?\n/).map(statement => {
    const ddl = normalizedDDL(statement);
    const name = /^CREATE TABLE `([a-z_]+)`/.exec(ddl)?.[1];
    if (!name) throw schemaError('Invalid consolidated schema contract file.');
    return [name, ddl];
  }));
  if (definitions.size !== 21) throw schemaError('Expected 21 distinct tables in the consolidated schema contract.');

  const [[database]] = await connection.execute('SELECT DEFAULT_CHARACTER_SET_NAME AS charset, DEFAULT_COLLATION_NAME AS collation ' +
    'FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [consolidatedDatabase]);
  if (database?.charset !== 'utf8mb4' || database.collation !== 'utf8mb4_unicode_ci') {
    throw schemaError('The consolidated database must use utf8mb4 and utf8mb4_unicode_ci by default.');
  }
  const [rows] = await connection.execute('SELECT TABLE_NAME AS name FROM information_schema.TABLES ' +
    "WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME", [consolidatedDatabase]);
  const actual = new Set(rows.map(row => row.name));
  const missing = [...definitions.keys()].filter(name => !actual.has(name));
  const extra = [...actual].filter(name => !definitions.has(name));
  const issues = [];
  if (missing.length) issues.push('missing tables ' + missing.join(', '));
  if (extra.length) issues.push('unexpected tables ' + extra.join(', '));
  const changed = [];
  for (const [name, expected] of definitions) {
    if (!actual.has(name)) continue;
    const [[row]] = await connection.query('SHOW CREATE TABLE ??.??', [consolidatedDatabase, name]);
    if (normalizedDDL(row['Create Table']) !== expected) changed.push(name);
  }
  if (changed.length) issues.push('definition differences in ' + changed.join(', '));
  if (issues.length) throw schemaError('Consolidated schema mismatch: ' + issues.join('; ') + '. Compare with database/schema/javapro_inventory.sql.');
  return [...definitions.keys()];
}
