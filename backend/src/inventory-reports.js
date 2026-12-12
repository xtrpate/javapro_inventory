import { withConnection } from './db.js';
import { HttpError, field, integer, queryFields } from './validation.js';
import { inventoryQuery, lifecycleQuery, movementQuery, reconciliationQuery, remnantQuery,
  returnQuery, synchronizationQuery } from './report-queries.js';
import { reportChoices, reportFilterLabels, reports, reportExportLimit, reportPrintLimit } from '../../shared/inventory-reports.js';
import { dimensionLabels, productForms } from '../../shared/product-validation.js';

const inventoryTypes = new Set(['inventory', 'category', 'location', 'valuation', 'shortages']);
const movementTypes = new Set(['movements', 'stock-in', 'stock-out', 'usage']);
const sources = { returns: returnQuery, remnants: remnantQuery, lifecycle: lifecycleQuery,
  synchronization: synchronizationQuery, reconciliation: reconciliationQuery };
const pageSize = 25;
const exportLimits = { print: reportPrintLimit, excel: reportExportLimit };
const totalsColumns = {
  units: ['Unit', 'Available Quantity', 'Quantity with Missing Cost'],
  valuation: ['Group', 'Registered Products', 'Initialized Products', 'Known Inventory Value'],
  movements: ['Unit', 'Received', 'Issued', 'Transferred In', 'Transferred Out', 'Other Additions', 'Other Deductions', 'Net Ledger Change'],
  returns: ['Unit', 'Disposition', 'Quantity Returned', 'Full-Sized Stock Restored'],
};
const datePattern = /^(?:19\d{2}|[2-9]\d{3})-\d{2}-\d{2}$/;

export function validateDate(value, label) {
  const date = typeof value === 'string' && datePattern.test(value) ? new Date(value + 'T00:00:00Z') : null;
  if (!date || value >= '9999-01-01' || isNaN(date) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, label + ' must be a valid calendar date.');
  }
}

export function validateReport(type, query, mode) {
  if (!Object.hasOwn(reports, type)) throw new HttpError(404, 'Report not found.');
  const configuration = reports[type];
  queryFields(query, [...configuration.filters, ...(!mode ? ['page'] : [])]);
  const filters = {};
  for (const key of configuration.filters) {
    const label = reportFilterLabels[key];
    const value = field(query[key], label, ['q', 'customer'].includes(key) ? 200 : 160, { optional: true });
    if (!value) continue;
    if (Object.hasOwn(reportChoices, key) && !Object.hasOwn(reportChoices[key], value)) {
      throw new HttpError(400, 'Select a valid ' + label.toLowerCase() + '.');
    }
    if (key === 'category' || key === 'location') integer(value, label, { max: 4294967295 });
    if (key === 'from' || key === 'to') validateDate(value, label);
    filters[key] = value;
  }
  if (filters.from && filters.to && filters.from > filters.to) throw new HttpError(400, 'From Date must be on or before To Date.');
  return { type, filters, page: integer(query.page ?? 1, 'Page', { max: 100000 }), mode };
}

export function utcBoundary(value, next) {
  const time = Date.parse(value + 'T00:00:00+08:00') + (next ? 86400000 : 0);
  return new Date(time).toISOString().slice(0, 19).replace('T', ' ');
}

function where({ type, filters }) {
  const conditions = [];
  const parameters = [];
  const filter = (sql, ...params) => { conditions.push(sql); parameters.push(...params); };
  if (type === 'shortages') filter("stock_status IN ('low_stock','out_of_stock')");
  if (filters.q) {
    const identifiers = ({ movements: ',remnant', usage: ',remnant', returns: ',source_remnant,CAST(created_ids AS CHAR)',
      remnants: ',remnant,parent', lifecycle: ',remnant,parent' })[type] || '';
    filter("LOCATE(?,CONCAT_WS(' ',sku,product" + identifiers + '))>0', filters.q);
  }
  if (filters.category) filter('category_id=?', Number(filters.category));
  if (filters.location) {
    const id = Number(filters.location);
    if (['movements', 'usage', 'lifecycle'].includes(type)) filter('(location_id=? OR from_location_id=? OR to_location_id=?)', id, id, id);
    else filter('location_id=?', id);
  }
  for (const [key, column] of [['stockStatus', 'stock_status'], ['kind', 'type'], ['disposition', 'disposition'], ['remnantStatus', 'remnant_status']]) {
    if (filters[key]) filter(column + '=?', filters[key]);
  }
  if (filters.from) filter('date>=?', utcBoundary(filters.from, false));
  if (filters.to) filter('date<?', utcBoundary(filters.to, true));
  if (filters.customer) filter('LOCATE(?,customer)>0', filters.customer);
  if (filters.user) filter("LOCATE(?,CONCAT_WS(' ',actor,user_name))>0", filters.user);
  return { clause: conditions.length ? ' WHERE ' + conditions.join(' AND ') : '', parameters };
}

