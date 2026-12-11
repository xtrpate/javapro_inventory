import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Badge, Confirm, Notice, Page, movementNames, number } from '../ui.jsx';
import { DemoTable, Modal, ReferenceField, Search, Selection, Specs, useDemo } from './components.jsx';
import { demoDate } from './fixtures.js';
import { dimensionsLabel, formName } from './materialGeometry.js';
import { materialEventNames } from './materialLedger.js';
import { returnPieceLabel } from './pieceRanges.js';
import { RemnantPosting } from './remnantViews.jsx';
import { availableAt, availableRemnants, balancesFor, findById, labelFor, matches, prepareMovement, receiptTypes, specification } from './service.js';
import { stockQuantity, stockUnit } from './stockUnits.js';
import { SearchPicker } from './SearchPicker.jsx';
import { CustomerReference } from './CustomerReference.jsx';
import { useDraftState } from './drafts.js';
import { quantityLabel, tx } from './transactionLabels.js';
import { MovementQuantity, TransactionInfo, eventBalance, eventQuantity, eventStock, provided, recordedBalance } from './transactionPresentation.jsx';

const blankLine = () => ({ key: crypto.randomUUID(), product_id: '', location_id: '', quantity: '' });
const postingFields = (receiptType = 'delivery') => ({
  requestId: crypto.randomUUID(), date: demoDate(), reason: '', remarks: '', externalReference: '', receiptType,
});
const movementTypes = ['opening', 'in', 'out'].map(id => ({ id, name: movementNames[id] }));

export const fullMovementLabel = (kind, subtype) => kind === 'out' ? tx.fullOut
  : kind === 'return-unused-full' ? materialEventNames['unused-return']
    : kind === 'in' && receiptTypes[subtype] ? 'Stock In — ' + receiptTypes[subtype] : (movementNames[kind] || kind);

const allMovementTypeOptions = [
  ['opening', 'Opening Stock'],
  ['in', 'Stock In'],
  ...Object.entries(receiptTypes).map(([id,name]) => ['in-' + id, 'Stock In — ' + name]),
  ['out', tx.fullOut],
  ['remnant-out', materialEventNames['remnant-out']],
  ['unused-return', materialEventNames['unused-return']],
  ['remnant-return', materialEventNames['remnant-return']],
  ['scrap', materialEventNames.scrap],
  ['consumed', materialEventNames.consumed],
  ['loss', materialEventNames.loss],
  ['replaced', materialEventNames.replaced],
  ['inventory-scrap', materialEventNames['inventory-scrap']],
  ['metadata', materialEventNames.metadata],
].map(([id, name]) => ({ id, name }));

const scopeOptions = [
  { id: 'full', name: 'Full-sized Material Movements' },
  { id: 'remnant', name: 'Remnant Movements' },
  { id: 'returns', name: 'Material Returns' },
  { id: 'scrap', name: 'Scrap Dispositions' },
];

function fieldsFor(data, line) {
  const product = findById(data.products, line.product_id);
  return [line.material?.sku || product?.sku || '—', line.material?.name || product?.name || '—', line.location || labelFor(data.locations, line.location_id)];
}

function FullLineSummary({ data, movement, preview = false }) {
  return <DemoTable label={preview ? 'Posting summary' : 'Stock Movement Summary'}
    columns={['SKU', tx.product, tx.location, tx.before, quantityLabel(movement.kind, preview), tx.after, tx.unit]}
    rows={movement.lines.map(line => ({
      key: line.product_id + ':' + line.location_id,
      cells: [...fieldsFor(data, line), recordedBalance(line.previous),
        <MovementQuantity direction={line.quantity ? movement.kind === 'out' ? 'out' : 'in' : undefined}>
          {number(line.quantity)}
        </MovementQuantity>, recordedBalance(line.balance), stockUnit(line.material).label],
    }))} />;
}

function MovementDetail({ movement, onClose }) {
  const { data } = useDemo();
  return <Modal title={'Movement ' + movement.reference} className="demo-modal demo-modal-wide" onClose={onClose}>
    <div className="stack">
      <TransactionInfo row={movement} type={fullMovementLabel(movement.kind, movement.receiptType)} />
      <section className="transaction-section">
        <h3>Material Information</h3>
        <DemoTable label="Material Information" columns={['SKU', tx.product, tx.location, tx.unit]}
          rows={movement.lines.map(line => ({
            key: line.product_id + ':' + line.location_id,
            cells: [...fieldsFor(data, line), stockUnit(line.material).label],
          }))} />
      </section>
      <section className="transaction-section">
        <h3>Stock Movement Summary</h3>
        <FullLineSummary data={data} movement={movement} />
      </section>
    </div>
  </Modal>;
}

