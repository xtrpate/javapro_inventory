import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Data, Notice, Page, movementNames, reportFieldError, useConfirmation } from './ui.jsx';

const cutoverCalendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short' });
const postingReview = {
  opening: { title: 'Confirm Opening Stock', confirmLabel: 'Post Opening Stock',
    message: 'Post these starting balances? Opening stock must be the first posting for each product and location.' },
  in: { title: 'Confirm Stock In', confirmLabel: 'Confirm Stock In',
    message: 'Post this Stock In transaction and increase the recorded quantities?' },
  out: { title: 'Confirm Stock Out', confirmLabel: 'Confirm Stock Out',
    message: 'Post this Stock Out transaction and decrease the recorded quantities?' },
};

function newLine(product = null) {
  return { key: crypto.randomUUID(), product, locationId: '', quantity: '' };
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
      ? 'Available: ' + (state.data.stock.find(row => row.location === location && row.active !== 0 && row.has_movement !== 0)?.quantity ?? 0) +
        ' ' + (product.stock_unit || 'pieces')
      : 'Checking availability…')}
  </div>;
}

export function Posting({ kind, initialProduct, title, action, onPosted }) {
  const lookups = useData('/lookups');
  const [lines, setLines] = useState(() => [newLine(initialProduct)]);
  const [form, setForm] = useState({ reference: '', reason: '', effectiveDate: '' });
  const [retry, setRetry] = useState(null);
  const [result, setResult] = useState('');
  const confirmation = useConfirmation();

  function update(key, data) {
    setLines(previous => previous.map(line => line.key === key ? { ...line, ...data } : line));
  }
  function review(event, locations) {
    event.preventDefault();
    setResult('');
    if (kind === 'out' && !form.reason.trim()) return reportFieldError(event.currentTarget, 'reason', 'Enter a reason for issuing stock.');
    const pairs = new Set();
    for (const line of lines) {
      if (!line.product) return;
      if (!/^\d+$/.test(line.quantity)) return reportFieldError(event.currentTarget, 'quantity-' + line.key, 'Enter a whole number.');
      const pair = line.product.id + ':' + line.locationId;
      if (pairs.has(pair)) return reportFieldError(event.currentTarget, 'quantity-' + line.key, 'Combine duplicate product and location lines.');
      pairs.add(pair);
    }
    const body = { kind, ...form, lines: lines.map(line => ({
      productId: line.product.id, locationId: Number(line.locationId), quantity: Number(line.quantity),
    })) };
    const signature = JSON.stringify(body);
    const requestId = retry?.signature === signature ? retry.requestId : crypto.randomUUID();
    confirmation.review({ ...postingReview[kind], backLabel: 'Back to Edit', children: <>
      {body.reference && <p>Reference No. {body.reference}</p>}
      <ul className="review-lines">{lines.map(line => <li key={line.key}>{line.product.sku} · {line.product.name} · {
        locations.find(location => location.id === Number(line.locationId))?.name} · {line.quantity} {line.product.stock_unit || 'pieces'}</li>)}</ul>
    </> }, async () => {
      setRetry({ signature, requestId });
      const response = await api('/movements', { method: 'POST', body: { ...body, requestId } });
      setResult('Movement ' + (response.reference || '#' + response.id) + ' posted.');
      setLines([newLine(initialProduct)]); setForm({ reference: '', reason: '', effectiveDate: '' });
      setRetry(null);
      onPosted?.();
    });
  }
  const copy = {
    opening: 'Record a starting quantity at the cutover date for each product and location.',
    in: 'Receive materials into a location.',
    out: 'Issue materials from a location. The full posting is checked against available stock.',
  };
  return <Page title={title || movementNames[kind]} detail={copy[kind]} action={action}>
    <Notice message={result} />
    <Data state={lookups}>{({ locations }) => locations.length ? <form className="panel stack" onSubmit={event => review(event, locations)}>
      <div className="form-grid">
        {kind === 'opening' && <label>Cutover date<input type="date" required max={cutoverCalendar.format(new Date())} value={form.effectiveDate}
          onChange={event => setForm({ ...form, effectiveDate: event.target.value })} /></label>}
        <label>Reference<input maxLength="120" value={form.reference}
          onChange={event => setForm({ ...form, reference: event.target.value })} /></label>
        <label className="full">Reason {kind !== 'out' && '(optional)'}<textarea name="reason" maxLength="500" required={kind === 'out'}
          value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} /></label>
      </div>
      {lines.map((line, index) => <fieldset key={line.key} className="line">
        <legend>Line {index + 1}</legend>
        <ProductPicker index={index + 1} selected={line.product} onSelect={product => update(line.key, { product })} />
        <label>Location<select aria-label={'Location on line ' + (index + 1)} required value={line.locationId}
          onChange={event => update(line.key, { locationId: event.target.value })}>
          <option value="">Select location</option>
          {locations.filter(location => location.active).map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select></label>
        <label>Quantity{line.product?.stock_unit ? ' (' + line.product.stock_unit + ')' : ''}<input name={'quantity-' + line.key} required type="number" min={kind === 'opening' ? 0 : 1} max="2147483647" step="1" value={line.quantity}
          onChange={event => update(line.key, { quantity: event.target.value })} /></label>
        {lines.length > 1 && <button className="remove-line" type="button" onClick={() => setLines(lines.filter(item => item.key !== line.key))}
          aria-label={'Remove line ' + (index + 1)}>Remove</button>}
        {line.product && line.locationId && <Availability product={line.product}
          location={locations.find(item => item.id === Number(line.locationId))?.name} />}
      </fieldset>)}
      <div className="actions"><button type="button" disabled={lines.length >= 100}
        onClick={() => setLines([...lines, newLine()])}>Add line</button>
        <button className="primary" disabled={confirmation.busy}>Review posting</button></div>
      {confirmation.dialog}
    </form> : <p className="panel">A <Link to="/locations">location</Link> is required before posting stock.</p>}</Data>
  </Page>;
}
