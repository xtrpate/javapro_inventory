# Main Inventory refinement code changes

The replacement blocks compare the source files as they existed at the start of this task with the delivered source. The baseline includes pre-existing working-tree changes.

The companion report and this appendix contain the accompanying documentation.

## File frontend/src/Inventory.jsx

**Replace this**

~~~~jsx
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { labelFor } from './catalogue.jsx';
import { Badge, Data, Page, Pager, ProductLink, Table, number } from './ui.jsx';

const statuses = {
~~~~

**With this**

~~~~jsx
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { labelFor } from './catalogue.jsx';
import { AddProductButton, Badge, Data, Page, Pager, Table, number } from './ui.jsx';
import { Metric } from './Dashboard.jsx';
import './inventory.css';

const statuses = {
~~~~

**Replace this**

~~~~jsx
  not_initialized: 'Not Initialized',
};
const cards = {
  registered: 'Total registered products',
  in_stock: 'In-stock products',
  low_stock: 'Low-stock products',
  out_of_stock: 'Out-of-stock products',
  not_initialized: 'Products without initialized stock',
};

function StorageLocations({ product }) {
~~~~

**With this**

~~~~jsx
  not_initialized: 'Not Initialized',
};
const cards = [
  ['registered', 'Total Products', 'Registered products'],
  ['in_stock', 'In Stock', 'Products with healthy stock', 'healthy'],
  ['low_stock', 'Low Stock', 'Products at reorder level', 'low'],
  ['out_of_stock', 'Out of Stock', 'Products with no stock', 'out'],
];
const filters = ['q', 'category', 'location', 'stockStatus', 'page'];

function StorageLocations({ product }) {
~~~~

**Replace this**

~~~~jsx
export function Inventory({ admin }) {
  const [params, setParams] = useSearchParams();
  const requestedPage = Number(params.get('page'));
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000 ? requestedPage : 1;
~~~~

**With this**

~~~~jsx
export function Inventory({ admin }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedPage = Number(params.get('page'));
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000 ? requestedPage : 1;
~~~~

**Replace this**

~~~~jsx
  const location = params.get('location') || '';
  const stockStatus = params.get('stockStatus') || '';
  const status = params.get('status') || '';
  const sort = params.get('sort') || 'sku';
  const back = '/inventory' + (params.size ? '?' + params : '');
  const lookups = useData('/lookups');
  const state = useData('/inventory?' + new URLSearchParams({ q, category, location, stockStatus, status, sort, page }));

  function change(key, value) {
    setParams(current => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
~~~~

**With this**

~~~~jsx
  const location = params.get('location') || '';
  const stockStatus = params.get('stockStatus') || '';
  const visibleParams = new URLSearchParams([...params].filter(([key]) => filters.includes(key)));
  const back = '/inventory' + (visibleParams.size ? '?' + visibleParams : '');
  const lookups = useData('/lookups');
  const state = useData('/inventory?' + new URLSearchParams({ q, category, location, stockStatus, page }));

  function change(key, value) {
    setParams(current => {
      const next = new URLSearchParams([...current].filter(([field]) => filters.includes(field)));
      if (value) next.set(key, value);
      else next.delete(key);
~~~~

**Replace this**

~~~~jsx

  return <Page title="Main Inventory" detail="Manage registered products and view available stock across storage locations."
    action={admin && <Link className="button primary" to="/inventory/products/new" state={{ back }}>Add Product</Link>}>
    <div className="stack">
      <Data state={state}>{data => <section className="metrics inventory-metrics" aria-label="Inventory summary">
        {Object.entries(cards).map(([key, label]) => <div key={key} className="metric">
          <span>{label}</span><strong>{number(data.summary[key])}</strong>
        </div>)}
      </section>}</Data>
      <section className="panel">
        <div className="filters">
          <label>Search<input type="search" value={q} maxLength={200} placeholder="SKU or product name" onChange={event => change('q', event.target.value)} /></label>
          <label>Category<select value={category} onChange={event => change('category', event.target.value)}>
            <option value="">All categories</option>
            {lookups.data?.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>Storage Location<select value={location} onChange={event => change('location', event.target.value)}>
            <option value="">All locations</option>
            {lookups.data?.locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>Stock Status<select value={stockStatus} onChange={event => change('stockStatus', event.target.value)}>
            <option value="">All stock statuses</option>
            {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>Product Status<select value={status} onChange={event => change('status', event.target.value)}>
            <option value="">All product statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </select></label>
          <label>Sort by<select value={sort} onChange={event => change('sort', event.target.value)}>
            <option value="sku">SKU</option><option value="name">Product Name</option><option value="quantity">Available Quantity (highest first)</option>
          </select></label>
        </div>
        {lookups.error && <Data state={lookups} />}
        <Data state={state}>{data => <>
          <Table label="Inventory products"
            empty={data.total ? 'This page has no products.' : data.summary.registered ? 'No products match the filters.' : 'No products are registered.'}
            columns={['SKU', 'Product Name', 'Category', 'Storage Location', 'Material Form', 'Unit',
              'Available Quantity', 'Reorder Level', 'Stock Status', 'Product Status', 'Actions']}
            rows={data.products.map(product => ({ key: product.id, cells: [
              <ProductLink id={product.id} back={back}>{product.sku}</ProductLink>,
              product.name, product.category, <StorageLocations product={product} />,
              labelFor(product.material_form), labelFor(product.stock_unit),
              number(BigInt(product.available_quantity ?? 0)), product.reorder_level,
              <Badge>{statuses[product.stock_status]}</Badge>, <Badge>{product.active ? 'Active' : 'Inactive'}</Badge>,
              <div className="inventory-actions">
                <Link to={'/inventory/products/' + product.id} state={{ back }}>View Details</Link>
                {admin && <Link to={'/inventory/products/' + product.id + '/edit'} state={{ back }}>Edit</Link>}
                {product.active ? <Link to={'/stock-in?product=' + product.id} state={{ back }}>Add Stock</Link> : null}
              </div>,
            ] }))} />
          {(data.total > data.pageSize || page > 1) && <Pager page={page} hasNext={data.total > page * data.pageSize} onChange={value => change('page', value)} />}
        </>}</Data>
~~~~

**With this**

~~~~jsx

  return <Page title="Main Inventory" detail="Manage registered products and view available stock across storage locations."
    action={admin && <AddProductButton back={back} />}>
    <div className="stack inventory-dashboard">
      <Data state={state}>{data => <section className="dashboard-kpis inventory-kpis" aria-label="Inventory summary">
        {cards.map(([key, title, description, tone]) => <Metric key={key} title={title} value={number(data.summary[key])} tone={tone}>
          {description}
        </Metric>)}
      </section>}</Data>
      <section className="panel">
        <div className="filters inventory-filters">
          <label>Search<input type="search" value={q} maxLength={200} placeholder="SKU or product name" onChange={event => change('q', event.target.value)} /></label>
          <label><span id="inventory-category-label">Category</span><select aria-labelledby="inventory-category-label" value={category} onChange={event => change('category', event.target.value)}>
            <option value="">All categories</option>
            {lookups.data?.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label><span id="inventory-location-label">Storage Location</span><select aria-labelledby="inventory-location-label" value={location} onChange={event => change('location', event.target.value)}>
            <option value="">All locations</option>
            {lookups.data?.locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label><span id="inventory-stock-status-label">Stock Status</span><select aria-labelledby="inventory-stock-status-label" value={stockStatus} onChange={event => change('stockStatus', event.target.value)}>
            <option value="">All stock statuses</option>
            {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
        </div>
        {lookups.error && <Data state={lookups} />}
        <Data state={state}>{data => <>
          <Table label="Inventory products" className="inventory-table"
            empty={data.total ? 'This page has no products.' : data.summary.registered ? 'No products match the filters.' : 'No products are registered.'}
            columns={['SKU', 'Product Name', 'Category', 'Storage Location', 'Material Form', 'Unit',
              'Available Quantity', 'Reorder Level', 'Stock Status', 'Product Status', 'Actions']}
            rows={data.products.map(product => {
              const target = '/inventory/products/' + product.id;
              return { key: product.id, onClick: () => navigate(target, { state: { back } }), cells: [
              product.sku, <Link className="inventory-product-link" to={target} state={{ back }}>{product.name}</Link>,
              product.category, <StorageLocations product={product} />,
              labelFor(product.material_form), labelFor(product.stock_unit),
              number(BigInt(product.available_quantity ?? 0)), product.reorder_level,
              <Badge>{statuses[product.stock_status]}</Badge>, <Badge>{product.active ? 'Active' : 'Inactive'}</Badge>,
              admin ? <Link className="button inventory-edit" to={target + '/edit'} state={{ back }}>Edit</Link> : null,
            ] }; })} />
          {(data.total > data.pageSize || page > 1) && <Pager page={page} hasNext={data.total > page * data.pageSize} onChange={value => change('page', value)} />}
        </>}</Data>
~~~~

## File frontend/src/Dashboard.jsx

**Replace this**

~~~~jsx
import { Link } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Page, Table, displayDate, movementNames } from './ui.jsx';
import './dashboard.css';

~~~~

**With this**

~~~~jsx
import { Link } from 'react-router-dom';
import { useData } from './api.js';
import { AddProductButton, Data, Page, Table, displayDate, movementNames } from './ui.jsx';
import './dashboard.css';

~~~~

**Replace this**

~~~~jsx
];

function Metric({ title, value, children, tone = '' }) {
  return <article className={'metric dashboard-metric ' + tone}>
    <h2>{title}</h2><div className="dashboard-value">{value}</div><div className="dashboard-description">{children}</div>
~~~~

**With this**

~~~~jsx
];

export function Metric({ title, value, children, tone = '' }) {
  return <article className={'metric dashboard-metric ' + tone}>
    <h2>{title}</h2><div className="dashboard-value">{value}</div><div className="dashboard-description">{children}</div>
~~~~

**Replace this**

~~~~jsx
}

export function Dashboard() {
  const summary = useData('/dashboard');
  return <Page title="Dashboard">
    <Data state={summary}>{data => <div className="stack inventory-dashboard">
      <section className="dashboard-kpis" aria-label="Inventory key metrics">
~~~~

**With this**

~~~~jsx
}

export function Dashboard({ admin }) {
  const summary = useData('/dashboard');
  return <Page title="Dashboard" action={admin && <AddProductButton back="/" />}>
    <Data state={summary}>{data => <div className="stack inventory-dashboard">
      <section className="dashboard-kpis" aria-label="Inventory key metrics">
~~~~

## File frontend/src/ui.jsx

**Replace this**

~~~~jsx
}

export function Table({ columns, rows, empty = 'No records found.', label }) {
  if (!rows.length) return <p className="empty">{empty}</p>;
  return <div className="table-wrap" tabIndex="0" role="region" aria-label={label || 'Table'}>
    <table><thead><tr>{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{rows.map(({ key, cells }) => <tr key={key}>{cells.map((cell, index) => <td key={index}>{cell ?? '—'}</td>)}</tr>)}</tbody>
    </table>
  </div>;
~~~~

**With this**

~~~~jsx
}

export function AddProductButton({ back }) {
  return <Link className="button primary" to="/inventory/products/new" state={{ back }}>Add Product</Link>;
}

export function Table({ columns, rows, empty = 'No records found.', label, className }) {
  if (!rows.length) return <p className="empty">{empty}</p>;
  return <div className={['table-wrap', className].filter(Boolean).join(' ')} tabIndex="0" role="region" aria-label={label || 'Table'}>
    <table><thead><tr>{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{rows.map(({ key, cells, onClick }) => <tr key={key} className={onClick ? 'clickable-row' : undefined}
        onClick={onClick && (event => {
          if (!event.defaultPrevented && !event.target.closest('a,button,details,input,select,textarea')) onClick();
        })}>{cells.map((cell, index) => <td key={index}>{cell ?? '—'}</td>)}</tr>)}</tbody>
    </table>
  </div>;
~~~~

## File frontend/src/App.jsx

**Replace this**

~~~~jsx
  return <Routes>
    <Route element={<Workspace user={user} account={<AuthenticatedAccount key={routeKey} user={user} onLogOut={logOut} />} />}>
      <Route index element={<Dashboard />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/products" element={<Catalogue admin={admin} />} />
~~~~

**With this**

~~~~jsx
  return <Routes>
    <Route element={<Workspace user={user} account={<AuthenticatedAccount key={routeKey} user={user} onLogOut={logOut} />} />}>
      <Route index element={<Dashboard admin={admin} />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/products" element={<Catalogue admin={admin} />} />
~~~~

## File frontend/src/catalogue.jsx

**Replace this**

~~~~jsx
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
~~~~

**With this**

~~~~jsx
import { useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
~~~~

**Replace this**

~~~~jsx
function LoadEditor({ id, options, back, base }) {
  const item = useData('/products/' + id);
  return <Data state={item}>{data => <>
    <Editor key={id} item={data} options={options} back={back} base={base} />
    <ProductTransactions key={'stock-' + id} product={data} locations={options.locations} />
  </>}</Data>;
}

function productFieldError(body, dimensionFields) {
  for (const [key, label] of dimensionFields) {
~~~~

**With this**

~~~~jsx
function LoadEditor({ id, options, back, base }) {
  const item = useData('/products/' + id);
  const stock = useData('/inventory?productId=' + id);
  const [editor, setEditor] = useState(null);
  const quantityForm = useId();
  const row = stock.data?.products[0];
  return <Data state={item}>{data => <>
    <form id={quantityForm} onSubmit={event => event.preventDefault()} />
    <Editor key={id} item={data} options={options} back={back} base={base}
      quantityControl={<EditQuantity key={row?.available_quantity ?? 'unavailable'} row={row} form={quantityForm}
        hasLocation={options.locations.some(location => location.active)}
        open={requestedTotal => setEditor({ kind: 'adjustment', row, requestedTotal })} />} />
    <ProductTransactions key={'stock-' + id} product={data} locations={options.locations} stock={stock} editor={editor} setEditor={setEditor} />
  </>}</Data>;
}

function EditQuantity({ row, form, hasLocation, open }) {
  const [draft, setDraft] = useState(null);
  const input = useRef(null);
  const available = row?.available_quantity;
  const enabled = available != null && row.active && hasLocation;
  const value = draft ?? String(available ?? '');
  function review() {
    const field = input.current;
    if (!field.reportValidity()) return;
    if (!/^\d{1,20}$/.test(value) || BigInt(value) > 18446744073709551615n) {
      field.setCustomValidity('Enter a non-negative whole number within the stock quantity range.');
      field.reportValidity();
      return;
    }
    if (BigInt(value) !== BigInt(available)) open(BigInt(value).toString());
  }
  return <div>
    <label>Quantity<input ref={input} form={form} type="number" value={value} min="0" step="1" required={enabled}
      readOnly={!enabled} placeholder={row?.stock_status === 'not_initialized' ? 'Not Initialized' : undefined}
      onChange={event => { event.target.setCustomValidity(''); setDraft(event.target.value); }} /></label>
    {row?.stock_status === 'not_initialized' && <small>Initialize stock through Stock In or Opening Stock.</small>}
    {enabled && draft != null && <button className="spaced" form={form} type="button" disabled={value === String(available)}
      onClick={review}>Review Quantity Change</button>}
  </div>;
}

function productFieldError(body, dimensionFields) {
  for (const [key, label] of dimensionFields) {
~~~~

**Replace this**

~~~~jsx
}

function Editor({ item, options, back, base }) {
  const { categories, locations, catalogue } = options;
  const availableCategories = categories.filter(row => row.active == null || row.active || row.id === item?.category_id);
~~~~

**With this**

~~~~jsx
}

function Editor({ item, options, back, base, quantityControl }) {
  const { categories, locations, catalogue } = options;
  const availableCategories = categories.filter(row => row.active == null || row.active || row.id === item?.category_id);
~~~~

**Replace this**

~~~~jsx
          <option value="">Select unit</option>{catalogue.units.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
        </select></label>
        {!item && <label>Quantity<input name="quantity" type="number" required min="0" max="2147483647" step="1" defaultValue="0" /></label>}
        <label className="catalogue-checkbox full"><input type="checkbox" checked={tracking}
          disabled={!form || form === 'other'} onChange={event => setTracking(event.target.checked)} />Remnant tracking supported</label>
~~~~

**With this**

~~~~jsx
          <option value="">Select unit</option>{catalogue.units.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
        </select></label>
        {item ? quantityControl : <label>Quantity<input name="quantity" type="number" required min="0" max="2147483647" step="1" defaultValue="0" /></label>}
        <label className="catalogue-checkbox full"><input type="checkbox" checked={tracking}
          disabled={!form || form === 'other'} onChange={event => setTracking(event.target.checked)} />Remnant tracking supported</label>
~~~~

**Replace this**

~~~~jsx
    </div>
    <div className="actions"><Link className="button" to={item ? base + '/' + item.id : back} state={{ back }}>Cancel</Link>
      <button className="primary" disabled={confirmation.busy}>Save product</button></div>
    {confirmation.dialog}
  </form>;
~~~~

**With this**

~~~~jsx
    </div>
    <div className="actions"><Link className="button" to={item ? base + '/' + item.id : back} state={{ back }}>Cancel</Link>
      <button className="primary" disabled={confirmation.busy}>{item ? 'Save Product Changes' : 'Save product'}</button></div>
    {confirmation.dialog}
  </form>;
~~~~

## File frontend/src/ProductTransactions.jsx

**Replace this**

~~~~jsx
import { useRef, useState } from 'react';
import { api, useData } from './api.js';
import { Confirm, Data, Table, number } from './ui.jsx';
import { History } from './overview.jsx';
~~~~

**With this**

~~~~jsx
import { useRef, useState } from 'react';
import { api } from './api.js';
import { Confirm, Data, Table, number } from './ui.jsx';
import { History } from './overview.jsx';
~~~~

**Replace this**

~~~~jsx
const maxBalance = 4294967295;

export function ProductTransactions({ product, locations }) {
  const stock = useData('/inventory?productId=' + product.id);
  const [editor, setEditor] = useState(null);
  const [version, setVersion] = useState(0);
  const activeLocations = locations.filter(location => location.active);
~~~~

**With this**

~~~~jsx
const maxBalance = 4294967295;

export function ProductTransactions({ product, locations, stock, editor, setEditor }) {
  const [version, setVersion] = useState(0);
  const activeLocations = locations.filter(location => location.active);
~~~~

**Replace this**

~~~~jsx
        </dl>
        <div className="actions spaced">{Object.entries(actions).map(([kind, title]) =>
          <button key={kind} type="button" disabled={!row.active || !activeLocations.length}
            onClick={() => setEditor({ kind, byLocation, defaultId: row.default_location_id })}>{title}</button>)}</div>
        <Table label="Storage location quantities" columns={['Storage Location', 'Recorded Quantity']}
          rows={listed.map(location => ({ key: location.id,
~~~~

**With this**

~~~~jsx
        </dl>
        <div className="actions spaced">{Object.entries(actions).map(([kind, title]) =>
          <button key={kind} type="button" disabled={!row.active || !activeLocations.length ||
            (kind === 'adjustment' && row.stock_status === 'not_initialized')}
            onClick={() => setEditor({ kind, row })}>{title}</button>)}</div>
        <Table label="Storage location quantities" columns={['Storage Location', 'Recorded Quantity']}
          rows={listed.map(location => ({ key: location.id,
~~~~

**Replace this**

~~~~jsx
}

function TransactionDialog({ kind, product, locations, byLocation, defaultId, close, onPosted }) {
  const form = useRef(null);
  const inFlight = useRef(false);
  const previous = useRef(null);
  const [locationId, setLocation] = useState(String(locations.find(row => row.id === defaultId)?.id ?? ''));
  const [destinationId, setDestination] = useState('');
  const [mode, setMode] = useState('count');
~~~~

**With this**

~~~~jsx
}

function TransactionDialog({ kind, product, locations, row, requestedTotal, close, onPosted }) {
  const form = useRef(null);
  const inFlight = useRef(false);
  const previous = useRef(null);
  const revisingTotal = requestedTotal != null;
  const [locationId, setLocation] = useState(revisingTotal ? '' : String(locations.find(location => location.id === row.default_location_id)?.id ?? ''));
  const [destinationId, setDestination] = useState('');
  const [mode, setMode] = useState('count');
~~~~

**Replace this**

~~~~jsx
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const source = Number(byLocation.get(locationId)?.quantity ?? 0);
  const destination = Number(byLocation.get(destinationId)?.quantity ?? 0);
  const adjustment = kind === 'adjustment';
  const transfer = kind === 'transfer';
~~~~

**With this**

~~~~jsx
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sourceRow = row.locations.find(location => String(location.id) === locationId);
  const destinationRow = row.locations.find(location => String(location.id) === destinationId);
  const source = Number(sourceRow?.quantity ?? 0);
  const destination = Number(destinationRow?.quantity ?? 0);
  const expectedTotal = String(row.available_quantity ?? '0');
  const adjustment = kind === 'adjustment';
  const transfer = kind === 'transfer';
~~~~

**Replace this**

~~~~jsx
    if (!form.current.reportValidity()) return;
    const fields = Object.fromEntries(new FormData(form.current));
    const amount = Number(fields.quantity);
    const delta = adjustment ? mode === 'count' ? amount - source : amount : kind === 'in' ? amount : -amount;
    if (kind !== 'in' && !fields.reason.trim()) return setError('Enter a reason.');
    if (transfer && locationId === destinationId) return setError('Choose different source and destination locations.');
~~~~

**With this**

~~~~jsx
    if (!form.current.reportValidity()) return;
    const fields = Object.fromEntries(new FormData(form.current));
    const amount = Number(fields.quantity ?? 0);
    const delta = revisingTotal ? Number(BigInt(requestedTotal) - BigInt(expectedTotal)) :
      adjustment ? mode === 'count' ? amount - source : amount : kind === 'in' ? amount : -amount;
    if (kind !== 'in' && !fields.reason.trim()) return setError('Enter a reason.');
    if (transfer && locationId === destinationId) return setError('Choose different source and destination locations.');
~~~~

**Replace this**

~~~~jsx
    if (source + delta > maxBalance || (transfer && destination + amount > maxBalance)) return setError('The resulting quantity exceeds the supported balance.');
    const body = { kind, locationId, reason: fields.reason, remarks: fields.remarks, expectedQuantity: source,
      expectedVersion: byLocation.get(locationId)?.version ?? '0',
      ...(adjustment ? { ...(mode === 'count' ? { countedQuantity: amount } : { delta }), adjustmentReason: fields.adjustmentReason } : { quantity: amount }),
      ...(transfer && { destinationId, expectedDestination: destination, expectedDestinationVersion: byLocation.get(destinationId)?.version ?? '0' }) };
    const signature = JSON.stringify(body);
    if (previous.current?.signature !== signature) previous.current = { signature, id: crypto.randomUUID() };
~~~~

**With this**

~~~~jsx
    if (source + delta > maxBalance || (transfer && destination + amount > maxBalance)) return setError('The resulting quantity exceeds the supported balance.');
    const body = { kind, locationId, reason: fields.reason, remarks: fields.remarks, expectedQuantity: source,
      expectedVersion: sourceRow?.version ?? '0',
      ...(adjustment ? { ...(revisingTotal ? { requestedTotal, expectedTotal } : mode === 'count' ? { countedQuantity: amount } : { delta }),
        adjustmentReason: fields.adjustmentReason } : { quantity: amount }),
      ...(transfer && { destinationId, expectedDestination: destination, expectedDestinationVersion: destinationRow?.version ?? '0' }) };
    const signature = JSON.stringify(body);
    if (previous.current?.signature !== signature) previous.current = { signature, id: crypto.randomUUID() };
~~~~

**Replace this**

~~~~jsx
          <label>Adjustment reason<select name="adjustmentReason" required defaultValue=""><option value="">Select reason</option>
            {reasons.map(reason => <option key={reason}>{reason}</option>)}</select></label>
          <label>Quantity method<select value={mode} onChange={event => setMode(event.target.value)}>
            <option value="count">Actual counted quantity</option><option value="delta">Signed adjustment quantity</option>
          </select></label>
        </>}
        <label>{adjustment ? mode === 'count' ? 'Actual counted quantity' : 'Adjustment quantity' : 'Quantity'}
          <input key={mode} name="quantity" required type="number" step="1" min={adjustment ? mode === 'count' ? 0 : -maxDelta : 1}
            max={adjustment && mode === 'count' ? maxBalance : maxDelta} /></label>
        <label className="full">Reason{kind === 'in' && ' (optional)'}<input name="reason" required={kind !== 'in'} maxLength={400} /></label>
        <label className="full">Remarks (optional)<textarea name="remarks" maxLength={500} /></label>
      </div>
    </form>
    {review && !result && <Table label="Balance preview" columns={['Storage Location', 'Stock Before', 'Stock After']}
      rows={[{ key: locationId, cells: [name(locationId), number(review.source), number(review.after)] },
~~~~

**With this**

~~~~jsx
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
~~~~

## File backend/src/movements.js

**Replace this**

~~~~js
    ]) };
  }
  if (body.countedQuantity != null && body.delta != null) throw new HttpError(400, 'Choose a physical count or an adjustment quantity.');
  const change = body.countedQuantity == null ? body.delta :
    integer(body.countedQuantity, 'Actual counted quantity', { min: 0, max: maxBalance }) - expectedQuantity;
  const delta = integer(change, 'Adjustment quantity', { min: -maxMovementQuantity, max: maxMovementQuantity });
  const index = adjustmentReasons.indexOf(body.adjustmentReason);
~~~~

**With this**

~~~~js
    ]) };
  }
  const totalAdjustment = body.requestedTotal != null || body.expectedTotal != null;
  if ([body.countedQuantity != null, body.delta != null, totalAdjustment].filter(Boolean).length !== 1) {
    throw new HttpError(400, 'Choose a physical count, an adjustment quantity, or a requested total.');
  }
  const expectedTotal = totalAdjustment ? balanceVersion(body.expectedTotal) : null;
  const change = totalAdjustment ? Number(BigInt(balanceVersion(body.requestedTotal)) - BigInt(expectedTotal)) :
    body.countedQuantity == null ? body.delta :
      integer(body.countedQuantity, 'Actual counted quantity', { min: 0, max: maxBalance }) - expectedQuantity;
  const delta = integer(change, 'Adjustment quantity', { min: -maxMovementQuantity, max: maxMovementQuantity });
  const index = adjustmentReasons.indexOf(body.adjustmentReason);
~~~~

**Replace this**

~~~~js
    throw new HttpError(400, 'Select a reason and a nonzero adjustment that matches it.');
  }
  return { ...common, reason: body.adjustmentReason + ' — ' + reason,
    lines: [{ productId, locationId, delta, expectedQuantity, expectedVersion }] };
}
~~~~

**With this**

~~~~js
    throw new HttpError(400, 'Select a reason and a nonzero adjustment that matches it.');
  }
  return { ...common, reason: body.adjustmentReason + ' — ' + reason, ...(totalAdjustment && { expectedTotal }),
    lines: [{ productId, locationId, delta, expectedQuantity, expectedVersion }] };
}
~~~~

**Replace this**

~~~~js
    (interactive ? " AND role='admin'" : '') + ' FOR SHARE', [actorId]);
  if (!actor) throw new HttpError(401, 'Your account is inactive. Sign in again.');
  const transactionCode = await allocateReference(connection, input.kind);
  const [result] = await connection.execute(
~~~~

**With this**

~~~~js
    (interactive ? " AND role='admin'" : '') + ' FOR SHARE', [actorId]);
  if (!actor) throw new HttpError(401, 'Your account is inactive. Sign in again.');
  // Serialize all stock writers for each product before checking a reviewed
  // total. Sorted product IDs retain a consistent lock order for multi-line posts.
  for (const productId of new Set(linesToApply.map(line => line.productId))) {
    const [[product]] = await connection.execute('SELECT id FROM products WHERE id=? FOR UPDATE', [productId]);
    if (!product) throw new HttpError(400, 'The selected product does not exist.');
  }
  const transactionCode = await allocateReference(connection, input.kind);
  const [result] = await connection.execute(
~~~~

**Replace this**

~~~~js
      effectiveDate && effectiveDate + ' 00:00:00', input.remarks || null],
  );
  const lines = [];
  let remainingTrackedUnits = maxTrackedUnitsPerMovement;
~~~~

**With this**

~~~~js
      effectiveDate && effectiveDate + ' 00:00:00', input.remarks || null],
  );
  // Check after inserting the unique request ID so a committed retry can
  // follow the normal replay path even though its reviewed balances changed.
  if (interactive && input.kind === 'adjustment') {
    const [balances] = await connection.execute(`SELECT b.quantity,b.has_movement,l.active FROM stock_balances b
      JOIN locations l ON l.id=b.location_id WHERE b.product_id=? FOR SHARE`, [linesToApply[0].productId]);
    const initialized = balances.filter(balance => balance.has_movement);
    if (!initialized.length) throw new HttpError(409, 'Initialize stock with Stock In or Opening Stock first.');
    const total = initialized.reduce((sum, balance) => balance.active ? sum + BigInt(balance.quantity) : sum, 0n);
    if (input.expectedTotal != null && total !== BigInt(input.expectedTotal)) {
      throw new HttpError(409, 'Total available stock changed. Refresh the balances and review the adjustment again.');
    }
  }
  const lines = [];
  let remainingTrackedUnits = maxTrackedUnitsPerMovement;
~~~~

## File backend/test/product-stock.mysql.test.js

**Replace this**

~~~~js
    assert.equal(fresh.status, 201);
    assert.equal((await get('/inventory?productId=' + created.id)).products[0].locations.find(row => row.id === newRack.insertId).quantity, 1);
    assert.equal(overview.totalValue, '891.0000');
    assert.equal(overview.categories[0].value, overview.totalValue);
~~~~

**With this**

~~~~js
    assert.equal(fresh.status, 201);
    assert.equal((await get('/inventory?productId=' + created.id)).products[0].locations.find(row => row.id === newRack.insertId).quantity, 1);
    const totalReview = { kind: 'adjustment', locationId: newRack.insertId, expectedQuantity: 1, expectedVersion: '1',
      expectedTotal: '6', requestedTotal: '9', adjustmentReason: 'Physical count surplus', reason: 'Correct total', requestId: randomUUID() };
    assert.equal((await send(endpoint, { ...totalReview, requestedTotal: '6' })).status, 400);
    assert.equal((await send(endpoint, { ...totalReview, requestedTotal: '0', adjustmentReason: 'Physical count shortage' })).status, 409);
    assert.equal((await send(endpoint, { kind: 'in', locationId: location.insertId, quantity: 1, requestId: randomUUID() })).status, 201);
    assert.equal((await send(endpoint, totalReview)).status, 409);
    const refreshed = { ...totalReview, expectedTotal: '7', requestedTotal: '10' };
    const added = await send(endpoint, refreshed);
    assert.equal(added.status, 201);
    const { id: adjustmentId } = await added.json();
    assert.equal((await send(endpoint, refreshed)).status, 200);
    const [adjustmentAudits] = await db.execute(`SELECT after_json FROM audit_events
      WHERE action='stock_movement.posted' AND entity_type='stock_movement' AND entity_id=?`, [adjustmentId]);
    assert.equal(adjustmentAudits.length, 1);
    assert.deepEqual(adjustmentAudits[0].after_json.lines.map(line => [line.stockBefore, line.stockAfter]), [[1, 4]]);
    const reduction = await send(endpoint, { ...totalReview, expectedTotal: '10', requestedTotal: '9', expectedQuantity: 4,
      expectedVersion: '2', adjustmentReason: 'Physical count shortage', requestId: randomUUID() });
    assert.equal(reduction.status, 201);
    const adjusted = (await get('/inventory?productId=' + created.id)).products[0];
    assert.equal(Number(adjusted.available_quantity), 9);
    assert.equal(adjusted.locations.find(row => row.id === newRack.insertId).quantity, 3);
    assert.equal(overview.totalValue, '891.0000');
    assert.equal(overview.categories[0].value, overview.totalValue);
~~~~

## File frontend/test/product-transactions.spec.js

**Replace this**

~~~~js
    const { pathname } = new URL(req.url());
    if (pathname === '/api/session') return route.fulfill({ json: { id: 1, name: 'Test Admin', role: 'admin' } });
    if (pathname === '/api/lookups') return route.fulfill({ json: { categories: [{ id: 1, name: 'Parts', active: 1 }], locations } });
    if (pathname === '/api/products/12' && req.method() === 'GET') return route.fulfill({ json: item });
    if (pathname === '/api/inventory') return route.fulfill({ json: { products: [{ ...item, stock_status: 'in_stock',
~~~~

**With this**

~~~~js
    const { pathname } = new URL(req.url());
    if (pathname === '/api/session') return route.fulfill({ json: { id: 1, name: 'Test Admin', role: 'admin' } });
    if (pathname === '/api/lookups') return route.fulfill({ json: { categories: [{ id: 1, name: 'Parts', active: 1 }], locations,
      catalogue: { forms: [{ id: 'other', fields: [] }], labels: {}, units: ['pieces'] } } });
    if (pathname === '/api/products/12' && req.method() === 'GET') return route.fulfill({ json: item });
    if (pathname === '/api/inventory') return route.fulfill({ json: { products: [{ ...item, stock_status: 'in_stock',
~~~~

**Replace this**

~~~~js
    if (pathname === '/api/products/12/movements') {
      writes++;
      if (req.postDataJSON().kind === 'adjustment') {
        expect(req.postDataJSON()).toMatchObject({ countedQuantity: 6, expectedQuantity: 4, expectedVersion: '4',
~~~~

**With this**

~~~~js
    if (pathname === '/api/products/12/movements') {
      writes++;
      if (req.postDataJSON().requestedTotal) {
        expect(req.postDataJSON()).toMatchObject({ requestedTotal: '13', expectedTotal: '11', locationId: '3',
          expectedQuantity: 5, expectedVersion: '2' });
        counts = [6, 7];
        versions = ['5', '3'];
        return route.fulfill({ status: 201, json: { id: '44', reference: 'ADJ-000044' } });
      }
      if (req.postDataJSON().kind === 'adjustment') {
        expect(req.postDataJSON()).toMatchObject({ countedQuantity: 6, expectedQuantity: 4, expectedVersion: '4',
~~~~

**Replace this**

~~~~js
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
  expect(writes).toBe(2);
});
~~~~

**With this**

~~~~js
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
  expect(writes).toBe(2);
  const quantity = page.getByLabel('Quantity', { exact: true });
  await expect(quantity).toHaveValue('11');
  await expect(page.getByRole('button', { name: 'Review Quantity Change' })).toHaveCount(0);
  await quantity.fill('13');
  await page.getByRole('button', { name: 'Review Quantity Change' }).click();
  await expect(modal.getByLabel('Storage location')).toHaveValue('');
  await modal.getByRole('button', { name: 'Cancel' }).click();
  expect(writes).toBe(2);
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
  await page.getByRole('button', { name: 'Review Quantity Change' }).click();
  await modal.getByLabel('Storage location').selectOption('3');
  await modal.getByLabel('Adjustment reason').selectOption('Physical count surplus');
  await modal.getByLabel('Reason', { exact: true }).fill('New total after count');
  await modal.getByRole('button', { name: 'Review transaction' }).click();
  await expect(modal.getByRole('row', { name: 'Rack B 5 7' })).toBeVisible();
  await modal.getByRole('button', { name: 'Post transaction' }).click();
  await expect(modal).toContainText('ADJ-000044');
  await modal.getByRole('button', { name: 'Done' }).click();
  await expect(quantity).toHaveValue('13');
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
});
~~~~

## File frontend/test/catalogue.spec.js

**Replace this**

~~~~js
  await page.getByRole('dialog', { name: 'Restore Product' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('link', { name: 'Edit product' }).click();
  await expect(quantity).toHaveCount(0);
  await page.getByLabel('Product name').fill('Updated plate');
  await saveProduct.click();
  await page.getByRole('dialog', { name: 'Confirm Changes' }).getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('heading', { name: 'Updated plate' })).toBeVisible();
  expect(changes).toHaveLength(2);

  await page.goto(new URL('/locations', origin).href);
~~~~

**With this**

~~~~js
  await page.getByRole('dialog', { name: 'Restore Product' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('link', { name: 'Edit product' }).click();
  await expect(quantity).toBeVisible();
  await page.getByLabel('Product name').fill('Updated plate');
  await page.getByRole('button', { name: 'Save Product Changes' }).click();
  await page.getByRole('dialog', { name: 'Confirm Changes' }).getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('heading', { name: 'Updated plate' })).toBeVisible();
  expect(changes).toHaveLength(2);
  expect(changes[1]).not.toHaveProperty('quantity');

  await page.goto(new URL('/locations', origin).href);
~~~~

## New file frontend/src/inventory.css

~~~~css
.inventory-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
@media (min-width: 1280px) {
  .inventory-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@container (min-width: 740px) {
  .inventory-filters { grid-template-columns: minmax(0, 1.35fr) repeat(3, minmax(0, 1fr)); }
}
.inventory-table :is(th, td):is(:nth-child(1), :nth-child(n+6)) { white-space: nowrap; }
.inventory-table td:nth-child(2) { min-width: 10rem; }
.inventory-table td:nth-child(3), .inventory-table td:nth-child(4) { min-width: 8rem; }
.inventory-table td { overflow-wrap: normal; word-break: normal; }
.inventory-table .clickable-row { cursor: pointer; }
.inventory-table .clickable-row:focus-within { background: #f0f4fa; }
.inventory-product-link { color: inherit; }
.inventory-edit { min-height: 34px; padding: .3rem .65rem; white-space: nowrap; }
~~~~

## New file frontend/test/inventory-refinement.spec.js

~~~~js
import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend with isolated browser responses.');

test('inventory cards, filters, row navigation and shared Add Product route', async ({ page }, testInfo) => {
  const row = { id: 20, sku: 'TEST-020', name: 'Inventory fixture', category: 'Parts', stock_unit: 'pieces',
    stock_status: 'not_initialized', active: 1, locations: [], stock: [] };
  const productRequests = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/session') return route.fulfill({ json: { name: 'Test Admin', role: 'admin' } });
    if (url.pathname === '/api/dashboard') return route.fulfill({ json: {
      products: 26, distribution: { healthy: 15, low: 6, out: 4, notInitialized: 1 },
      totalValue: '0', missingCosts: 0, averages: [], stockHealth: 60, availableRemnants: 0, returnedProducts: 0,
      categories: [], recentMovements: [],
    } });
    if (url.pathname === '/api/inventory') {
      productRequests.push(url.searchParams);
      return route.fulfill({ json: { products: [row], total: 26, pageSize: 25,
        summary: { registered: 26, in_stock: 15, low_stock: 6, out_of_stock: 4, not_initialized: 1 } } });
    }
    if (url.pathname === '/api/lookups') return route.fulfill({ json: {
      categories: [{ id: 1, name: 'Parts', active: 1 }], locations: [{ id: 2, name: 'Rack A', active: 1 }],
    } });
    if (url.pathname === '/api/products/20') return route.fulfill({ json: row });
    if (url.pathname === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    throw new Error('Unexpected API request ' + url.pathname);
  });
  await page.goto(new URL('/', origin).href);
  await expect(page.getByRole('region', { name: 'Inventory key metrics' }).getByRole('article')).toHaveCount(8);
  await expect(page.getByRole('group', { name: 'Stock status pie chart' }).locator('path')).toHaveCount(4);
  const cardClass = await page.getByRole('article').first().getAttribute('class');
  await page.getByRole('link', { name: 'Add Product', exact: true }).click();
  await expect(page).toHaveURL(/\/inventory\/products\/new$/);
  await page.goto(new URL('/inventory?sort=name&status=inactive', origin).href);
  const metrics = page.getByRole('region', { name: 'Inventory summary' });
  await expect(metrics.getByRole('heading')).toHaveText(['Total Products', 'In Stock', 'Low Stock', 'Out of Stock']);
  await expect(metrics.getByRole('article').first()).toHaveAttribute('class', cardClass);
  if (testInfo.project.name === 'desktop') {
    const cardTopPositions = await metrics.getByRole('article').evaluateAll(cards => cards.map(card => card.offsetTop));
    expect(new Set(cardTopPositions).size).toBe(1);
  }
  await expect(page.locator('.inventory-filters label')).toHaveCount(4);
  expect(productRequests.at(-1).has('sort')).toBe(false);
  expect(productRequests.at(-1).has('status')).toBe(false);
  await page.getByLabel('Category', { exact: true }).selectOption('1');
  await page.getByLabel('Storage Location', { exact: true }).selectOption('2');
  await page.getByLabel('Stock Status', { exact: true }).selectOption('not_initialized');
  await page.getByLabel('Search', { exact: true }).fill('TEST');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  expect(productRequests.at(-1).get('stockStatus')).toBe('not_initialized');
  expect(productRequests.at(-1).get('q')).toBe('TEST');
  expect(productRequests.at(-1).get('category')).toBe('1');
  expect(productRequests.at(-1).get('location')).toBe('2');
  const product = page.getByRole('row', { name: /TEST-020/ });
  await expect(product.getByText('TEST-020')).toHaveCSS('text-decoration-line', 'none');
  await expect(product.getByText('Pieces', { exact: true })).toHaveCSS('white-space', 'nowrap');
  await expect(product.getByRole('link', { name: 'Edit' })).toHaveCount(1);
  await product.getByText('TEST-020').click();
  await expect(page).toHaveURL(/\/inventory\/products\/20$/);
  await page.goBack();
  const details = product.getByRole('link', { name: row.name });
  await details.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/inventory\/products\/20$/);
  await page.goBack();
  await product.getByRole('link', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/inventory\/products\/20\/edit$/);
});
~~~~
