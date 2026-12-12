import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import ExcelJS from 'exceljs';
import { withConnection } from './db.js';
import { catalogueColumns, catalogueProductInput } from './catalogue.js';
import { HttpError, field, integer, requestFields } from './validation.js';
import { maxMovementQuantity } from './movements.js';
import { productBalances, productStockStatus } from './stock-classification.js';
import { dimensionKeys, productForms, productUnits, sameDecimal } from '../../shared/product-validation.js';
import { inventoryColumns, suggestMapping } from '../../shared/inventory-workbook.js';
import { mappedValue, maxWorkbookColumns, maxWorkbookRows, styledSheet } from './inventory-workbook.js';

const maxId = 4294967295;
const ephemeralKey = randomBytes(32);
const catalogueMap = {
  name: 'name', category: 'category_id', defaultLocation: 'default_location_id', materialForm: 'material_form',
  materialGrade: 'material_grade', stockUnit: 'stock_unit', unitCost: 'unit_cost', reorderLevel: 'reorder_level',
  description: 'description', machinery: 'machinery', ...Object.fromEntries(dimensionKeys.map(key => [key, key])),
};
const normalized = value => value.normalize('NFC').trim().toLowerCase();
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const balanceKey = (product, location) => product + ':' + location;

export async function readInventorySnapshot(connection, productIds) {
  const criteria = productIds ? ' WHERE p.id IN (' + productIds.map(() => '?').join(',') + ')' : '';
  const [products] = await connection.execute(`SELECT p.*,COALESCE(b.quantity,0) AS available,
    ${productStockStatus} AS stock_status,
    EXISTS(SELECT 1 FROM stock_movement_lines x WHERE x.product_id=p.id) OR
      EXISTS(SELECT 1 FROM stock_balances s WHERE s.product_id=p.id AND (s.has_movement=TRUE OR s.quantity>0)) AS posted,
    EXISTS(SELECT 1 FROM stock_movement_lines x JOIN material_issue_units u ON u.source_movement_line_id=x.id WHERE x.product_id=p.id)
      OR EXISTS(SELECT 1 FROM remnants r WHERE r.product_id=p.id) AS tracked
    FROM products p LEFT JOIN (${productBalances}) b ON p.id=b.product_id${criteria} ORDER BY p.sku,p.id`, productIds || []);
  const [categories] = await connection.query('SELECT id,name,active FROM categories ORDER BY id');
  const [locations] = await connection.query('SELECT id,name,active FROM locations ORDER BY id');
  const [balances] = await connection.execute('SELECT product_id,location_id,quantity,version,has_movement FROM stock_balances' +
    criteria.replace('p.id', 'product_id') + ' ORDER BY product_id,location_id', productIds || []);
  return { products, categories, locations, balances };
}

