# JAVAPRO Stage 4.9.2 frontend validation report

## Changes

- Product forms validate required values, field lengths, dimensions, stock units, costs, reorder levels, and opening quantities. Duplicate SKUs show the API conflict. Editing preserves exact stored legacy form values, optional NULL specifications, dimensions, and unsaved product edits during separate inventory transactions.
- Opening Stock, Stock In, and Stock Out check eligibility and available stock through the existing product API before review. Transfers and adjustments validate locations, quantities, and reasons before confirmation. The write API remains authoritative for concurrency and idempotency.
- Material Returns and remnant actions show field errors, retain per-piece drafts, and continue using existing eligibility, geometry, confirmation, and lifecycle rules.
- Excel checks upload and mapping inputs before requests and preserves signed baseline and approval controls. Reports validate date ranges and filters before fetching and guard output actions while busy.
- Authentication and account forms validate fields without silently clipping pasted input. Confirmation dialogs, loading indicators, and error feedback remain in the existing interfaces.

## Verification

| Check | Result |
| --- | --- |
| Backend default suite | 43 passed, 2 opt-in tests skipped |
| Frontend unit tests | 20 passed |
| Playwright with disposable MySQL and isolated API fixtures as applicable | 71 passed across desktop, tablet, and mobile. 10 skipped by existing viewport rules |
| Disposable MySQL integration | 10 passed, including the isolated integration test skipped by the default backend suite |
| Lint, production build, and diff whitespace check | Passed |
| Live MySQL schema check | All 21 table definitions verified |

The older end-to-end MySQL test requires a dedicated legacy HTTP harness and remained skipped. The retired prototype browser spec is excluded by the existing Playwright configuration. Browser tests with intercepted API calls verify frontend behavior. The signed-in workspace also ran against a disposable database. Live MySQL checks were read-only.

Live MySQL read-only checks matched all 21 table fingerprints before and after verification. All 366 product records passed compatibility round-trip checks using their stored metadata. The verified totals were 366 distinct SKUs, 362 categorized products, 362 default storage assignments, 361 Other forms, one Round Bar, four NULL forms, 212 diameter values, 106 length values, 27 width values, 26 thickness values, 348 initialized balances, 18 uninitialized products, 12,632 available pieces, and 367 product audit records.

## Commands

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

The following browser command starts a disposable MySQL server and a local application instance with temporary credentials, then runs the Playwright desktop, tablet, and mobile projects.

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

The following PowerShell block performs the live catalogue validation. The configured application account supplies the existing database connection privately.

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

Live table fingerprints were captured before and after verification using the following read-only check. Supply distinct output paths for the two runs.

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
'@ | node --input-type=module - "$env:TEMP/javapro-stage492-live-tables.json"
```

## Modified paths

- `backend/src/catalogue.js`
- `backend/test/catalogue.test.js`
- `frontend/src/App.jsx`
- `frontend/src/InventoryExcel.jsx`
- `frontend/src/MaterialReturns.jsx`
- `frontend/src/ProductTransactions.jsx`
- `frontend/src/RemnantActions.jsx`
- `frontend/src/Reports.jsx`
- `frontend/src/catalogue.jsx`
- `frontend/src/operations.jsx`
- `frontend/src/posting.jsx`
- `frontend/test/account.spec.js`
- `shared/product-validation.js`
- `frontend/src/form-validation.jsx`
- `frontend/test/frontend-validation.spec.js`
- `docs/stage-4-9-2-frontend-validation-report.md`

## Exact before and after code

### `backend/src/catalogue.js`

#### Before (7,7)

```js
import { field, HttpError, integer, requestFields } from './validation.js';
import { productBalances } from './stock-classification.js';
import { alertWritesAvailable, reconcileStockAlerts } from './stock-alerts.js';
import { absent, dimensionKeys as keys, dimensionLabels as labels, geometryError, productFields, productForms as forms,
  productLimits, productUnits as units, sameDecimal } from '../../shared/product-validation.js';

const maxId = 4294967295;
```

#### After

```js
import { field, HttpError, integer, requestFields } from './validation.js';
import { productBalances } from './stock-classification.js';
import { alertWritesAvailable, reconcileStockAlerts } from './stock-alerts.js';
import { absent, catalogueGeometryError, dimensionKeys as keys, dimensionLabels as labels, productFields, productForms as forms,
  productLimits, productUnits as units, sameDecimal } from '../../shared/product-validation.js';

const maxId = 4294967295;
```

#### Before (52,7)

```js
    if (!absent(value) && !['number', 'string'].includes(typeof value)) throw new HttpError(400, labels[key] + ' must be numeric.', key);
    return [key, absent(value) ? null : String(value).trim()];
  }));
  const geometry = geometryError(form, input.remnantTracking, grade, dimensions, previous);
  if (geometry) throw new HttpError(400, geometry[1], geometry[0]);
  const cost = absent(input.unitCost) ? null : String(input.unitCost).trim();
  const legacyCost = previous && sameDecimal(cost, previous.unit_cost);
```

#### After

```js
    if (!absent(value) && !['number', 'string'].includes(typeof value)) throw new HttpError(400, labels[key] + ' must be numeric.', key);
    return [key, absent(value) ? null : String(value).trim()];
  }));
  const geometry = catalogueGeometryError(form, input.remnantTracking, grade, dimensions, previous);
  if (geometry) throw new HttpError(400, geometry[1], geometry[0]);
  const cost = absent(input.unitCost) ? null : String(input.unitCost).trim();
  const legacyCost = previous && sameDecimal(cost, previous.unit_cost);
```

### `backend/test/catalogue.test.js`

#### Before (72,6)

```js
  assert.throws(() => catalogueProductInput({ ...pipe, materialForm: 'rectangular_tube', height_mm: '10' }), { field: 'wall_thickness_mm' });
});

test('catalogue routes enforce administrator writes and keep product status changes out of the ledger', async t => {
  let role = 'staff';
  let posted = false;
```

#### After

```js
  assert.throws(() => catalogueProductInput({ ...pipe, materialForm: 'rectangular_tube', height_mm: '10' }), { field: 'wall_thickness_mm' });
});

test('recorded Other and Round Bar forms validate changed dimensions without rewriting the form', () => {
  for (const form of ['Other', 'Round Bar']) {
    const stored = { material_form: form, category_id: 1, default_location_id: 2,
      stock_unit: 'pieces', remnant_tracking_enabled: 0, diameter_mm: '20.000', unit_cost: null };
    const body = { sku: 'RECORDED', name: 'Recorded material', categoryId: '1', locationId: '2', active: true,
      materialForm: form, remnantTracking: false, stockUnit: 'pieces', diameter_mm: '22.125', unitCost: '' };
    const update = catalogueProductInput(body, stored);
    assert.equal(update.values[5], form);
    assert.equal(update.values[12], '22.125');
    assert.equal(update.specificationChanged, true);
    assert.throws(() => catalogueProductInput({ ...body, diameter_mm: '0' }, stored), { field: 'diameter_mm' });
    assert.throws(() => catalogueProductInput({ ...body, remnantTracking: true }, stored), { field: 'materialForm' });
    if (form === 'Round Bar') assert.throws(() => catalogueProductInput({ ...body, width_mm: '5' }, stored), { field: 'width_mm' });
  }
});

