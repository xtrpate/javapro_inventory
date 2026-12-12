import { checkConnection, withConnection } from './db.js';
import { verifyConsolidatedSchema } from './schema.js';
import { baselineKeyState } from './baseline-key.js';
import { catalogueColumns } from './catalogue.js';
import { returnAccess } from './material-returns.js';
import { canCreateRemnant } from './remnants.js';
import { canManageRemnantLifecycle } from './remnant-lifecycle.js';
import { stagingAvailable } from './inventory-excel-router.js';
import { syncPostingAvailable } from './inventory-sync-posting.js';
import { alertWritesAvailable } from './stock-alerts.js';

const unsupported = ['irregular_geometry', 'cutouts', 'transaction_reversals', 'customer_master'];
const denied = new Set(['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR']);
const audit = ['actor_user_id', 'action', 'entity_type', 'entity_id', 'before_json', 'after_json', 'occurred_at'];
const insert = (table, columns) => ['INSERT INTO ?? (??) VALUES (?)', [table, columns, columns.map(() => 0)]];
const update = (table, columns) => ['UPDATE ?? SET ' + columns.map(() => '??=0').join(',') + ' WHERE FALSE', [table, ...columns]];
const remove = table => ['DELETE FROM ?? WHERE FALSE', [table]];
const checks = {
  authentication: [insert('sessions', ['token_hash', 'user_id', 'expires_at']), remove('sessions')],
  accounts: [insert('users', ['username', 'password_hash', 'role', 'display_name']),
    update('users', ['password_hash', 'active', 'updated_at'])],
  catalogue: [insert('products', catalogueColumns), update('products', [...catalogueColumns, 'active', 'updated_at']),
    ...['categories', 'locations'].flatMap(table => [insert(table, ['name']), update(table, ['name', 'active'])])],
  stockTransactions: [
    insert('reference_sequences', ['sequence_key', 'next_value']), update('reference_sequences', ['next_value']),
    insert('stock_balances', ['product_id', 'location_id']), update('stock_balances', ['quantity', 'has_movement', 'version']),
    insert('stock_movements', ['kind', 'request_id', 'request_hash', 'transaction_code', 'user_id', 'reference', 'reason',
      'effective_at', 'remarks', 'customer_reference']),
    insert('stock_movement_lines', ['movement_id', 'product_id', 'location_id', 'quantity_delta', 'stock_before', 'stock_after']),
    insert('material_issue_units', ['source_movement_line_id', 'piece_number', 'specification_json']),
  ],
  audit: [insert('audit_events', audit)],
};

async function permitted(connection, statements) {
  for (const [sql, values] of statements) {
    try { await connection.query('EXPLAIN ' + sql, values); }
    catch (error) {
      if (denied.has(error.code)) return false;
      throw error;
    }
  }
  return true;
}

export async function operationalCapabilities(connection, tables) {
  const readable = await permitted(connection, tables.filter(table => table !== 'schema_migrations')
    .map(table => ['SELECT * FROM ?? LIMIT 0', [table]]));
  const capabilities = { reads: readable };
  for (const [name, statements] of Object.entries(checks)) capabilities[name] = await permitted(connection, statements);
  const [[administrator]] = await connection.query("SELECT EXISTS(SELECT 1 FROM users WHERE active=TRUE AND role='admin') AS present");
  capabilities.activeAdministrator = Number(administrator.present) === 1;
  capabilities.materialReturns = await returnAccess(connection) && capabilities.stockTransactions && capabilities.audit;
  capabilities.remnantCreation = await canCreateRemnant(connection) && capabilities.materialReturns;
  capabilities.remnantLifecycle = await canManageRemnantLifecycle(connection, capabilities.remnantCreation) && capabilities.remnantCreation;
  const configured = baselineKeyState() === 'configured';
  capabilities.excelSigning = configured;
  capabilities.excelStaging = await stagingAvailable(connection) && capabilities.audit && configured;
  capabilities.excelPosting = await syncPostingAvailable(connection) && capabilities.excelStaging &&
    capabilities.catalogue && capabilities.stockTransactions;
  capabilities.stockAlerts = await alertWritesAvailable(connection, { fresh: true }) && capabilities.audit;
  const production = process.env.NODE_ENV === 'production' || process.env.DB_ENV === 'production';
  capabilities.secureCookies = !production || process.env.COOKIE_SECURE === 'true';
  return capabilities;
}

export async function inventoryReadiness(databaseOnly, connect = withConnection) {
  const state = { status: 'unavailable', database: 'unavailable', schema: 'unchecked' };
  try {
    return await connect(async connection => {
      await checkConnection(connection);
      state.database = 'connected';
      state.schema = 'unavailable';
      const tables = await verifyConsolidatedSchema(connection);
      state.schema = 'ready';
      if (databaseOnly) return { ...state, status: 'ok' };
      const capabilities = await operationalCapabilities(connection, tables);
      const unavailable = Object.entries(capabilities).filter(([, available]) => !available).map(([name]) => name);
      return { ...state, status: unavailable.length ? 'unavailable' : 'ok', capabilities, unavailable, unsupported,
        ...(unavailable.length && { error: 'One or more supported operational capabilities are unavailable.' }) };
    });
  } catch {
    return { ...state, error: state.schema === 'ready' ? 'Operational capability checks could not complete.'
      : 'The inventory database or schema is unavailable.' };
  }
}
