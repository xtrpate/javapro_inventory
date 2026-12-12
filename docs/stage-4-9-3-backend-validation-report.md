# JAVAPRO Stage 4.9.3 backend and API validation report

## Changes and compatibility

- Added shared validation for the filters on paginated and searchable endpoints. Unsupported and repeated fields return HTTP 400. All product search terms are considered. The product API now applies `active=false` and rejects contradictory status filters. Product Search explicitly requests active products using the existing flag.
- Malformed integer and date inputs now return validation errors before coercion can fail. Invalid Unicode text and malformed passwords are rejected. Product dimension and cost precision is checked before legacy equality comparisons. The API accepts explicit NULL for an existing NULL material form and preserves exact live aliases, NULL specifications, stored legacy costs, and metadata-only edits. Database uniqueness remains authoritative.
- Stock writes retain the existing movement engine, reviewed balance checks, idempotency, locking and transaction boundaries. Exhausting the unsigned balance version returns a conflict and rolls back balance, movement, reference and audit changes. The suites also exercised concurrent posting, inactive records, insufficient stock and history reconciliation.
- Material Returns and remnant filters now reject unsupported inputs. Existing issue ownership, remaining quantities, dispositions, geometry, lineage and lifecycle rules continue to govern posting. Isolated tests exercised partial returns, full-size quantity reconciliation, and remnant issuance and disposal.
- Excel preview requires a valid mapping object when supplied and checks the uploaded filename against the workbook?s internal format. Omitting the mapping still enables existing detection. Isolated MySQL verified signed previews, version conflicts, altered approvals, atomic changes, replay and rollback. Signing configuration and current feature gates were retained.
- Unsupported write media types return HTTP 415. Logout rejects unexpected body fields. Database lock conflicts return HTTP 409 with refresh and retry guidance. Responses retain the existing JSON error object and optional field key. Browser checks exercised the production HTTP stack, authorization, logout compatibility and the public session fields.

## Results

| Check | Result |
| --- | --- |
| Default backend suite | 43 passed, two opt-in tests skipped |
| Frontend unit suite | 20 passed |
| Playwright desktop, tablet, and mobile | 72 passed, 12 skipped |
| Disposable MySQL | 11 passed. This includes the isolated stock test skipped by the default backend suite |
| Frontend lint, production build and diff whitespace | Passed |

Playwright used the built frontend and a disposable MySQL application where the tests exercise production HTTP routes. Other browser tests used their existing isolated API fixtures. The twelve browser skips are desktop-only cases duplicated in the tablet and mobile projects. Two of the desktop cases explicitly checked six viewport sizes. The retired prototype spec remains excluded by the project configuration.

Live verification used read-only queries against `javapro_inventory`. All 21 table definitions passed the schema check and all 21 table fingerprints matched before and after testing. The current counts were 366 products and distinct SKUs, 362 classified products, 362 default locations, 348 initialized balances, 18 uninitialized products, 12,632 available pieces, and 367 product audit records. All 366 metadata payloads passed an exact persisted-value round trip through the backend validator, including 361 Other, one Round Bar, and four NULL forms.

The legacy HTTP MySQL suite was skipped because it requires its own attested legacy app and exercises retired import and reversal routes. The supported disposable MySQL suite ran separately. No schema change or grant is required for the validation changes. Broader security hardening is outside Stage 4.9.3. Fault-path coverage is limited to the existing readiness failure test and isolated conflict and rollback cases.

## Verification commands

```powershell
npm.cmd test
node --test frontend/test/*.test.js
npm.cmd run lint
npm.cmd run build
npm.cmd run db:check
git -c core.safecrlf=false diff --check

$env:JAVAPRO_MYSQLD = 'C:/Program Files/MySQL/MySQL Server 26.10/bin/mysqld.exe'
node scripts/test-product-stock-mysql.mjs
```

The browser checks used this PowerShell block with a temporary application account and a disposable MySQL instance. The production frontend was built before Playwright ran.

```powershell
@'
import { readFileSync } from 'node:fs';
const source=readFileSync('scripts/test-product-stock-mysql.mjs','utf8')
.replace("const workspace = new URL('../', import.meta.url);", "const workspace = new URL('./', import.meta.url);")
.replace("const runtime = new URL('../.test-runtime/', import.meta.url);", "const runtime = new URL('./.test-runtime/', import.meta.url);")
.replace("const database = 'javapro_inventory_test_product_stock';", "const database = 'javapro_inventory';")
.replace("let root;", "let root;\nlet app;")
.replace(/  const test = spawn\([\s\S]*?  process\.exitCode = code \?\? 1;/, () => `  const { hashPassword } = await import('./backend/src/auth.js');
  const fixturePassword = secrets();
  await root.execute("INSERT INTO users (username,password_hash,display_name,role) VALUES ('browser-fixture',?,'Browser Fixture','admin')", [await hashPassword(fixturePassword)]);
  await root.execute("INSERT INTO categories (name) VALUES ('Fixture Category')");
  await root.execute("INSERT INTO locations (name) VALUES ('Fixture Location')");
  const appPort=await unusedPort();
  if (port === 3306) throw new Error('Refusing the standard MySQL port for browser fixtures');
  app=spawn(process.execPath,['backend/src/server.js'],{
    cwd:workspace, stdio:'inherit', windowsHide:true,
    env: { ...process.env, NODE_ENV:'test', DB_ENV:'development', DB_HOST:'127.0.0.1', DB_PORT:String(port),
      DB_NAME:database, DB_USER:testUser, DB_PASSWORD:testPassword, DB_SERVER_PUBLIC_KEY:'', DB_SERVER_PUBLIC_KEY_FILE:keyFile,
      DB_SERVER_PUBLIC_KEY_SHA256:'', DB_TLS_CA:'', COOKIE_SECURE:'false', INVENTORY_BASELINE_KEY:randomBytes(32).toString('hex'), HOST:'127.0.0.1', PORT:String(appPort) }
  });
  const origin='http://127.0.0.1:'+appPort;
  const deadline=Date.now()+15000;
  while (true) {
    if (app.exitCode!==null || Date.now()>deadline) throw new Error('Disposable browser app did not start');
    const health=await fetch(origin+'/api/health/database').catch(()=>null);
    if (health?.ok) break;
    await delay(300);
  }
  const pw=spawn(process.execPath,['node_modules/@playwright/test/cli.js','test','--workers=3'],{
    cwd:workspace, stdio:'inherit', windowsHide:true,
    env:{...process.env,INVENTORY_ACCOUNT_TEST_URL:origin,INVENTORY_TEST_URL:origin,ADMIN_USERNAME:'browser-fixture',ADMIN_PASSWORD:fixturePassword}
  });
  const [code]=await once(pw,'exit');
  process.exitCode=code ?? 1;`)
.replace("} finally {\n  if (server?.pid", "} finally {\n  if (app?.pid && app.exitCode === null && app.signalCode === null) { const closed=once(app,'exit'); app.kill(); await closed; }\n  if (server?.pid");
const { spawn }=await import('node:child_process');
const { once }=await import('node:events');
const child=spawn(process.execPath,['--input-type=module'],{stdio:['pipe','inherit','inherit']});
child.stdin.end(source);
const [code]=await once(child,'exit');
process.exitCode=code ?? 1;
'@ | node --input-type=module
```