function EventDetail({ event, onClose }) {
  const labels = eventBalance(event);
  return <Modal title={'Material Event · ' + event.reference} onClose={onClose}>
    <div className="stack">
      <TransactionInfo row={event} type={materialEventNames[event.kind] || event.kind}
        extra={[
          ['Source Stock Out Reference No.', event.sourceReference],
          ...(event.pieceRanges?.length || event.piece ? [['Issued Pieces', returnPieceLabel(event)]] : []),
        ]} />
      <section className="transaction-section">
        <h3>Material Information</h3>
        <Specs items={[
          ['SKU', event.material.sku], [tx.product, event.material.name], [tx.location, event.location],
          [tx.unit, stockUnit(event.remnantId ? null : event.material).label],
          ['Dimensions', dimensionsLabel(event.material)], ['Material Grade and Form', (event.material.material || '—') + ' · ' + formName(event.material)],
          ...(event.remnantId ? [['Remnant ID', event.remnantCode], ['Parent Remnant', event.parentCode], ['Condition', event.condition]] : []),
        ].map(([label, value]) => [label, provided(value)])} />
      </section>
      <section className="transaction-section">
        <h3>Stock Movement Summary</h3>
        <Specs items={[
          ...(labels ? [[labels.before, recordedBalance(event.previous)]] : []),
          ...(event.quantity || event.amount ? [[quantityLabel(event.kind), eventQuantity(event)]] : []),
          ...(labels ? [[labels.after, recordedBalance(event.balance)]] : []),
        ]} />
      </section>
    </div>
  </Modal>;
}

export function MovementTable({ kind, filters = true, limit }) {
  const { data } = useDemo();
  const [type, setType] = useDraftState('movement-table.' + kind + '.type', '');
  const [from, setFrom] = useDraftState('movement-table.' + kind + '.from', '');
  const [to, setTo] = useDraftState('movement-table.' + kind + '.to', '');
  const [query, setQuery] = useDraftState('movement-table.' + kind + '.query', '');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const selected = kind || type;
  const ordered = [...data.movements]
    .filter(row => kind ? row.kind === kind : row.kind !== 'return-unused-full')
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const movements = ordered.filter(row => (!selected || row.kind === selected) && (!from || row.date >= from) && (!to || row.date <= to));
  const visible = typeof limit === 'number' ? movements.slice(0, limit) : movements;
  const rows = visible.flatMap(movement => movement.lines.filter(line =>
    matches(query, movement.reference, fullMovementLabel(movement.kind, movement.receiptType), movement.by, movement.reason,
      movement.remarks, movement.externalReference, ...fieldsFor(data, line))).map(line => ({
    key: [movement.id, line.product_id, line.location_id].join('-'),
    cells: [
      movement.date,
      movement.reference,
      fullMovementLabel(movement.kind, movement.receiptType),
      ...fieldsFor(data, line),
      <MovementQuantity direction={line.quantity ? movement.kind === 'out' ? 'out' : 'in' : undefined}>
        {stockQuantity(line.material, line.quantity)}
      </MovementQuantity>,
      recordedBalance(line.previous),
      recordedBalance(line.balance),
      movement.by,
      movement.remarks || movement.reason || '—',
      <button type="button" className="movement-details-button" onClick={() => setDetail(movement)}>{tx.details}</button>,
    ],
  })));
  const filter = setter => value => { setter(value); setPage(1); };
  return <>
    {filters && <div className="filters">
      <Search value={query} onChange={filter(setQuery)} placeholder="Reference, product, location or person" />
      {!kind && <Selection label={tx.type} items={movementTypes} value={type} onChange={filter(setType)} />}
      <label>From<input type="date" value={from} max={to || undefined} onChange={event => filter(setFrom)(event.target.value)} /></label>
      <label>To<input type="date" value={to} min={from || undefined} onChange={event => filter(setTo)(event.target.value)} /></label>
    </div>}
    {from && to && from > to && <Notice error="Choose an end date on or after the start date." />}
    <div className="transaction-table">
      <DemoTable label={kind ? movementNames[kind] + ' history' : 'Stock movements'} page={page} setPage={setPage} pageSize={data.settings.pageSize}
        columns={[tx.date, tx.reference, tx.type, 'SKU', tx.product, tx.location, quantityLabel(kind), tx.before, tx.after, tx.by, 'Remarks', 'Actions']} rows={rows} />
    </div>
    {detail && <MovementDetail movement={detail} onClose={() => setDetail(null)} />}
  </>;
}

