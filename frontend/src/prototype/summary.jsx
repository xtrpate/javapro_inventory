import { useState } from 'react';
import { Badge, Notice, Page, number } from '../ui.jsx';
import { Chart, DemoTable, Metrics, Modal, Selection, useDemo } from './components.jsx';
import { dimensionsLabel, displayMeasure, formName, measure } from './materialGeometry.js';
import { materialEventNames, statusNames } from './materialLedger.js';
import { fullMovementLabel } from './movements.jsx';
import { conditionOptions } from './remnantViews.jsx';
import { availableRemnants, findById, labelFor, stockRows } from './service.js';

const units = rows => rows.reduce((total, row) => total + row.quantity, 0);

const reportTypes = [
  ['summary', 'Inventory Summary'],
  ['in', 'Stock In'],
  ['out', 'Stock Out'],
  ['movement', 'Stock Movement'],
  ['low', 'Low Stock'],
  ['empty', 'Out-of-Stock'],
  ['category', 'Category Inventory'],
  ['location', 'Location Inventory'],
  ['remnants', 'Available Remnant Inventory'],
  ['returns', 'Material Returns'],
  ['usage', 'Remnant Usage'],
  ['scrap', 'Scrap Disposition'],
  ['traceability', 'Material Traceability'],
].map(([id, name]) => ({ id, name: name + ' Report' }));

function grouped(rows, field, getLabel) {
  const totals = new Map();
  for (const row of rows) {
    const key = field(row);
    const total = totals.get(key) || { count: 0, quantity: 0 };
    total.count += 1;
    total.quantity += row.quantity;
    totals.set(key, total);
  }
  return [...totals].map(([key, total]) => ({ key, label: getLabel(key), ...total }));
}

