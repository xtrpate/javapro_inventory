import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Page, movementNames } from './ui.jsx';

function newLine() {
  return { key: crypto.randomUUID(), product: null, locationId: '', quantity: '' };
}

function ProductPicker({ selected, onSelect, index }) {
  const [search, setSearch] = useState('');
  const results = useData('/products?' + new URLSearchParams({ q: search, active: true }));
  return <div className="product-picker">
    {selected ? <div className="selected-product">
      <span><strong>{selected.sku}</strong> {selected.name}</span><button type="button" onClick={() => onSelect(null)}>Change</button>
    </div> : <><label>Find product<input aria-label={'Find product on line ' + index} type="search" value={search}
      onChange={event => setSearch(event.target.value)} placeholder="Search SKU or name" maxLength="200" />
    </label><Notice error={results.error} />
      <label>Product<select aria-label={'Product on line ' + index} value="" required
        onChange={event => onSelect(results.data.products.find(item => item.id === Number(event.target.value)))}>
        <option value="">{results.data ? 'Select product' : 'Loading products…'}</option>
        {results.data?.products.map(item => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}
      </select></label>
    </>}
  </div>;
}

function Availability({ product, location }) {
  const state = useData('/products/' + product.id);
  return <div className="availability" aria-live="polite">
    {state.error || (state.data
      ? 'Available: ' + (state.data.stock.find(row => row.location === location)?.quantity ?? 0) + ' pieces'
      : 'Checking availability…')}
  </div>;
}

export function Posting({ kind }) {
  const lookups = useData('/lookups');
  const [lines, setLines] = useState(() => [newLine()]);
  const [form, setForm] = useState({ reference: '', reason: '', effectiveDate: '' });
  const [pending, setPending] = useState(null);
  const [retry, setRetry] = useState(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);

  function update(key, data) {
    setLines(previous => previous.map(line => line.key === key ? { ...line, ...data } : line));
  }
  function review(event) {
    event.preventDefault();
    setError(''); setResult('');
    const body = { kind, ...form, lines: lines.map(line => ({
      productId: line.product.id, locationId: Number(line.locationId), quantity: Number(line.quantity),
    })) };
    const signature = JSON.stringify(body);
    const requestId = retry?.signature === signature ? retry.requestId : crypto.randomUUID();
    setPending({ body: { ...body, requestId }, signature, requestId });
  }
  async function submit() {
    setBusy(true); setError(''); setRetry(pending);
    try {
      const response = await api('/movements', { method: 'POST', body: pending.body });
      setResult('Movement #' + response.id + ' posted.');
      setLines([newLine()]); setForm({ reference: '', reason: '', effectiveDate: '' });
      setPending(null); setRetry(null);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  const copy = {
    opening: 'Record a starting quantity at the cutover date for each product and location.',
    in: 'Receive materials into a location.',
    out: 'Issue materials from a location. The full posting is checked against available stock.',
  };
  return <Page title={movementNames[kind]} detail={copy[kind]}>
    <Notice message={result} />
    <Data state={lookups}>{({ locations }) => locations.length ? <form className="panel stack" onSubmit={review}>
      <div className="form-grid">
        {kind === 'opening' && <label>Cutover date<input type="date" required value={form.effectiveDate}
          onChange={event => setForm({ ...form, effectiveDate: event.target.value })} /></label>}
        <label>Reference<input maxLength="120" value={form.reference}
          onChange={event => setForm({ ...form, reference: event.target.value })} /></label>
        <label className="full">Reason {kind !== 'out' && '(optional)'}<textarea maxLength="500" required={kind === 'out'}
          value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} /></label>
      </div>
      {lines.map((line, index) => <fieldset key={line.key} className="line">
        <legend>Line {index + 1}</legend>
        <ProductPicker index={index + 1} selected={line.product} onSelect={product => update(line.key, { product })} />
        <label>Location<select aria-label={'Location on line ' + (index + 1)} required value={line.locationId}
          onChange={event => update(line.key, { locationId: event.target.value })}>
          <option value="">Select location</option>
          {locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select></label>
        <label>Quantity (pieces)<input required type="number" min="1" max="2147483647" step="1" value={line.quantity}
          onChange={event => update(line.key, { quantity: event.target.value })} /></label>
        {lines.length > 1 && <button className="remove-line" type="button" onClick={() => setLines(lines.filter(item => item.key !== line.key))}
          aria-label={'Remove line ' + (index + 1)}>Remove</button>}
        {line.product && line.locationId && <Availability product={line.product}
          location={locations.find(item => item.id === Number(line.locationId))?.name} />}
      </fieldset>)}
      <div className="actions"><button type="button" disabled={lines.length >= 100}
        onClick={() => setLines([...lines, newLine()])}>Add line</button>
        <button className="primary">Review posting</button></div>
      {pending && <Confirm title={'Post ' + movementNames[kind] + '?'} busy={busy} error={error}
        onClose={() => { setPending(null); setError(''); }} onConfirm={submit}>
        <p>{lines.length} {lines.length === 1 ? 'line' : 'lines'} · {lines.reduce((sum, line) => sum + Number(line.quantity), 0)} pieces</p>
        <ul className="review-lines">{lines.map(line => <li key={line.key}>{line.product.sku} · {locations.find(item => item.id === Number(line.locationId))?.name} · {line.quantity} pieces</li>)}</ul>
      </Confirm>}
    </form> : <p className="panel">A <Link to="/locations">location</Link> is required before posting stock.</p>}</Data>
  </Page>;
}
