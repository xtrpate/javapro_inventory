import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, ProductLink, Table } from './ui.jsx';

const sizes = [['length_mm','Length'],['width_mm','Width'],['height_mm','Height'],['diameter_mm','Diameter'],['thickness_mm','Thickness']];

export function Catalogue({ admin, search }) {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const sort = params.get('sort') === 'name' ? 'name' : 'sku';
  const lookups = useData('/lookups');
  const state = useData('/products?' + new URLSearchParams({ q, category, sort, page, active: Boolean(search) }));

  function filter(key, value) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: key !== 'page' });
  }

  return <Page title={search ? 'Product Search' : 'Product Master'} detail="Look up materials by SKU, name, category or machinery."
    action={admin && <Link className="button primary" to="/products/new">Add product</Link>}>
    <div className="panel">
      <div className="filters">
        <label>Search<input type="search" value={q} maxLength="200" onChange={event => filter('q', event.target.value)} placeholder="SKU, name or machinery" /></label>
        <label>Category<select value={category} onChange={event => filter('category', event.target.value)}>
          <option value="">All categories</option>
          {lookups.data?.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Sort by<select value={sort} onChange={event => filter('sort', event.target.value)}>
          <option value="sku">SKU</option><option value="name">Product name</option>
        </select></label>
      </div>
      <Notice error={lookups.error} />
      <Data state={state}>{data => <>
        <Table columns={['SKU','Product','Category','Machinery','Status']} label="Products"
          rows={data.products.map(row => ({ key: row.id, cells: [
            <ProductLink id={row.id} back={location.pathname + location.search}>{row.sku}</ProductLink>,
            row.name, row.category, row.machinery || null, <Badge>{row.active ? 'Active' : 'Archived'}</Badge>,
          ] }))} />
        {(data.total > 25 || page > 1) && <Pager page={page} hasNext={data.total > page * 25} onChange={value => filter('page', value)} />}
      </>}</Data>
    </div>
  </Page>;
}

export function Product({ admin }) {
  const { id } = useParams();
  const location = useLocation();
  const back = location.state?.back || '/products';
  const state = useData('/products/' + id);
  return <><Link className="back" to={back}>← Back to products</Link>
    <Data state={state}>{item => <Page title={item.name} detail={item.sku}
      action={admin && <Link className="button primary" to={'/products/' + id + '/edit'} state={{ back }}>Edit product</Link>}>
      <div className="split">
        <section className="panel"><h2>Overview</h2><dl className="specs">
          {[['Category', item.category], ['Status', item.active ? 'Active' : 'Archived'], ['Description', item.description],
            ['Machinery', item.machinery], ['Unit cost', item.unit_cost], ['Reorder level', item.reorder_level], ['Stock unit', 'Pieces']]
            .map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value === null || value === '' ? '—' : value}</dd></div>)}
        </dl></section>
        <section className="panel"><h2>Dimensions</h2><dl className="specs">
          {sizes.map(([key, title]) => <div key={key}><dt>{title}</dt><dd>{item[key] === null ? '—' : item[key] + ' mm'}</dd></div>)}
        </dl></section>
      </div>
      <section className="panel spaced"><h2>Stock by location</h2>
        <Table label="Product stock by location" columns={['Location','Pieces']} rows={item.stock.map(row => ({ key: row.location, cells: [row.location, row.quantity] }))} />
      </section>
    </Page>}</Data>
  </>;
}

export function ProductEditor() {
  const { id } = useParams();
  const back = useLocation().state?.back || '/products';
  const lookups = useData('/lookups');
  return <Page title={id ? 'Edit product' : 'Add product'}>
    <Data state={lookups}>{({ categories }) => id
      ? <LoadEditor id={id} categories={categories} back={back} />
      : <Editor categories={categories} back={back} />}</Data>
  </Page>;
}

function LoadEditor({ id, categories, back }) {
  const item = useData('/products/' + id);
  return <Data state={item}>{data => <Editor key={id} item={data} categories={categories} back={back} />}</Data>;
}

function Editor({ item, categories, back }) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    body.active = body.active === 'true';
    setBusy(true); setError('');
    try {
      const result = await api('/products' + (item ? '/' + item.id : ''), { method: item ? 'PUT' : 'POST', body });
      navigate('/products/' + (item?.id || result.id), { state: { back } });
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  if (!categories.length) return <div className="panel">Create a <Link to="/categories">category</Link> before adding products.</div>;
  return <form className="panel stack" onSubmit={save}>
    <div className="form-grid">
      <label>SKU<input required maxLength="80" name="sku" defaultValue={item?.sku} /></label>
      <label>Product name<input required maxLength="200" name="name" defaultValue={item?.name} /></label>
      <label>Category<select name="categoryId" required defaultValue={item?.category_id || ''}><option value="">Select category</option>
        {categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label>Machinery<input maxLength="250" name="machinery" defaultValue={item?.machinery} /></label>
      {sizes.map(([key, title]) => <label key={key}>{title} (mm)<input type="number" step="0.001" min="0" name={key} defaultValue={item?.[key] ?? ''} /></label>)}
      <label>Unit cost<input name="unitCost" type="number" step="0.0001" min="0" defaultValue={item?.unit_cost ?? ''} /></label>
      <label>Reorder level (pieces)<input name="reorderLevel" type="number" min="0" step="1" defaultValue={item?.reorder_level ?? ''} /></label>
      {item && <label>Status<select name="active" defaultValue={String(Boolean(item.active))}><option value="true">Active</option><option value="false">Archived</option></select></label>}
      <label className="full">Description<textarea name="description" maxLength="500" defaultValue={item?.description} /></label>
    </div>
    <Notice error={error} />
    <div className="actions"><Link className="button" to={item ? '/products/' + item.id : back} state={{ back }}>Cancel</Link>
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save product'}</button></div>
  </form>;
}