export function inventorySnapshot() {
  return withConnection(async connection => {
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION READ ONLY, WITH CONSISTENT SNAPSHOT');
    try {
      const snapshot = await readInventorySnapshot(connection);
      await connection.commit();
      return snapshot;
    } catch (error) {
      await connection.rollback();
      throw error;
    }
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
  const encoded = Buffer.from(JSON.stringify(values)).toString('base64url');
  return encoded + '.' + sign(encoded, key).toString('base64url');
}

function verifyRow(token, key) {
  if (typeof token !== 'string' || !/^[\w-]{1,600}\.[\w-]{43}$/.test(token)) return null;
  const [encoded, mac] = token.split('.');
  const decoded = Buffer.from(mac, 'base64url');
  if (decoded.toString('base64url') !== mac || !timingSafeEqual(sign(encoded, key), decoded)) return null;
  try { return JSON.parse(Buffer.from(encoded, 'base64url')); } catch { return null; }
}

const catalogFingerprint = (p, category, defaultLocation) => digest([
  ...catalogueColumns.map(column => p[column]), p.active, p.updated_at, category?.name, category?.active, defaultLocation?.name, defaultLocation?.active,
]);
const quantityAt = (balance, location) => balance?.has_movement && location?.active ? Number(balance.quantity) : null;
const balanceFingerprint = (balance, location) => [
  balance ? String(balance.version) : null, balance?.quantity ?? null, Boolean(balance?.has_movement),
  location?.name ?? null, Boolean(location?.active),
];

function makeIndexes(snapshot) {
  const locations = new Map(snapshot.locations.map(row => [row.id, row]));
  const productBalances = new Map();
  for (const row of snapshot.balances) {
    if (!productBalances.has(row.product_id)) productBalances.set(row.product_id, []);
    productBalances.get(row.product_id).push([row.location_id, balanceFingerprint(row, locations.get(row.location_id))]);
  }
  return {
    products: new Map(snapshot.products.map(p => [p.id, p])),
    skus: new Map(snapshot.products.map(p => [normalized(p.sku), p])),
    categories: new Map(snapshot.categories.map(row => [row.id, row])),
    locations,
    categoryNames: new Map(snapshot.categories.map(row => [normalized(row.name), row])),
    locationNames: new Map(snapshot.locations.map(row => [normalized(row.name), row])),
    balances: new Map(snapshot.balances.map(row => [balanceKey(row.product_id, row.location_id), row])),
    stockRevisions: new Map([...productBalances].map(([id, rows]) => [id, digest(rows.sort((a, b) => a[0] - b[0]))])),
  };
}

const formLabel = id => productForms.find(form => form.id === id)?.name || id;

export async function exportInventoryWorkbook(snapshot) {
  const secret = signingKey();
  const indexes = makeIndexes(snapshot);
  const book = new ExcelJS.Workbook();
  book.creator = 'JAVAPRO Inventory';
  const exportId = randomUUID();
  const exportedAt = new Date().toISOString();
  const inventory = styledSheet(book, 'Inventory by Location', [...Object.values(inventoryColumns), 'Stock Status']);
  inventory.getColumn(Object.keys(inventoryColumns).indexOf('baseline') + 1).hidden = true;
  inventory.getColumn(2).numFmt = '@';
  const summary = styledSheet(book, 'Product Summary', ['JAVAPRO Product ID', 'SKU', 'Product Name', 'Category', 'Stock Unit', 'Total Available Across Locations', 'Stock Status']);
  summary.getColumn(2).numFmt = '@';
  const notes = styledSheet(book, 'Export Information', ['Field', 'Value']);
  notes.addRows([['Export ID', exportId], ['Exported at UTC', exportedAt], ['Baseline format', 'JAVAPRO signed row v1'],
    ['Editable sheet', 'Inventory by Location'], ['Quantity meaning', 'Inventory rows show location quantities. Product Summary shows the aggregate.'],
    ['Blank values', 'Blank quantity is not zero. Missing costs and dimensions remain blank.']]);
  const byProduct = new Map();
  for (const balance of snapshot.balances) {
    if (!byProduct.has(balance.product_id)) byProduct.set(balance.product_id, []);
    byProduct.get(balance.product_id).push(balance.location_id);
  }
  for (const p of snapshot.products) {
    const category = indexes.categories.get(p.category_id);
    const defaultLocation = indexes.locations.get(p.default_location_id);
    const productRevision = catalogFingerprint(p, category, defaultLocation);
    summary.addRow([p.id, p.sku, p.name, category?.name, p.stock_unit, p.stock_status === 'not_initialized' ? null : Number(p.available), p.stock_status]);
    const locations = byProduct.get(p.id) || [];
    if (!locations.length) locations.push(p.default_location_id ?? null);
    for (const locationId of locations) {
      const location = indexes.locations.get(locationId);
      const balance = indexes.balances.get(balanceKey(p.id, locationId));
      const quantity = quantityAt(balance, location);
      const metadata = Object.fromEntries(Object.entries(catalogueMap).map(([key, column]) => [key, p[column]]));
      const values = { ...metadata, productId: p.id, sku: p.sku, category: category?.name, defaultLocation: defaultLocation?.name,
        location: location?.name, materialForm: formLabel(p.material_form), quantity,
        baseline: signRow([1, exportId, p.id, locationId, productRevision, balanceFingerprint(balance, location), quantity,
          indexes.stockRevisions.get(p.id) ?? null], secret) };
      inventory.addRow([...Object.keys(inventoryColumns).map(key => values[key] ?? null), p.stock_status]);
    }
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function sheetHeaders(sheet, row) {
  const cells = [];
  sheet.getRow(row).eachCell((cell, column) => {
    if (cell.type === ExcelJS.ValueType.String && typeof cell.value === 'string' && cell.value.trim()) {
      cells.push({ column, value: cell.value.trim().slice(0, 120) });
    }
  });
  return cells;
}

function validatedMapping(sheet, header, supplied) {
  const cells = sheetHeaders(sheet, header);
  const mapping = supplied ?? suggestMapping(cells);
  requestFields(mapping, Object.keys(inventoryColumns));
  const columns = new Set(cells.map(cell => cell.column));
  const used = new Set();
  for (const [key, value] of Object.entries(mapping)) {
    if (typeof value !== 'string' && typeof value !== 'number') throw new HttpError(400, 'Select a valid worksheet column.');
    const column = integer(value, 'Column', { max: maxWorkbookColumns });
    if (!columns.has(column) || used.has(column)) throw new HttpError(400, 'Map each field to a different named worksheet column.');
    used.add(column);
    mapping[key] = column;
  }
  if (!mapping.productId && !mapping.sku) throw new HttpError(400, 'Map JAVAPRO Product ID or SKU. Legacy item numbers and product names are not identifiers.');
  return mapping;
}

function resolveProduct(values, indexes) {
  if (values.productId === '' && !values.sku) throw new HttpError(400, 'Enter a product ID or SKU.');
  if (values.productId != null && values.productId !== '' && !/^[1-9]\d*$/.test(String(values.productId))) {
    throw new HttpError(400, 'Use an exact JAVAPRO product ID without zero padding, or map the SKU.');
  }
  const id = values.productId ? integer(values.productId, 'Product ID', { max: maxId }) : null;
  if (values.sku != null && typeof values.sku !== 'string') throw new HttpError(400, 'Store SKU as text to preserve its formatting.');
  const sku = values.sku ? field(values.sku, 'SKU', 80) : '';
  if (!id && !sku) throw new HttpError(400, 'Enter a product ID or SKU.');
  const byId = id && indexes.products.get(id);
  const bySku = sku && indexes.skus.get(normalized(sku));
  if (id && sku && (!byId || !bySku || byId.id !== bySku.id)) throw new HttpError(400, 'Product ID and SKU do not identify the same existing product.');
  return byId || bySku;
}

function catalogueChanges(values, product, indexes) {
  const catalogue = Object.fromEntries(Object.entries(catalogueMap).map(([key, column]) => [key, product[column]]));
  const changes = {};
  const oldCategory = indexes.categories.get(product.category_id);
  const oldDefault = indexes.locations.get(product.default_location_id);
  for (const [fieldName, column] of Object.entries(catalogueMap)) {
    const value = values[fieldName];
    if (value == null || value === '') continue;
    const current = product[column];
    if (fieldName === 'materialForm' && value === formLabel(current)) continue;
    if (fieldName === 'stockUnit' && value === current) continue;
    let next = value;
    if (fieldName === 'category' || fieldName === 'defaultLocation') {
      if (typeof value !== 'string') throw new HttpError(400, 'Use the exact existing category or location name.');
      const choices = fieldName === 'category' ? indexes.categoryNames : indexes.locationNames;
      const row = choices.get(normalized(value));
      if (!row || (!row.active && row.id !== current)) throw new HttpError(400, 'Select an existing active category or default location.');
      next = row.id;
    }
    if (fieldName === 'materialForm' && typeof value === 'string') {
      const form = productForms.find(entry => [entry.id, normalized(entry.name)].includes(normalized(value)));
      next = form?.id ?? value;
    }
    if (fieldName === 'stockUnit' && typeof value === 'string') next = normalized(value);
    if ([...dimensionKeys, 'unitCost', 'reorderLevel'].includes(fieldName) ? sameDecimal(next, current) :
      next === (typeof current === 'string' ? current.trim() : current)) continue;
    catalogue[fieldName] = next;
    changes[fieldName] = { current: fieldName === 'category' ? oldCategory?.name ?? null :
      fieldName === 'defaultLocation' ? oldDefault?.name ?? null : current, proposed: next };
  }
  if (!Object.keys(changes).length) return changes;
  const { category, defaultLocation, materialForm, ...editable } = catalogue;
  const validated = catalogueProductInput({ ...editable, sku: product.sku, categoryId: category, locationId: defaultLocation,
    materialForm: materialForm ?? '', remnantTracking: Boolean(product.remnant_tracking_enabled) }, product);
  if ((changes.stockUnit && Number(product.posted)) || (validated.specificationChanged && Number(product.tracked))) {
    throw new HttpError(400, 'Posted inventory or tracked material prevents this unit or specification change.');
  }
  for (const [key, change] of Object.entries(changes)) {
    const candidate = validated.values[catalogueColumns.indexOf(catalogueMap[key])];
    change.proposed = key === 'category' ? indexes.categories.get(candidate)?.name :
      key === 'defaultLocation' ? indexes.locations.get(candidate)?.name : candidate;
  }
  return changes;
}

export function syncCatalogueBody(product, changes, snapshot) {
  const catalogue = Object.fromEntries(Object.entries(catalogueMap).map(([key, column]) => [key, changes[key]?.proposed ?? product[column]]));
  const { category, defaultLocation, materialForm, ...editable } = catalogue;
  const lookupId = (rows, value) => typeof value === 'string' ? rows.find(row => row.name === value)?.id : value;
  return { ...editable, sku: product.sku, categoryId: lookupId(snapshot.categories, category),
    locationId: lookupId(snapshot.locations, defaultLocation), materialForm: materialForm ?? '',
    remnantTracking: Boolean(product.remnant_tracking_enabled), active: Boolean(product.active) };
}

function previewRow(values, indexes, key) {
  const product = resolveProduct(values, indexes);
  if (!product) return { status: 'unknown_product', message: 'No existing product matches the selected identifier.' };
  const locationName = field(values.location, 'Storage location', 120, { optional: true });
  const location = locationName ? indexes.locationNames.get(normalized(locationName)) : null;
  if (locationName && !location) throw new HttpError(400, 'Storage location does not match an existing location.');
  const balance = indexes.balances.get(balanceKey(product.id, location?.id));
  const current = quantityAt(balance, location);
  const quantity = values.quantity == null || values.quantity === '' ? null :
    integer(values.quantity, 'Quantity', { min: 0, max: maxId });
  if (quantity != null && (!product.active || !location?.active || !productUnits.includes(product.stock_unit))) {
    throw new HttpError(400, 'Quantity requires an active product, active storage location, and a supported unit.');
  }
  const changes = catalogueChanges(values, product, indexes);
  const doesChangeQuantity = quantity !== null && quantity !== current;
  const delta = doesChangeQuantity ? quantity - (current ?? 0) : null;
  if (delta != null && Math.abs(delta) > maxMovementQuantity) {
    throw new HttpError(400, 'The quantity difference exceeds the supported limit for one stock adjustment.');
  }
  const stockChange = doesChangeQuantity ? delta < 0 ? 'quantity_decrease' : delta > 0 ? 'quantity_increase' : 'zero_initialization' : null;
  const proposed = stockChange && stockChange !== 'zero_initialization' ? stockChange :
    Object.keys(changes).length ? 'product_change' : 'unchanged';
  const token = values.baseline;
  const baseline = verifyRow(token, key);
  const sameRow = baseline?.[0] === 1 && baseline[2] === product.id && baseline[3] === (location?.id ?? null);
  const fingerprintsMatch = sameRow && baseline[4] === catalogFingerprint(product,
    indexes.categories.get(product.category_id), indexes.locations.get(product.default_location_id)) &&
    JSON.stringify(baseline[5]) === JSON.stringify(balanceFingerprint(balance, location)) &&
    baseline[7] === (indexes.stockRevisions.get(product.id) ?? null);
  const hasChanges = doesChangeQuantity || Object.keys(changes).length > 0;
  let message;
  if (token && !sameRow) message = 'The baseline signature is invalid or belongs to another product or location.';
  else if (sameRow && !fingerprintsMatch) message = 'Catalogue information or a stock balance version changed after export.';
  else if (!token && hasChanges) message = 'No verifiable export baseline. Reconcile the proposed change before future approval.';
  else if (stockChange === 'zero_initialization') message = 'Explicit zero at an uninitialized location requires a separate initialization review.';
  return {
    status: message ? 'conflict' : proposed, proposed, message: message ?? null,
    productId: product.id, sku: product.sku, name: product.name, locationId: location?.id ?? null, location: location?.name ?? null,
    current, quantity, delta, changes, stockChange, baseline: fingerprintsMatch ? 'verified' : sameRow ? 'stale' : token ? 'invalid' : 'missing',
    exportedQuantity: sameRow ? baseline[6] : null, baselineVersion: sameRow ? baseline[5][0] : null,
  };
}

export function recheckInventoryRows(rows, snapshot) {
  const indexes = makeIndexes(snapshot);
  const key = signingKey();
  return rows.map(row => previewRow(row.input, indexes, key));
}

export function compareWorksheet(sheet, header, supplied, snapshot) {
  if (!Number.isSafeInteger(header) || header < 1 || header > maxWorkbookRows) throw new HttpError(400, 'Select a valid header row.');
  const mapping = validatedMapping(sheet, header, supplied);
  const indexes = makeIndexes(snapshot);
  const key = signingKey();
  const rows = [];
  const seen = new Map();
  const metadata = new Map();
  for (let number = header + 1; number <= sheet.rowCount; number++) {
    const row = sheet.getRow(number);
    const values = {};
    let preview;
    let cellError;
    for (const [name, column] of Object.entries(mapping)) {
      try { values[name] = mappedValue(row.getCell(column)); }
      catch (error) {
        if (!(error instanceof HttpError)) throw error;
        cellError ??= error;
      }
    }
    try {
      if (cellError) throw cellError;
      if (Object.values(values).every(value => value === '')) continue;
      preview = previewRow(values, indexes, key);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      preview = { status: 'invalid', message: error.message };
    }
    const entry = { row: number, sku: typeof values.sku === 'string' ? values.sku : '', ...preview, input: values };
    rows.push(entry);
    let identity;
    try {
      const productId = entry.productId ?? resolveProduct(values, indexes)?.id;
      if (productId && (values.location == null || typeof values.location === 'string')) {
        const location = values.location ? indexes.locationNames.get(normalized(values.location)) : null;
        if (!values.location || location) identity = balanceKey(productId, location?.id);
      }
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
    }
    if (!identity) continue;
    if (seen.has(identity)) {
      for (const item of [entry, seen.get(identity)]) {
        if (item.status !== 'invalid') Object.assign(item, { status: 'invalid', message: 'Duplicate product and location row in workbook.' });
      }
    } else seen.set(identity, entry);
    for (const [fieldName, change] of Object.entries(entry.changes || {})) {
      const group = entry.productId + ':' + fieldName;
      if (!metadata.has(group)) metadata.set(group, []);
      metadata.get(group).push([entry, change.proposed]);
    }
  }
  if (!rows.length) throw new HttpError(400, 'No rows contain mapped values below the header.');
  for (const group of metadata.values()) {
    if (new Set(group.map(([, value]) => JSON.stringify(value))).size < 2) continue;
    for (const [row] of group) {
      if (row.status !== 'invalid') Object.assign(row, { status: 'conflict', message: 'This workbook proposes different catalogue values for the same product.' });
    }
  }
  return { mapping, rows, counts: rows.reduce((counts, row) => ({ ...counts, [row.status]: (counts[row.status] || 0) + 1 }), {}) };
}
