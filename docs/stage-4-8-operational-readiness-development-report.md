# JAVAPRO Stage 4.8 operational readiness development report

Stage 4.8 implementation and local verification are complete. Production deployment was not exercised. The existing Dashboard, its eight KPIs and charts, Main Inventory, and approved workflows retain their designs.

## Integration and defects corrected

| Capability | Verification |
| --- | --- |
| Authentication and account management | Actual login, invalid credentials, refresh, logout and session replay rejection through the disposable browser app. Account management permissions, password hashing, expiration and rotation were covered by the existing backend and browser suites. |
| Dashboard, Product Master, Categories, Locations, Main Inventory and product-centered actions | Verified the wired routes, catalogue metadata separation, real inventory quantities and status, initial receipt, independent stock actions, and preservation of unsaved edits. Compared Dashboard and Main Inventory with independent live SQL. |
| Opening Stock, Stock In, Stock Out, transfers, adjustments and Movement History | Disposable MySQL verified opening initialization, receipts and issues, transfer atomicity, adjustment version validation, idempotency, concurrency, rollback, audit, and ledger reconciliation. |
| Material issue tracking, returns and remnants | Disposable MySQL covered bulk and individual returns, reusable remnants, geometry, second-generation lineage, issuance and disposal. Full-sized quantities remained unchanged during material-only operations. |
| Excel synchronization and reports | Disposable coverage included signed export, upload, preview, approval and atomic posting. All 14 reports ran against live MySQL. Filtered Excel and printable results matched. |
| Notifications | Disposable tests covered creation, escalation, de-escalation, recurrence, resolution and per-user reads. The bell and page previously fetched the same summary independently. They now share one authenticated summary that refreshes once after a relevant successful request. |

Required operational health previously returned a hardcoded 503. It now checks authenticated connectivity, the actual schema, supported write privileges via read-only EXPLAIN, a current active administrator, signing configuration, and production cookie configuration. Database readiness and liveness remain separate. Unsupported routes use HTTP 404 and the readiness document lists deferred capabilities. Permission probes reuse the material, Excel, and notification services' existing statements.

The Excel key previously fell back to a process-local secret. Local signing now uses the private key provisioned in the ignored root dotenv without changing the database settings or printing a key. Production rejects missing, malformed, and obvious low-entropy keys before binding. A new local setup generates a key automatically. Production instances must receive the same randomly generated 32-byte secret via their secret provider. Rotation requires a fresh signed export, preview and approval for affected pending workbooks. Committed batches remain recorded. See the provisioning and rotation runbook in docs/multi-device-development-setup.md.

## Live MySQL verification

- 366 active products. 236 In Stock, 78 Low Stock, 34 Out of Stock and 18 Not Initialized. The 348 initialized stock balances held 12,632 available pieces. Average initialized balance was 36.30 pieces and stock health was 67.82%.
- All 348 movement lines matched the stock ledger with no invalid balances, orphan rows, before/after mismatches, nonconsecutive recorded balances, duplicate transaction references or duplicate request IDs. Product/category/location integrity and material, remnant, import, notification and audit relationships were checked through independent read-only SQL.
- 314 products had available stock without a recorded unit cost. The known subtotal matched the Dashboard at 0.0000 because no available stock had a recorded cost. The Dashboard and valuation report show valuation as unavailable. There were no live tracked issues, returns, remnants, geometries or synchronization batches. Nonempty lifecycle and worksheet cases used disposable fixtures.
- The live notification tables held zero episodes and zero reads. Exactly 112 products were eligible for initial reconciliation, comprising 78 Low Stock and 34 Out of Stock. With administrator approval, sign in, open Notifications from the header, select **Reconcile Alerts**, then confirm **Reconcile Alerts**. Refresh the list and compare the active entries with the current shortages report. No reconciliation ran on the live database.
- Fingerprints and counts matched across all 21 live tables, including account and session tables. No company records or grants were changed.

## Operational, security and performance checks

Local HTTP liveness, database readiness, and supported operational readiness returned 200. Starting Express from the backend directory also worked. An unavailable database returned 503 while liveness remained 200. Missing development signing returned 503 for operational readiness while database readiness remained 200. Missing or invalid production signing prevented startup. On disposable MySQL, revoking a catalogue privilege caused a real HTTP 503 for catalogue and Excel posting. Restoring the fixture grant and reloading its ACLs returned HTTP 200.

Session cookies, authorization boundaries, parameterized queries, JSON and workbook limits, safe HTTP errors, locking and transaction rollback, and Excel cell/formula handling were reviewed and exercised. The loopback database uses the configured trusted RSA key. No global write privilege or grant option was found on the app account. The account still has broad access on the separate legacy javapro schema, whose ownership and continuing need should be reviewed before deployment. No new SQL or grants are required for the current company schema.

The live loopback sample returned Dashboard data in 29 ms, the first page of each report in 4?50 ms, and operational readiness in 44 ms over HTTP. These measurements reflect the present dataset and single-machine testing. The notification regression confirms one shared summary request on load and one after a successful read update. Scoped tables, pagination, bounded workbook sizes, and transaction connection release remain in place.

## Executed checks

| Check | Result |
| --- | --- |
| npm.cmd test | 42 passed. Both MySQL suites are opt-in by default. The current suite was executed separately. The retired legacy suite still requires its older API and reversal-enabled disposable harness. |
| node scripts/test-product-stock-mysql.mjs with JAVAPRO_MYSQLD set to the installed server | 8 passed on disposable MySQL 26.10. |
| npm.cmd run test:e2e -- --workers=3 | 20 frontend unit and 45 browser cases passed against the deployed frontend with an isolated MySQL server. Browser-only interaction cases used fixture responses. Six desktop-only cases were excluded on tablet and mobile. The retired prototype browser suite remained excluded. |
| npm.cmd run lint and npm.cmd run build | Passed. No standalone type-check command is configured. |
| npm.cmd run db:check | All 21 definitions and an active administrator verified. |
| npm.cmd ci --offline --no-audit --no-fund | 368 locked packages installed in a fresh path containing spaces on Node 26.14.0 and npm 11.21.3. Existing dependencies emitted deprecation warnings. |
| Read-only live checks | Independent reconciliation, 14 report queries, filtered workbook round trip, same-filter printable output, grants inspection, safe HTTP probes and all-table before/after fingerprints completed. |

## Deployment conditions

