# JAVAPRO Stage 4.7.1–4.7.5 development report

## Implementation

- The notification engine evaluates available full-sized stock using the shared stock classification SQL. It sums initialized balances at active locations for active products. A missing reorder level is treated as zero. An initialized zero is Out of Stock. Positive quantities at or below the reorder level are Low Stock. Products with no initialized balance are excluded.
- The existing database unique key and product locks keep one active episode per product. Severity changes update the same episode, increase its revision, and record the transition in the audit log. Resolution preserves the episode and the last reported severity. A later shortage opens a new episode. Resolution itself keeps the user's read status. Escalation and de-escalation make the new revision unread again.
- The shared movement writer reconciles affected products inside the transaction after all full-sized lines post. Product status, reorder level, and storage location activation are covered. Excel applies catalogue and quantity changes before a single final alert evaluation so intermediate values do not create false episodes. Movement kinds that have no full-sized lines do not trigger alerts. Changing stock and then failing the transaction rolls back alerts and audit entries together.
- The existing header bell shows each signed-in user's unread count. Notifications lists active and resolved episodes with current quantity, reorder level, creation date, read status, event details, and a link to the product. Mark as Read is bound to the displayed revision and authenticated user. Mark All as Read uses only the authenticated user's read records. An administrator-only reconciliation action requires confirmation. The eight Dashboard cards, charts, and Main Inventory classifications keep their existing meanings.
- No automatic backlog population runs at startup or on reads. Live permission checks use read-only EXPLAIN and the existing MySQL grants. A confirmed admin reconciliation can populate existing episodes or repair missed evaluations. No alert-specific deletion or unrestricted status route was added.

## Verification

| Check | Result |
| --- | --- |
| `npm.cmd test` | 38 passed, 2 opt-in cases skipped. |
| `node scripts/test-product-stock-mysql.mjs` with the installed MySQL 26.10 executable set in `JAVAPRO_MYSQLD` | 7 passed. Covered stock-out escalation, replenishment and de-escalation, resolution and recurring shortages, concurrent issues, unchanged transfer totals, independent reads, stale revisions, authorization, rollback, zero and missing thresholds, reorder and activation changes, reconciliation, and final-state Excel evaluation. Previous material and Excel regressions also passed. |
| `npm.cmd run test:e2e -- --workers=2` | 20 frontend unit cases and 35 browser cases passed on desktop, tablet, and mobile. Thirteen viewport- or credential-dependent browser cases skipped. Browser tests used isolated responses and verified the bell, history, filters, read actions, product link, and reconciliation confirmation. |
| `npm.cmd run lint` and `npm.cmd run build` | Passed. No separate type-check script is configured. |
| `npm.cmd run db:check` | All 21 live schema definitions verified. |
| `git -c core.safecrlf=false diff --check` | Passed. |

Read-only live verification matched the shared classifier to an independent MySQL query on all eligible products. There were 78 Low Stock products and 34 Out of Stock products. The notification tables still contain zero episodes and zero reads. The live notification routes verified the empty history and the enabled permission flag through a local read-only harness using a test identity at the session boundary. No live browser login was needed.

All 348 live stock balances reconciled, with zero mismatches and zero orphaned ledger pairs. All 19 inspected table fingerprints matched their starting snapshots. Both approved scoped grants were verified. No more SQL or grants are required. No live reconciliation or alert population was executed. Stage 4.7.6 remains outside this delivery. No commits or pushes were made.

## Modified paths

- `backend/src/auth.js`
- `backend/src/server.js`
- `backend/src/catalogue.js`
- `backend/src/movements.js`
- `backend/src/inventory-sync-posting.js`
- `backend/test/product-stock.mysql.test.js`
- `scripts/test-product-stock-mysql.mjs`
- `frontend/src/App.jsx`
- `frontend/src/api.js`
- `frontend/src/styles.css`
- `backend/src/stock-alerts.js` (new)
- `backend/src/stock-alert-router.js` (new)
- `frontend/src/Notifications.jsx` (new)
- `frontend/test/notifications.spec.js` (new)
- `docs/stage-4-7-notifications-report.md` (this report)

## Exact code changes

Before blocks show the pre-task working files, including pre-existing changes where they appear as context. New source files are included in full.

### backend/src/auth.js

**Before**

~~~~js
  if (!session.affectedRows) throw new HttpError(401, 'Invalid username or password.');
  res.cookie(cookie, token, { ...cookieOptions, maxAge: lifetime });
  res.json(sessionAccount(user));
}

~~~~

**After**

~~~~js
  if (!session.affectedRows) throw new HttpError(401, 'Invalid username or password.');
  res.cookie(cookie, token, { ...cookieOptions, maxAge: lifetime });
  res.json({ ...sessionAccount(user), ...(res.locals?.stockAlerts && { stockAlerts: true }) });
}

~~~~

### backend/src/server.js

**Before**

~~~~js
import { remnantLifecycleRouter } from './remnant-lifecycle.js';
import { inventoryExcelRouter } from './inventory-excel-router.js';

