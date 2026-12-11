import { createFixtures, demoDate } from './fixtures.js';
import { migrateMaterialProduct, snapshotMaterial, textField, validateProductMaterial } from './materialGeometry.js';
import { prepareMaterialReturn, prepareRemnantIssue, transactionFields, updateRemnant } from './materialLedger.js';
import { reconcileReferences, transactionReference } from './referenceNumbers.js';
import { findStockUnit, stockQuantity, stockUnit } from './stockUnits.js';
import { reconcileStockAlerts, stockAlertTypes } from './stockAlerts.js';

export const storageKey = 'javapro.inventory.prototype.v1';
export const receiptTypes = { initial: 'Initial Inventory', delivery: 'New Delivery', other: 'Other Receipt' };

const isObject = row => row && typeof row === 'object' && !Array.isArray(row);
const isStockAlert = alert => isObject(alert) && Object.hasOwn(stockAlertTypes, alert.type) &&
  ['id', 'productName', 'sku', 'title'].every(key => typeof alert[key] === 'string') &&
  ['createdAt', 'updatedAt'].every(key => Number.isFinite(Date.parse(alert[key]))) &&
  Number.isSafeInteger(alert.productId);

function materialState(saved) {
  const next = { ...saved,
    products: saved.products.map(migrateMaterialProduct),
    remnants: saved.remnants ?? [],
    returns: saved.returns ?? [],
    remnantIssues: saved.remnantIssues ?? [],
    materialEvents: saved.materialEvents ?? [],
    stockAlerts: Array.isArray(saved.stockAlerts) ? saved.stockAlerts.filter(isStockAlert) : [],
  };
  return { ...next, referenceCounters: reconcileReferences(next) };
}

function decode(raw) {
  try {
    const saved = JSON.parse(raw);
    const validRows = rows => Array.isArray(rows) && rows.every(isObject);
    if (isObject(saved?.settings) && ['products','categories','locations','users','movements','imports']
      .every(key => validRows(saved[key])) && ['remnants','returns','remnantIssues','materialEvents']
      .every(key => saved[key] == null || validRows(saved[key])) &&
      (saved.remnants ?? []).every(row => isObject(row.material)) &&
      saved.movements.every(row => validRows(row.lines))) return materialState(saved);
  } catch {
    // A blocked or incomplete browser store can still run the demo in memory.
  }
  return null;
}