Validate the production HTTPS proxy, verified MySQL TLS, deployed secret-provider configuration, backups and restore, and operational load in the intended environment. Node 24 and another physical workstation were outside this host run. Irregular geometry, cutouts, transaction reversals and Customer Master remain gated. Stage 5 awaits approval. No commit or push was made. The private dotenv change is excluded from the source listing below.

## Exact modified paths

### Modified

- `.env.example`
- `README.md`
- `docs/multi-device-development-setup.md`
- `backend/src/server.js`
- `backend/src/inventory-sync.js`
- `backend/src/material-returns.js`
- `backend/src/remnant-lifecycle.js`
- `backend/src/remnants.js`
- `backend/src/inventory-excel-router.js`
- `backend/src/inventory-sync-posting.js`
- `backend/src/setup.js`
- `backend/src/stock-alerts.js`
- `scripts/create-local-env.mjs`
- `scripts/test-product-stock-mysql.mjs`
- `backend/test/inventory-excel.test.js`
- `frontend/src/api.js`
- `frontend/src/App.jsx`
- `frontend/src/Notifications.jsx`
- `frontend/test/notifications.spec.js`

### Added

- `backend/src/baseline-key.js`
- `backend/src/readiness.js`
- `backend/test/readiness.test.js`
- `scripts/configure-excel-key.mjs`
- `docs/stage-4-8-operational-readiness-development-report.md`

## Exact before-and-after code

### `.env.example`

#### Before (22,8)

```example
COOKIE_SECURE=false
TRUST_PROXY=false

# Optional 64-hex-character private key for Excel baselines across server restarts.
# With no key configured, signed baselines are valid only for this server process.
INVENTORY_BASELINE_KEY=

# Supply ADMIN_PASSWORD privately at runtime for npm run db:admin.
```

#### After

```example
COOKIE_SECURE=false
TRUST_PROXY=false

# Private 32-byte random secret encoded as 64 hexadecimal characters.
# Required in production and for signed Excel operations. Use the same key across authorized instances.
INVENTORY_BASELINE_KEY=

# Supply ADMIN_PASSWORD privately at runtime for npm run db:admin.
```

### `README.md`

#### Before (18,7)

```md

## Stage 4 database verification and account setup on Windows

The backend verifies the existing `javapro_inventory` database using the application account. Stages 4.2 and 4.3 open the account, catalogue, and lookup routes. Stage 4.3.1 adds verified, authenticated reads for recorded balances, movement history, dashboard activity and stock reconciliation. Transaction, remnant, import, customer, notification and other later-stage writes remain unavailable.

MySQL Configurator can install MySQL Community Server as a Windows service. Check it with `Get-Service '*mysql*'`. For local MySQL, configure a **Standard TCP/IP** Workbench connection to the intended local endpoint, typically `127.0.0.1:3306`. [MySQL installation](https://dev.mysql.com/doc/refman/26.10/en/windows-installation.html) · [Workbench TCP/IP setup](https://dev.mysql.com/doc/workbench/en/wb-mysql-connections-methods-standard.html)

```

#### After

```md

## Stage 4 database verification and account setup on Windows

The backend verifies the existing `javapro_inventory` database using the application account. Supported operations include account and catalogue management, stock posting, material returns, remnant lifecycle, Excel synchronization, and notifications. Operational availability depends on configuration and scoped database grants.

MySQL Configurator can install MySQL Community Server as a Windows service. Check it with `Get-Service '*mysql*'`. For local MySQL, configure a **Standard TCP/IP** Workbench connection to the intended local endpoint, typically `127.0.0.1:3306`. [MySQL installation](https://dev.mysql.com/doc/refman/26.10/en/windows-installation.html) · [Workbench TCP/IP setup](https://dev.mysql.com/doc/workbench/en/wb-mysql-connections-methods-standard.html)

```

#### Before (39,11)

```md

`db:check` compares all 21 live table definitions with the [verified schema contract](database/schema/javapro_inventory.sql), then reports the recorded migration count and whether an active administrator exists. Treat the contract as reference SQL. The historical migration command is disabled for `javapro_inventory`. Use `npm.cmd run dev:backend` to check the API endpoints.

| Endpoint | Status on the verified Stage 4.1 database |
| --- | --- |
| `/api/health/live` | HTTP 200 when Express is serving requests |
| `/api/health/database` | HTTP 200 after the database connection and schema checks pass |
| `/api/health/ready`, `/api/health` | HTTP 503 while stock workflow integration is pending |

If a schema definition changes, review its impact on the backend before updating the reference contract. Keep maintenance credentials separate from the application account.

```

#### After

```md

`db:check` compares all 21 live table definitions with the [verified schema contract](database/schema/javapro_inventory.sql), then reports the recorded migration count and whether an active administrator exists. Treat the contract as reference SQL. The historical migration command is disabled for `javapro_inventory`. Use `npm.cmd run dev:backend` to check the API endpoints.

| Endpoint | Status |
| --- | --- |
| `/api/health/live` | HTTP 200 when Express is serving requests |
| `/api/health/database` | HTTP 200 after the database connection and schema checks pass |
| `/api/health/ready`, `/api/health` | HTTP 200 when supported capabilities pass actual configuration, database, schema, and permission checks. HTTP 503 identifies unavailable capabilities. |

If a schema definition changes, review its impact on the backend before updating the reference contract. Keep maintenance credentials separate from the application account.

```

#### Before (107,10)

```md

## Current workflow availability

Dashboard counts and charts use verified API data. Main Inventory shows registered products, their recorded balances, and uninitialized stock status. Stock In History and Movements use the same receipt entries. Reports can export stock reconciliation as CSV when there are results. Manual stock posting, reversals, transfers, adjustments, returns, remnants, notifications, customers, Excel imports, and workbook report export remain gated. See the [product quantity and Stock In report](docs/product-quantity-stock-in-report.md).

## Verification and deployment

`npm.cmd test` runs backend validation, authentication, catalogue and inventory-read tests. The older write-capable integration test requires a separate legacy harness and must never be targeted at the live database. Frontend checks use `npm.cmd run lint`, `npm.cmd run build` and the integrated Playwright suites. Run `npm.cmd run db:transition:verify` with the masked password procedure in the transition report for live browser and catalogue verification.

The Dockerfile builds the frontend and packages Express. The server requires `DB_NAME=javapro_inventory` and checks the provisioned schema without applying migrations. For HTTPS deployments, set `COOKIE_SECURE=true`. Keep the operational readiness endpoint at HTTP 503 until the gated workflows are integrated.
```

#### After