Live catalogue and metadata compatibility command.

```powershell
@'
import './backend/src/env.js';
import {db} from './backend/src/db.js';
import {catalogueProductInput,catalogueColumns} from './backend/src/catalogue.js';
import assert from 'node:assert/strict';
const [products]=await db.query(`SELECT p.*,c.name AS category FROM products p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.id`);
const [[data]]=await db.query(`SELECT
 (SELECT COUNT(*) FROM stock_balances WHERE has_movement) AS initializedBalances,
 (SELECT COUNT(*) FROM products p WHERE NOT EXISTS(SELECT 1 FROM stock_balances b WHERE b.product_id=p.id AND b.has_movement)) AS uninitializedProducts,
 (SELECT COALESCE(SUM(b.quantity),0) FROM stock_balances b JOIN products p ON p.id=b.product_id AND p.active
   JOIN locations l ON l.id=b.location_id AND l.active WHERE b.has_movement AND p.stock_unit='pieces') AS availablePieces,
 (SELECT COUNT(*) FROM audit_events WHERE entity_type='product') AS productAudits`);
const dim=['length_mm','width_mm','height_mm','diameter_mm','thickness_mm','wall_thickness_mm','second_leg_mm'];
const forms={};
for(const p of products){
 const key=p.material_form??'NULL';forms[key]=(forms[key]||0)+1;
 const body={sku:p.sku,name:p.name,description:p.description,machinery:p.machinery,materialGrade:p.material_grade??'',
   categoryId:String(p.category_id),locationId:p.default_location_id==null?'':String(p.default_location_id),materialForm:p.material_form??'',
   stockUnit:p.stock_unit,remnantTracking:Boolean(p.remnant_tracking_enabled),unitCost:p.unit_cost??'',
   reorderLevel:p.reorder_level==null?'':String(p.reorder_level), active:Boolean(p.active),...Object.fromEntries(dim.map(k=>[k,p[k]??'']))};
 const checked=catalogueProductInput(body,p);
 for (const [index, name] of catalogueColumns.entries()){
   const expected=name==='remnant_tracking_enabled' ? Boolean(p[name]) : p[name];
   assert.equal(checked.values[index],expected,'Existing product field '+name+' changed');
 }
}
console.log(JSON.stringify({total:products.length,uniqueSKUs:new Set(products.map(p=>p.sku)).size,
 classified:products.filter(p=>p.category_id!=null && p.category?.trim().toLowerCase()!=='uncategorized').length,
 defaultLocations:products.filter(p=>p.default_location_id!=null).length,forms,
 dimensions:Object.fromEntries(dim.map(key=>[key,products.filter(p=>p[key]!=null).length])),...data,
 unchangedEditPayloads:products.length},null,2));
await db.end();
'@ | node --input-type=module
```

The following read-only command was run before and after verification, with the output file named `live-before.json` and `live-after.json` respectively. Their SHA-256 fingerprints were compared with PowerShell `Get-FileHash`.

```powershell
@'
import './backend/src/env.js';
import {db} from './backend/src/db.js';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const [tables]=await db.query("SELECT TABLE_NAME AS name FROM information_schema.tables WHERE table_schema=DATABASE() AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME");
const snapshot={};
for (const {name} of tables) {
 const [rows]=await db.query('SELECT * FROM `'+name.replaceAll('`','``')+'`');
 const serialized=rows.map(row=>JSON.stringify(row)).sort();
 snapshot[name]=[rows.length,createHash('sha256').update(JSON.stringify(serialized)).digest('hex')];
}
writeFileSync(process.argv[2],JSON.stringify(snapshot));
await db.end();
console.log('Fingerprinted '+tables.length+' live tables');
'@ | node --input-type=module - "$env:TEMP/javapro-stage493-live-tables.json"
```

## Modified files

- `backend/src/auth.js`
- `backend/src/catalogue-directory.js`
- `backend/src/catalogue.js`
- `backend/src/inventory-excel-router.js`
- `backend/src/inventory-read.js`
- `backend/src/inventory-reports.js`
- `backend/src/material-returns.js`
- `backend/src/movement-history.js`
- `backend/src/movements.js`
- `backend/src/remnant-lifecycle.js`
- `backend/src/remnants.js`
- `backend/src/server.js`
- `backend/src/stock-alert-router.js`
- `backend/src/unified-inventory.js`
- `backend/src/validation.js`
- `backend/test/product-stock.mysql.test.js`
- `frontend/src/catalogue.jsx`
- `frontend/test/workspace.spec.js`
- `docs/stage-4-9-3-backend-validation-report.md`

## Exact before and after code

### `backend/src/auth.js`

#### Before (73,6)

```js
}

export async function signOut(req, res) {
  await db.execute('DELETE FROM sessions WHERE token_hash = ?', [req.tokenHash]);
  res.clearCookie(cookie, cookieOptions).sendStatus(204);
}
```

#### After

```js
}

export async function signOut(req, res) {
  requestFields(req.body ?? {}, []);
  await db.execute('DELETE FROM sessions WHERE token_hash = ?', [req.tokenHash]);
  res.clearCookie(cookie, cookieOptions).sendStatus(204);
}
```

### `backend/src/catalogue-directory.js`

#### Before (1,7)

```js
import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { field, HttpError, integer } from './validation.js';