test('catalogue routes enforce administrator writes and keep product status changes out of the ledger', async t => {
  let role = 'staff';
  let posted = false;
```

### `frontend/src/App.jsx`

#### Before (11,6)

```jsx
import { Settings, Users } from './operations.jsx';
import { AccountProfile } from './AccountProfile.jsx';
import { Customers, LookupDirectory } from './CatalogueDirectories.jsx';
import { MaterialReturns } from './MaterialReturns.jsx';
import { RemnantDetails, RemnantInventory } from './RemnantInventory.jsx';
import { Posting } from './posting.jsx';
```

#### After

```jsx
import { Settings, Users } from './operations.jsx';
import { AccountProfile } from './AccountProfile.jsx';
import { Customers, LookupDirectory } from './CatalogueDirectories.jsx';
import { passwordError, useFieldValidation, usernameError } from './form-validation.jsx';
import { MaterialReturns } from './MaterialReturns.jsx';
import { RemnantDetails, RemnantInventory } from './RemnantInventory.jsx';
import { Posting } from './posting.jsx';
```

#### Before (65,21)

```jsx
function Login({ onLogin }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try { onLogin(await api('/session', { method: 'POST', body })); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <main className="login"><div className="login-card">
    <div className="login-brand"><Brand /></div>
    <h1>Sign in</h1><Notice error={error} />
    <form onSubmit={submit} className="stack">
      <label>Username<input name="username" required autoComplete="username" maxLength="80" /></label>
      <label>Password<input name="password" type="password" required autoComplete="current-password" maxLength="128" /></label>
      <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  </div></main>;
```

#### After

```jsx
function Login({ onLogin }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const validation = useFieldValidation();
  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    validation.clear();
    const nameError = usernameError(body.username);
    if (nameError) return validation.invalid('username', nameError);
    const secretError = passwordError(body.password);
    if (secretError) return validation.invalid('password', secretError);
    pending.current = true;
    setBusy(true);
    try { onLogin(await api('/session', { method: 'POST', body })); }
    catch (failure) { setError(failure.message); }
    finally { pending.current = false; setBusy(false); }
  }
  return <main className="login"><div className="login-card">
    <div className="login-brand"><Brand /></div>
    <h1>Sign in</h1><Notice error={error} />
    <form ref={validation.form} onSubmit={submit} onChange={validation.clearField} noValidate className="stack">
      <label>Username<input {...validation.input('username')} required autoComplete="username" />{validation.message('username')}</label>
      <label>Password<input {...validation.input('password')} type="password" required autoComplete="current-password" />
        {validation.message('password')}</label>
      <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  </div></main>;
```

### `frontend/src/InventoryExcel.jsx`

#### Before (2,6)

```jsx
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, Table, displayDate, useConfirmation } from './ui.jsx';
import { inventoryColumns, previewLabels, suggestMapping } from '../../shared/inventory-workbook.js';

const base = '/inventory-excel';
const pageSize = 25;
```

#### After

```jsx
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, Table, displayDate, useConfirmation } from './ui.jsx';
import { inventoryColumns, previewLabels, suggestMapping } from '../../shared/inventory-workbook.js';
import { textError, useFieldValidation } from './form-validation.jsx';

const base = '/inventory-excel';
const pageSize = 25;
```

#### Before (58,8)

```jsx
  function inspect(event) {
    event.preventDefault();
    if (!file) return;
    if (!/\.(xlsx|xlsm)$/i.test(file.name) || file.size > 4 * 1024 * 1024) {
      setError('Choose an .xlsx or .xlsm workbook up to 4 MiB.');
      return;
    }
    request(async () => {
```

#### After

```jsx
  function inspect(event) {
    event.preventDefault();
    if (!file) return;
    if (!/\.(xlsx|xlsm)$/i.test(file.name) || file.size === 0 || file.size > 4 * 1024 * 1024) {
      setError('Choose a nonempty .xlsx or .xlsm workbook up to 4 MiB.');
      return;
    }
    request(async () => {
```

#### Before (70,10)

```jsx
  }
  function compare(event) {
    event.preventDefault();
    if (!mapping.productId && !mapping.sku) {
      setError('Map JAVAPRO Product ID or SKU before previewing.');
      return;
    }
    request(async () => {
      const params = new URLSearchParams({ sheet: sheetName, header, name: file.name, mapping: JSON.stringify(mapping) });
      const data = await api(base + '/preview?' + params, { method: 'POST', body: file, headers: { 'Content-Type': workbookMime } });
```

#### After

```jsx
  }
  function compare(event) {
    event.preventDefault();
    if (!file || !sheet || !columns.length) {
      setError('Select a worksheet and a header row before previewing.');
      return;
    }
    if (!mapping.productId && !mapping.sku) {
      setError('Map JAVAPRO Product ID or SKU before previewing.');
      return;
    }
    const selected = Object.values(mapping);
    if (new Set(selected).size !== selected.length || selected.some(column => !columns.some(cell => cell.column === column))) {
      setError('Map each field to a different named worksheet column.');
      return;
    }
    request(async () => {
      const params = new URLSearchParams({ sheet: sheetName, header, name: file.name, mapping: JSON.stringify(mapping) });
      const data = await api(base + '/preview?' + params, { method: 'POST', body: file, headers: { 'Content-Type': workbookMime } });
```

#### Before (161,7)

```jsx
  const confirmation = useConfirmation();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  function review(action, data) {
    const labels = { approve: 'Approve Batch', reject: 'Reject Batch', post: 'Post Synchronization' };
    const messages = {
      approve: 'Approve the saved proposal after checking it against current inventory.',
```

#### After

```jsx
  const confirmation = useConfirmation();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const validation = useFieldValidation();
  function review(action, data) {
    if (!data.canManage || (action === 'post' ? data.status !== 'approved' :
      action === 'approve' ? data.status !== 'previewed' : !['previewed', 'approved'].includes(data.status))) return;
    if (action !== 'reject' && !data.eligible) return;
    if (action === 'reject') {
      const error = textError(reason, 'Rejection reason', 500, true);
      if (error) return validation.invalid('reason', error);
    }
    const labels = { approve: 'Approve Batch', reject: 'Reject Batch', post: 'Post Synchronization' };
    const messages = {
      approve: 'Approve the saved proposal after checking it against current inventory.',
```

#### Before (207,9)

```jsx
            {data.status === 'approved' && <button type="button" className="primary" disabled={!data.eligible || confirmation.busy}
              onClick={() => review('post', data)}>Post Synchronization</button>}
          </div>
          <form className="inline-form" onSubmit={event => { event.preventDefault(); if (reason.trim()) review('reject', data); }}>
            <label>Rejection reason<input required value={reason} maxLength={500} onChange={event => setReason(event.target.value)} /></label>
            <button type="submit" disabled={!reason.trim() || confirmation.busy}>Reject Batch</button>
          </form>
        </> : <Notice message="Approval and posting await database permissions." />)}
      </section>}
```

#### After

```jsx
            {data.status === 'approved' && <button type="button" className="primary" disabled={!data.eligible || confirmation.busy}
              onClick={() => review('post', data)}>Post Synchronization</button>}
          </div>
          <form className="inline-form" ref={validation.form} noValidate onChange={validation.clearField}
            onSubmit={event => { event.preventDefault(); review('reject', data); }}>
            <label>Rejection reason<input {...validation.input('reason')} aria-label="Rejection reason" required value={reason}
              onChange={event => setReason(event.target.value)} />{validation.message('reason')}</label>
            <button type="submit" disabled={confirmation.busy}>Reject Batch</button>
          </form>
        </> : <Notice message="Approval and posting await database permissions." />)}
      </section>}
```

### `frontend/src/MaterialReturns.jsx`

#### Before (8,9)

```jsx
import { IssuedRemnantReturns } from './RemnantActions.jsx';
import { InventorySummary } from './InventorySummary.jsx';
import './material-returns.css';

const sourcePath = '/material-returns/sources';
const emptyBalance = { quantity: 0, version: '0' };
const text = value => value || 'Not provided';
const status = value => value.replaceAll('_', ' ');

```

#### After

```jsx
import { IssuedRemnantReturns } from './RemnantActions.jsx';
import { InventorySummary } from './InventorySummary.jsx';
import './material-returns.css';
import { textError, useFieldValidation, wholeNumber } from './form-validation.jsx';

const sourcePath = '/material-returns/sources';
const emptyBalance = { quantity: 0, version: '0' };
const blankMeasurements = { length_mm: '', width_mm: '' };
const text = value => value || 'Not provided';
const status = value => value.replaceAll('_', ' ');

```

#### Before (194,7)

```jsx
  const [result, setResult] = useState(null);
  const [method, setMethod] = useState('full');
  const [pieceId, setPieceId] = useState('');
  const [measurements, setMeasurements] = useState({ length_mm: '', width_mm: '' });
  const retry = useRef(null);
  const confirmation = useConfirmation();
  const locations = lookups.data?.locations.filter(location => location.active) || [];
```

#### After

```jsx
  const [result, setResult] = useState(null);
  const [method, setMethod] = useState('full');
  const [pieceId, setPieceId] = useState('');
  const [pieceMeasurements, setPieceMeasurements] = useState({});
  const measurements = pieceMeasurements[pieceId] ?? blankMeasurements;
  const validation = useFieldValidation();
  const retry = useRef(null);
  const confirmation = useConfirmation();
  const locations = lookups.data?.locations.filter(location => location.active) || [];
```

#### Before (213,7)

```jsx
      setRemarks('');
      setPieceId('');
      setMethod('full');
      setMeasurements({ length_mm: '', width_mm: '' });
      retry.current = null;
      state.retry();
      onPosted();
```

#### After

```jsx
      setRemarks('');
      setPieceId('');
      setMethod('full');
      setPieceMeasurements({});
      retry.current = null;
      state.retry();
      onPosted();
```

#### Before (223,9)

```jsx
  function review(event, data) {
    event.preventDefault();
    setError('');
    if (!canPost) return;
    const location = locations.find(item => String(item.id) === destination);
    if (!location || !reason.trim()) return setError('Select a destination and enter a return reason.');
    const details = { destinationId: location.id, reason: reason.trim(), remarks: remarks.trim() };
    if (method === 'partial') {
      if (!canCreate) return;
```

#### After

```jsx
  function review(event, data) {
    event.preventDefault();
    setError('');
    validation.clear();
    if (!canPost) return;
    const location = locations.find(item => String(item.id) === destination);
    if (!location) return validation.invalid('destination', 'Select an active destination storage location.');
    const reasonError = textError(reason, 'Return reason', 500, true);
    if (reasonError) return validation.invalid('reason', reasonError);
    const remarksError = textError(remarks, 'Remarks', 500);
    if (remarksError) return validation.invalid('remarks', remarksError);
    const details = { destinationId: location.id, reason: reason.trim(), remarks: remarks.trim() };
    if (method === 'partial') {
      if (!canCreate) return;
```

#### Before (245,19)

```jsx
    }
    const lines = [];
    const summary = new Map();
    const unusable = method === 'unusable';
    let pieceCount = 0;
    for (const line of data.lines) {
      const selected = pieces[line.id] ?? [];
      const count = bulk[line.id]?.trim() || '';
      if (!selected.length && !count) continue;
      if (!line.eligible || (line.tracked && selected.some(id => !line.pieces.some(piece => piece.id === id && piece.status === 'issued')))) {
        return setError('A selected line or piece is no longer eligible. Refresh and review the return.');
      }
      const quantity = line.tracked ? selected.length : Number(count);
      if ((!line.tracked && !/^\d+$/.test(count)) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > line.remaining || quantity > 2147483647) {
        return setError('Enter a positive whole quantity within the remaining allowance for ' + line.sku + '.');
      }
      pieceCount += selected.length;
      const balance = data.balances.find(row => row.product_id === line.product_id && row.location_id === location.id) || emptyBalance;
      const item = summary.get(line.product_id) || { key: line.product_id, sku: line.sku, name: line.name, unit: line.stock_unit,
```

#### After

```jsx
    }
    const lines = [];
    const summary = new Map();
    const pickedPieces = new Set();
    const unusable = method === 'unusable';
    let pieceCount = 0;
    for (const line of data.lines) {
      const selected = pieces[line.id] ?? [];
      const count = bulk[line.id]?.trim() || '';
      if (!selected.length && !count) continue;
      for (const id of selected) {
        if (pickedPieces.has(id)) return setError('Select each issued piece only once.');
        pickedPieces.add(id);
      }
      if (!line.eligible || (line.tracked && selected.some(id => !line.pieces.some(piece => piece.id === id && piece.status === 'issued')))) {
        return setError('A selected line or piece is no longer eligible. Refresh and review the return.');
      }
      const quantity = line.tracked ? selected.length : Number(count);
      if (!line.tracked && !wholeNumber(count, 1, Math.min(line.remaining, 2147483647))) {
        return validation.invalid('quantity-' + line.id, 'Enter a positive whole quantity within the remaining allowance for ' + line.sku + '.');
      }
      if (line.tracked && quantity > line.remaining) return setError('Select only the remaining returnable pieces for ' + line.sku + '.');
      pieceCount += selected.length;
      const balance = data.balances.find(row => row.product_id === line.product_id && row.location_id === location.id) || emptyBalance;
      const item = summary.get(line.product_id) || { key: line.product_id, sku: line.sku, name: line.name, unit: line.stock_unit,
```

#### Before (291,7)

```jsx
    {!admin && <p>Only administrators can post material returns.</p>}
    {admin && readiness.data && !canPost && <Notice message="Material Return posting is awaiting database permissions." />}
    {lookups.error && <Data state={lookups} />}
    <Data state={state}>{data => <form className="stack" onSubmit={event => review(event, data)}>
      <p>{data.source.reference || '#' + sourceId} · {displayDate(data.source.effective_at)} · {data.source.processed_by}
        {data.source.external_reference && ' · External Reference No. ' + data.source.external_reference}</p>
      <label>Return condition
```

#### After

```jsx
    {!admin && <p>Only administrators can post material returns.</p>}
    {admin && readiness.data && !canPost && <Notice message="Material Return posting is awaiting database permissions." />}
    {lookups.error && <Data state={lookups} />}
    <Data state={state}>{data => <form className="stack" ref={validation.form} onChange={validation.clearField} onSubmit={event => review(event, data)}>
      <p>{data.source.reference || '#' + sourceId} · {displayDate(data.source.effective_at)} · {data.source.processed_by}
        {data.source.external_reference && ' · External Reference No. ' + data.source.external_reference}</p>
      <label>Return condition
```

#### Before (304,15)

```jsx
      {admin && canPost && !canCreate && readiness.data?.canCreateRemnant === false &&
        <Notice message="Partial returns are awaiting remnant creation permissions." />}
      {method === 'partial' ? <PartialPiece data={data} pieceId={pieceId} select={id => {
        setPieceId(id); setMeasurements({ length_mm: '', width_mm: '' }); setError('');
      }} measurements={measurements} setMeasurements={setMeasurements} /> : <>
      <Table label="Issued stock and return allowances" columns={['SKU', 'Product Name', 'Stock Unit', 'Quantity Issued', 'Previously Returned', 'Remaining', 'Quantity to Return']}
        rows={data.lines.map(line => ({ key: line.id, cells: [line.sku, line.name, line.stock_unit, number(line.issued),
          number(line.returned), number(line.remaining), !line.eligible ? 'Unavailable' : line.tracked
            ? number(pieces[line.id]?.length ?? 0) + ' pieces selected'
            : <input type="text" inputMode="numeric" maxLength={10} aria-label={'Quantity to return for ' + line.sku + ' issue line ' + line.id}
              disabled={!canPost || !line.remaining} value={bulk[line.id] ?? ''}
              onChange={event => setBulk({ ...bulk, [line.id]: event.target.value })} />,
        ] }))} />
      {data.lines.filter(line => line.tracked).map(line => <Pieces key={line.id} line={line} reference={data.source.reference || '#' + sourceId}
        selected={pieces[line.id] ?? []} disabled={!canPost || !line.eligible || !line.remaining}
```

#### After

```jsx
      {admin && canPost && !canCreate && readiness.data?.canCreateRemnant === false &&
        <Notice message="Partial returns are awaiting remnant creation permissions." />}
      {method === 'partial' ? <PartialPiece data={data} pieceId={pieceId} select={id => {
        setPieceId(id); setError('');
      }} measurements={measurements} setMeasurements={next => setPieceMeasurements(previous => ({ ...previous, [pieceId]: next }))} /> : <>
      <Table label="Issued stock and return allowances" columns={['SKU', 'Product Name', 'Stock Unit', 'Quantity Issued', 'Previously Returned', 'Remaining', 'Quantity to Return']}
        rows={data.lines.map(line => ({ key: line.id, cells: [line.sku, line.name, line.stock_unit, number(line.issued),
          number(line.returned), number(line.remaining), !line.eligible ? 'Unavailable' : line.tracked
            ? number(pieces[line.id]?.length ?? 0) + ' pieces selected'
            : <><input {...validation.input('quantity-' + line.id)} type="text" inputMode="numeric" aria-label={'Quantity to return for ' + line.sku + ' issue line ' + line.id}
              disabled={!canPost || !line.remaining} value={bulk[line.id] ?? ''}
              onChange={event => setBulk({ ...bulk, [line.id]: event.target.value })} />{validation.message('quantity-' + line.id)}</>,
        ] }))} />
      {data.lines.filter(line => line.tracked).map(line => <Pieces key={line.id} line={line} reference={data.source.reference || '#' + sourceId}
        selected={pieces[line.id] ?? []} disabled={!canPost || !line.eligible || !line.remaining}
```

#### Before (320,11)

```jsx
      </>}
      <fieldset disabled={!canPost} className="form-grid">
        <legend>Return details</legend>
        <label>Destination storage location<select aria-label="Destination storage location" required value={destination} onChange={event => setDestination(event.target.value)}>
          <option value="">Select location</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select></label>
        <label>Return reason<input required value={reason} maxLength={500} onChange={event => setReason(event.target.value)} /></label>
        <label className="full">Remarks (optional)<textarea value={remarks} maxLength={500} onChange={event => setRemarks(event.target.value)} /></label>
      </fieldset>
      <Notice error={error} />
      <div className="actions"><button type="submit" className="primary" disabled={!canPost || (method === 'partial' && !canCreate) || confirmation.busy}>Review return</button></div>
```

#### After

```jsx
      </>}
      <fieldset disabled={!canPost} className="form-grid">
        <legend>Return details</legend>
        <label>Destination storage location<select {...validation.input('destination')} aria-label="Destination storage location" required value={destination} onChange={event => setDestination(event.target.value)}>
          <option value="">Select location</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select>{validation.message('destination')}</label>
        <label>Return reason<input {...validation.input('reason')} aria-label="Return reason" required value={reason}
          onChange={event => setReason(event.target.value)} />{validation.message('reason')}</label>
        <label className="full">Remarks (optional)<textarea {...validation.input('remarks')} value={remarks}
          onChange={event => setRemarks(event.target.value)} />{validation.message('remarks')}</label>
      </fieldset>
      <Notice error={error} />
      <div className="actions"><button type="submit" className="primary" disabled={!canPost || (method === 'partial' && !canCreate) || confirmation.busy}>Review return</button></div>
```

#### Before (357,7)

```jsx
      <RecordedGeometry geometry={{ shape: form.planar ? 'rectangle' : 'linear', dimensions: spec }} form={form.id} />
      <fieldset className="form-grid"><legend>Remaining dimensions</legend>
        {editable.map(key => <label key={key}>Remaining {dimensionLabel(form.id, key).toLowerCase()} (mm)
          <input required inputMode="decimal" maxLength={15} value={measurements[key]}
            onChange={event => setMeasurements({ ...measurements, [key]: event.target.value })} />
        </label>)}
      </fieldset>
```

#### After

```jsx
      <RecordedGeometry geometry={{ shape: form.planar ? 'rectangle' : 'linear', dimensions: spec }} form={form.id} />
      <fieldset className="form-grid"><legend>Remaining dimensions</legend>
        {editable.map(key => <label key={key}>Remaining {dimensionLabel(form.id, key).toLowerCase()} (mm)
          <input required inputMode="decimal" value={measurements[key]}
            onChange={event => setMeasurements({ ...measurements, [key]: event.target.value })} />
        </label>)}
      </fieldset>
```

### `frontend/src/ProductTransactions.jsx`

#### Before (2,6)

```jsx
import { api } from './api.js';
import { Confirm, Data, Table, number } from './ui.jsx';
import { History } from './overview.jsx';

const actions = { in: 'Stock In', out: 'Stock Out', transfer: 'Transfer Location', adjustment: 'Adjust Stock' };
const reasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
```

#### After

```jsx
import { api } from './api.js';
import { Confirm, Data, Table, number } from './ui.jsx';
import { History } from './overview.jsx';
import { textError, useFieldValidation, wholeNumber } from './form-validation.jsx';

const actions = { in: 'Stock In', out: 'Stock Out', transfer: 'Transfer Location', adjustment: 'Adjust Stock' };
const reasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
```

#### Before (45,13)

```jsx
}

function TransactionDialog({ kind, product, locations, row, requestedTotal, close, onPosted }) {
  const form = useRef(null);
  const inFlight = useRef(false);
  const previous = useRef(null);
  const revisingTotal = requestedTotal != null;
  const [locationId, setLocation] = useState(revisingTotal ? '' : String(locations.find(location => location.id === row.default_location_id)?.id ?? ''));
  const [destinationId, setDestination] = useState('');
  const [mode, setMode] = useState('count');
  const [review, setReview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
```

#### After

```jsx
}

function TransactionDialog({ kind, product, locations, row, requestedTotal, close, onPosted }) {
  const validation = useFieldValidation();
  const inFlight = useRef(false);
  const previous = useRef(null);
  const revisingTotal = requestedTotal != null;
  const [locationId, setLocation] = useState(revisingTotal ? '' : String(locations.find(location => location.id === row.default_location_id)?.id ?? ''));
  const [destinationId, setDestination] = useState('');
  const [mode, setMode] = useState('count');
  const [quantities, setQuantities] = useState({ count: '', delta: '' });
  const [review, setReview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
```

#### Before (66,19)

```jsx
  const name = id => locations.find(location => String(location.id) === id)?.name;
  const showReview = () => {
    setError('');
    if (!form.current.reportValidity()) return;
    const fields = Object.fromEntries(new FormData(form.current));
    if (!revisingTotal && !/^-?\d+$/.test(fields.quantity)) return setError('Enter a whole number.');
    const amount = Number(fields.quantity ?? 0);
    const delta = revisingTotal ? Number(BigInt(requestedTotal) - BigInt(expectedTotal)) :
      adjustment ? mode === 'count' ? amount - source : amount : kind === 'in' ? amount : -amount;
    if (kind !== 'in' && !fields.reason.trim()) return setError('Enter a reason.');
    if (transfer && locationId === destinationId) return setError('Choose different source and destination locations.');
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > maxDelta) return setError('Enter a valid nonzero whole-number change.');
    if (adjustment && ((fields.adjustmentReason === reasons[0] && delta < 0) ||
      (reasons.slice(1, 5).includes(fields.adjustmentReason) && delta > 0))) return setError('The quantity change must match the selected adjustment reason.');
    if (source + delta < 0) return setError('The selected location does not have enough available stock.');
    if (source + delta > maxBalance || (transfer && destination + amount > maxBalance)) return setError('The resulting quantity exceeds the supported balance.');
    const body = { kind, locationId, reason: fields.reason, remarks: fields.remarks, expectedQuantity: source,
      expectedVersion: sourceRow?.version ?? '0',
      ...(adjustment ? { ...(revisingTotal ? { requestedTotal, expectedTotal } : mode === 'count' ? { countedQuantity: amount } : { delta }),
```

#### After

```jsx
  const name = id => locations.find(location => String(location.id) === id)?.name;
  const showReview = () => {
    setError('');
    validation.clear();
    const fields = Object.fromEntries(new FormData(validation.form.current));
    if (!name(locationId)) return validation.invalid('locationId', 'Select an active storage location.');
    if (transfer && !name(destinationId)) return validation.invalid('destinationId', 'Select an active destination.');
    if (transfer && locationId === destinationId) return validation.invalid('destinationId', 'Choose different source and destination locations.');
    if (adjustment && !reasons.includes(fields.adjustmentReason)) return validation.invalid('adjustmentReason', 'Select an adjustment reason.');
    const min = adjustment ? mode === 'count' ? 0 : -maxDelta : 1;
    const max = adjustment && mode === 'count' ? maxBalance : maxDelta;
    if (!revisingTotal && !wholeNumber(fields.quantity, min, max)) {
      return validation.invalid('quantity', 'Enter a whole number from ' + number(min) + ' to ' + number(max) + '.');
    }
    const reasonError = textError(fields.reason, 'Reason', transfer || adjustment ? 400 : 500, kind !== 'in');
    if (reasonError) return validation.invalid('reason', reasonError);
    const remarksError = textError(fields.remarks, 'Remarks', 500);
    if (remarksError) return validation.invalid('remarks', remarksError);
    const amount = Number(fields.quantity ?? 0);
    const delta = revisingTotal ? Number(BigInt(requestedTotal) - BigInt(expectedTotal)) :
      adjustment ? mode === 'count' ? amount - source : amount : kind === 'in' ? amount : -amount;
    const quantityField = revisingTotal ? 'locationId' : 'quantity';
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > maxDelta) return validation.invalid(quantityField, 'Enter a valid nonzero whole-number change.');
    if (adjustment && ((fields.adjustmentReason === reasons[0] && delta < 0) ||
      (reasons.slice(1, 5).includes(fields.adjustmentReason) && delta > 0))) return validation.invalid('adjustmentReason', 'The quantity change must match the selected adjustment reason.');
    if (source + delta < 0) return validation.invalid(quantityField, 'The selected location does not have enough available stock.');
    if (source + delta > maxBalance || (transfer && destination + amount > maxBalance)) return validation.invalid(quantityField, 'The resulting quantity exceeds the supported balance.');
    const body = { kind, locationId, reason: fields.reason, remarks: fields.remarks, expectedQuantity: source,
      expectedVersion: sourceRow?.version ?? '0',
      ...(adjustment ? { ...(revisingTotal ? { requestedTotal, expectedTotal } : mode === 'count' ? { countedQuantity: amount } : { delta }),
```

#### Before (107,37)

```jsx
    if (review && !result) { setReview(null); setError(''); }
    else close();
  }
  return <Confirm title={result ? actions[kind] + ' successful' : review ? 'Confirm ' + actions[kind] : actions[kind]}
    message={result ? 'Transaction ' + result.reference + ' is recorded.' : product.sku + ' · ' + product.name}
    backLabel={result ? 'Close' : review ? 'Back to Edit' : 'Cancel'} confirmLabel={result ? 'Done' : review ? 'Post transaction' : 'Review transaction'}
    busy={busy} error={error} onClose={back} onConfirm={result ? close : review ? post : showReview}>
    <form ref={form} hidden={!!review || !!result} onSubmit={event => { event.preventDefault(); showReview(); }}>
      <div className="form-grid">
        <label>{transfer ? 'Source storage location' : 'Storage location'}<select required value={locationId} onChange={event => setLocation(event.target.value)}>
          <option value="">Select location</option>{locations.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
        <p>Current quantity <strong>{number(source)}</strong> {product.stock_unit}</p>
        {transfer && <label>Destination storage location<select required value={destinationId} onChange={event => setDestination(event.target.value)}>
          <option value="">Select destination</option>{locations.filter(row => String(row.id) !== locationId).map(row =>
            <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>}
        {adjustment && <>
          <label>Adjustment reason<select name="adjustmentReason" required defaultValue=""><option value="">Select reason</option>
            {reasons.map(reason => <option key={reason}>{reason}</option>)}</select></label>
          {!revisingTotal && <label>Quantity method<select value={mode} onChange={event => setMode(event.target.value)}>
            <option value="count">Actual counted quantity</option><option value="delta">Signed adjustment quantity</option>
          </select></label>}
        </>}
        {!revisingTotal && <label>{adjustment ? mode === 'count' ? 'Actual counted quantity' : 'Adjustment quantity' : 'Quantity'}
          <input key={mode} name="quantity" required type="number" step="1" min={adjustment ? mode === 'count' ? 0 : -maxDelta : 1}
            max={adjustment && mode === 'count' ? maxBalance : maxDelta} /></label>}
        {revisingTotal && <>
          <p>Total available quantity <strong>{number(BigInt(expectedTotal))}</strong></p>
          <p>Adjustment quantity <strong>{number(BigInt(requestedTotal) - BigInt(expectedTotal))}</strong></p>
          <p>Resulting total quantity <strong>{number(BigInt(requestedTotal))}</strong></p>
        </>}
        <label className="full">Reason{kind === 'in' && ' (optional)'}<input name="reason" required={kind !== 'in'} maxLength={400} /></label>
        <label className="full">Remarks (optional)<textarea name="remarks" maxLength={500} /></label>
      </div>
    </form>
    {review && !result && revisingTotal && <p>Total quantity {number(BigInt(expectedTotal))} · Adjustment {number(review.after - review.source)} · Resulting total {number(BigInt(requestedTotal))}</p>}
```

#### After

```jsx
    if (review && !result) { setReview(null); setError(''); }
    else close();
  }
  const quantityLabel = adjustment ? (mode === 'count' ? 'Actual counted quantity' : 'Adjustment quantity') : 'Quantity';
  return <Confirm title={result ? actions[kind] + ' successful' : review ? 'Confirm ' + actions[kind] : actions[kind]}
    message={result ? 'Transaction ' + result.reference + ' is recorded.' : product.sku + ' · ' + product.name}
    backLabel={result ? 'Close' : review ? 'Back to Edit' : 'Cancel'} confirmLabel={result ? 'Done' : review ? 'Post transaction' : 'Review transaction'}
    busy={busy} error={error} onClose={back} onConfirm={result ? close : review ? post : showReview}>
    <form ref={validation.form} noValidate hidden={!!review || !!result} onChange={validation.clearField}
      onSubmit={event => { event.preventDefault(); showReview(); }}>
      <div className="form-grid">
        <label>{transfer ? 'Source storage location' : 'Storage location'}<select {...validation.input('locationId')} required value={locationId} onChange={event => setLocation(event.target.value)}>
          <option value="">Select location</option>{locations.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>{validation.message('locationId')}</label>
        <p>Current quantity <strong>{number(source)}</strong> {product.stock_unit}</p>
        {transfer && <label>Destination storage location<select {...validation.input('destinationId')} required value={destinationId} onChange={event => setDestination(event.target.value)}>
          <option value="">Select destination</option>{locations.map(row =>
            <option key={row.id} value={row.id} disabled={String(row.id) === locationId}>{row.name}</option>)}
        </select>{validation.message('destinationId')}</label>}
        {adjustment && <>
          <label>Adjustment reason<select {...validation.input('adjustmentReason')} required defaultValue=""><option value="">Select reason</option>
            {reasons.map(reason => <option key={reason}>{reason}</option>)}</select>{validation.message('adjustmentReason')}</label>
          {!revisingTotal && <label>Quantity method<select value={mode} onChange={event => { setMode(event.target.value); validation.clear(); }}>
            <option value="count">Actual counted quantity</option><option value="delta">Signed adjustment quantity</option>
          </select></label>}
        </>}
        {!revisingTotal && <label>{quantityLabel}
          <input {...validation.input('quantity')} aria-label={quantityLabel} required inputMode={adjustment && mode === 'delta' ? 'text' : 'numeric'}
            value={quantities[mode]} onChange={event => setQuantities({ ...quantities, [mode]: event.target.value })} />
          {validation.message('quantity')}</label>}
        {revisingTotal && <>
          <p>Total available quantity <strong>{number(BigInt(expectedTotal))}</strong></p>
          <p>Adjustment quantity <strong>{number(BigInt(requestedTotal) - BigInt(expectedTotal))}</strong></p>
          <p>Resulting total quantity <strong>{number(BigInt(requestedTotal))}</strong></p>
        </>}
        <label className="full">Reason{kind === 'in' && ' (optional)'}<input {...validation.input('reason')} required={kind !== 'in'} />
          {validation.message('reason')}</label>
        <label className="full">Remarks (optional)<textarea {...validation.input('remarks')} />{validation.message('remarks')}</label>
      </div>
    </form>
    {review && !result && revisingTotal && <p>Total quantity {number(BigInt(expectedTotal))} · Adjustment {number(review.after - review.source)} · Resulting total {number(BigInt(requestedTotal))}</p>}
```

### `frontend/src/RemnantActions.jsx`

#### Before (5,6)

```jsx
import { RecordedGeometry } from './MaterialPreview.jsx';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { dimensionLabel } from '../../shared/product-validation.js';

const actionLabels = { issue: 'Issue Remnant', dispose: 'Dispose Remnant', return: 'Return Remnant' };

```

#### After

```jsx
import { RecordedGeometry } from './MaterialPreview.jsx';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { dimensionLabel } from '../../shared/product-validation.js';
import { textError, useFieldValidation } from './form-validation.jsx';

const actionLabels = { issue: 'Issue Remnant', dispose: 'Dispose Remnant', return: 'Return Remnant' };

```

#### Before (73,6)

```jsx
  const [error, setError] = useState('');
  const request = useRef(null);
  const confirmation = useConfirmation();
  const returning = action === 'return';
  const partial = returning && disposition === 'remnant';
  const original = remnant.original_specification;
```

#### After

```jsx
  const [error, setError] = useState('');
  const request = useRef(null);
  const confirmation = useConfirmation();
  const validation = useFieldValidation();
  const returning = action === 'return';
  const partial = returning && disposition === 'remnant';
  const original = remnant.original_specification;
```

#### Before (83,14)

```jsx
  function review(event) {
    event.preventDefault();
    setError('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const body = { reason: fields.reason.trim(), remarks: fields.remarks.trim() };
    if (!body.reason) return setError('Enter a purpose or reason.');
    let preview;
    if (action === 'issue') body.customerReference = fields.customerReference.trim();
    const destination = returning ? locations.find(row => String(row.id) === fields.destinationId) : null;
    if (returning) {
      if (!destination) return setError('Select an active storage location.');
      Object.assign(body, { issueEventId: String(issue.id), destinationId: destination.id, disposition });
    }
    if (partial || action === 'issue') {
```

#### After

```jsx
  function review(event) {
    event.preventDefault();
    setError('');
    validation.clear();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const body = { reason: fields.reason.trim(), remarks: fields.remarks.trim() };
    const reasonError = textError(body.reason, action === 'issue' ? 'Issuance purpose' : 'Reason', 500, true);
    if (reasonError) return validation.invalid('reason', reasonError);
    const remarksError = textError(body.remarks, 'Remarks', 500);
    if (remarksError) return validation.invalid('remarks', remarksError);
    let preview;
    if (action === 'issue') {
      const customerError = textError(fields.customerReference, 'Customer reference', 120);
      if (customerError) return validation.invalid('customerReference', customerError);
      body.customerReference = fields.customerReference.trim();
    }
    const destination = returning ? locations.find(row => String(row.id) === fields.destinationId) : null;
    if (returning) {
      if (!destination) return validation.invalid('destinationId', 'Select an active storage location.');
      Object.assign(body, { issueEventId: String(issue.id), destinationId: destination.id, disposition });
    }
    if (partial || action === 'issue') {
```

#### Before (124,7)

```jsx
      onPosted(receipt);
    });
  }
  return <form className="stack" onSubmit={review}>
    <h3>{label} · {remnant.code}</h3>
    <p>{remnant.sku} · {remnant.name} · {remnant.material_grade || 'Grade not provided'} · {remnant.location}</p>
    {returning && <RecordedGeometry geometry={geometry} form={remnant.material_form} />}
```

#### After

```jsx
      onPosted(receipt);
    });
  }
  return <form ref={validation.form} className="stack" onSubmit={review} onChange={validation.clearField}>
    <h3>{label} · {remnant.code}</h3>
    <p>{remnant.sku} · {remnant.name} · {remnant.material_grade || 'Grade not provided'} · {remnant.location}</p>
    {returning && <RecordedGeometry geometry={geometry} form={remnant.material_form} />}
```

#### Before (133,16)

```jsx
        <label>Remnant return condition<select aria-label="Remnant return condition" value={disposition} onChange={event => setDisposition(event.target.value)}>
          <option value="unused">Full unused return</option><option value="remnant">Partial reusable return</option><option value="unusable">Unusable return</option>
        </select></label>
        <label>Destination storage location<select aria-label="Destination storage location" name="destinationId" required>
          <option value="">Select location</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select></label>
      </>}
      {partial && keys.map(key => <label key={key}>Remaining {dimensionLabel(form?.id, key).toLowerCase()} (mm)
        <input name={key} required inputMode="decimal" maxLength={15} />
      </label>)}
      <label>{action === 'issue' ? 'Issuance purpose' : 'Reason'}<input name="reason" required maxLength={500} /></label>
      {action === 'issue' && <label>Customer reference (optional)<input name="customerReference" maxLength={120} /></label>}
      <label className="full">Remarks (optional)<textarea name="remarks" maxLength={500} /></label>
    </div>
    <Notice error={error} />
    <div className="actions"><button type="button" disabled={confirmation.busy} onClick={onCancel}>Cancel</button>
```

#### After

```jsx
        <label>Remnant return condition<select aria-label="Remnant return condition" value={disposition} onChange={event => setDisposition(event.target.value)}>
          <option value="unused">Full unused return</option><option value="remnant">Partial reusable return</option><option value="unusable">Unusable return</option>
        </select></label>
        <label>Destination storage location<select {...validation.input('destinationId')} aria-label="Destination storage location" required>
          <option value="">Select location</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select>{validation.message('destinationId')}</label>
      </>}
      {partial && keys.map(key => <label key={key}>Remaining {dimensionLabel(form?.id, key).toLowerCase()} (mm)
        <input name={key} required inputMode="decimal" />
      </label>)}
      <label>{action === 'issue' ? 'Issuance purpose' : 'Reason'}<input {...validation.input('reason')} required />
        {validation.message('reason')}</label>
      {action === 'issue' && <label>Customer reference (optional)<input {...validation.input('customerReference')} />
        {validation.message('customerReference')}</label>}
      <label className="full">Remarks (optional)<textarea {...validation.input('remarks')} />{validation.message('remarks')}</label>
    </div>
    <Notice error={error} />
    <div className="actions"><button type="button" disabled={confirmation.busy} onClick={onCancel}>Cancel</button>
```

### `frontend/src/Reports.jsx`

#### Before (1,9)

```jsx
import { useState } from 'react';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Page, Pager, Table, displayDate, number } from './ui.jsx';
import { reportChoices, reportColumns, reportExportLimit, reportFilterLabels, reportPrintLimit, reports,
  reportValue } from '../../shared/inventory-reports.js';
import './reports.css';

const dates = new Set(['date', 'return_date', 'approved_at', 'committed_at']);
const numeric = new Set(['quantity', 'reorder', 'delta', 'stock_before', 'stock_after', 'returned',
```

#### After

```jsx
import { useRef, useState } from 'react';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Page, Pager, Table, displayDate, number } from './ui.jsx';
import { reportChoices, reportColumns, reportExportLimit, reportFilterLabels, reportPrintLimit, reports,
  reportValue } from '../../shared/inventory-reports.js';
import './reports.css';
import { calendarDate, textError, useFieldValidation, wholeNumber } from './form-validation.jsx';

const dates = new Set(['date', 'return_date', 'approved_at', 'committed_at']);
const numeric = new Set(['quantity', 'reorder', 'delta', 'stock_before', 'stock_after', 'returned',
```

#### Before (23,7)

```jsx
  return label;
}

function ReportFilter({ name, value, onChange, lookups, type }) {
  const options = name === 'category' ? lookups?.categories?.map(row => [row.id, row.name])
    : name === 'location' ? lookups?.locations?.map(row => [row.id, row.name])
      : Object.hasOwn(reportChoices, name) ? Object.entries(reportChoices[name]) : undefined;
```

#### After

```jsx
  return label;
}

function ReportFilter({ name, value, onChange, lookups, type, validation }) {
  const options = name === 'category' ? lookups?.categories?.map(row => [row.id, row.name])
    : name === 'location' ? lookups?.locations?.map(row => [row.id, row.name])
      : Object.hasOwn(reportChoices, name) ? Object.entries(reportChoices[name]) : undefined;
```

#### Before (33,11)

```jsx
  const select = options || name === 'category' || name === 'location';
  const inputType = ['from', 'to'].includes(name) ? 'date' : 'search';
  return <label>{reportFilterLabels[name]}
    {select ? <select value={value} onChange={onChange}>
      <option value="">All</option>
      {options?.filter(([key]) => !allowed || allowed.includes(key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select> : <input type={inputType} value={value} onChange={onChange}
      maxLength={name === 'user' ? 160 : 200} />}
  </label>;
}

```

#### After

```jsx
  const select = options || name === 'category' || name === 'location';
  const inputType = ['from', 'to'].includes(name) ? 'date' : 'search';
  return <label>{reportFilterLabels[name]}
    {select ? <select {...validation.input(name)} aria-label={reportFilterLabels[name]} value={value} onChange={onChange}>
      <option value="">All</option>
      {options?.filter(([key]) => !allowed || allowed.includes(key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select> : <input {...validation.input(name)} aria-label={reportFilterLabels[name]} type={inputType} value={value} onChange={onChange}
      min={inputType === 'date' ? '1900-01-01' : undefined} max={inputType === 'date' ? '9998-12-31' : undefined} />}
    {validation.message(name)}
  </label>;
}

```

#### Before (88,6)

```jsx
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [print, setPrint] = useState(null);
  const { columns, title, filters: filterKeys } = reports[type];
  const lookup = useData('/lookups');
  const path = '/reports/' + type;
```

#### After

```jsx
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [print, setPrint] = useState(null);
  const outputPending = useRef(false);
  const validation = useFieldValidation();
  const { columns, title, filters: filterKeys } = reports[type];
  const lookup = useData('/lookups');
  const path = '/reports/' + type;
```

#### Before (99,11)

```jsx

  function apply(values) {
    setError('');
    setPage(1);
    setFilters(Object.fromEntries(filterKeys.filter(key => values[key]?.trim()).map(key => [key, values[key].trim()])));
  }

  async function output(mode) {
    setBusy(mode);
    setError('');
    try {
```

#### After

```jsx

  function apply(values) {
    setError('');
    validation.clear();
    for (const key of filterKeys) {
      const value = values[key]?.trim();
      if (!value) continue;
      const label = reportFilterLabels[key];
      const lengthError = textError(value, label, ['q', 'customer'].includes(key) ? 200 : 160);
      if (lengthError) return validation.invalid(key, lengthError);
      if (['from', 'to'].includes(key) && !calendarDate(value, '1900-01-01', '9998-12-31')) {
        return validation.invalid(key, label + ' must be a valid calendar date.');
      }
      if (['category', 'location'].includes(key) && !wholeNumber(value, 1, 4294967295)) {
        return validation.invalid(key, 'Select a valid ' + label.toLowerCase() + '.');
      }
      if (Object.hasOwn(reportChoices, key) && !Object.hasOwn(reportChoices[key], value)) {
        return validation.invalid(key, 'Select a valid ' + label.toLowerCase() + '.');
      }
    }
    if (values.from && values.to && values.from > values.to) {
      return validation.invalid('to', 'To Date must be on or after From Date.');
    }
    setPage(1);
    setFilters(Object.fromEntries(filterKeys.filter(key => values[key]?.trim()).map(key => [key, values[key].trim()])));
  }

  async function output(mode) {
    const limit = mode === 'print' ? reportPrintLimit : reportExportLimit;
    if (outputPending.current || !result.data?.total || result.data.total > limit) return;
    outputPending.current = true;
    setBusy(mode);
    setError('');
    try {
```

#### Before (118,21)

```jsx
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch (failure) { setError(failure.message); }
    finally { setBusy(''); }
  }

  const total = result.data?.total;
  return <section className="inventory-reports"><Page title="Reports"
    detail="Review current stock, historical movements, material records, and Excel synchronization.">
    <form className="panel stack" onSubmit={event => { event.preventDefault(); apply(draft); }}>
      <div className="report-filters">
        <label className="report-kind">Report Type<select value={type} disabled={!!busy} onChange={event => {
          setType(event.target.value); setDraft({}); setFilters({}); setPage(1); setError('');
        }}>
          {Object.entries(reports).filter(([key]) => admin || key !== 'synchronization').map(([key, row]) =>
            <option key={key} value={key}>{row.title}</option>)}
        </select></label>
        {filterKeys.map(name => <ReportFilter key={name} name={name} type={type} lookups={lookup.data}
          value={draft[name] ?? ''} onChange={event => setDraft(previous => ({ ...previous, [name]: event.target.value }))} />)}
      </div>
      {filterKeys.includes('from') && <small>Date filters use Singapore time.</small>}
```

#### After

```jsx
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch (failure) { setError(failure.message); }
    finally { outputPending.current = false; setBusy(''); }
  }

  const total = result.data?.total;
  return <section className="inventory-reports"><Page title="Reports"
    detail="Review current stock, historical movements, material records, and Excel synchronization.">
    <form className="panel stack" ref={validation.form} noValidate onChange={validation.clearField}
      onSubmit={event => { event.preventDefault(); apply(draft); }}>
      <div className="report-filters">
        <label className="report-kind">Report Type<select value={type} disabled={!!busy} onChange={event => {
          setType(event.target.value); setDraft({}); setFilters({}); setPage(1); setError(''); validation.clear();
        }}>
          {Object.entries(reports).filter(([key]) => admin || key !== 'synchronization').map(([key, row]) =>
            <option key={key} value={key}>{row.title}</option>)}
        </select></label>
        {filterKeys.map(name => <ReportFilter key={name} name={name} type={type} lookups={lookup.data} validation={validation}
          value={draft[name] ?? ''} onChange={event => setDraft(previous => ({ ...previous, [name]: event.target.value }))} />)}
      </div>
      {filterKeys.includes('from') && <small>Date filters use Singapore time.</small>}
```

### `frontend/src/catalogue.jsx`

#### Before (1,12)

```jsx
import { useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, ProductLink, Table, number, recordChange, useConfirmation } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';
import { ProductTransactions } from './ProductTransactions.jsx';
import { CatalogueLayout, DirectoryFooter, useDirectoryParams } from './CatalogueDirectories.jsx';

import { dimensionKeys, dimensionLabel, geometryError, productFields, productForms, productLimits, productUnits, sameDecimal } from '../../shared/product-validation.js';

const sizes = [['length_mm','Length'],['width_mm','Width'],['height_mm','Height'],['diameter_mm','Diameter'],['thickness_mm','Thickness']];
export const labelFor = value => value ? value.split(/[_ ]+/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : '—';
```

#### After

```jsx
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, ProductLink, Table, number, recordChange, useConfirmation } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';
import { ProductTransactions } from './ProductTransactions.jsx';
import { CatalogueLayout, DirectoryFooter, useDirectoryParams } from './CatalogueDirectories.jsx';
import { wholeNumber } from './form-validation.jsx';

import { catalogueGeometryError, catalogueMaterialForm, dimensionKeys, dimensionLabel, productFields, productForms, productLimits,
  productUnits, sameDecimal } from '../../shared/product-validation.js';

const sizes = [['length_mm','Length'],['width_mm','Width'],['height_mm','Height'],['diameter_mm','Diameter'],['thickness_mm','Thickness']];
export const labelFor = value => value ? value.split(/[_ ]+/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : '—';
```

#### Before (236,7)

```jsx
    if (BigInt(value) !== BigInt(available)) open(BigInt(value).toString());
  }
  return <div>
    <label>Quantity<input ref={input} form={form} type="number" value={value} min="0" step="1" required={enabled}
      readOnly={!enabled} placeholder={row?.stock_status === 'not_initialized' ? 'Not Initialized' : undefined}
      onChange={event => { event.target.setCustomValidity(''); setDraft(event.target.value); }} /></label>
    {row?.stock_status === 'not_initialized' && <small>Initialize stock through Stock In or Opening Stock.</small>}
```

#### After

```jsx
    if (BigInt(value) !== BigInt(available)) open(BigInt(value).toString());
  }
  return <div>
    <label>Quantity<input ref={input} form={form} inputMode="numeric" value={value} required={enabled}
      readOnly={!enabled} placeholder={row?.stock_status === 'not_initialized' ? 'Not Initialized' : undefined}
      onChange={event => { event.target.setCustomValidity(''); setDraft(event.target.value); }} /></label>
    {row?.stock_status === 'not_initialized' && <small>Initialize stock through Stock In or Opening Stock.</small>}
```

#### Before (253,14)

```jsx
  const [tracking, setTracking] = useState(Boolean(item?.remnant_tracking_enabled));
  const [dimensions, setDimensions] = useState(() => Object.fromEntries(dimensionKeys.map(key => [key, item?.[key] ?? ''])));
  const [error, setError] = useState(null);
  const config = productForms.find(option => option.id === form);
  const dimensionFields = dimensionKeys.filter(key => config?.fields.includes(key) ||
    (item?.[key] != null && form !== (item.material_form ?? '')));
  const editor = useRef(null);
  const errorId = useId();
  const navigate = useNavigate();
  const confirmation = useConfirmation();
  const receiptRequest = useRef(null);
  const locationRequired = !item || item.default_location_id != null;
  const formRequired = !item || Boolean(item.material_form);
  const controls = (name, label, required = false) => ({
```

#### After

```jsx
  const [tracking, setTracking] = useState(Boolean(item?.remnant_tracking_enabled));
  const [dimensions, setDimensions] = useState(() => Object.fromEntries(dimensionKeys.map(key => [key, item?.[key] ?? ''])));
  const [error, setError] = useState(null);
  const [dirty, setDirty] = useState(false);
  const config = catalogueMaterialForm(form);
  const canTrack = config?.id === form && form !== 'other';
  const dimensionFields = dimensionKeys.filter(key => config?.fields.includes(key) ||
    (dimensions[key] !== '' && !sameDecimal(dimensions[key], item?.[key])) ||
    (item?.[key] != null && form !== (item.material_form ?? '')));
  const editor = useRef(null);
  const errorId = useId();
  const navigate = useNavigate();
  const confirmation = useConfirmation();
  const receiptRequest = useRef(null);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const locationRequired = !item || item.default_location_id != null;
  const formRequired = !item || Boolean(item.material_form);
  const controls = (name, label, required = false) => ({
```

#### Before (294,16)

```jsx
    if (!config && !(item && form === (item.material_form ?? ''))) return invalid('materialForm', 'Select a material form.');
    if (!productUnits.includes(body.stockUnit) && !(item && body.stockUnit === item.stock_unit)) return invalid('stockUnit', 'Select a unit.');
    const quantity = item || !body.quantity ? 0 : Number(body.quantity);
    if (!item && body.quantity && (!/^\d+$/.test(body.quantity) || quantity > 2147483647)) {
      return invalid('quantity', 'Enter a whole number from 0 to 2,147,483,647.');
    }
    const geometry = geometryError(form, tracking, body.materialGrade,
      Object.fromEntries(dimensionKeys.map(key => [key, body[key] ?? item?.[key]])), item);
    if (geometry) return invalid(...geometry);
    if (!(item && sameDecimal(body.unitCost, item.unit_cost)) && !/^\d{1,12}(?:\.\d{1,2})?$/.test(body.unitCost)) {
      return invalid('unitCost', 'Enter a non-negative unit cost with up to two decimal places.');
    }
    if (body.reorderLevel && (!/^\d+$/.test(body.reorderLevel) || Number(body.reorderLevel) > 4294967295)) {
      return invalid('reorderLevel', 'Enter a whole number from 0 to 4,294,967,295.');
    }
    if (quantity > 0) {
```

#### After

```jsx
    if (!config && !(item && form === (item.material_form ?? ''))) return invalid('materialForm', 'Select a material form.');
    if (!productUnits.includes(body.stockUnit) && !(item && body.stockUnit === item.stock_unit)) return invalid('stockUnit', 'Select a unit.');
    const quantity = item || !body.quantity ? 0 : Number(body.quantity);
    if (!item && body.quantity && !wholeNumber(body.quantity, 0, 2147483647)) {
      return invalid('quantity', 'Enter a whole number from 0 to 2,147,483,647.');
    }
    const geometry = catalogueGeometryError(form, tracking, body.materialGrade,
      Object.fromEntries(dimensionKeys.map(key => [key, body[key] ?? item?.[key]])), item);
    if (geometry) return invalid(...geometry);
    if (!(item && sameDecimal(body.unitCost, item.unit_cost)) && !/^\d{1,12}(?:\.\d{1,2})?$/.test(body.unitCost)) {
      return invalid('unitCost', 'Enter a non-negative unit cost with up to two decimal places.');
    }
    if (body.reorderLevel && !wholeNumber(body.reorderLevel, 0, 4294967295)) {
      return invalid('reorderLevel', 'Enter a whole number from 0 to 4,294,967,295.');
    }
    if (quantity > 0) {
```

#### Before (327,14)

```jsx
  }
  if (!availableCategories.length) return <div className="panel">Create or activate a <Link to="/categories">category</Link> before adding products.</div>;
  const fieldError = name => error?.[0] === name && <small id={errorId} className="field-error" role="alert">{error[1]}</small>;
  const maxLength = (key, value = '') => Math.max(productLimits[key], value?.length ?? 0);
  const textField = (key, placeholder, value, required = false) => <label>
    {caption(productFields[key], required)}
    <input {...controls(key, productFields[key], required)} maxLength={maxLength(key, value)} placeholder={placeholder} defaultValue={value ?? ''} />
    {fieldError(key)}
  </label>;
  return <form ref={editor} className="panel stack" noValidate onSubmit={review}
    onChange={event => { if (event.target.name === error?.[0] || event.target.name === 'materialForm') setError(null); }}>
    <div className="form-grid">
      {textField('sku', 'Enter SKU', item?.sku, true)}
      {textField('name', 'Enter product name', item?.name, true)}
```

#### After

```jsx
  }
  if (!availableCategories.length) return <div className="panel">Create or activate a <Link to="/categories">category</Link> before adding products.</div>;
  const fieldError = name => error?.[0] === name && <small id={errorId} className="field-error" role="alert">{error[1]}</small>;
  const textField = (key, placeholder, value, required = false) => <label>
    {caption(productFields[key], required)}
    <input {...controls(key, productFields[key], required)} placeholder={placeholder} defaultValue={value ?? ''} />
    {fieldError(key)}
  </label>;
  return <form ref={editor} className="panel stack" noValidate onSubmit={review}
    onChange={event => {
      if (event.target.form === editor.current) setDirty(true);
      if (event.target.name === error?.[0] || event.target.name === 'materialForm') setError(null);
    }}>
    <div className="form-grid">
      {textField('sku', 'Enter SKU', item?.sku, true)}
      {textField('name', 'Enter product name', item?.name, true)}
```

#### Before (345,35)

```jsx
      </select>{fieldError('locationId')}</label>
      <label>{caption('Material form', formRequired)}<select {...controls('materialForm', 'Material form', formRequired)} value={form} onChange={event => {
        setForm(event.target.value);
        if (!event.target.value || event.target.value === 'other') setTracking(false);
      }}><option value="">Select material form</option>{productForms.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        {item?.material_form && !productForms.some(row => row.id === item.material_form) && <option value={item.material_form}>{labelFor(item.material_form)}</option>}
      </select>{fieldError('materialForm')}</label>
      {textField('materialGrade', 'e.g. SS304, SS316, A36', item?.material_grade, tracking)}
      <label>{caption('Unit', true)}<select {...controls('stockUnit', 'Unit', true)} defaultValue={item?.stock_unit ?? ''}>
        <option value="">Select unit</option>{productUnits.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
        {item?.stock_unit && !productUnits.includes(item.stock_unit) && <option value={item.stock_unit}>{labelFor(item.stock_unit)}</option>}
      </select>{fieldError('stockUnit')}</label>
      {item ? quantityControl : <label>Quantity<input {...controls('quantity', 'Quantity')} inputMode="numeric" maxLength={10} placeholder="Enter quantity" />{fieldError('quantity')}</label>}
      <label className="catalogue-checkbox full"><input type="checkbox" checked={tracking}
        disabled={!form || form === 'other'} onChange={event => setTracking(event.target.checked)} />Remnant tracking supported</label>
      {textField('machinery', 'Enter machinery name or model', item?.machinery)}
      {dimensionFields.map(key => {
        const title = dimensionLabel(form, key);
        const required = tracking && config?.fields.includes(key);
        const label = title + ' (mm)';
        return <label key={key}>{caption(label, required)}
          <input {...controls(key, label, required)} inputMode="decimal" maxLength={15} placeholder={'Enter ' + title.toLowerCase()}
            value={dimensions[key]} onChange={event => setDimensions(previous => ({ ...previous, [key]: event.target.value }))} />{fieldError(key)}
        </label>;
      })}
      <label>{caption('Unit cost', !item || item.unit_cost != null)}<input {...controls('unitCost', 'Unit cost', !item || item.unit_cost != null)}
        inputMode="decimal" maxLength={17} placeholder="Enter unit cost" defaultValue={item?.unit_cost ?? ''} />{fieldError('unitCost')}</label>
      <label>Reorder level<input {...controls('reorderLevel', 'Reorder level')} inputMode="numeric" maxLength={10}
        placeholder="Enter reorder level" defaultValue={item?.reorder_level ?? ''} />{fieldError('reorderLevel')}</label>
      {item && <label>Status<select {...controls('active', 'Status')} defaultValue={String(Boolean(item.active))}><option value="true">Active</option><option value="false">Archived</option></select>{fieldError('active')}</label>}
      <label className="full">Description<textarea {...controls('description', 'Description')} placeholder="Enter product description"
        maxLength={maxLength('description', item?.description)} defaultValue={item?.description} />{fieldError('description')}</label>
    </div>
    <div className="actions"><Link className="button" to={item ? base + '/' + item.id : back} state={{ back }}>Cancel</Link>
      <button className="primary" disabled={confirmation.busy}>{item ? 'Save Product Changes' : 'Save product'}</button></div>
```

#### After

```jsx
      </select>{fieldError('locationId')}</label>
      <label>{caption('Material form', formRequired)}<select {...controls('materialForm', 'Material form', formRequired)} value={form} onChange={event => {
        setForm(event.target.value);
      }}><option value="">Select material form</option>{productForms.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        {item?.material_form && !productForms.some(row => row.id === item.material_form) &&
          <option value={item.material_form}>{labelFor(item.material_form)} (recorded)</option>}
      </select>{fieldError('materialForm')}</label>
      {textField('materialGrade', 'e.g. SS304, SS316, A36', item?.material_grade, tracking)}
      <label>{caption('Unit', true)}<select {...controls('stockUnit', 'Unit', true)} defaultValue={item?.stock_unit ?? ''}>
        <option value="">Select unit</option>{productUnits.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
        {item?.stock_unit && !productUnits.includes(item.stock_unit) && <option value={item.stock_unit}>{labelFor(item.stock_unit)}</option>}
      </select>{fieldError('stockUnit')}</label>
      {item ? quantityControl : <label>Quantity<input {...controls('quantity', 'Quantity')} inputMode="numeric" placeholder="Enter quantity" />{fieldError('quantity')}</label>}
      <label className="catalogue-checkbox full"><input type="checkbox" checked={tracking}
        disabled={!tracking && !canTrack} onChange={event => setTracking(event.target.checked)} />Remnant tracking supported</label>
      {textField('machinery', 'Enter machinery name or model', item?.machinery)}
      {dimensionFields.map(key => {
        const title = dimensionLabel(config?.id ?? form, key);
        const required = tracking && config?.fields.includes(key);
        const label = title + ' (mm)';
        return <label key={key}>{caption(label, required)}
          <input {...controls(key, label, required)} inputMode="decimal" placeholder={'Enter ' + title.toLowerCase()}
            value={dimensions[key]} onChange={event => setDimensions(previous => ({ ...previous, [key]: event.target.value }))} />{fieldError(key)}
        </label>;
      })}
      <label>{caption('Unit cost', !item || item.unit_cost != null)}<input {...controls('unitCost', 'Unit cost', !item || item.unit_cost != null)}
        inputMode="decimal" placeholder="Enter unit cost" defaultValue={item?.unit_cost ?? ''} />{fieldError('unitCost')}</label>
      <label>Reorder level<input {...controls('reorderLevel', 'Reorder level')} inputMode="numeric"
        placeholder="Enter reorder level" defaultValue={item?.reorder_level ?? ''} />{fieldError('reorderLevel')}</label>
      {item && <label>Status<select {...controls('active', 'Status')} defaultValue={String(Boolean(item.active))}><option value="true">Active</option><option value="false">Archived</option></select>{fieldError('active')}</label>}
      <label className="full">Description<textarea {...controls('description', 'Description')} placeholder="Enter product description"
        defaultValue={item?.description} />{fieldError('description')}</label>
    </div>
    <div className="actions"><Link className="button" to={item ? base + '/' + item.id : back} state={{ back }}>Cancel</Link>
      <button className="primary" disabled={confirmation.busy}>{item ? 'Save Product Changes' : 'Save product'}</button></div>
```

### `frontend/src/operations.jsx`

#### Before (1,7)

```jsx
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Table, number, reportFieldError, useConfirmation } from './ui.jsx';

function useSubmission() {
  const [busy, setBusy] = useState(false);
```

#### After

```jsx
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Table, number, useConfirmation } from './ui.jsx';
import { passwordError, textError, useFieldValidation, usernameError } from './form-validation.jsx';

function useSubmission() {
  const [busy, setBusy] = useState(false);
```

#### Before (84,6)

```jsx

export function Settings({ user }) {
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  return <Page title="Settings">
    <section className="panel"><h2>Account details</h2><dl className="specs">
```

#### After

```jsx

export function Settings({ user }) {
  const confirmation = useConfirmation();
  const validation = useFieldValidation();
  const [message, setMessage] = useState('');
  return <Page title="Settings">
    <section className="panel"><h2>Account details</h2><dl className="specs">
```

#### Before (91,23)

```jsx
      {user.name && <div><dt>Display name</dt><dd>{user.name}</dd></div>}
      <div><dt>Role</dt><dd>{user.role === 'admin' ? 'Administrator' : 'Inventory staff'}</dd></div>
    </dl></section>
    <form className="panel stack spaced" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      setMessage('');
      if (body.replacement !== body.confirmation) return reportFieldError(form, 'confirmation', 'The new passwords do not match.');
      confirmation.review({
        title: 'Change Password', message: 'Update your password? Other sessions will be signed out.', confirmLabel: 'Update Password',
      }, async () => {
        await api('/account/password', { method: 'PUT', body: { current: body.current, replacement: body.replacement } });
        form.reset();
        setMessage('Password updated. Other sessions have been signed out.');
      });
    }}><h2>Change password</h2><div className="form-grid">
      <label className="full">Current password<input name="current" type="password" required maxLength="128" autoComplete="current-password" /></label>
      <label>New password<input name="replacement" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
      <label>Confirm new password<input name="confirmation" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
    </div><Notice message={message} /><div className="actions"><button className="primary" disabled={confirmation.busy}>Update password</button></div></form>
    {confirmation.dialog}
  </Page>;
```

#### After

```jsx
      {user.name && <div><dt>Display name</dt><dd>{user.name}</dd></div>}
      <div><dt>Role</dt><dd>{user.role === 'admin' ? 'Administrator' : 'Inventory staff'}</dd></div>
    </dl></section>
    <form className="panel stack spaced" ref={validation.form} noValidate onChange={validation.clearField} onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      setMessage('');
      validation.clear();
      const currentError = passwordError(body.current);
      if (currentError) return validation.invalid('current', currentError);
      const replacementError = passwordError(body.replacement, true);
      if (replacementError) return validation.invalid('replacement', replacementError);
      if (body.replacement !== body.confirmation) return validation.invalid('confirmation', 'The new passwords do not match.');
      confirmation.review({
        title: 'Change Password', message: 'Update your password? Other sessions will be signed out.', confirmLabel: 'Update Password',
        onFieldError: validation.invalid,
      }, async () => {
        try { await api('/account/password', { method: 'PUT', body: { current: body.current, replacement: body.replacement } }); }
        catch (error) {
          if (error.status === 400 && error.message === 'The current password is incorrect.') error.field = 'current';
          throw error;
        }
        form.reset();
        setMessage('Password updated. Other sessions have been signed out.');
      });
    }}><h2>Change password</h2><div className="form-grid">
      <label className="full">Current password<input {...validation.input('current')} type="password" required autoComplete="current-password" />
        {validation.message('current')}</label>
      <label>New password<input {...validation.input('replacement')} type="password" required minLength="12" autoComplete="new-password" />
        {validation.message('replacement')}</label>
      <label>Confirm new password<input {...validation.input('confirmation')} type="password" required autoComplete="new-password" />
        {validation.message('confirmation')}</label>
    </div><Notice message={message} /><div className="actions"><button className="primary" disabled={confirmation.busy}>Update password</button></div></form>
    {confirmation.dialog}
  </Page>;
```

#### Before (116,6)

```jsx
export function Users({ user }) {
  const state = useData('/users');
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  function changeStatus(row) {
    setMessage('');
```

#### After

```jsx
export function Users({ user }) {
  const state = useData('/users');
  const confirmation = useConfirmation();
  const validation = useFieldValidation();
  const [message, setMessage] = useState('');
  function changeStatus(row) {
    setMessage('');
```

#### Before (132,26)

```jsx
    });
  }
  return <Page title="Users" detail="Manage administrator and inventory staff accounts.">
    <form className="panel stack" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      setMessage('');
      if (!/^[a-z0-9._-]+$/i.test(body.username.trim())) {
        return reportFieldError(form, 'username', 'Use letters, numbers, dots, underscores, or hyphens.');
      }
      confirmation.review({
        title: 'Add Account', message: 'Create this account?', confirmLabel: 'Create Account', children: <p>{body.username}</p>,
      }, async () => {
        await api('/users', { body, method: 'POST' });
        form.reset(); state.retry();
        setMessage('Created ' + body.username + '.');
      });
    }}><h2>Add account</h2><div className="form-grid">
      <label>Username<input name="username" required maxLength="80" autoComplete="off" /></label>
      <label>Display name<input name="displayName" maxLength="160" /></label>
      <label>Temporary password<input name="password" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
      <label>Role<select name="role"><option value="staff">Inventory staff</option><option value="admin">Administrator</option></select></label>
    </div><div className="actions"><button className="primary" disabled={confirmation.busy}>Create account</button></div></form>
    <div className="panel spaced"><Notice message={message} />
      <Data state={state}>{data => <Table label="User accounts" columns={['Username', 'Display name', 'Role','Status','Actions']}
```

#### After

```jsx
    });
  }
  return <Page title="Users" detail="Manage administrator and inventory staff accounts.">
    <form className="panel stack" ref={validation.form} noValidate onChange={validation.clearField} onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      setMessage('');
      validation.clear();
      const nameError = usernameError(body.username);
      if (nameError) return validation.invalid('username', nameError);
      const displayError = textError(body.displayName, 'Display name', 160);
      if (displayError) return validation.invalid('displayName', displayError);
      const secretError = passwordError(body.password, true);
      if (secretError) return validation.invalid('password', secretError);
      if (!['staff', 'admin'].includes(body.role)) return validation.invalid('role', 'Choose a user role.');
      confirmation.review({
        title: 'Add Account', message: 'Create this account?', confirmLabel: 'Create Account', children: <p>{body.username}</p>,
        onFieldError: validation.invalid,
      }, async () => {
        try { await api('/users', { body, method: 'POST' }); }
        catch (error) {
          if (error.status === 409 && !error.field) error.field = 'username';
          throw error;
        }
        form.reset(); state.retry();
        setMessage('Created ' + body.username + '.');
      });
    }}><h2>Add account</h2><div className="form-grid">
      <label>Username<input {...validation.input('username')} required autoComplete="off" />{validation.message('username')}</label>
      <label>Display name<input {...validation.input('displayName')} />{validation.message('displayName')}</label>
      <label>Temporary password<input {...validation.input('password')} type="password" required minLength="12" autoComplete="new-password" />
        {validation.message('password')}</label>
      <label>Role<select {...validation.input('role')} required><option value="staff">Inventory staff</option>
        <option value="admin">Administrator</option></select>{validation.message('role')}</label>
    </div><div className="actions"><button className="primary" disabled={confirmation.busy}>Create account</button></div></form>
    <div className="panel spaced"><Notice message={message} />
      <Data state={state}>{data => <Table label="User accounts" columns={['Username', 'Display name', 'Role','Status','Actions']}
```

### `frontend/src/posting.jsx`

#### Before (1,7)

```jsx
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Data, Notice, Page, movementNames, reportFieldError, useConfirmation } from './ui.jsx';

const cutoverCalendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
const postingReview = {
```

#### After

```jsx
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Data, Notice, Page, movementNames, useConfirmation } from './ui.jsx';
import { calendarDate, textError, useFieldValidation, wholeNumber } from './form-validation.jsx';

const cutoverCalendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
const postingReview = {
```

#### Before (17,7)

```jsx
  return { key: crypto.randomUUID(), product, locationId: '', quantity: '' };
}

function ProductPicker({ selected, onSelect, index }) {
  const [search, setSearch] = useState('');
  const results = useData('/products?' + new URLSearchParams({ q: search, active: true }));
  return <div className="product-picker">
```

#### After

```jsx
  return { key: crypto.randomUUID(), product, locationId: '', quantity: '' };
}

function ProductPicker({ selected, onSelect, index, input, message }) {
  const [search, setSearch] = useState('');
  const results = useData('/products?' + new URLSearchParams({ q: search, active: true }));
  return <div className="product-picker">
```

#### Before (26,25)

```jsx
    </div> : <><label>Find product<input aria-label={'Find product on line ' + index} type="search" value={search}
      onChange={event => setSearch(event.target.value)} placeholder="Search SKU or name" maxLength="200" />
    </label><Notice error={results.error} />
      <label>Product<select aria-label={'Product on line ' + index} value="" required
        onChange={event => onSelect(results.data.products.find(item => item.id === Number(event.target.value)))}>
        <option value="">{results.data ? 'Select product' : 'Loading products…'}</option>
        {results.data?.products.map(item => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}
      </select></label>
    </>}
  </div>;
}

function Availability({ product, location }) {
  const state = useData('/products/' + product.id);
  return <div className="availability" aria-live="polite">
    {state.error || (state.data
      ? 'Available: ' + (state.data.stock.find(row => row.location === location && row.active !== 0 && row.has_movement !== 0)?.quantity ?? 0) +
        ' ' + (product.stock_unit || 'pieces')
      : 'Checking availability…')}
  </div>;
}

export function Posting({ kind, initialProduct, title, action, onPosted }) {
  const lookups = useData('/lookups');
  const [lines, setLines] = useState(() => [newLine(initialProduct)]);
```

#### After

```jsx
    </div> : <><label>Find product<input aria-label={'Find product on line ' + index} type="search" value={search}
      onChange={event => setSearch(event.target.value)} placeholder="Search SKU or name" maxLength="200" />
    </label><Notice error={results.error} />
      <label>Product<select {...input} aria-label={'Product on line ' + index} value="" required
        onChange={event => onSelect(results.data.products.find(item => item.id === Number(event.target.value)))}>
        <option value="">{results.data ? 'Select product' : 'Loading products…'}</option>
        {results.data?.products.map(item => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}
      </select>{message}</label>
    </>}
  </div>;
}

function Availability({ product, locationId, lineKey, snapshots }) {
  const state = useData('/products/' + product.id);
  useEffect(() => {
    snapshots.current.set(lineKey, { productId: product.id, data: state.data, error: state.error });
    return () => { snapshots.current.delete(lineKey); };
  }, [lineKey, product.id, snapshots, state.data, state.error]);
  const stock = recordedBalance(state.data, locationId);
  return <div className="availability" aria-live="polite">
    {state.error || (state.data
      ? 'Available: ' + (stock && stock.active !== 0 && stock.has_movement !== 0 ? stock.quantity : 0) +
        ' ' + (product.stock_unit || 'pieces')
      : 'Checking availability…')}
    {(state.error || state.data) && <button type="button" onClick={state.retry}>Refresh availability</button>}
  </div>;
}

function recordedBalance(snapshot, locationId) {
  return snapshot?.stock.find(row => String(row.id) === locationId);
}

export function Posting({ kind, initialProduct, title, action, onPosted }) {
  const lookups = useData('/lookups');
  const [lines, setLines] = useState(() => [newLine(initialProduct)]);
```

#### Before (52,6)

```jsx
  const [retry, setRetry] = useState(null);
  const [result, setResult] = useState('');
  const confirmation = useConfirmation();

  function update(key, data) {
    setLines(previous => previous.map(line => line.key === key ? { ...line, ...data } : line));
```

#### After

```jsx
  const [retry, setRetry] = useState(null);
  const [result, setResult] = useState('');
  const confirmation = useConfirmation();
  const validation = useFieldValidation();
  const snapshots = useRef(new Map());

  function update(key, data) {
    setLines(previous => previous.map(line => line.key === key ? { ...line, ...data } : line));
```

#### Before (59,14)

```jsx
  function review(event, locations) {
    event.preventDefault();
    setResult('');
    if (kind === 'out' && !form.reason.trim()) return reportFieldError(event.currentTarget, 'reason', 'Enter a reason for issuing stock.');
    const pairs = new Set();
    for (const line of lines) {
      if (!line.product) return;
      if (!/^\d+$/.test(line.quantity)) return reportFieldError(event.currentTarget, 'quantity-' + line.key, 'Enter a whole number.');
      const pair = line.product.id + ':' + line.locationId;
      if (pairs.has(pair)) return reportFieldError(event.currentTarget, 'quantity-' + line.key, 'Combine duplicate product and location lines.');
      pairs.add(pair);
    }
    const body = { kind, ...form, lines: lines.map(line => ({
      productId: line.product.id, locationId: Number(line.locationId), quantity: Number(line.quantity),
```

#### After

```jsx
  function review(event, locations) {
    event.preventDefault();
    setResult('');
    validation.clear();
    if (kind === 'opening' && !calendarDate(form.effectiveDate, '1000-01-01', cutoverCalendar.format(new Date()))) {
      return validation.invalid('effectiveDate', 'Enter a valid opening date on or before today.');
    }
    for (const [key, label, limit, required] of [['reference', 'Reference', 120, false], ['reason', 'Reason', 500, kind === 'out']]) {
      const error = textError(form[key], label, limit, required);
      if (error) return validation.invalid(key, error);
    }
    const pairs = new Set();
    for (const line of lines) {
      const quantityField = 'quantity-' + line.key;
      if (!line.product) return validation.invalid('product-' + line.key, 'Select a product.');
      if (line.product.active === 0 || line.product.active === false) return validation.invalid(quantityField, 'Select an active product.');
      if (!locations.some(location => String(location.id) === line.locationId && location.active)) {
        return validation.invalid('location-' + line.key, 'Select an active location.');
      }
      const minimum = kind === 'opening' ? 0 : 1;
      if (!wholeNumber(line.quantity, minimum, 2147483647)) {
        return validation.invalid(quantityField, 'Enter a whole number from ' + minimum + ' to 2,147,483,647.');
      }
      const pair = line.product.id + ':' + line.locationId;
      if (pairs.has(pair)) return validation.invalid(quantityField, 'Combine duplicate product and location lines.');
      pairs.add(pair);
      const snapshot = snapshots.current.get(line.key);
      if (snapshot?.productId === line.product.id && snapshot.data?.active === 0) {
        return validation.invalid(quantityField, 'Select an active product.');
      }
      if (kind === 'opening' || kind === 'out') {
        if (snapshot?.productId !== line.product.id || !snapshot.data) return validation.invalid(quantityField,
          snapshot?.error ? 'Refresh availability before reviewing this line.' : 'Wait for availability to finish loading.');
        const stock = recordedBalance(snapshot.data, line.locationId);
        if (kind === 'opening' && stock && (Number(stock.has_movement) === 1 || Number(stock.quantity) !== 0)) {
          return validation.invalid(quantityField, 'Opening Stock requires an uninitialized balance at this location.');
        }
        if (kind === 'out' && Number(line.quantity) > Number(stock?.quantity ?? 0)) {
          return validation.invalid(quantityField, 'The selected location does not have enough available stock.');
        }
      }
    }
    const body = { kind, ...form, lines: lines.map(line => ({
      productId: line.product.id, locationId: Number(line.locationId), quantity: Number(line.quantity),
```

#### Before (93,29)

```jsx
  };
  return <Page title={title || movementNames[kind]} detail={copy[kind]} action={action}>
    <Notice message={result} />
    <Data state={lookups}>{({ locations }) => locations.length ? <form className="panel stack" onSubmit={event => review(event, locations)}>
      <div className="form-grid">
        {kind === 'opening' && <label>Cutover date<input type="date" required max={cutoverCalendar.format(new Date())} value={form.effectiveDate}
          onChange={event => setForm({ ...form, effectiveDate: event.target.value })} /></label>}
        <label>Reference<input maxLength="120" value={form.reference}
          onChange={event => setForm({ ...form, reference: event.target.value })} /></label>
        <label className="full">Reason {kind !== 'out' && '(optional)'}<textarea name="reason" maxLength="500" required={kind === 'out'}
          value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} /></label>
      </div>
      {lines.map((line, index) => <fieldset key={line.key} className="line">
        <legend>Line {index + 1}</legend>
        <ProductPicker index={index + 1} selected={line.product} onSelect={product => update(line.key, { product })} />
        <label>Location<select aria-label={'Location on line ' + (index + 1)} required value={line.locationId}
          onChange={event => update(line.key, { locationId: event.target.value })}>
          <option value="">Select location</option>
          {locations.filter(location => location.active).map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select></label>
        <label>Quantity{line.product?.stock_unit ? ' (' + line.product.stock_unit + ')' : ''}<input name={'quantity-' + line.key} required type="number" min={kind === 'opening' ? 0 : 1} max="2147483647" step="1" value={line.quantity}
          onChange={event => update(line.key, { quantity: event.target.value })} /></label>
        {lines.length > 1 && <button className="remove-line" type="button" onClick={() => setLines(lines.filter(item => item.key !== line.key))}
          aria-label={'Remove line ' + (index + 1)}>Remove</button>}
        {line.product && line.locationId && <Availability product={line.product}
          location={locations.find(item => item.id === Number(line.locationId))?.name} />}
      </fieldset>)}
      <div className="actions"><button type="button" disabled={lines.length >= 100}
        onClick={() => setLines([...lines, newLine()])}>Add line</button>
```

#### After

```jsx
  };
  return <Page title={title || movementNames[kind]} detail={copy[kind]} action={action}>
    <Notice message={result} />
    <Data state={lookups}>{({ locations }) => locations.some(location => location.active) ? <form className="panel stack" ref={validation.form}
      noValidate onChange={validation.clearField} onSubmit={event => review(event, locations)}>
      <div className="form-grid">
        {kind === 'opening' && <label>Cutover date<input {...validation.input('effectiveDate')} type="date" required
          min="1000-01-01" max={cutoverCalendar.format(new Date())} value={form.effectiveDate}
          onChange={event => setForm({ ...form, effectiveDate: event.target.value })} />{validation.message('effectiveDate')}</label>}
        <label>Reference<input {...validation.input('reference')} value={form.reference}
          onChange={event => setForm({ ...form, reference: event.target.value })} />{validation.message('reference')}</label>
        <label className="full">Reason {kind !== 'out' && '(optional)'}<textarea {...validation.input('reason')} required={kind === 'out'}
          value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} />{validation.message('reason')}</label>
      </div>
      {lines.map((line, index) => <fieldset key={line.key} className="line">
        <legend>Line {index + 1}</legend>
        <ProductPicker index={index + 1} selected={line.product} onSelect={product => { validation.clear(); update(line.key, { product }); }}
          input={validation.input('product-' + line.key)} message={validation.message('product-' + line.key)} />
        <label>Location<select {...validation.input('location-' + line.key)} aria-label={'Location on line ' + (index + 1)} required value={line.locationId}
          onChange={event => update(line.key, { locationId: event.target.value })}>
          <option value="">Select location</option>
          {locations.filter(location => location.active).map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select>{validation.message('location-' + line.key)}</label>
        <label>Quantity{line.product?.stock_unit ? ' (' + line.product.stock_unit + ')' : ''}<input
          {...validation.input('quantity-' + line.key)} required inputMode="numeric" value={line.quantity}
          onChange={event => update(line.key, { quantity: event.target.value })} />{validation.message('quantity-' + line.key)}</label>
        {lines.length > 1 && <button className="remove-line" type="button" onClick={() => setLines(lines.filter(item => item.key !== line.key))}
          aria-label={'Remove line ' + (index + 1)}>Remove</button>}
        {line.product && line.locationId && <Availability product={line.product} locationId={line.locationId}
          lineKey={line.key} snapshots={snapshots} />}
      </fieldset>)}
      <div className="actions"><button type="button" disabled={lines.length >= 100}
        onClick={() => setLines([...lines, newLine()])}>Add line</button>
```

### `frontend/test/account.spec.js`

#### Before (111,6)

```js
  await create.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Username').fill('new-staff');
  await create.click();
  const account = page.getByRole('dialog', { name: 'Add Account' });
  await account.getByRole('button', { name: 'Cancel' }).click();
```

#### After

```js
  await create.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Username').fill('new-staff');
  const longPassword = 'p'.repeat(129);
  await page.getByLabel('Temporary password').fill(longPassword);
  await create.click();
  await expect(page.getByLabel('Temporary password')).toHaveValue(longPassword);
  await expect(page.getByLabel('Temporary password')).toHaveAccessibleDescription('Use a password with 12 to 128 characters.');
  await page.getByLabel('Temporary password').fill('test-password-123');
  await create.click();
  const account = page.getByRole('dialog', { name: 'Add Account' });
  await account.getByRole('button', { name: 'Cancel' }).click();
```

### `shared/product-validation.js`

#### Before (23,6)

```js
  ['other', 'Other', dimensionKeys],
].map(([id, name, fields, planar = false]) => ({ id, name, fields, planar }));

export function dimensionLabel(form, key) {
  if (form === 'angle_bar' && key === 'width_mm') return 'First leg';
  if (form === 'round_pipe' && key === 'diameter_mm') return 'Outside diameter';
```

#### After

```js
  ['other', 'Other', dimensionKeys],
].map(([id, name, fields, planar = false]) => ({ id, name, fields, planar }));

export function catalogueMaterialForm(value) {
  return productForms.find(form => form.id === value || form.name === value);
}

export function catalogueGeometryError(form, tracking, grade, dimensions, previous = null) {
  const canonical = catalogueMaterialForm(form)?.id;
  if (canonical && canonical !== form && previous?.material_form === form && !tracking) {
    return geometryError(canonical, false, grade, dimensions, { ...previous, material_form: canonical });
  }
  return geometryError(form, tracking, grade, dimensions, previous);
}

export function dimensionLabel(form, key) {
  if (form === 'angle_bar' && key === 'width_mm') return 'First leg';
  if (form === 'round_pipe' && key === 'diameter_mm') return 'Outside diameter';
```

## Complete new source and test files

### `frontend/src/form-validation.jsx`

```jsx
import { useId, useRef, useState } from 'react';

export function useFieldValidation() {
  const form = useRef(null);
  const id = useId();
  const [error, setError] = useState(null);

  function invalid(name, message) {
    setError({ name, message });
    requestAnimationFrame(() => form.current?.elements.namedItem(name)?.focus());
  }

  return {
    form, invalid,
    clear: () => setError(null),
    clearField: event => { if (event.target.name === error?.name) setError(null); },
    input: name => ({ name, 'aria-invalid': error?.name === name || undefined,
      'aria-describedby': error?.name === name ? id : undefined }),
    message: name => error?.name === name ? <small id={id} className="field-error" role="alert">{error.message}</small> : null,
  };
}

export function textError(value, label, max, required = false) {
  const length = value.trim().length;
  if (!length && required) return 'Enter ' + label.toLowerCase() + '.';
  if (length > max) return label + ' must contain at most ' + max + ' characters.';
}

export function wholeNumber(value, min, max) {
  return (min < 0 ? /^-?\d+$/ : /^\d+$/).test(value) && Number(value) >= min && Number(value) <= max;
}

export function calendarDate(value, min, max) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < min || value > max) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function usernameError(value) {
  return textError(value, 'Username', 80, true) ||
    (!/^[a-z0-9._-]+$/i.test(value.trim()) ? 'Use letters, numbers, dots, underscores, or hyphens.' : undefined);
}

export function passwordError(value, creating = false) {
  if (!value || value.length > 128 || (creating && value.length < 12)) {
    return creating ? 'Use a password with 12 to 128 characters.' : 'Enter your password (up to 128 characters).';
  }
}
```

### `frontend/test/frontend-validation.spec.js`

```js
import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated validation fixtures.');

const user = { id: 1, username: 'fixture-admin', name: 'Fixture Admin', role: 'admin' };
const lookups = { categories: [{ id: 1, name: 'Parts', active: 1 }],
  locations: [{ id: 1, name: 'Rack A', active: 1 }, { id: 2, name: 'Closed rack', active: 0 }] };

test('recorded material forms expose valid dimensions and keep their exact stored names', async ({ page }) => {
  const rows = [
    { id: 1, sku: 'OTHER', name: 'Recorded Other', material_form: 'Other', diameter_mm: '20.000' },
    { id: 2, sku: 'BAR', name: 'Recorded bar', material_form: 'Round Bar', diameter_mm: '20.000', length_mm: '300.000' },
    { id: 3, sku: 'NULL', name: 'Optional specifications', material_form: null },
  ].map(row => ({ ...row, category_id: 1, stock_unit: 'pieces', active: 1, unit_cost: null, stock: [] }));
  const writes = [];
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: user });
    if (path === '/api/lookups') return route.fulfill({ json: lookups });
    if (path === '/api/inventory') return route.fulfill({ json: { products: [] } });
    if (path === '/api/movements/history') return route.fulfill({ json: { movements: [], hasNext: false } });
    const [, id] = path.match(/^\/api\/products\/(\d+)$/) || [];
    if (req.method() === 'PUT') {
      writes.push(req.postDataJSON());
      return route.fulfill({ status: 204 });
    }
    if (id) return route.fulfill({ json: rows[Number(id) - 1] });
    throw new Error('Unexpected path ' + path);
  });
  for (const row of rows) {
    await page.goto(new URL('/products/' + row.id + '/edit', origin).href);
    await expect(page.getByLabel('Material form')).toHaveValue(row.material_form ?? '');
    if (row.material_form) {
      await expect(page.getByLabel('Diameter (mm)')).toHaveValue('20.000');
      await page.getByLabel('Diameter (mm)').fill('0');
      await page.getByRole('button', { name: 'Save Product Changes' }).click();
      await expect(page.getByLabel('Diameter (mm)')).toHaveAttribute('aria-invalid', 'true');
      await page.getByLabel('Diameter (mm)').fill('22.125');
    } else {
      await expect(page.getByLabel('Diameter (mm)')).toHaveCount(0);
      await page.getByLabel('Description').fill('Optional fields remain blank');
    }
    await expect(page.getByLabel('Unit cost')).toHaveValue('');
    await page.getByRole('button', { name: 'Save Product Changes' }).click();
    await page.getByRole('dialog', { name: 'Confirm Changes' }).getByRole('button', { name: 'Save Changes' }).click();
    await expect(page).toHaveURL(new URL('/products/' + row.id, origin).href);
  }
  expect(writes.map(row => row.materialForm)).toEqual(['Other', 'Round Bar', '']);
  expect(writes.slice(0, 2).map(row => row.diameter_mm)).toEqual(['22.125', '22.125']);
  expect(writes[2]).not.toHaveProperty('diameter_mm');
});

test('Product Master preserves an overlong paste and maps duplicate SKU feedback without losing edits', async ({ page }) => {
  let posts = 0;
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/session') return route.fulfill({ json: user });
    if (path === '/api/lookups') return route.fulfill({ json: lookups });
    if (path === '/api/products' && req.method() === 'POST') {
      posts++;
      return route.fulfill({ status: 409, json: { error: 'That SKU already exists.', field: 'sku' } });
    }
    throw new Error('Unexpected path ' + path);
  });
  await page.goto(new URL('/products/new', origin).href);
  const sku = page.getByLabel('SKU', { exact: true });
  const save = page.getByRole('button', { name: 'Save product', exact: true });
  const long = 'X'.repeat(51);
  await sku.fill(long);
  await save.click();
  await expect(sku).toHaveValue(long);
  await expect(sku).toHaveAttribute('aria-invalid', 'true');
  await sku.fill('DUPLICATE');
  await page.getByLabel('Product name', { exact: true }).fill('Original draft');
  await page.getByLabel('Category', { exact: true }).selectOption('1');
  await page.getByLabel('Default storage location').selectOption('1');
  await page.getByLabel('Material form').selectOption('other');
  await page.getByLabel('Unit', { exact: true }).selectOption('pieces');
  await page.getByLabel('Unit cost').fill('0');
  await page.getByLabel('Quantity', { exact: true }).fill('21474836470');
  await save.click();
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveValue('21474836470');
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Quantity', { exact: true }).fill('0');
  await save.click();
  await page.getByRole('dialog', { name: 'Add Product' }).getByRole('button', { name: 'Add Product', exact: true }).click();
  await expect(sku).toHaveAccessibleDescription('That SKU already exists.');
  await expect(page.getByLabel('Product name', { exact: true })).toHaveValue('Original draft');
  expect(posts).toBe(1);
});

test('stock forms reject ineligible balances and keep one request identity after a conflict', async ({ page }) => {
  const requests = [];
  const product = { id: 3, sku: 'STOCK', name: 'Stock fixture', active: 1, stock_unit: 'pieces' };
  await page.route('**/api/**', async route => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const json = data => route.fulfill({ json: data });
    if (pathname === '/api/session') return json(user);
    if (pathname === '/api/lookups') return json(lookups);
    if (pathname === '/api/products') return json({ products: [product], total: 1 });
    if (pathname === '/api/products/3') return json({ ...product, stock: [{ id: 1, location: 'Rack A', active: 1, has_movement: 1, quantity: 2 }] });
    if (pathname === '/api/movements' && req.method() === 'POST') {
      requests.push(req.postDataJSON());
      if (requests.length === 1) return route.fulfill({ status: 409, json: { error: 'Insufficient stock after concurrent posting.' } });
      return route.fulfill({ status: 201, json: { id: '81', reference: 'OUT-000081' } });
    }
    if (pathname === '/api/movements' && searchParams.has('kind')) return json({ movements: [], hasNext: false });
    throw new Error('Unexpected path ' + pathname);
  });
  const review = page.getByRole('button', { name: 'Review posting' });
  const fillLine = async (line, amount) => {
    await page.getByLabel('Product on line ' + line, { exact: true }).selectOption('3');
    await page.getByLabel('Location on line ' + line).selectOption('1');
    await page.getByRole('group', { name: 'Line ' + line, exact: true }).getByLabel(/Quantity/).fill(amount);
  };
  await page.goto(new URL('/stock-in?type=opening', origin).href);
  await page.getByLabel('Cutover date').fill('2020-01-01');
  await fillLine(1, '0');
  await expect(page.getByText('Available: 2 pieces')).toBeVisible();
  await review.click();
  await expect(page.getByRole('alert')).toHaveText('Opening Stock requires an uninitialized balance at this location.');

  await page.goto(new URL('/stock-out', origin).href);
  await page.getByLabel(/Reason/).fill('Workshop');
  await fillLine(1, '3');
  await expect(page.getByText('Available: 2 pieces')).toBeVisible();
  await review.click();
  await expect(page.getByRole('alert')).toHaveText('The selected location does not have enough available stock.');
  await page.getByRole('group', { name: 'Line 1', exact: true }).getByLabel(/Quantity/).fill('1');
  await page.getByRole('button', { name: 'Add line' }).click();
  await fillLine(2, '1');
  await review.click();
  await expect(page.getByRole('alert')).toHaveText('Combine duplicate product and location lines.');
  await page.getByRole('button', { name: 'Remove line 2' }).click();
  await review.click();
  const confirm = page.getByRole('dialog', { name: 'Confirm Stock Out' });
  const post = confirm.getByRole('button', { name: 'Confirm Stock Out' });
  await post.evaluate(button => { button.click(); button.click(); });
  await expect(confirm.getByRole('alert')).toContainText('Insufficient stock');
  expect(requests).toHaveLength(1);
  await post.click();
  await expect(page.getByRole('status').filter({ hasText: 'OUT-000081' })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].requestId).toBe(requests[1].requestId);
});

test('invalid report dates and workbook sizes never issue their requests', async ({ page }) => {
  const calls = [];
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = data => route.fulfill({ json: data });
    calls.push(path);
    if (path === '/api/session') return json(user);
    if (path === '/api/lookups') return json(lookups);
    if (path.startsWith('/api/reports/')) return json({ title: 'Report fixture', generatedAt: '2026-12-12T01:00:00Z', page: 1,
      pageSize: 25, total: 0, rows: [], appliedFilters: [], metrics: [], groups: [] });
    if (path === '/api/inventory-excel/batches') return json({ batches: [], hasNext: false });
    if (path === '/api/inventory-excel/workbook') return json({ format: 'xlsx', sheets: [
      { name: 'Fixture', rowCount: 2, headers: [{ row: 1, cells: [{ column: 1, value: 'SKU' }] }] },
    ] });
    throw new Error('Unexpected path ' + path);
  });
  await page.goto(new URL('/reports', origin).href);
  await page.getByLabel('Report Type').selectOption('movements');
  await expect(page.getByText('No records match this report.')).toBeVisible();
  const count = calls.filter(path => path === '/api/reports/movements/data').length;
  await page.getByLabel('From Date').fill('2020-01-02');
  await page.getByLabel('To Date').fill('2020-01-01');
  await page.getByRole('button', { name: 'Apply Filters' }).click();
  await expect(page.getByLabel('To Date')).toHaveAccessibleDescription('To Date must be on or after From Date.');
  expect(calls.filter(path => path === '/api/reports/movements/data')).toHaveLength(count);
  await expect(page.getByRole('button', { name: 'Print Preview' })).toBeDisabled();

  await page.goto(new URL('/import', origin).href);
  const file = page.getByLabel('Excel workbook');
  const inspect = page.getByRole('button', { name: 'Inspect workbook' });
  for (const [name, size] of [['empty.xlsx', 0], ['oversize.xlsx', 4 * 1024 * 1024 + 1], ['wrong.csv', 1]]) {
    await file.setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.alloc(size) });
    await inspect.click();
    await expect(page.getByRole('alert')).toContainText('nonempty .xlsx or .xlsm workbook');
  }
  expect(calls.filter(path => path === '/api/inventory-excel/workbook')).toHaveLength(0);
  await file.setInputFiles({ name: 'valid.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(4 * 1024 * 1024) });
  await inspect.click();
  await expect(page.getByLabel('Worksheet')).toHaveValue('Fixture');
  expect(calls.filter(path => path === '/api/inventory-excel/workbook')).toHaveLength(1);
});
```