const app = express();
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
app.use(helmet({ strictTransportSecurity: process.env.COOKIE_SECURE === 'true' ? undefined : false,
~~~~

**After**

~~~~js
import { remnantLifecycleRouter } from './remnant-lifecycle.js';
import { inventoryExcelRouter } from './inventory-excel-router.js';
import { configureStockAlerts } from './stock-alerts.js';
import { stockAlertRouter } from './stock-alert-router.js';

const app = express();
configureStockAlerts();
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
app.use(helmet({ strictTransportSecurity: process.env.COOKIE_SECURE === 'true' ? undefined : false,
~~~~

**Before**

~~~~js
  windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again later.' },
}), signIn);
api.get('/session', authenticate, (req, res) => res.json(req.user));
api.delete('/session', authenticate, signOut);
api.put('/account/password', authenticate, changePassword);
~~~~

**After**

~~~~js
  windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again later.' },
}), (_req, res, next) => { res.locals.stockAlerts = true; next(); }, signIn);
api.get('/session', authenticate, (req, res) => res.json({ ...req.user, stockAlerts: true }));
api.delete('/session', authenticate, signOut);
api.put('/account/password', authenticate, changePassword);
~~~~

**Before**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter(), inventoryExcelRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

**After**

~~~~js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter(), inventoryExcelRouter(), stockAlertRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
~~~~

### backend/src/catalogue.js

**Before**

~~~~js
import { field, HttpError, integer, requestFields } from './validation.js';
import { productBalances } from './stock-classification.js';
import { absent, dimensionKeys as keys, dimensionLabels as labels, geometryError, productFields, productForms as forms,
  productLimits, productUnits as units, sameDecimal } from '../../shared/product-validation.js';
~~~~

**After**

~~~~js
import { field, HttpError, integer, requestFields } from './validation.js';
import { productBalances } from './stock-classification.js';
import { alertWritesAvailable, reconcileStockAlerts } from './stock-alerts.js';
import { absent, dimensionKeys as keys, dimensionLabels as labels, geometryError, productFields, productForms as forms,
  productLimits, productUnits as units, sameDecimal } from '../../shared/product-validation.js';
~~~~

**Before**

~~~~js
      const name = field(req.body?.name, 'Name', 120);
      if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select an active or inactive status.');
      const [result] = await db.execute('UPDATE ' + table + ' SET name=?,active=? WHERE id=?', [name, req.body.active, id]);
      if (!result.affectedRows) throw new HttpError(404, 'The entry was not found.');
      res.sendStatus(204);
~~~~

**After**

~~~~js
      const name = field(req.body?.name, 'Name', 120);
      if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select an active or inactive status.');
      const sql = 'UPDATE ' + table + ' SET name=?,active=? WHERE id=?';
      const args = [name, req.body.active, id];
      const [result] = table === 'locations' && await alertWritesAvailable(db) ? await transaction(async connection => {
        // Lock products before the location, in the same order as stock writers.
        await connection.query('SELECT id FROM products ORDER BY id FOR UPDATE');
        const [[location]] = await connection.execute('SELECT active FROM locations WHERE id=? FOR UPDATE', [id]);
        const result = await connection.execute(sql, args);
        if (location && Boolean(location.active) !== req.body.active) {
          const [affected] = await connection.execute('SELECT product_id FROM stock_balances WHERE location_id=? AND has_movement=TRUE', [id]);
          await reconcileStockAlerts(connection, affected.map(row => row.product_id), req.user.id);
        }
        return result;
      }) : await db.execute(sql, args);
      if (!result.affectedRows) throw new HttpError(404, 'The entry was not found.');
      res.sendStatus(204);
~~~~

**Before**

~~~~js
    const body = req.body ?? {};
    const id = idField(req.params.id, 'Product');
    await transaction(connection => updateCatalogueProduct(connection, id, body));
    res.sendStatus(204);
  });
~~~~

**After**

~~~~js
    const body = req.body ?? {};
    const id = idField(req.params.id, 'Product');
    await transaction(async connection => {
      await updateCatalogueProduct(connection, id, body);
      await reconcileStockAlerts(connection, [id], req.user.id);
    });
    res.sendStatus(204);
  });
~~~~

**Before**

~~~~js
    requestFields(req.body, ['active']);
    if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
    const [result] = await db.execute('UPDATE products SET active=?,updated_at=UTC_TIMESTAMP() WHERE id=?', [req.body.active, id]);
    if (!result.affectedRows) throw new HttpError(404, 'Product was not found.');
    res.sendStatus(204);
~~~~

**After**

~~~~js
    requestFields(req.body, ['active']);
    if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
    const sql = 'UPDATE products SET active=?,updated_at=UTC_TIMESTAMP() WHERE id=?';
    const args = [req.body.active, id];
    const [result] = await alertWritesAvailable(db) ? await transaction(async connection => {
      const result = await connection.execute(sql, args);
      if (result[0].affectedRows) await reconcileStockAlerts(connection, [id], req.user.id);
      return result;
    }) : await db.execute(sql, args);
    if (!result.affectedRows) throw new HttpError(404, 'Product was not found.');
    res.sendStatus(204);
~~~~

### backend/src/movements.js

**Before**

~~~~js
import { createHash } from 'node:crypto';
import { db, transaction } from './db.js';
import { field, HttpError, integer, requestFields } from './validation.js';
import { geometryError, productUnits as receiptUnits, sameDecimal } from '../../shared/product-validation.js';
~~~~

