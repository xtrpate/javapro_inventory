import { useCallback, useEffect, useState } from 'react';
import { previewLabels } from '../../shared/inventory-workbook.js';
import { reports } from '../../shared/inventory-reports.js';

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
const recordedMovementLine = line => line && Number.isSafeInteger(line.quantity_delta) &&
  ((line.stock_before === null && line.stock_after === null) || (unsigned(line.stock_before) && unsigned(line.stock_after) &&
    BigInt(line.stock_after) - BigInt(line.stock_before) === BigInt(line.quantity_delta)));
export const alertsChanged = 'inventory-stock-alerts-updated';
const affectsAlerts = /^\/(?:movements|products(?:\/\d+(?:\/(?:status|movements))?)?|locations\/\d+|material-returns\/sources\/\d+|inventory-excel\/batches\/\d+\/post|stock-alerts\/(?:read-all|reconcile|\d+\/read))$/;

function validResponse(path, method, data) {
  if (!data || typeof data !== 'object') return false;
  const [resource, query = ''] = path.split('?');
  if (resource === '/products/summary') return counts(data, ['total', 'active', 'inactive', 'uncategorized']);
  if (resource === '/categories/directory' || resource === '/locations/directory') {
    return counts(data, ['total', 'page', 'pageSize']) && data.page > 0 && data.pageSize > 0 &&
      counts(data.summary, ['total', 'active', 'inactive', 'unassigned']) &&
      list(data.entries, row => row && identifier(row.id) && typeof row.name === 'string' &&
        [0, 1, false, true].includes(row.active) && count(row.assigned) &&
        (resource !== '/locations/directory' || count(row.inStock)));
  }
  const report = resource.match(/^\/reports\/([a-z-]+)\/(?:data|print)$/);
  if (report) {
    const columns = reports[report[1]]?.columns;
    const cell = value => value === null || ['string', 'number'].includes(typeof value);
    const pairs = row => list(row, cell) && row.length === 2;
    return !!columns && typeof data.title === 'string' && timestamp(data.generatedAt) &&
      counts(data, ['page', 'pageSize', 'total']) && data.page > 0 && data.pageSize > 0 &&
      list(data.rows, row => row && typeof row.key === 'string' && columns.every(key => cell(row[key]))) &&
      list(data.appliedFilters, pairs) && list(data.metrics, row => row && typeof row.label === 'string' && typeof row.value === 'string') &&
      list(data.groups, group => group && typeof group.title === 'string' && list(group.columns, value => typeof value === 'string') &&
        list(group.rows, row => list(row, cell) && row.length === group.columns.length));
  }
  if (resource === '/stock-alerts/summary') return counts(data, ['active', 'resolved', 'unread']);
  const alert = row => row && identifier(row.id) && identifier(row.product_id) && typeof row.name === 'string' &&
    typeof row.sku === 'string' && count(row.revision) && timestamp(row.opened_at) &&
    typeof row.is_read === 'boolean' && ['low_stock', 'out_of_stock'].includes(row.alert_type);
  if (resource === '/stock-alerts') return list(data.alerts, alert) && typeof data.hasNext === 'boolean' && typeof data.canWrite === 'boolean';
  if (/^\/stock-alerts\/\d+$/.test(resource)) return alert(data) && Array.isArray(data.events);
  if (resource === '/stock-alerts/reconcile') return count(data.changed);
  if (resource === '/inventory-excel/workbook') {
    return ['xlsx', 'xlsm'].includes(data.format) && list(data.sheets, sheet => sheet && typeof sheet.name === 'string' &&
      list(sheet.headers, header => header && count(header.row) &&
        list(header.cells, cell => cell && count(cell.column) && typeof cell.value === 'string')));
  }
  if (resource === '/inventory-excel/batches') {
    return typeof data.hasNext === 'boolean' && list(data.batches, batch => batch && identifier(batch.id) && timestamp(batch.created_at));
  }
  if (resource === '/inventory-excel/preview' || /^\/inventory-excel\/batches\/\d+$/.test(resource)) {
    return data.counts && list(data.rows, row => row && count(row.row) && Object.hasOwn(previewLabels, row.status));
  }
  if (/^\/inventory-excel\/batches\/\d+\/(approve|reject|post)$/.test(resource)) {
    return identifier(data.batchId) && ['approved', 'rejected', 'committed'].includes(data.status);
  }
  if (resource === '/products' && method === 'POST') return identifier(data.id) && (!data.movement || identifier(data.movement.id));
  const returnSource = row => row && identifier(row.id) && timestamp(row.effective_at) && typeof row.processed_by === 'string';
  if (/^\/material-returns\/sources\/\d+$/.test(resource)) {
    if (method === 'POST') return identifier(data.id) && typeof data.reference === 'string';
    return returnSource(data.source) && list(data.balances, row => row && identifier(row.product_id) && identifier(row.location_id) &&
      count(row.quantity) && typeof row.version === 'string' && unsigned(row.version)) &&
      list(data.lines, row => product(row) && identifier(row.product_id) && counts(row, ['issued', 'returned', 'remaining']) &&
        typeof row.eligible === 'boolean' && typeof row.tracked === 'boolean' && list(row.pieces, piece =>
        piece && identifier(piece.id) && count(piece.number) && typeof piece.status === 'string'));
  }
  if (resource === '/material-returns/sources') return typeof data.hasNext === 'boolean' && list(data.sources, returnSource);
  if (resource === '/material-returns/summary') return counts(data, ['total', 'fullSize', 'remnant']) && (data.pending === null || count(data.pending)) &&
    typeof data.canPost === 'boolean' && typeof data.canCreateRemnant === 'boolean';
  if (resource === '/material-returns') return typeof data.hasNext === 'boolean' && typeof data.canPost === 'boolean' &&
    list(data.returns, row => returnSource(row) && typeof row.reference === 'string' &&
      list(row.lines, line => line && unsigned(line.quantity)));
  const remnant = row => row && identifier(row.id) && typeof row.code === 'string' && typeof row.sku === 'string' &&
    typeof row.name === 'string' && timestamp(row.created_at);
  if (resource === '/movements/summary') return counts(data, ['total', 'stockIn', 'stockOut', 'returns']);
  if (resource === '/movements/history') return typeof data.hasNext === 'boolean' && list(data.movements, row =>
    row && identifier(row.id) && typeof row.kind === 'string' && typeof row.processed_by === 'string' &&
    timestamp(row.effective_at) && count(row.lineCount));
  if (/^\/movements\/\d+\/lines$/.test(resource)) return identifier(data.id) && typeof data.hasNext === 'boolean' &&
    list(data.lines, recordedMovementLine) && Array.isArray(data.remnants) && Array.isArray(data.unusableItems);
  if (resource === '/remnants/summary') return counts(data, ['total', 'available', 'issued', 'consumed']);
  if (resource === '/remnants/activity') return typeof data.hasNext === 'boolean' && list(data.events, row =>
    row && identifier(row.id) && identifier(row.remnant_id) && typeof row.code === 'string' &&
    typeof row.event_type === 'string' && timestamp(row.occurred_at));
  if (resource === '/remnants') return typeof data.hasNext === 'boolean' && list(data.remnants, remnant);
  if (/^\/remnants\/\d+$/.test(resource)) return remnant(data) && list(data.events, row => row && identifier(row.id) && timestamp(row.occurred_at));
  if (/^\/remnants\/\d+\/(issue|dispose|return)$/.test(resource)) return identifier(data.id) && typeof data.reference === 'string';
  if (resource === '/remnant-lifecycle') return typeof data.canManage === 'boolean';
  if (resource === '/remnant-issues') return typeof data.hasNext === 'boolean' &&
    list(data.issues, row => returnSource(row) && identifier(row.remnant_id) && typeof row.code === 'string');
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
      timestamp(row.effective_at) && list(row.lines, line => recordedMovementLine(line) &&
        (line.unit_cost == null || decimal(line.unit_cost, 4))));
  }
  return true;
}