const pageSize = 25;
const directories = {
```

#### After

```js
import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { field, HttpError, integer, queryFields } from './validation.js';

const pageSize = 25;
const directories = {
```

#### Before (17,6)

```js
].join(',');

export async function readCatalogueDirectory(type, query) {
  const directory = directories[type];
  const q = field(query.q, 'Search', 120, { optional: true });
  const status = field(query.status, 'Status', 20, { optional: true });
```

#### After

```js
].join(',');

export async function readCatalogueDirectory(type, query) {
  queryFields(query, ['q', 'status', 'assignment', 'sort', 'page']);
  const directory = directories[type];
  const q = field(query.q, 'Search', 120, { optional: true });
  const status = field(query.status, 'Status', 20, { optional: true });
```

### `backend/src/catalogue.js`

#### Before (4,7)

```js
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { maxMovementQuantity, movementInput, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, requestFields } from './validation.js';
import { productBalances } from './stock-classification.js';
import { alertWritesAvailable, reconcileStockAlerts } from './stock-alerts.js';
import { absent, catalogueGeometryError, dimensionKeys as keys, dimensionLabels as labels, productFields, productForms as forms,
```

#### After

```js
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { maxMovementQuantity, movementInput, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, queryFields, requestFields } from './validation.js';
import { productBalances } from './stock-classification.js';
import { alertWritesAvailable, reconcileStockAlerts } from './stock-alerts.js';
import { absent, catalogueGeometryError, dimensionKeys as keys, dimensionLabels as labels, productFields, productForms as forms,
```

#### Before (37,7)

```js
  const category = validateField('categoryId', () => idField(input.categoryId, 'Category'));
  const location = absent(input.locationId) && previous && previous.default_location_id == null ? null :
    validateField('locationId', () => idField(input.locationId, 'Default storage location'));
  const form = typeof input.materialForm === 'string' ? input.materialForm.trim() : input.materialForm;
  if (!forms.some(entry => entry.id === form) && !(previous && form === (previous.material_form ?? ''))) {
    throw new HttpError(400, 'Select a supported material form.', 'materialForm');
  }
```

#### After

```js
  const category = validateField('categoryId', () => idField(input.categoryId, 'Category'));
  const location = absent(input.locationId) && previous && previous.default_location_id == null ? null :
    validateField('locationId', () => idField(input.locationId, 'Default storage location'));
  const form = typeof input.materialForm === 'string' ? input.materialForm.trim() :
    input.materialForm === null && previous?.material_form === null ? '' : input.materialForm;
  if (!forms.some(entry => entry.id === form) && !(previous && form === (previous.material_form ?? ''))) {
    throw new HttpError(400, 'Select a supported material form.', 'materialForm');
  }
```

#### Before (50,15)

```js
  const dimensions = Object.fromEntries(keys.map(key => {
    const value = Object.hasOwn(input, key) ? input[key] : previous?.[key];
    if (!absent(value) && !['number', 'string'].includes(typeof value)) throw new HttpError(400, labels[key] + ' must be numeric.', key);
    return [key, absent(value) ? null : String(value).trim()];
  }));
  const geometry = catalogueGeometryError(form, input.remnantTracking, grade, dimensions, previous);
  if (geometry) throw new HttpError(400, geometry[1], geometry[0]);
  const cost = absent(input.unitCost) ? null : String(input.unitCost).trim();
  const legacyCost = previous && sameDecimal(cost, previous.unit_cost);
  if ((cost != null && !['number', 'string'].includes(typeof input.unitCost)) ||
      (!legacyCost && (cost == null ? !previous || previous.unit_cost != null : !/^\d{1,12}(?:\.\d{1,2})?$/.test(cost)))) {
    throw new HttpError(400, 'Enter a non-negative unit cost with up to 12 whole digits and two decimal places.', 'unitCost');
  }
  const reorder = absent(input.reorderLevel) ? null : validateField('reorderLevel',
    () => integer(input.reorderLevel, 'Reorder level', { min: 0, max: maxId }));
```

#### After

```js
  const dimensions = Object.fromEntries(keys.map(key => {
    const value = Object.hasOwn(input, key) ? input[key] : previous?.[key];
    if (!absent(value) && !['number', 'string'].includes(typeof value)) throw new HttpError(400, labels[key] + ' must be numeric.', key);
    const measurement = absent(value) ? null : String(value).trim();
    if (measurement !== null && !/^\d{1,11}(?:\.\d{1,3})?$/.test(measurement)) {
      throw new HttpError(400, labels[key] + ' must have up to 11 whole digits and three decimal places.', key);
    }
    return [key, measurement];
  }));
  const geometry = catalogueGeometryError(form, input.remnantTracking, grade, dimensions, previous);
  if (geometry) throw new HttpError(400, geometry[1], geometry[0]);
  const costInput = input.unitCost;
  const invalidCost = () => new HttpError(400, 'Enter a non-negative unit cost with up to 12 whole digits and two decimal places.', 'unitCost');
  if (!absent(costInput) && !['number', 'string'].includes(typeof costInput)) throw invalidCost();
  const cost = absent(costInput) ? null : String(costInput).trim();
  const legacyCost = previous && (cost == null || /^\d{1,12}(?:\.\d{1,4})?$/.test(cost)) && sameDecimal(cost, previous.unit_cost);
  if (!legacyCost && (cost == null || !/^\d{1,12}(?:\.\d{1,2})?$/.test(cost))) {
    throw invalidCost();
  }
  const reorder = absent(input.reorderLevel) ? null : validateField('reorderLevel',
    () => integer(input.reorderLevel, 'Reorder level', { min: 0, max: maxId }));
```

#### Before (194,6)

```js
    });
  }
  router.get('/products', authenticate, async (req, res) => {
    const q = field(req.query.q, 'Search', 200, { optional: true });
    const category = req.query.category ? idField(req.query.category, 'Category') : null;
    const location = req.query.location ? idField(req.query.location, 'Storage location') : null;
```

#### After

```js
    });
  }
  router.get('/products', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'category', 'location', 'page', 'pageSize', 'active', 'status', 'sort']);
    const q = field(req.query.q, 'Search', 200, { optional: true });
    const category = req.query.category ? idField(req.query.category, 'Category') : null;
    const location = req.query.location ? idField(req.query.location, 'Storage location') : null;
```

#### Before (203,12)

```js
    if (![undefined, '', 'true', 'false'].includes(req.query.active) ||
        ![undefined, '', 'active', 'inactive'].includes(req.query.status)) throw new HttpError(400, 'Select a product status.');
    if (![undefined, '', 'sku', 'name'].includes(req.query.sort)) throw new HttpError(400, 'Select a product sort order.');
    const active = req.query.active === 'true' ? true : req.query.status === 'inactive' ? false : req.query.status === 'active' ? true : null;
    const sort = req.query.sort === 'name' ? 'p.name,p.sku,p.id' : 'p.sku,p.id';
    const from = `FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN locations l ON l.id=p.default_location_id
      WHERE (? IS NULL OR p.category_id=?) AND (? IS NULL OR p.default_location_id=?) AND (? IS NULL OR p.active=?)`;
    const args = [category, category, location, location, active, active];
    const words = q ? q.split(/\s+/).slice(0, 20) : [];
    const match = words.map(() => ` AND LOCATE(?, CONCAT_WS(' ',p.sku,p.name,c.name,l.name,p.machinery,p.material_grade,p.description,
      REPLACE(p.material_form,'_',' '), p.stock_unit, ${keys.map(key => 'p.' + key).join(',')}))>0`).join('');
    const params = [...args, ...words];
```

#### After

```js
    if (![undefined, '', 'true', 'false'].includes(req.query.active) ||
        ![undefined, '', 'active', 'inactive'].includes(req.query.status)) throw new HttpError(400, 'Select a product status.');
    if (![undefined, '', 'sku', 'name'].includes(req.query.sort)) throw new HttpError(400, 'Select a product sort order.');
    const activeFlag = req.query.active ? req.query.active === 'true' : null;
    const statusFlag = req.query.status ? req.query.status === 'active' : null;
    if (activeFlag !== null && statusFlag !== null && activeFlag !== statusFlag) {
      throw new HttpError(400, 'Select a single product status.');
    }
    const active = activeFlag ?? statusFlag;
    const sort = req.query.sort === 'name' ? 'p.name,p.sku,p.id' : 'p.sku,p.id';
    const from = `FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN locations l ON l.id=p.default_location_id
      WHERE (? IS NULL OR p.category_id=?) AND (? IS NULL OR p.default_location_id=?) AND (? IS NULL OR p.active=?)`;
    const args = [category, category, location, location, active, active];
    const words = q ? [...new Set(q.split(/\s+/))] : [];
    const match = words.map(() => ` AND LOCATE(?, CONCAT_WS(' ',p.sku,p.name,c.name,l.name,p.machinery,p.material_grade,p.description,
      REPLACE(p.material_form,'_',' '), p.stock_unit, ${keys.map(key => 'p.' + key).join(',')}))>0`).join('');
    const params = [...args, ...words];