const metric = (label, value) => ({ label, value: String(value ?? 0) });
const group = (title, columns, rows) => ({ title, columns, rows });
const moneySum = 'CAST(COALESCE(SUM(value),0) AS DECIMAL(40,4))';
const initialized = 'COUNT(DISTINCT IF(quantity IS NOT NULL,product_id,NULL))';

async function inventoryTotals(read, stats, type) {
  const [[s]] = await read(`SELECT COUNT(DISTINCT product_id) AS products,${initialized} AS initialized,
    COUNT(DISTINCT IF(quantity>0 AND unit_cost IS NULL,product_id,NULL)) AS unpriced,
    COUNT(DISTINCT IF(quantity IS NOT NULL AND unit_cost=0,product_id,NULL)) AS zero_cost,
    COUNT(DISTINCT IF(quantity>0 AND unit_cost IS NOT NULL,product_id,NULL)) AS priced,
    ${moneySum} AS known FROM filtered`);
  const metrics = [metric('Registered Active Products', s.products), metric('Initialized Products', s.initialized),
    metric('Not Initialized', Number(s.products) - Number(s.initialized)),
    metric('Known Inventory Value', Number(s.unpriced) && !Number(s.priced) ? 'Unavailable' : s.known),
    metric('Products with Unvalued Stock', s.unpriced), metric('Initialized Products with Confirmed Zero Cost', s.zero_cost)];
  const [units] = await read(`SELECT unit,SUM(quantity) AS quantity,
    SUM(IF(unit_cost IS NULL,quantity,0)) AS unpriced FROM filtered WHERE quantity IS NOT NULL GROUP BY unit ORDER BY unit`);
  const groups = [group('Available Stock by Unit', totalsColumns.units, units.map(row => [row.unit, row.quantity, row.unpriced]))];
  if (['category', 'location'].includes(type)) {
    const by = type === 'category' ? 'category' : 'location';
    const [rows] = await read(`SELECT ${by} AS label,COUNT(DISTINCT product_id) AS products,
      ${initialized} AS initialized,${moneySum} AS known,
      COUNT(DISTINCT IF(quantity>0 AND unit_cost IS NULL,product_id,NULL)) AS unpriced,
      COUNT(DISTINCT IF(quantity>0 AND unit_cost IS NOT NULL,product_id,NULL)) AS priced
      FROM filtered GROUP BY ${by}_id,${by} ORDER BY ${by},${by}_id`);
    groups.push(group(by === 'category' ? 'Category Totals' : 'Storage Location Totals',
      [...totalsColumns.valuation, 'Products with Unvalued Stock'],
      rows.map(row => [row.label ?? 'No active storage location', row.products, row.initialized,
        Number(row.unpriced) && !Number(row.priced) ? 'Unavailable' : row.known, row.unpriced])));
  }
  return { ...stats, metrics, groups };
}

async function movementTotals(read, stats) {
  const [[s]] = await read(`SELECT COUNT(DISTINCT transaction_id) AS transactions,COUNT(delta) AS line_count,
    COUNT(CASE WHEN sort_kind IN (2,3) THEN 1 END) AS material,
    COUNT(CASE WHEN sort_kind=4 THEN 1 END) AS header_count FROM filtered`);
  const [rows] = await read(`SELECT unit,
    SUM(IF(type IN ('opening','in'),delta,0)) AS received,
    SUM(IF(type='out',-delta,0)) AS issued,
    SUM(IF(type='transfer' AND delta>0,delta,0)) AS transfer_in,
    SUM(IF(type='transfer' AND delta<0,-delta,0)) AS transfer_out,
    SUM(IF(type NOT IN ('opening','in','out','transfer') AND delta>0,delta,0)) AS added,
    SUM(IF(type NOT IN ('opening','in','out','transfer') AND delta<0,-delta,0)) AS deducted,
    SUM(delta) AS net FROM filtered WHERE delta IS NOT NULL GROUP BY unit ORDER BY unit`);
  return { ...stats, metrics: [metric('Transactions', s.transactions), metric('Ledger Lines', s.line_count),
    metric('Material-Only Records', s.material), metric('Headers Without Detail', s.header_count)], groups: [group('Full-Sized Ledger by Unit', totalsColumns.movements,
    rows.map(row => [row.unit, row.received, row.issued, row.transfer_in, row.transfer_out, row.added, row.deducted, row.net]))] };
}

