import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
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

async function saveProduct(body, id = null) {
  const product = catalogueProductInput(body);
  if (id && typeof body.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
  return transaction(async connection => {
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
    for (const [table, selection, previous] of [['categories', product.category, existing?.category_id],
      ['locations', product.location, existing?.default_location_id]]) {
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
  });
}

export function catalogueRouter() {
  const router = Router();
  router.get('/lookups', authenticate, async (_req, res) => {
    const [[categories], [locations]] = await Promise.all(lookupTables.map(table => db.query('SELECT id,name,active FROM ' + table + ' ORDER BY name,id')));
    res.json({ categories, locations, catalogue: { forms, units, labels } });
  });
  for (const table of lookupTables) {
    router.post('/' + table, authenticate, admin, async (req, res) => {
      const name = field(req.body?.name, 'Name', 120);
      const [result] = await db.execute('INSERT INTO ' + table + ' (name) VALUES (?)', [name]);
      res.status(201).json({ id: result.insertId, name });
    });
    router.patch('/' + table + '/:id', authenticate, admin, async (req, res) => {
      const id = idField(req.params.id, 'Entry');
      const name = field(req.body?.name, 'Name', 120);
      if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select an active or inactive status.');
      const [result] = await db.execute('UPDATE ' + table + ' SET name=?,active=? WHERE id=?', [name, req.body.active, id]);
      if (!result.affectedRows) throw new HttpError(404, 'The entry was not found.');
      res.sendStatus(204);
    });
  }
  router.get('/products', authenticate, async (req, res) => {
    const q = field(req.query.q, 'Search', 200, { optional: true });
    const category = req.query.category ? idField(req.query.category, 'Category') : null;
    const location = req.query.location ? idField(req.query.location, 'Storage location') : null;
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const active = req.query.active === 'true' ? true : req.query.status === 'inactive' ? false : req.query.status === 'active' ? true : null;
    const sort = req.query.sort === 'name' ? 'p.name,p.sku,p.id' : 'p.sku,p.id';
    const from = `FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN locations l ON l.id=p.default_location_id
      WHERE (? IS NULL OR p.category_id=?) AND (? IS NULL OR p.default_location_id=?) AND (? IS NULL OR p.active=?)`;
    const args = [category, category, location, location, active, active];
    const words = q ? q.split(/\s+/).slice(0, 20) : [];
    const match = words.map(() => ` AND LOCATE(?, CONCAT_WS(' ',p.sku,p.name,c.name,l.name,p.machinery,p.material_grade,p.description,
      REPLACE(p.material_form,'_',' '), p.stock_unit, ${keys.map(key => 'p.' + key).join(',')}))>0`).join('');
    const params = [...args, ...words];
    const [[products], [[{ total }]]] = await Promise.all([
      db.execute('SELECT p.id,p.sku,p.name,p.active,p.material_form,p.material_grade,p.stock_unit,c.name AS category,l.name AS default_location,p.machinery ' +
        from + match + ' ORDER BY ' + sort + ' LIMIT 25 OFFSET ?', [...params, (page - 1) * 25]),
      db.execute('SELECT COUNT(*) AS total ' + from + match, params),
    ]);
    res.json({ products, total: Number(total), page });
  });
  router.get('/products/:id', authenticate, async (req, res) => {
    const id = idField(req.params.id, 'Product');
    const [[product]] = await db.execute(`SELECT p.*,c.name AS category,l.name AS default_location
      FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN locations l ON l.id=p.default_location_id WHERE p.id=?`, [id]);
    if (!product) throw new HttpError(404, 'Product was not found.');
    const [stock] = await db.execute(`SELECT l.id,l.name AS location,b.quantity FROM stock_balances b JOIN locations l ON l.id=b.location_id
      WHERE b.product_id=? ORDER BY l.name,l.id`, [id]);
    res.json({ ...product, stock });
  });
  router.post('/products', authenticate, admin, async (req, res) => res.status(201).json({ id: await saveProduct(req.body ?? {}) }));
  router.put('/products/:id', authenticate, admin, async (req, res) => {
    await saveProduct(req.body ?? {}, idField(req.params.id, 'Product'));
    res.sendStatus(204);
  });
  router.patch('/products/:id/status', authenticate, admin, async (req, res) => {
    const id = idField(req.params.id, 'Product');
    if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
    const [result] = await db.execute('UPDATE products SET active=?,updated_at=UTC_TIMESTAMP() WHERE id=?', [req.body.active, id]);
    if (!result.affectedRows) throw new HttpError(404, 'Product was not found.');
    res.sendStatus(204);
  });
  return router;
}
