import { useRef, useState } from 'react';
import { api } from './api.js';
import { Confirm, Data, Table, number } from './ui.jsx';
import { History } from './overview.jsx';

const actions = { in: 'Stock In', out: 'Stock Out', transfer: 'Transfer Location', adjustment: 'Adjust Stock' };
const reasons = ['Physical count surplus', 'Physical count shortage', 'Damaged stock', 'Lost stock',
  'Warehouse material disposal', 'Other inventory correction'];
const statuses = { in_stock: 'In Stock', low_stock: 'Low Stock', out_of_stock: 'Out of Stock', not_initialized: 'Not Initialized' };
const maxDelta = 2147483647;
const maxBalance = 4294967295;

export function ProductTransactions({ product, locations, stock, editor, setEditor }) {
  const [version, setVersion] = useState(0);
  const activeLocations = locations.filter(location => location.active);
  function refresh() {
    stock.retry();
    setVersion(value => value + 1);
  }
  return <section className="panel spaced" aria-label="Inventory Management">
    <div className="section-heading"><h2>Inventory Management</h2><button type="button" onClick={refresh}>Refresh balances</button></div>
    <Data state={stock}>{({ products }) => {
      const row = products[0];
      if (!row) return <p className="empty">Product unavailable.</p>;
      const byLocation = new Map(row.locations.map(location => [String(location.id), location]));
      const listed = locations.filter(location => location.active || byLocation.has(String(location.id)));
      return <>
        <dl className="specs">
          <div><dt>Total available quantity</dt><dd>{number(BigInt(row.available_quantity ?? 0))} {row.stock_unit}</dd></div>
          <div><dt>Reorder level</dt><dd>{row.reorder_level ?? '—'}</dd></div>
          <div><dt>Current stock status</dt><dd>{statuses[row.stock_status]}</dd></div>
        </dl>
        <div className="actions spaced">{Object.entries(actions).map(([kind, title]) =>
          <button key={kind} type="button" disabled={!row.active || !activeLocations.length ||
            (kind === 'adjustment' && row.stock_status === 'not_initialized')}
            onClick={() => setEditor({ kind, row })}>{title}</button>)}</div>
        <Table label="Storage location quantities" columns={['Storage Location', 'Recorded Quantity']}
          rows={listed.map(location => ({ key: location.id,
            cells: [location.name + (location.active ? '' : ' (inactive)'), number(byLocation.get(String(location.id))?.quantity ?? 0)] }))} />
      </>;
    }}</Data>
    <History productId={product.id} key={version} />
    {editor && <TransactionDialog {...editor} product={product} locations={activeLocations} close={() => setEditor(null)} onPosted={refresh} />}
  </section>;
}

