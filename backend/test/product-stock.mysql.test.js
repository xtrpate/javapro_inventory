import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { hashPassword, signIn } from '../src/auth.js';
import { catalogueRouter } from '../src/catalogue.js';
import { databaseConfig } from '../src/db-config.js';
import { checkConnection, db } from '../src/db.js';
import { inventoryReadRouter } from '../src/inventory-read.js';
import { inventoryWriteRouter } from '../src/inventory-write.js';
import { materialReturnsRouter } from '../src/material-returns.js';
import { remnantsRouter } from '../src/remnants.js';
import { remnantLifecycleRouter } from '../src/remnant-lifecycle.js';
import { inventoryExcelRouter } from '../src/inventory-excel-router.js';
import { readInventoryWorkbook, workbookType } from '../src/inventory-workbook.js';
import ExcelJS from 'exceljs';
import { configureStockAlerts } from '../src/stock-alerts.js';
import { stockAlertRouter } from '../src/stock-alert-router.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
  { skip: process.env.JAVAPRO_PRODUCT_STOCK_MYSQL !== '1', timeout: 30000 }, async t => {
    const config = databaseConfig();
    assert.equal(config.environment, 'integration');
    assert.equal(config.database, 'javapro_inventory_test_product_stock');
    assert.equal((await checkConnection()).database_name, config.database);
    t.after(() => db.end());
    const [[before]] = await db.query(`SELECT (SELECT COUNT(*) FROM products) AS products,
      (SELECT COUNT(*) FROM users) AS users,(SELECT COUNT(*) FROM stock_movements) AS movements`);
    assert.ok(Object.values(before).every(value => Number(value) === 0), 'Use a newly provisioned disposable schema.');
    const password = randomUUID();
    const hash = await hashPassword(password);
    await db.execute("INSERT INTO users (username,password_hash,role) VALUES ('receipt-admin',?,'admin'),('receipt-staff',?,'staff')", [hash, hash]);
    const [category] = await db.query("INSERT INTO categories (name) VALUES ('Test Only')");
    const [location] = await db.query("INSERT INTO locations (name) VALUES ('Test Rack')");
    const [inactive] = await db.query("INSERT INTO locations (name) VALUES ('Inactive Test Rack')");
    await db.execute('UPDATE locations SET active=FALSE WHERE id=?', [inactive.insertId]);

    const app = express();
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(),
      remnantLifecycleRouter(), inventoryExcelRouter(), stockAlertRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = 'http://127.0.0.1:' + server.address().port;
    async function login(username) {
      const response = await fetch(origin + '/session', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }) });
      assert.equal(response.status, 200);
      return response.headers.get('set-cookie').split(';')[0];
    }
    const admin = await login('receipt-admin');
    const staff = await login('receipt-staff');
    const send = (path, body, cookie = admin, method = 'POST') => fetch(origin + path, {
      method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body),
    });
    const get = async path => {
      const response = await fetch(origin + path, { headers: { Cookie: admin } });
      assert.equal(response.status, 200);
      return response.json();
    };
    const product = { sku: 'TEST-RECEIPT', name: 'Fixture plate', categoryId: category.insertId, locationId: location.insertId,
      stockUnit: 'plates', materialForm: 'plate', remnantTracking: false, quantity: '7', unitCost: '12.50', requestId: randomUUID() };
    assert.equal((await send('/products', product, '')).status, 401);
    assert.equal((await send('/products', product, staff)).status, 403);
    assert.equal((await send('/products', { ...product, locationId: inactive.insertId })).status, 400);
    assert.equal((await send('/products', { ...product, locationId: 4294967295 })).status, 400);
    assert.equal((await send('/products', { ...product, categoryId: 4294967295 })).status, 400);
    assert.equal((await send('/products', { ...product, unitCost: '' })).status, 400);
    assert.equal((await send('/products', { ...product, active: false })).status, 400);

    const simultaneous = await Promise.all([send('/products', product), send('/products', product)]);
    assert.deepEqual(simultaneous.map(response => response.status).sort(), [200, 201]);
    const [created, replayed] = await Promise.all(simultaneous.sort((a, b) => b.status - a.status).map(response => response.json()));
    assert.equal(created.id, replayed.id);
    assert.equal(created.movement.id, replayed.movement.id);
    assert.match(created.movement.reference, /^IN-\d+$/);
    assert.equal((await send('/products', { ...product, requestId: randomUUID() })).status, 409);
    assert.equal((await send('/products', { ...product, sku: 'TEST-CONFLICT', quantity: '8' })).status, 409);
    const zero = await send('/products', { ...product, sku: 'TEST-ZERO', quantity: '' });
    assert.equal(zero.status, 201);
    assert.equal((await zero.json()).movement, undefined);

    const { quantity, requestId, ...metadata } = product;
    assert.equal((await send('/products', { ...product, sku: 'TEST-REQUEST-REUSED', requestId })).status, 409);
    assert.equal((await send('/products/' + created.id, { ...metadata, active: true, quantity }, admin, 'PUT')).status, 400);
    assert.equal((await send('/products/' + created.id, { ...metadata, active: true, unitCost: '99' }, admin, 'PUT')).status, 204);
    const inventory = await get('/inventory');
    assert.equal(Number(inventory.products.find(row => row.sku === product.sku).available_quantity), 7);
    assert.equal(inventory.products.find(row => row.sku === 'TEST-ZERO').available_quantity, null);
    const search = await get('/products?active=true&q=TEST-RECEIPT');
    assert.equal(Number(search.products[0].available_quantity), 7);
    const [receiptHistory, movementHistory, dashboard] = await Promise.all([
      get('/movements?kind=in'), get('/movements'), get('/dashboard'),
    ]);
    assert.equal(receiptHistory.movements.length, 1);
    const [receipt] = receiptHistory.movements;
    const [movement] = movementHistory.movements;
    assert.equal(receipt.kind, 'in');
    assert.equal(receipt.username, 'receipt-admin');
    for (const key of ['id', 'reference', 'effective_at', 'username']) assert.equal(receipt[key], movement[key]);
    assert.equal(receipt.id, created.movement.id);
    assert.equal(receipt.reference, created.movement.reference);
    assert.deepEqual(receipt.lines.map(line => [line.sku, line.name, line.location, line.quantity_delta, line.stock_unit, line.stock_before, line.stock_after, line.unit_cost]),
      [[product.sku, product.name, 'Test Rack', 7, 'plates', 0, 7, '12.5000']]);
    assert.equal(Number(dashboard.stock.find(row => row.unit === 'plates').quantity), 7);
    assert.equal(Number(dashboard.activity.find(row => row.kind === 'in').total), 1);

    async function ledgerCounts() {
      const [[row]] = await db.query(`SELECT (SELECT COUNT(*) FROM products) AS products,
        (SELECT COUNT(*) FROM stock_movements) AS movements,(SELECT COUNT(*) FROM stock_movement_lines) AS movement_rows,
        (SELECT COUNT(*) FROM stock_balances) AS balances,(SELECT COUNT(*) FROM audit_events) AS audit,
        (SELECT next_value FROM reference_sequences WHERE sequence_key='stock_in') AS sequence_value`);
      return Object.values(row).map(Number);
    }
    assert.deepEqual(await ledgerCounts(), [2, 1, 1, 1, 1, 2]);
    const failed = await send('/products', { ...product, sku: 'TEST-ROLLBACK-RECEIPT', requestId: randomUUID() });
    assert.equal(failed.status, 500);
    assert.equal((await failed.json()).code, 'ER_SIGNAL_EXCEPTION');
    assert.deepEqual(await ledgerCounts(), [2, 1, 1, 1, 1, 2]);

    const [extra] = await db.query("INSERT INTO locations (name) VALUES ('Second Rack')");
    await db.execute('INSERT INTO stock_balances (product_id,location_id,quantity,has_movement) VALUES (?,?,2,TRUE)', [created.id, extra.insertId]);
    await db.execute('INSERT INTO stock_balances (product_id,location_id,quantity,has_movement) VALUES (?,?,80,TRUE)', [created.id, inactive.insertId]);
    await db.execute('UPDATE products SET reorder_level=9 WHERE id=?', [created.id]);
    const pieces = await send('/products', { ...product, requestId: randomUUID(), sku: 'TEST-PIECES', stockUnit: 'pieces', quantity: 3 });
    assert.equal(pieces.status, 201);
    const piecesId = (await pieces.json()).id;
    await db.execute('UPDATE products SET unit_cost=NULL WHERE id=?', [piecesId]);
    assert.equal((await send('/products/' + piecesId, { ...metadata, sku: 'TEST-PIECES', stockUnit: 'pieces',
      active: true, unitCost: '', name: 'Renamed legacy fixture' }, admin, 'PUT')).status, 204);
    assert.equal((await get('/products/' + piecesId)).unit_cost, null);
    assert.equal(Number((await get('/products?q=TEST-RECEIPT')).products[0].available_quantity), 9);
    const inactiveStock = (await get('/products/' + created.id)).stock.find(row => row.id === inactive.insertId);
    assert.deepEqual([inactiveStock.active, inactiveStock.quantity], [0, 80]);
    const [[actor]] = await db.query("SELECT id FROM users WHERE username='receipt-admin'");
    async function history(kind, posted, reversed = null) {
      const [result] = await db.execute(`INSERT INTO stock_movements (kind,request_id,request_hash,user_id,effective_at,created_at,reversal_of)
        VALUES (?,?,?,?,?,?,?)`, [kind, randomUUID(), 'a'.repeat(64), actor.id, posted, posted, reversed]);
      return result.insertId;
    }
    const issued = await history('out', '2020-01-01 03:00:00');
    async function returned(productId, reversed) {
      const [source] = await db.execute(`INSERT INTO stock_movement_lines (movement_id,product_id,location_id,quantity_delta)
        VALUES (?,?,?,-2)`, [issued, productId, location.insertId]);
      const posting = await history('return', '2020-01-02 03:00:00');
      const [entry] = await db.execute(`INSERT INTO material_returns (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,effective_at)
        VALUES (?,?,?,?, '2020-01-02 03:00:00')`, ['TEST-RETURN-' + productId, issued, posting, actor.id]);
      const [line] = await db.execute(`INSERT INTO material_return_lines (return_id,source_movement_line_id,destination_location_id,quantity,disposition)
        VALUES (?,?,?,1,'remnant'),(?,?,?,1,'unused')`,
      [entry.insertId, source.insertId, location.insertId, entry.insertId, source.insertId, location.insertId]);
      if (reversed) await history('reversal', '2020-01-03 03:00:00', posting);
      return line.insertId;
    }
    const lineId = await returned(created.id, false);
    await returned(piecesId, true);
    await db.execute(`INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,status)
      VALUES ('TEST-AVAILABLE',?,?,?,'available'),('TEST-DISPOSED',?,?,?,'disposed')`,
    [created.id, lineId, location.insertId, created.id, lineId, location.insertId]);
    await history('transfer', '2020-01-04 03:00:00');
    await history('disposal', '2019-01-04 03:00:00');
    const overview = await get('/dashboard');
    assert.equal(overview.products, 3);
    assert.deepEqual(overview.distribution, { healthy: 1, low: 1, out: 0, notInitialized: 1 });
    assert.equal(overview.stockHealth, 50);
    assert.deepEqual(overview.averages, [{ unit: 'pieces', average: '3.00' }, { unit: 'plates', average: '9.00' }]);
    const updated = await get('/inventory?status=active');
    assert.deepEqual(updated.products.map(row => row.stock_status).sort(), ['in_stock', 'low_stock', 'not_initialized']);
    assert.equal(Number(updated.products.find(row => row.id === created.id).available_quantity), 9);
    const zeroId = updated.products.find(row => row.sku === 'TEST-ZERO').id;
    await db.execute('INSERT INTO stock_balances (product_id,location_id,quantity) VALUES (?,?,0)', [zeroId, inactive.insertId]);
    assert.equal((await get('/dashboard')).distribution.notInitialized, 1);
    await db.execute('UPDATE stock_balances SET has_movement=TRUE WHERE product_id=? AND location_id=?', [zeroId, inactive.insertId]);
    assert.deepEqual((await get('/dashboard')).distribution, { healthy: 1, low: 1, out: 1, notInitialized: 0 });
    assert.equal((await get('/inventory?stockStatus=out_of_stock')).products[0].id, zeroId);

    const [[checkpoint]] = await db.query('SELECT MAX(id) AS movement FROM stock_movements');
    const endpoint = '/products/' + created.id + '/movements';
    const transfer = { kind: 'transfer', locationId: location.insertId, destinationId: extra.insertId, quantity: 3,
      expectedQuantity: 7, expectedVersion: '1', expectedDestination: 2, expectedDestinationVersion: '0',
      reason: 'Move to second rack', remarks: 'Ledger fixture', requestId: randomUUID() };
    assert.equal((await send(endpoint, transfer, staff)).status, 403);
    assert.equal((await send(endpoint, { ...transfer, destinationId: inactive.insertId })).status, 400);
    assert.equal((await send(endpoint, { ...transfer, destinationId: location.insertId })).status, 400);
    assert.equal((await send(endpoint, { ...transfer, quantity: 8 })).status, 409);
    const [firstTransfer, retryTransfer] = await Promise.all([send(endpoint, transfer), send(endpoint, transfer)]);
    assert.deepEqual([firstTransfer.status, retryTransfer.status].sort(), [200, 201]);
    assert.equal((await firstTransfer.json()).id, (await retryTransfer.json()).id);
    const [[transferAudit]] = await db.query(`SELECT after_json FROM audit_events
      WHERE JSON_UNQUOTE(JSON_EXTRACT(after_json,'$.kind'))='transfer'`);
    assert.equal(transferAudit.after_json.remarks, 'Ledger fixture');
    assert.deepEqual(transferAudit.after_json.lines.map(row => [row.stockBefore, row.stockAfter]), [[7, 4], [2, 5]]);
    const [balance] = await db.execute('SELECT location_id,quantity FROM stock_balances WHERE product_id=? AND location_id IN (?,?) ORDER BY location_id',
      [created.id, location.insertId, extra.insertId]);
    assert.deepEqual(balance.map(row => row.quantity), [4, 5]);
    assert.equal(balance.reduce((sum, row) => sum + row.quantity, 0), 9);

    await db.execute('UPDATE stock_balances SET quantity=? WHERE product_id=? AND location_id=?', [4294967295, created.id, extra.insertId]);
    const failure = await send(endpoint, { ...transfer, quantity: 1, expectedQuantity: 4, expectedVersion: '2',
      expectedDestination: 4294967295, expectedDestinationVersion: '1', requestId: randomUUID() });
    assert.equal(failure.status, 409);
    const [[source]] = await db.execute('SELECT quantity FROM stock_balances WHERE product_id=? AND location_id=?', [created.id, location.insertId]);
    assert.equal(source.quantity, 4);
    await db.execute('UPDATE stock_balances SET quantity=5 WHERE product_id=? AND location_id=?', [created.id, extra.insertId]);

    const adjust = { kind: 'adjustment', locationId: location.insertId, expectedQuantity: 4, expectedVersion: '2', countedQuantity: 1,
      adjustmentReason: 'Damaged stock', reason: 'Physical inspection', requestId: randomUUID() };
    for (const kind of ['in', 'out']) assert.equal((await send(endpoint, { kind, locationId: location.insertId,
      quantity: 1, reason: 'Version-change fixture', requestId: randomUUID() })).status, 201);
    assert.equal((await send(endpoint, adjust)).status, 409);
    assert.equal((await send(endpoint, { ...adjust, countedQuantity: 4, expectedVersion: '4' })).status, 400);
    const current = { ...adjust, expectedVersion: '4' };
    const concurrent = await Promise.all([send(endpoint, current), send(endpoint, { ...current, requestId: randomUUID() })]);
    assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
    assert.equal((await send(endpoint, { ...current, countedQuantity: 5, requestId: randomUUID() })).status, 400);
    const outgoing = await send('/movements', { kind: 'out', requestId: randomUUID(), reason: 'Use in production',
      lines: [{ productId: created.id, locationId: location.insertId, quantity: 1 }, { productId: piecesId, locationId: location.insertId, quantity: 1 }] });
    assert.equal(outgoing.status, 201);
    assert.equal((await send('/movements', { kind: 'opening', requestId: randomUUID(), effectiveDate: '2020-01-01',
      lines: [{ productId: created.id, locationId: location.insertId, quantity: 12 }] })).status, 409);
    const filtered = await get('/movements?productId=' + created.id);
    assert.ok(filtered.movements.every(m => m.lines.every(row => row.product_id === created.id)));
    assert.equal(filtered.movements.filter(m => m.kind === 'transfer').length, 1);
    assert.equal(filtered.movements.filter(m => m.kind === 'adjustment').length, 1);
    const incoming = await send('/movements', { kind: 'in', requestId: randomUUID(), lines: [
      { productId: created.id, locationId: location.insertId, quantity: 2 },
      { productId: piecesId, locationId: location.insertId, quantity: 4 },
    ] });
    assert.equal(incoming.status, 201);
    const reference = (await incoming.json()).reference;
    assert.equal((await get('/movements?kind=in')).movements.find(row => row.reference === reference).lines.length, 2);
    const tracked = { kind: 'out', requestId: randomUUID(), locationId: location.insertId, expectedQuantity: 2, quantity: 1, reason: 'Tracked issue' };
    await db.execute("UPDATE products SET remnant_tracking_enabled=TRUE WHERE id=?", [created.id]);
    const beforeIncomplete = await ledgerCounts();
    assert.equal((await send(endpoint, tracked)).status, 409);
    assert.deepEqual(await ledgerCounts(), beforeIncomplete);
    await db.execute("UPDATE products SET material_grade='A36',length_mm=100,width_mm=50,thickness_mm=2 WHERE id=?", [created.id]);
    const beforeTracked = await ledgerCounts();
    assert.equal((await send(endpoint, { ...tracked, requestId: randomUUID(), quantity: 2 })).status, 500);
    assert.deepEqual(await ledgerCounts(), beforeTracked);
    const trackedIssue = await send(endpoint, tracked);
    assert.equal(trackedIssue.status, 201);
    const postedIssue = await trackedIssue.json();
    assert.equal((await send(endpoint, tracked)).status, 200);
    const [units] = await db.query(`SELECT x.specification_json,x.piece_number,x.unit_status,l.movement_id
      FROM material_issue_units x JOIN stock_movement_lines l ON l.id=x.source_movement_line_id`);
    assert.equal(units.length, 1);
    assert.equal(String(units[0].movement_id), postedIssue.id);
    assert.equal(units[0].unit_status, 'issued');
    assert.equal(units[0].piece_number, 1);
    assert.equal(units[0].specification_json.material_grade, 'A36');
    assert.equal(units[0].specification_json.length_mm, '100.000');
    assert.equal((await send('/products/' + created.id, { ...metadata, active: true, unitCost: '99', materialGrade: 'A36',
      length_mm: '101', width_mm: '50', thickness_mm: '2', remnantTracking: true }, admin, 'PUT')).status, 409);
    assert.ok((await get('/movements?kind=out')).movements.some(row => row.id === postedIssue.id));
    const [reconciled] = await db.execute(`SELECT b.product_id,b.location_id,b.quantity,
      SUM(x.quantity_delta) AS movement_net FROM stock_balances b JOIN stock_movement_lines x
      ON x.product_id=b.product_id AND x.location_id=b.location_id AND x.movement_id>?
      GROUP BY b.product_id,b.location_id,b.quantity ORDER BY b.product_id,b.location_id`, [checkpoint.movement]);
    assert.deepEqual(reconciled.map(row => [row.quantity, Number(row.movement_net)]), [[1, -6], [5, 3], [6, 3]]);
    const [newRack] = await db.query("INSERT INTO locations (name) VALUES ('Third Rack')");
    const fresh = await send(endpoint, { ...transfer, locationId: extra.insertId, destinationId: newRack.insertId,
      quantity: 1, expectedQuantity: 5, expectedVersion: '1', expectedDestination: 0, expectedDestinationVersion: '0',
      requestId: randomUUID() });
    assert.equal(fresh.status, 201);
    assert.equal((await get('/inventory?productId=' + created.id)).products[0].locations.find(row => row.id === newRack.insertId).quantity, 1);
    const totalReview = { kind: 'adjustment', locationId: newRack.insertId, expectedQuantity: 1, expectedVersion: '1',
      expectedTotal: '6', requestedTotal: '9', adjustmentReason: 'Physical count surplus', reason: 'Correct total', requestId: randomUUID() };
    assert.equal((await send(endpoint, { ...totalReview, requestedTotal: '6' })).status, 400);
    assert.equal((await send(endpoint, { ...totalReview, requestedTotal: '0', adjustmentReason: 'Physical count shortage' })).status, 409);
    assert.equal((await send(endpoint, { kind: 'in', locationId: location.insertId, quantity: 1, requestId: randomUUID() })).status, 201);
    assert.equal((await send(endpoint, totalReview)).status, 409);
    const refreshed = { ...totalReview, expectedTotal: '7', requestedTotal: '10' };
    const added = await send(endpoint, refreshed);
    assert.equal(added.status, 201);
    const { id: adjustmentId } = await added.json();
    assert.equal((await send(endpoint, refreshed)).status, 200);
    const [adjustmentAudits] = await db.execute(`SELECT after_json FROM audit_events
      WHERE action='stock_movement.posted' AND entity_type='stock_movement' AND entity_id=?`, [adjustmentId]);
    assert.equal(adjustmentAudits.length, 1);
    assert.deepEqual(adjustmentAudits[0].after_json.lines.map(line => [line.stockBefore, line.stockAfter]), [[1, 4]]);
    const reduction = await send(endpoint, { ...totalReview, expectedTotal: '10', requestedTotal: '9', expectedQuantity: 4,
      expectedVersion: '2', adjustmentReason: 'Physical count shortage', requestId: randomUUID() });
    assert.equal(reduction.status, 201);
    const adjusted = (await get('/inventory?productId=' + created.id)).products[0];
    assert.equal(Number(adjusted.available_quantity), 9);
    assert.equal(adjusted.locations.find(row => row.id === newRack.insertId).quantity, 3);
    assert.equal(overview.totalValue, '891.0000');
    assert.equal(overview.categories[0].value, overview.totalValue);
    assert.equal(overview.missingCosts, 1);
    assert.equal(overview.availableRemnants, 1);
    assert.equal(overview.returnedProducts, 1);
    assert.deepEqual(overview.recentMovements.slice(0, 4).map(item => item.kind), ['in', 'in', 'transfer', 'reversal']);

    await t.test('full unused returns reconcile bulk allowances, tracked pieces and destination stock', async () => {
      const bulk = await send('/products', { ...product, sku: 'RETURN-BULK', stockUnit: 'pieces', quantity: 12, requestId: randomUUID() }).then(r => r.json());
      const trackedProduct = await send('/products', { ...product, sku: 'RETURN-TRACKED', remnantTracking: true, materialGrade: 'A36',
        length_mm: '1200.125', width_mm: '100', thickness_mm: '3', quantity: 4, requestId: randomUUID() }).then(r => r.json());
      const out = await send('/movements', { kind: 'out', requestId: randomUUID(), reason: 'Assembly project return test',
        lines: [{ productId: bulk.id, locationId: location.insertId, quantity: 8 },
          { productId: trackedProduct.id, locationId: location.insertId, quantity: 3 }] });
      assert.equal(out.status, 201);
      const issue = await out.json();
      const path = '/material-returns/sources/' + issue.id;
      assert.equal((await get('/material-returns')).canPost, true);
      assert.equal((await get('/material-returns/sources?q=Assembly+project')).sources[0].id, issue.id);
      const { lines } = await get(path);
      const bulkLine = lines.find(x => x.product_id === bulk.id);
      const trackedLine = lines.find(x => x.product_id === trackedProduct.id);
      const returnSummary = await get('/material-returns/summary');
      const [sourceBySku] = (await get('/material-returns/sources?status=open&q=RETURN-BULK')).sources;
      assert.equal(sourceBySku.id, issue.id);
      assert.ok(sourceBySku.quantities.some(row => row.unit === 'pieces' && row.issued === '8' && row.remaining === '8'));
      assert.equal(bulkLine.tracked, false);
      assert.equal(bulkLine.remaining, 8);
      assert.deepEqual(trackedLine.pieces.map(piece => piece.number), [1, 2, 3]);
      assert.equal(trackedLine.pieces[0].specification.length_mm, '1200.125');
      const [first, second, third] = trackedLine.pieces.map(piece => piece.id);
      const bulkItem = (quantity, expectedQuantity = 0, expectedVersion = '0') => ({ sourceLineId: bulkLine.id, quantity, expectedQuantity, expectedVersion });
      const pieceItem = (pieceIds, expectedQuantity = 0, expectedVersion = '0') => ({ sourceLineId: trackedLine.id, pieceIds, expectedQuantity, expectedVersion });
      const make = (items, overrides = {}) => ({ requestId: randomUUID(), reason: 'Unused after assembly', remarks: 'Inspected',
        destinationId: newRack.insertId, lines: items, ...overrides });
      assert.equal((await send(path, make([bulkItem(1)]), '')).status, 401);
      assert.equal((await send(path, make([bulkItem(1)]), staff)).status, 403);
      assert.equal((await send('/material-returns/sources/' + adjustmentId, make([bulkItem(1)]))).status, 404);
      assert.equal((await send(path, make([bulkItem(1)], { destinationId: inactive.insertId }))).status, 400);
      assert.equal((await send(path, make([bulkItem(1.5)]))).status, 400);
      assert.equal((await send(path, make([bulkItem(1)], { disposition: 'remnant' }))).status, 400);
      assert.equal((await send(path, make([bulkItem(9)]))).status, 409);
      assert.equal((await send(path, make([pieceItem([first, first])]))).status, 400);
      assert.equal((await send(path, make([pieceItem([String(first) + '1'])]))).status, 409);
      assert.equal((await send(path, make([{ ...bulkItem(1), sourceLineId: trackedLine.id }]))).status, 400);
      assert.equal((await send(path, make([{ ...bulkItem(1), sourceLineId: '999999999' }]))).status, 400);
      const initial = make([bulkItem(3), pieceItem([first])]);
      const initialResponses = await Promise.all([send(path, initial), send(path, initial)]);
      assert.deepEqual(initialResponses.map(response => response.status).sort(), [200, 201]);
      const receipt = await initialResponses[0].json();
      assert.deepEqual(await initialResponses[1].json().then(row => [row.id, row.reference]), [receipt.id, receipt.reference]);
      assert.match(receipt.reference, /^RET-\d+$/);
      assert.deepEqual(await get('/material-returns/summary'), {
        ...returnSummary, total: returnSummary.total + 1, fullSize: returnSummary.fullSize + 1,
      });
      assert.equal((await get('/material-returns/sources?status=partial&q=RETURN-BULK')).sources[0].id, issue.id);
      assert.equal((await get('/material-returns?type=full&q=RETURN-BULK')).returns[0].reference, receipt.reference);
      assert.deepEqual((await get('/material-returns?type=remnant&q=RETURN-BULK')).returns, []);
      assert.equal((await send(path, { ...initial, reason: 'Modified replay' })).status, 409);
      assert.equal((await send(path, make([pieceItem([first], 1, '1')]))).status, 409);
      assert.equal((await send(path, make([bulkItem(1, 3, '0')]))).status, 409);

      const concurrent = await Promise.all([send(path, make([bulkItem(5, 3, '1')])), send(path, make([bulkItem(5, 3, '1')]))]);
      assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
      const beforeFailure = await ledgerCounts();
      const beforeDetail = await get(path);
      const beforeHistory = await get('/material-returns');
      assert.equal((await send(path, make([pieceItem([second], 1, '1')], { reason: 'Test return rollback' }))).status, 500);
      assert.deepEqual(await ledgerCounts(), beforeFailure);
      assert.deepEqual(await get(path), beforeDetail);
      assert.deepEqual(await get('/material-returns'), beforeHistory);

      const individual = await Promise.all([send(path, make([pieceItem([second, third], 1, '1')])),
        send(path, make([pieceItem([second], 1, '1')]))]);
      assert.deepEqual(individual.map(response => response.status).sort(), [201, 409]);
      const remaining = (await get(path)).lines.find(line => line.id === trackedLine.id);
      if (remaining.remaining) assert.equal((await send(path, make([pieceItem([third], 2, '2')]))).status, 201);
      const final = await get(path);
      assert.deepEqual(final.lines.map(line => [line.issued, line.returned, line.remaining]), [[8, 8, 0], [3, 3, 0]]);
      assert.equal((await get('/material-returns/summary')).pending, returnSummary.pending - 1);
      assert.ok(final.lines[1].pieces.every(piece => piece.status === 'returned_full'));
      assert.equal(final.lines[1].pieces[0].specification.length_mm, '1200.125');
      const history = await get('/material-returns');
      assert.ok(history.returns.some(row => row.reference === receipt.reference && row.lines.length === 2));
      assert.ok((await get('/movements?productId=' + trackedProduct.id)).movements.some(row => row.kind === 'return'));
      assert.equal((await get('/dashboard')).returnedProducts, 3);
      const [ledgerRows] = await db.execute(`SELECT b.product_id,b.quantity,SUM(l.quantity_delta) AS net
        FROM stock_balances b JOIN stock_movement_lines l USING(product_id,location_id)
        WHERE b.location_id=? AND b.product_id IN (?,?) GROUP BY b.product_id,b.quantity ORDER BY b.product_id`,
      [newRack.insertId, bulk.id, trackedProduct.id]);
      assert.deepEqual(ledgerRows.map(row => [row.quantity, Number(row.net)]), [[8, 8], [3, 3]]);
      const [[audit]] = await db.execute("SELECT COUNT(*) AS total FROM audit_events WHERE action='material_return.posted' AND entity_id=?", [receipt.id]);
      assert.equal(Number(audit.total), 1);
    });

    await t.test('partial returns preserve full-sized stock and create geometry, traceability and audit atomically', async () => {
      const trackedProduct = await send('/products', { ...product, name: 'Original plate name', sku: 'REM-TRK', remnantTracking: true,
        materialGrade: 'A36', length_mm: '1000', width_mm: '200', thickness_mm: '3', quantity: 4, requestId: randomUUID() }).then(r => r.json());
      const out = await send('/movements', { kind: 'out', requestId: randomUUID(), reason: 'Cut plate',
        lines: [{ productId: trackedProduct.id, locationId: location.insertId, quantity: 2 }] });
      assert.equal(out.status, 201);
      const issue = await out.json();
      const path = '/material-returns/sources/' + issue.id;
      const [line] = (await get(path)).lines;
      const [first, second] = line.pieces;
      const partial = (piece, extraFields = {}) => ({ requestId: randomUUID(), destinationId: newRack.insertId,
        reason: 'Reusable plate offcut', remnant: { sourceLineId: line.id, pieceId: piece.id,
          dimensions: { length_mm: '125.125', width_mm: '50.250' } }, ...extraFields });
      const beforeStock = await get('/inventory?productId=' + trackedProduct.id);
      const beforeDashboard = await get('/dashboard');
      const beforeReturns = await get('/material-returns/summary');
      assert.equal((await get('/material-returns')).canCreateRemnant, true);
      assert.equal((await send(path, partial(first), staff)).status, 403);
      assert.equal((await send(path, partial(first), '')).status, 401);
      assert.equal((await send(path, partial(first, { destinationId: inactive.insertId }))).status, 400);
      assert.equal((await send(path, partial(first, { remnant: { ...partial(first).remnant, sourceLineId: '9999' } }))).status, 400);
      assert.equal((await send(path, partial(first, { remnant: { ...partial(first).remnant, dimensions: { length_mm: '1001', width_mm: '20' } } }))).status, 400);
      assert.equal((await send(path, partial(first, { remnant: { ...partial(first).remnant,
        dimensions: { length_mm: '100', width_mm: '20', cutouts: [] } } }))).status, 400);
      const beforeLedger = await ledgerCounts();
      const beforeRemnants = await get('/remnants');
      assert.equal((await send(path, partial(first, { remarks: 'Test geometry rollback' }))).status, 500);
      assert.deepEqual(await ledgerCounts(), beforeLedger);
      assert.deepEqual(await get('/remnants'), beforeRemnants);
      assert.equal((await get(path)).lines[0].pieces[0].status, 'issued');
      const input = partial(first);
      const outcomes = await Promise.all([send(path, input), send(path, input)]);
      assert.deepEqual(outcomes.map(response => response.status).sort(), [200, 201]);
      const [posted, repeated] = await Promise.all(outcomes.map(response => response.json()));
      assert.match(posted.remnant, /^REM-\d+$/);
      assert.equal(repeated.remnant, posted.remnant);
      assert.equal((await send(path, partial(first))).status, 409);
      assert.equal((await send(path, { requestId: randomUUID(), destinationId: newRack.insertId, reason: 'Return unused',
        lines: [{ sourceLineId: line.id, pieceIds: [first.id], expectedQuantity: 0, expectedVersion: '0' }] })).status, 409);
      const simultaneous = await Promise.all([send(path, partial(second)), send(path, partial(second))]);
      assert.deepEqual(simultaneous.map(response => response.status).sort(), [201, 409]);
      assert.deepEqual(await get('/inventory?productId=' + trackedProduct.id), beforeStock);
      const remnants = await get('/remnants?q=REM-TRK&status=available&location=' + newRack.insertId + '&sort=code');
      assert.equal(remnants.remnants.length, 2);
      assert.equal(new Set(remnants.remnants.map(row => row.code)).size, 2);
      const item = remnants.remnants.find(row => row.code === posted.remnant);
      assert.equal(item.geometry.usable_area_mm2, '6287.531');
      assert.deepEqual(item.geometry.dimensions, { length_mm: '125.125', width_mm: '50.250', thickness_mm: '3.000' });
      const detail = await get('/remnants/' + item.id);
      assert.equal(detail.original_specification.name, 'Original plate name');
      assert.equal(detail.original_specification.length_mm, '1000.000');
      assert.equal((await send('/products/' + trackedProduct.id, { ...metadata, name: 'Renamed plate after issue', sku: 'REM-TRK',
        active: true, remnantTracking: true, materialGrade: 'A36', length_mm: '1000', width_mm: '200', thickness_mm: '3' }, admin, 'PUT')).status, 204);
      assert.equal((await get('/remnants/' + item.id)).name, 'Original plate name');
      assert.equal(detail.parent_remnant_id, null);
      assert.equal(detail.issue_reference, issue.reference);
      assert.equal(detail.events[0].event_type, 'created');
      const movements = (await get('/movements?productId=' + trackedProduct.id)).movements;
      const rel = movements.find(row => row.reference === posted.reference);
      assert.deepEqual(rel.lines, []);
      assert.equal(rel.remnants[0].code, posted.remnant);
      const [[audit]] = await db.execute("SELECT COUNT(*) AS total FROM audit_events WHERE action='remnant.created' AND entity_id=?", [item.id]);
      assert.equal(Number(audit.total), 1);
      const afterDashboard = await get('/dashboard');
      assert.equal(afterDashboard.availableRemnants, beforeDashboard.availableRemnants + 2);
      assert.equal(afterDashboard.returnedProducts, beforeDashboard.returnedProducts + 1);
      assert.deepEqual(await get('/material-returns/summary'), {
        ...beforeReturns, total: beforeReturns.total + 2, remnant: beforeReturns.remnant + 2, pending: beforeReturns.pending - 1,
      });
    });

    await t.test('remnant issuance, returns, lineage and disposal keep the full-sized ledger unchanged', async () => {
      assert.equal((await get('/remnant-lifecycle')).canManage, true);
      const [root, secondRoot] = (await get('/remnants?q=REM-TRK&status=available&sort=code')).remnants;
      const productId = root.product_id;
      const stockBefore = await get('/inventory?productId=' + productId);
      const ledgerBefore = (await ledgerCounts())[2];
      const dashboardBefore = await get('/dashboard');
      const action = (row, type, payload, cookie) => send('/remnants/' + row.id + '/' + type, payload, cookie);
      const body = (extra = {}) => ({ requestId: randomUUID(), reason: 'Lifecycle verification', ...extra });
      const issueOf = async row => (await get('/remnant-issues?q=' + row.code)).issues.find(issue => issue.code === row.code);
      const issueBody = body({ customerReference: 'Workshop project' });
      assert.equal((await action(root, 'issue', issueBody, '')).status, 401);
      assert.equal((await action(root, 'issue', issueBody, staff)).status, 403);
      assert.equal((await action(root, 'issue', { ...issueBody, reason: '' })).status, 400);
      const competingIssue = body({ customerReference: 'Alternate workshop' });
      const concurrent = await Promise.all([action(root, 'issue', issueBody), action(root, 'issue', competingIssue)]);
      assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
      const [winner, rejected] = concurrent[0].status === 201 ? [issueBody, competingIssue] : [competingIssue, issueBody];
      const issued = await issueOf(root);
      assert.equal(issued.customer_reference, winner.customerReference);
      assert.match(issued.reference, /^ROUT-\d+$/);
      assert.equal((await action(root, 'issue', winner)).status, 200);
      assert.equal((await action(root, 'issue', rejected)).status, 409);
      assert.equal((await get('/dashboard')).availableRemnants, dashboardBefore.availableRemnants - 1);
      const returnBody = (issue, disposition, extra = {}) => body({ issueEventId: issue.id, destinationId: location.insertId, disposition, ...extra });
      const full = returnBody(issued, 'unused');
      assert.equal((await action(root, 'return', { ...full, destinationId: inactive.insertId })).status, 400);
      const returned = await Promise.all([action(root, 'return', full), action(root, 'return', full)]);
      assert.deepEqual(returned.map(response => response.status).sort(), [200, 201]);
      const restored = await get('/remnants/' + root.id);
      assert.equal(restored.status, 'available');
      assert.equal(restored.location, 'Test Rack');
      assert.deepEqual(restored.geometry, root.geometry);
      assert.deepEqual(restored.children, []);
      assert.equal((await action(root, 'issue', body())).status, 201);
      const newIssue = await issueOf(root);
      assert.notEqual(newIssue.id, issued.id);
      assert.equal((await action(root, 'return', returnBody(issued, 'unused'))).status, 409);
      assert.equal((await action(root, 'return', returnBody(newIssue, 'remnant', { dimensions: { length_mm: '200', width_mm: '15' } }))).status, 400);
      assert.equal((await action(root, 'return', returnBody(newIssue, 'remnant', { dimensions: { length_mm: '20', width_mm: '15', cutouts: [] } }))).status, 400);
      const partial = async (row, issue, length) => {
        const response = await action(row, 'return', returnBody(issue, 'remnant', { dimensions: { length_mm: length, width_mm: '15' } }));
        assert.equal(response.status, 201);
        const receipt = await response.json();
        return (await get('/remnants?q=' + receipt.remnant)).remnants.find(item => item.code === receipt.remnant);
      };
      const child = await partial(root, newIssue, '60');
      assert.equal(child.parent_remnant_id, root.id);
      assert.equal((await action(child, 'issue', body())).status, 201);
      const grandchild = await partial(child, await issueOf(child), '20');
      const detail = await get('/remnants/' + grandchild.id);
      assert.equal(detail.root_id, root.id);
      assert.equal(detail.parent_remnant_id, child.id);
      assert.equal(detail.original_specification.length_mm, '1000.000');
      assert.equal((await get('/remnants/' + root.id)).status, 'replaced_by_children');
      assert.equal((await get('/remnants/' + child.id)).children[0].id, grandchild.id);
      assert.equal((await action(child, 'dispose', body())).status, 409);
      assert.equal((await action(grandchild, 'dispose', body({ remarks: 'Test geometry rollback' }))).status, 500);
      assert.equal((await get('/remnants/' + grandchild.id)).status, 'available');
      assert.equal((await action(grandchild, 'dispose', body())).status, 201);
      assert.equal((await get('/remnants/' + grandchild.id)).status, 'disposed');
      assert.equal((await action(grandchild, 'dispose', body())).status, 409);
      assert.equal((await action(secondRoot, 'issue', body())).status, 201);
      assert.equal((await action(secondRoot, 'return', returnBody(await issueOf(secondRoot), 'unusable'))).status, 201);
      assert.equal((await get('/remnants/' + secondRoot.id)).status, 'disposed');
      const history = (await get('/movements?productId=' + productId)).movements.filter(row => ['remnant_out', 'remnant_return', 'disposal'].includes(row.kind));
      assert.ok(history.some(row => row.remnants?.some(item => item.code === grandchild.code && item.event === 'disposed')));
      assert.ok(history.every(row => row.lines.length === 0));
      assert.deepEqual(await get('/inventory?productId=' + productId), stockBefore);
      assert.equal((await ledgerCounts())[2], ledgerBefore);
      assert.equal((await get('/dashboard')).availableRemnants, dashboardBefore.availableRemnants - 2);
      assert.equal((await get('/dashboard')).returnedProducts, dashboardBefore.returnedProducts);
    });

    await t.test('unusable ordinary stock and tracked pieces consume only the issued allowance', async () => {
      const tracked = (await get('/products?q=REM-TRK')).products[0];
      const bulk = (await get('/products?q=RETURN-BULK')).products[0];
      const out = await send('/movements', { kind: 'out', requestId: randomUUID(), reason: 'Material lifecycle fixture',
        lines: [{ productId: tracked.id, locationId: location.insertId, quantity: 1 }, { productId: bulk.id, locationId: location.insertId, quantity: 2 }] });
      assert.equal(out.status, 201);
      const path = '/material-returns/sources/' + (await out.json()).id;
      const { lines } = await get(path);
      const ordinary = lines.find(line => line.product_id === bulk.id);
      const piece = lines.find(line => line.product_id === tracked.id);
      const request = { requestId: randomUUID(), destinationId: newRack.insertId, reason: 'Damaged at job site', disposition: 'unusable',
        lines: [{ sourceLineId: ordinary.id, quantity: 1 }, { sourceLineId: piece.id, pieceIds: [piece.pieces[0].id] }] };
      const before = await Promise.all([get('/inventory?productId=' + tracked.id), get('/inventory?productId=' + bulk.id)]);
      assert.equal((await send(path, { ...request, lines: [{ sourceLineId: ordinary.id, quantity: 3 }] })).status, 409);
      const results = await Promise.all([send(path, request), send(path, request)]);
      assert.deepEqual(results.map(response => response.status).sort(), [200, 201]);
      const receipt = await results[0].json();
      assert.match(receipt.reference, /^DSP-\d+$/);
      const refreshed = (await get(path)).lines;
      assert.equal(refreshed.find(line => line.id === ordinary.id).remaining, 1);
      assert.equal(refreshed.find(line => line.id === piece.id).pieces[0].status, 'disposed');
      assert.equal((await send(path, { ...request, requestId: randomUUID() })).status, 409);
      const history = await get('/material-returns');
      assert.ok(history.returns.find(row => row.reference === receipt.reference).lines.every(line => line.disposition === 'unusable'));
      const disposal = (await get('/movements?productId=' + bulk.id)).movements.find(row => row.reference === receipt.reference);
      assert.deepEqual(disposal.lines, []);
      assert.deepEqual(disposal.unusableItems.map(row => [row.sku, row.quantity]), [[bulk.sku, 1]]);
      assert.deepEqual(await Promise.all([get('/inventory?productId=' + tracked.id), get('/inventory?productId=' + bulk.id)]), before);
    });

    await t.test('Excel export and staged previews use current MySQL balances without applying changes', async () => {
      const exportPath = '/inventory-excel/export';
      const fetchExcel = (path, options = {}, cookie = admin) => fetch(origin + path, {
        ...options, headers: { ...options.headers, ...(cookie && { Cookie: cookie }) },
      });
      assert.equal((await fetchExcel(exportPath, {}, '')).status, 401);
      const response = await fetchExcel(exportPath);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /spreadsheetml/);
      const bytes = Buffer.from(await response.arrayBuffer());
      const inspection = await readInventoryWorkbook(bytes);
      assert.deepEqual(inspection.sheets.map(sheet => sheet.name), ['Inventory by Location', 'Product Summary', 'Export Information']);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(bytes);
      const sheet = workbook.getWorksheet('Inventory by Location');
      const columns = { sku: 2, storage: 6, quantity: 10 };
      const apiInventory = (await get('/inventory?productId=' + created.id)).products[0];
      const data = sheet.getRows(2, sheet.rowCount - 1);
      const productRows = data.filter(row => row.getCell(columns.sku).value === 'TEST-RECEIPT');
      assert.ok(productRows.length >= 2);
      const sum = productRows.reduce((total, row) => total + (row.getCell(columns.quantity).value ?? 0), 0);
      assert.equal(sum, Number(apiInventory.available_quantity));
      assert.ok(data.some(row => row.getCell(columns.sku).value === 'TEST-PIECES' &&
        row.getCell(18).value === null));
      const selected = productRows.find(row => row.getCell(columns.storage).value === 'Test Rack');
      const quantity = selected.getCell(columns.quantity).value;
      assert.equal(typeof quantity, 'number');
      selected.getCell(columns.quantity).value = quantity + 1;
      const edited = Buffer.from(await workbook.xlsx.writeBuffer());
      const previewPath = '/inventory-excel/preview?' + new URLSearchParams({ sheet: sheet.name, header: '1', name: 'cycle-count.xlsx' });
      const upload = { method: 'POST', body: edited, headers: { 'Content-Type': workbookType } };
      assert.equal((await fetchExcel(previewPath, upload, '')).status, 401);
      assert.equal((await fetchExcel(previewPath, upload, staff)).status, 403);
      assert.equal((await fetchExcel('/inventory-excel/workbook', { ...upload, body: Buffer.from('invalid') })).status, 400);
      assert.equal((await fetchExcel('/inventory-excel/workbook', upload)).status, 200);
      const before = await get('/inventory?productId=' + created.id);
      const priorHistory = await get('/movements?productId=' + created.id);
      const stage = await fetchExcel(previewPath, upload);
      assert.equal(stage.status, 200);
      const preview = await stage.json();
      assert.equal(preview.staged, true);
      assert.equal(preview.rows.find(row => row.row === selected.number).status, 'quantity_increase');
      assert.equal(preview.rows.find(row => row.row === selected.number).delta, 1);
      const saved = await get('/inventory-excel/batches/' + preview.batchId);
      assert.deepEqual(saved.rows, preview.rows);
      assert.equal((await get('/inventory-excel/batches')).batches[0].status, 'previewed');
      assert.equal((await fetchExcel('/inventory-excel/batches/' + preview.batchId, {}, staff)).status, 403);
      const duplicate = await fetchExcel(previewPath, upload).then(r => r.json());
      assert.equal(duplicate.duplicate, true);
      assert.equal(duplicate.batchId, preview.batchId);
      const [[audit]] = await db.execute("SELECT COUNT(*) AS total FROM audit_events WHERE action='inventory_sync.previewed' AND entity_id=?", [String(preview.batchId)]);
      assert.equal(Number(audit.total), 1);
      assert.deepEqual(await get('/inventory?productId=' + created.id), before);
      assert.deepEqual(await get('/movements?productId=' + created.id), priorHistory);
      const [[balanceRow]] = await db.execute('SELECT version FROM stock_balances WHERE product_id=? AND location_id=?', [created.id, location.insertId]);
      assert.equal(typeof balanceRow.version, 'string');
      const direction = quantity > 0 ? ['out', 'in'] : ['in', 'out'];
      for (const kind of direction) assert.equal((await send('/products/' + created.id + '/movements', { kind,
        requestId: randomUUID(), locationId: location.insertId, quantity: 1, reason: 'Version-only conflict fixture' })).status, 201);
      const stale = await fetchExcel(previewPath, upload).then(r => r.json());
      const staleRow = stale.rows.find(row => row.row === selected.number);
      assert.equal(stale.duplicate, true);
      assert.equal(staleRow.status, 'conflict');
      assert.equal(staleRow.current, quantity);
      assert.equal(staleRow.baseline, 'stale');
      const action = (id, name, body = {}, cookie = admin) => send('/inventory-excel/batches/' + id + '/' + name, body, cookie);
      assert.equal((await action(preview.batchId, 'approve')).status, 409);
      assert.equal((await action(preview.batchId, 'reject', { reason: 'Stale worksheet' })).status, 200);
      assert.equal((await get('/inventory-excel/batches/' + preview.batchId)).rejection.reason, 'Stale worksheet');
      async function editAndStage(name, edit) {
        const current = new ExcelJS.Workbook();
        await current.xlsx.load(Buffer.from(await (await fetchExcel(exportPath)).arrayBuffer()));
        const sheet = current.getWorksheet('Inventory by Location');
        edit(sheet.getRows(2, sheet.rowCount - 1));
        const url = '/inventory-excel/preview?' + new URLSearchParams({ name, sheet: sheet.name, header: '1' });
        const response = await fetchExcel(url, { ...upload, body: Buffer.from(await current.xlsx.writeBuffer()) });
        assert.equal(response.status, 200);
        const result = await response.json();
        assert.equal(result.staged, true);
        return result.batchId;
      }
      const matches = (row, sku, rack) => row.getCell(columns.sku).value === sku && row.getCell(columns.storage).value === rack;
      const updateRows = (all, title) => {
        const main = all.find(row => matches(row, 'TEST-RECEIPT', 'Test Rack'));
        const second = all.find(row => matches(row, 'TEST-RECEIPT', 'Second Rack'));
        const third = all.find(row => matches(row, 'RETURN-BULK', 'Test Rack'));
        main.getCell(3).value = title;
        main.getCell(5).value = 'Second Rack';
        main.getCell(columns.quantity).value = main.getCell(columns.quantity).value + 1;
        assert.ok(second.getCell(columns.quantity).value > 0);
        second.getCell(columns.quantity).value = 0;
        third.getCell(columns.quantity).value = third.getCell(columns.quantity).value + 1;
      };
      const rollbackId = await editAndStage('rollback-sync.xlsx', rows => updateRows(rows, 'Rollback synchronization'));
      const guard = await get('/inventory?productId=' + created.id);
      const ledger = await ledgerCounts();
      assert.equal((await action(rollbackId, 'approve')).status, 200);
      assert.equal((await action(rollbackId, 'post')).status, 500);
      const rolledBack = await get('/inventory-excel/batches/' + rollbackId);
      assert.equal(rolledBack.status, 'approved');
      assert.match(rolledBack.lastFailure.message, /rolled back/);
      assert.deepEqual(await get('/inventory?productId=' + created.id), guard);
      assert.deepEqual((await ledgerCounts()).slice(0, 4), ledger.slice(0, 4));
      assert.ok(rolledBack.rows.every(row => !row.applied));
      const staleId = await editAndStage('stale-after-approval.xlsx', rows => updateRows(rows, 'Stale synchronization'));
      assert.equal((await action(staleId, 'approve')).status, 200);
      for (const kind of direction) assert.equal((await send('/products/' + created.id + '/movements', { kind,
        requestId: randomUUID(), locationId: location.insertId, quantity: 1, reason: 'Concurrent correction fixture' })).status, 201);
      assert.equal((await action(staleId, 'post')).status, 409);
      assert.match((await get('/inventory-excel/batches/' + staleId)).lastFailure.message, /refreshed preview/);
      const modifiedId = await editAndStage('modified-after-approval.xlsx', rows => updateRows(rows, 'Modified synchronization'));
      assert.equal((await action(modifiedId, 'approve')).status, 200);
      await db.execute("UPDATE import_batches SET payload=JSON_SET(payload,'$.header',7) WHERE id=?", [modifiedId]);
      assert.equal((await action(modifiedId, 'post')).status, 409);
      assert.match((await get('/inventory-excel/batches/' + modifiedId)).lastFailure.message, /approved source record has changed/);
      const goodId = await editAndStage('approved-sync.xlsx', rows => updateRows(rows, 'Approved synchronization'));
      assert.equal((await action(goodId, 'post')).status, 409);
      assert.equal((await action(goodId, 'approve', {}, staff)).status, 403);
      assert.equal((await action(goodId, 'approve', { quantity: 999 })).status, 400);
      const approvals = await Promise.all([action(goodId, 'approve'), action(goodId, 'approve')]);
      assert.deepEqual(approvals.map(row => row.status).sort(), [200, 409]);
      const posts = await Promise.all([action(goodId, 'post'), action(goodId, 'post')]);
      assert.deepEqual(posts.map(row => row.status), [200, 200]);
      const posted = await Promise.all(posts.map(row => row.json()));
      assert.deepEqual(posted.map(row => row.replayed).sort(), [false, true]);
      assert.equal(posted[0].quantityAdjustments, 3);
      assert.equal(posted[0].catalogueChanges, 1);
      const completed = await get('/inventory-excel/batches/' + goodId);
      assert.equal(completed.status, 'committed');
      assert.equal(completed.rows.filter(row => row.applied && row.movementReference).length, 3);
      assert.deepEqual(completed.applied.movementReferences, posted[0].movementReferences);
      const editedProduct = await get('/products/' + created.id);
      assert.equal(editedProduct.default_location_id, extra.insertId);
      assert.equal(editedProduct.name, 'Approved synchronization');
      assert.equal(editedProduct.stock.find(row => row.id === location.insertId).quantity, quantity + 1);
      assert.equal(editedProduct.stock.find(row => row.id === extra.insertId).quantity, 0);
      assert.equal((await get('/inventory-excel/batches?status=committed&q=approved')).batches[0].id, goodId);
      const latest = await readInventoryWorkbook(Buffer.from(await (await fetchExcel(exportPath)).arrayBuffer()));
      const updatedSheet = latest.sheets[0];
      assert.equal(updatedSheet.getRows(2, updatedSheet.rowCount - 1).find(row =>
        matches(row, 'TEST-RECEIPT', 'Test Rack')).getCell(columns.quantity).value, quantity + 1);
      assert.equal((await get('/movements?productId=' + created.id)).movements[0].reference, completed.applied.movementReferences[0]);
      const catalogueOnly = await editAndStage('catalogue-only.xlsx', rows => {
        rows.find(row => matches(row, 'TEST-RECEIPT', 'Test Rack')).getCell(3).value = 'Catalogue only';
      });
      const beforeCatalogue = (await ledgerCounts())[1];
      assert.equal((await action(catalogueOnly, 'approve')).status, 200);
      assert.equal((await action(catalogueOnly, 'post').then(row => row.json())).quantityAdjustments, 0);
      assert.equal((await ledgerCounts())[1], beforeCatalogue);
    });

    await t.test('persistent stock episodes follow committed stock and track reads by user and revision', async () => {
      configureStockAlerts();
      const fixture = { ...product, sku: 'ALERT-FIXTURE', stockUnit: 'pieces', quantity: 2, reorderLevel: 2, requestId: randomUUID() };
      const response = await send('/products', fixture);
      assert.equal(response.status, 201);
      const { id } = await response.json();
      const currentAlert = async () => {
        const [[row]] = await db.execute('SELECT id,alert_type,revision,resolved_at FROM stock_alerts WHERE active_product_id=?', [id]);
        return row;
      };
      let alert = await currentAlert();
      assert.equal(alert.alert_type, 'low_stock');
      const first = alert.id;
      const path = '/stock-alerts/' + first;
      const read = (path, cookie) => fetch(origin + path, { headers: { Cookie: cookie } }).then(result => result.json());
      assert.equal((await fetch(origin + '/stock-alerts')).status, 401);
      assert.equal((await send('/stock-alerts/reconcile', {}, staff)).status, 403);
      assert.equal((await send(path + '/read', { revision: 1, userId: 2 })).status, 400);
      assert.equal((await send(path + '/read', { revision: 1 })).status, 204);
      assert.equal((await get(path)).is_read, true);
      assert.equal((await read(path, staff)).is_read, false);
      const move = (kind, amount, locationId = location.insertId, reason = 'Notification test') => send('/products/' + id + '/movements', {
        kind, locationId, quantity: amount, reason, requestId: randomUUID(),
      });
      assert.equal((await move('in', 1, extra.insertId)).status, 201);
      assert.equal(await currentAlert(), undefined);
      assert.equal((await get(path)).is_read, true);
      assert.equal((await move('out', 1, extra.insertId)).status, 201);
      alert = await currentAlert();
      assert.notEqual(alert.id, first);
      const recurring = '/stock-alerts/' + alert.id;
      assert.equal((await send('/products/' + id + '/movements', { kind: 'transfer', requestId: randomUUID(),
        locationId: location.insertId, destinationId: extra.insertId, quantity: 1, reason: 'No stock total change',
        expectedQuantity: 2, expectedVersion: '1', expectedDestination: 0, expectedDestinationVersion: '2' })).status, 201);
      assert.deepEqual(await currentAlert(), alert);
      const simultaneous = await Promise.all([move('out', 1, location.insertId), move('out', 1, extra.insertId)]);
      assert.deepEqual(simultaneous.map(result => result.status).sort(), [201, 201]);
      assert.equal((await currentAlert()).alert_type, 'out_of_stock');
      assert.equal((await currentAlert()).revision, 2);
      assert.equal((await send(recurring + '/read', { revision: 1 })).status, 409);
      assert.equal((await send('/stock-alerts/read-all', {}, staff)).status, 204);
      assert.equal((await read(recurring, staff)).is_read, true);
      assert.equal((await get(recurring)).is_read, false);
      assert.equal((await get('/stock-alerts?status=resolved')).alerts.find(row => row.id === first).resolved_at != null, true);
      assert.equal((await move('in', 1, location.insertId, 'Force alert rollback')).status, 500);
      assert.equal((await currentAlert()).revision, 2);
      assert.equal(Number((await get('/inventory?productId=' + id)).products[0].available_quantity), 0);
      assert.equal((await move('in', 1)).status, 201);
      assert.equal((await currentAlert()).revision, 3);
      assert.equal((await read(recurring, staff)).is_read, false);
      assert.deepEqual((await get(recurring)).events.map(event => event.action),
        ['stock_alert.opened', 'stock_alert.escalated', 'stock_alert.de_escalated']);
      const { requestId: _request, quantity: _quantity, ...catalogue } = fixture;
      assert.equal((await send('/products/' + id, { ...catalogue, active: true, reorderLevel: 0 }, admin, 'PUT')).status, 204);
      assert.equal(await currentAlert(), undefined);
      assert.equal((await move('out', 1)).status, 201);
      assert.equal((await currentAlert()).alert_type, 'out_of_stock');
      assert.equal((await send('/products/' + id + '/status', { active: false }, admin, 'PATCH')).status, 204);
      assert.equal(await currentAlert(), undefined);
      const notInitialized = await send('/products', { ...fixture, sku: 'ALERT-NOT-INITIALIZED', quantity: 0,
        reorderLevel: '', requestId: randomUUID() }).then(row => row.json());
      const reconcile = await send('/stock-alerts/reconcile', {});
      assert.equal(reconcile.status, 200);
      const repeated = await send('/stock-alerts/reconcile', {}).then(row => row.json());
      assert.equal(repeated.changed, 0);
      const [[uninitialized]] = await db.execute('SELECT COUNT(*) AS total FROM stock_alerts WHERE product_id=?', [notInitialized.id]);
      assert.equal(Number(uninitialized.total), 0);
      const opening = await send('/movements', { kind: 'opening', reason: 'Initialize notification fixture', requestId: randomUUID(),
        effectiveDate: '2020-01-01', lines: [{ productId: notInitialized.id, locationId: location.insertId, quantity: 0 }] });
      assert.equal(opening.status, 201);
      const [[zeroWithMissingThreshold]] = await db.execute('SELECT alert_type FROM stock_alerts WHERE active_product_id=?', [notInitialized.id]);
      assert.equal(zeroWithMissingThreshold.alert_type, 'out_of_stock');
      const positive = await send('/products/' + notInitialized.id + '/movements', { kind: 'in', locationId: location.insertId,
        quantity: 1, reason: 'Missing threshold is effectively zero', requestId: randomUUID() });
      assert.equal(positive.status, 201);
      const [[cleared]] = await db.execute('SELECT active_product_id FROM stock_alerts WHERE product_id=?', [notInitialized.id]);
      assert.equal(cleared.active_product_id, null);

      const syncBook = new ExcelJS.Workbook();
      const exportResponse = await fetch(origin + '/inventory-excel/export', { headers: { Cookie: admin } });
      assert.equal(exportResponse.status, 200);
      await syncBook.xlsx.load(Buffer.from(await exportResponse.arrayBuffer()));
      const syncSheet = syncBook.getWorksheet('Inventory by Location');
      const target = syncSheet.getRows(2, syncSheet.rowCount - 1).find(row => row.getCell(2).value === 'ALERT-NOT-INITIALIZED');
      const selectedBook = new ExcelJS.Workbook();
      const selectedSheet = selectedBook.addWorksheet(syncSheet.name);
      selectedSheet.addRow(syncSheet.getRow(1).values);
      const changed = selectedSheet.addRow(target.values);
      changed.getCell(10).value = 6;
      changed.getCell(19).value = 4;
      const stagedResponse = await fetch(origin + '/inventory-excel/preview?' + new URLSearchParams({
        name: 'notification-sync.xlsx', header: '1', sheet: syncSheet.name,
      }), { method: 'POST', headers: { Cookie: admin, 'Content-Type': workbookType }, body: Buffer.from(await selectedBook.xlsx.writeBuffer()) });
      assert.equal(stagedResponse.status, 200);
      const { batchId, rows: preview } = await stagedResponse.json();
      assert.deepEqual(preview.map(row => [row.sku, row.status]), [['ALERT-NOT-INITIALIZED', 'quantity_increase']]);
      assert.equal((await send('/inventory-excel/batches/' + batchId + '/approve', {})).status, 200);
      assert.equal((await send('/inventory-excel/batches/' + batchId + '/post', {})).status, 200);
      const [[noIntermediateEpisode]] = await db.execute('SELECT COUNT(*) AS total FROM stock_alerts WHERE product_id=?', [notInitialized.id]);
      assert.equal(Number(noIntermediateEpisode.total), 1);
      const [[expected]] = await db.query(`SELECT COUNT(*) AS total FROM products p JOIN (
        SELECT s.product_id,SUM(IF(l.active,s.quantity,0)) AS available FROM stock_balances s JOIN locations l ON l.id=s.location_id
        WHERE s.has_movement GROUP BY s.product_id
      ) x ON x.product_id=p.id WHERE p.active AND (x.available=0 OR x.available<=COALESCE(p.reorder_level,0))`);
      assert.equal((await get('/stock-alerts/summary')).active, Number(expected.total));
      const dashboard = await get('/dashboard');
      assert.equal(dashboard.distribution.low + dashboard.distribution.out, Number(expected.total));
    });

    await t.test('reports reconcile full results, preserve historical materials, and export filtered non-signed data', async () => {
      const report = (type, filters = {}) => get('/reports/' + type + '/data?' + new URLSearchParams(filters));
      const request = (path, cookie = admin) => fetch(origin + '/reports/' + path, { headers: { Cookie: cookie } });
      const metric = (data, label) => data.metrics.find(row => row.label === label).value;
      assert.equal((await request('valuation/data', '')).status, 401);
      assert.equal((await request('inventory/export', '')).status, 401);
      assert.equal((await request('synchronization/data', staff)).status, 403);
      assert.equal((await request('missing/data')).status, 404);
      for (const query of ['from=2025-02-29', 'from=2026-03-01&to=2026-01-01', 'kind=other', 'user=x&user=y', 'location=0', 'bad=1']) {
        assert.equal((await request('movements/data?' + query)).status, 400);
      }
      assert.equal((await request('inventory/data?stockStatus=bogus')).status, 400);

      const [reportCategory] = await db.execute('INSERT INTO categories (name) VALUES (?)', ['Report fixtures']);
      const categoryId = reportCategory.insertId;
      const rack = location.insertId;
      const [otherRack] = await db.execute('INSERT INTO locations (name) VALUES (?)', ['Report second rack']);
      const catalogue = { ...metadata, categoryId, locationId: rack, stockUnit: 'plates', remnantTracking: false };
      for (const [sku, name, cost, quantity] of [
        ['000070', '=HYPERLINK("https://invalid.example","Ø plate")', '1.2345', 7],
        ['REPORT-MISSING', 'Unpriced plate', null, 3], ['REPORT-ZERO', 'Zero cost plate', '0', 2],
        ['REPORT-UNINITIALIZED', 'Uninitialized plate', null, 0], ['REPORT-OUT', 'Initialized zero plate', null, 0],
      ]) {
        const response = await send('/products', { ...catalogue, sku, name, quantity,
          unitCost: sku === '000070' ? '1.23' : cost ?? '0', requestId: randomUUID() });
        assert.equal(response.status, 201, sku);
        const { id: productId } = await response.json();
        if (cost === null) await db.execute('UPDATE products SET unit_cost=NULL WHERE id=?', [productId]);
        if (sku === '000070') {
          // The live schema can hold legacy four-place costs. Catalogue entry keeps its two-place rule.
          await db.execute('UPDATE products SET unit_cost=? WHERE id=?', [cost, productId]);
          const posting = await send('/products/' + productId + '/movements', {
            kind: 'transfer', locationId: rack, destinationId: otherRack.insertId, quantity: 2,
            expectedQuantity: 7, expectedVersion: '1', expectedDestination: 0, expectedDestinationVersion: '0',
            reason: 'Report rack transfer', requestId: randomUUID(),
          });
          assert.equal(posting.status, 201);
        } else if (sku === 'REPORT-OUT') {
          assert.equal((await send('/movements', { kind: 'opening', reason: 'Record physical zero',
            effectiveDate: '2020-01-02', lines: [{ productId, locationId: rack, quantity: 0 }], requestId: randomUUID() })).status, 201);
        }
      }
      const filter = { category: categoryId };
      const [valuation, byLocation, byCategory, dashboardData] = await Promise.all([
        report('valuation', filter), report('location', filter), report('category', filter), get('/dashboard'),
      ]);
      for (const data of [valuation, byLocation, byCategory]) {
        assert.equal(metric(data, 'Registered Active Products'), '5');
        assert.equal(metric(data, 'Initialized Products'), '4');
        assert.equal(metric(data, 'Products with Unvalued Stock'), '1');
        assert.equal(metric(data, 'Initialized Products with Confirmed Zero Cost'), '1');
        assert.equal(metric(data, 'Known Inventory Value'), '8.6415');
        assert.deepEqual(data.groups[0].rows.map(row => row.map(String)), [['plates', '12', '3']]);
      }
      assert.equal(valuation.total, 5);
      assert.equal(byLocation.total, 6);
      assert.equal(dashboardData.categories.find(row => row.id === categoryId).value, '8.6415');
      assert.deepEqual(byLocation.groups[1].rows.map(row => String(row[3])).sort(), ['2.4690', '6.1725']);
      const row = sku => valuation.rows.find(row => row.sku === sku);
      assert.deepEqual([row('REPORT-UNINITIALIZED').stock_status, row('REPORT-UNINITIALIZED').quantity], ['not_initialized', null]);
      assert.deepEqual([row('REPORT-OUT').stock_status, Number(row('REPORT-OUT').quantity)], ['out_of_stock', 0]);
      assert.equal(row('REPORT-MISSING').unit_cost, null);
      assert.equal(row('REPORT-ZERO').unit_cost, '0.0000');
      const specific = await report('valuation', { ...filter, location: otherRack.insertId });
      assert.equal(metric(specific, 'Known Inventory Value'), '2.4690');
      assert.deepEqual(specific.rows.map(row => [row.sku, Number(row.quantity)]), [['000070', 2]]);
      const [[independent]] = await db.execute(`SELECT CAST(SUM(b.quantity*p.unit_cost) AS DECIMAL(40,4)) AS total
        FROM stock_balances b JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id
        WHERE p.category_id=? AND p.active AND l.active AND b.has_movement`, [categoryId]);
      assert.equal(independent.total, metric(valuation, 'Known Inventory Value'));
      const transfers = await report('movements', { ...filter, kind: 'transfer', user: 'receipt-admin' });
      assert.equal(metric(transfers, 'Transactions'), '1');
      assert.deepEqual(transfers.groups[0].rows.map(row => row.map(String)), [['plates', '0', '0', '2', '2', '0', '0', '0']]);
      assert.deepEqual(transfers.rows.map(row => [row.stock_before, row.delta, row.stock_after]).sort(), [[0, 2, 2], [7, -2, 5]]);
      const opening = await report('stock-in', { ...filter, from: '2020-01-02', to: '2020-01-02' });
      assert.deepEqual(opening.rows.map(row => [row.type, row.sku, row.delta]), [['opening', 'REPORT-OUT', 0]]);
      assert.equal((await report('stock-in', { ...filter, from: '2020-01-01', to: '2020-01-01' })).total, 0);
      const previousDay = await history('opening', '2020-01-01 15:59:59');
      const startingDay = await history('opening', '2020-01-01 16:00:00');
      const day = await report('stock-in', { from: '2020-01-02', to: '2020-01-02' });
      assert.ok(day.rows.some(row => row.key.startsWith('4:' + startingDay + ':')));
      assert.ok(!day.rows.some(row => row.key.startsWith('4:' + previousDay + ':')));
      assert.equal((await report('movements', { customer: '___absent___' })).total, 0);
      const excelMoves = await report('movements', { kind: 'excel' });
      assert.ok(excelMoves.total > 0 && excelMoves.rows.every(row => row.batch && row.entry === 'Full-sized ledger'));
      const syncHistory = await report('synchronization');
      assert.ok(syncHistory.rows.some(row => row.status === 'committed' && Number(row.posted) > 0));
      const returns = await report('returns', { disposition: 'unused' });
      assert.ok(returns.rows.some(row => Number(row.restoration) > 0 && row.original_reference));
      assert.ok(returns.rows.some(row => row.reference.startsWith('TEST-RETURN-') && row.restoration === null));
      const offcuts = await report('returns', { disposition: 'remnant' });
      assert.ok(offcuts.rows.some(row => row.geometry && Number(row.restoration) === 0));
      const remnants = await report('remnants');
      assert.ok(remnants.rows.some(row => row.parent && row.original_spec));
      assert.ok(remnants.rows.filter(row => row.remnant_status !== 'available').every(row => row.available === 'No'));
      const lifecycle = await report('lifecycle');
      assert.ok(lifecycle.rows.some(row => row.event === 'disposed'));

      const snapshot = await request('inventory/print');
      assert.equal(snapshot.status, 200);
      const all = await snapshot.json();
      for (let pageNumber = 1; pageNumber <= Math.ceil(all.total / 25); pageNumber++) {
        const paged = await report('inventory', { page: pageNumber });
        assert.deepEqual(paged.metrics, all.metrics);
        assert.deepEqual(paged.rows, all.rows.slice((pageNumber - 1) * 25, pageNumber * 25));
      }
      const excel = await request('valuation/export?category=' + categoryId);
      assert.equal(excel.status, 200);
      const exported = await readInventoryWorkbook(Buffer.from(await excel.arrayBuffer()));
      const [info, records] = exported.sheets;
      assert.equal(records.rowCount, valuation.total + 1);
      const headers = records.getRow(1).values;
      const plate = records.getRows(2, valuation.total).find(record => record.getCell(1).value === '000070');
      assert.equal(plate.getCell(2).type, ExcelJS.ValueType.String);
      assert.equal(plate.getCell(2).value, row('000070').product);
      assert.equal(plate.getCell(headers.indexOf('Known Inventory Value')).value, '8.6415');
      const missing = records.getRows(2, valuation.total).find(record => record.getCell(1).value === 'REPORT-MISSING');
      assert.equal(missing.getCell(headers.indexOf('Unit Cost')).value, null);
      assert.ok(info.getColumn(2).values.includes('Report fixtures'));
      assert.ok(!headers.includes('JAVAPRO Baseline'));
    });

    await t.test('movement and remnant readers summarize complete records and allow staff to filter history', async () => {
      const read = (path, cookie = staff) => fetch(origin + path, { headers: { Cookie: cookie } });
      for (const path of ['/movements/summary', '/movements/history', '/movements/1/lines', '/remnants/summary', '/remnants/activity']) {
        assert.equal((await read(path, '')).status, 401);
        assert.equal((await read(path)).status, 200);
      }
      const [movements] = await db.query('SELECT id,kind FROM stock_movements');
      const [[returns]] = await db.query(`SELECT COUNT(*) AS n FROM material_returns r JOIN stock_movements m ON m.id=r.posting_movement_id
        LEFT JOIN stock_movements reversed ON reversed.reversal_of=m.id
        WHERE m.kind IN ('return','remnant_return','disposal') AND reversed.id IS NULL`);
      assert.deepEqual(await get('/movements/summary'), { total: movements.length,
        stockIn: movements.filter(row => row.kind === 'in').length, stockOut: movements.filter(row => row.kind === 'out').length,
        returns: Number(returns.n) });
      const history = await get('/movements/history?kind=opening&from=2020-01-02&to=2020-01-02&user=receipt-admin');
      assert.ok(history.movements.length >= 2);
      assert.ok(history.movements.every(row => row.kind === 'opening' && row.lines === undefined));
      const skuHistory = await get('/movements/history?kind=transfer&q=000070');
      assert.deepEqual(skuHistory.movements.map(row => row.lineCount), [2]);
      const [transfer] = skuHistory.movements;
      const [plate] = await db.execute("SELECT id FROM products WHERE sku='000070'");
      const lines = await get('/movements/' + transfer.id + '/lines?productId=' + plate[0].id);
      assert.deepEqual(lines.lines.map(line => line.quantity_delta).sort(), [-2, 2]);
      assert.equal(lines.hasNext, false);
      assert.equal((await read('/movements/history?from=2026-02-30')).status, 400);
      assert.equal((await read('/movements/history?kind=excel')).status, 400);

      const [remnants] = await db.query(`SELECT r.status,p.active AND l.active AS eligible FROM remnants r
        JOIN products p ON p.id=r.product_id JOIN locations l ON l.id=r.location_id`);
      assert.deepEqual(await get('/remnants/summary'), { total: remnants.length,
        available: remnants.filter(row => row.status === 'available' && Number(row.eligible)).length,
        issued: remnants.filter(row => row.status === 'issued').length, consumed: remnants.filter(row => row.status === 'consumed').length });
      const { events } = await get('/remnants/activity?type=created');
      assert.ok(events.length > 0 && events.every(row => row.event_type === 'created'));
      const [event] = events;
      const filtered = await get('/remnants/activity?type=created&q=' + encodeURIComponent(event.code));
      assert.ok(filtered.events.some(row => row.id === event.id));
      assert.equal((await read('/remnants/activity?type=unknown')).status, 400);
    });

    await t.test('catalogue directories keep default assignment, physical stock, and product metrics distinct', async () => {
      async function read(path, cookie = staff) {
        const response = await fetch(origin + path, { headers: { Cookie: cookie } });
        assert.equal(response.status, 200);
        return response.json();
      }
      for (const path of ['/products/summary', '/categories/directory', '/locations/directory']) {
        const unauthorized = await fetch(origin + path);
        assert.equal(unauthorized.status, 401);
        await read(path);
      }
      assert.equal((await send('/categories', { name: 'Unauthorized test' }, staff)).status, 403);
      assert.equal((await send('/locations', { name: 'Unauthorized test' }, staff)).status, 403);
      const categoryResponse = await send('/categories', { name: 'Uncategorized' });
      assert.equal(categoryResponse.status, 201);
      const { id: category } = await categoryResponse.json();
      const racks = {};
      for (const index of [1, 10, 2]) {
        const created = await send('/locations', { name: 'Catalogue Rack ' + index });
        assert.equal(created.status, 201);
        racks[index] = (await created.json()).id;
      }
      const before = await read('/products/summary');
      const registered = await send('/products', { ...metadata, categoryId: category, locationId: racks[1],
        sku: 'DIRECTORY-ONLY', name: 'Directory fixture', unitCost: '0', quantity: '3', requestId: randomUUID() });
      assert.equal(registered.status, 201);
      const { id } = await registered.json();
      const transfer = await send('/products/' + id + '/movements', { kind: 'transfer', locationId: racks[1], destinationId: racks[10],
        quantity: 1, expectedQuantity: 3, expectedVersion: '1', expectedDestination: 0, expectedDestinationVersion: '0',
        reason: 'Directory fixture placement', requestId: randomUUID() });
      assert.equal(transfer.status, 201);
      assert.equal((await send('/products/' + id + '/status', { active: false }, admin, 'PATCH')).status, 204);

      assert.deepEqual(await read('/products/summary'), { ...before, total: before.total + 1, inactive: before.inactive + 1,
        uncategorized: before.uncategorized + 1 });
      const categories = await read('/categories/directory?q=Uncategorized&assignment=with');
      assert.equal(categories.total, 1);
      assert.deepEqual(categories.entries[0], { id: category, name: 'Uncategorized', active: true, assigned: 1 });
      const locations = await read('/locations/directory?q=Catalogue+Rack');
      assert.deepEqual(locations.entries.map(row => [row.id, row.assigned, row.inStock]),
        [[racks[1], 1, 1], [racks[2], 0, 0], [racks[10], 0, 1]]);
      const unassigned = await read('/locations/directory?q=Catalogue+Rack&assignment=without&sort=name-desc');
      assert.deepEqual(unassigned.entries.map(row => [row.id, row.inStock]), [[racks[10], 1], [racks[2], 0]]);
      assert.deepEqual(unassigned.summary, locations.summary);
      const first = await read('/products?pageSize=10&page=1');
      const second = await read('/products?pageSize=10&page=2');
      assert.equal(first.pageSize, 10);
      assert.equal(first.products.length, 10);
      assert.ok(second.products.every(row => !first.products.some(item => item.id === row.id)));
      const inactive = await read('/products?category=' + category + '&location=' + racks[1] + '&status=inactive&pageSize=50');
      assert.equal(inactive.pageSize, 50);
      assert.deepEqual(inactive.products.map(row => row.id), [id]);
      const byActiveFlag = await read('/products?category=' + category + '&active=false&status=inactive');
      assert.deepEqual(byActiveFlag.products.map(row => row.id), [id]);
      assert.equal((await read('/products?q=' + encodeURIComponent(
        Array(20).fill('fixture').join(' ') + ' absent'))).total, 0);
      assert.equal((await fetch(origin + '/products?pageSize=99', { headers: { Cookie: staff } })).status, 400);
    });

    await t.test('malformed or exhausted stock requests leave balances, references and audit rows unchanged', async () => {
      const path = '/products/' + created.id + '/movements';
      const keys = [created.id, location.insertId];
      const readBalance = async () => (await db.execute(
        'SELECT quantity,CAST(version AS CHAR) AS version FROM stock_balances WHERE product_id=? AND location_id=?', keys))[0][0];
      const previous = await readBalance();
      const maxVersion = '18446744073709551615';
      await db.execute('UPDATE stock_balances SET version=? WHERE product_id=? AND location_id=?', [maxVersion, ...keys]);
      const snapshot = async () => (await db.query(`SELECT
        (SELECT COUNT(*) FROM stock_movements) AS movements,
        (SELECT COUNT(*) FROM stock_movement_lines) AS movementLines,
        (SELECT COUNT(*) FROM audit_events) AS audits,
        (SELECT COALESCE(SUM(next_value),0) FROM reference_sequences) AS sequenceTotal`))[0][0];
      try {
        const before = await snapshot();
        const receipt = { kind: 'in', requestId: randomUUID(), locationId: location.insertId, quantity: 1 };
        for (const invalid of [{ toString: 'invalid' }, -1, 0.5, 2147483648]) {
          assert.equal((await send(path, { ...receipt, quantity: invalid })).status, 400);
        }
        const opening = { kind: 'opening', requestId: randomUUID(), effectiveDate: { toString: 'invalid' },
          lines: [{ productId: created.id, locationId: location.insertId, quantity: 1 }] };
        assert.equal((await send('/movements', opening)).status, 400);
        assert.equal((await send(path, receipt)).status, 409);
        assert.deepEqual(await readBalance(), { quantity: previous.quantity, version: maxVersion });
        assert.deepEqual(await snapshot(), before);
      } finally {
        await db.execute('UPDATE stock_balances SET version=? WHERE product_id=? AND location_id=?', [previous.version, ...keys]);
      }
    });
  });