export async function api(path, { body, headers, download, ...options } = {}) {
  const raw = body instanceof Blob;
  const isStartupRequest = path === '/session' || path === '/health/ready' || path === '/health/database';
  const signal = isStartupRequest
    ? AbortSignal.any([AbortSignal.timeout(10000), ...(options.signal ? [options.signal] : [])])
    : options.signal;
  let response;
  try {
    response = await fetch('/api' + path, {
      ...options, signal,
      body: body === undefined || raw ? body : JSON.stringify(body),
      headers: { ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (signal?.reason?.name === 'TimeoutError') throw new Error('The inventory service timed out. Try again.', { cause: error });
    throw new Error('Cannot reach the inventory service. Check that the backend is running and try again.', { cause: error });
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const fallback = response.status >= 500
      ? 'The inventory service is unavailable. Check that the backend is running and try again.'
      : 'The request failed. Please try again.';
    const error = new Error(payload.error || fallback);
    error.status = response.status;
    if (typeof payload.field === 'string') error.field = payload.field;
    if (error.status === 401 && path !== '/session') window.dispatchEvent(new Event('inventory-session-expired'));
    throw error;
  }
  if (download) {
    if (response.headers.get('Content-Type')?.split(';')[0] !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
      throw new Error('The inventory service returned an invalid Excel workbook.');
    }
    return response.blob();
  }
  const data = response.status === 204 ? undefined : await response.json().catch(() => null);
  if (response.status !== 204 && !validResponse(path, options.method || 'GET', data)) throw new Error('The inventory service returned an invalid response. Try again.');
  if (options.method && options.method !== 'GET' && affectsAlerts.test(path.split('?')[0])) {
    window.dispatchEvent(new Event(alertsChanged));
  }
  return data;
}

export function useData(path, { retainOnRetry = false } = {}) {
  const [version, setVersion] = useState(0);
  const retry = useCallback(() => setVersion(previous => previous + 1), []);
  const key = path + ':' + version;
  const [result, setResult] = useState({ key: null });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(data => setResult({ key, path, data })).catch(error => {
      if (!controller.signal.aborted) setResult({ key, error: error.message });
    });
    return () => controller.abort();
  }, [path, key]);
  return { ...(result.key === key || (retainOnRetry && result.path === path) ? result : {}), retry };
}
