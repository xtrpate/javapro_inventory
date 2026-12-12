import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Data, Notice, Page, movementNames, useConfirmation } from './ui.jsx';
import { calendarDate, textError, useFieldValidation, wholeNumber } from './form-validation.jsx';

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

function ProductPicker({ selected, onSelect, index, input, message }) {
  const [search, setSearch] = useState('');
  const results = useData('/products?' + new URLSearchParams({ q: search, active: true }));
  return <div className="product-picker">
    {selected ? <div className="selected-product">
      <span><strong>{selected.sku}</strong> {selected.name}</span><button type="button" onClick={() => onSelect(null)}>Change</button>
    </div> : <><label>Find product<input aria-label={'Find product on line ' + index} type="search" value={search}
      onChange={event => setSearch(event.target.value)} placeholder="Search SKU or name" maxLength="200" />
    </label><Notice error={results.error} />
      <label>Product<select {...input} aria-label={'Product on line ' + index} value="" required
        onChange={event => onSelect(results.data.products.find(item => item.id === Number(event.target.value)))}>
        <option value="">{results.data ? 'Select product' : 'Loading products…'}</option>
        {results.data?.products.map(item => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}
      </select>{message}</label>
    </>}
  </div>;
}

function Availability({ product, locationId, lineKey, snapshots }) {
  const state = useData('/products/' + product.id);
  useEffect(() => {
    snapshots.current.set(lineKey, { productId: product.id, data: state.data, error: state.error });
    return () => { snapshots.current.delete(lineKey); };
  }, [lineKey, product.id, snapshots, state.data, state.error]);
  const stock = recordedBalance(state.data, locationId);
  return <div className="availability" aria-live="polite">
    {state.error || (state.data
      ? 'Available: ' + (stock && stock.active !== 0 && stock.has_movement !== 0 ? stock.quantity : 0) +
        ' ' + (product.stock_unit || 'pieces')
      : 'Checking availability…')}
    {(state.error || state.data) && <button type="button" onClick={state.retry}>Refresh availability</button>}
  </div>;
}

function recordedBalance(snapshot, locationId) {
  return snapshot?.stock.find(row => String(row.id) === locationId);
}

export function Posting({ kind, initialProduct, title, action, onPosted }) {
  const lookups = useData('/lookups');
  const [lines, setLines] = useState(() => [newLine(initialProduct)]);
  const [form, setForm] = useState({ reference: '', reason: '', effectiveDate: '' });
  const [retry, setRetry] = useState(null);
  const [result, setResult] = useState('');
  const confirmation = useConfirmation();
  const validation = useFieldValidation();
  const snapshots = useRef(new Map());

  function update(key, data) {
    setLines(previous => previous.map(line => line.key === key ? { ...line, ...data } : line));
  }
  function review(event, locations) {
    event.preventDefault();
    setResult('');
    validation.clear();
    if (kind === 'opening' && !calendarDate(form.effectiveDate, '1000-01-01', cutoverCalendar.format(new Date()))) {
      return validation.invalid('effectiveDate', 'Enter a valid opening date on or before today.');
    }
    for (const [key, label, limit, required] of [['reference', 'Reference', 120, false], ['reason', 'Reason', 500, kind === 'out']]) {
      const error = textError(form[key], label, limit, required);
      if (error) return validation.invalid(key, error);
    }
    const pairs = new Set();
    for (const line of lines) {
      const quantityField = 'quantity-' + line.key;
      if (!line.product) return validation.invalid('product-' + line.key, 'Select a product.');
      if (line.product.active === 0 || line.product.active === false) return validation.invalid(quantityField, 'Select an active product.');
      if (!locations.some(location => String(location.id) === line.locationId && location.active)) {
        return validation.invalid('location-' + line.key, 'Select an active location.');
      }
      const minimum = kind === 'opening' ? 0 : 1;
      if (!wholeNumber(line.quantity, minimum, 2147483647)) {
        return validation.invalid(quantityField, 'Enter a whole number from ' + minimum + ' to 2,147,483,647.');
      }
      const pair = line.product.id + ':' + line.locationId;
      if (pairs.has(pair)) return validation.invalid(quantityField, 'Combine duplicate product and location lines.');
      pairs.add(pair);
      const snapshot = snapshots.current.get(line.key);
      if (snapshot?.productId === line.product.id && snapshot.data?.active === 0) {
        return validation.invalid(quantityField, 'Select an active product.');
      }
      if (kind === 'opening' || kind === 'out') {
        if (snapshot?.productId !== line.product.id || !snapshot.data) return validation.invalid(quantityField,
          snapshot?.error ? 'Refresh availability before reviewing this line.' : 'Wait for availability to finish loading.');
        const stock = recordedBalance(snapshot.data, line.locationId);
        if (kind === 'opening' && stock && (Number(stock.has_movement) === 1 || Number(stock.quantity) !== 0)) {
          return validation.invalid(quantityField, 'Opening Stock requires an uninitialized balance at this location.');
        }
        if (kind === 'out' && Number(line.quantity) > Number(stock?.quantity ?? 0)) {
          return validation.invalid(quantityField, 'The selected location does not have enough available stock.');
        }
      }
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
    <Data state={lookups}>{({ locations }) => locations.some(location => location.active) ? <form className="panel stack" ref={validation.form}
      noValidate onChange={validation.clearField} onSubmit={event => review(event, locations)}>
      <div className="form-grid">
        {kind === 'opening' && <label>Cutover date<input {...validation.input('effectiveDate')} type="date" required
          min="1000-01-01" max={cutoverCalendar.format(new Date())} value={form.effectiveDate}
          onChange={event => setForm({ ...form, effectiveDate: event.target.value })} />{validation.message('effectiveDate')}</label>}
        <label>Reference<input {...validation.input('reference')} value={form.reference}
          onChange={event => setForm({ ...form, reference: event.target.value })} />{validation.message('reference')}</label>
        <label className="full">Reason {kind !== 'out' && '(optional)'}<textarea {...validation.input('reason')} required={kind === 'out'}
          value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} />{validation.message('reason')}</label>
      </div>
      {lines.map((line, index) => <fieldset key={line.key} className="line">
        <legend>Line {index + 1}</legend>
        <ProductPicker index={index + 1} selected={line.product} onSelect={product => { validation.clear(); update(line.key, { product }); }}
          input={validation.input('product-' + line.key)} message={validation.message('product-' + line.key)} />
        <label>Location<select {...validation.input('location-' + line.key)} aria-label={'Location on line ' + (index + 1)} required value={line.locationId}
          onChange={event => update(line.key, { locationId: event.target.value })}>
          <option value="">Select location</option>
          {locations.filter(location => location.active).map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select>{validation.message('location-' + line.key)}</label>
        <label>Quantity{line.product?.stock_unit ? ' (' + line.product.stock_unit + ')' : ''}<input
          {...validation.input('quantity-' + line.key)} required inputMode="numeric" value={line.quantity}
          onChange={event => update(line.key, { quantity: event.target.value })} />{validation.message('quantity-' + line.key)}</label>
        {lines.length > 1 && <button className="remove-line" type="button" onClick={() => setLines(lines.filter(item => item.key !== line.key))}
          aria-label={'Remove line ' + (index + 1)}>Remove</button>}
        {line.product && line.locationId && <Availability product={line.product} locationId={line.locationId}
          lineKey={line.key} snapshots={snapshots} />}
      </fieldset>)}
      <div className="actions"><button type="button" disabled={lines.length >= 100}
        onClick={() => setLines([...lines, newLine()])}>Add line</button>
        <button className="primary" disabled={confirmation.busy}>Review posting</button></div>
      {confirmation.dialog}
    </form> : <p className="panel">A <Link to="/locations">location</Link> is required before posting stock.</p>}</Data>
  </Page>;
}