```md

## Current workflow availability

Dashboard and Main Inventory share the stock classification rules. Stock In History and Movements use the same ledger entries. Reports support filtered Excel downloads and print previews. Irregular geometry, cutouts, transaction reversals, and Customer Master remain deferred.

## Verification and deployment

`npm.cmd test` runs backend validation, authentication, catalogue and inventory-read tests. The older write-capable integration test requires a separate legacy harness and must never be targeted at the live database. Frontend checks use `npm.cmd run lint`, `npm.cmd run build` and the integrated Playwright suites. Run `npm.cmd run db:transition:verify` with the masked password procedure in the transition report for live browser and catalogue verification.

The Dockerfile builds the frontend and packages Express. The server requires `DB_NAME=javapro_inventory` and checks the provisioned schema without applying migrations. For HTTPS deployments, set `COOKIE_SECURE=true` and provision `INVENTORY_BASELINE_KEY` through the deployment secret store before starting Express. See the [Excel key runbook](docs/multi-device-development-setup.md#excel-baseline-signing).
```

### `docs/multi-device-development-setup.md`

#### Before (70,7)

```md

- From the root, `npm.cmd run dev` supervises Vite and Express and stops its own processes on Ctrl+C. `npm.cmd run dev:full` remains an alias. To run either separately, use `npm.cmd run dev:frontend` or `npm.cmd run dev:backend`. The frontend calls the same-origin `/api` path and receives no DB credentials.
- `npm.cmd run doctor` reports the detected checkout, Node/npm, dependencies, root dotenv, required setting presence, database endpoint, key or TLS state, DB authentication, schema compatibility, port availability, and running HTTP health. From a subdirectory, invoke the script using its path, such as `node ../scripts/doctor.mjs`. Occupied default ports can mean an existing healthy server. Use its URL, stop it in its own terminal, or set different ports.
- `/api/health/live` confirms Express is responding. `/api/health/database` checks authenticated connectivity and the schema contract. `/api/health/ready` continues to return HTTP 503 while the operational transaction endpoints remain gated.

| Diagnostic | Resolution |
| --- | --- |
```

#### After

```md

- From the root, `npm.cmd run dev` supervises Vite and Express and stops its own processes on Ctrl+C. `npm.cmd run dev:full` remains an alias. To run either separately, use `npm.cmd run dev:frontend` or `npm.cmd run dev:backend`. The frontend calls the same-origin `/api` path and receives no DB credentials.
- `npm.cmd run doctor` reports the detected checkout, Node/npm, dependencies, root dotenv, required setting presence, database endpoint, key or TLS state, DB authentication, schema compatibility, port availability, and running HTTP health. From a subdirectory, invoke the script using its path, such as `node ../scripts/doctor.mjs`. Occupied default ports can mean an existing healthy server. Use its URL, stop it in its own terminal, or set different ports.
- `/api/health/live` confirms Express is responding. `/api/health/database` checks authenticated connectivity and the schema contract. `/api/health/ready` also checks grants for supported writes, administrator and session prerequisites, Excel signing, and production cookie configuration. Deferred capabilities appear under `unsupported`. A failing required capability returns HTTP 503.
- After changing MySQL grants, refresh the backend connections before rechecking readiness. If a grant appears in MySQL yet readiness still returns HTTP 503, have the database administrator verify the effective permissions for the application account.

## Excel baseline signing

Run `node scripts/configure-excel-key.mjs` from the project root to provision a missing local key into the ignored root `.env` without printing it. New environments created through the setup helper already receive a random key. The command preserves an existing configured key.

For deployment, generate 32 random bytes with your approved secret manager or Node's `crypto.randomBytes(32)` and store the 64-character hexadecimal encoding as `INVENTORY_BASELINE_KEY`. Supply it directly through the deployment secret provider to every authorized instance. Never put the value in build arguments, shell history, reports, or Git. Keep production, test, and personal development keys separate. A missing or invalid key prevents production startup and makes signed Excel operations unavailable in development.

For rotation, pause synchronization, replace the key in the secret provider, and restart all participating instances together. Any workbook or staged proposal signed by the retired key requires a fresh signed export, preview, and approval. Reapply only intended changes against current stock. Previously committed batches and history remain available. Reports exported from the Reports page are unsigned.

| Diagnostic | Resolution |
| --- | --- |
```

#### Before (104,7)

```md

The backend suite passed 29 tests, including Stage 4.4.1 transaction engine regressions and portability coverage. The legacy write integration suite was skipped. Twenty retained frontend unit tests and seven browser regressions passed. Eleven browser scenarios were skipped for viewport or private-credential requirements. The browser regression responses used isolated API mocks. The separate live browser smoke used the actual health endpoints and sign-in page. Lint, production build, and PowerShell syntax checks passed.

This verification covers one physical Windows computer. Node.js 24 execution, verified TLS to a shared MySQL server, and a full run on a second computer remain to be confirmed. Each new computer needs its own authorized MySQL connection and trusted public key or CA. Stage 4.4.1 transaction integration remains at its existing gate pending approval.

### Files changed
```

#### After

```md

The backend suite passed 29 tests, including Stage 4.4.1 transaction engine regressions and portability coverage. The legacy write integration suite was skipped. Twenty retained frontend unit tests and seven browser regressions passed. Eleven browser scenarios were skipped for viewport or private-credential requirements. The browser regression responses used isolated API mocks. The separate live browser smoke used the actual health endpoints and sign-in page. Lint, production build, and PowerShell syntax checks passed.

This historical setup verification covered one physical Windows computer. Node.js 24 execution, verified TLS to a shared MySQL server, and a full run on a second computer remained unverified. Each new computer needs its own authorized MySQL connection and trusted public key or CA.

### Files changed
```

### `backend/src/server.js`

#### Before (3,8)

```js
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkConnection, databaseIssue, db, transaction, withConnection } from './db.js';
import { consolidatedDatabase, verifyConsolidatedSchema } from './schema.js';
import { admin, authenticate, changePassword, hashPassword, signIn, signOut } from './auth.js';
import { field, HttpError, integer, requestFields, username } from './validation.js';
import { catalogueRouter } from './catalogue.js';
```

#### After

```js
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { databaseIssue, db, transaction } from './db.js';
import { consolidatedDatabase } from './schema.js';
import { admin, authenticate, changePassword, hashPassword, signIn, signOut } from './auth.js';
import { field, HttpError, integer, requestFields, username } from './validation.js';
import { catalogueRouter } from './catalogue.js';
```

#### Before (16,6)

```js
import { inventoryExcelRouter } from './inventory-excel-router.js';
import { configureStockAlerts } from './stock-alerts.js';
import { stockAlertRouter } from './stock-alert-router.js';

const app = express();
configureStockAlerts();
```