export function createDemoService(storage) {
  function read() {
    try { return storage?.getItem(storageKey) ?? null; }
    catch { return null; }
  }
  let savedRaw = read();
  const restored = decode(savedRaw);
  let data = restored || materialState(createFixtures());
  let incompatible = savedRaw !== null && !restored;
  const listeners = new Set();
  function withStockAlerts(next) {
    const stockAlerts = reconcileStockAlerts(next.stockAlerts, stockRows(next), new Date().toISOString());
    return stockAlerts === next.stockAlerts ? next : { ...next, stockAlerts };
  }
  function refresh() {
    const raw = read();
    if (raw === savedRaw) return;
    const newer = decode(raw);
    if (!newer) throw new Error('Browser storage changed. Reload to inspect the inventory.');
    savedRaw = raw;
    incompatible = false;
    data = withStockAlerts(newer);
    for (const listener of listeners) listener();
  }
  function commit(next, reset = false) {
    if (read() !== savedRaw) throw new Error('Inventory changed in another tab. Review and retry.');
    next = withStockAlerts({ ...next, referenceCounters: reconcileReferences(next) });
    let persisted = true;
    try {
      if (incompatible && !reset) throw new Error('Preserve incompatible saved data.');
      const raw = JSON.stringify(next);
      storage.setItem(storageKey, raw);
      savedRaw = raw;
      incompatible = false;
    }
    catch { persisted = false; }
    data = next;
    for (const listener of listeners) listener();
    return persisted;
  }
  const reconciled = withStockAlerts(data);
  if (reconciled !== data && read() === savedRaw) commit(reconciled);
  else data = reconciled;
  return {
    getSnapshot: () => data,
    syncStorage: refresh,
    hasIncompatibleStorage: () => incompatible,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readStockAlerts(id) {
      refresh();
      const now = new Date().toISOString();
      const stockAlerts = data.stockAlerts.map(alert => !alert.readAt && (id == null || alert.id === id)
        ? { ...alert, readAt: now } : alert);
      if (stockAlerts.some((alert, index) => alert !== data.stockAlerts[index])) return commit({ ...data, stockAlerts });
      return true;
    },
    save(collection, { initial_quantity: initialQuantity, ...record }) {
      refresh();
      const records = data[collection];
      const key = { products: 'sku', categories: 'name', locations: 'code', users: 'username' }[collection];
      const value = textField(record[key], key, collection === 'locations' ? 40 : collection === 'categories' ? 120 : 80, true);
      const name = textField(record.name, 'name', collection === 'products' ? 200 : 120, true);
      if (records.some(row => row.id !== record.id && row[key].toLowerCase() === value.toLowerCase())) {
        throw new Error('This ' + key + ' already exists.');
      }
      let extra = {};
      let starting = 0;
      if (collection === 'products') {
        const existing = record.id ? records.find(row => row.id === record.id) : null;
        const unit = record.unit == null ? stockUnit(existing) : findStockUnit(record.unit);
        if (!unit) throw new Error('Select a unit from the Unit list.');
        const perBox = unit.id === 'boxes' ? pieceQuantity(record.quantity_per_box) : null;
        if (unit.id === 'boxes' && (!perBox || perBox > 2147483647)) throw new Error('Enter a positive whole quantity per box.');
        if (unit.id === 'boxes' && record.tracking) throw new Error('Remnant tracking is available for individually counted material.');
        if (existing && (stockUnit(existing).id !== unit.id || (existing.quantity_per_box ?? null) !== perBox) &&
            data.movements.some(movement => movement.lines.some(line => line.product_id === existing.id))) {
          throw new Error('The unit and quantity per box are fixed after a stock movement is recorded.');
        }
        starting = initialQuantity === '' || initialQuantity == null ? 0 : pieceQuantity(initialQuantity);
        if (starting === null || starting > 2147483647 || (existing && starting)) {
          throw new Error(existing ? 'Use Stock In or Stock Out to change an existing balance.' : 'Enter a whole starting quantity from 0 to 2,147,483,647.');
        }
        const category = data.categories.find(row => row.id === Number(record.category_id) && (row.active || existing?.category_id === row.id));
        const location = data.locations.find(row => row.id === Number(record.location_id) && (row.active || existing?.location_id === row.id));
        if (!category || !location) throw new Error('Select a valid category and default storage location.');
        const reorder = Number(record.reorder_level);
        if (!/^\d{1,10}$/.test(String(record.reorder_level ?? '')) || reorder > 2147483647) {
          throw new Error('Enter a valid whole-number reorder level.');
        }
        extra = {
          ...validateProductMaterial(record),
          category_id: category.id,
          location_id: location.id,
          reorder_level: reorder,
          unit: unit.id,
          quantity_per_box: perBox,
          description: textField(record.description, 'notes', 500),
        };
      }
      const next = { ...record, ...extra, name, [key]: value, id: record.id || nextId(records) };
      const updated = { ...data, [collection]: record.id
        ? records.map(row => row.id === record.id ? next : row)
        : [...records, next] };
      if (!starting) return commit(updated);
      const movement = prepareMovement(updated, { kind: 'in', receiptType: 'initial', date: demoDate(),
        requestId: crypto.randomUUID(), remarks: 'Starting quantity recorded in Product Master.',
        lines: [{ product_id: next.id, location_id: next.location_id, quantity: starting }],
      });
      return { reference: movement.reference, movement, persisted: commit({ ...updated, movements: [...data.movements, movement] }) };
    },
    post(draft) {
      refresh();
      const movement = prepareMovement(data, draft);
      return { reference: movement.reference, movement, persisted: commit({ ...data, movements: [...data.movements, movement] }) };
    },
    releaseRemnants(draft) {
      refresh();
      const change = prepareRemnantIssue(data, draft);
      return { reference: change.issue.reference, issue: change.issue, persisted: commit({ ...data, remnants: change.remnants,
        remnantIssues: [...data.remnantIssues, change.issue], materialEvents: [...data.materialEvents, ...change.movements] }) };
    },
    returnMaterial(draft) {
      refresh();
      const change = previewMaterialReturn(data, draft);
      const movements = change.restore ? [...data.movements, { ...change.posted,
        id: nextId(data.movements), kind: 'return-unused-full', lines: [change.restore] }] : data.movements;
      const created = change.remnants.filter(row => change.posted.childIds.includes(row.id));
      return { reference: change.posted.reference, returned: change.posted, events: change.movements, created,
        persisted: commit({ ...data, movements, remnants: change.remnants,
        returns: [...data.returns, change.posted], materialEvents: [...data.materialEvents, ...change.movements] }) };
    },
    changeRemnant(id, draft) {
      refresh();
      const change = updateRemnant(data, id, draft);
      return { reference: change.movement.reference, event: change.movement, persisted: commit({ ...data, remnants: change.remnants,
        materialEvents: [...data.materialEvents, change.movement] }) };
    },
    recordImport(record) {
      refresh();
      const reference = transactionReference(data,'IMP',record.requestId);
      const file = textField(record.file, 'workbook name', 255, true);
      if (!file.toLowerCase().endsWith('.xlsx') || !['products','opening'].includes(record.kind)) throw new Error('Select a valid demo workbook and import type.');
      return { reference, persisted: commit({ ...data, imports: [{ ...record, file, reference, id: nextId(data.imports), date: demoDate() }, ...data.imports] }) };
    },
    saveSettings(settings) {
      refresh();
      return commit({ ...data, settings: { ...data.settings, ...settings } });
    },
    reset() { return commit(materialState(createFixtures()), true); },
  };
}

