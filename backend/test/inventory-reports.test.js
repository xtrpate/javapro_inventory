import assert from 'node:assert/strict';
import test from 'node:test';
import { readInventoryReport, validateReport } from '../src/inventory-reports.js';
import { reportExportLimit, reportPrintLimit } from '../../shared/inventory-reports.js';

test('report output rejects oversized snapshots before reading rows and rolls back the read transaction', async () => {
  for (const [mode, limit] of [['print', reportPrintLimit], ['excel', reportExportLimit]]) {
    const calls = [];
    const connect = callback => callback({
      async query(sql) { calls.push(sql); },
      async execute(sql) { calls.push(sql); return [[{ total: limit + 1 }]]; },
      async rollback() { calls.push('rollback'); },
    });
    await assert.rejects(readInventoryReport(validateReport('inventory', {}, mode), { role: 'staff' }, connect),
      { status: 400, message: 'This report exceeds the ' + limit + '-record limit. Narrow the filters.' });
    assert.equal(calls[1], 'START TRANSACTION READ ONLY');
    assert.match(calls[2], /SELECT COUNT\(\*\) AS total FROM filtered$/);
    assert.deepEqual(calls.slice(3), ['rollback']);
  }
});