**After**

~~~~js
import { createHash } from 'node:crypto';
import { db, transaction } from './db.js';
import { reconcileStockAlerts } from './stock-alerts.js';
import { field, HttpError, integer, requestFields } from './validation.js';
import { geometryError, productUnits as receiptUnits, sameDecimal } from '../../shared/product-validation.js';
~~~~

**Before**

~~~~js
}

export async function writeMovement(connection, input, userId, requestHash, interactive = false) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Invalid movement request.');
  const actorId = integer(userId, 'User', { max: 4294967295 });
~~~~

**After**

~~~~js
}

export async function writeMovement(connection, input, userId, requestHash, interactive = false, { deferAlerts = false } = {}) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Invalid movement request.');
  const actorId = integer(userId, 'User', { max: 4294967295 });
~~~~

**Before**

~~~~js
    remainingTrackedUnits -= posted.issuedUnits;
  }
  await connection.execute(
    'INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at) ' +
~~~~

**After**

~~~~js
    remainingTrackedUnits -= posted.issuedUnits;
  }
  if (!deferAlerts) await reconcileStockAlerts(connection, linesToApply.map(line => line.productId), actorId);
  await connection.execute(
    'INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at) ' +
~~~~

### backend/src/inventory-sync-posting.js

**Before**

~~~~js
import { readInventorySnapshot, recheckInventoryRows, syncCatalogueBody } from './inventory-sync.js';
import { catalogueProductInput, updateCatalogueProduct } from './catalogue.js';
import { lockStockProducts, writeMovement } from './movements.js';
import { HttpError } from './validation.js';
~~~~

**After**

~~~~js
import { readInventorySnapshot, recheckInventoryRows, syncCatalogueBody } from './inventory-sync.js';
import { catalogueProductInput, updateCatalogueProduct } from './catalogue.js';
import { reconcileStockAlerts } from './stock-alerts.js';
import { lockStockProducts, writeMovement } from './movements.js';
import { HttpError } from './validation.js';
~~~~

**Before**

~~~~js
      })) };
    const hash = createHash('sha256').update(JSON.stringify(['inventory_sync', batch, actor, input])).digest('hex');
    const movement = await writeMovement(connection, input, actor, hash, true);
    const [lines] = await connection.execute('SELECT id,product_id,location_id FROM stock_movement_lines WHERE movement_id=?', [movement.id]);
    for (const line of lines) movementLines.set(line.product_id + ':' + line.location_id, String(line.id));
~~~~

**After**

~~~~js
      })) };
    const hash = createHash('sha256').update(JSON.stringify(['inventory_sync', batch, actor, input])).digest('hex');
    const movement = await writeMovement(connection, input, actor, hash, true, { deferAlerts: true });
    const [lines] = await connection.execute('SELECT id,product_id,location_id FROM stock_movement_lines WHERE movement_id=?', [movement.id]);
    for (const line of lines) movementLines.set(line.product_id + ':' + line.location_id, String(line.id));
~~~~

**Before**

~~~~js
    await connection.execute(updateRow, [lineId, row.id]);
  }
  return { quantityAdjustments: adjustments.length, catalogueChanges: updates.length, movementReferences };
}
~~~~

**After**

~~~~js
    await connection.execute(updateRow, [lineId, row.id]);
  }
  await reconcileStockAlerts(connection, [...updates.map(([id]) => id), ...adjustments.map(row => row.product_id)], actor);
  return { quantityAdjustments: adjustments.length, catalogueChanges: updates.length, movementReferences };
}
~~~~

### backend/test/product-stock.mysql.test.js

**Before**

~~~~js
import { readInventoryWorkbook, workbookType } from '../src/inventory-workbook.js';
import ExcelJS from 'exceljs';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**After**

~~~~js
import { readInventoryWorkbook, workbookType } from '../src/inventory-workbook.js';
import ExcelJS from 'exceljs';
import { configureStockAlerts } from '../src/stock-alerts.js';
import { stockAlertRouter } from '../src/stock-alert-router.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
~~~~

**Before**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter(), inventoryExcelRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**After**

~~~~js
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(),
      remnantLifecycleRouter(), inventoryExcelRouter(), stockAlertRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
~~~~

**Before**

~~~~js
      assert.equal((await ledgerCounts())[1], beforeCatalogue);
    });
  });
~~~~

**After**

~~~~js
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
  });
~~~~

### scripts/test-product-stock-mysql.mjs

**Before**

~~~~mjs
  import_batch_rows: 'INSERT (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message), UPDATE (validation_status,posted_movement_line_id)',
  categories: 'INSERT (name)',
  locations: 'INSERT (name), UPDATE (active)',
  products: 'INSERT (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level), UPDATE (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level,active,updated_at)',
  users: 'INSERT (username,password_hash,role)',
~~~~

**After**

~~~~mjs
  import_batch_rows: 'INSERT (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message), UPDATE (validation_status,posted_movement_line_id)',
  categories: 'INSERT (name)',
  locations: 'INSERT (name), UPDATE (name,active)',
  stock_alerts: 'INSERT (product_id,alert_type), UPDATE (alert_type,revision,last_changed_at,resolved_at)',
  stock_alert_reads: 'INSERT (alert_id,user_id,read_revision), UPDATE (read_revision,read_at)',
  products: 'INSERT (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level), UPDATE (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level,active,updated_at)',
  users: 'INSERT (username,password_hash,role)',