```

### `backend/src/inventory-excel-router.js`

#### Before (5,8)

```js
import { db, transaction } from './db.js';
import { compareWorksheet, exportInventoryWorkbook, inventorySnapshot, sheetHeaders } from './inventory-sync.js';
import { maxWorkbookBytes, readInventoryWorkbook, workbookType, workbookTypes } from './inventory-workbook.js';
import { HttpError, field, integer, requestFields } from './validation.js';
import { reviewEligible, synchronizationScope as userScope, syncPostingAvailable, transitionSyncBatch } from './inventory-sync-posting.js';

const maxId = 4294967295;
const batchInsert = `INSERT INTO import_batches (digest,source_name,user_id,payload,kind) VALUES (?,?,?,?,'synchronization')`;
```

#### After

```js
import { db, transaction } from './db.js';
import { compareWorksheet, exportInventoryWorkbook, inventorySnapshot, sheetHeaders } from './inventory-sync.js';
import { maxWorkbookBytes, readInventoryWorkbook, workbookType, workbookTypes } from './inventory-workbook.js';
import { HttpError, field, integer, queryFields, requestFields } from './validation.js';
import { reviewEligible, synchronizationScope as userScope, syncPostingAvailable, transitionSyncBatch } from './inventory-sync-posting.js';
import { inventoryColumns } from '../../shared/inventory-workbook.js';

const maxId = 4294967295;
const batchInsert = `INSERT INTO import_batches (digest,source_name,user_id,payload,kind) VALUES (?,?,?,?,'synchronization')`;
```

#### Before (74,9)

```js
}

function parseMapping(value) {
  if (value == null) return undefined;
  if (typeof value !== 'string' || value.length > 4096) throw new HttpError(400, 'Invalid column mapping.');
  try { return JSON.parse(value); } catch { throw new HttpError(400, 'Invalid column mapping.'); }
}

export function inventoryExcelRouter() {
```

#### After

```js
}

function parseMapping(value) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 4096) throw new HttpError(400, 'Invalid column mapping.');
  let mapping;
  try { mapping = JSON.parse(value); } catch { throw new HttpError(400, 'Invalid column mapping.'); }
  requestFields(mapping, Object.keys(inventoryColumns));
  return mapping;
}

