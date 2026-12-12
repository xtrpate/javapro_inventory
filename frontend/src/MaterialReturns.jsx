import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Pager, Table, displayDate, number, useConfirmation } from './ui.jsx';
import { dimensionKeys, dimensionLabel } from '../../shared/product-validation.js';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { RecordedGeometry } from './MaterialPreview.jsx';
import { IssuedRemnantReturns } from './RemnantActions.jsx';
import { InventorySummary } from './InventorySummary.jsx';
import './material-returns.css';
import { textError, useFieldValidation, wholeNumber } from './form-validation.jsx';

const sourcePath = '/material-returns/sources';
const emptyBalance = { quantity: 0, version: '0' };
const blankMeasurements = { length_mm: '', width_mm: '' };
const text = value => value || 'Not provided';
const status = value => value.replaceAll('_', ' ');

const metrics = [
  ['total', 'Total Returns', 'Posted return transactions'],
  ['fullSize', 'Full-size Returns', 'Full-sized stock restored'],
  ['remnant', 'Remnant Returns', 'Reusable material and remnant returns'],
  ['pending', 'Pending Returns', 'Open issues with returnable material'],
];
const issueStatuses = { open: 'Open', partial: 'Partially returned', closed: 'Fully returned', unavailable: 'Unavailable' };
const returnTypes = { full: 'Full-size', remnant: 'Remnant', unusable: 'Unusable', other: 'Other' };
const tabs = [['stock', 'Original Stock Out'], ['remnants', 'Issued Remnants']];

function quantityList(quantities, key) {
  if (!quantities?.length) return '—';
  return <ul className="return-values">{[...quantities].sort((a, b) => a.unit.localeCompare(b.unit)).map(item =>
    <li key={item.key ?? item.unit}>{number(item[key])} {item.unit}</li>)}</ul>;
}