function nextId(rows) {
  return Math.max(0, ...rows.map(row => row.id)) + 1;
}

const pair = (productId, locationId) => productId + ':' + locationId;

export function balancesFor(data) {
  const balances = new Map();
  for (const movement of data.movements) {
    for (const line of movement.lines) {
      const quantity = pieceQuantity(line.quantity) ?? 0;
      const key = pair(line.product_id, line.location_id);
      balances.set(key, (balances.get(key) ?? 0) + (movement.kind === 'out' ? -quantity : quantity));
    }
  }
  return balances;
}

export function availableAt(balances, productId, locationId) {
  return balances.get(pair(productId, locationId)) ?? 0;
}

export function pieceQuantity(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
  const quantity = Number(value);
  return Number.isSafeInteger(quantity) && quantity >= 0 ? quantity : null;
}

export function previewMaterialReturn(data, draft) {
  const balances = balancesFor(data);
  return prepareMaterialReturn(data, draft, (productId, locationId) => availableAt(balances, productId, locationId));
}

export function prepareMovement(data, draft) {
  const { kind } = draft;
  if (!['in', 'out'].includes(kind)) throw new Error('Select Stock In or Stock Out.');
  const receiptType = kind === 'in' ? draft.receiptType ?? 'delivery' : null;
  if (kind === 'in' && !Object.hasOwn(receiptTypes,receiptType)) throw new Error('Select a valid Stock In type.');
  const transaction = transactionFields(data, draft, kind === 'out' ? 'OUT' : 'IN');
  if (receiptType === 'other' && !transaction.remarks) throw new Error('Enter a reason in Remarks for Other Receipt. Use Material Returns for previously issued pieces.');
  const reason = textField(draft.reason, 'purpose of the stock issue', 150, kind === 'out');
  if (!Array.isArray(draft.lines) || !draft.lines.length || draft.lines.length > 100) throw new Error('Enter 1–100 product lines.');
  const balances = balancesFor(data);
  const keys = new Set();
  const lines = draft.lines.map(line => {
    const productId = Number(line.product_id);
    const locationId = Number(line.location_id);
    const quantity = Number(line.quantity);
    const product = data.products.find(row => row.id === productId && row.active);
    const location = data.locations.find(row => row.id === locationId && row.active);
    if (!product || !location) throw new Error('Select an active product and location for every line.');
    if (!/^\d{1,10}$/.test(String(line.quantity)) || quantity > 2147483647 || quantity < 1) {
      throw new Error('Enter a valid whole-piece quantity for ' + product.sku + '.');
    }
    const key = pair(productId, locationId);
    if (keys.has(key)) throw new Error('Combine repeated product and location pairs.');
    keys.add(key);
    if (receiptType === 'initial' && balances.has(key)) throw new Error(product.sku + ' already has a movement at this location. Initial Inventory is only for a first posting.');
    const previous = availableAt(balances, productId, locationId);
    const balance = previous + (kind === 'out' ? -quantity : quantity);
    if (balance < 0) throw new Error(product.sku + ' has only ' + stockQuantity(product, previous) + ' available at ' + location.name + '.');
    if (balance > 2147483647) throw new Error('The resulting balance exceeds the supported quantity.');
    return { product_id: productId, location_id: locationId, location: location.name, quantity, previous, balance,
      material: snapshotMaterial(product) };
  });
  return { id: nextId(data.movements), kind, receiptType, ...transaction, reason, lines };
}