export function inventoryExcelRouter() {
```

#### Before (86,6)

```js
    res.attachment('javapro-inventory.xlsx').type(workbookType).send(workbook);
  });
  router.post('/inventory-excel/workbook', authenticate, admin, throttle, upload, async (req, res) => {
    const workbook = await readInventoryWorkbook(req.body);
    res.json({ format: workbook.format, sheets: workbook.sheets.map(sheet => ({
      name: sheet.name, rowCount: sheet.rowCount,
```

#### After

```js
    res.attachment('javapro-inventory.xlsx').type(workbookType).send(workbook);
  });
  router.post('/inventory-excel/workbook', authenticate, admin, throttle, upload, async (req, res) => {
    queryFields(req.query, []);
    const workbook = await readInventoryWorkbook(req.body);
    res.json({ format: workbook.format, sheets: workbook.sheets.map(sheet => ({
      name: sheet.name, rowCount: sheet.rowCount,
```

#### Before (95,17)

```js
    })) });
  });
  router.post('/inventory-excel/preview', authenticate, admin, throttle, upload, async (req, res) => {
    const { sheets } = await readInventoryWorkbook(req.body);
    const selected = field(req.query.sheet, 'Worksheet', 128);
    const sheet = sheets.find(row => row.name === selected);
    if (!sheet) throw new HttpError(400, 'Select a worksheet from the uploaded workbook.');
    const header = integer(req.query.header, 'Header row', { max: sheet.rowCount });
    const name = field(req.query.name, 'Workbook name', 255);
    const preview = compareWorksheet(sheet, header, parseMapping(req.query.mapping), await inventorySnapshot());
    const staged = await stagePreview(name, req.user.id, req.body, sheet.name, header, preview);
    res.json({ rows: preview.rows.map(publicRow), counts: preview.counts, ...staged });
  });
  router.get('/inventory-excel/batches', authenticate, admin, async (req, res) => {
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const search = field(req.query.q, 'Search', 120, { optional: true });
    const status = req.query.status ?? '';
```

#### After

```js
    })) });
  });
  router.post('/inventory-excel/preview', authenticate, admin, throttle, upload, async (req, res) => {
    queryFields(req.query, ['sheet', 'header', 'name', 'mapping']);
    const selected = field(req.query.sheet, 'Worksheet', 128);
    const name = field(req.query.name, 'Workbook name', 255);
    const mapping = parseMapping(req.query.mapping);
    const { sheets, format } = await readInventoryWorkbook(req.body);
    if (!name.toLowerCase().endsWith('.' + format)) throw new HttpError(400, 'The workbook name must match its .' + format + ' format.');
    const sheet = sheets.find(row => row.name === selected);
    if (!sheet) throw new HttpError(400, 'Select a worksheet from the uploaded workbook.');
    const header = integer(req.query.header, 'Header row', { max: sheet.rowCount });
    const preview = compareWorksheet(sheet, header, mapping, await inventorySnapshot());
    const staged = await stagePreview(name, req.user.id, req.body, sheet.name, header, preview);
    res.json({ rows: preview.rows.map(publicRow), counts: preview.counts, ...staged });
  });
  router.get('/inventory-excel/batches', authenticate, admin, async (req, res) => {
    queryFields(req.query, ['page', 'q', 'status']);
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const search = field(req.query.q, 'Search', 120, { optional: true });
    const status = req.query.status ?? '';
```

### `backend/src/inventory-read.js`

#### Before (1,7)

```js
import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { HttpError, integer } from './validation.js';
import { readUnifiedInventory } from './unified-inventory.js';
import { readDashboard } from './dashboard.js';
import { reportRouter } from './report-router.js';
```

#### After

```js
import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { HttpError, integer, queryFields } from './validation.js';
import { readUnifiedInventory } from './unified-inventory.js';
import { readDashboard } from './dashboard.js';
import { reportRouter } from './report-router.js';
```

#### Before (13,6)

```js
  router.get('/inventory', authenticate, async (req, res) => res.json(await readUnifiedInventory(req.query)));
  router.get('/dashboard', authenticate, async (_req, res) => res.json(await readDashboard()));
  router.get('/stock', authenticate, async (req, res) => {
    const location = req.query.location ? integer(req.query.location, 'Storage location', { max: 4294967295 }) : null;
    const [rows] = await db.execute(`SELECT b.product_id AS id,b.location_id,l.name AS location,p.sku,p.name,p.stock_unit,b.quantity
      FROM stock_balances b JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id
```

#### After

```js
  router.get('/inventory', authenticate, async (req, res) => res.json(await readUnifiedInventory(req.query)));
  router.get('/dashboard', authenticate, async (_req, res) => res.json(await readDashboard()));
  router.get('/stock', authenticate, async (req, res) => {
    queryFields(req.query, ['location']);
    const location = req.query.location ? integer(req.query.location, 'Storage location', { max: 4294967295 }) : null;
    const [rows] = await db.execute(`SELECT b.product_id AS id,b.location_id,l.name AS location,p.sku,p.name,p.stock_unit,b.quantity
      FROM stock_balances b JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id
```

#### Before (20,6)

```js
    res.json(rows);
  });
  router.get('/movements', authenticate, async (req, res) => {
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const productId = req.query.productId ? integer(req.query.productId, 'Product', { max: 4294967295 }) : null;
    const kind = req.query.kind ?? null;
```

#### After

```js
    res.json(rows);
  });
  router.get('/movements', authenticate, async (req, res) => {
    queryFields(req.query, ['page', 'productId', 'kind']);
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const productId = req.query.productId ? integer(req.query.productId, 'Product', { max: 4294967295 }) : null;
    const kind = req.query.kind ?? null;
```

### `backend/src/inventory-reports.js`

#### Before (1,5)

```js
import { withConnection } from './db.js';
import { HttpError, field, integer, requestFields } from './validation.js';
import { inventoryQuery, lifecycleQuery, movementQuery, reconciliationQuery, remnantQuery,
  returnQuery, synchronizationQuery } from './report-queries.js';
import { reportChoices, reportFilterLabels, reports, reportExportLimit, reportPrintLimit } from '../../shared/inventory-reports.js';
```

#### After

```js
import { withConnection } from './db.js';
import { HttpError, field, integer, queryFields } from './validation.js';
import { inventoryQuery, lifecycleQuery, movementQuery, reconciliationQuery, remnantQuery,
  returnQuery, synchronizationQuery } from './report-queries.js';
import { reportChoices, reportFilterLabels, reports, reportExportLimit, reportPrintLimit } from '../../shared/inventory-reports.js';
```

#### Before (20,8)

```js
const datePattern = /^(?:19\d{2}|[2-9]\d{3})-\d{2}-\d{2}$/;

export function validateDate(value, label) {
  const date = new Date(value + 'T00:00:00Z');
  if (!datePattern.test(value) || value >= '9999-01-01' || isNaN(date) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, label + ' must be a valid calendar date.');
  }
}
```

#### After

```js
const datePattern = /^(?:19\d{2}|[2-9]\d{3})-\d{2}-\d{2}$/;

export function validateDate(value, label) {
  const date = typeof value === 'string' && datePattern.test(value) ? new Date(value + 'T00:00:00Z') : null;
  if (!date || value >= '9999-01-01' || isNaN(date) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, label + ' must be a valid calendar date.');
  }
}
```

#### Before (29,7)

```js
export function validateReport(type, query, mode) {
  if (!Object.hasOwn(reports, type)) throw new HttpError(404, 'Report not found.');
  const configuration = reports[type];
  requestFields(query, [...configuration.filters, ...(!mode ? ['page'] : [])]);
  const filters = {};
  for (const key of configuration.filters) {
    const label = reportFilterLabels[key];
```

#### After

```js
export function validateReport(type, query, mode) {
  if (!Object.hasOwn(reports, type)) throw new HttpError(404, 'Report not found.');
  const configuration = reports[type];
  queryFields(query, [...configuration.filters, ...(!mode ? ['page'] : [])]);
  const filters = {};
  for (const key of configuration.filters) {
    const label = reportFilterLabels[key];
```

### `backend/src/material-returns.js`

#### Before (3,7)

```js
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { balanceVersion, lockStockProducts, maxMovementQuantity, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, recordId, requestFields } from './validation.js';
import { productUnits } from '../../shared/product-validation.js';
import { remnantGeometry } from '../../shared/remnant-geometry.js';
import { canCreateRemnant, createRemnant } from './remnants.js';
```

#### After

```js
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { balanceVersion, lockStockProducts, maxMovementQuantity, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, queryFields, recordId, requestFields } from './validation.js';
import { productUnits } from '../../shared/product-validation.js';
import { remnantGeometry } from '../../shared/remnant-geometry.js';
import { canCreateRemnant, createRemnant } from './remnants.js';
```

#### Before (224,6)

```js
export function materialReturnsRouter() {
  const router = Router();
  router.get('/material-returns/sources', authenticate, async (req, res) => {
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const page = asPage(req.query.page);
    const status = req.query.status ?? '';
```

#### After

```js
export function materialReturnsRouter() {
  const router = Router();
  router.get('/material-returns/sources', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'status', 'page']);
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const page = asPage(req.query.page);
    const status = req.query.status ?? '';
```

#### Before (256,6)

```js
      canPost, canCreateRemnant: canPost && await canCreateRemnant() });
  });
  router.get('/material-returns', authenticate, async (req, res) => {
    const page = asPage(req.query.page);
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const type = req.query.type ?? '';
```

#### After

```js
      canPost, canCreateRemnant: canPost && await canCreateRemnant() });
  });
  router.get('/material-returns', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'type', 'page']);
    const page = asPage(req.query.page);
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const type = req.query.type ?? '';
```

### `backend/src/movement-history.js`

#### Before (1,7)

```js
import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { field, HttpError, integer, recordId } from './validation.js';
import { utcBoundary, validateDate } from './inventory-reports.js';
import { postedReturnWhere } from './return-reads.js';
import { transactionTypes } from '../../shared/inventory-reports.js';
```

#### After

```js
import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { field, HttpError, integer, queryFields, recordId } from './validation.js';
import { utcBoundary, validateDate } from './inventory-reports.js';
import { postedReturnWhere } from './return-reads.js';
import { transactionTypes } from '../../shared/inventory-reports.js';
```

#### Before (94,6)

```js
    res.json(Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)])));
  });
  router.get('/movements/history', authenticate, async (req, res) => {
    const page = pageNumber(req.query.page);
    const { id, values, where } = movementFilters(req.query);
    const [rows] = await db.execute(`SELECT m.id,m.kind,${reference} AS reference,m.effective_at,${processor} AS processed_by,
```

#### After

```js
    res.json(Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)])));
  });
  router.get('/movements/history', authenticate, async (req, res) => {
    queryFields(req.query, ['page', 'productId', 'kind', 'q', 'user', 'from', 'to']);
    const page = pageNumber(req.query.page);
    const { id, values, where } = movementFilters(req.query);
    const [rows] = await db.execute(`SELECT m.id,m.kind,${reference} AS reference,m.effective_at,${processor} AS processed_by,
```

#### Before (103,6)

```js
    res.json({ movements: rows.slice(0, pageSize).map(row => ({ ...row, lineCount: Number(row.lineCount) })), hasNext: rows.length > pageSize });
  });
  router.get('/movements/:id/lines', authenticate, async (req, res) => {
    const id = recordId(req.params.id);
    const productId = product(req.query);
    const page = pageNumber(req.query.page);
```

#### After

```js
    res.json({ movements: rows.slice(0, pageSize).map(row => ({ ...row, lineCount: Number(row.lineCount) })), hasNext: rows.length > pageSize });
  });
  router.get('/movements/:id/lines', authenticate, async (req, res) => {
    queryFields(req.query, ['page', 'productId']);
    const id = recordId(req.params.id);
    const productId = product(req.query);
    const page = pageNumber(req.query.page);
```

### `backend/src/movements.js`

#### Before (8,6)

```js
// individual postings within the common positive range supported by both.
export const maxMovementQuantity = 2147483647;
const maxBalance = 4294967295;
const maxTrackedUnitsPerMovement = 10000;
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
```

#### After

```js
// individual postings within the common positive range supported by both.
export const maxMovementQuantity = 2147483647;
const maxBalance = 4294967295;
const maxBalanceVersion = 18446744073709551615n;
const maxTrackedUnitsPerMovement = 10000;
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
```

#### Before (20,7)

```js
  'Warehouse material disposal', 'Other inventory correction'];

export function balanceVersion(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new HttpError(400, 'Refresh the balances before reviewing this transaction.');
  }
  return BigInt(value).toString();
```

#### After

```js
  'Warehouse material disposal', 'Other inventory correction'];

export function balanceVersion(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value) || BigInt(value) > maxBalanceVersion) {
    throw new HttpError(400, 'Refresh the balances before reviewing this transaction.');
  }
  return BigInt(value).toString();