export function MaterialReturns({ admin }) {
  const [workflow, setWorkflow] = useState('stock');
  const [visitedRemnants, setVisitedRemnants] = useState(false);
  const [search, setSearch] = useState('');
  const [issueStatus, setIssueStatus] = useState('');
  const [page, setPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [historySearch, setHistorySearch] = useState('');
  const [historyType, setHistoryType] = useState('');
  const [source, setSource] = useState(null);
  const summary = useData('/material-returns/summary');
  const sources = useData(sourcePath + '?' + new URLSearchParams({ q: search, status: issueStatus, page }));
  const history = useData('/material-returns?' + new URLSearchParams({ page: historyPage, q: historySearch, type: historyType }));
  const lookups = useData('/lookups');
  function refresh() {
    summary.retry();
    sources.retry();
    if (historyPage === 1) history.retry();
    else setHistoryPage(1);
  }
  function selectTab(next) {
    if (next === 'remnants') setVisitedRemnants(true);
    setWorkflow(next);
  }
  function switchTab(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'stock' : event.key === 'End' ? 'remnants' : workflow === 'stock' ? 'remnants' : 'stock';
    selectTab(next);
    document.getElementById('return-tab-' + next)?.focus();
  }
  return <Page title="Material Returns" detail="Review issued material, record returns, and track posted transactions.">
    <div className="stack inventory-dashboard material-returns">
      <InventorySummary label="Material returns summary" metrics={metrics} summary={summary} />
      <section className="panel stack" aria-label="Return Materials">
        <h2>Return Materials</h2>
        <div className="return-tabs" role="tablist" aria-label="Return source" onKeyDown={switchTab}>
          {tabs.map(([key, label]) => <button type="button" key={key} role="tab" id={'return-tab-' + key}
            aria-controls={'return-panel-' + key} aria-selected={workflow === key} tabIndex={workflow === key ? 0 : -1}
            className={workflow === key ? 'primary' : undefined} onClick={() => selectTab(key)}>{label}</button>)}
        </div>
        <div role="tabpanel" id="return-panel-stock" aria-labelledby="return-tab-stock" hidden={workflow !== 'stock'} className="stack">
            <div className="filters return-filters">
              <label>Search original Stock Out<input type="search" placeholder="Reference, product name, or SKU" maxLength={120}
                value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
              <label>Return Status<select aria-label="Return Status" value={issueStatus} onChange={event => { setIssueStatus(event.target.value); setPage(1); }}>
                <option value="">All statuses</option>
                {Object.entries(issueStatuses).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
              </select></label>
            </div>
            <Data state={sources}>{data => <>
              <Table className="return-table" label="Original Stock Out transactions" showEmptyHeader
                columns={['Reference No.', 'Issue Date', 'Customer', 'Purpose / Reason', 'Quantity Issued', 'Returnable Quantity', 'Return Status', 'Actions']}
                empty="No Stock Out transactions match these filters." rows={data.sources.map(row => {
                  const reference = row.reference || '#' + row.id;
                  return { key: row.id, cells: [
                    reference, displayDate(row.effective_at), text(row.customer_reference), text(row.reason),
                    quantityList(row.quantities, 'issued'), quantityList(row.quantities, 'remaining'),
                    <Badge>{issueStatuses[row.return_status] || 'Unavailable'}</Badge>,
                    admin && summary.data?.canPost && row.has_remaining ? <button type="button" className="primary return-action"
                      aria-label={'Return ' + reference} aria-pressed={source === String(row.id)}
                      onClick={() => setSource(String(row.id))}>Return</button> : '—',
                  ] };
                })} />
              {(page > 1 || data.hasNext) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
            </>}</Data>
            {source && <ReturnEditor key={source} sourceId={source} readiness={summary} admin={admin} lookups={lookups} onPosted={refresh} />}
        </div>
        <div role="tabpanel" id="return-panel-remnants" aria-labelledby="return-tab-remnants" hidden={workflow !== 'remnants'} className="stack">
          {visitedRemnants && <IssuedRemnantReturns admin={admin} lookups={lookups} onPosted={refresh} />}
        </div>
      </section>
      <section className="panel stack" aria-label="Material Return History">
        <h2>Material Return History</h2>
        <div className="filters return-filters">
          <label>Search return history<input type="search" value={historySearch} placeholder="Reference, product, SKU, or remnant ID" maxLength={120}
            onChange={event => { setHistorySearch(event.target.value); setHistoryPage(1); }} /></label>
          <label>Return Type<select aria-label="Return Type" value={historyType} onChange={event => { setHistoryType(event.target.value); setHistoryPage(1); }}>
            <option value="">All return types</option>
            {Object.entries(returnTypes).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
          </select></label>
        </div>
        <Data state={history}>{data => <>
          <ReturnHistory rows={data.returns} filtered={Boolean(historySearch || historyType)} />
          {(historyPage > 1 || data.hasNext) && <Pager page={historyPage} hasNext={data.hasNext} onChange={setHistoryPage} />}
        </>}</Data>
      </section>
    </div>
  </Page>;
}

function ReturnHistory({ rows, filtered }) {
  const [detail, setDetail] = useState(null);
  return <>
    <Table className="return-table return-history-table" label="Posted material returns" showEmptyHeader
      columns={['Reference No.', 'Original Issue Reference', 'Product', 'Return Type', 'Quantity', 'Processed By', 'Date Returned']}
      empty={filtered ? 'No material returns match these filters.' : 'No material returns have been posted.'}
      rows={rows.map(row => {
        const products = [...new Set(row.lines.map(line => [line.sku, line.name].filter(Boolean).join(' · ') || 'Material'))];
        const quantities = new Map();
        for (const line of row.lines) {
          if (line.stock_unit) quantities.set(line.stock_unit, (quantities.get(line.stock_unit) ?? 0n) + BigInt(line.quantity));
        }
        const displayed = [...quantities].map(([unit, quantity]) => ({ unit, quantity }));
        row.lines.forEach((line, index) => {
          if (!line.stock_unit) displayed.push({ key: 'unspecified-' + index, unit: 'unit unspecified', quantity: line.quantity });
        });
        const open = () => setDetail(row);
        return { key: row.id, onClick: open, cells: [
          <button type="button" className="return-reference" aria-label={'View details for ' + row.reference} onClick={open}>{row.reference}</button>,
          text(row.source_reference), <ul className="return-values">{products.map(product => <li key={product}>{product}</li>)}</ul>,
          <Badge>{returnTypes[row.return_type] || 'Other'}</Badge>,
          quantityList(displayed, 'quantity'),
          row.processed_by, displayDate(row.effective_at),
        ] };
      })} />
    {detail && <Confirm title={'Return Details · ' + detail.reference} message={'Original issue ' + text(detail.source_reference)}
      backLabel="Close" confirmLabel="Done" onClose={() => setDetail(null)} onConfirm={() => setDetail(null)}>
      <dl className="specs">
        <div><dt>Return Reason</dt><dd>{text(detail.purpose)}</dd></div>
        <div><dt>Remarks</dt><dd>{text(detail.remarks)}</dd></div>
      </dl>
      <Table label="Returned material" columns={['SKU', 'Product', 'Quantity', 'Storage Location', 'Disposition']}
        rows={detail.lines.map((line, index) => ({ key: index, cells: [line.sku, line.name, number(line.quantity) + ' ' + (line.stock_unit || ''),
          line.location, status(line.disposition)] }))} />
    </Confirm>}
  </>;
}

function Pieces({ line, reference, selected, onChange, disabled }) {
  const [page, setPage] = useState(1);
  const pageSize = 25;
  return <fieldset className="stack">
    <legend>{line.sku} · Issued pieces</legend>
    {line.pieces.slice((page - 1) * pageSize, page * pageSize).map(piece => {
      const spec = piece.specification || {};
      const dimensions = dimensionKeys.flatMap(key => spec[key] != null
        ? [dimensionLabel(spec.material_form, key) + ' ' + spec[key] + ' mm'] : []);
      return <div key={piece.id}>
        <label className="catalogue-checkbox"><input type="checkbox" disabled={disabled || piece.status !== 'issued'}
          checked={selected.includes(piece.id) && piece.status === 'issued'}
          onChange={event => onChange(event.target.checked ? [...selected, piece.id] : selected.filter(id => id !== piece.id))} />
          {reference} · Piece {piece.number} · {spec.sku || line.sku} · {spec.name || line.name} · {piece.status === 'issued'
            ? line.eligible ? 'Eligible' : 'Unavailable' : status(piece.status)}
        </label>
        <small>{[spec.material_grade, spec.material_form && status(spec.material_form), ...dimensions].filter(Boolean).join(' · ')}</small>
      </div>;
    })}
    {!line.pieces.length && <p>No individual issue records are available for this line.</p>}
    {(page > 1 || line.pieces.length > pageSize) && <Pager page={page} hasNext={line.pieces.length > page * pageSize} onChange={setPage} />}
  </fieldset>;
}

function ReturnEditor({ sourceId, readiness, admin, lookups, onPosted }) {
  const state = useData(sourcePath + '/' + sourceId);
  const [bulk, setBulk] = useState({});
  const [pieces, setPieces] = useState({});
  const [destination, setDestination] = useState('');
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [method, setMethod] = useState('full');
  const [pieceId, setPieceId] = useState('');
  const [pieceMeasurements, setPieceMeasurements] = useState({});
  const measurements = pieceMeasurements[pieceId] ?? blankMeasurements;
  const validation = useFieldValidation();
  const retry = useRef(null);
  const confirmation = useConfirmation();
  const locations = lookups.data?.locations.filter(location => location.active) || [];
  const canPost = admin && readiness.data?.canPost === true;
  const canCreate = canPost && readiness.data?.canCreateRemnant === true;

  function confirmReturn(body, dialog) {
    const signature = JSON.stringify(body);
    if (retry.current?.signature !== signature) retry.current = { signature, id: crypto.randomUUID() };
    confirmation.review({ title: 'Confirm Material Return', confirmLabel: 'Post Material Return', backLabel: 'Back to Edit', ...dialog }, async () => {
      const receipt = await api(sourcePath + '/' + sourceId, { method: 'POST', body: { ...body, requestId: retry.current.id } });
      setResult(receipt);
      setBulk({});
      setPieces({});
      setReason('');
      setRemarks('');
      setPieceId('');
      setMethod('full');
      setPieceMeasurements({});
      retry.current = null;
      state.retry();
      onPosted();
    });
  }

  function review(event, data) {
    event.preventDefault();
    setError('');
    validation.clear();
    if (!canPost) return;
    const location = locations.find(item => String(item.id) === destination);
    if (!location) return validation.invalid('destination', 'Select an active destination storage location.');
    const reasonError = textError(reason, 'Return reason', 500, true);
    if (reasonError) return validation.invalid('reason', reasonError);
    const remarksError = textError(remarks, 'Remarks', 500);
    if (remarksError) return validation.invalid('remarks', remarksError);
    const details = { destinationId: location.id, reason: reason.trim(), remarks: remarks.trim() };
    if (method === 'partial') {
      if (!canCreate) return;
      const line = data.lines.find(row => row.eligible && row.remaining && row.pieces.some(piece => piece.id === pieceId && piece.status === 'issued'));
      const piece = line?.pieces.find(item => item.id === pieceId);
      if (!piece) return setError('Select an eligible issued piece.');
      const dimensions = remnantForm(piece.specification)?.planar ? measurements : { length_mm: measurements.length_mm };
      let geometry;
      try { geometry = remnantGeometry(piece.specification, dimensions); }
      catch (failure) { return setError(failure.message); }
      return confirmReturn({ ...details, remnant: { sourceLineId: line.id, pieceId, dimensions } }, {
        message: 'Create an available remnant at ' + location.name + '. Full-sized stock will stay the same.',
        children: <><p>{data.source.reference || '#' + sourceId} · Piece {piece.number} · {piece.specification.sku || line.sku} · {details.reason}</p>
          <RecordedGeometry geometry={geometry} form={piece.specification.material_form} />
          {details.remarks && <p>{details.remarks}</p>}</>,
      });
    }
    const lines = [];
    const summary = new Map();
    const pickedPieces = new Set();
    const unusable = method === 'unusable';
    let pieceCount = 0;
    for (const line of data.lines) {
      const selected = pieces[line.id] ?? [];
      const count = bulk[line.id]?.trim() || '';
      if (!selected.length && !count) continue;
      for (const id of selected) {
        if (pickedPieces.has(id)) return setError('Select each issued piece only once.');
        pickedPieces.add(id);
      }
      if (!line.eligible || (line.tracked && selected.some(id => !line.pieces.some(piece => piece.id === id && piece.status === 'issued')))) {
        return setError('A selected line or piece is no longer eligible. Refresh and review the return.');
      }
      const quantity = line.tracked ? selected.length : Number(count);
      if (!line.tracked && !wholeNumber(count, 1, Math.min(line.remaining, 2147483647))) {
        return validation.invalid('quantity-' + line.id, 'Enter a positive whole quantity within the remaining allowance for ' + line.sku + '.');
      }
      if (line.tracked && quantity > line.remaining) return setError('Select only the remaining returnable pieces for ' + line.sku + '.');
      pieceCount += selected.length;
      const balance = data.balances.find(row => row.product_id === line.product_id && row.location_id === location.id) || emptyBalance;
      const item = summary.get(line.product_id) || { key: line.product_id, sku: line.sku, name: line.name, unit: line.stock_unit,
        before: balance.quantity, returned: 0 };
      item.returned += quantity;
      if (!unusable && (item.returned > 2147483647 || item.before + item.returned > 4294967295)) return setError('The return exceeds the supported stock limit for ' + line.sku + '.');
      summary.set(line.product_id, item);
      lines.push({ sourceLineId: line.id, ...(!unusable && { expectedQuantity: balance.quantity, expectedVersion: balance.version }),
        ...(line.tracked ? { pieceIds: selected } : { quantity }) });
    }
    if (!lines.length) return setError('Enter a return quantity or select eligible issued pieces.');
    if (pieceCount > 1000 || lines.length > 100) return setError('Return at most 1,000 pieces or 100 issue lines per posting.');
    const body = { ...details, lines, ...(unusable && { disposition: 'unusable' }) };
    confirmReturn(body, {
      message: unusable ? 'Record these issued materials as unusable. Full-sized stock quantities will stay the same.' :
        'Confirm the unused stock being restored to ' + location.name + '.',
      children: <>
        <p>Original Stock Out {data.source.reference || '#' + sourceId} · {body.reason}</p>
        <Table label="Return balance preview" columns={['SKU', 'Product Name', 'Stock Before', 'Quantity to Return', 'Stock After', 'Stock Unit']}
          rows={[...summary.values()].map(item => ({ key: item.key, cells: [item.sku, item.name, number(item.before),
            number(item.returned), number(item.before + (unusable ? 0 : item.returned)), item.unit] }))} />
        {body.remarks && <p>{body.remarks}</p>}
      </>,
    });
  }

  return <section className="return-editor stack" aria-label="Prepare Material Return">
    <div className="section-heading"><h2>Prepare Material Return</h2>
      <button type="button" onClick={() => { setError(''); state.retry(); }}>Refresh eligibility</button>
    </div>
    {!admin && <p>Only administrators can post material returns.</p>}
    {admin && readiness.data && !canPost && <Notice message="Material Return posting is awaiting database permissions." />}
    {lookups.error && <Data state={lookups} />}
    <Data state={state}>{data => <form className="stack" ref={validation.form} onChange={validation.clearField} onSubmit={event => review(event, data)}>
      <p>{data.source.reference || '#' + sourceId} · {displayDate(data.source.effective_at)} · {data.source.processed_by}
        {data.source.external_reference && ' · External Reference No. ' + data.source.external_reference}</p>
      <label>Return condition
        <select aria-label="Return condition" value={method} onChange={event => { setMethod(event.target.value); setError(''); }}>
          <option value="full">Full unused return</option>
          <option value="partial" disabled={!canCreate || !data.lines.some(line => line.tracked && line.eligible && line.remaining)}>Partial reusable return</option>
          <option value="unusable">Unusable return</option>
        </select>
      </label>
      {admin && canPost && !canCreate && readiness.data?.canCreateRemnant === false &&
        <Notice message="Partial returns are awaiting remnant creation permissions." />}
      {method === 'partial' ? <PartialPiece data={data} pieceId={pieceId} select={id => {
        setPieceId(id); setError('');
      }} measurements={measurements} setMeasurements={next => setPieceMeasurements(previous => ({ ...previous, [pieceId]: next }))} /> : <>
      <Table label="Issued stock and return allowances" columns={['SKU', 'Product Name', 'Stock Unit', 'Quantity Issued', 'Previously Returned', 'Remaining', 'Quantity to Return']}
        rows={data.lines.map(line => ({ key: line.id, cells: [line.sku, line.name, line.stock_unit, number(line.issued),
          number(line.returned), number(line.remaining), !line.eligible ? 'Unavailable' : line.tracked
            ? number(pieces[line.id]?.length ?? 0) + ' pieces selected'
            : <><input {...validation.input('quantity-' + line.id)} type="text" inputMode="numeric" aria-label={'Quantity to return for ' + line.sku + ' issue line ' + line.id}
              disabled={!canPost || !line.remaining} value={bulk[line.id] ?? ''}
              onChange={event => setBulk({ ...bulk, [line.id]: event.target.value })} />{validation.message('quantity-' + line.id)}</>,
        ] }))} />
      {data.lines.filter(line => line.tracked).map(line => <Pieces key={line.id} line={line} reference={data.source.reference || '#' + sourceId}
        selected={pieces[line.id] ?? []} disabled={!canPost || !line.eligible || !line.remaining}
        onChange={selection => setPieces({ ...pieces, [line.id]: selection })} />)}
      </>}
      <fieldset disabled={!canPost} className="form-grid">
        <legend>Return details</legend>
        <label>Destination storage location<select {...validation.input('destination')} aria-label="Destination storage location" required value={destination} onChange={event => setDestination(event.target.value)}>
          <option value="">Select location</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select>{validation.message('destination')}</label>
        <label>Return reason<input {...validation.input('reason')} aria-label="Return reason" required value={reason}
          onChange={event => setReason(event.target.value)} />{validation.message('reason')}</label>
        <label className="full">Remarks (optional)<textarea {...validation.input('remarks')} value={remarks}
          onChange={event => setRemarks(event.target.value)} />{validation.message('remarks')}</label>
      </fieldset>
      <Notice error={error} />
      <div className="actions"><button type="submit" className="primary" disabled={!canPost || (method === 'partial' && !canCreate) || confirmation.busy}>Review return</button></div>
    </form>}</Data>
    {confirmation.dialog}
    {result && <Confirm title="Material Return Posted" message={'Return ' + result.reference + ' was recorded.'}
      backLabel="Close" confirmLabel="Done" onClose={() => setResult(null)} onConfirm={() => setResult(null)}>
      {result.remnant && <p>Remnant {result.remnant} is available. <Link to={'/remnants?q=' + encodeURIComponent(result.remnant)}>View Remnant Inventory</Link></p>}
    </Confirm>}
  </section>;
}

function PartialPiece({ data, pieceId, select, measurements, setMeasurements }) {
  const options = data.lines.filter(line => line.eligible && line.remaining).flatMap(line =>
    line.pieces.filter(piece => piece.status === 'issued' && remnantForm(piece.specification)).map(piece => ({
      ...piece, lineId: line.id, sku: piece.specification.sku || line.sku,
    })));
  const piece = options.find(option => option.id === pieceId);
  const spec = piece?.specification;
  const form = remnantForm(spec);
  const editable = form?.planar ? ['length_mm', 'width_mm'] : ['length_mm'];
  return <>
    <label>Issued piece<select aria-label="Issued piece" required value={pieceId} onChange={event => select(event.target.value)}>
      <option value="">Select issued piece</option>
      {options.map(option => <option key={option.id} value={option.id}>{option.sku} · Issue line {option.lineId} · Piece {option.number}</option>)}
    </select></label>
    {form && <>
      <h3>Original material specifications</h3>
      <p>{form.name} · {spec.material_grade}</p>
      <RecordedGeometry geometry={{ shape: form.planar ? 'rectangle' : 'linear', dimensions: spec }} form={form.id} />
      <fieldset className="form-grid"><legend>Remaining dimensions</legend>
        {editable.map(key => <label key={key}>Remaining {dimensionLabel(form.id, key).toLowerCase()} (mm)
          <input required inputMode="decimal" value={measurements[key]}
            onChange={event => setMeasurements({ ...measurements, [key]: event.target.value })} />
        </label>)}
      </fieldset>
    </>}
  </>;
}