const initialHistoryFilters = { query: '', scope: '', type: '', productId: '', locationId: '', from: '', to: '' };

export function History() {
  const { data } = useDemo();
  const [params] = useSearchParams();
  const [filters, setFilters] = useDraftState('movements.filters.' + params.toString(), () => ({ ...initialHistoryFilters,
    query: params.get('q') || '', productId: params.get('product') || '', locationId: params.get('location') || '',
  }));
  const [page, setPage] = useState(1);
  const [detailMovement, setDetailMovement] = useState(null);
  const [detailEvent, setDetailEvent] = useState(null);

  const change = key => value => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  const invalidDate = filters.from && filters.to && filters.from > filters.to;

  // Unify full-sized ledger movements (excluding return-unused-full because unused-return is in materialEvents) and remnant events.
  const fullEntries = data.movements
    .filter(movement => movement.kind !== 'return-unused-full')
    .flatMap(movement => movement.lines.map((line, lIdx) => {
      const product = findById(data.products, line.product_id);
      const material = line.material || product || {};
      const locationName = line.location || labelFor(data.locations, line.location_id);
      return {
        key: 'full-' + movement.id + '-' + lIdx,
        sortOrder: movement.id,
        scope: 'full',
        type: movement.kind,
        subtype: movement.receiptType,
        typeLabel: fullMovementLabel(movement.kind, movement.receiptType),
        date: movement.date,
        reference: movement.reference,
        externalReference: movement.externalReference,
        productId: line.product_id,
        sku: material.sku || '—',
        productName: material.name || '—',
        remnantCode: '—',
        sourceOrParent: '—',
        qtyMeasure: <MovementQuantity direction={line.quantity ? movement.kind === 'out' ? 'out' : 'in' : undefined}>
          {stockQuantity(line.material, line.quantity)}
        </MovementQuantity>,
        dimensions: dimensionsLabel(material),
        locationId: line.location_id,
        locationName,
        before: recordedBalance(line.previous),
        after: recordedBalance(line.balance),
        by: movement.by,
        remarks: movement.remarks || movement.reason || '—',
        movement,
      };
    }));

  const eventEntries = data.materialEvents.map((event, idx) => {
    const [before, after] = eventStock(event);
    return {
      key: 'evt-' + event.id,
      sortOrder: 1000000 + idx,
      scope: event.kind === 'unused-return' && typeof event.previous === 'number' ? 'full' : 'remnant',
      type: event.kind,
      typeLabel: materialEventNames[event.kind] || event.kind,
      date: event.date,
      reference: event.reference,
      externalReference: event.externalReference,
      productId: event.material?.product_id,
      sku: event.material?.sku || '—',
      productName: event.material?.name || '—',
      remnantCode: event.remnantCode || '—',
      sourceOrParent: [event.sourceReference, event.parentCode].filter(Boolean).join(' · ') || '—',
      qtyMeasure: eventQuantity(event),
      dimensions: dimensionsLabel(event.material || {}),
      locationId: event.location_id,
      locationName: event.location || labelFor(data.locations, event.location_id),
      before,
      after,
      by: event.by,
      remarks: [event.reason, event.remarks].filter(Boolean).join(' · ') || '—',
      event,
    };
  });

  const allEntries = [...fullEntries, ...eventEntries].sort((a, b) =>
    b.date.localeCompare(a.date) || b.sortOrder - a.sortOrder
  );

  const filtered = allEntries.filter(entry => {
    if (filters.scope === 'full' && entry.scope !== 'full') return false;
    if (filters.scope === 'remnant' && entry.scope !== 'remnant') return false;
    if (filters.scope === 'returns' && !['unused-return', 'remnant-return', 'scrap', 'consumed', 'loss'].includes(entry.type)) return false;
    if (filters.scope === 'scrap' && !['scrap', 'inventory-scrap'].includes(entry.type)) return false;
    if (filters.type && entry.type !== filters.type && entry.type + '-' + entry.subtype !== filters.type) return false;
    if (filters.productId && entry.productId !== Number(filters.productId)) return false;
    if (filters.locationId && entry.locationId !== Number(filters.locationId)) return false;
    if (filters.from && entry.date < filters.from) return false;
    if (filters.to && entry.date > filters.to) return false;
    return matches(
      filters.query,
      entry.reference,
      entry.externalReference,
      entry.typeLabel,
      entry.sku,
      entry.productName,
      entry.remnantCode,
      entry.sourceOrParent,
      entry.locationName,
      entry.by,
      entry.remarks
    );
  });

  const productOptions = data.products.map(p => ({ id: p.id, name: p.sku + ' · ' + p.name }));

  return <Page title="Movements" detail="Full-sized stock ledger, material returns, remnant releases, and scrap dispositions.">
    <div className="panel stack transaction-table">
      <div className="filters">
        <Search value={filters.query} onChange={change('query')} placeholder="Reference, SKU, remnant ID, location or person" />
        <Selection label="Movement Scope" value={filters.scope} items={scopeOptions} onChange={change('scope')} />
        <Selection label={tx.type} value={filters.type} items={allMovementTypeOptions} onChange={change('type')} />
        <Selection label={tx.product} value={filters.productId} items={productOptions} onChange={change('productId')} />
        <Selection label={tx.location} value={filters.locationId} items={data.locations} onChange={change('locationId')} />
        <label>From<input type="date" value={filters.from} max={filters.to || undefined} onChange={e => change('from')(e.target.value)} /></label>
        <label>To<input type="date" value={filters.to} min={filters.from || undefined} onChange={e => change('to')(e.target.value)} /></label>
      </div>
      <div className="actions">
        <button type="button" onClick={() => { setFilters(initialHistoryFilters); setPage(1); }}>Reset filters</button>
      </div>
      {invalidDate ? <Notice error="Choose an end date on or after the start date." /> :
        <DemoTable label="Movements" empty="No movements match the selected filters."
          page={page} setPage={setPage} pageSize={data.settings.pageSize}
          columns={[tx.date, tx.reference, tx.type, 'SKU', tx.product, 'Remnant ID', 'Source / Parent',
            tx.quantity, 'Dimensions', tx.location, tx.before, tx.after, tx.by, 'Remarks', 'Actions']}
          rows={filtered.map(entry => ({
            key: entry.key,
            cells: [
              entry.date,
              entry.reference,
              <Badge>{entry.typeLabel}</Badge>,
              entry.sku,
              entry.productName,
              entry.remnantCode,
              entry.sourceOrParent,
              entry.qtyMeasure,
              entry.dimensions,
              entry.locationName,
              entry.before,
              entry.after,
              entry.by,
              entry.remarks,
              <button type="button" className="movement-details-button"
                onClick={() => entry.movement ? setDetailMovement(entry.movement) : setDetailEvent(entry.event)}>{tx.details}</button>,
            ],
          }))} />}
    </div>
    {detailMovement && <MovementDetail movement={detailMovement} onClose={() => setDetailMovement(null)} />}
    {detailEvent && <EventDetail event={detailEvent} onClose={() => setDetailEvent(null)} />}
  </Page>;
}