```

#### Before (73,9)

```js
}

export function openingDate(value) {
  const date = new Date(value + 'T00:00:00Z');
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ||
      date.getUTCFullYear() < 1000 || value > singaporeDate.format(new Date())) {
    throw new HttpError(400, 'Enter a valid opening date on or before today.');
  }
```

#### After

```js
}

export function openingDate(value) {
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T00:00:00Z') : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ||
      date.getUTCFullYear() < 1000 || value > singaporeDate.format(new Date())) {
    throw new HttpError(400, 'Enter a valid opening date on or before today.');
  }
```

#### Before (235,6)

```js
      (line.expectedVersion != null && versionBefore !== line.expectedVersion)) {
    throw new HttpError(409, 'Stock has changed since review. Refresh the balance and review the transaction again.');
  }
  const versionAfter = (BigInt(versionBefore) + 1n).toString();
  const hasMovementBefore = Boolean(balance.has_movement);
  if (kind === 'opening' && (balance.has_movement || before !== 0)) {
```

#### After

```js
      (line.expectedVersion != null && versionBefore !== line.expectedVersion)) {
    throw new HttpError(409, 'Stock has changed since review. Refresh the balance and review the transaction again.');
  }
  if (BigInt(versionBefore) === maxBalanceVersion) {
    throw new HttpError(409, 'The stock balance version limit has been reached. Contact the inventory administrator.');
  }
  const versionAfter = (BigInt(versionBefore) + 1n).toString();
  const hasMovementBefore = Boolean(balance.has_movement);
  if (kind === 'opening' && (balance.has_movement || before !== 0)) {
```

### `backend/src/remnant-lifecycle.js`

#### Before (4,7)

```js
import { db, transaction } from './db.js';
import { movementRequestId, writeMovement } from './movements.js';
import { canCreateRemnant, createRemnant, insertChildRemnant, remnantOrigins } from './remnants.js';
import { field, HttpError, integer, recordId, requestFields } from './validation.js';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { sameDecimal } from '../../shared/product-validation.js';
import { openRemnantIssue } from './return-reads.js';
```

#### After

```js
import { db, transaction } from './db.js';
import { movementRequestId, writeMovement } from './movements.js';
import { canCreateRemnant, createRemnant, insertChildRemnant, remnantOrigins } from './remnants.js';
import { field, HttpError, integer, queryFields, recordId, requestFields } from './validation.js';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { sameDecimal } from '../../shared/product-validation.js';
import { openRemnantIssue } from './return-reads.js';
```

#### Before (164,6)

```js
    res.json({ canManage: req.user.role === 'admin' && await canManageRemnantLifecycle() });
  });
  router.get('/remnant-issues', authenticate, async (req, res) => {
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [issues] = await db.execute(`SELECT e.id,r.id AS remnant_id,r.remnant_code AS code,m.transaction_code AS reference,
```

#### After

```js
    res.json({ canManage: req.user.role === 'admin' && await canManageRemnantLifecycle() });
  });
  router.get('/remnant-issues', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'page']);
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [issues] = await db.execute(`SELECT e.id,r.id AS remnant_id,r.remnant_code AS code,m.transaction_code AS reference,
```

### `backend/src/remnants.js`

#### Before (3,7)

```js
import { authenticate } from './auth.js';
import { db } from './db.js';
import { allocateReference } from './movements.js';
import { field, HttpError, integer, recordId } from './validation.js';

const insertRemnant = `INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,status)
  VALUES (?,?,?,?,'available')`;
```

#### After

```js
import { authenticate } from './auth.js';
import { db } from './db.js';
import { allocateReference } from './movements.js';
import { field, HttpError, integer, queryFields, recordId } from './validation.js';

const insertRemnant = `INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,status)
  VALUES (?,?,?,?,'available')`;
```

#### Before (69,6)

```js
    res.json(Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)])));
  });
  router.get('/remnants/activity', authenticate, async (req, res) => {
    const q = field(req.query.q, 'Search activity history', 120, { optional: true });
    const type = field(req.query.type, 'Activity type', 30, { optional: true });
    if (type && !eventTypes.includes(type)) throw new HttpError(400, 'Select a supported remnant activity type.');
```

#### After

```js
    res.json(Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)])));
  });
  router.get('/remnants/activity', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'type', 'page']);
    const q = field(req.query.q, 'Search activity history', 120, { optional: true });
    const type = field(req.query.type, 'Activity type', 30, { optional: true });
    if (type && !eventTypes.includes(type)) throw new HttpError(400, 'Select a supported remnant activity type.');
```

#### Before (83,6)

```js
    res.json({ events: rows.slice(0, 20), hasNext: rows.length > 20 });
  });
  router.get('/remnants', authenticate, async (req, res) => {
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const status = req.query.status ?? '';
    const order = req.query.sort ?? 'newest';
```

#### After

```js
    res.json({ events: rows.slice(0, 20), hasNext: rows.length > 20 });
  });
  router.get('/remnants', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'status', 'sort', 'location', 'page']);
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const status = req.query.status ?? '';
    const order = req.query.sort ?? 'newest';
