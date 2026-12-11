import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { verifyConsolidatedSchema } from '../src/schema.js';

const sql = await readFile(new URL('../../database/schema/javapro_inventory.sql', import.meta.url), 'utf8');
const definitions = sql.trim().split(/\r?\n\r?\n/).map(statement => [statement.split('`')[1], statement.slice(0, -1)]);

function schemaConnection(tables, collation = 'utf8mb4_unicode_ci') {
  return {
    async execute(query, params) {
      assert.deepEqual(params, ['javapro_inventory']);
      if (query.includes('information_schema.SCHEMATA')) return [[{ charset: 'utf8mb4', collation }]];
      assert.match(query, /information_schema\.TABLES/);
      return [[...tables.keys()].map(name => ({ name }))];
    },
    async query(query, [schema, table]) {
      assert.equal(query, 'SHOW CREATE TABLE ??.??');
      assert.equal(schema, 'javapro_inventory');
      return [[{ 'Create Table': tables.get(table) }]];
    },
  };
}

test('the consolidated check accepts the approved contract and ignores generated sequence positions', async () => {
  const tables = new Map(definitions);
  tables.set('stock_movements', tables.get('stock_movements').replace('ENGINE=InnoDB ', 'ENGINE=InnoDB AUTO_INCREMENT=123 '));
  assert.equal((await verifyConsolidatedSchema(schemaConnection(tables))).length, 21);
  await assert.rejects(verifyConsolidatedSchema(schemaConnection(tables, 'utf8mb4_bin')), { code: 'DB_SCHEMA' });
});

test('the consolidated check accepts MySQL 8.4 inherited utf8mb4 charset formatting', async () => {
  const tables = new Map(definitions.map(([name, ddl]) => [name,
    ddl.replaceAll(' COLLATE utf8mb4_unicode_ci', ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')]));
  assert.equal((await verifyConsolidatedSchema(schemaConnection(tables))).length, 21);
});

test('the consolidated check reports missing and unexpected tables and changed definitions', async () => {
  const tables = new Map(definitions);
  tables.delete('audit_events');
  tables.set('unexpected_table', '');
  tables.set('products', tables.get('products').replace('decimal(14,3)', 'decimal(14,2)'));
  tables.set('stock_movements', tables.get('stock_movements').replace("'remnant_transfer'", "'unknown_kind'"));
  tables.set('stock_movement_lines', tables.get('stock_movement_lines').replace('UNIQUE KEY `id`', 'KEY `id`'));
  await assert.rejects(verifyConsolidatedSchema(schemaConnection(tables)), {
    code: 'DB_SCHEMA', message: /missing tables audit_events; unexpected tables unexpected_table; definition differences in products, stock_movement_lines, stock_movements/,
  });
});
