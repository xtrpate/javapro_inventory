import { Router } from 'express';
import { catalogueDirectoryRouter } from './catalogue-directory.js';
import { createHash, randomUUID } from 'node:crypto';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { maxMovementQuantity, movementInput, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, queryFields, requestFields } from './validation.js';
import { productBalances } from './stock-classification.js';
import { alertWritesAvailable, reconcileStockAlerts } from './stock-alerts.js';
import { absent, catalogueGeometryError, dimensionKeys as keys, dimensionLabels as labels, productFields, productForms as forms,
  productLimits, productUnits as units, sameDecimal } from '../../shared/product-validation.js';

const maxId = 4294967295;
const idField = (value, name) => integer(value, name, { max: maxId });
const fields = ['sku','name','category_id','default_location_id','description','material_form','material_grade',
  'stock_unit','remnant_tracking_enabled',...keys,'machinery','unit_cost','reorder_level'];
export { fields as catalogueColumns };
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
  const form = typeof input.materialForm === 'string' ? input.materialForm.trim() :
    input.materialForm === null && previous?.material_form === null ? '' : input.materialForm;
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
  for (const [table, selection, previous] of [['categories', product.category, existing?.category_id],
    ['locations', product.location, existing?.default_location_id]]) {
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

export function updateCatalogueProduct(connection, id, body) {
  return saveProduct(connection, null, body, id);
}

export function newProductInput({ quantity, requestId, ...body }) {
  const product = catalogueProductInput(body);
  const supplied = quantity === undefined || quantity === '' ? 0 : quantity;
  if (typeof supplied === 'string' && !/^\d+$/.test(supplied)) throw new HttpError(400, 'Quantity must be a non-negative whole number.', 'quantity');
  const count = validateField('quantity', () => integer(supplied, 'Quantity', { min: 0, max: maxMovementQuantity }));
  const receiptId = requestId === undefined ? (count ? randomUUID() : null) : movementRequestId(requestId);
  return { product, body, count, requestId: receiptId };
}

async function createProduct(input, actorId) {
  const { product, body, count, requestId } = newProductInput(input);
  if (!count) return { id: await transaction(connection => saveProduct(connection, product, body)) };
  const requestHash = createHash('sha256').update(JSON.stringify(['product-registration', actorId, product.values, count])).digest('hex');
  for (let attempt = 0; ; attempt++) {
    try {
      return await transaction(async connection => {
        const [[actor]] = await connection.execute("SELECT id FROM users WHERE id=? AND active=TRUE AND role='admin' FOR SHARE", [actorId]);
        if (!actor) throw new HttpError(403, 'Administrator access is required.');
        const id = await saveProduct(connection, product, body);
        const movement = movementInput({
          kind: 'in', requestId, reason: 'Product registration',
          lines: [{ productId: id, locationId: product.location, quantity: count }],
        });
        const receipt = await writeMovement(connection, movement, actorId, requestHash);
        return { id, movement: receipt };
      });
    } catch (error) {
      if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code) && attempt < 2) continue;
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const [[existing]] = await db.execute(`SELECT m.id,m.request_hash,m.transaction_code,x.product_id
        FROM stock_movements m JOIN stock_movement_lines x ON x.movement_id=m.id WHERE m.request_id=?`, [requestId]);
      if (!existing) throw error;
      if (existing.request_hash !== requestHash) throw new HttpError(409, 'This request ID belongs to a different posting.');
      return { id: existing.product_id, movement: { id: String(existing.id), reference: existing.transaction_code, replayed: true } };
    }
  }
}

export function catalogueRouter() {
  const router = Router();
  router.use(catalogueDirectoryRouter());
  router.get('/lookups', authenticate, async (_req, res) => {
    const [[categories], [locations]] = await Promise.all(lookupTables.map(table => db.query('SELECT id,name,active FROM ' + table + ' ORDER BY name,id')));
    res.json({ categories, locations, catalogue: { forms, units, labels } });
  });
  for (const table of lookupTables) {
    router.post('/' + table, authenticate, admin, async (req, res) => {
      requestFields(req.body, ['name']);
      const name = field(req.body?.name, 'Name', 120);
      const [result] = await db.execute('INSERT INTO ' + table + ' (name) VALUES (?)', [name]);
      res.status(201).json({ id: result.insertId, name });
    });
    router.patch('/' + table + '/:id', authenticate, admin, async (req, res) => {
      const id = idField(req.params.id, 'Entry');
      requestFields(req.body, ['name', 'active']);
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
    });
  }
  router.get('/products', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'category', 'location', 'page', 'pageSize', 'active', 'status', 'sort']);
    const q = field(req.query.q, 'Search', 200, { optional: true });
    const category = req.query.category ? idField(req.query.category, 'Category') : null;
    const location = req.query.location ? idField(req.query.location, 'Storage location') : null;
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const pageSize = integer(req.query.pageSize ?? 25, 'Page size', { max: 100 });
    if (![10, 25, 50, 100].includes(pageSize)) throw new HttpError(400, 'Select a supported page size.');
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
    const [[products], [[{ total }]]] = await Promise.all([
      db.execute('SELECT p.id,p.sku,p.name,p.active,p.material_form,p.material_grade,p.stock_unit,c.name AS category,l.name AS default_location,p.machinery, ' +
        '(SELECT b.quantity FROM (' + productBalances + ') b WHERE b.product_id=p.id) AS available_quantity ' +
        from + match + ' ORDER BY ' + sort + ' LIMIT ? OFFSET ?', [...params, pageSize, (page - 1) * pageSize]),
      db.execute('SELECT COUNT(*) AS total ' + from + match, params),
    ]);
    res.json({ products, total: Number(total), page, pageSize });
  });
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
  router.put('/products/:id', authenticate, admin, async (req, res) => {
    const body = req.body ?? {};
    const id = idField(req.params.id, 'Product');
    await transaction(async connection => {
      await updateCatalogueProduct(connection, id, body);
      await reconcileStockAlerts(connection, [id], req.user.id);
    });
    res.sendStatus(204);
  });
  router.patch('/products/:id/status', authenticate, admin, async (req, res) => {
    const id = idField(req.params.id, 'Product');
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
  });
  return router;
}