```

### `backend/src/server.js`

#### Before (14,6)

```js
import { remnantsRouter } from './remnants.js';
import { remnantLifecycleRouter } from './remnant-lifecycle.js';
import { inventoryExcelRouter } from './inventory-excel-router.js';
import { configureStockAlerts } from './stock-alerts.js';
import { stockAlertRouter } from './stock-alert-router.js';
import { baselineSigningKey } from './baseline-key.js';
```

#### After

```js
import { remnantsRouter } from './remnants.js';
import { remnantLifecycleRouter } from './remnant-lifecycle.js';
import { inventoryExcelRouter } from './inventory-excel-router.js';
import { workbookTypes } from './inventory-workbook.js';
import { configureStockAlerts } from './stock-alerts.js';
import { stockAlertRouter } from './stock-alert-router.js';
import { baselineSigningKey } from './baseline-key.js';
```

#### Before (37,6)

```js
  }
  next();
});
api.use(express.json({ limit: '128kb', strict: true }));
if (process.env.DB_NAME !== consolidatedDatabase) throw new Error('Set DB_NAME=javapro_inventory to start the application.');
if (process.env.NODE_ENV === 'production' || process.env.DB_ENV === 'production') baselineSigningKey();
```

#### After

```js
  }
  next();
});
api.use((req, _res, next) => {
  const hasBody = Number(req.get('Content-Length')) > 0 || req.get('Transfer-Encoding') !== undefined;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && hasBody) {
    const workbook = req.method === 'POST' && /^\/inventory-excel\/(workbook|preview)\/?$/i.test(req.path);
    if (!req.is(workbook ? workbookTypes : 'application/json')) {
      throw new HttpError(415, workbook ? 'Upload a supported Excel workbook.' : 'Send request data as application/json.');
    }
  }
  next();
});
api.use(express.json({ limit: '128kb', strict: true }));
if (process.env.DB_NAME !== consolidatedDatabase) throw new Error('Set DB_NAME=javapro_inventory to start the application.');
if (process.env.NODE_ENV === 'production' || process.env.DB_ENV === 'production') baselineSigningKey();
```

#### Before (104,6)

```js
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json(err.field === 'sku'
    ? { error: 'That SKU already exists.', field: 'sku' } : { error: 'That record already exists.' });
  if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'A selected record does not exist.' });
  const issue = databaseIssue(err);
  if (issue) {
    console.error('Database:', issue);
```

#### After

```js
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json(err.field === 'sku'
    ? { error: 'That SKU already exists.', field: 'sku' } : { error: 'That record already exists.' });
  if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'A selected record does not exist.' });
  if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(err.code)) {
    return res.status(409).json({ error: 'The database record is busy. Refresh and retry the request.' });
  }
  const issue = databaseIssue(err);
  if (issue) {
    console.error('Database:', issue);
```

### `backend/src/stock-alert-router.js`

#### Before (1,7)

```js
import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { HttpError, integer, recordId, requestFields } from './validation.js';
import { alertWritesAvailable, markAlertRead, markAllAlertsRead, reconcileStockAlerts, stockAlertClassification } from './stock-alerts.js';

const episodeColumns = `a.id,a.product_id,a.alert_type,a.revision,a.opened_at,a.last_changed_at,a.resolved_at,p.sku,p.name,
```

#### After

```js
import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { HttpError, integer, queryFields, recordId, requestFields } from './validation.js';
import { alertWritesAvailable, markAlertRead, markAllAlertsRead, reconcileStockAlerts, stockAlertClassification } from './stock-alerts.js';

const episodeColumns = `a.id,a.product_id,a.alert_type,a.revision,a.opened_at,a.last_changed_at,a.resolved_at,p.sku,p.name,
```

#### Before (25,6)

```js
    res.json({ active: Number(row.active), resolved: Number(row.resolved), unread: Number(row.unread) });
  });
  router.get('/stock-alerts', authenticate, async (req, res) => {
    const filter = req.query.status ?? '';
    if (!['', 'active', 'resolved'].includes(filter)) throw new HttpError(400, 'Select a valid notification status.');
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
```

#### After

```js
    res.json({ active: Number(row.active), resolved: Number(row.resolved), unread: Number(row.unread) });
  });
  router.get('/stock-alerts', authenticate, async (req, res) => {
    queryFields(req.query, ['status', 'page']);
    const filter = req.query.status ?? '';
    if (!['', 'active', 'resolved'].includes(filter)) throw new HttpError(400, 'Select a valid notification status.');
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
```

### `backend/src/unified-inventory.js`

#### Before (1,5)

```js
import { db } from './db.js';
import { field, HttpError, integer } from './validation.js';
import { productBalances, productStockStatus } from './stock-classification.js';

const pageSize = 25;
```

#### After

```js
import { db } from './db.js';
import { field, HttpError, integer, queryFields } from './validation.js';
import { productBalances, productStockStatus } from './stock-classification.js';

const pageSize = 25;
```

#### Before (11,6)

```js
};

export async function readUnifiedInventory(query, reader = db) {
  const search = field(query.q, 'Search', 200, { optional: true });
  const page = integer(query.page ?? 1, 'Page', { max: 100000 });
  const category = query.category ? integer(query.category, 'Category', { max: 4294967295 }) : null;
```

#### After

```js
};

export async function readUnifiedInventory(query, reader = db) {
  queryFields(query, ['q', 'page', 'category', 'productId', 'location', 'stockStatus', 'status', 'sort']);
  const search = field(query.q, 'Search', 200, { optional: true });
  const page = integer(query.page ?? 1, 'Page', { max: 100000 });
  const category = query.category ? integer(query.category, 'Category', { max: 4294967295 }) : null;
```

#### Before (21,7)

```js
  if (stockStatus && !stockStatuses.includes(stockStatus)) throw new HttpError(400, 'Select a stock status.');
  if (productStatus && !['active', 'inactive'].includes(productStatus)) throw new HttpError(400, 'Select a product status.');
  const active = productStatus ? Number(productStatus === 'active') : null;
  const sort = typeof query.sort === 'string' && Object.hasOwn(sorts, query.sort) ? sorts[query.sort] : sorts.sku;

  const [rows] = await reader.execute(`WITH balances AS (
    ${productBalances}
```

#### After

```js
  if (stockStatus && !stockStatuses.includes(stockStatus)) throw new HttpError(400, 'Select a stock status.');
  if (productStatus && !['active', 'inactive'].includes(productStatus)) throw new HttpError(400, 'Select a product status.');
  const active = productStatus ? Number(productStatus === 'active') : null;
  const order = query.sort || 'sku';
  if (!Object.hasOwn(sorts, order)) throw new HttpError(400, 'Select a supported sort order.');
  const sort = sorts[order];

  const [rows] = await reader.execute(`WITH balances AS (
    ${productBalances}
```

### `backend/src/validation.js`

#### Before (8,7)

```js

export function field(value, name, max, { optional = false } = {}) {
  if (value == null && optional) return '';
  if (typeof value !== 'string') throw new HttpError(400, name + ' must be text.');
  const result = value.trim();
  if ((!optional && !result) || result.length > max) {
    throw new HttpError(400, name + ' must contain ' + (optional ? 'at most ' : '1 to ') + max + ' characters.');
```

#### After

```js

export function field(value, name, max, { optional = false } = {}) {
  if (value == null && optional) return '';
  if (typeof value !== 'string' || !value.isWellFormed()) throw new HttpError(400, name + ' must be valid text.');
  const result = value.trim();
  if ((!optional && !result) || result.length > max) {
    throw new HttpError(400, name + ' must contain ' + (optional ? 'at most ' : '1 to ') + max + ' characters.');
```

#### Before (17,9)

```js
}

export function integer(value, name, { min = 1, max = 2147483647 } = {}) {
  const number = Number(value);
  if (!['string', 'number'].includes(typeof value) || !/^-?\d+$/.test(String(value).trim()) ||
      !Number.isSafeInteger(number) || number < min || number > max) {
    throw new HttpError(400, name + ' must be a whole number between ' + min + ' and ' + max + '.');
  }
  return number;
```

#### After

```js
}

export function integer(value, name, { min = 1, max = 2147483647 } = {}) {
  const number = typeof value === 'number' ? value :
    typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw new HttpError(400, name + ' must be a whole number between ' + min + ' and ' + max + '.');
  }
  return number;
```

#### Before (30,6)

```js
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new HttpError(400, 'The request contains an unsupported field.');
}

export function recordId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new HttpError(400, 'Select a valid transaction, issue line, or material record.');
```

#### After

```js
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new HttpError(400, 'The request contains an unsupported field.');
}

export function queryFields(query, allowed) {
  for (const [key, value] of Object.entries(query)) {
    if (!allowed.includes(key)) throw new HttpError(400, 'The request contains an unsupported filter.');
    if (typeof value !== 'string') throw new HttpError(400, 'Supply each filter only once.');
  }
}

export function recordId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new HttpError(400, 'Select a valid transaction, issue line, or material record.');
```

#### Before (44,7)

```js
}

export function password(value, creating = false) {
  if (typeof value !== 'string' || value.length > 128 || value.length < (creating ? 12 : 1)) {
    throw new HttpError(400, creating ? 'Use a password with 12 to 128 characters.' : 'Enter your password.');
  }
  return value;
```

#### After

```js
}

export function password(value, creating = false) {
  if (typeof value !== 'string' || !value.isWellFormed() || value.length > 128 || value.length < (creating ? 12 : 1)) {
    throw new HttpError(400, creating ? 'Use a password with 12 to 128 characters.' : 'Enter your password.');
  }
  return value;
```

### `backend/test/product-stock.mysql.test.js`

#### Before (1031,6)

```js
      const inactive = await read('/products?category=' + category + '&location=' + racks[1] + '&status=inactive&pageSize=50');
      assert.equal(inactive.pageSize, 50);
      assert.deepEqual(inactive.products.map(row => row.id), [id]);
      assert.equal((await fetch(origin + '/products?pageSize=99', { headers: { Cookie: staff } })).status, 400);
    });
  });
```

#### After

```js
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
```

### `frontend/src/catalogue.jsx`

#### Before (98,7)

```jsx
  const status = params.get('status') || '';
  const sort = params.get('sort') === 'name' ? 'name' : 'sku';
  const lookups = useData('/lookups');
  const state = useData('/products?' + new URLSearchParams({ q, category, sort, page, active: Boolean(search), location: storage, status }));
  const consolidated = Boolean(lookups.data?.catalogue);

  function filter(key, value) {
```

#### After

```jsx
  const status = params.get('status') || '';
  const sort = params.get('sort') === 'name' ? 'name' : 'sku';
  const lookups = useData('/lookups');
  const state = useData('/products?' + new URLSearchParams({ q, category, sort, page, active: true, location: storage }));
  const consolidated = Boolean(lookups.data?.catalogue);

  function filter(key, value) {
```

### `frontend/test/workspace.spec.js`

#### Before (1,6)

```js
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import axe from 'axe-core';

test.skip(!process.env.INVENTORY_TEST_URL || !process.env.ADMIN_PASSWORD, 'Requires a disposable inventory instance.');

```

#### After

```js
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import axe from 'axe-core';
import ExcelJS from 'exceljs';

test.skip(!process.env.INVENTORY_TEST_URL || !process.env.ADMIN_PASSWORD, 'Requires a disposable inventory instance.');

```

#### Before (84,3)

```js
  const { summary } = await inventory.json();
  expect((await report.json()).total).toBe(summary.registered);
});
```

#### After

```js
  const { summary } = await inventory.json();
  expect((await report.json()).total).toBe(summary.registered);
});

