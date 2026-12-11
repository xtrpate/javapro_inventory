import { isValidElement, useState } from 'react';
import { Badge, Notice, Page } from '../ui.jsx';
import { Chart, DemoTable, Metrics, Modal, Selection, useDemo } from './components.jsx';
import { dimensionsLabel, displayMeasure, formName, measure } from './materialGeometry.js';
import { materialEventNames, statusNames } from './materialLedger.js';
import { fullMovementLabel } from './movements.jsx';
import { conditionOptions } from './remnantViews.jsx';
import { availableRemnants, findById, labelFor, stockRows } from './service.js';
import { stockQuantity, stockUnit } from './stockUnits.js';
import { useDraftState } from './drafts.js';
import { returnPieceLabel } from './pieceRanges.js';
import { quantityLabel, tx } from './transactionLabels.js';
import { MovementQuantity, eventQuantity, eventStock, recordedBalance, returnedQuantity } from './transactionPresentation.jsx';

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
].map(([id, sheetName]) => ({ id, sheetName, name: sheetName + ' Report' }));

const rangeReports = new Set(['movement', 'in', 'out', 'returns', 'usage', 'scrap', 'traceability']);
const conditionReports = new Set(['remnants', 'usage', 'traceability']);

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
      columns: ['Remnant ID', tx.product, 'Grade', 'Form', 'Dimensions', 'Shape', 'Usable Measure', tx.location, 'Condition', tx.date, 'Source Stock Out'],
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
      columns: [tx.date, tx.reference, 'Source Stock Out', 'Issued Unit No.', 'SKU', tx.product, tx.type,
        'Quantity Returned', 'Accounted', 'Remaining Allowance', 'Remnants Created', tx.by],
      rows: rows.map(row => ({
        key: row.id,
        cells: [
          row.date,
          row.reference,
          row.sourceReference,
          returnPieceLabel(row),
          row.material.sku,
          row.material.name,
          ({ unused: materialEventNames['unused-return'], reusable: materialEventNames['remnant-return'],
            scrap: materialEventNames.scrap, consumed: materialEventNames.consumed })[row.kind] || row.kind,
          returnedQuantity(row, data.materialEvents.filter(event => event.returnId === row.id)),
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
      columns: [tx.date, tx.reference, tx.type, 'Remnant ID', tx.product, 'Dimensions', tx.location,
        tx.quantity, 'Remnant Status Before', 'Remnant Status After', tx.by],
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
          eventQuantity(row),
          ...eventStock(row),
          row.by,
        ],
      })),
      metrics: [
        ['Remnant lifecycle events', events.length],
        [quantityLabel('remnant-out'), events.filter(e => e.kind === 'remnant-out').length],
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
      columns: [tx.date, tx.reference, tx.type, tx.product, 'Remnant ID', 'Source Stock Out', quantityLabel('scrap'), tx.location, tx.purpose, tx.by],
      rows: events.map(row => ({
        key: row.id,
        cells: [
          row.date,
          row.reference,
          materialEventNames[row.kind] || row.kind,
          row.material.sku + ' · ' + row.material.name,
          row.remnantCode || '—',
          row.sourceReference || '—',
          eventQuantity(row),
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
      columns: ['Remnant ID', tx.product, 'Parent Remnant', 'Child Remnants', 'Source Stock Out', 'Material Return Reference No.', 'Dimensions', tx.location, 'Remnant Status'],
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
    const lines = data.movements.filter(row => (kind === 'movement' || row.kind === kind) &&
      (!from || row.date >= from) && (!to || row.date <= to)).flatMap(row => row.lines.flatMap(line => {
      const product = findById(data.products, line.product_id);
      if (!product || !inCategory(product) || (location && line.location_id !== Number(location))) return [];
      return [{ ...line, movement: row, product }];
    })).sort((a, b) => b.movement.date.localeCompare(a.movement.date) || b.movement.id - a.movement.id);
    return {
      columns: [tx.date, tx.reference, tx.type, 'SKU', tx.product, tx.location, tx.before, quantityLabel(kind), tx.after, tx.by],
      rows: lines.map(row => ({
        key: [row.movement.id, row.product_id, row.location_id].join('-'),
        cells: [
          row.movement.date,
          row.movement.reference,
          fullMovementLabel(row.movement.kind, row.movement.receiptType),
          row.material?.sku || row.product.sku,
          row.material?.name || row.product.name,
          row.location || labelFor(data.locations, row.location_id),
          recordedBalance(row.previous),
          <MovementQuantity direction={row.quantity ? row.movement.kind === 'out' ? 'out' : 'in' : undefined}>
            {stockQuantity(row.material, row.quantity)}
          </MovementQuantity>,
          recordedBalance(row.balance),
          row.movement.by,
        ],
      })),
      metrics: [['Products involved', new Set(lines.map(line => line.product_id)).size], ['Stock units moved', units(lines)], ['Movement lines', lines.length]],
      chart: [['Opening', units(lines.filter(row => row.movement.kind === 'opening'))],
        ['Stock In', units(lines.filter(row => row.movement.kind === 'in'))], ['Stock Out', units(lines.filter(row => row.movement.kind === 'out'))],
        ...(kind === 'movement' ? [['Material Returns', units(lines.filter(row => row.movement.kind === 'return-unused-full'))]] : [])],
    };
  }
  const snapshot = to ? { ...data, movements: data.movements.filter(row => row.date <= to) } : data;
  const stock = stockRows(snapshot, location).filter(row => inCategory(row) &&
    (kind !== 'low' || row.status === 'Low Stock') && (kind !== 'empty' || row.status === 'Out of Stock'));
  const metrics = [['Products', stock.length], ['Total full-sized units', units(stock)], ['Below or at reorder', stock.filter(row => row.status !== 'In Stock').length]];
  if (kind === 'category' || kind === 'location') {
    const groups = kind === 'category' ? grouped(stock, row => row.category_id, id => labelFor(data.categories, id))
      : (location ? data.locations.filter(row => row.id === Number(location)) : data.locations).map(place => {
        const items = stockRows(snapshot, place.id).filter(inCategory);
        return { key: place.id, label: place.name, count: items.filter(row => row.quantity > 0).length, quantity: units(items) };
      });
    return {
      columns: [kind === 'category' ? 'Category' : tx.location, 'Products', 'Full-Sized Units'],
      rows: groups.map(row => ({ key: row.key, cells: [row.label, row.count, row.quantity] })),
      chart: groups.map(row => [row.label, row.quantity]),
      metrics,
    };
  }
  return {
    columns: ['SKU', tx.product, 'Category', tx.location, 'Full-Sized Quantity', 'Reorder Level', 'Stock Status'],
    rows: stock.map(row => ({
      key: row.id,
      cells: [row.sku, row.name, labelFor(data.categories, row.category_id), row.places || '—',
        stockQuantity(row, row.quantity), row.reorder_level, <Badge>{row.status}</Badge>],
    })),
    chart: ['In Stock', 'Low Stock', 'Out of Stock'].map(value => [value, stock.filter(row => row.status === value).length]),
    metrics,
  };
}

function reportCellValue(cell) {
  if (!isValidElement(cell)) return cell;
  const sign = cell.type === MovementQuantity ? { in: '+', out: '−' }[cell.props.direction] ?? '' : '';
  return sign + cell.props.children;
}

function workbookReport(data, report, { location, to }) {
  if (report.id !== 'summary') return { ...report, rows: report.rows.map(row => row.cells.map(reportCellValue)) };

  const totals = new Map();
  const activeLocations = new Set(data.locations.filter(row => row.active).map(row => row.id));
  for (const movement of data.movements) {
    if (to && movement.date > to) continue;
    for (const line of movement.lines) {
      if (!activeLocations.has(line.location_id) || (location && line.location_id !== Number(location))) continue;
      const stock = totals.get(line.product_id) ?? { opening: 0, in: 0, out: 0, 'return-unused-full': 0 };
      stock[movement.kind] = (stock[movement.kind] ?? 0) + line.quantity;
      totals.set(line.product_id, stock);
    }
  }
  const stock = new Map(stockRows(to ? { ...data, movements: data.movements.filter(row => row.date <= to) } : data, location)
    .map(row => [row.id, row]));
  return {
    ...report,
    columns: [tx.product, 'Opening Stock', 'In', 'Out', 'Material Returns', 'Closing Stock', 'Reorder Level', 'Reorder Required',
      'SKU', 'Unit', 'Category', tx.location, 'Stock Status'],
    rows: report.rows.map(({ key, cells }) => {
      const movement = totals.get(key);
      const row = stock.get(key);
      return [row.name, movement?.opening ?? 0, movement?.in ?? 0, movement?.out ?? 0, movement?.['return-unused-full'] ?? 0,
        row.quantity, row.reorder_level, row.status === 'In Stock' ? 'No' : 'Yes', row.sku, stockUnit(row).label, cells[2], cells[3], row.status];
    }),
  };
}

function ReportSection({ report, page, onPage, pageSize }) {
  return <>
    <Metrics items={report.metrics} />
    <Chart title={report.name + ' breakdown'} items={report.chart} />
    <section className="panel"><h2>{report.name}</h2>
      <DemoTable label={report.name} rows={report.rows} columns={report.columns} page={page} setPage={onPage} pageSize={pageSize} />
    </section>
  </>;
}

export function Reports() {
  const { data, notify } = useDemo();
  const [kind, setKind] = useDraftState('reports.kind', 'summary');
  const [category, setCategory] = useDraftState('reports.category', '');
  const [location, setLocation] = useDraftState('reports.location', '');
  const [condition, setCondition] = useDraftState('reports.condition', '');
  const [from, setFrom] = useDraftState('reports.from', '');
  const [to, setTo] = useDraftState('reports.to', '');
  const [pages, setPages] = useState({});
  const [preview, setPreview] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const all = kind === 'all';
  const selection = reportTypes.find(item => item.id === kind) ?? reportTypes[0];
  const isRangeReport = all || rangeReports.has(selection.id);
  const hasConditionFilter = all || conditionReports.has(selection.id);
  const invalid = isRangeReport && from && to && from > to;
  const title = all ? 'All Inventory Reports' : selection.name;
  const filters = { category, location, condition, from, to };
  const reports = invalid ? [] : (all ? reportTypes : [selection]).map(type => ({ ...type,
    ...generateReport(data, { ...filters, kind: type.id }),
  }));
  const filter = setter => value => { setter(value); setPages({}); setExportError(''); };

  async function exportExcel() {
    setExporting(true);
    setExportError('');
    try {
      const { downloadReports } = await import('./reportWorkbook.js');
      await downloadReports(reports.map(report => ({
        ...workbookReport(data, report, filters),
        from: rangeReports.has(report.id) ? from : '',
        condition: conditionReports.has(report.id) ? condition : '',
        snapshot: !rangeReports.has(report.id),
      })), {
        kind, to, company: data.settings.company,
        category: category ? labelFor(data.categories, category) : 'All',
        location: location ? labelFor(data.locations, location) : 'All',
      });
    } catch {
      setExportError('The Excel workbook could not be created. Please try exporting again.');
    } finally {
      setExporting(false);
    }
  }
  return <Page title="Reports" detail="Explore full-sized inventory, remnant inventory, material returns, scrap, and traceability reports.">
    <div className="stack">
      <div className="panel">
        <div className="filters">
          <label>Report type<select aria-label="Report type" value={kind} onChange={event => filter(setKind)(event.target.value)}>
            <option value="all">All Inventory Reports</option>
            {reportTypes.map(reportType => <option key={reportType.id} value={reportType.id}>{reportType.name}</option>)}
          </select></label>
          <Selection label="Category" items={data.categories} value={category} onChange={filter(setCategory)} />
          <Selection label={tx.location} items={data.locations} value={location} onChange={filter(setLocation)} />
          {hasConditionFilter && <Selection label="Condition" items={conditionOptions} value={condition} onChange={filter(setCondition)} />}
          {isRangeReport && <label>From<input type="date" value={from} max={to || undefined} onChange={event => filter(setFrom)(event.target.value)} /></label>}
          <label>{all ? 'To / As of' : isRangeReport ? 'To' : 'As of'}<input type="date" value={to} min={isRangeReport ? from || undefined : undefined}
            onChange={event => filter(setTo)(event.target.value)} /></label>
        </div>
        <div className="actions"><button disabled={Boolean(invalid)} onClick={() => setPreview(true)}>Print preview</button>
          <button disabled={Boolean(invalid) || exporting} onClick={exportExcel}>{exporting ? 'Creating workbook…' : 'Export to Excel'}</button>
          <button onClick={() => notify('PDF report export is a placeholder for a future phase.')}>Export to PDF</button></div>
        <Notice error={exportError} />
      </div>
      {invalid ? <Notice error="Choose an end date on or after the start date." /> : reports.map(report =>
        <ReportSection key={report.id} report={report} page={pages[report.id] ?? 1} pageSize={data.settings.pageSize}
          onPage={page => setPages(current => ({ ...current, [report.id]: page }))} />)}
    </div>
    {preview && <Modal title={title + ' print preview'} className="demo-modal demo-modal-wide" onClose={() => setPreview(false)}>
      <div className="demo-print"><h2>{title}</h2>
        <p>{data.settings.company} · Demo inventory{isRangeReport && from ? ' · From ' + from : ''}{to ? ' · Through ' + to : ''}</p>
        {reports.map(report => <section key={report.id}>
          {all && <h3>{report.name}</h3>}
          <DemoTable label={all ? report.name : 'Print preview'} rows={report.rows} columns={report.columns} />
        </section>)}</div>
      <div className="actions"><button onClick={() => window.print()}>Print</button></div>
    </Modal>}
  </Page>;
}