#### After

```js
import { inventoryExcelRouter } from './inventory-excel-router.js';
import { configureStockAlerts } from './stock-alerts.js';
import { stockAlertRouter } from './stock-alert-router.js';
import { baselineSigningKey } from './baseline-key.js';
import { inventoryReadiness } from './readiness.js';

const app = express();
configureStockAlerts();
```

#### Before (37,25)

```js
});
api.use(express.json({ limit: '128kb', strict: true }));
if (process.env.DB_NAME !== consolidatedDatabase) throw new Error('Set DB_NAME=javapro_inventory to start the application.');
const integrationPending = 'Operational API integration for the inventory database is pending.';
api.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
async function inventoryHealth(res, databaseOnly = false) {
  let connected = false;
  try {
    await withConnection(async connection => {
      await checkConnection(connection);
      connected = true;
      await verifyConsolidatedSchema(connection);
    });
    if (!databaseOnly) {
      return res.status(503).json({ status: 'unavailable', database: 'connected', schema: 'ready', error: integrationPending });
    }
    res.json({ status: 'ok', database: 'connected', schema: 'ready' });
  } catch (error) {
    console.error('Database readiness:', databaseIssue(error) || error.code || error.name);
    res.status(503).json({ status: 'unavailable', database: connected ? 'connected' : 'unavailable',
      schema: connected ? 'unavailable' : 'unchecked', error: 'The inventory database is unavailable.' });
  }
}
api.get(['/health', '/health/ready'], (_req, res) => inventoryHealth(res));
api.get('/health/database', (_req, res) => inventoryHealth(res, true));
```

#### After

```js
});
api.use(express.json({ limit: '128kb', strict: true }));
if (process.env.DB_NAME !== consolidatedDatabase) throw new Error('Set DB_NAME=javapro_inventory to start the application.');
if (process.env.NODE_ENV === 'production' || process.env.DB_ENV === 'production') baselineSigningKey();
api.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
async function inventoryHealth(res, databaseOnly = false) {
  const result = await inventoryReadiness(databaseOnly);
  res.status(result.status === 'ok' ? 200 : 503).json(result);
}
api.get(['/health', '/health/ready'], (_req, res) => inventoryHealth(res));
api.get('/health/database', (_req, res) => inventoryHealth(res, true));
```

#### Before (102,7)

```js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter(), inventoryExcelRouter(), stockAlertRouter());
api.use((_req, res) => res.status(503).json({ error: integrationPending }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist, { maxAge: '1h' }));
```

#### After

```js
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter(), inventoryExcelRouter(), stockAlertRouter());
api.use((_req, res) => res.status(404).json({ error: 'This API route is unavailable.' }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist, { maxAge: '1h' }));
```

### `backend/src/inventory-sync.js`

#### Before (1,4)

```js
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import ExcelJS from 'exceljs';
import { withConnection } from './db.js';
import { catalogueColumns, catalogueProductInput } from './catalogue.js';
```

#### After

```js
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import ExcelJS from 'exceljs';
import { withConnection } from './db.js';
import { catalogueColumns, catalogueProductInput } from './catalogue.js';
```

#### Before (8,9)

```js
import { dimensionKeys, productForms, productUnits, sameDecimal } from '../../shared/product-validation.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';
import { mappedValue, maxWorkbookColumns, maxWorkbookRows, styledSheet } from './inventory-workbook.js';

const maxId = 4294967295;
const ephemeralKey = randomBytes(32);
const catalogueMap = {
  name: 'name', category: 'category_id', defaultLocation: 'default_location_id', materialForm: 'material_form',
  materialGrade: 'material_grade', stockUnit: 'stock_unit', unitCost: 'unit_cost', reorderLevel: 'reorder_level',
```

#### After

```js
import { dimensionKeys, productForms, productUnits, sameDecimal } from '../../shared/product-validation.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';
import { mappedValue, maxWorkbookColumns, maxWorkbookRows, styledSheet } from './inventory-workbook.js';
import { baselineSigningKey as signingKey } from './baseline-key.js';

const maxId = 4294967295;
const catalogueMap = {
  name: 'name', category: 'category_id', defaultLocation: 'default_location_id', materialForm: 'material_form',
  materialGrade: 'material_grade', stockUnit: 'stock_unit', unitCost: 'unit_cost', reorderLevel: 'reorder_level',
```

#### Before (51,12)

```js
  });
}

function signingKey() {
  const configured = process.env.INVENTORY_BASELINE_KEY;
  if (!configured) return ephemeralKey;
  if (!/^[a-f0-9]{64}$/i.test(configured)) throw new HttpError(503, 'The Excel baseline signing key is misconfigured.');
  return Buffer.from(configured, 'hex');
}
const sign = (payload, key) => createHmac('sha256', key).update('javapro-inventory-v1:').update(payload).digest();

function signRow(values, key) {
```

#### After

```js
  });
}

const sign = (payload, key) => createHmac('sha256', key).update('javapro-inventory-v1:').update(payload).digest();

function signRow(values, key) {
```

### `backend/src/material-returns.js`

#### Before (92,11)

```js
  });
}

async function returnAccess() {
  try {
    await db.execute('EXPLAIN ' + returnHeader, ['RET-PREVIEW', '0', '0', 0, '', '0']);
    await db.execute('EXPLAIN ' + returnLines + "(?,?,?,?,?,'unused')", ['0', '0', null, 0, 1]);
    await db.execute('EXPLAIN ' + markPieces + '(?)', ['returned_full', '0']);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
```

#### After

```js
  });
}

export async function returnAccess(reader = db) {
  try {
    await reader.execute('EXPLAIN ' + returnHeader, ['RET-PREVIEW', '0', '0', 0, '', '0']);
    await reader.execute('EXPLAIN ' + returnLines + "(?,?,?,?,?,'unused')", ['0', '0', null, 0, 1]);
    await reader.execute('EXPLAIN ' + markPieces + '(?)', ['returned_full', '0']);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
```

### `backend/src/remnant-lifecycle.js`

#### Before (18,13)

```js
  VALUES (?,?,?,1,?)`;
const dispositions = ['unused', 'remnant', 'unusable'];