export const findById = (rows, id) => rows.find(row => row.id === Number(id));
export const labelFor = (rows, id) => findById(rows, id)?.name || '—';

export function stockStatus(quantity, reorder) {
  if (!quantity) return 'Out of Stock';
  return quantity <= reorder ? 'Low Stock' : 'In Stock';
}

export function stockRows(data, locationId, balances = balancesFor(data)) {
  return data.products.filter(row => row.active).map(product => {
    const locations = data.locations.filter(location => location.active && (balances.has(pair(product.id, location.id)) || location.id === product.location_id));
    const selected = locationId ? locations.filter(location => location.id === Number(locationId)) : locations;
    const quantity = selected.reduce((total, location) => total + Math.max(0, availableAt(balances, product.id, location.id)), 0);
    return { ...product, quantity, status: stockStatus(quantity, product.reorder_level), places: selected.map(row => row.name).join(', ') };
  }).filter(row => !locationId || row.places);
}

export function availableRemnants(data) {
  const locations = new Set(data.locations.filter(row => row.active).map(row => row.id));
  const products = new Set(data.products.filter(row => row.active).map(row => row.id));
  return data.remnants.filter(row => row.status === 'available' && locations.has(row.location_id) && products.has(row.material.product_id));
}

export function inventoryRows(data) {
  const balances = balancesFor(data);
  const full = stockRows(data, undefined, balances).flatMap(product => data.locations.filter(location =>
    balances.has(pair(product.id, location.id)) || location.id === product.location_id
  ).map(location => {
    const quantity = location.active ? Math.max(0, availableAt(balances, product.id, location.id)) : 0;
    return { key: pair(product.id, location.id), type: 'full', code: product.sku, material: product,
      location, quantity, status: !location.active ? 'Unavailable' : quantity ? product.status : 'Out of Stock' };
  }));
  return [...full, ...availableRemnants(data).map(remnant => ({
    key: remnant.id, type: 'remnants', code: remnant.code, material: remnant.material,
    location: findById(data.locations, remnant.location_id), quantity: 1, status: 'Available', remnant,
  }))];
}

export function specification(row) {
  const dimensions = [row.length_mm, row.width_mm, row.height_mm].filter(value => value != null);
  return [row.material, dimensions.length ? dimensions.join(' × ') + ' mm' : '',
    row.thickness_mm != null && row.thickness_mm + ' mm thick',
    row.wall_mm != null && row.wall_mm + ' mm wall',
    row.diameter_mm != null && 'Ø ' + row.diameter_mm + ' mm'].filter(Boolean).join(' · ');
}

export function matches(query, ...values) {
  const description = values.join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(word => description.includes(word));
}
