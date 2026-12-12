# JAVAPRO inventory validation and data integrity

## Implementation and defects corrected

- Add and Edit Product now validate field types, decimal syntax, dropdown values, and inventory-dependent changes. New products require an active category, an active default location, an approved material form and unit, and a unit cost. Existing legacy selections can be retained during metadata maintenance. New or changed selections must meet current rules. MySQL's unique SKU index resolves concurrent conflicts and the API returns a field-specific error. Exact imported SKU text is preserved when untouched.
- Required fields have a visible marker. Invalid fields show a focused inline error and preserve entered values. The editor maps server validation errors back to the field and preserves confirmation, duplicate-click protection, and separate stock adjustments.
- The shared material form rules handle sheet and plate, round, flat and square bars, round pipe, square and rectangular tubes, angle bar, and Other. Angle first leg uses width_mm and the second leg uses second_leg_mm. Square tubes use outside width and wall thickness, with compatible historic square heights preserved. Hollow walls must be less than half each applicable supplied outside dimension. Angle thickness must be smaller than each supplied leg. Remnant tracking requires all supported dimensions and a grade. Tracked Stock Out verifies geometry before creating issue units. Edits preserve hidden specifications and reject incompatible saved dimensions on a form change until explicitly cleared. Unit changes are blocked once inventory is initialized or posted. Specification changes are blocked after individually tracked issues or remnants exist.
- Movement request allowlists reject unsupported fields, fractional count quantities, and cutover dates on ordinary Stock In and Stock Out. Stock balances still change through the shared engine. Repeated opening stock, insufficient stock, stale versions, concurrent and duplicate writes, rollback, and audit behavior remain covered by regression tests. Material Returns, remnant creation, and reversals remain gated.
- Product search had counted stock from inactive locations and shown zero for uninitialized products. Its available balance now uses the same calculation as Main Inventory. Product Details retains recorded balances and labels inactive and uninitialized locations. Browser response validation checks catalogue, inventory, Dashboard and movement payloads before rendering, including balance pairs, quantity ranges, timestamps, counts and decimal costs.
- Existing Category, Location, Login, Account, Password, Search and Reports entry points were inspected. The API now rejects unexpected fields on applicable catalogue, account, and posting requests. The existing parameterized queries, 128 KiB JSON limit, strict session cookies, session expiry, administrator checks, safe React text rendering and no-store responses were retained. Unsafe browser requests from other origins are rejected when browser Fetch Metadata identifies them as same-site or cross-site. Error responses use approved messages and field keys. Customer and Excel workflows remain pending in the current frontend.

## Limits and database decisions

| Field | Application rule | Current MySQL column |
| --- | --- | --- |
| SKU | 50 characters, trimmed, exact characters retained, unique under the database collation | VARCHAR(80), unique |
| Product name | 150 characters | VARCHAR(200) |
| Material grade | 100 characters, required for remnant tracking | VARCHAR(120), nullable |
| Machinery | 150 characters | VARCHAR(250), NOT NULL |
| Description | 500 characters | VARCHAR(500), NOT NULL |
| Material form / Unit | Existing approved values | VARCHAR(50) nullable / VARCHAR(30) NOT NULL |
| Default location | Required on creation. Existing unassigned locations can remain unassigned during an edit | INT UNSIGNED, nullable FK |
| Dimensions | Positive, up to 11 whole digits and 3 decimal places | DECIMAL(14,3), nullable |
| Unit cost | Required on creation, non-negative with up to 12 whole digits and 2 decimal places for new or changed costs. Existing four-decimal and absent costs are preserved | DECIMAL(16,4), nullable |
| Reorder level | Optional, 0 to 4,294,967,295, whole numbers | INT UNSIGNED, nullable |
| Quantity | Omitted or zero registration stays Not Initialized. Positive registration posts Stock In. Approved units are count-based. Individual movement magnitude is limited to 2,147,483,647, balances to 4,294,967,295 | INT movement delta, INT UNSIGNED balance |

Eligible absent optional fields use NULL. Description and Machinery retain the schema's empty-string default. No decimal stock units or boxes were introduced because the existing ledger stores whole units and has no quantity-per-box field. Application limits leave existing longer imported values intact when unchanged. No schema or grant changes require approval for this scope.

## Verification

| Command | Result |
| --- | --- |
| `npm.cmd test` | 33 passed, 2 opt-in suites skipped |
| `npm.cmd run test:e2e -- --workers=2` with `INVENTORY_ACCOUNT_TEST_URL=http://127.0.0.1:3001` | 20 frontend unit cases and 17 browser cases passed across three viewports, with 13 browser cases skipped for credentials or viewport scope. Browser API responses used isolated fixtures. |
| `node scripts/test-product-stock-mysql.mjs` with `JAVAPRO_MYSQLD` pointing to the MySQL 26.10 executable | Passed. Authenticated API tests used disposable MySQL and covered invalid dropdowns, required cost, concurrent duplicate SKUs, legacy cost updates, tracked geometry, atomic posting, rollback, stale versions, duplicate requests, and audit records. |
| `npm.cmd run lint` and `npm.cmd run build` | Passed. ESLint used zero warnings and Vite built the production assets. |
| `npm.cmd run db:check` | Passed all 21 schema checks on live MySQL 26.10.0. |
| `git -c core.safecrlf=false diff --check` | Passed. |

A loopback HTTP check verified unsafe cross-site and same-site requests, unauthenticated posting, malformed JSON, the request-size limit, and no-store. A focused mobile browser check verified that Product Search distinguishes an initialized zero from Not Initialized. A separate read-only harness used the current catalogue and inventory routers with a test identity and exercised the frontend response validator against actual MySQL data. No standalone type check is configured. Docker is unavailable in this environment, so the two container copy additions were inspected and the Vite production build was run locally. Live browser login and the opt-in legacy Excel/reversal suite were outside this run.

## Live data reconciliation

The current readers verified 366 unique products across 15 pages, matching Product Master and Main Inventory identities and stock quantities. Product Details, Edit Product balances, Dashboard, lookup locations, global and product movement history, and filtered stock histories returned valid shapes. There were 236 In Stock, 78 Low Stock, 34 Out of Stock, and 18 Not Initialized. The 348 stock balances reconciled to the ledger with zero mismatches or orphaned pairs. The single opening movement retained its 348 lines.

The 17 inspected table fingerprints, 21 table definitions, and application grants matched between this pass's two read-only checks. The products table already had a different fingerprint from the earlier Stage 4.4 snapshot when first compared in this pass. Its count stayed at 366, and the other 16 inspected tables matched that earlier snapshot. The comparison cannot identify the cause of the earlier catalogue change. No live writes, opening import, migrations, grants, commits or pushes were performed.

## Exact files

- `Dockerfile`
- `backend/src/auth.js`
- `backend/src/catalogue.js`
- `backend/src/movements.js`
- `backend/src/server.js`
- `backend/src/validation.js`
- `backend/test/catalogue.test.js`
- `backend/test/product-stock.mysql.test.js`
- `frontend/src/api.js`
- `frontend/src/catalogue.jsx`
- `frontend/src/posting.jsx`
- `frontend/src/ProductTransactions.jsx`
- `frontend/src/styles.css`
- `frontend/src/ui.jsx`
- `frontend/test/catalogue.spec.js`
- `frontend/test/inventory-refinement.spec.js`
- `frontend/test/live-data-transition.spec.js`
- `frontend/test/product-transactions.spec.js`
- `shared/product-validation.js` (new)
- `docs/inventory-validation-development-report.md` (this report)

## Before and after

The source blocks compare the pre-task working files, including existing uncommitted work, with the delivered changes. The new shared source file is reproduced in full.

### Dockerfile

**Before**

~~~~dockerfile
RUN npm ci
COPY frontend/ frontend/
RUN npm run build

~~~~

**After**

~~~~dockerfile
RUN npm ci
COPY frontend/ frontend/
COPY shared/ shared/
RUN npm run build

~~~~

**Before**

~~~~dockerfile
RUN npm ci --omit=dev && npm cache clean --force
COPY backend/src/ backend/src/
COPY database/ database/
COPY --from=build /app/frontend/dist/ frontend/dist/
~~~~

**After**

~~~~dockerfile
RUN npm ci --omit=dev && npm cache clean --force
COPY backend/src/ backend/src/
COPY shared/ shared/
COPY database/ database/
COPY --from=build /app/frontend/dist/ frontend/dist/
~~~~

### backend/src/auth.js

**Before**

~~~~js
import { db, transaction } from './db.js';
import { consolidatedDatabase } from './schema.js';
import { HttpError, password, username } from './validation.js';

const derive = promisify(scrypt);
~~~~

**After**

~~~~js
import { db, transaction } from './db.js';
import { consolidatedDatabase } from './schema.js';
import { HttpError, password, requestFields, username } from './validation.js';

const derive = promisify(scrypt);
~~~~

**Before**

~~~~js

