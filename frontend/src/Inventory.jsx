import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { labelFor } from './catalogue.jsx';
import { Badge, Data, Page, Pager, ProductLink, Table, number } from './ui.jsx';

const statuses = {
  in_stock: 'In Stock',
  low_stock: 'Low Stock',
  out_of_stock: 'Out of Stock',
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
  const requestedPage = Number(params.get('page'));
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000 ? requestedPage : 1;
  const q = params.get('q') || '';
  const category = params.get('category') || '';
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
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: key === 'q' });
  }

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
              product.available_quantity === null ? '—' : number(BigInt(product.available_quantity)), product.reorder_level,
              <Badge>{statuses[product.stock_status]}</Badge>, <Badge>{product.active ? 'Active' : 'Inactive'}</Badge>,
              <div className="inventory-actions">
                <Link to={'/inventory/products/' + product.id} state={{ back }}>View Details</Link>
                {admin && <Link to={'/inventory/products/' + product.id + '/edit'} state={{ back }}>Edit</Link>}
                {product.active ? <Link to={'/stock-in?product=' + product.id} state={{ back }}>Add Stock</Link> : null}
              </div>,
            ] }))} />
          {(data.total > data.pageSize || page > 1) && <Pager page={page} hasNext={data.total > page * data.pageSize} onChange={value => change('page', value)} />}
        </>}</Data>
      </section>
    </div>
  </Page>;
}
