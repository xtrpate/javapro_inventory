import { demoDate } from './fixtures.js';
import { measuredRemnant } from './materialGeometry.js';
import { availableRemnants, balancesFor, labelFor, pieceQuantity, receiptTypes, stockRows } from './service.js';
import { stockUnit } from './stockUnits.js';
import { tx } from './transactionLabels.js';

export const stockHealth = [
  { label: 'Healthy stock', status: 'In Stock', tone: 'healthy' },
  { label: 'Low stock', status: 'Low Stock', tone: 'low' },
  { label: 'Out of stock', status: 'Out of Stock', tone: 'critical' },
];

export const returnLabels = { unused: 'Unused Material', reusable: 'Reusable Remnant', scrap: 'Scrap Disposition', consumed: 'Material Consumed' };
const day = 86400000;
const at = value => new Date(value + 'T00:00:00Z');
const iso = date => date.toISOString().slice(0, 10);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && at(value).toJSON()?.slice(0, 10) === value;
const shift = (value, days) => iso(new Date(at(value).getTime() + days * day));
const sumPieces = rows => rows.reduce((sum, row) => sum + (pieceQuantity(row.quantity) ?? 0), 0);
const quantitiesByUnit = rows => [...Map.groupBy(rows, row => stockUnit(row.material).id)]
  .map(([unit, lines]) => ({ unit, quantity: sumPieces(lines) }));
const unique = values => [...new Set(values.filter(Boolean))];
const withPercent = (groups, total) => groups.map(group => ({ ...group, percent: total ? group.count * 100 / total : 0 }));

function distribution(categories, rows, categoryOf) {
  const counts = new Map(categories.map(row => [row.id, { label: row.name, count: 0 }]));
  const uncategorized = { label: 'Uncategorized', count: 0 };
  for (const row of rows) {
    const group = counts.get(categoryOf(row)) ?? uncategorized;
    group.count++;
  }
  return withPercent([...counts.values(), ...(uncategorized.count ? [uncategorized] : [])], rows.length);
}

export function dashboardSnapshot(data) {
  const balances = balancesFor(data);
  const stock = stockRows(data, undefined, balances);
  const remnants = availableRemnants(data);
  const productMap = new Map(data.products.map(row => [row.id, row]));
  const measurements = { area: 0, linear: 0 };
  const invalid = { area: [], linear: [], unknown: [] };
  for (const remnant of remnants) {
    const { unit, size } = measuredRemnant(remnant.material);
    if (size === null) invalid[unit].push(remnant.code || remnant.id || 'Unidentified remnant');
    else if (Object.hasOwn(measurements, unit)) measurements[unit] += size;
  }
  const alerts = stock.filter(row => row.status !== 'In Stock').sort((a, b) =>
    Number(a.quantity > 0) - Number(b.quantity > 0) || a.sku.localeCompare(b.sku)
  );
  const locations = data.locations.filter(location => location.active).map(location => {
    const localStock = stockRows(data, location.id, balances);
    return { ...location, pieces: sumPieces(localStock), remnants: remnants.filter(row => row.location_id === location.id).length,
      stocked: localStock.filter(row => row.quantity > 0).length };
  });
  return {
    registered: data.products.length, fullPieces: sumPieces(stock), remnantCount: remnants.length,
    returnCount: data.returns.length, measurements, invalid, alerts, locations,
    health: withPercent(stockHealth.map(group => ({ ...group, count: stock.filter(row => row.status === group.status).length })), stock.length),
    productsByCategory: distribution(data.categories, data.products, row => row.category_id),
    remnantsByCategory: distribution(data.categories, remnants, row => productMap.get(row.material.product_id)?.category_id),
  };
}