export async function signIn(req, res) {
  const name = username(req.body?.username);
  const value = password(req.body?.password);
~~~~

**After**

~~~~js

export async function signIn(req, res) {
  requestFields(req.body, ['username', 'password']);
  const name = username(req.body?.username);
  const value = password(req.body?.password);
~~~~

**Before**

~~~~js

export async function changePassword(req, res) {
  const current = password(req.body?.current);
  const replacement = password(req.body?.replacement, true);
~~~~

**After**

~~~~js

export async function changePassword(req, res) {
  requestFields(req.body, ['current', 'replacement']);
  const current = password(req.body?.current);
  const replacement = password(req.body?.replacement, true);
~~~~

### backend/src/catalogue.js

**Before**

~~~~js
import { db, transaction } from './db.js';
import { maxMovementQuantity, movementInput, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, productInput } from './validation.js';

const labels = {
  length_mm: 'Length', width_mm: 'Width', height_mm: 'Height', diameter_mm: 'Diameter',
  thickness_mm: 'Thickness', wall_thickness_mm: 'Wall thickness', second_leg_mm: 'Second leg',
};
const forms = [
  ['sheet', 'Sheet', ['length_mm','width_mm','thickness_mm'], true],
  ['plate', 'Plate', ['length_mm','width_mm','thickness_mm'], true],
  ['round_bar', 'Round Bar', ['length_mm','diameter_mm']],
  ['flat_bar', 'Flat Bar', ['length_mm','width_mm','thickness_mm']],
  ['square_bar', 'Square Bar', ['length_mm','width_mm']],
  ['round_pipe', 'Round Pipe', ['length_mm','diameter_mm','wall_thickness_mm']],
  ['square_tube', 'Square Tube', ['length_mm','width_mm','height_mm','wall_thickness_mm']],
  ['rectangular_tube', 'Rectangular Tube', ['length_mm','width_mm','height_mm','wall_thickness_mm']],
  ['angle_bar', 'Angle Bar', ['length_mm','width_mm','second_leg_mm','thickness_mm']],
  ['other', 'Other', Object.keys(labels)],
].map(([id, name, fields, planar = false]) => ({ id, name, fields, planar }));
const units = ['pieces', 'lengths', 'sheets', 'plates'];
const maxId = 4294967295;
const idField = (value, name) => integer(value, name, { max: maxId });
const keys = Object.keys(labels);
const fields = ['sku','name','category_id','default_location_id','description','material_form','material_grade',
  'stock_unit','remnant_tracking_enabled',...keys,'machinery','unit_cost','reorder_level'];
const lookupTables = ['categories', 'locations'];
const scaled = value => BigInt(value.split('.')[0]) * 1000n + BigInt((value.split('.')[1] || '').padEnd(3, '0'));

export function catalogueProductInput(input) {
  if (['quantity','initial_quantity','initialQuantity','stock','quantity_per_box','quantityPerBox'].some(key => Object.hasOwn(input, key))) {
    throw new HttpError(400, 'Product Master accepts catalogue fields only. Stock changes require a stock transaction.');
  }
  const base = productInput(input, { maxId, maxReorderLevel: maxId });
  const form = field(input.materialForm, 'Material form', 50, { optional: true });
  const config = forms.find(entry => entry.id === (form || 'other'));
  if (!config) throw new HttpError(400, 'Select a supported material form.');
  const unit = field(input.stockUnit, 'Unit', 30);
  if (!units.includes(unit)) throw new HttpError(400, 'Select a supported unit. Boxes require a quantity-per-box field in the database.');
  if (typeof input.remnantTracking !== 'boolean') throw new HttpError(400, 'Select a remnant tracking option.');
  if (input.remnantTracking && config.id === 'other') throw new HttpError(400, 'Select a measurable form for remnant tracking.');
  const grade = field(input.materialGrade, 'Material grade', 120, { optional: !input.remnantTracking });
  const dimensions = Object.fromEntries(keys.map(key => {
    const label = labels[key];
    const value = input[key];
    if (value == null || value === '') {
      if (input.remnantTracking && config.fields.includes(key)) throw new HttpError(400, label + ' is required for remnant tracking.');
      return [key, null];
    }
    if (!config.fields.includes(key)) throw new HttpError(400, label + ' does not apply to the selected material form.');
    if (!['number','string'].includes(typeof value) || !/^\d{1,11}(?:\.\d{1,3})?$/.test(String(value)) || !scaled(String(value))) {
      throw new HttpError(400, label + ' must be positive with up to 11 whole digits and three decimal places.');
    }
    return [key, String(value)];
  }));
  const [width, height, wall, diameter, leg, thickness] = ['width_mm','height_mm','wall_thickness_mm','diameter_mm','second_leg_mm','thickness_mm']
    .map(key => dimensions[key] && scaled(dimensions[key]));
  if (config.id === 'square_tube' && width && height && width !== height) throw new HttpError(400, 'A square tube must have equal width and height.');
  const span = config.id === 'round_pipe' ? diameter : width && height && (width < height ? width : height);
  if (wall && span && 2n * wall >= span) throw new HttpError(400, 'Wall thickness must be less than half the outside cross-section.');
  if (config.id === 'angle_bar' && width && leg && thickness && (thickness >= width || thickness >= leg)) {
    throw new HttpError(400, 'Angle thickness must be smaller than both legs.');
  }
  const location = input.locationId == null || input.locationId === '' ? null : idField(input.locationId, 'Default storage location');
  return {
    values: [field(input.sku, 'SKU', 80), base.name, base.categoryId, location, base.description, form || null, grade || null,
      unit, input.remnantTracking, ...Object.values(dimensions), base.machinery, base.unitCost, base.reorderLevel],
    category: base.categoryId, location, unit,
  };
}

async function saveProduct(connection, product, body, id = null) {
  if (id && typeof body.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
  let existing;
  if (id) {
    [[existing]] = await connection.execute('SELECT sku,name,category_id,default_location_id,stock_unit FROM products WHERE id=? FOR UPDATE', [id]);
    if (!existing) throw new HttpError(404, 'Product was not found.');
    if (body.sku === existing.sku) product.values[0] = existing.sku;
    if (body.name === existing.name) product.values[1] = existing.name;
    if (existing.stock_unit !== product.unit) {
      const [[history]] = await connection.execute('SELECT EXISTS(SELECT 1 FROM stock_movement_lines WHERE product_id=?) AS posted', [id]);
      if (Number(history.posted)) throw new HttpError(409, 'The stock unit is fixed after a stock movement is recorded.');
    }
  }
~~~~

**After**

~~~~js
import { db, transaction } from './db.js';
import { maxMovementQuantity, movementInput, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, requestFields } from './validation.js';
import { productBalances } from './stock-classification.js';
import { absent, dimensionKeys as keys, dimensionLabels as labels, geometryError, productFields, productForms as forms,
  productLimits, productUnits as units, sameDecimal } from '../../shared/product-validation.js';

const maxId = 4294967295;
const idField = (value, name) => integer(value, name, { max: maxId });
const fields = ['sku','name','category_id','default_location_id','description','material_form','material_grade',
  'stock_unit','remnant_tracking_enabled',...keys,'machinery','unit_cost','reorder_level'];
const lookupTables = ['categories', 'locations'];
const productRequestFields = [...Object.keys(productFields), ...keys, 'categoryId', 'locationId',
  'materialForm', 'stockUnit', 'remnantTracking', 'unitCost', 'reorderLevel'];

function validateField(key, validate) {
  try { return validate(); }
  catch (error) {
    if (error instanceof HttpError) error.field = key;
    throw error;
  }
}

export function catalogueProductInput(input, previous = null) {
  if (input && ['quantity','initial_quantity','initialQuantity','stock','quantity_per_box','quantityPerBox'].some(key => Object.hasOwn(input, key))) {
    throw new HttpError(400, 'Product Master accepts catalogue fields only. Stock changes require a stock transaction.');
  }
  requestFields(input, previous ? [...productRequestFields, 'active'] : productRequestFields);
  const text = (key, optional = false, old = previous?.[key]) => input[key] === old && old != null
    ? old : validateField(key, () => field(input[key], productFields[key], productLimits[key], { optional }));
  const category = validateField('categoryId', () => idField(input.categoryId, 'Category'));
  const location = absent(input.locationId) && previous && previous.default_location_id == null ? null :
    validateField('locationId', () => idField(input.locationId, 'Default storage location'));
  const form = typeof input.materialForm === 'string' ? input.materialForm.trim() : input.materialForm;
  if (!forms.some(entry => entry.id === form) && !(previous && form === (previous.material_form ?? ''))) {
    throw new HttpError(400, 'Select a supported material form.', 'materialForm');
  }
  const unit = typeof input.stockUnit === 'string' ? input.stockUnit.trim() : input.stockUnit;
  if (!units.includes(unit) && !(previous && unit === previous.stock_unit)) {
    throw new HttpError(400, 'Select a supported unit. Boxes require a quantity-per-box field in the database.', 'stockUnit');
  }
  if (typeof input.remnantTracking !== 'boolean') throw new HttpError(400, 'Select a remnant tracking option.', 'remnantTracking');
  const grade = text('materialGrade', true, previous?.material_grade);
  const dimensions = Object.fromEntries(keys.map(key => {
    const value = Object.hasOwn(input, key) ? input[key] : previous?.[key];
    if (!absent(value) && !['number', 'string'].includes(typeof value)) throw new HttpError(400, labels[key] + ' must be numeric.', key);
    return [key, absent(value) ? null : String(value).trim()];
  }));
  const geometry = geometryError(form, input.remnantTracking, grade, dimensions, previous);
  if (geometry) throw new HttpError(400, geometry[1], geometry[0]);
  const cost = absent(input.unitCost) ? null : String(input.unitCost).trim();
  const legacyCost = previous && sameDecimal(cost, previous.unit_cost);
  if ((cost != null && !['number', 'string'].includes(typeof input.unitCost)) ||
      (!legacyCost && (cost == null ? !previous || previous.unit_cost != null : !/^\d{1,12}(?:\.\d{1,2})?$/.test(cost)))) {
    throw new HttpError(400, 'Enter a non-negative unit cost with up to 12 whole digits and two decimal places.', 'unitCost');
  }
  const reorder = absent(input.reorderLevel) ? null : validateField('reorderLevel',
    () => integer(input.reorderLevel, 'Reorder level', { min: 0, max: maxId }));
  const specificationChanged = previous && (form !== (previous.material_form ?? '') ||
    grade !== (previous.material_grade ?? '') || input.remnantTracking !== Boolean(previous.remnant_tracking_enabled) ||
    keys.some(key => !sameDecimal(dimensions[key], previous[key])));
  return {
    values: [text('sku'), text('name'), category, location, text('description', true), form || null, grade || null,
      unit, input.remnantTracking, ...Object.values(dimensions), text('machinery', true), legacyCost ? previous.unit_cost : cost, reorder],
    category, location, unit, specificationChanged,
  };
}

async function writeProduct(connection, sql, args) {
  try { return await connection.execute(sql, args); }
  catch (error) {
    if (error.code === 'ER_DUP_ENTRY') error.field = 'sku';
    throw error;
  }
}

async function saveProduct(connection, product, body, id = null) {
  if (id && typeof body.active !== 'boolean') throw new HttpError(400, 'Select a product status.', 'active');
  let existing;
  if (id) {
    [[existing]] = await connection.execute('SELECT ' + fields.join(',') + ' FROM products WHERE id=? FOR UPDATE', [id]);
    if (!existing) throw new HttpError(404, 'Product was not found.');
    product = catalogueProductInput(body, existing);
    if (existing.stock_unit !== product.unit) {
      const [[history]] = await connection.execute('SELECT EXISTS(SELECT 1 FROM stock_movement_lines WHERE product_id=?) OR ' +
        'EXISTS(SELECT 1 FROM stock_balances WHERE product_id=? AND (has_movement=TRUE OR quantity>0)) AS posted', [id, id]);
      if (Number(history.posted)) throw new HttpError(409, 'The stock unit is fixed after a stock movement is recorded.', 'stockUnit');
    }
    if (product.specificationChanged) {
      const [[history]] = await connection.execute('SELECT EXISTS(' +
        'SELECT 1 FROM stock_movement_lines l JOIN material_issue_units u ON u.source_movement_line_id=l.id WHERE l.product_id=?' +
        ') OR EXISTS(SELECT 1 FROM remnants WHERE product_id=?) AS tracked', [id, id]);
      if (Number(history.tracked)) throw new HttpError(409, 'Material specifications are fixed after material is individually tracked.');
    }
  }
~~~~

**Before**

~~~~js
    if (selection === null || selection === previous) continue;
    const [[row]] = await connection.execute('SELECT id FROM ' + table + ' WHERE id=? AND active=TRUE FOR SHARE', [selection]);
    if (!row) throw new HttpError(400, 'Select an active category and, when supplied, an active storage location.');
  }
  if (id) {
    await connection.execute('UPDATE products SET ' + fields.map(key => key + '=?').join(',') + ',active=?,updated_at=UTC_TIMESTAMP() WHERE id=?',
      [...product.values, body.active, id]);
    return id;
  }
  const [result] = await connection.execute('INSERT INTO products (' + fields.join(',') + ') VALUES (' + fields.map(() => '?').join(',') + ')', product.values);
  return result.insertId;
}
~~~~

**After**

~~~~js
    if (selection === null || selection === previous) continue;
    const [[row]] = await connection.execute('SELECT id FROM ' + table + ' WHERE id=? AND active=TRUE FOR SHARE', [selection]);
    if (!row) throw new HttpError(400, table === 'categories' ? 'Select an active category.' : 'Select an active default storage location.',
      table === 'categories' ? 'categoryId' : 'locationId');
  }
  if (id) {
    await writeProduct(connection, 'UPDATE products SET ' + fields.map(key => key + '=?').join(',') + ',active=?,updated_at=UTC_TIMESTAMP() WHERE id=?',
      [...product.values, body.active, id]);
    return id;
  }
  const [result] = await writeProduct(connection, 'INSERT INTO products (' + fields.join(',') + ') VALUES (' + fields.map(() => '?').join(',') + ')', product.values);
  return result.insertId;
}
~~~~

**Before**

~~~~js
export function newProductInput({ quantity, requestId, ...body }) {
  const product = catalogueProductInput(body);
  const supplied = quantity === undefined ? 0 : quantity;
  if (typeof supplied === 'string' && !/^\d+$/.test(supplied)) throw new HttpError(400, 'Quantity must be a non-negative whole number.');
  const count = integer(supplied, 'Quantity', { min: 0, max: maxMovementQuantity });
  if (!count) return { product, body, count };
  if (!product.location) throw new HttpError(400, 'Select an active default storage location when Quantity is greater than zero.');
  return { product, body, count, requestId: movementRequestId(requestId === undefined ? randomUUID() : requestId) };
}

~~~~

**After**

~~~~js
export function newProductInput({ quantity, requestId, ...body }) {
  const product = catalogueProductInput(body);
  const supplied = quantity === undefined || quantity === '' ? 0 : quantity;
  if (typeof supplied === 'string' && !/^\d+$/.test(supplied)) throw new HttpError(400, 'Quantity must be a non-negative whole number.', 'quantity');
  const count = validateField('quantity', () => integer(supplied, 'Quantity', { min: 0, max: maxMovementQuantity }));
  const receiptId = requestId === undefined ? (count ? randomUUID() : null) : movementRequestId(requestId);
  return { product, body, count, requestId: receiptId };
}

~~~~

**Before**

~~~~js
  for (const table of lookupTables) {
    router.post('/' + table, authenticate, admin, async (req, res) => {
      const name = field(req.body?.name, 'Name', 120);
      const [result] = await db.execute('INSERT INTO ' + table + ' (name) VALUES (?)', [name]);
~~~~

**After**

~~~~js
  for (const table of lookupTables) {
    router.post('/' + table, authenticate, admin, async (req, res) => {
      requestFields(req.body, ['name']);
      const name = field(req.body?.name, 'Name', 120);
      const [result] = await db.execute('INSERT INTO ' + table + ' (name) VALUES (?)', [name]);
~~~~

**Before**

~~~~js
    router.patch('/' + table + '/:id', authenticate, admin, async (req, res) => {
      const id = idField(req.params.id, 'Entry');
      const name = field(req.body?.name, 'Name', 120);
      if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select an active or inactive status.');
~~~~

**After**

~~~~js
    router.patch('/' + table + '/:id', authenticate, admin, async (req, res) => {
      const id = idField(req.params.id, 'Entry');
      requestFields(req.body, ['name', 'active']);
      const name = field(req.body?.name, 'Name', 120);
      if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select an active or inactive status.');
~~~~

**Before**

~~~~js
    const location = req.query.location ? idField(req.query.location, 'Storage location') : null;
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const active = req.query.active === 'true' ? true : req.query.status === 'inactive' ? false : req.query.status === 'active' ? true : null;
    const sort = req.query.sort === 'name' ? 'p.name,p.sku,p.id' : 'p.sku,p.id';
~~~~

**After**

~~~~js
    const location = req.query.location ? idField(req.query.location, 'Storage location') : null;
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    if (![undefined, '', 'true', 'false'].includes(req.query.active) ||
        ![undefined, '', 'active', 'inactive'].includes(req.query.status)) throw new HttpError(400, 'Select a product status.');
    if (![undefined, '', 'sku', 'name'].includes(req.query.sort)) throw new HttpError(400, 'Select a product sort order.');
    const active = req.query.active === 'true' ? true : req.query.status === 'inactive' ? false : req.query.status === 'active' ? true : null;
    const sort = req.query.sort === 'name' ? 'p.name,p.sku,p.id' : 'p.sku,p.id';
~~~~

**Before**

~~~~js
    const [[products], [[{ total }]]] = await Promise.all([
      db.execute('SELECT p.id,p.sku,p.name,p.active,p.material_form,p.material_grade,p.stock_unit,c.name AS category,l.name AS default_location,p.machinery, ' +
        'COALESCE((SELECT SUM(b.quantity) FROM stock_balances b WHERE b.product_id=p.id),0) AS available_quantity ' +
        from + match + ' ORDER BY ' + sort + ' LIMIT 25 OFFSET ?', [...params, (page - 1) * 25]),
      db.execute('SELECT COUNT(*) AS total ' + from + match, params),
~~~~

**After**

~~~~js
    const [[products], [[{ total }]]] = await Promise.all([
      db.execute('SELECT p.id,p.sku,p.name,p.active,p.material_form,p.material_grade,p.stock_unit,c.name AS category,l.name AS default_location,p.machinery, ' +
        '(SELECT b.quantity FROM (' + productBalances + ') b WHERE b.product_id=p.id) AS available_quantity ' +
        from + match + ' ORDER BY ' + sort + ' LIMIT 25 OFFSET ?', [...params, (page - 1) * 25]),
      db.execute('SELECT COUNT(*) AS total ' + from + match, params),
~~~~

**Before**

~~~~js
  router.get('/products/:id', authenticate, async (req, res) => {
    const id = idField(req.params.id, 'Product');
    const [[product]] = await db.execute(`SELECT p.*,c.name AS category,l.name AS default_location
      FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN locations l ON l.id=p.default_location_id WHERE p.id=?`, [id]);
    if (!product) throw new HttpError(404, 'Product was not found.');
    const [stock] = await db.execute(`SELECT l.id,l.name AS location,b.quantity FROM stock_balances b JOIN locations l ON l.id=b.location_id
      WHERE b.product_id=? ORDER BY l.name,l.id`, [id]);
    res.json({ ...product, stock });
  });
  router.post('/products', authenticate, admin, async (req, res) => {
    const result = await createProduct(req.body ?? {}, req.user.id);
    res.status(result.movement?.replayed ? 200 : 201).json(result);
  });
~~~~

**After**

~~~~js
  router.get('/products/:id', authenticate, async (req, res) => {
    const id = idField(req.params.id, 'Product');
    const [[product]] = await db.execute(`SELECT p.id,p.active,p.created_at,p.updated_at,${fields.map(key => 'p.' + key).join(',')},c.name AS category,l.name AS default_location
      FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN locations l ON l.id=p.default_location_id WHERE p.id=?`, [id]);
    if (!product) throw new HttpError(404, 'Product was not found.');
    const [stock] = await db.execute(`SELECT l.id,l.name AS location,b.quantity,l.active,b.has_movement
      FROM stock_balances b JOIN locations l ON l.id=b.location_id WHERE b.product_id=? ORDER BY l.name,l.id`, [id]);
    res.json({ ...product, stock });
  });
  router.post('/products', authenticate, admin, async (req, res) => {
    requestFields(req.body, [...productRequestFields, 'quantity', 'requestId']);
    const result = await createProduct(req.body, req.user.id);
    res.status(result.movement?.replayed ? 200 : 201).json(result);
  });
~~~~

**Before**

~~~~js
    const body = req.body ?? {};
    const id = idField(req.params.id, 'Product');
    const product = catalogueProductInput(body);
    await transaction(connection => saveProduct(connection, product, body, id));
    res.sendStatus(204);
  });
  router.patch('/products/:id/status', authenticate, admin, async (req, res) => {
    const id = idField(req.params.id, 'Product');
    if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
    const [result] = await db.execute('UPDATE products SET active=?,updated_at=UTC_TIMESTAMP() WHERE id=?', [req.body.active, id]);
~~~~

**After**

~~~~js
    const body = req.body ?? {};
    const id = idField(req.params.id, 'Product');
    await transaction(connection => saveProduct(connection, null, body, id));
    res.sendStatus(204);
  });
  router.patch('/products/:id/status', authenticate, admin, async (req, res) => {
    const id = idField(req.params.id, 'Product');
    requestFields(req.body, ['active']);
    if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
    const [result] = await db.execute('UPDATE products SET active=?,updated_at=UTC_TIMESTAMP() WHERE id=?', [req.body.active, id]);
~~~~

### backend/src/movements.js

**Before**

~~~~js
import { createHash } from 'node:crypto';
import { db, transaction } from './db.js';
import { field, HttpError, integer } from './validation.js';

// quantity_delta is INT while stock_balances.quantity is INT UNSIGNED. Keep
// individual postings within the common positive range supported by both.
export const maxMovementQuantity = 2147483647;
const receiptUnits = ['pieces', 'lengths', 'sheets', 'plates'];
const maxBalance = 4294967295;
const maxTrackedUnitsPerMovement = 10000;
~~~~

**After**

~~~~js
import { createHash } from 'node:crypto';
import { db, transaction } from './db.js';
import { field, HttpError, integer, requestFields } from './validation.js';
import { geometryError, productUnits as receiptUnits, sameDecimal } from '../../shared/product-validation.js';

// quantity_delta is INT while stock_balances.quantity is INT UNSIGNED. Keep
// individual postings within the common positive range supported by both.
export const maxMovementQuantity = 2147483647;
const maxBalance = 4294967295;
const maxTrackedUnitsPerMovement = 10000;
~~~~

**Before**

~~~~js

export function productMovementInput(productId, body) {
  const { kind } = body;
  if (kind === 'in' || kind === 'out') return movementInput({ ...body, lines: [{ ...body, productId }] });
  if (!['transfer', 'adjustment'].includes(kind)) throw new HttpError(400, 'Invalid product movement type.');
  const locationId = integer(body.locationId, 'Storage location', { max: maxBalance });
~~~~

**After**

~~~~js

export function productMovementInput(productId, body) {
  const postingFields = ['kind', 'requestId', 'reason', 'remarks'];
  const lineFields = ['locationId', 'expectedQuantity', 'expectedVersion'];
  const adjustment = ['countedQuantity', 'delta', 'requestedTotal', 'expectedTotal', 'adjustmentReason'];
  const transfer = ['quantity', 'destinationId', 'expectedDestination', 'expectedDestinationVersion'];
  requestFields(body, [...postingFields, ...lineFields, ...(body?.kind === 'transfer' ? transfer :
    body?.kind === 'adjustment' ? adjustment : ['reference', 'quantity'])]);
  const { kind } = body;
  if (kind === 'in' || kind === 'out') {
    const { locationId, quantity, expectedQuantity, expectedVersion, ...posting } = body;
    return movementInput({ ...posting, lines: [{ productId, locationId, quantity, expectedQuantity, expectedVersion }] });
  }
  if (!['transfer', 'adjustment'].includes(kind)) throw new HttpError(400, 'Invalid product movement type.');
  const locationId = integer(body.locationId, 'Storage location', { max: maxBalance });
~~~~

**Before**

~~~~js

export function movementInput(input) {
  const requestId = movementRequestId(input.requestId);
  const kind = input.kind;
~~~~

**After**

~~~~js

export function movementInput(input) {
  requestFields(input, ['requestId', 'kind', 'reason', 'reference', 'effectiveDate', 'remarks', 'lines']);
  const requestId = movementRequestId(input.requestId);
  const kind = input.kind;
~~~~

**Before**

~~~~js
  const reason = field(input.reason, 'Reason', 500, { optional: kind === 'in' || kind === 'opening' });
  const reference = field(input.reference, 'Reference', 120, { optional: true });
  const effectiveDate = kind === 'opening' ? openingDate(input.effectiveDate) : null;
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 100) {
~~~~

**After**

~~~~js
  const reason = field(input.reason, 'Reason', 500, { optional: kind === 'in' || kind === 'opening' });
  const reference = field(input.reference, 'Reference', 120, { optional: true });
  if (kind !== 'opening' && input.effectiveDate != null && input.effectiveDate !== '') {
    throw new HttpError(400, 'A cutover date is only used for Opening Stock.');
  }
  const effectiveDate = kind === 'opening' ? openingDate(input.effectiveDate) : null;
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 100) {
~~~~

**Before**

~~~~js
  const keys = new Set();
  const lines = input.lines.map(line => {
    if (!line || typeof line !== 'object') throw new HttpError(400, 'Invalid movement line.');
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
~~~~

**After**

~~~~js
  const keys = new Set();
  const lines = input.lines.map(line => {
    requestFields(line, ['productId', 'locationId', 'quantity', 'expectedVersion', 'expectedQuantity']);
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
~~~~

**Before**

~~~~js
  }
  const issuedUnits = kind === 'out' && product.remnant_tracking_enabled ? -line.delta : 0;
  if (issuedUnits > remainingTrackedUnits) {
    throw new HttpError(400, 'Post at most 10,000 individually tracked units per movement.');
~~~~

**After**

~~~~js
  }
  const issuedUnits = kind === 'out' && product.remnant_tracking_enabled ? -line.delta : 0;
  if (issuedUnits) {
    const geometryInput = product.material_form === 'square_tube' && sameDecimal(product.width_mm, product.height_mm)
      ? { ...product, height_mm: null } : product;
    const geometry = geometryError(product.material_form, true, product.material_grade?.trim(), geometryInput);
    if (geometry) throw new HttpError(409, product.sku + ': ' + geometry[1]);
  }
  if (issuedUnits > remainingTrackedUnits) {
    throw new HttpError(400, 'Post at most 10,000 individually tracked units per movement.');
~~~~

### backend/src/server.js

**Before**

~~~~js
import { consolidatedDatabase, verifyConsolidatedSchema } from './schema.js';
import { admin, authenticate, changePassword, hashPassword, signIn, signOut } from './auth.js';
import { field, HttpError, integer, username } from './validation.js';
import { catalogueRouter } from './catalogue.js';
import { inventoryReadRouter } from './inventory-read.js';
~~~~

**After**

~~~~js
import { consolidatedDatabase, verifyConsolidatedSchema } from './schema.js';
import { admin, authenticate, changePassword, hashPassword, signIn, signOut } from './auth.js';
import { field, HttpError, integer, requestFields, username } from './validation.js';
import { catalogueRouter } from './catalogue.js';
import { inventoryReadRouter } from './inventory-read.js';
~~~~

**Before**

~~~~js
  next();
});
api.use(express.json({ limit: '128kb', strict: true }));
if (process.env.DB_NAME !== consolidatedDatabase) throw new Error('Set DB_NAME=javapro_inventory to start the application.');
~~~~

**After**

~~~~js
  next();
});
api.use((req, res, next) => {
  const site = req.get('Sec-Fetch-Site');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && ['cross-site', 'same-site'].includes(site)) {
    return res.status(403).json({ error: 'Submit changes from the JAVAPRO website.' });
  }
  next();
});
api.use(express.json({ limit: '128kb', strict: true }));
if (process.env.DB_NAME !== consolidatedDatabase) throw new Error('Set DB_NAME=javapro_inventory to start the application.');
~~~~

**Before**

~~~~js
api.get('/users', authenticate, admin, (_req, res) => rows(res, 'SELECT id,username,role,active,display_name AS name FROM users ORDER BY username'));
api.post('/users', authenticate, admin, async (req, res) => {
  if (!['admin','staff'].includes(req.body?.role)) throw new HttpError(400, 'Choose a user role.');
  const { role, displayName } = req.body;
~~~~

**After**

~~~~js
api.get('/users', authenticate, admin, (_req, res) => rows(res, 'SELECT id,username,role,active,display_name AS name FROM users ORDER BY username'));
api.post('/users', authenticate, admin, async (req, res) => {
  requestFields(req.body, ['username', 'password', 'role', 'displayName']);
  if (!['admin','staff'].includes(req.body?.role)) throw new HttpError(400, 'Choose a user role.');
  const { role, displayName } = req.body;
~~~~

**Before**

~~~~js
});
api.patch('/users/:id', authenticate, admin, async (req, res) => {
  const id = integer(req.params.id, 'User', { max: 4294967295 });
  if (id === req.user.id) throw new HttpError(409, 'Your own account cannot be deactivated here.');
~~~~

**After**

~~~~js
});
api.patch('/users/:id', authenticate, admin, async (req, res) => {
  requestFields(req.body, ['active']);
  const id = integer(req.params.id, 'User', { max: 4294967295 });
  if (id === req.user.id) throw new HttpError(409, 'Your own account cannot be deactivated here.');
~~~~

**Before**

~~~~js
app.use((err, _req, res, _next) => {
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.type === 'entity.parse.failed' ? 'Invalid request data.' : err.message });
  }
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That record already exists.' });
  if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'A selected record does not exist.' });
  const issue = databaseIssue(err);
~~~~

**After**

~~~~js
app.use((err, _req, res, _next) => {
  if (err.status >= 400 && err.status < 500) {
    const safeMessage = err instanceof HttpError ? err.message : err.status === 413 ? 'The request is too large.' : 'Invalid request data.';
    return res.status(err.status).json({ error: safeMessage, ...(err instanceof HttpError && err.field && { field: err.field }) });
  }
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json(err.field === 'sku'
    ? { error: 'That SKU already exists.', field: 'sku' } : { error: 'That record already exists.' });
  if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'A selected record does not exist.' });
  const issue = databaseIssue(err);
~~~~

### backend/src/validation.js

**Before**

~~~~js
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
~~~~

**After**

~~~~js
export class HttpError extends Error {
  constructor(status, message, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}
~~~~

**Before**

~~~~js
export function integer(value, name, { min = 1, max = 2147483647 } = {}) {
  const number = Number(value);
  if (!['string', 'number'].includes(typeof value) || String(value).trim() === '' ||
      !Number.isSafeInteger(number) || number < min || number > max) {
    throw new HttpError(400, name + ' must be a whole number between ' + min + ' and ' + max + '.');
~~~~

**After**

~~~~js
export function integer(value, name, { min = 1, max = 2147483647 } = {}) {
  const number = Number(value);
  if (!['string', 'number'].includes(typeof value) || !/^-?\d+$/.test(String(value).trim()) ||
      !Number.isSafeInteger(number) || number < min || number > max) {
    throw new HttpError(400, name + ' must be a whole number between ' + min + ' and ' + max + '.');
~~~~

**Before**

~~~~js
}

export function username(value) {
  const result = field(value, 'Username', 80).toLowerCase();
~~~~

**After**

~~~~js
}

export function requestFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Enter a valid request object.');
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new HttpError(400, 'The request contains an unsupported field.');
}

export function username(value) {
  const result = field(value, 'Username', 80).toLowerCase();
~~~~

### backend/test/catalogue.test.js

**Before**

~~~~js
const angle = { sku: '000a-08', name: 'Angle test', categoryId: '1', locationId: '2', materialForm: 'angle_bar',
  stockUnit: 'lengths', remnantTracking: true, materialGrade: 'A36', length_mm: '1000.001', width_mm: '30.250',
  second_leg_mm: '24.125', thickness_mm: '3.000', unitCost: '12.3456', reorderLevel: '8' };

test('catalogue input preserves exact text SKU, decimal values, and second-leg mapping', () => {
~~~~

**After**

~~~~js
const angle = { sku: '000a-08', name: 'Angle test', categoryId: '1', locationId: '2', materialForm: 'angle_bar',
  stockUnit: 'lengths', remnantTracking: true, materialGrade: 'A36', length_mm: '1000.001', width_mm: '30.250',
  second_leg_mm: '24.125', thickness_mm: '3.000', unitCost: '12.34', reorderLevel: '8' };

test('catalogue input preserves exact text SKU, decimal values, and second-leg mapping', () => {
~~~~

**Before**

~~~~js
  assert.equal(result.values[0], '000a-08');
  assert.deepEqual(result.values.slice(9, 16), ['1000.001', '30.250', null, null, '3.000', null, '24.125']);
  assert.deepEqual(result.values.slice(-2), ['12.3456', 8]);
});

~~~~

**After**

~~~~js
  assert.equal(result.values[0], '000a-08');
  assert.deepEqual(result.values.slice(9, 16), ['1000.001', '30.250', null, null, '3.000', null, '24.125']);
  assert.deepEqual(result.values.slice(-2), ['12.34', 8]);
});

~~~~

**Before**

~~~~js
});

test('product registration accepts only whole receipt quantities and needs an assigned location only for positive receipts', () => {
  assert.equal(newProductInput({ ...angle, quantity: '7' }).count, 7);
  assert.equal(newProductInput({ ...angle, locationId: '', quantity: 0 }).count, 0);
  assert.equal(newProductInput(angle).count, 0);
  for (const quantity of [-1, '1.25', 1.25, '', 'NaN', '1e3', Infinity, null, false, 2147483648]) {
    assert.throws(() => newProductInput({ ...angle, quantity }), { status: 400, message: /Quantity/ });
  }
  assert.throws(() => newProductInput({ ...angle, quantity: 1, locationId: '' }), /active default storage location/);
  assert.throws(() => newProductInput({ ...angle, quantity: 1, requestId: 'invalid-request' }), /Request ID/);
  assert.throws(() => catalogueProductInput({ ...angle, quantity: 0 }), /Stock changes/);
});

test('catalogue routes enforce administrator writes and keep product status changes out of the ledger', async t => {
  let role = 'staff';
~~~~

**After**

~~~~js
});

test('product registration requires a location and accepts optional whole receipt quantities', () => {
  assert.equal(newProductInput({ ...angle, quantity: '7' }).count, 7);
  assert.equal(newProductInput({ ...angle, quantity: '' }).count, 0);
  assert.equal(newProductInput(angle).count, 0);
  for (const quantity of [-1, '1.25', 1.25, 'NaN', '1e3', Infinity, null, false, 2147483648]) {
    assert.throws(() => newProductInput({ ...angle, quantity }), { status: 400, message: /Quantity/ });
  }
  assert.throws(() => newProductInput({ ...angle, quantity: 0, locationId: '' }), { field: 'locationId' });
  assert.throws(() => newProductInput({ ...angle, quantity: 1, requestId: 'invalid-request' }), /Request ID/);
  assert.throws(() => catalogueProductInput({ ...angle, quantity: 0 }), /Stock changes/);
});

test('catalogue applies text and precision boundaries while preserving unchanged legacy fields', () => {
  assert.equal(catalogueProductInput({ ...angle, sku: '  A−Ø/1  ', name: 'x'.repeat(150), description: 'x'.repeat(500),
    unitCost: '0.00', reorderLevel: '0' }).values[0], 'A−Ø/1');
  for (const [key, value] of [['name', '  '], ['sku', 'x'.repeat(51)], ['materialGrade', 'x'.repeat(101)], ['machinery', 'x'.repeat(151)],
    ['description', 'x'.repeat(501)], ['unitCost', '12.3456'], ['unitCost', ''], ['unitCost', []],
    ['categoryId', '0x1'], ['locationId', '2e0'], ['reorderLevel', '1e2'], ['materialForm', '']]) {
    assert.throws(() => catalogueProductInput({ ...angle, [key]: value }), { status: 400, field: key });
  }
  const legacy = { sku: 'x'.repeat(60), category_id: 1, name: angle.name, default_location_id: null, unit_cost: '1.2345',
    material_form: null, stock_unit: 'pieces', remnant_tracking_enabled: 0, height_mm: '2.000' };
  const update = { sku: legacy.sku, categoryId: '1', name: 'Edited', locationId: '', unitCost: '1.2345',
    materialForm: '', stockUnit: 'pieces', remnantTracking: false, active: true };
  const result = catalogueProductInput(update, legacy);
  assert.equal(result.values[0], legacy.sku);
  assert.equal(result.values[11], '2.000');
  assert.equal(result.values.at(-2), '1.2345');
  assert.equal(result.specificationChanged, false);
  assert.equal(catalogueProductInput({ ...update, unitCost: '' }, { ...legacy, unit_cost: null }).values.at(-2), null);
  assert.throws(() => catalogueProductInput({ ...update, materialForm: 'angle_bar' }, legacy), { field: 'height_mm' });
});

test('hollow-section validation uses width for square tube and both sides for rectangular tube', () => {
  const pipe = { sku: 'PIPE', name: 'Hollow section', categoryId: '1', locationId: '2', unitCost: '0',
    stockUnit: 'lengths', materialGrade: 'A36', remnantTracking: true, materialForm: 'square_tube',
    length_mm: '100', width_mm: '20', wall_thickness_mm: '9.999' };
  assert.doesNotThrow(() => catalogueProductInput(pipe));
  assert.throws(() => catalogueProductInput({ ...pipe, wall_thickness_mm: '10' }), { field: 'wall_thickness_mm' });
  assert.throws(() => catalogueProductInput({ ...pipe, materialForm: 'rectangular_tube', height_mm: '10' }), { field: 'wall_thickness_mm' });
});

test('catalogue routes enforce administrator writes and keep product status changes out of the ledger', async t => {
  let role = 'staff';
~~~~

**Before**

~~~~js
  const execute = async (sql, args) => {
    if (sql.includes('FROM sessions')) return [[{ id: 1, username: 'fixture', role }]];
    if (sql.includes('stock_movement_lines')) return [[{ posted }]];
    if (sql.startsWith('SELECT sku,name')) return [[{ sku: angle.sku, name: angle.name, category_id: 1, default_location_id: 2, stock_unit: 'lengths' }]];
    if (sql.includes('FOR SHARE')) return [[{ id: args[0] }]];
    if (/^(UPDATE|INSERT)/.test(sql)) {
~~~~

**After**

~~~~js
  const execute = async (sql, args) => {
    if (sql.includes('FROM sessions')) return [[{ id: 1, username: 'fixture', role }]];
    if (sql.includes('stock_movement_lines')) return [[{ posted, tracked: false }]];
    if (sql.startsWith('SELECT sku,name')) return [[{ sku: angle.sku, name: angle.name, category_id: 1, default_location_id: 2, stock_unit: 'lengths',
      material_form: 'angle_bar', material_grade: 'A36', remnant_tracking_enabled: true }]];
    if (sql.includes('FOR SHARE')) return [[{ id: args[0] }]];
    if (/^(UPDATE|INSERT)/.test(sql)) {
~~~~

### backend/test/product-stock.mysql.test.js

**Before**

~~~~js
    };
    const product = { sku: 'TEST-RECEIPT', name: 'Fixture plate', categoryId: category.insertId, locationId: location.insertId,
      stockUnit: 'plates', materialForm: 'plate', remnantTracking: false, quantity: '7', unitCost: '12.5000', requestId: randomUUID() };
    assert.equal((await send('/products', product, '')).status, 401);
    assert.equal((await send('/products', product, staff)).status, 403);
    assert.equal((await send('/products', { ...product, locationId: inactive.insertId })).status, 400);
    assert.equal((await send('/products', { ...product, locationId: 4294967295 })).status, 400);

    const simultaneous = await Promise.all([send('/products', product), send('/products', product)]);
~~~~

**After**

~~~~js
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
~~~~

**Before**

~~~~js
    assert.equal((await send('/products', { ...product, requestId: randomUUID() })).status, 409);
    assert.equal((await send('/products', { ...product, sku: 'TEST-CONFLICT', quantity: '8' })).status, 409);
    const zero = await send('/products', { ...product, sku: 'TEST-ZERO', quantity: 0, locationId: '' });
    assert.equal(zero.status, 201);
    assert.equal((await zero.json()).movement, undefined);
~~~~

**After**

~~~~js
    assert.equal((await send('/products', { ...product, requestId: randomUUID() })).status, 409);
    assert.equal((await send('/products', { ...product, sku: 'TEST-CONFLICT', quantity: '8' })).status, 409);
    const zero = await send('/products', { ...product, sku: 'TEST-ZERO', quantity: '' });
    assert.equal(zero.status, 201);
    assert.equal((await zero.json()).movement, undefined);
~~~~

**Before**

~~~~js
    await db.execute('INSERT INTO stock_balances (product_id,location_id,quantity,has_movement) VALUES (?,?,80,TRUE)', [created.id, inactive.insertId]);
    await db.execute('UPDATE products SET reorder_level=9 WHERE id=?', [created.id]);
    const pieces = await send('/products', { ...product, requestId: randomUUID(), sku: 'TEST-PIECES', stockUnit: 'pieces', unitCost: '', quantity: 3 });
    assert.equal(pieces.status, 201);
    const piecesId = (await pieces.json()).id;
    const [[actor]] = await db.query("SELECT id FROM users WHERE username='receipt-admin'");
    async function history(kind, posted, reversed = null) {
~~~~

**After**

~~~~js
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
~~~~

**Before**

~~~~js
    const reference = (await incoming.json()).reference;
    assert.equal((await get('/movements?kind=in')).movements.find(row => row.reference === reference).lines.length, 2);
    await db.execute("UPDATE products SET remnant_tracking_enabled=TRUE, material_grade='A36',length_mm=100,width_mm=50,thickness_mm=2 WHERE id=?", [created.id]);
    const tracked = { kind: 'out', requestId: randomUUID(), locationId: location.insertId, expectedQuantity: 2, quantity: 1, reason: 'Tracked issue' };
    const beforeTracked = await ledgerCounts();
    assert.equal((await send(endpoint, { ...tracked, requestId: randomUUID(), quantity: 2 })).status, 500);
~~~~

**After**

~~~~js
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
~~~~

**Before**

~~~~js
    assert.equal(units[0].specification_json.material_grade, 'A36');
    assert.equal(units[0].specification_json.length_mm, '100.000');
    assert.ok((await get('/movements?kind=out')).movements.some(row => row.id === postedIssue.id));
    const [reconciled] = await db.execute(`SELECT b.product_id,b.location_id,b.quantity,
~~~~

**After**

~~~~js
    assert.equal(units[0].specification_json.material_grade, 'A36');
    assert.equal(units[0].specification_json.length_mm, '100.000');
    assert.equal((await send('/products/' + created.id, { ...metadata, active: true, unitCost: '99', materialGrade: 'A36',
      length_mm: '101', width_mm: '50', thickness_mm: '2', remnantTracking: true }, admin, 'PUT')).status, 409);
    assert.ok((await get('/movements?kind=out')).movements.some(row => row.id === postedIssue.id));
    const [reconciled] = await db.execute(`SELECT b.product_id,b.location_id,b.quantity,
~~~~

### frontend/src/api.js

**Before**

~~~~js
import { useEffect, useState } from 'react';

export async function api(path, { body, headers, ...options } = {}) {
  const raw = body instanceof Blob;
~~~~

**After**

~~~~js
import { useEffect, useState } from 'react';

const count = value => Number.isSafeInteger(value) && value >= 0;
const unsigned = value => count(value) || typeof value === 'string' && /^\d{1,20}$/.test(value) && BigInt(value) <= 18446744073709551615n;
const identifier = value => unsigned(value) && BigInt(value) > 0n;
const decimal = (value, precision) => ['number', 'string'].includes(typeof value) &&
  new RegExp('^\\d+(?:\\.\\d{1,' + precision + '})?$').test(String(value));
const timestamp = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(value) &&
  Number.isFinite(Date.parse(value));
const list = (value, check) => Array.isArray(value) && value.every(check);
const counts = (value, keys) => value && keys.every(key => count(value[key]));
const product = row => row && identifier(row.id) && typeof row.sku === 'string' && typeof row.name === 'string';
const location = row => row && identifier(row.id) && unsigned(row.quantity);
const statuses = ['in_stock', 'low_stock', 'out_of_stock', 'not_initialized'];

function validResponse(path, method, data) {
  if (!data || typeof data !== 'object') return false;
  const [resource, query = ''] = path.split('?');
  if (resource === '/products' && method === 'POST') return identifier(data.id) && (!data.movement || identifier(data.movement.id));
  if (method === 'POST' && /^\/(?:products\/\d+\/)?movements$/.test(resource)) return identifier(data.id);
  if (method !== 'GET') return true;
  if (resource === '/inventory') {
    const byProduct = new URLSearchParams(query).has('productId');
    return list(data.products, row => product(row) && statuses.includes(row.stock_status) &&
      (row.available_quantity === null ? row.stock_status === 'not_initialized' : unsigned(row.available_quantity)) &&
      list(row.locations, item => location(item) && typeof item.version === 'string' && unsigned(item.version))) &&
      (byProduct || (counts(data.summary, ['registered', ...statuses]) && count(data.total) && count(data.pageSize) && data.pageSize > 0));
  }
  if (resource === '/products') return list(data.products, product) && count(data.total);
  if (/^\/products\/\d+$/.test(resource)) {
    return product(data) && list(data.stock, location) && (data.unit_cost == null || decimal(data.unit_cost, 4));
  }
  if (resource === '/dashboard') {
    return counts(data, ['products', 'missingCosts', 'availableRemnants', 'returnedProducts']) &&
      counts(data.distribution, ['healthy', 'low', 'out', 'notInitialized']) && decimal(data.totalValue, 4) &&
      (data.stockHealth === null || Number.isFinite(data.stockHealth) && data.stockHealth >= 0 && data.stockHealth <= 100) &&
      list(data.averages, row => row && typeof row.unit === 'string' && decimal(row.average, 2)) &&
      list(data.categories, row => row && decimal(row.value, 4) && count(row.products) &&
        list(row.quantities, amount => amount && typeof amount.unit === 'string' && unsigned(amount.quantity))) &&
      list(data.recentMovements, row => row && identifier(row.id) && timestamp(row.created_at));
  }
  if (resource === '/movements') {
    return typeof data.hasNext === 'boolean' && list(data.movements, row => row && identifier(row.id) &&
      timestamp(row.effective_at) && list(row.lines, line => line && Number.isSafeInteger(line.quantity_delta) &&
        ((line.stock_before === null && line.stock_after === null) || (unsigned(line.stock_before) && unsigned(line.stock_after) &&
          BigInt(line.stock_after) - BigInt(line.stock_before) === BigInt(line.quantity_delta))) &&
        (line.unit_cost == null || decimal(line.unit_cost, 4))));
  }
  return true;
}

export async function api(path, { body, headers, ...options } = {}) {
  const raw = body instanceof Blob;
~~~~

**Before**

~~~~js
    const error = new Error(payload.error || fallback);
    error.status = response.status;
    if (error.status === 401 && path !== '/session') window.dispatchEvent(new Event('inventory-session-expired'));
    throw error;
  }
  return response.status === 204 ? undefined : response.json();
}

~~~~

**After**

~~~~js
    const error = new Error(payload.error || fallback);
    error.status = response.status;
    if (typeof payload.field === 'string') error.field = payload.field;
    if (error.status === 401 && path !== '/session') window.dispatchEvent(new Event('inventory-session-expired'));
    throw error;
  }
  if (response.status === 204) return;
  const data = await response.json().catch(() => null);
  if (!validResponse(path, options.method || 'GET', data)) throw new Error('The inventory service returned an invalid response. Try again.');
  return data;
}

~~~~

### frontend/src/catalogue.jsx

**Before**

~~~~jsx
            ...(search ? [number(BigInt(row.available_quantity ?? 0))] : []),
~~~~

**After**

~~~~jsx
            ...(search ? [row.available_quantity == null ? 'Not Initialized' : number(BigInt(row.available_quantity))] : []),
~~~~

**Before**

~~~~jsx
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, ProductLink, Table, number, recordChange, reportFieldError, useConfirmation } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';
import { ProductTransactions } from './ProductTransactions.jsx';

const sizes = [['length_mm','Length'],['width_mm','Width'],['height_mm','Height'],['diameter_mm','Diameter'],['thickness_mm','Thickness']];
export const labelFor = value => value ? value.split(/[_ ]+/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : '—';
~~~~

**After**

~~~~jsx
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, ProductLink, Table, number, recordChange, useConfirmation } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';
import { ProductTransactions } from './ProductTransactions.jsx';

import { dimensionKeys, dimensionLabel, geometryError, productFields, productForms, productLimits, productUnits, sameDecimal } from '../../shared/product-validation.js';

const sizes = [['length_mm','Length'],['width_mm','Width'],['height_mm','Height'],['diameter_mm','Diameter'],['thickness_mm','Thickness']];
export const labelFor = value => value ? value.split(/[_ ]+/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : '—';
~~~~

**Before**

~~~~jsx
      <section className="panel spaced"><h2>Stock by location</h2>
        <p>Available Quantity <strong>{number(item.stock.reduce((total, row) => total + BigInt(row.quantity), 0n))}</strong></p>
        <Table label="Product stock by location" columns={['Location',labelFor(item.stock_unit || 'pieces')]} rows={item.stock.map(row => ({ key: row.id ?? row.location, cells: [row.location, row.quantity] }))} />
      </section>
    </Page>}</Data>{confirmation.dialog}
~~~~

**After**

~~~~jsx
      <section className="panel spaced"><h2>Stock by location</h2>
        <p>Available Quantity <strong>{number(item.stock.reduce((total, row) => total + BigInt(row.quantity), 0n))}</strong></p>
        <Table label="Product stock by location" columns={['Location',labelFor(item.stock_unit || 'pieces')]} rows={item.stock.map(row => ({
          key: row.id, cells: [row.location + (row.active === 0 ? ' (inactive)' : ''), row.has_movement === 0 ? 'Not Initialized' : row.quantity],
        }))} />
      </section>
    </Page>}</Data>{confirmation.dialog}
~~~~

**Before**

~~~~jsx
}

function productFieldError(body, dimensionFields) {
  for (const [key, label] of dimensionFields) {
    if (body[key] && !/^\d{1,11}(?:\.\d{1,3})?$/.test(body[key])) return [key, label + ' requires up to 11 whole digits and three decimal places.'];
  }
  if (body.unitCost && !/^\d{1,12}(?:\.\d{1,4})?$/.test(body.unitCost)) return ['unitCost', 'Enter up to 12 whole digits and four decimal places.'];
  const [width, height, wall, diameter, leg, thickness] = ['width_mm','height_mm','wall_thickness_mm','diameter_mm','second_leg_mm','thickness_mm']
    .map(key => Math.round(Number(body[key] || 0) * 1000));
  if (body.materialForm === 'square_tube' && width && height && width !== height) return ['height_mm', 'A square tube must have equal width and height.'];
  const span = body.materialForm === 'round_pipe' ? diameter : Math.min(width, height);
  if (wall && span && 2 * wall >= span) return ['wall_thickness_mm', 'Wall thickness must be less than half the outside cross-section.'];
  if (body.materialForm === 'angle_bar' && width && leg && thickness >= Math.min(width, leg)) {
    return ['thickness_mm', 'Angle thickness must be smaller than both legs.'];
  }
}

function Editor({ item, options, back, base, quantityControl }) {
  const { categories, locations, catalogue } = options;
  const availableCategories = categories.filter(row => row.active == null || row.active || row.id === item?.category_id);
  const availableLocations = locations.filter(row => row.active == null || row.active || row.id === item?.default_location_id);
  const [form, setForm] = useState(item?.material_form ?? '');
  const [tracking, setTracking] = useState(Boolean(item?.remnant_tracking_enabled));
  const config = catalogue?.forms.find(option => option.id === (form || 'other'));
  const dimensionFields = config ? config.fields.map(key => [key, catalogue.labels[key]]) : sizes;
  const navigate = useNavigate();
  const confirmation = useConfirmation();
  const receiptRequest = useRef(null);
  function review(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    body.active = body.active === 'true';
    if (catalogue) body.remnantTracking = tracking;
    const invalid = productFieldError(body, dimensionFields);
    if (invalid) return reportFieldError(event.currentTarget, ...invalid);
    const quantity = item ? 0 : Number(body.quantity);
    const location = availableLocations.find(row => String(row.id) === body.locationId);
    if (!item && !/^\d+$/.test(body.quantity)) return reportFieldError(event.currentTarget, 'quantity', 'Quantity must be a non-negative whole number.');
    if (quantity > 0 && !location) return reportFieldError(event.currentTarget, 'locationId', 'Select an active default storage location when Quantity is greater than zero.');
    if (quantity > 0) {
      const signature = JSON.stringify(body);
~~~~

**After**

~~~~jsx
}

function Editor({ item, options, back, base, quantityControl }) {
  const { categories, locations } = options;
  const availableCategories = categories.filter(row => row.active == null || row.active || row.id === item?.category_id);
  const availableLocations = locations.filter(row => row.active == null || row.active || row.id === item?.default_location_id);
  const [form, setForm] = useState(item?.material_form ?? '');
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
    name, 'aria-label': label, required, 'aria-invalid': error?.[0] === name || undefined,
    'aria-describedby': error?.[0] === name ? errorId : undefined,
  });
  const caption = (label, required) => <>{label}{required && <span className="required-mark" aria-hidden="true"> *</span>}</>;
  function invalid(name, message) {
    setError([name, message]);
    requestAnimationFrame(() => editor.current?.elements.namedItem(name)?.focus());
  }
  function review(event) {
    event.preventDefault();
    setError(null);
    const raw = Object.fromEntries(new FormData(event.currentTarget));
    const body = Object.fromEntries(Object.entries(raw).map(([key, value]) => [
      key, value === item?.[key === 'materialGrade' ? 'material_grade' : key] ? value : value.trim(),
    ]));
    if (item) body.active = body.active === 'true';
    body.remnantTracking = tracking;
    for (const key of Object.keys(productFields)) {
      const limit = productLimits[key];
      const value = body[key];
      const stored = item?.[key === 'materialGrade' ? 'material_grade' : key];
      if ((key === 'sku' || key === 'name') && !value) return invalid(key, 'Enter ' + productFields[key].toLowerCase() + '.');
      if (value.length > limit && value !== stored) return invalid(key, 'Use at most ' + limit + ' characters.');
    }
    if (!availableCategories.some(row => String(row.id) === body.categoryId)) return invalid('categoryId', 'Select a category.');
    const location = availableLocations.find(row => String(row.id) === body.locationId);
    if ((locationRequired || body.locationId) && !location) return invalid('locationId', 'Select a storage location.');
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
      const signature = JSON.stringify(body);
~~~~

**Before**

~~~~jsx
        title: 'Add Product', confirmLabel: 'Add Product', message: 'Are you sure you want to add this product to the Product Master?',
      }),
      children: <><p>{body.sku} · {body.name}</p>
        {quantity > 0 && <p>Stock In · {number(quantity)} {body.stockUnit} · {location.name}</p>}
~~~~

**After**

~~~~jsx
        title: 'Add Product', confirmLabel: 'Add Product', message: 'Are you sure you want to add this product to the Product Master?',
      }),
      onFieldError: invalid,
      children: <><p>{body.sku} · {body.name}</p>
        {quantity > 0 && <p>Stock In · {number(quantity)} {body.stockUnit} · {location.name}</p>}
~~~~

**Before**

~~~~jsx
  }
  if (!availableCategories.length) return <div className="panel">Create or activate a <Link to="/categories">category</Link> before adding products.</div>;
  return <form className="panel stack" onSubmit={review}>
    <div className="form-grid">
      <label>SKU<input required pattern=".*\S.*" maxLength="80" name="sku" defaultValue={item?.sku} /></label>
      <label>Product name<input required pattern=".*\S.*" maxLength="200" name="name" defaultValue={item?.name} /></label>
      <label>Category<select aria-label="Category" name="categoryId" required defaultValue={item?.category_id || ''}><option value="">Select category</option>
        {availableCategories.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}</select></label>
      {catalogue && <>
        <label>Default storage location<select aria-label="Default storage location" name="locationId" defaultValue={item?.default_location_id ?? ''}>
          <option value="">Select location</option>{availableLocations.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}
        </select></label>
        <label>Material form<select aria-label="Material form" name="materialForm" value={form} onChange={event => {
          setForm(event.target.value);
          if (!event.target.value || event.target.value === 'other') setTracking(false);
        }}><option value="">Select form</option>{catalogue.forms.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Material grade<input name="materialGrade" maxLength="120" required={tracking} pattern={tracking ? '.*\\S.*' : undefined} defaultValue={item?.material_grade ?? ''} /></label>
        <label>Unit<select aria-label="Unit" name="stockUnit" required defaultValue={item?.stock_unit ?? ''}>
          <option value="">Select unit</option>{catalogue.units.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
        </select></label>
        {item ? quantityControl : <label>Quantity<input name="quantity" type="number" required min="0" max="2147483647" step="1" defaultValue="0" /></label>}
        <label className="catalogue-checkbox full"><input type="checkbox" checked={tracking}
          disabled={!form || form === 'other'} onChange={event => setTracking(event.target.checked)} />Remnant tracking supported</label>
      </>}
      <label>Machinery<input maxLength="250" name="machinery" defaultValue={item?.machinery} /></label>
      {dimensionFields.map(([key, title]) => <label key={key}>{title} (mm)<input type="number" step="0.001" min={catalogue ? '0.001' : '0'}
        required={tracking} name={key} defaultValue={item?.[key] ?? ''} /></label>)}
      <label>Unit cost<input name="unitCost" type="number" step="0.0001" min="0" defaultValue={item?.unit_cost ?? ''} /></label>
      <label>Reorder level<input name="reorderLevel" type="number" min="0" max="4294967295" step="1" defaultValue={item?.reorder_level ?? ''} /></label>
      {item && <label>Status<select name="active" defaultValue={String(Boolean(item.active))}><option value="true">Active</option><option value="false">Archived</option></select></label>}
      <label className="full">Description<textarea name="description" maxLength="500" defaultValue={item?.description} /></label>
    </div>
    <div className="actions"><Link className="button" to={item ? base + '/' + item.id : back} state={{ back }}>Cancel</Link>
~~~~

**After**

~~~~jsx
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
      <label>{caption('Category', true)}<select {...controls('categoryId', 'Category', true)} defaultValue={item?.category_id || ''}><option value="">Select category</option>
        {availableCategories.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}</select>{fieldError('categoryId')}</label>
      <label>{caption('Default storage location', locationRequired)}<select {...controls('locationId', 'Default storage location', locationRequired)} defaultValue={item?.default_location_id ?? ''}>
        <option value="">Select location</option>{availableLocations.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}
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
~~~~

### frontend/src/posting.jsx

**Before**

~~~~jsx
  return <div className="availability" aria-live="polite">
    {state.error || (state.data
      ? 'Available: ' + (state.data.stock.find(row => row.location === location)?.quantity ?? 0) + ' ' + (product.stock_unit || 'pieces')
      : 'Checking availability…')}
  </div>;
~~~~

**After**

~~~~jsx
  return <div className="availability" aria-live="polite">
    {state.error || (state.data
      ? 'Available: ' + (state.data.stock.find(row => row.location === location && row.active !== 0 && row.has_movement !== 0)?.quantity ?? 0) +
        ' ' + (product.stock_unit || 'pieces')
      : 'Checking availability…')}
  </div>;
~~~~

**Before**

~~~~jsx
    for (const line of lines) {
      if (!line.product) return;
      const pair = line.product.id + ':' + line.locationId;
      if (pairs.has(pair)) return reportFieldError(event.currentTarget, 'quantity-' + line.key, 'Combine duplicate product and location lines.');
~~~~

**After**

~~~~jsx
    for (const line of lines) {
      if (!line.product) return;
      if (!/^\d+$/.test(line.quantity)) return reportFieldError(event.currentTarget, 'quantity-' + line.key, 'Enter a whole number.');
      const pair = line.product.id + ':' + line.locationId;
      if (pairs.has(pair)) return reportFieldError(event.currentTarget, 'quantity-' + line.key, 'Combine duplicate product and location lines.');
~~~~

### frontend/src/ProductTransactions.jsx

**Before**

~~~~jsx
    if (!form.current.reportValidity()) return;
    const fields = Object.fromEntries(new FormData(form.current));
    const amount = Number(fields.quantity ?? 0);
    const delta = revisingTotal ? Number(BigInt(requestedTotal) - BigInt(expectedTotal)) :
~~~~

**After**

~~~~jsx
    if (!form.current.reportValidity()) return;
    const fields = Object.fromEntries(new FormData(form.current));
    if (!revisingTotal && !/^-?\d+$/.test(fields.quantity)) return setError('Enter a whole number.');
    const amount = Number(fields.quantity ?? 0);
    const delta = revisingTotal ? Number(BigInt(requestedTotal) - BigInt(expectedTotal)) :
~~~~

### frontend/src/styles.css

**Before**

~~~~css
details ul { padding-left: 18px; }
.empty { padding: 22px 3px; color: var(--muted); }
.pager, .actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.pager { margin-top: 15px; font-size: .85rem; color: var(--muted); }
~~~~

**After**

~~~~css
details ul { padding-left: 18px; }
.empty { padding: 22px 3px; color: var(--muted); }
.required-mark, .field-error { color: #a12626; }
.field-error { display: block; }
.form-grid [aria-invalid="true"] { border-color: #a12626; }
.pager, .actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.pager { margin-top: 15px; font-size: .85rem; color: var(--muted); }
~~~~

### frontend/src/ui.jsx

**Before**

~~~~jsx
      setOptions(null);
    } catch (failure) {
      setError(failure.message);
    } finally {
      inFlight.current = false;
~~~~

**After**

~~~~jsx
      setOptions(null);
    } catch (failure) {
      if (failure.field && options.onFieldError) {
        action.current = null;
        setOptions(null);
        options.onFieldError(failure.field, failure.message);
      } else setError(failure.message);
    } finally {
      inFlight.current = false;
~~~~

### frontend/test/catalogue.spec.js

**Before**

~~~~js
    if (path === '/api/session') return route.fulfill({ json: { id: 1, role: 'admin', name: 'Test Administrator', inventoryAvailable: false } });
    if (path === '/api/lookups') return route.fulfill({ json: data });
    if (path === '/api/inventory') return route.fulfill({ json: { products: [] } });
    if (path === '/api/products' && req.method() === 'GET') return route.fulfill({ json: { products: product ? [product] : [] } });
    if (path === '/api/categories' && req.method() === 'POST') {
~~~~

**After**

~~~~js
    if (path === '/api/session') return route.fulfill({ json: { id: 1, role: 'admin', name: 'Test Administrator', inventoryAvailable: false } });
    if (path === '/api/lookups') return route.fulfill({ json: data });
    if (path === '/api/inventory') return route.fulfill({ json: { products: product ? [{
      ...product, available_quantity: 7, stock_status: 'in_stock', locations: [{ id: 2, quantity: 7, version: '1' }],
    }] : [] } });
    if (path === '/api/products' && req.method() === 'GET') return route.fulfill({ json: { products: product ? [product] : [] } });
    if (path === '/api/categories' && req.method() === 'POST') {
~~~~

**Before**

~~~~js
    if (path === '/api/products' && req.method() === 'POST') {
      const input = req.postDataJSON();
      changes.push(input);
      product = { id: 3, sku: input.sku, name: input.name, category_id: Number(input.categoryId), category: data.categories[0].name,
        default_location_id: Number(input.locationId), default_location: data.locations[0].name, material_form: input.materialForm,
        material_grade: input.materialGrade, stock_unit: input.stockUnit, remnant_tracking_enabled: Number(input.remnantTracking),
        length_mm: input.length_mm, width_mm: input.width_mm, thickness_mm: input.thickness_mm, active: 1,
        stock: [{ id: 2, location: data.locations[0].name, quantity: Number(input.quantity) }] };
      receipt = { id: '16', kind: 'in', reference: 'IN-000016', username: 'test-admin',
~~~~

**After**

~~~~js
    if (path === '/api/products' && req.method() === 'POST') {
      const input = req.postDataJSON();
      if (input.sku === 'DUPLICATE') return route.fulfill({ status: 409, json: { error: 'That SKU already exists.', field: 'sku' } });
      changes.push(input);
      product = { id: 3, sku: input.sku, name: input.name, category_id: Number(input.categoryId), category: data.categories[0].name,
        default_location_id: Number(input.locationId), default_location: data.locations[0].name, material_form: input.materialForm,
        material_grade: input.materialGrade, stock_unit: input.stockUnit, remnant_tracking_enabled: Number(input.remnantTracking),
        length_mm: input.length_mm, width_mm: input.width_mm, thickness_mm: input.thickness_mm, unit_cost: '12.5000', active: 1,
        stock: [{ id: 2, location: data.locations[0].name, quantity: Number(input.quantity) }] };
      receipt = { id: '16', kind: 'in', reference: 'IN-000016', username: 'test-admin',
~~~~

**Before**

~~~~js
  await saveProduct.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('SKU').fill('000x-1');
  await page.getByLabel('Product name').fill('Sample plate');
~~~~

**After**

~~~~js
  await saveProduct.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('SKU')).toBeFocused();
  await expect(page.getByLabel('SKU')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('SKU').fill('000x-1');
  await page.getByLabel('Product name').fill('Sample plate');
~~~~

**Before**

~~~~js
  await page.getByLabel('Thickness (mm)').fill('6.000');
  const quantity = page.getByLabel('Quantity', { exact: true });
  await expect(quantity).toHaveValue('0');
  for (const invalid of ['-1', '1.5', '1e2']) {
    await quantity.fill(invalid);
~~~~

**After**

~~~~js
  await page.getByLabel('Thickness (mm)').fill('6.000');
  const quantity = page.getByLabel('Quantity', { exact: true });
  await expect(quantity).toHaveValue('');
  await page.getByLabel('Default storage location').selectOption('2');
  await saveProduct.click();
  await expect(page.getByLabel('Unit cost')).toBeFocused();
  await page.getByLabel('Unit cost').fill('12.50');
  for (const invalid of ['-1', '1.5', '1e2']) {
    await quantity.fill(invalid);
~~~~

**Before**

~~~~js
  }
  await quantity.fill('7');
  await saveProduct.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Default storage location').selectOption('2');
  await saveProduct.click();
  const add = page.getByRole('dialog', { name: 'Add Product' });
  await expect(add).toContainText('000x-1 · Sample plate');
  await expect(add).toContainText('Stock In · 7 plates · Test rack');
~~~~

**After**

~~~~js
  }
  await quantity.fill('7');
  const add = page.getByRole('dialog', { name: 'Add Product' });
  await page.getByLabel('SKU').fill('DUPLICATE');
  await saveProduct.click();
  await add.getByRole('button', { name: 'Add Product' }).click();
  await expect(page.getByLabel('SKU')).toBeFocused();
  await expect(page.getByRole('alert')).toHaveText('That SKU already exists.');
  await expect(quantity).toHaveValue('7');
  await page.getByLabel('SKU').fill('000x-1');
  await saveProduct.click();
  await expect(add).toContainText('000x-1 · Sample plate');
  await expect(add).toContainText('Stock In · 7 plates · Test rack');
~~~~

**Before**

~~~~js
  await page.getByRole('dialog', { name: 'Restore Product' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('link', { name: 'Edit product' }).click();
  await expect(quantity).toBeVisible();
  await page.getByLabel('Product name').fill('Updated plate');
  await page.getByRole('button', { name: 'Save Product Changes' }).click();
~~~~

**After**

~~~~js
  await page.getByRole('dialog', { name: 'Restore Product' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('link', { name: 'Edit product' }).click();
  await expect(quantity).toHaveValue('7');
  await page.getByLabel('Product name').fill('Updated plate');
  await page.getByRole('button', { name: 'Save Product Changes' }).click();
~~~~

### frontend/test/inventory-refinement.spec.js

**Before**

~~~~js
test('inventory cards, filters, row navigation and shared Add Product route', async ({ page }, testInfo) => {
  const row = { id: 20, sku: 'TEST-020', name: 'Inventory fixture', category: 'Parts', stock_unit: 'pieces',
    stock_status: 'not_initialized', active: 1, locations: [], stock: [] };
  const productRequests = [];
  await page.route('**/api/**', async route => {
~~~~

**After**

~~~~js
test('inventory cards, filters, row navigation and shared Add Product route', async ({ page }, testInfo) => {
  const row = { id: 20, sku: 'TEST-020', name: 'Inventory fixture', category: 'Parts', stock_unit: 'pieces',
    stock_status: 'not_initialized', available_quantity: null, active: 1, locations: [], stock: [] };
  const productRequests = [];
  await page.route('**/api/**', async route => {
~~~~

### frontend/test/live-data-transition.spec.js

**Before**

~~~~js
  let online = true;
  let empty = false;
  await page.addInitScript(() => {
    localStorage.setItem('javapro.inventory.prototype.v1', JSON.stringify({ products: [{ id: 1, sku: 'RETIRED-LOCAL-ROW', name: 'Retired local product' }] }));
~~~~

**After**

~~~~js
  let online = true;
  let empty = false;
  let malformed = false;
  await page.addInitScript(() => {
    localStorage.setItem('javapro.inventory.prototype.v1', JSON.stringify({ products: [{ id: 1, sku: 'RETIRED-LOCAL-ROW', name: 'Retired local product' }] }));
~~~~

**Before**

~~~~js
      products: empty ? 0 : 7, distribution: empty ? { healthy: 0, low: 0, out: 0, notInitialized: 0 }
        : { healthy: 4, low: 1, out: 1, notInitialized: 1 },
      totalValue: '0', missingCosts: empty ? 0 : 1, averages: empty ? [] : [{ unit: 'pieces', average: '3.33' }],
      stockHealth: empty ? null : 4 / 6 * 100, availableRemnants: 0, returnedProducts: 0, categories: [], recentMovements: [],
    } })
~~~~

**After**

~~~~js
      products: empty ? 0 : 7, distribution: empty ? { healthy: 0, low: 0, out: 0, notInitialized: 0 }
        : { healthy: 4, low: 1, out: 1, notInitialized: 1 },
      totalValue: malformed ? 'invalid' : '0', missingCosts: empty ? 0 : 1, averages: empty ? [] : [{ unit: 'pieces', average: '3.33' }],
      stockHealth: empty ? null : 4 / 6 * 100, availableRemnants: 0, returnedProducts: 0, categories: [], recentMovements: [],
    } })
~~~~

**Before**

~~~~js
  await expect(cards.getByRole('article').filter({ hasText: 'Total Products' })).toContainText('0');
  await expect(page.getByText('No active products to classify.')).toBeVisible();
  await expect(pie).toHaveCount(0);
});
~~~~

**After**

~~~~js
  await expect(cards.getByRole('article').filter({ hasText: 'Total Products' })).toContainText('0');
  await expect(page.getByText('No active products to classify.')).toBeVisible();
  malformed = true;
  await page.reload();
  await expect(page.getByRole('alert')).toHaveText('The inventory service returned an invalid response. Try again.');
  await expect(cards).toHaveCount(0);
  await expect(pie).toHaveCount(0);
});
~~~~

### frontend/test/product-transactions.spec.js

**Before**

~~~~js
test('product transfer reviews balances and leaves unsaved product metadata intact', async ({ page }) => {
  const locations = [{ id: 2, name: 'Rack A', active: 1 }, { id: 3, name: 'Rack B', active: 1 }];
  const item = { id: 12, sku: 'TEST-12', name: 'Test part', active: 1, stock_unit: 'pieces', category_id: 1, default_location_id: 2 };
  let counts = [7, 2];
  let versions = ['3', '1'];
~~~~

**After**

~~~~js
test('product transfer reviews balances and leaves unsaved product metadata intact', async ({ page }) => {
  const locations = [{ id: 2, name: 'Rack A', active: 1 }, { id: 3, name: 'Rack B', active: 1 }];
  const item = { id: 12, sku: 'TEST-12', name: 'Test part', active: 1, stock_unit: 'pieces', category_id: 1, default_location_id: 2, stock: [] };
  let counts = [7, 2];
  let versions = ['3', '1'];
~~~~

### New file shared/product-validation.js

~~~~js
export const productLimits = {
  sku: 50, name: 150, materialGrade: 100, machinery: 150, description: 500,
};
export const productFields = {
  sku: 'SKU', name: 'Product name', materialGrade: 'Material grade', machinery: 'Machinery', description: 'Description',
};
export const dimensionLabels = {
  length_mm: 'Length', width_mm: 'Width', height_mm: 'Height', diameter_mm: 'Diameter',
  thickness_mm: 'Thickness', wall_thickness_mm: 'Wall thickness', second_leg_mm: 'Second leg',
};
export const dimensionKeys = Object.keys(dimensionLabels);
export const productUnits = ['pieces', 'lengths', 'sheets', 'plates'];
export const productForms = [
  ['sheet', 'Sheet', ['length_mm','width_mm','thickness_mm'], true],
  ['plate', 'Plate', ['length_mm','width_mm','thickness_mm'], true],
  ['round_bar', 'Round Bar', ['length_mm','diameter_mm']],
  ['flat_bar', 'Flat Bar', ['length_mm','width_mm','thickness_mm']],
  ['square_bar', 'Square Bar', ['length_mm','width_mm']],
  ['round_pipe', 'Round Pipe', ['length_mm','diameter_mm','wall_thickness_mm']],
  ['square_tube', 'Square Tube', ['length_mm','width_mm','wall_thickness_mm']],
  ['rectangular_tube', 'Rectangular Tube', ['length_mm','width_mm','height_mm','wall_thickness_mm']],
  ['angle_bar', 'Angle Bar', ['length_mm','width_mm','second_leg_mm','thickness_mm']],
  ['other', 'Other', dimensionKeys],
].map(([id, name, fields, planar = false]) => ({ id, name, fields, planar }));

export function dimensionLabel(form, key) {
  if (form === 'angle_bar' && key === 'width_mm') return 'First leg';
  if (form === 'round_pipe' && key === 'diameter_mm') return 'Outside diameter';
  if (['square_tube', 'rectangular_tube'].includes(form) && ['width_mm', 'height_mm'].includes(key)) {
    return 'Outside ' + dimensionLabels[key].toLowerCase();
  }
  return dimensionLabels[key];
}

export const absent = value => value == null || (typeof value === 'string' && value.trim() === '');
export const sameDecimal = (left, right) => absent(left) || absent(right)
  ? absent(left) && absent(right)
  : String(left).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^0+(?=\d)/, '') ===
    String(right).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^0+(?=\d)/, '');

export function geometryError(form, tracking, grade, dimensions, previous = null) {
  const config = productForms.find(entry => entry.id === form);
  const sameForm = previous && form === (previous.material_form ?? '');
  const unchanged = sameForm && tracking === Boolean(previous.remnant_tracking_enabled) &&
    grade === (previous.material_grade ?? '') && dimensionKeys.every(key => sameDecimal(dimensions[key], previous[key]));
  if (unchanged) return;
  if (tracking && (!config || form === 'other')) return ['materialForm', 'Select a measurable form for remnant tracking.'];
  if (tracking && !grade) return ['materialGrade', 'Enter a material grade for remnant tracking.'];
  for (const key of dimensionKeys) {
    const applicable = config?.fields.includes(key);
    const label = dimensionLabel(form, key);
    const value = dimensions[key];
    if (absent(value)) {
      if (tracking && applicable) return [key, label + ' is required for remnant tracking.'];
      continue;
    }
    if (!applicable && !(sameForm && sameDecimal(value, previous[key]))) {
      return [key, 'Clear ' + label.toLowerCase() + ' because it does not apply to the selected material form.'];
    }
    if (!/^\d{1,11}(?:\.\d{1,3})?$/.test(String(value)) || Number(value) <= 0) {
      return [key, label + ' must be positive with up to 11 whole digits and three decimal places.'];
    }
  }
  // DECIMAL(14,3) values fit below the safe-integer limit in thousandths.
  const [width, height, wall, diameter, leg, thickness] =
    ['width_mm','height_mm','wall_thickness_mm','diameter_mm','second_leg_mm','thickness_mm']
      .map(key => Math.round(Number(dimensions[key] || 0) * 1000));
  if (form === 'square_tube' && height && width && height !== width) return ['height_mm', 'A square tube must have equal outside widths.'];
  const spans = form === 'round_pipe' ? [diameter] :
    form === 'square_tube' ? [width] : form === 'rectangular_tube' ? [width, height] : [];
  if (wall && spans.some(span => span && 2 * wall >= span)) {
    return ['wall_thickness_mm', 'Wall thickness must be less than half the outside cross-section.'];
  }
  if (form === 'angle_bar' && thickness && [width, leg].some(span => span && thickness >= span)) {
    return ['thickness_mm', 'Angle thickness must be smaller than both legs.'];
  }
}
~~~~