test('the production API rejects malformed payloads with safe validation responses', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Direct HTTP validation does not depend on the viewport.');
  expect((await page.request.get('/api/products?bad=1')).status()).toBe(401);
  await signIn(page);
  const invalidQueries = [
    '/products?active=true&status=inactive', '/categories/directory?sort=none',
    '/inventory?sort=unsupported', '/stock?location=1&location=2',
    '/movements/history?from=2025-02-29', '/movements/1/lines?extra=1',
    '/material-returns/sources?status=unknown', '/material-returns?type=full&type=remnant',
    '/remnants?location[]=1', '/remnant-issues?page=0',
    '/stock-alerts?status=bad', '/reports/inventory/data?page=100001',
    '/inventory-excel/batches?unknown=1',
  ];
  for (const path of invalidQueries) {
    const response = await page.request.get('/api' + path);
    expect(response.status(), path).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String) });
  }
  const inappropriate = await page.request.post('/api/inventory-excel/workbook', {
    headers: { 'Content-Type': 'text/plain' }, data: 'not a workbook',
  });
  expect(inappropriate.status()).toBe(415);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Fixture');
  sheet.addRows([['SKU'], ['TEST']]);
  const payload = Buffer.from(await workbook.xlsx.writeBuffer());
  const preview = '/api/inventory-excel/preview?sheet=Fixture&header=1&name=fixture.xlsx';
  for (const path of [preview + '&mapping=null', preview + '&mapping=%7B%22other%22%3A1%7D',
    preview.replace('.xlsx', '.xlsm'), preview + '&header=2']) {
    const response = await page.request.post(path, { data: payload, headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    } });
    expect(response.status(), path).toBe(400);
  }
  const malformed = await page.request.post('/api/users', {
    headers: { 'Content-Type': 'application/json' }, data: '{',
  });
  expect(malformed.status()).toBe(400);
  expect(await malformed.json()).toEqual({ error: 'Invalid request data.' });
  for (const data of [{ role: 'owner' }, { role: 'staff', username: {}, password: 'Invalid type' }, { active: true }]) {
    expect((await page.request.post('/api/users', { data })).status()).toBe(400);
  }
  expect((await page.request.delete('/api/session', { data: { active: false } })).status()).toBe(400);
  expect((await page.request.get('/api/session')).status()).toBe(200);
  const session = await page.request.get('/api/session');
  expect(Object.keys(await session.json()).sort()).toEqual(['id', 'name', 'profileImage', 'role', 'stockAlerts', 'username']);
});
```