export function Posting({ kind }) {
  const route = useLocation();
  const params = new URLSearchParams(route.search);
  const fromInventory = kind === 'in' && params.get('from') === 'inventory';
  const scope = 'stock-' + kind + (fromInventory
    ? ['.inventory', route.key, params.get('product'), params.get('location')].join('.') : '');
  return <PostingForm key={scope} kind={kind} scope={scope} fromInventory={fromInventory} />;
}

function postingSelection(data, params, fromInventory) {
  const productParam = params.get('product');
  const locationParam = params.get('location');
  const product = /^\d+$/.test(productParam || '') && findById(data.products, productParam);
  const locationId = locationParam ?? (product?.active && product.location_id);
  const location = /^\d+$/.test(String(locationId ?? '')) && findById(data.locations, locationId);
  return {
    product: product?.active ? String(product.id) : '',
    location: location?.active ? String(location.id) : '',
    productWarning: (fromInventory || params.has('product')) && !product?.active,
    locationWarning: (fromInventory || params.has('location')) && !location?.active,
  };
}

function PostingForm({ kind, scope, fromInventory }) {
  const { data, perform } = useDemo();
  const [params, setParams] = useSearchParams();
  const source = kind === 'out' && (params.has('remnant') || params.get('source') === 'remnant') ? 'remnant' : 'full';
  const prefill = postingSelection(data, params, fromInventory);
  const [form, setForm, clearForm] = useDraftState(scope + '.fields', () =>
    postingFields(params.get('type') === 'initial' ? 'initial' : 'delivery'));
  const [lines, setLines, clearLines] = useDraftState(scope + '.lines', () =>
    [{ ...blankLine(), product_id: prefill.product, location_id: prefill.location }]);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const sourceSwitcher = kind === 'out' ? (
    <div className="demo-tabs" role="tablist" aria-label="Material source">
      <button type="button" role="tab" aria-selected={source === 'full'} className={source === 'full' ? 'primary' : ''}
        onClick={() => setParams({}, { replace: true })}>Full-sized inventory</button>
      <button type="button" role="tab" aria-selected={source === 'remnant'} className={source === 'remnant' ? 'primary' : ''}
        onClick={() => setParams({ source: 'remnant' }, { replace: true })}>Remnant inventory</button>
    </div>
  ) : null;

  if (kind === 'out' && source === 'remnant') {
    return <RemnantPosting key={params.get('remnant') || 'picker'} action={sourceSwitcher} />;
  }

  const balances = balancesFor(data);
  const remnants = kind === 'out' ? availableRemnants(data) : [];
  const title = movementNames[kind];
  const products = data.products.filter(row => row.active);
  const productOptions = (kind === 'in' ? products.toSorted((a, b) => b.id - a.id) : products)
    .map(row => ({ id: row.id, name: row.sku + ' · ' + row.name, detail: specification(row) }));
  const locations = data.locations.filter(row => row.active);
  function update(key, name, value) {
    setLines(rows => rows.map(line => line.key === key ? { ...line, [name]: value } : line));
  }
  function setField(event) {
    const { name, value } = event.target;
    setForm(current => ({ ...current, [name]: value }));
  }
  function selectProduct(key, id) {
    const product = findById(products, id);
    const defaultLocation = locations.some(row => row.id === product?.location_id) ? String(product.location_id) : '';
    setLines(rows => rows.map(line => line.key === key && line.product_id !== id
      ? { ...line, product_id: id, location_id: defaultLocation, quantity: '' } : line));
  }
  const draft = { ...form, kind, lines };
  return <Page title={title} action={sourceSwitcher}
    detail="Review the change before posting it to demo stock.">
    <form className="panel stack" onSubmit={event => {
      event.preventDefault();
      setError('');
      try { setReview(prepareMovement(data, draft)); }
      catch (failure) { setError(failure.message); }
    }}>
      {prefill.productWarning && !findById(products, lines[0]?.product_id) &&
        <Notice error="The linked product is missing or inactive. Select an active product." />}
      {prefill.locationWarning && !findById(locations, lines[0]?.location_id) &&
        <Notice error="The linked storage location is missing or inactive. Select an active location." />}
      <div className="form-grid">
        <ReferenceField prefix={kind === 'in' ? 'IN' : 'OUT'} />
        <label>{tx.date}<input name="date" type="date" required max={demoDate()} value={form.date} onChange={setField} /></label>
        {kind === 'in' && <label>Stock In Type<select name="receiptType" aria-label="Stock In Type" value={form.receiptType} onChange={setField}>
          {Object.entries(receiptTypes).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
        {kind === 'out' ? <CustomerReference value={form.externalReference}
          onChange={externalReference => setForm(current => ({ ...current, externalReference }))} /> :
          <label>{tx.external} (optional)<input name="externalReference" maxLength={120} value={form.externalReference} onChange={setField} /></label>}
        {kind === 'out' && <label className="full">{tx.purpose}<input name="reason" required maxLength={150} value={form.reason} onChange={setField} /></label>}
        <label className="full">Remarks<textarea name="remarks" maxLength={500} required={kind === 'in' && form.receiptType === 'other'} value={form.remarks} onChange={setField} /></label>
      </div>
      {kind === 'in' && form.receiptType === 'other' && <p className="muted">Use <Link to="/returns">Material Returns</Link> for pieces previously released through Stock Out.</p>}
      {lines.map((line, index) => {
        const product = findById(products, line.product_id);
        const balance = availableAt(balances, Number(line.product_id), Number(line.location_id));
        const matchingRemnants = kind === 'out' && line.product_id
          ? remnants.filter(r => r.material.product_id === Number(line.product_id))
          : [];
        return <fieldset className="line" key={line.key}>
          <legend>Line {index + 1}</legend>
          <SearchPicker label={tx.product} inputLabel={tx.product + ' on line ' + (index + 1)} placeholder="Search SKU, name or specs"
            detailLabel="Specifications" items={productOptions} value={line.product_id} onChange={value => selectProduct(line.key, value)} />
          <Selection label={tx.location} aria-label={tx.location + ' on line ' + (index + 1)} empty="Select location" required items={locations} value={line.location_id}
            onChange={value => update(line.key, 'location_id', value)} />
          <label>{quantityLabel(kind)}{product ? ' (' + stockUnit(product).label.toLowerCase() + ')' : ''}<input aria-label={quantityLabel(kind) + ' on line ' + (index + 1)} type="number" min={1} max={2147483647}
            step={1} required value={line.quantity} onChange={event => update(line.key, 'quantity', event.target.value)} /></label>
          {lines.length > 1 && <button type="button" onClick={() => setLines(current => current.filter(item => item.key !== line.key))}>Remove</button>}
          {kind === 'in' && product && <p className="availability">
            {[labelFor(data.categories, product.category_id), specification(product),
              'Unit: ' + stockUnit(product).label, 'Reorder level: ' + number(product.reorder_level)].filter(Boolean).join(' · ')}
          </p>}
          {line.product_id && line.location_id && <p className="availability">Available: {stockQuantity(product, balance)}</p>}
          {kind === 'in' && line.product_id && line.location_id && /^\d{1,10}$/.test(line.quantity) && Number(line.quantity) > 0 &&
            <p className="availability">Projected balance: {stockQuantity(product, balance + Number(line.quantity))}</p>}
          {matchingRemnants.length > 0 && <div className="availability">
            <Notice message={matchingRemnants.length + ' reusable remnant(s) available for this product (' +
              matchingRemnants.slice(0, 3).map(r => r.code + ' ' + dimensionsLabel(r.material)).join(', ') +
              '). Check Remnant inventory or Product Search before issuing a full piece.'} />
            <Link to="/search">Check reusable remnants in Product Search</Link>
          </div>}
        </fieldset>;
      })}
      {!review && <Notice error={error} />}
      <div className="actions"><button type="button" disabled={lines.length >= 100} onClick={() => setLines(current => [...current, blankLine()])}>Add line</button>
        <button type="button" onClick={() => { clearForm(); clearLines([blankLine()]); setError(''); }}>Discard draft</button>
        <button className="primary">Review posting</button></div>
    </form>
    {review && <Confirm title={'Confirm ' + title} confirmLabel={'Confirm ' + title} backLabel="Back to Edit"
      className="demo-modal demo-modal-wide transaction-confirm" onClose={() => { setReview(null); setError(''); }} busy={busy} error={error} onConfirm={() => {
      if (busy) return;
      setBusy(true);
      try {
        perform(service => service.post(draft), {
          title: title + ' Successful',
          message: kind === 'in' ? 'The materials have been added to inventory.' : 'The materials have been released from inventory.',
        });
        setReview(null);
        clearLines([blankLine()]);
        clearForm(postingFields());
        if (params.size && !fromInventory) setParams({}, { replace: true });
      } catch (failure) { setError(failure.message); }
      finally { setBusy(false); }
    }}>
      <p>{tx.reference} {review.reference}{review.receiptType ? ' · ' + receiptTypes[review.receiptType] : ''}</p>
      {review.externalReference && <p>{tx.external} {review.externalReference}</p>}
      <p className={'transaction-effect transaction-effect-' + kind}>{kind === 'in'
        ? 'Confirming adds the quantity to receive to the stock at each selected location.'
        : 'Confirming deducts the quantity to issue from the stock at each selected location.'}</p>
      <FullLineSummary data={data} movement={review} preview />
    </Confirm>}
    <section className="panel spaced"><h2>{title} history</h2><MovementTable kind={kind} /></section>
  </Page>;
}