~~~~

**Before**

~~~~mjs
    await root.query('GRANT ' + grant + " ON ??.?? TO 'javapro_test_product_stock'@'localhost'", [database, table]);
  }
  await root.query(`CREATE TRIGGER product_stock_test_sync_failure BEFORE UPDATE ON import_batches FOR EACH ROW
    BEGIN
~~~~

**After**

~~~~mjs
    await root.query('GRANT ' + grant + " ON ??.?? TO 'javapro_test_product_stock'@'localhost'", [database, table]);
  }
  await root.query(`CREATE TRIGGER product_stock_test_alert_failure BEFORE INSERT ON audit_events FOR EACH ROW
    BEGIN
      IF NEW.action='stock_movement.posted' AND JSON_UNQUOTE(JSON_EXTRACT(NEW.after_json,'$.reason'))='Force alert rollback' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only failure after alert changes';
      END IF;
    END`);
  await root.query(`CREATE TRIGGER product_stock_test_sync_failure BEFORE UPDATE ON import_batches FOR EACH ROW
    BEGIN
~~~~

### frontend/src/App.jsx

**Before**

~~~~jsx
import { RemnantDetails, RemnantInventory } from './RemnantInventory.jsx';
import { Posting } from './posting.jsx';
import IconBell from '@tabler/icons-react/icons/IconBell';

function LegacyStock() {
~~~~

**After**

~~~~jsx
import { RemnantDetails, RemnantInventory } from './RemnantInventory.jsx';
import { Posting } from './posting.jsx';
import { NotificationBell, Notifications } from './Notifications.jsx';

function LegacyStock() {
~~~~

**Before**

~~~~jsx

  return <div className="authenticated-account" ref={container}>
    <Link className="button notification-trigger" to="/notifications" aria-label="Notifications">
      <IconBell size={22} aria-hidden="true" />
    </Link>
    <span className="account-separator" aria-hidden="true" />
    <AccountProfile user={user} open={open} triggerRef={trigger} onToggle={() => setOpen(value => !value)}
~~~~

**After**

~~~~jsx

  return <div className="authenticated-account" ref={container}>
    <NotificationBell enabled={user.stockAlerts === true} />
    <span className="account-separator" aria-hidden="true" />
    <AccountProfile user={user} open={open} triggerRef={trigger} onToggle={() => setOpen(value => !value)}
~~~~

**Before**

~~~~jsx
      <Route path="/import" element={restricted(<InventoryExcel />)} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/notifications" element={<PendingWorkflow title="Notifications" detail="Inventory alerts and unread counts are unavailable until the notification API is connected." />} />
      <Route path="/customers" element={<PendingWorkflow title="Customers" action="Add customer" detail="Customer records require an approved database structure." />} />
      <Route path="/users" element={restricted(<Users user={user} />)} />
~~~~

**After**

~~~~jsx
      <Route path="/import" element={restricted(<InventoryExcel />)} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/notifications" element={<Notifications admin={admin} />} />
      <Route path="/customers" element={<PendingWorkflow title="Customers" action="Add customer" detail="Customer records require an approved database structure." />} />
      <Route path="/users" element={restricted(<Users user={user} />)} />
~~~~

### frontend/src/api.js

**Before**

~~~~js
const location = row => row && identifier(row.id) && unsigned(row.quantity);
const statuses = ['in_stock', 'low_stock', 'out_of_stock', 'not_initialized'];

function validResponse(path, method, data) {
  if (!data || typeof data !== 'object') return false;
  const [resource, query = ''] = path.split('?');
  if (resource === '/inventory-excel/workbook') {
    return ['xlsx', 'xlsm'].includes(data.format) && list(data.sheets, sheet => sheet && typeof sheet.name === 'string' &&
~~~~

**After**

~~~~js
const location = row => row && identifier(row.id) && unsigned(row.quantity);
const statuses = ['in_stock', 'low_stock', 'out_of_stock', 'not_initialized'];
export const alertsChanged = 'inventory-stock-alerts-updated';
const affectsAlerts = /^\/(?:movements|products(?:\/\d+(?:\/(?:status|movements))?)?|locations\/\d+|material-returns\/sources\/\d+|inventory-excel\/batches\/\d+\/post|stock-alerts\/(?:read-all|reconcile|\d+\/read))$/;

function validResponse(path, method, data) {
  if (!data || typeof data !== 'object') return false;
  const [resource, query = ''] = path.split('?');
  if (resource === '/stock-alerts/summary') return counts(data, ['active', 'resolved', 'unread']);
  const alert = row => row && identifier(row.id) && identifier(row.product_id) && typeof row.name === 'string' &&
    typeof row.sku === 'string' && count(row.revision) && timestamp(row.opened_at) &&
    typeof row.is_read === 'boolean' && ['low_stock', 'out_of_stock'].includes(row.alert_type);
  if (resource === '/stock-alerts') return list(data.alerts, alert) && typeof data.hasNext === 'boolean' && typeof data.canWrite === 'boolean';
  if (/^\/stock-alerts\/\d+$/.test(resource)) return alert(data) && Array.isArray(data.events);
  if (resource === '/stock-alerts/reconcile') return count(data.changed);
  if (resource === '/inventory-excel/workbook') {
    return ['xlsx', 'xlsm'].includes(data.format) && list(data.sheets, sheet => sheet && typeof sheet.name === 'string' &&
~~~~

**Before**

~~~~js
    throw error;
  }
  if (response.status === 204) return;
  const data = await response.json().catch(() => null);
  if (!validResponse(path, options.method || 'GET', data)) throw new Error('The inventory service returned an invalid response. Try again.');
  return data;
}
~~~~

**After**

~~~~js
    throw error;
  }
  const data = response.status === 204 ? undefined : await response.json().catch(() => null);
  if (response.status !== 204 && !validResponse(path, options.method || 'GET', data)) throw new Error('The inventory service returned an invalid response. Try again.');
  if (options.method && options.method !== 'GET' && affectsAlerts.test(path.split('?')[0])) {
    window.dispatchEvent(new Event(alertsChanged));
  }
  return data;
}
~~~~

### frontend/src/styles.css

**Before**

~~~~css
.bar meter::-webkit-meter-optimum-value { background: #bf3e1b; }
.table-wrap { max-width: 100%; overflow: auto; }
table { width: 100%; border-collapse: collapse; font-size: .9rem; }
thead { background: #f3f6fa; }
~~~~

**After**

~~~~css
.bar meter::-webkit-meter-optimum-value { background: #bf3e1b; }
.table-wrap { max-width: 100%; overflow: auto; }
.notification-trigger { position: relative; }
.notification-count { position: absolute; inset: -5px -6px auto auto; min-width: 1.15rem; padding: .1rem .24rem;
  border-radius: 999px; background: #a53b17; color: white; font-size: .67rem; text-align: center; }
.notification-filters { margin-bottom: 0; }
.notification-table td:first-child { min-width: 12rem; }
.notification-table td:not(:first-child), .notification-row-actions { white-space: nowrap; }
.notification-row-actions { justify-content: flex-start; flex-wrap: nowrap; }
table { width: 100%; border-collapse: collapse; font-size: .9rem; }
thead { background: #f3f6fa; }
~~~~

### New file backend/src/stock-alerts.js

~~~~js
import { productBalances, productStockStatus } from './stock-classification.js';

const insertAlert = 'INSERT INTO stock_alerts (product_id,alert_type) VALUES (?,?)';
const changeAlert = 'UPDATE stock_alerts SET alert_type=?,revision=revision+1,last_changed_at=UTC_TIMESTAMP() WHERE id=?';
const resolveAlert = 'UPDATE stock_alerts SET resolved_at=UTC_TIMESTAMP(),last_changed_at=UTC_TIMESTAMP() WHERE id=?';
const upsertReads = ' ON DUPLICATE KEY UPDATE read_at=IF(incoming.revision>stock_alert_reads.read_revision,UTC_TIMESTAMP(),stock_alert_reads.read_at), ' +
  'read_revision=GREATEST(stock_alert_reads.read_revision,incoming.revision)';
export const markAlertRead = 'INSERT INTO stock_alert_reads (alert_id,user_id,read_revision) ' +
  'SELECT incoming.id,incoming.user_id,incoming.revision FROM (SELECT id,? AS user_id,revision FROM stock_alerts WHERE id=? AND revision=?) incoming' + upsertReads;
export const markAllAlertsRead = 'INSERT INTO stock_alert_reads (alert_id,user_id,read_revision) ' +
  'SELECT incoming.id,incoming.user_id,incoming.revision FROM (SELECT id,? AS user_id,revision FROM stock_alerts) incoming' + upsertReads;

let configured = false;
let readiness;

export function configureStockAlerts() {
  configured = true;
  readiness = undefined;
}

export async function alertWritesAvailable(reader) {
  if (!configured) return false;
  if (readiness && Date.now() < readiness.until) return readiness.available;
  let available;
  try {
    await reader.execute('EXPLAIN ' + insertAlert, [0, 'low_stock']);
    await reader.execute('EXPLAIN ' + changeAlert, ['low_stock', '0']);
    await reader.execute('EXPLAIN ' + resolveAlert, ['0']);
    await reader.execute('EXPLAIN ' + markAlertRead, [0, '0', 1]);
    available = true;
  } catch (error) {
    if (!['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) throw error;
    available = false;
  }
  readiness = { available, until: Date.now() + 30_000 };
  return available;
}

export const stockAlertClassification = `SELECT p.id AS product_id,p.active,p.reorder_level,b.quantity,
  ${productStockStatus} AS stock_status FROM products p LEFT JOIN (${productBalances}) b ON b.product_id=p.id`;

// Callers hold the same product locks used by the stock writer and evaluate
// only after the final balance and catalogue changes in the transaction.
export async function reconcileStockAlerts(connection, productIds, actor) {
  const ids = [...new Set(productIds)].sort((a, b) => a - b);
  if (!ids.length || !await alertWritesAvailable(connection)) return 0;
  const placeholders = ids.map(() => '?').join(',');
  const [states] = await connection.execute(stockAlertClassification + ` WHERE p.id IN (${placeholders}) ORDER BY p.id`, ids);
  const [active] = await connection.execute(`SELECT id,product_id,alert_type,revision FROM stock_alerts
    WHERE active_product_id IN (${placeholders}) ORDER BY product_id`, ids);
  const episodes = new Map(active.map(row => [row.product_id, row]));
  let changed = 0;
  for (const state of states) {
    const before = episodes.get(state.product_id);
    const type = state.active && ['low_stock', 'out_of_stock'].includes(state.stock_status) ? state.stock_status : null;
    if ((before?.alert_type ?? null) === type) continue;
    let id = before?.id;
    let action;
    if (!before) {
      const [result] = await connection.execute(insertAlert, [state.product_id, type]);
      id = result.insertId;
      action = 'opened';
    } else if (type) {
      await connection.execute(changeAlert, [type, id]);
      action = type === 'out_of_stock' ? 'escalated' : 'de_escalated';
    } else {
      await connection.execute(resolveAlert, [id]);
      action = 'resolved';
    }
    await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)
      VALUES (?,?,'stock_alert',?,?,?,UTC_TIMESTAMP())`, [actor, 'stock_alert.' + action, String(id),
      before ? JSON.stringify({ alertType: before.alert_type, revision: before.revision }) : null,
      JSON.stringify({ productId: state.product_id, alertType: type, stockStatus: state.stock_status, active: Boolean(state.active),
        quantity: state.quantity, reorderLevel: state.reorder_level })]);
    changed++;
  }
  return changed;
}
~~~~

### New file backend/src/stock-alert-router.js

~~~~js
import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { HttpError, integer, recordId, requestFields } from './validation.js';
import { alertWritesAvailable, markAlertRead, markAllAlertsRead, reconcileStockAlerts, stockAlertClassification } from './stock-alerts.js';

const episodeColumns = `a.id,a.product_id,a.alert_type,a.revision,a.opened_at,a.last_changed_at,a.resolved_at,p.sku,p.name,
  c.quantity,c.reorder_level,c.stock_status,COALESCE(r.read_revision>=a.revision,FALSE) AS is_read`;
const episodeJoins = `FROM stock_alerts a JOIN products p ON p.id=a.product_id
  JOIN (${stockAlertClassification}) c ON c.product_id=a.product_id
  LEFT JOIN stock_alert_reads r ON r.alert_id=a.id AND r.user_id=?`;
const visibleAlert = row => ({ ...row, is_read: Boolean(Number(row.is_read)) });

async function requireWrites() {
  if (!await alertWritesAvailable(db)) throw new HttpError(503, 'Notification updates are unavailable for the database account.');
}

export function stockAlertRouter() {
  const router = Router();
  router.get('/stock-alerts/summary', authenticate, async (req, res) => {
    const [[row]] = await db.execute(`SELECT COUNT(CASE WHEN a.resolved_at IS NULL THEN 1 END) AS active,
      COUNT(CASE WHEN a.resolved_at IS NOT NULL THEN 1 END) AS resolved,
      COUNT(CASE WHEN r.read_revision IS NULL OR r.read_revision<a.revision THEN 1 END) AS unread
      FROM stock_alerts a LEFT JOIN stock_alert_reads r ON r.alert_id=a.id AND r.user_id=?`, [req.user.id]);
    res.json({ active: Number(row.active), resolved: Number(row.resolved), unread: Number(row.unread) });
  });
  router.get('/stock-alerts', authenticate, async (req, res) => {
    const filter = req.query.status ?? '';
    if (!['', 'active', 'resolved'].includes(filter)) throw new HttpError(400, 'Select a valid notification status.');
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const predicate = filter === 'active' ? ' WHERE a.resolved_at IS NULL' : filter === 'resolved' ? ' WHERE a.resolved_at IS NOT NULL' : '';
    const [rows] = await db.execute(`SELECT ${episodeColumns} ${episodeJoins}${predicate}
      ORDER BY a.resolved_at IS NULL DESC,a.last_changed_at DESC,a.id DESC LIMIT 21 OFFSET ?`, [req.user.id, (page - 1) * 20]);
    res.json({ alerts: rows.slice(0, 20).map(visibleAlert), hasNext: rows.length > 20, canWrite: await alertWritesAvailable(db) });
  });
  router.get('/stock-alerts/:id', authenticate, async (req, res) => {
    const id = recordId(req.params.id);
    const [[row]] = await db.execute(`SELECT ${episodeColumns} ${episodeJoins} WHERE a.id=?`, [req.user.id, id]);
    if (!row) throw new HttpError(404, 'Notification was not found.');
    const [events] = await db.execute(`SELECT action,occurred_at,after_json FROM audit_events
      WHERE entity_type='stock_alert' AND entity_id=? ORDER BY id`, [id]);
    res.json({ ...visibleAlert(row), events: events.map(event => ({ action: event.action, occurred_at: event.occurred_at,
      quantity: event.after_json.quantity, reorderLevel: event.after_json.reorderLevel })) });
  });
  router.post('/stock-alerts/read-all', authenticate, async (req, res) => {
    requestFields(req.body ?? {}, []);
    await requireWrites();
    await db.execute(markAllAlertsRead, [req.user.id]);
    res.sendStatus(204);
  });
  router.post('/stock-alerts/:id/read', authenticate, async (req, res) => {
    requestFields(req.body, ['revision']);
    const id = recordId(req.params.id);
    const revision = integer(req.body.revision, 'Revision', { max: 4294967295 });
    await requireWrites();
    await transaction(async connection => {
      const [[row]] = await connection.execute('SELECT revision FROM stock_alerts WHERE id=? FOR SHARE', [id]);
      if (!row) throw new HttpError(404, 'Notification was not found.');
      if (row.revision !== revision) throw new HttpError(409, 'The notification changed. Refresh to review the latest version.');
      await connection.execute(markAlertRead, [req.user.id, id, revision]);
    });
    res.sendStatus(204);
  });
  router.post('/stock-alerts/reconcile', authenticate, admin, async (req, res) => {
    requestFields(req.body ?? {}, []);
    await requireWrites();
    const changed = await transaction(async connection => {
      const [[actor]] = await connection.execute("SELECT id FROM users WHERE id=? AND active=TRUE AND role='admin' FOR SHARE", [req.user.id]);
      if (!actor) throw new HttpError(403, 'Administrator access is required.');
      const [products] = await connection.query('SELECT id FROM products ORDER BY id FOR UPDATE');
      let count = 0;
      for (let index = 0; index < products.length; index += 200) {
        count += await reconcileStockAlerts(connection, products.slice(index, index + 200).map(row => row.id), req.user.id);
      }
      return count;
    });
    res.json({ changed });
  });
  return router;
}
~~~~

### New file frontend/src/Notifications.jsx

~~~~jsx
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import IconBell from '@tabler/icons-react/icons/IconBell';
import { alertsChanged, api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Pager, Table, displayDate, number, useConfirmation } from './ui.jsx';

const base = '/stock-alerts';
const titles = { low_stock: 'Low Stock', out_of_stock: 'Out of Stock' };
const eventNames = { 'stock_alert.opened': 'Opened', 'stock_alert.escalated': 'Escalated',
  'stock_alert.de_escalated': 'De-escalated', 'stock_alert.resolved': 'Resolved' };
const quantity = value => value == null ? 'Not initialized' : number(value);
const reorder = value => value == null ? 'Not set' : number(value);

function useAlertData(path) {
  const state = useData(path);
  const refresh = state.retry;
  useEffect(() => {
    window.addEventListener(alertsChanged, refresh);
    return () => window.removeEventListener(alertsChanged, refresh);
  }, [refresh]);
  return state;
}

export function NotificationBell({ enabled }) {
  if (!enabled) return <BellLink />;
  return <LiveBell />;
}

function LiveBell() {
  const { data, error } = useAlertData(base + '/summary');
  return <BellLink unread={data?.unread} unavailable={Boolean(error)} />;
}

function BellLink({ unread, unavailable }) {
  const label = unavailable ? 'Notifications, unread count unavailable' : unread ? 'Notifications, ' + unread + ' unread' : 'Notifications';
  return <Link className="button notification-trigger" to="/notifications" aria-label={label}>
    <IconBell size={22} aria-hidden="true" />
    {unread > 0 && <span className="notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
  </Link>;
}

export function Notifications({ admin }) {
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const state = useAlertData(base + '?' + new URLSearchParams({ status: filter, page }));
  const summary = useAlertData(base + '/summary');
  const confirmation = useConfirmation();

  async function mark(path, body) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try { await api(path, { method: 'POST', body }); }
    catch (failure) { setError(failure.message); }
    finally { pending.current = false; setBusy(false); }
  }
  function reconcile() {
    confirmation.review({
      title: 'Reconcile Stock Alerts', confirmLabel: 'Reconcile Alerts',
      message: 'Check current inventory and update notification episodes for existing products.',
    }, async () => {
      const result = await api(base + '/reconcile', { method: 'POST', body: {} });
      setMessage(number(result.changed) + (result.changed === 1 ? ' alert episode updated.' : ' alert episodes updated.'));
    });
  }

  return <Page title="Notifications" detail="View current stock shortages and resolved alerts.">
    <section className="panel stack">
      <Data state={summary}>{data => <dl className="specs">
        <div><dt>Active Episodes</dt><dd>{number(data.active)}</dd></div>
        <div><dt>Unread</dt><dd>{number(data.unread)}</dd></div>
        <div><dt>Resolved</dt><dd>{number(data.resolved)}</dd></div>
      </dl>}</Data>
      <div className="section-heading">
        <div className="filters notification-filters"><label>Alert Status
          <select aria-label="Alert Status" value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}>
            <option value="">All alerts</option><option value="active">Active</option><option value="resolved">Resolved</option>
          </select>
        </label></div>
        <div className="actions">
          <button type="button" disabled={busy || !state.data?.canWrite || !summary.data?.unread} onClick={() => mark(base + '/read-all', {})}>Mark All as Read</button>
          {admin && <button type="button" disabled={busy || !state.data?.canWrite || confirmation.busy} onClick={reconcile}>Reconcile Alerts</button>}
        </div>
      </div>
      <Notice error={error} message={message} />
      <Data state={state}>{data => <>
        {!data.canWrite && <Notice message="Notification updates are unavailable." />}
        <Table className="notification-table" label="Notification history" showEmptyHeader empty="No notifications match this view."
          columns={['Product', 'Alert Type', 'Current Quantity', 'Reorder Level', 'Created', 'Resolution', 'Read Status', 'Actions']}
          rows={data.alerts.map(row => ({ key: row.id, cells: [
            <Link to={'/inventory/products/' + row.product_id} state={{ back: '/notifications' }}>{row.sku} · {row.name}</Link>,
            <Badge>{titles[row.alert_type]}</Badge>, quantity(row.quantity), reorder(row.reorder_level), displayDate(row.opened_at),
            row.resolved_at ? 'Resolved' : 'Active', row.is_read ? 'Read' : 'Unread',
            <div className="actions notification-row-actions">
              <button type="button" onClick={() => setView(row.id)}>View</button>
              {!row.is_read && <button type="button" disabled={busy || !data.canWrite}
                onClick={() => mark(base + '/' + row.id + '/read', { revision: row.revision })}>Mark as Read</button>}
            </div>,
          ] }))} />
        {(page > 1 || data.hasNext) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
      </>}</Data>
    </section>
    {view && <AlertDetails id={view} close={() => setView(null)} />}
    {confirmation.dialog}
  </Page>;
}

function AlertDetails({ id, close }) {
  const state = useData(base + '/' + encodeURIComponent(id));
  return <Confirm title="Notification Details" backLabel="Close" confirmLabel="Done" onClose={close} onConfirm={close}>
    <Data state={state}>{row => <>
      <p><strong>{titles[row.alert_type]}</strong> · {row.sku} · {row.name}</p>
      <dl className="specs">
        <div><dt>Current Quantity</dt><dd>{quantity(row.quantity)}</dd></div>
        <div><dt>Reorder Level</dt><dd>{reorder(row.reorder_level)}</dd></div>
        <div><dt>Resolution</dt><dd>{row.resolved_at ? displayDate(row.resolved_at) : 'Active'}</dd></div>
      </dl>
      <Table label="Alert episode history" empty="No status changes were recorded."
        columns={['Event', 'Date', 'Quantity at Event', 'Reorder Level at Event']} rows={row.events.map((event, index) => ({ key: index,
          cells: [eventNames[event.action] || event.action, displayDate(event.occurred_at), quantity(event.quantity), reorder(event.reorderLevel)] }))} />
    </>}</Data>
  </Confirm>;
}
~~~~

### New file frontend/test/notifications.spec.js

~~~~js
import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('notification bell follows user reads and the history keeps resolved episodes', async ({ page }) => {
  const stamp = '2026-12-12 01:00:00';
  const open = { id: '4', product_id: 20, sku: 'PLATE', name: 'Plate', alert_type: 'low_stock', revision: 3,
    opened_at: stamp, last_changed_at: stamp, resolved_at: null, quantity: 2, reorder_level: 5, stock_status: 'low_stock', is_read: false };
  const earlier = { ...open, id: '3', revision: 1, resolved_at: stamp, is_read: true };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let reconciles = 0;
  await page.route('**/api/**', async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    const json = data => route.fulfill({ json: data });
    if (pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin', stockAlerts: true });
    if (pathname === '/api/stock-alerts/summary') return json({ active: 1, resolved: 1, unread: Number(!open.is_read) });
    if (pathname === '/api/stock-alerts') {
      const filter = searchParams.get('status');
      return json({ alerts: filter === 'resolved' ? [earlier] : filter === 'active' ? [open] : [open, earlier], hasNext: false, canWrite: true });
    }
    if (pathname === '/api/stock-alerts/4') return json({ ...open, events: [{ action: 'stock_alert.de_escalated',
      occurred_at: stamp, quantity: 2, reorderLevel: 5 }] });
    if (pathname === '/api/stock-alerts/4/read') {
      expect(request.postDataJSON()).toEqual({ revision: 3 });
      open.is_read = true;
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/stock-alerts/read-all') {
      open.is_read = true;
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/stock-alerts/reconcile') {
      reconciles++;
      open.is_read = false;
      return json({ changed: 1 });
    }
    throw new Error('Unexpected request ' + pathname);
  });
  await page.goto(new URL('/notifications', origin).href);
  await expect(page.getByRole('link', { name: 'Notifications, 1 unread' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Alert Status' }).selectOption('active');
  const table = page.getByRole('region', { name: 'Notification history' });
  await table.getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('dialog')).toContainText('De-escalated');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await table.getByRole('button', { name: 'Mark as Read', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
  await expect(table.getByRole('row', { name: /PLATE/ })).toContainText('Active');
  await page.getByRole('combobox', { name: 'Alert Status' }).selectOption('resolved');
  await expect(table.getByRole('row', { name: /PLATE/ })).toContainText('Resolved');
  await expect(table.getByRole('link', { name: /PLATE/ })).toHaveAttribute('href', '/inventory/products/20');
  await page.getByRole('button', { name: 'Reconcile Alerts' }).click();
  expect(reconciles).toBe(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Reconcile Alerts' }).click();
  await expect(page.getByText('1 alert episode updated.')).toBeVisible();
  await page.getByRole('button', { name: 'Mark All as Read' }).click();
  await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
  expect(reconciles).toBe(1);
  expect(errors).toEqual([]);
});
~~~~