export function dashboardRange(preset, data, custom = {}, today = demoDate()) {
  if (preset === 'custom') {
    return { from: custom.from, to: custom.to,
      error: !validDate(custom.from) || !validDate(custom.to) || custom.from > custom.to || custom.to > today };
  }
  const start = { today, week: shift(today, -6), month: shift(today, -29), current: today.slice(0, 8) + '01' };
  if (preset === 'all') {
    const dates = [...data.movements, ...data.returns, ...data.remnantIssues, ...data.materialEvents]
      .map(row => row.date).filter(value => validDate(value) && value <= today);
    return { from: dates.reduce((earliest, value) => value < earliest ? value : earliest, today), to: today };
  }
  return { from: start[preset], to: today };
}

function movementTrend(movements, { from, to }) {
  const span = (at(to) - at(from)) / day + 1;
  const period = span <= 31 ? 'day' : span <= 120 ? 'week' : 'month';
  const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
  const firstMonth = monthIndex(from);
  const monthsPerBucket = Math.ceil((monthIndex(to) - firstMonth + 1) / 48);
  const monthStart = month => String(Math.floor(month / 12)).padStart(4, '0') + '-' +
    String(month % 12 + 1).padStart(2, '0') + '-01';
  const keyOf = date => {
    if (period === 'month') return monthStart(firstMonth + Math.floor((monthIndex(date) - firstMonth) / monthsPerBucket) * monthsPerBucket);
    if (period === 'week') return shift(from, Math.floor((at(date) - at(from)) / (7 * day)) * 7);
    return date;
  };
  const buckets = new Map();
  const advance = period === 'month' ? date => monthStart(monthIndex(date) + monthsPerBucket) : date => shift(date, period === 'week' ? 7 : 1);
  const start = keyOf(from);
  for (let date = start; date <= to; date = advance(date)) {
    const next = advance(date);
    buckets.set(date, { from: date < from ? from : date, to: next > to ? to : shift(next, -1), incoming: 0, outgoing: 0, initial: 0, other: 0 });
  }
  for (const movement of movements) {
    if (movement.kind !== 'in' && movement.kind !== 'out') continue;
    const bucket = buckets.get(keyOf(movement.date));
    const pieces = sumPieces(movement.lines);
    if (movement.kind === 'out') bucket.outgoing += pieces;
    else {
      bucket.incoming += pieces;
      if (movement.receiptType === 'initial') bucket.initial += pieces;
      if (movement.receiptType === 'other') bucket.other += pieces;
    }
  }
  return { period: period === 'month' && monthsPerBucket > 1 ? 'month group' : period, buckets: [...buckets.values()] };
}

const units = new Set(['area', 'linear', 'piece']);

function amountsFor(events) {
  const subtotal = new Map();
  for (const row of events) {
    if (!units.has(row.unit) || !Number.isSafeInteger(row.amount) || row.amount <= 0) continue;
    subtotal.set(row.unit, (subtotal.get(row.unit) ?? 0) + row.amount);
  }
  return [...subtotal.entries()];
}

const lineProduct = (data, row) => row.material?.sku || data.products.find(product => product.id === row.product_id)?.sku;
const lineLocation = (data, row) => row.location || labelFor(data.locations, row.location_id);
const order = (a, b) => b.date.localeCompare(a.date) ||
  String(b.reference ?? '').localeCompare(String(a.reference ?? ''), undefined, { numeric: true }) ||
  String(b.key ?? b.id).localeCompare(String(a.key ?? a.id), undefined, { numeric: true });