export async function canManageRemnantLifecycle() {
  try {
    await db.execute('EXPLAIN ' + updateRemnant, ['available', 0, '0']);
    await db.execute('EXPLAIN ' + logEvent, ['0', '0', 0, 'issued', 0, null, null]);
    await db.execute('EXPLAIN ' + insertLine, ['0', '0', 0, 'unused']);
    await db.execute('EXPLAIN ' + insertChildRemnant, ['REM-CHECK', 0, '0', 0, '0']);
    return await canCreateRemnant();
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
```

#### After

```js
  VALUES (?,?,?,1,?)`;
const dispositions = ['unused', 'remnant', 'unusable'];

export async function canManageRemnantLifecycle(reader = db, creationAccess) {
  try {
    await reader.execute('EXPLAIN ' + updateRemnant, ['available', 0, '0']);
    await reader.execute('EXPLAIN ' + logEvent, ['0', '0', 0, 'issued', 0, null, null]);
    await reader.execute('EXPLAIN ' + insertReturn, ['RET-CHECK', '0', '0', 0, '', '0']);
    await reader.execute('EXPLAIN ' + insertLine, ['0', '0', 0, 'unused']);
    await reader.execute('EXPLAIN ' + insertChildRemnant, ['REM-CHECK', 0, '0', 0, '0']);
    return creationAccess ?? await canCreateRemnant(reader);
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
```

### `backend/src/remnants.js`

#### Before (14,11)

```js
const insertEvent = `INSERT INTO material_events (remnant_id,movement_id,actor_user_id,event_type,to_location_id,remarks)
  VALUES (?,?,?,'created',?,?)`;

export async function canCreateRemnant() {
  try {
    await db.execute('EXPLAIN ' + insertRemnant, ['REM-CHECK', 0, '0', 0]);
    await db.execute('EXPLAIN ' + insertGeometry, ['0', 'linear', '1', null, null, null, '1', '{}', '0'.repeat(64)]);
    await db.execute('EXPLAIN ' + insertEvent, ['0', '0', 0, 0, null]);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
```

#### After

```js
const insertEvent = `INSERT INTO material_events (remnant_id,movement_id,actor_user_id,event_type,to_location_id,remarks)
  VALUES (?,?,?,'created',?,?)`;

export async function canCreateRemnant(reader = db) {
  try {
    await reader.execute('EXPLAIN ' + insertRemnant, ['REM-CHECK', 0, '0', 0]);
    await reader.execute('EXPLAIN ' + insertGeometry, ['0', 'linear', '1', null, null, null, '1', '{}', '0'.repeat(64)]);
    await reader.execute('EXPLAIN ' + insertEvent, ['0', '0', 0, 0, null]);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
```

### `backend/src/inventory-excel-router.js`

#### Before (18,7)

```js
  message: { error: 'Too many workbook requests. Try again in a minute.' } });
const publicRow = ({ input: _input, ...row }) => row;

async function stagingAvailable(reader) {
  try {
    await reader.execute('EXPLAIN ' + batchInsert, ['0'.repeat(64), 'preview.xlsx', 0, '{}']);
    await reader.execute('EXPLAIN ' + rowInsert + rowPlaceholders, [0, 'Inventory', 2, '{}', null, null, null, null, null, null, 'pending', null]);
```

#### After

```js
  message: { error: 'Too many workbook requests. Try again in a minute.' } });
const publicRow = ({ input: _input, ...row }) => row;

export async function stagingAvailable(reader) {
  try {
    await reader.execute('EXPLAIN ' + batchInsert, ['0'.repeat(64), 'preview.xlsx', 0, '{}']);
    await reader.execute('EXPLAIN ' + rowInsert + rowPlaceholders, [0, 'Inventory', 2, '{}', null, null, null, null, null, null, 'pending', null]);
```

### `backend/src/inventory-sync-posting.js`

#### Before (21,10)

```js
      : value)).digest('hex');
}

export async function syncPostingAvailable() {
  try {
    await db.execute('EXPLAIN ' + updateBatch, ['previewed', null, null, null, '{}', 0]);
    await db.execute('EXPLAIN ' + updateRow, [null, 0]);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
```

#### After

```js
      : value)).digest('hex');
}

export async function syncPostingAvailable(reader = db) {
  try {
    await reader.execute('EXPLAIN ' + updateBatch, ['previewed', null, null, null, '{}', 0]);
    await reader.execute('EXPLAIN ' + updateRow, [null, 0]);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
```

### `backend/src/setup.js`

#### Before (93,7)

```js
        const [[history]] = await connection.query('SELECT COUNT(*) AS entries FROM schema_migrations');
        const [[account]] = await connection.query("SELECT EXISTS(SELECT 1 FROM users WHERE role='admin' AND active=TRUE) AS present");
        console.log('Verified all ' + tables.length + ' consolidated table definitions.');
        console.log('Recorded migrations: ' + history.entries + '. Inventory integration is pending.');
        console.log(Number(account.present) ? 'An active administrator exists.' : 'No active administrator exists.');
      });
    } else {
```

#### After

```js
        const [[history]] = await connection.query('SELECT COUNT(*) AS entries FROM schema_migrations');
        const [[account]] = await connection.query("SELECT EXISTS(SELECT 1 FROM users WHERE role='admin' AND active=TRUE) AS present");
        console.log('Verified all ' + tables.length + ' consolidated table definitions.');
        console.log('Recorded migrations: ' + history.entries + '. Use /api/health/ready for operational status.');
        console.log(Number(account.present) ? 'An active administrator exists.' : 'No active administrator exists.');
      });
    } else {
```

### `backend/src/stock-alerts.js`

#### Before (18,9)

```js
  readiness = undefined;
}

export async function alertWritesAvailable(reader) {
  if (!configured) return false;
  if (readiness && Date.now() < readiness.until) return readiness.available;
  let available;
  try {
    await reader.execute('EXPLAIN ' + insertAlert, [0, 'low_stock']);
```

#### After

```js
  readiness = undefined;
}

export async function alertWritesAvailable(reader, { fresh = false } = {}) {
  if (!configured) return false;
  if (!fresh && readiness && Date.now() < readiness.until) return readiness.available;
  let available;
  try {
    await reader.execute('EXPLAIN ' + insertAlert, [0, 'low_stock']);
```

### `scripts/create-local-env.mjs`

#### Before (1,10)

```mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { environmentFile, workspace } from '../backend/src/env.js';

try {
  let template = readFileSync(resolve(workspace, '.env.example'), 'utf8');
  const values = Object.entries(process.env).filter(([name]) => name.startsWith('JAVAPRO_SETUP_DB_'));
  for (const [name, value] of values) {
    const setting = name.slice('JAVAPRO_SETUP_'.length);
```

#### After

```mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { environmentFile, workspace } from '../backend/src/env.js';

try {
  let template = readFileSync(resolve(workspace, '.env.example'), 'utf8');
  template = template.replace(/^INVENTORY_BASELINE_KEY=$/m, 'INVENTORY_BASELINE_KEY=' + randomBytes(32).toString('hex'));
  const values = Object.entries(process.env).filter(([name]) => name.startsWith('JAVAPRO_SETUP_DB_'));
  for (const [name, value] of values) {
    const setting = name.slice('JAVAPRO_SETUP_'.length);
```

### `scripts/test-product-stock-mysql.mjs`

#### Before (15,12)

```mjs
const writeGrants = {
  import_batches: 'INSERT (digest,source_name,user_id,payload,kind), UPDATE (status,approved_by_user_id,approved_at,committed_at,payload)',
  import_batch_rows: 'INSERT (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message), UPDATE (validation_status,posted_movement_line_id)',
  categories: 'INSERT (name)',
  locations: 'INSERT (name), UPDATE (name,active)',
  stock_alerts: 'INSERT (product_id,alert_type), UPDATE (alert_type,revision,last_changed_at,resolved_at)',
  stock_alert_reads: 'INSERT (alert_id,user_id,read_revision), UPDATE (read_revision,read_at)',
  products: 'INSERT (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level), UPDATE (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level,active,updated_at)',
  users: 'INSERT (username,password_hash,role)',
  sessions: 'INSERT (expires_at,token_hash,user_id), DELETE',
  reference_sequences: 'INSERT (sequence_key,next_value), UPDATE (next_value)',
  stock_balances: 'INSERT (location_id,product_id,quantity,has_movement,version), UPDATE (quantity,has_movement,version)',
```

#### After

```mjs
const writeGrants = {
  import_batches: 'INSERT (digest,source_name,user_id,payload,kind), UPDATE (status,approved_by_user_id,approved_at,committed_at,payload)',
  import_batch_rows: 'INSERT (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message), UPDATE (validation_status,posted_movement_line_id)',
  categories: 'INSERT (name), UPDATE (name, active)',
  locations: 'INSERT (name), UPDATE (name,active)',
  stock_alerts: 'INSERT (product_id,alert_type), UPDATE (alert_type,revision,last_changed_at,resolved_at)',
  stock_alert_reads: 'INSERT (alert_id,user_id,read_revision), UPDATE (read_revision,read_at)',
  products: 'INSERT (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level), UPDATE (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level,active,updated_at)',
  users: 'INSERT (username,password_hash,role,display_name), UPDATE (active,password_hash,updated_at)',
  sessions: 'INSERT (expires_at,token_hash,user_id), DELETE',
  reference_sequences: 'INSERT (sequence_key,next_value), UPDATE (next_value)',
  stock_balances: 'INSERT (location_id,product_id,quantity,has_movement,version), UPDATE (quantity,has_movement,version)',
```

#### Before (138,7)

```mjs
    cwd: workspace, stdio: 'inherit', windowsHide: true,
    env: { ...process.env, NODE_ENV: 'test', DB_ENV: 'integration', DB_HOST: '127.0.0.1', DB_PORT: String(port),
      DB_NAME: database, DB_USER: testUser, DB_PASSWORD: testPassword, DB_SERVER_PUBLIC_KEY: '', DB_SERVER_PUBLIC_KEY_FILE: keyFile,
      DB_SERVER_PUBLIC_KEY_SHA256: '', DB_TLS_CA: '', COOKIE_SECURE: 'false', JAVAPRO_PRODUCT_STOCK_MYSQL: '1' },
  });
  const [code] = await once(test, 'exit');
  process.exitCode = code ?? 1;
```

#### After

```mjs
    cwd: workspace, stdio: 'inherit', windowsHide: true,
    env: { ...process.env, NODE_ENV: 'test', DB_ENV: 'integration', DB_HOST: '127.0.0.1', DB_PORT: String(port),
      DB_NAME: database, DB_USER: testUser, DB_PASSWORD: testPassword, DB_SERVER_PUBLIC_KEY: '', DB_SERVER_PUBLIC_KEY_FILE: keyFile,
      DB_SERVER_PUBLIC_KEY_SHA256: '', DB_TLS_CA: '', COOKIE_SECURE: 'false',
      INVENTORY_BASELINE_KEY: randomBytes(32).toString('hex'), JAVAPRO_PRODUCT_STOCK_MYSQL: '1' },
  });
  const [code] = await once(test, 'exit');
  process.exitCode = code ?? 1;
```

### `backend/test/inventory-excel.test.js`

#### Before (1,10)

```js
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { compareWorksheet, exportInventoryWorkbook } from '../src/inventory-sync.js';
import { readInventoryWorkbook } from '../src/inventory-workbook.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';

const product = { id: 10, sku: '0001', name: '=HYPERLINK("test")', category_id: 1, default_location_id: 2, material_form: 'plate',
  material_grade: 'Inox Ø', stock_unit: 'plates', active: 1, posted: 1, tracked: 0, remnant_tracking_enabled: 0,
```

#### After

```js
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { compareWorksheet, exportInventoryWorkbook } from '../src/inventory-sync.js';
import { readInventoryWorkbook } from '../src/inventory-workbook.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';
import { baselineKeyState, baselineSigningKey } from '../src/baseline-key.js';

process.env.INVENTORY_BASELINE_KEY = randomBytes(32).toString('hex');

const product = { id: 10, sku: '0001', name: '=HYPERLINK("test")', category_id: 1, default_location_id: 2, material_form: 'plate',
  material_grade: 'Inox Ø', stock_unit: 'plates', active: 1, posted: 1, tracked: 0, remnant_tracking_enabled: 0,
```

#### Before (51,6)

```js
  assert.equal(compareWorksheet(sheet, 1, undefined, snapshot).rows[0].baseline, 'missing');
});

test('column mapping and row validation reject guessing, duplicate locations, formulas and unsupported quantities', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Manual mapping');
```

#### After

```js
  assert.equal(compareWorksheet(sheet, 1, undefined, snapshot).rows[0].baseline, 'missing');
});

test('Excel baseline survives a process restart with the same key and rejects rotated or altered signatures', async () => {
  const { sheets: [sheet] } = await readInventoryWorkbook(await exportInventoryWorkbook(snapshot));
  sheet.getRow(2).getCell(col('quantity')).value = 7;
  const workbook = sheet.workbook;
  const input = () => workbook.xlsx.writeBuffer();
  const child = `
    import { readFileSync } from 'node:fs';
    import { compareWorksheet } from ${JSON.stringify(new URL('../src/inventory-sync.js', import.meta.url).href)};
    import { readInventoryWorkbook } from ${JSON.stringify(new URL('../src/inventory-workbook.js', import.meta.url).href)};
    const { sheets: [first] } = await readInventoryWorkbook(readFileSync(0));
    const row = compareWorksheet(first, 1, undefined, ${JSON.stringify(snapshot)}).rows[0];
    console.log(row.baseline, row.status);
  `;
  const verify = async key => execFileSync(process.execPath, ['--input-type=module', '-e', child], {
    input: await input(), env: { ...process.env, INVENTORY_BASELINE_KEY: key }, encoding: 'utf8',
  }).trim();
  const key = process.env.INVENTORY_BASELINE_KEY;
  assert.equal(await verify(key), 'verified quantity_increase');
  assert.equal(await verify(randomBytes(32).toString('hex')), 'invalid conflict');
  const cell = sheet.getRow(2).getCell(col('baseline'));
  cell.value = (cell.value.startsWith('A') ? 'B' : 'A') + cell.value.slice(1);
  assert.equal(await verify(key), 'invalid conflict');
  for (const configuration of ['', 'bad', '00'.repeat(32), 'abcd'.repeat(16)]) {
    const env = { INVENTORY_BASELINE_KEY: configuration };
    assert.notEqual(baselineKeyState(env), 'configured');
    assert.throws(() => baselineSigningKey(env), { status: 503 });
  }
});

test('column mapping and row validation reject guessing, duplicate locations, formulas and unsupported quantities', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Manual mapping');
```

### `frontend/src/api.js`

#### Before (1,4)

```js
import { useEffect, useState } from 'react';
import { previewLabels } from '../../shared/inventory-workbook.js';
import { reports } from '../../shared/inventory-reports.js';

```

#### After

```js
import { useCallback, useEffect, useState } from 'react';
import { previewLabels } from '../../shared/inventory-workbook.js';
import { reports } from '../../shared/inventory-reports.js';

```

#### Before (154,14)

```js

export function useData(path) {
  const [version, setVersion] = useState(0);
  const key = path + ':' + version;
  const [result, setResult] = useState({ key: null });
  useEffect(() => {
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(data => setResult({ key, data })).catch(error => {
      if (!controller.signal.aborted) setResult({ key, error: error.message });
    });
    return () => controller.abort();
  }, [path, key]);
  return { ...(result.key === key ? result : {}), retry: () => setVersion(previous => previous + 1) };
}
```

#### After

```js

export function useData(path) {
  const [version, setVersion] = useState(0);
  const retry = useCallback(() => setVersion(previous => previous + 1), []);
  const key = path + ':' + version;
  const [result, setResult] = useState({ key: null });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(data => setResult({ key, data })).catch(error => {
      if (!controller.signal.aborted) setResult({ key, error: error.message });
    });
    return () => controller.abort();
  }, [path, key]);
  return { ...(result.key === key ? result : {}), retry };
}
```

### `frontend/src/App.jsx`

#### Before (14,7)

```jsx
import { MaterialReturns } from './MaterialReturns.jsx';
import { RemnantDetails, RemnantInventory } from './RemnantInventory.jsx';
import { Posting } from './posting.jsx';
import { NotificationBell, Notifications } from './Notifications.jsx';

function LegacyStock() {
  const { search, state } = useLocation();
```

#### After

```jsx
import { MaterialReturns } from './MaterialReturns.jsx';
import { RemnantDetails, RemnantInventory } from './RemnantInventory.jsx';
import { Posting } from './posting.jsx';
import { NotificationBell, NotificationProvider, Notifications } from './Notifications.jsx';

function LegacyStock() {
  const { search, state } = useLocation();
```

#### Before (128,7)

```jsx
}

export function App() {
  const { key: routeKey } = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');
```

#### After

```jsx
}

export function App() {
  const { key: routeKey, pathname } = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');
```

#### Before (168,7)

```jsx
    setUser(null);
    navigate('/login', { replace: true });
  }
  return <Routes>
    <Route element={<Workspace user={user} account={<AuthenticatedAccount key={routeKey} user={user} onLogOut={logOut} />} />}>
      <Route index element={<Dashboard admin={admin} />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
```

#### After

```jsx
    setUser(null);
    navigate('/login', { replace: true });
  }
  return <NotificationProvider key={user.id} enabled={user.stockAlerts === true || pathname === '/notifications'}><Routes>
    <Route element={<Workspace user={user} account={<AuthenticatedAccount key={routeKey} user={user} onLogOut={logOut} />} />}>
      <Route index element={<Dashboard admin={admin} />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
```

#### Before (199,5)

```jsx
      <Route path="/settings" element={<Settings user={user} />} />
      <Route path="*" element={<div className="panel"><h1>Page not found</h1><Link to="/">Go to Dashboard</Link></div>} />
    </Route>
  </Routes>;
}
```

#### After

```jsx
      <Route path="/settings" element={<Settings user={user} />} />
      <Route path="*" element={<div className="panel"><h1>Page not found</h1><Link to="/">Go to Dashboard</Link></div>} />
    </Route>
  </Routes></NotificationProvider>;
}
```

### `frontend/src/Notifications.jsx`

#### Before (1,4)

```jsx
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import IconBell from '@tabler/icons-react/icons/IconBell';
import { alertsChanged, api, useData } from './api.js';
```

#### After

```jsx
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import IconBell from '@tabler/icons-react/icons/IconBell';
import { alertsChanged, api, useData } from './api.js';
```

#### Before (21,13)

```jsx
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

```

#### After

```jsx
  return state;
}

const NotificationSummary = createContext(null);

export function NotificationProvider({ enabled, children }) {
  const summary = useAlertData(enabled ? base + '/summary' : null);
  return <NotificationSummary.Provider value={summary}>{children}</NotificationSummary.Provider>;
}

export function NotificationBell({ enabled }) {
  const { data, error } = useContext(NotificationSummary);
  if (!enabled) return <BellLink />;
  return <BellLink unread={data?.unread} unavailable={Boolean(error)} />;
}

```

#### Before (48,7)

```jsx
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const state = useAlertData(base + '?' + new URLSearchParams({ status: filter, page }));
  const summary = useAlertData(base + '/summary');
  const confirmation = useConfirmation();

  async function mark(path, body) {
```

#### After

```jsx
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const state = useAlertData(base + '?' + new URLSearchParams({ status: filter, page }));
  const summary = useContext(NotificationSummary);
  const confirmation = useConfirmation();

  async function mark(path, body) {
```

### `frontend/test/notifications.spec.js`

#### Before (11,12)

```js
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
```

#### After

```js
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let reconciles = 0;
  let summaryRequests = 0;
  await page.route('**/api/**', async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    const json = data => route.fulfill({ json: data });
    if (pathname === '/api/session') return json({ id: 1, role: 'admin', name: 'Test Admin', stockAlerts: true });
    if (pathname === '/api/stock-alerts/summary') {
      summaryRequests++;
      return json({ active: 1, resolved: 1, unread: Number(!open.is_read) });
    }
    if (pathname === '/api/stock-alerts') {
      const filter = searchParams.get('status');
      return json({ alerts: filter === 'resolved' ? [earlier] : filter === 'active' ? [open] : [open, earlier], hasNext: false, canWrite: true });
```

#### Before (41,6)

```js
  });
  await page.goto(new URL('/notifications', origin).href);
  await expect(page.getByRole('link', { name: 'Notifications, 1 unread' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Alert Status' }).selectOption('active');
  const table = page.getByRole('region', { name: 'Notification history' });
  await table.getByRole('button', { name: 'View' }).click();
```

#### After

```js
  });
  await page.goto(new URL('/notifications', origin).href);
  await expect(page.getByRole('link', { name: 'Notifications, 1 unread' })).toBeVisible();
  expect(summaryRequests).toBe(1);
  await page.getByRole('combobox', { name: 'Alert Status' }).selectOption('active');
  const table = page.getByRole('region', { name: 'Notification history' });
  await table.getByRole('button', { name: 'View' }).click();
```

#### Before (48,6)

```js
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await table.getByRole('button', { name: 'Mark as Read', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
  await expect(table.getByRole('row', { name: /PLATE/ })).toContainText('Active');
  await page.getByRole('combobox', { name: 'Alert Status' }).selectOption('resolved');
  await expect(table.getByRole('row', { name: /PLATE/ })).toContainText('Resolved');
```

#### After

```js
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await table.getByRole('button', { name: 'Mark as Read', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
  await expect.poll(() => summaryRequests).toBe(2);
  await expect(table.getByRole('row', { name: /PLATE/ })).toContainText('Active');
  await page.getByRole('combobox', { name: 'Alert Status' }).selectOption('resolved');
  await expect(table.getByRole('row', { name: /PLATE/ })).toContainText('Resolved');
```

## Complete new source and test files

### `backend/src/baseline-key.js`

```js
import { HttpError } from './validation.js';

export function baselineKeyState(env = process.env) {
  const value = env.INVENTORY_BASELINE_KEY;
  if (!value) return 'missing';
  if (!/^[a-f0-9]{64}$/i.test(value) || new Set(Buffer.from(value, 'hex')).size < 16) return 'invalid';
  return 'configured';
}

export function baselineSigningKey(env = process.env) {
  if (baselineKeyState(env) !== 'configured') throw new HttpError(503, 'Configure a persistent Excel baseline signing key.');
  return Buffer.from(env.INVENTORY_BASELINE_KEY, 'hex');
}
```

### `backend/src/readiness.js`

```js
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
```

### `backend/test/readiness.test.js`

```js
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { inventoryReadiness, operationalCapabilities } from '../src/readiness.js';
import { configureStockAlerts } from '../src/stock-alerts.js';

test('capability checks report denied grants and signing prerequisites without writing', async () => {
  process.env.INVENTORY_BASELINE_KEY = randomBytes(32).toString('hex');
  configureStockAlerts();
  const reader = {
    async query(sql, parameters) {
      if (sql.startsWith('SELECT EXISTS(')) return [[{ present: 1 }]];
      assert.match(sql, /^EXPLAIN /);
      if (sql.startsWith('EXPLAIN UPDATE ') && parameters[0] === 'products') {
        throw Object.assign(new Error('permission denied'), { code: 'ER_COLUMNACCESS_DENIED_ERROR' });
      }
    },
    async execute(sql) { assert.match(sql, /^EXPLAIN /); },
  };
  const capabilities = await operationalCapabilities(reader, ['products', 'stock_balances']);
  assert.equal(capabilities.catalogue, false);
  assert.equal(capabilities.excelPosting, false);
  assert.equal(capabilities.excelStaging, true);
  assert.equal(capabilities.stockTransactions, true);
  assert.equal(capabilities.stockAlerts, true);

  delete process.env.INVENTORY_BASELINE_KEY;
  const withoutKey = await operationalCapabilities(reader, ['products']);
  assert.equal(withoutKey.excelSigning, false);
  assert.equal(withoutKey.excelStaging, false);
});

test('readiness reports an unavailable connection without including driver details', async () => {
  const connect = async () => { throw new Error('private driver details'); };
  for (const databaseOnly of [true, false]) {
    assert.deepEqual(await inventoryReadiness(databaseOnly, connect), {
      status: 'unavailable', database: 'unavailable', schema: 'unchecked', error: 'The inventory database or schema is unavailable.',
    });
  }
});
```

### `scripts/configure-excel-key.mjs`

```mjs
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { environmentFile } from '../backend/src/env.js';
import { baselineKeyState } from '../backend/src/baseline-key.js';

try {
  const contents = readFileSync(environmentFile, 'utf8');
  const configured = parseEnv(contents).INVENTORY_BASELINE_KEY;
  if (baselineKeyState() === 'invalid') throw new Error('An existing Excel signing key is invalid. Use the documented rotation procedure.');
  if (baselineKeyState() === 'configured' || configured) {
    console.log('The existing Excel baseline signing key was preserved.');
  } else {
    const newline = contents.includes('\r\n') ? '\r\n' : '\n';
    const assignment = 'INVENTORY_BASELINE_KEY=' + randomBytes(32).toString('hex');
    const setting = /^[ \t]*(?:export[ \t]+)?INVENTORY_BASELINE_KEY[ \t]*=[^\r\n]*/gm;
    const count = [...contents.matchAll(setting)].length;
    if (count > 1) throw new Error('Resolve duplicate Excel key definitions before provisioning.');
    const updated = count ? contents.replace(setting, assignment)
      : contents + (contents.endsWith('\n') ? '' : newline) + assignment + newline;
    writeFileSync(environmentFile, updated, { encoding: 'utf8', mode: 0o600 });
    console.log('Provisioned the private Excel baseline signing key in the root .env.');
  }
} catch (error) {
  console.error(error.code ? 'Excel signing key setup failed (' + error.code + ').' : error.message);
  process.exitCode = 1;
}
```
