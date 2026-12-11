import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { build } from 'node-xlsx';
import { movementInput } from '../src/movements.js';
import { headers, parseProducts } from '../src/imports.js';

test('stock posting rejects duplicate lines, fractions, and invalid opening dates', () => {
  const line = { productId: 1, locationId: 1, quantity: 2 };
  const input = { kind: 'out', requestId: randomUUID(), reason: 'Production', lines: [line] };
  assert.equal(movementInput(input).lines[0].delta, -2);
  assert.throws(() => movementInput({ ...input, lines: [line, line] }), /duplicate/);
  assert.throws(() => movementInput({ ...input, lines: [{ ...line, quantity: 0.5 }] }), /whole number/);
  assert.throws(() => movementInput({ ...input, kind: 'opening', effectiveDate: '2026-02-30' }), /valid opening date/);
});

test('Excel preview preserves text SKUs and flags errors by row', async () => {
  const workbook = build([{ name: 'Products', data: [headers, ['00017', 'Main shaft', 'Machined'],
    [17, 'Numeric SKU', 'Machined'], [], ['00017', 'Duplicate', 'Machined'], ['A2', 'Missing category', 'Unknown']] }]);
  const parsed = await parseProducts(workbook, new Map([['machined', 7]]));
  assert.deepEqual(parsed.products.map(row => [row.row, row.sku, row.categoryId]), [[2, '00017', 7]]);
  assert.deepEqual(parsed.errors.map(row => row.row), [3, 5, 6]);
});