export function dashboardActivity(data, range) {
  if (range.error) return null;
  const inRange = row => validDate(row.date) && row.date >= range.from && row.date <= range.to;
  const movements = data.movements.filter(inRange);
  const remnantIssues = data.remnantIssues.filter(inRange);
  const events = data.materialEvents.filter(inRange);
  const eventsByReturn = Map.groupBy(events.filter(row => row.returnId && row.reference), row => row.returnId);
  const remnantMap = new Map(data.remnants.map(row => [row.id, row]));
  const returns = data.returns.filter(inRange).toSorted(order).map(row => {
    const linked = (eventsByReturn.get(row.id) ?? []).filter(event => event.reference === row.reference);
    const usable = linked.filter(event => event.kind === 'remnant-return' || event.kind === 'unused-return');
    const dispositions = linked.filter(event => ['scrap', 'consumed', 'loss'].includes(event.kind) && event.amount > 0);
    const kind = returnLabels[row.kind] ?? 'Material Return';
    const remnantCodes = unique((row.childIds ?? []).map(id => remnantMap.get(id)?.code));
    const returned = amountsFor(usable);
    return { ...row, label: kind, returned, remnantCodes,
      activity: { key: 'return-' + row.id, date: row.date, reference: row.reference, type: kind,
        tone: row.kind === 'scrap' ? 'critical' : row.kind === 'consumed' ? 'neutral' : 'healthy',
        product: row.material?.sku, remnants: unique([...remnantCodes, row.parentCode]),
        pieces: sumPieces(usable), quantities: row.parentId || row.kind === 'reusable' ? [] : quantitiesByUnit(usable),
        measures: returned.length ? returned : amountsFor(dispositions),
        location: unique(usable.length ? usable.map(event => lineLocation(data, event)) : [lineLocation(data, row)]),
        detail: unique(dispositions.map(event => ({ scrap: 'Scrap', consumed: 'Consumption', loss: 'Cutting loss' })[event.kind])).join(' · '),
      } };
  });
  const activity = [
    ...movements.filter(row => ['opening', 'in', 'out'].includes(row.kind)).map(row => ({
      key: 'movement-' + row.id, date: row.date, reference: row.reference,
      type: row.kind === 'opening' ? 'Historical Opening Stock' : row.kind === 'out' ? tx.fullOut :
        receiptTypes[row.receiptType] ? 'Stock In — ' + receiptTypes[row.receiptType] : 'Stock In',
      tone: row.kind === 'out' ? 'outgoing' : 'navy', pieces: sumPieces(row.lines), quantities: quantitiesByUnit(row.lines),
      measures: [], remnants: [],
      product: unique(row.lines.map(line => lineProduct(data, line))).join(', '),
      location: unique(row.lines.map(line => lineLocation(data, line))),
    })),
    ...remnantIssues.map(row => ({
      key: 'issue-' + row.id, date: row.date, reference: row.reference, type: 'Stock Out — Remnant', tone: 'outgoing',
      pieces: sumPieces(row.lines ?? []), measures: [],
      product: unique((row.lines ?? []).map(line => lineProduct(data, line))).join(', '),
      remnants: unique((row.lines ?? []).map(line => line.remnantCode)),
      location: unique((row.lines ?? []).map(line => lineLocation(data, line))),
    })),
    ...returns.map(row => row.activity),
    ...events.filter(row => row.kind === 'inventory-scrap').map(row => ({
      key: 'event-' + row.id, date: row.date, reference: row.reference, type: 'Remnant Scrapped', tone: 'critical',
      pieces: 1, measures: amountsFor([row]), product: row.material?.sku, remnants: unique([row.remnantCode]),
      location: [lineLocation(data, row)],
    })),
  ].sort(order);
  return {
    trend: movementTrend(movements, range), recent: activity.slice(0, 8), returns: returns.slice(0, 5),
    remnantMetrics: [
      ['Remnants Created', events.filter(row => row.kind === 'remnant-return').length],
      ['Remnants Issued', remnantIssues.reduce((sum, row) => sum + sumPieces(row.lines ?? []), 0)],
      ['Remnants returned unchanged', events.filter(row => row.kind === 'unused-return' && row.remnantId).length],
      ['Child remnants created', events.filter(row => row.kind === 'remnant-return' && row.parentId).length],
      ['Remnants scrapped', events.filter(row => row.kind === 'inventory-scrap' || row.kind === 'scrap' && row.balance === 'Scrapped').length],
      ['Consumption transactions', new Set(events.filter(row => row.kind === 'consumed' && row.amount > 0).map(row => row.returnId || row.reference)).size],
      ['Scrap transactions', new Set(events.filter(row => ['scrap','inventory-scrap'].includes(row.kind) && row.amount > 0)
        .map(row => row.returnId && row.kind !== 'inventory-scrap' ? row.returnId : row.reference)).size],
    ],
  };
}