async function otherTotals(read, stats, type) {
  let metrics = [metric('Matching Records', stats.total)];
  const groups = [];
  if (type === 'returns') {
    const [[s]] = await read('SELECT COUNT(DISTINCT transaction_id) AS transactions FROM filtered');
    metrics = [metric('Return Transactions', s.transactions), metric('Return Lines', stats.total)];
    const [rows] = await read(`SELECT unit,disposition,SUM(returned) AS returned,SUM(restoration) AS restored
      FROM filtered GROUP BY unit,disposition ORDER BY unit,disposition`);
    groups.push(group('Returns by Unit and Disposition', totalsColumns.returns,
      rows.map(row => [row.unit, reportChoices.disposition[row.disposition], row.returned, row.restored])));
  } else if (type === 'remnants') {
    const [[s]] = await read('SELECT COALESCE(SUM(available),0) AS available FROM filtered');
    metrics.push(metric('Available Remnants', s.available));
  } else if (type === 'lifecycle') {
    const [rows] = await read('SELECT event,COUNT(*) AS total FROM filtered GROUP BY event ORDER BY event');
    metrics.push(...rows.map(row => metric('Events: ' + row.event, row.total)));
  } else if (type === 'synchronization') {
    const [rows] = await read('SELECT status,COUNT(*) AS total FROM filtered GROUP BY status ORDER BY status');
    metrics.push(...rows.map(row => metric('Batches: ' + row.status, row.total)));
  } else if (type === 'reconciliation') {
    const [[s]] = await read('SELECT COUNT(CASE WHEN difference<>0 THEN 1 END) AS mismatch FROM filtered');
    metrics.push(metric('Balance Mismatches', s.mismatch));
  }
  return { ...stats, metrics, groups };
}

function dimensionsText(spec) {
  if (Array.isArray(spec)) return spec.map(row => row.code + ': ' + dimensionsText(row.details)).join(' · ');
  if (!spec) return null;
  const dimensions = spec.dimensions || spec;
  const form = productForms.find(row => row.id === spec.material_form)?.name || spec.material_form;
  return [form || spec.shape, spec.material_grade,
    ...Object.entries(dimensionLabels).flatMap(([key, label]) => dimensions[key] != null ? [label + ' ' + dimensions[key] + ' mm'] : []),
    spec.usable_area_mm2 != null ? 'Usable area ' + spec.usable_area_mm2 + ' mm²' : null,
    spec.usable_length_mm != null ? 'Usable length ' + spec.usable_length_mm + ' mm' : null,
    spec.description].filter(Boolean).join(' · ') || null;
}

function reportRows(type, rows) {
  return rows.map(row => ({
    key: [row.sort_kind, row.id, row.location_id].join(':'),
    ...Object.fromEntries(reports[type].columns.map(key => {
      let value = row[key];
      if (['specification', 'geometry', 'original_spec'].includes(key)) value = dimensionsText(value);
      if (key === 'available') value = Number(value) === 1 ? 'Yes' : 'No';
      if (key === 'remnant' && row.created_ids) value = row.created_ids.join(', ');
      return [key, value ?? null];
    })),
  }));
}

export function readInventoryReport(spec, user, connect = withConnection) {
  const { type, filters, page, mode } = spec;
  if (type === 'synchronization' && user.role !== 'admin') throw new HttpError(403, 'Administrator access is required.');
  const inventory = inventoryTypes.has(type);
  const movement = movementTypes.has(type);
  const source = inventory ? inventoryQuery(type, filters.location) : movement ? movementQuery(type) : sources[type];
  const { clause, parameters } = where(spec);
  const inputs = type === 'synchronization' ? [user.id, ...parameters] : parameters;
  const ordering = inventory ? (type === 'location' ? 'location,location_id,sku,id' : type === 'category'
    ? 'category,sku,id' : type === 'valuation' ? 'value DESC,sku,id' : 'sku,id')
    : type === 'reconciliation' ? 'sku,id,location_id' : type === 'remnants' ? 'remnant,id'
      : 'date DESC,' + (movement ? 'transaction_id DESC,sort_kind,' : '') + 'id DESC';
  return connect(async connection => {
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION READ ONLY');
    try {
      const read = (sql, args = []) => connection.execute(
        'WITH source_rows AS (' + source + '),filtered AS (SELECT * FROM source_rows' + clause + ') ' + sql, [...inputs, ...args]);
      const [[{ total }]] = await read('SELECT COUNT(*) AS total FROM filtered');
      const limit = mode ? exportLimits[mode] : pageSize;
      if (mode && Number(total) > limit) throw new HttpError(400, 'This report exceeds the ' + limit + '-record limit. Narrow the filters.');
      const summary = await (inventory ? inventoryTotals : movement ? movementTotals : otherTotals)(read, { total: Number(total) }, type);
      const [rows] = await read(`SELECT * FROM filtered ORDER BY ${ordering} LIMIT ? OFFSET ?`, [limit, mode ? 0 : (page - 1) * limit]);
      const appliedFilters = [];
      for (const [key, value] of Object.entries(filters)) {
        let label = reportChoices[key]?.[value] ?? value;
        if (key === 'category' || key === 'location') {
          const table = key === 'category' ? 'categories' : 'locations';
          const [[row]] = await connection.execute('SELECT name FROM ' + table + ' WHERE id=?', [Number(value)]);
          label = row?.name ?? 'ID ' + value;
        }
        appliedFilters.push([reportFilterLabels[key], label]);
      }
      await connection.commit();
      return { title: reports[type].title, page, pageSize: limit, ...summary, appliedFilters,
        generatedAt: new Date().toISOString(), rows: reportRows(type, rows) };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}