function TransactionDialog({ kind, product, locations, row, requestedTotal, close, onPosted }) {
  const form = useRef(null);
  const inFlight = useRef(false);
  const previous = useRef(null);
  const revisingTotal = requestedTotal != null;
  const [locationId, setLocation] = useState(revisingTotal ? '' : String(locations.find(location => location.id === row.default_location_id)?.id ?? ''));
  const [destinationId, setDestination] = useState('');
  const [mode, setMode] = useState('count');
  const [review, setReview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sourceRow = row.locations.find(location => String(location.id) === locationId);
  const destinationRow = row.locations.find(location => String(location.id) === destinationId);
  const source = Number(sourceRow?.quantity ?? 0);
  const destination = Number(destinationRow?.quantity ?? 0);
  const expectedTotal = String(row.available_quantity ?? '0');
  const adjustment = kind === 'adjustment';
  const transfer = kind === 'transfer';
  const name = id => locations.find(location => String(location.id) === id)?.name;
  const showReview = () => {
    setError('');
    if (!form.current.reportValidity()) return;
    const fields = Object.fromEntries(new FormData(form.current));
    if (!revisingTotal && !/^-?\d+$/.test(fields.quantity)) return setError('Enter a whole number.');
    const amount = Number(fields.quantity ?? 0);
    const delta = revisingTotal ? Number(BigInt(requestedTotal) - BigInt(expectedTotal)) :
      adjustment ? mode === 'count' ? amount - source : amount : kind === 'in' ? amount : -amount;
    if (kind !== 'in' && !fields.reason.trim()) return setError('Enter a reason.');
    if (transfer && locationId === destinationId) return setError('Choose different source and destination locations.');
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > maxDelta) return setError('Enter a valid nonzero whole-number change.');
    if (adjustment && ((fields.adjustmentReason === reasons[0] && delta < 0) ||
      (reasons.slice(1, 5).includes(fields.adjustmentReason) && delta > 0))) return setError('The quantity change must match the selected adjustment reason.');
    if (source + delta < 0) return setError('The selected location does not have enough available stock.');
    if (source + delta > maxBalance || (transfer && destination + amount > maxBalance)) return setError('The resulting quantity exceeds the supported balance.');
    const body = { kind, locationId, reason: fields.reason, remarks: fields.remarks, expectedQuantity: source,
      expectedVersion: sourceRow?.version ?? '0',
      ...(adjustment ? { ...(revisingTotal ? { requestedTotal, expectedTotal } : mode === 'count' ? { countedQuantity: amount } : { delta }),
        adjustmentReason: fields.adjustmentReason } : { quantity: amount }),
      ...(transfer && { destinationId, expectedDestination: destination, expectedDestinationVersion: destinationRow?.version ?? '0' }) };
    const signature = JSON.stringify(body);
    if (previous.current?.signature !== signature) previous.current = { signature, id: crypto.randomUUID() };
    setReview({ body: { ...body, requestId: previous.current.id }, source, after: source + delta, destination, destinationAfter: destination + amount });
  };
  async function post() {
    if (inFlight.current) return;
    inFlight.current = true;
    setError('');
    setBusy(true);
    try {
      setResult(await api('/products/' + product.id + '/movements', { method: 'POST', body: review.body }));
      onPosted();
    } catch (failure) {
      setError(failure.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function back() {
    if (review && !result) { setReview(null); setError(''); }
    else close();
  }
  return <Confirm title={result ? actions[kind] + ' successful' : review ? 'Confirm ' + actions[kind] : actions[kind]}
    message={result ? 'Transaction ' + result.reference + ' is recorded.' : product.sku + ' · ' + product.name}
    backLabel={result ? 'Close' : review ? 'Back to Edit' : 'Cancel'} confirmLabel={result ? 'Done' : review ? 'Post transaction' : 'Review transaction'}
    busy={busy} error={error} onClose={back} onConfirm={result ? close : review ? post : showReview}>
    <form ref={form} hidden={!!review || !!result} onSubmit={event => { event.preventDefault(); showReview(); }}>
      <div className="form-grid">
        <label>{transfer ? 'Source storage location' : 'Storage location'}<select required value={locationId} onChange={event => setLocation(event.target.value)}>
          <option value="">Select location</option>{locations.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
        <p>Current quantity <strong>{number(source)}</strong> {product.stock_unit}</p>
        {transfer && <label>Destination storage location<select required value={destinationId} onChange={event => setDestination(event.target.value)}>
          <option value="">Select destination</option>{locations.filter(row => String(row.id) !== locationId).map(row =>
            <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>}
        {adjustment && <>
          <label>Adjustment reason<select name="adjustmentReason" required defaultValue=""><option value="">Select reason</option>
            {reasons.map(reason => <option key={reason}>{reason}</option>)}</select></label>
          {!revisingTotal && <label>Quantity method<select value={mode} onChange={event => setMode(event.target.value)}>
            <option value="count">Actual counted quantity</option><option value="delta">Signed adjustment quantity</option>
          </select></label>}
        </>}
        {!revisingTotal && <label>{adjustment ? mode === 'count' ? 'Actual counted quantity' : 'Adjustment quantity' : 'Quantity'}
          <input key={mode} name="quantity" required type="number" step="1" min={adjustment ? mode === 'count' ? 0 : -maxDelta : 1}
            max={adjustment && mode === 'count' ? maxBalance : maxDelta} /></label>}
        {revisingTotal && <>
          <p>Total available quantity <strong>{number(BigInt(expectedTotal))}</strong></p>
          <p>Adjustment quantity <strong>{number(BigInt(requestedTotal) - BigInt(expectedTotal))}</strong></p>
          <p>Resulting total quantity <strong>{number(BigInt(requestedTotal))}</strong></p>
        </>}
        <label className="full">Reason{kind === 'in' && ' (optional)'}<input name="reason" required={kind !== 'in'} maxLength={400} /></label>
        <label className="full">Remarks (optional)<textarea name="remarks" maxLength={500} /></label>
      </div>
    </form>
    {review && !result && revisingTotal && <p>Total quantity {number(BigInt(expectedTotal))} · Adjustment {number(review.after - review.source)} · Resulting total {number(BigInt(requestedTotal))}</p>}
    {review && !result && <Table label="Balance preview" columns={['Storage Location', 'Stock Before', 'Stock After']}
      rows={[{ key: locationId, cells: [name(locationId), number(review.source), number(review.after)] },
        ...(transfer ? [{ key: destinationId, cells: [name(destinationId), number(review.destination), number(review.destinationAfter)] }] : [])]} />}
  </Confirm>;
}
