import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { labelFor } from './catalogue.jsx';
import { AddProductButton, Badge, Data, Page, Pager, Table, number } from './ui.jsx';
import { Metric } from './Dashboard.jsx';
import './inventory.css';

const statuses = {
  in_stock: 'In Stock',
  low_stock: 'Low Stock',
  out_of_stock: 'Out of Stock',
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
  const { locations, default_location: defaultLocation } = product;
  if (!locations.length) return defaultLocation ? <>{defaultLocation} <small>(default)</small></> : 'Unassigned';
  if (locations.length === 1) return locations[0].name;
  return <details className="inventory-locations">
    <summary>{locations.length} locations</summary>
    <ul>{locations.map(location => <li key={location.id}>{location.name} · {number(location.quantity)}</li>)}</ul>
  </details>;
}

export function Inventory({ admin }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedPage = Number(params.get('page'));
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000 ? requestedPage : 1;
  const q = params.get('q') || '';
  const category = params.get('category') || '';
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
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: key === 'q' });
  }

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
      </section>
    </div>
  </Page>;
}