function generateReport(data, { kind, category, location, condition, from, to }) {
  const inCategory = row => !category || row.category_id === Number(category);
  const inLoc = id => !location || id === Number(location);

  if (kind === 'remnants') {
    const rows = availableRemnants(data).filter(row =>
      inCategory(row.material) &&
      inLoc(row.location_id) &&
      (!condition || row.condition === condition) &&
      (!to || row.createdAt <= to)
    ).reverse();
    const areaTotal = rows.reduce((sum, r) => measure(r.material).unit === 'area' ? sum + measure(r.material).size : sum, 0);
    const linearTotal = rows.reduce((sum, r) => measure(r.material).unit === 'linear' ? sum + measure(r.material).size : sum, 0);
    return {
      columns: ['Remnant ID', 'Product', 'Grade', 'Form', 'Dimensions', 'Shape', 'Measure', 'Location', 'Condition', 'Returned', 'Source Out'],
      rows: rows.map(row => ({
        key: row.id,
        cells: [
          row.code,
          row.material.sku + ' · ' + row.material.name,
          row.material.material,
          formName(row.material),
          dimensionsLabel(row.material),
          row.material.shape,
          displayMeasure(measure(row.material).unit, measure(row.material).size),
          row.location,
          row.condition,
          row.createdAt,
          row.sourceReference,
        ],
      })),
      metrics: [
        ['Available remnants', rows.length],
        ['Reusable sheet area', displayMeasure('area', areaTotal)],
        ['Reusable linear length', displayMeasure('linear', linearTotal)],
      ],
      chart: data.categories.map(cat => [cat.name, rows.filter(r => r.material.category_id === cat.id).length]),
    };
  }

  if (kind === 'returns') {
    const rows = data.returns.filter(row =>
      inCategory(row.material) &&
      (!location || row.location_id === Number(location) ||
        data.materialEvents.some(event => event.returnId === row.id && event.reference === row.reference &&
          event.location_id === Number(location))) &&
      (!from || row.date >= from) &&
      (!to || row.date <= to)
    ).reverse();
    return {
      columns: ['Date', 'Return Ref', 'Source Out', 'Piece', 'Product', 'Condition / Type', 'Issued', 'Accounted', 'Remaining', 'Remnants Created', 'Returned By'],
      rows: rows.map(row => ({
        key: row.id,
        cells: [
          row.date,
          row.reference,
          row.sourceReference,
          row.piece,
          row.material.sku + ' · ' + row.material.name,
          row.kind,
          displayMeasure(row.unit, row.issued),
          displayMeasure(row.unit, row.accounted),
          displayMeasure(row.unit, row.remaining),
          row.childIds?.length || 0,
          row.by,
        ],
      })),
      metrics: [
        ['Return transactions', rows.length],
        ['Remnants created', rows.reduce((sum, r) => sum + (r.childIds?.length || 0), 0)],
        ['Unused full returns', rows.filter(r => r.kind === 'unused' && !r.parentId).length],
      ],
      chart: ['unused', 'reusable', 'scrap', 'consumed'].map(k => [k, rows.filter(r => r.kind === k).length]),
    };
  }

  if (kind === 'usage') {
    const events = data.materialEvents.filter(row =>
      row.remnantId && (['remnant-out', 'unused-return', 'replaced'].includes(row.kind) ||
        row.kind === 'consumed' && row.balance === statusNames.consumed) &&
      inCategory(row.material) &&
      inLoc(row.location_id) &&
      (!condition || row.condition === condition) &&
      (!from || row.date >= from) &&
      (!to || row.date <= to)
    ).reverse();
    return {
      columns: ['Date', 'Reference', 'Event', 'Remnant ID', 'Product', 'Dimensions', 'Location', 'Previous → Updated', 'Performed By'],
      rows: events.map(row => ({
        key: row.id,
        cells: [
          row.date,
          row.reference,
          materialEventNames[row.kind] || row.kind,
          row.remnantCode || '—',
          row.material.sku + ' · ' + row.material.name,
          dimensionsLabel(row.material),
          row.location || '—',
          [row.previous, row.balance].filter(v => v != null).join(' → '),
          row.by,
        ],
      })),
      metrics: [
        ['Remnant lifecycle events', events.length],
        ['Remnants released', events.filter(e => e.kind === 'remnant-out').length],
        ['Replaced by child remnants', events.filter(e => e.kind === 'replaced').length],
      ],
      chart: [
        ['Released', events.filter(e => e.kind === 'remnant-out').length],
        ['Returned unused', events.filter(e => e.kind === 'unused-return').length],
        ['Replaced by children', events.filter(e => e.kind === 'replaced').length],
        ['Consumed', events.filter(e => e.kind === 'consumed').length],
      ],
    };
  }

  if (kind === 'scrap') {
    const events = data.materialEvents.filter(row =>
      ['scrap', 'inventory-scrap'].includes(row.kind) && row.amount > 0 &&
      inCategory(row.material) &&
      inLoc(row.location_id) &&
      (!from || row.date >= from) &&
      (!to || row.date <= to)
    ).reverse();
    const scrapArea = events.reduce((sum, e) => e.unit === 'area' && e.amount ? sum + e.amount : sum, 0);
    const scrapLinear = events.reduce((sum, e) => e.unit === 'linear' && e.amount ? sum + e.amount : sum, 0);
    return {
      columns: ['Date', 'Reference', 'Disposition Type', 'Product', 'Remnant ID', 'Source Out', 'Amount', 'Location', 'Reason', 'Recorded By'],
      rows: events.map(row => ({
        key: row.id,
        cells: [
          row.date,
          row.reference,
          materialEventNames[row.kind] || row.kind,
          row.material.sku + ' · ' + row.material.name,
          row.remnantCode || '—',
          row.sourceReference || '—',
          row.amount ? displayMeasure(row.unit, row.amount) : '—',
          row.location || '—',
          row.reason || '—',
          row.by,
        ],
      })),
      metrics: [
        ['Scrap dispositions', events.length],
        ['Scrapped sheet area', displayMeasure('area', scrapArea)],
        ['Scrapped linear length', displayMeasure('linear', scrapLinear)],
      ],
      chart: data.categories.map(cat => [cat.name, events.filter(e => e.material.category_id === cat.id).length]),
    };
  }

  if (kind === 'traceability') {
    const rows = data.remnants.filter(row =>
      inCategory(row.material) &&
      inLoc(row.location_id) &&
      (!condition || row.condition === condition) &&
      (!from || row.createdAt >= from) &&
      (!to || row.createdAt <= to)
    ).reverse();
    return {
      columns: ['Remnant ID', 'Original Product', 'Parent Remnant', 'Child Remnants', 'Source Stock Out', 'Return Ref', 'Dimensions', 'Location', 'Status'],
      rows: rows.map(row => {
        const parent = data.remnants.find(item => item.id === row.parentId);
        const children = data.remnants.filter(item => item.parentId === row.id);
        return {
          key: row.id,
          cells: [
            row.code,
            row.material.sku + ' · ' + row.material.name,
            parent?.code || 'Root full piece',
            children.map(c => c.code).join(', ') || '—',
            row.sourceReference,
            row.returnReference,
            dimensionsLabel(row.material),
            row.location,
            <Badge>{statusNames[row.status]}</Badge>,
          ],
        };
      }),
      metrics: [
        ['Total tracked remnants', rows.length],
        ['Child remnants (re-cut)', rows.filter(r => r.parentId).length],
        ['Available now', rows.filter(r => r.status === 'available').length],
      ],
      chart: Object.entries(statusNames).map(([id, label]) => [label, rows.filter(r => r.status === id).length]),
    };
  }

  if (['movement', 'in', 'out'].includes(kind)) {
    const lines = data.movements.filter(row => (kind === 'movement' ? row.kind !== 'return-unused-full' : row.kind === kind) &&
      (!from || row.date >= from) && (!to || row.date <= to)).flatMap(row => row.lines.flatMap(line => {
      const product = findById(data.products, line.product_id);
      if (!product || !inCategory(product) || (location && line.location_id !== Number(location))) return [];
      return [{ ...line, movement: row, product }];
    })).sort((a, b) => b.movement.date.localeCompare(a.movement.date) || b.movement.id - a.movement.id);
    return {
      columns: ['Date', 'Reference', 'Type', 'Product', 'Location', 'Pieces', 'Updated balance'],
      rows: lines.map(row => ({
        key: [row.movement.id, row.product_id, row.location_id].join('-'),
        cells: [
          row.movement.date,
          row.movement.reference,
          fullMovementLabel(row.movement.kind, row.movement.receiptType),
          row.product.sku + ' · ' + row.product.name,
          labelFor(data.locations, row.location_id),
          number(row.quantity),
          number(row.balance),
        ],
      })),
      metrics: [['Products involved', new Set(lines.map(line => line.product_id)).size], ['Pieces moved', units(lines)], ['Movement lines', lines.length]],
      chart: [['Opening', units(lines.filter(row => row.movement.kind === 'opening'))],
        ['Stock In', units(lines.filter(row => row.movement.kind === 'in'))], ['Stock Out', units(lines.filter(row => row.movement.kind === 'out'))]],
    };
  }
  const snapshot = to ? { ...data, movements: data.movements.filter(row => row.date <= to) } : data;
  const stock = stockRows(snapshot, location).filter(row => inCategory(row) &&
    (kind !== 'low' || row.status === 'Low Stock') && (kind !== 'empty' || row.status === 'Out of Stock'));
  const metrics = [['Products', stock.length], ['Total full pieces', units(stock)], ['Below or at reorder', stock.filter(row => row.status !== 'In Stock').length]];
  if (kind === 'category' || kind === 'location') {
    const groups = kind === 'category' ? grouped(stock, row => row.category_id, id => labelFor(data.categories, id))
      : (location ? data.locations.filter(row => row.id === Number(location)) : data.locations).map(place => {
        const items = stockRows(snapshot, place.id).filter(inCategory);
        return { key: place.id, label: place.name, count: items.filter(row => row.quantity > 0).length, quantity: units(items) };
      });
    return {
      columns: [kind === 'category' ? 'Category' : 'Location', 'Products', 'Full Pieces'],
      rows: groups.map(row => ({ key: row.key, cells: [row.label, row.count, number(row.quantity)] })),
      chart: groups.map(row => [row.label, row.quantity]),
      metrics,
    };
  }
  return {
    columns: ['SKU', 'Product', 'Category', 'Location', 'Full Pieces', 'Reorder', 'Status'],
    rows: stock.map(row => ({
      key: row.id,
      cells: [row.sku, row.name, labelFor(data.categories, row.category_id), row.places || '—',
        number(row.quantity), row.reorder_level, <Badge>{row.status}</Badge>],
    })),
    chart: ['In Stock', 'Low Stock', 'Out of Stock'].map(value => [value, stock.filter(row => row.status === value).length]),
    metrics,
  };
}

export function Reports() {
  const { data, notify } = useDemo();
  const [kind, setKind] = useState('summary');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [condition, setCondition] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState(false);
  const isRangeReport = ['movement', 'in', 'out', 'returns', 'usage', 'scrap', 'traceability'].includes(kind);
  const hasConditionFilter = ['remnants', 'usage', 'traceability'].includes(kind);
  const invalid = isRangeReport && from && to && from > to;
  const report = generateReport(data, { kind, category, location, condition, from, to });
  const title = reportTypes.find(item => item.id === kind).name;
  const filter = setter => value => { setter(value); setPage(1); };
  return <Page title="Reports" detail="Explore full-sized inventory, remnant inventory, material returns, scrap, and traceability reports.">
    <div className="stack">
      <div className="panel">
        <div className="filters">
          <label>Report type<select aria-label="Report type" value={kind} onChange={event => filter(setKind)(event.target.value)}>
            {reportTypes.map(reportType => <option key={reportType.id} value={reportType.id}>{reportType.name}</option>)}
          </select></label>
          <Selection label="Category" items={data.categories} value={category} onChange={filter(setCategory)} />
          <Selection label="Location" items={data.locations} value={location} onChange={filter(setLocation)} />
          {hasConditionFilter && <Selection label="Condition" items={conditionOptions} value={condition} onChange={filter(setCondition)} />}
          {isRangeReport && <label>From<input type="date" value={from} max={to || undefined} onChange={event => filter(setFrom)(event.target.value)} /></label>}
          <label>{isRangeReport ? 'To' : 'As of'}<input type="date" value={to} min={isRangeReport ? from || undefined : undefined}
            onChange={event => filter(setTo)(event.target.value)} /></label>
        </div>
        <div className="actions"><button disabled={Boolean(invalid)} onClick={() => setPreview(true)}>Print preview</button>
          <button onClick={() => notify('Excel report export is a placeholder for a future phase.')}>Export to Excel</button>
          <button onClick={() => notify('PDF report export is a placeholder for a future phase.')}>Export to PDF</button></div>
      </div>
      {invalid ? <Notice error="Choose an end date on or after the start date." /> : <>
        <Metrics items={report.metrics} />
        <Chart title={title + ' breakdown'} items={report.chart} />
        <section className="panel"><h2>{title}</h2>
          <DemoTable label="Demo report" rows={report.rows} columns={report.columns} page={page} setPage={setPage} pageSize={data.settings.pageSize} /></section>
      </>}
    </div>
    {preview && <Modal title={title + ' print preview'} className="demo-modal demo-modal-wide" onClose={() => setPreview(false)}>
      <div className="demo-print"><h2>{title}</h2>
        <p>{data.settings.company} · Demo inventory{isRangeReport && from ? ' · From ' + from : ''}{to ? ' · Through ' + to : ''}</p>
        <DemoTable label="Print preview" rows={report.rows} columns={report.columns} /></div>
      <div className="actions"><button onClick={() => window.print()}>Print</button></div>
    </Modal>}
  </Page>;
}
