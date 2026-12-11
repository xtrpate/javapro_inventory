import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Pager, ProductLink, Table } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';

const sizes = [['length_mm','Length'],['width_mm','Width'],['height_mm','Height'],['diameter_mm','Diameter'],['thickness_mm','Thickness']];
const labelFor = value => value ? value.split(/[_ ]+/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : '—';

export function Catalogue({ admin, search }) {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const storage = params.get('location') || '';
  const status = params.get('status') || '';
  const sort = params.get('sort') === 'name' ? 'name' : 'sku';
  const lookups = useData('/lookups');
  const state = useData('/products?' + new URLSearchParams({ q, category, sort, page, active: Boolean(search), location: storage, status }));
  const consolidated = Boolean(lookups.data?.catalogue);

  function filter(key, value) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: key !== 'page' });
  }

  return <Page title={search ? 'Product Search' : 'Product Master'} detail={consolidated ? 'Find products by SKU, name, category, material or dimensions.' : 'Look up materials by SKU, name, category or machinery.'}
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
        {consolidated && <label>Default storage location<select value={storage} onChange={event => filter('location', event.target.value)}>
          <option value="">All locations</option>{lookups.data.locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        {consolidated && !search && <label>Product status<select value={status} onChange={event => filter('status', event.target.value)}>
          <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select></label>}
      </div>
      <Notice error={lookups.error} />
      <Data state={state}>{data => <>
        <Table columns={['SKU','Product','Category', ...(consolidated ? ['Default storage location','Material form','Unit'] : ['Machinery']), 'Status']} label="Products"
          rows={data.products.map(row => ({ key: row.id, cells: [
            <ProductLink id={row.id} back={location.pathname + location.search}>{row.sku}</ProductLink>,
            row.name, row.category, ...(consolidated ? [row.default_location, labelFor(row.material_form), labelFor(row.stock_unit)] : [row.machinery || null]),
            <Badge>{row.active ? 'Active' : consolidated ? 'Inactive' : 'Archived'}</Badge>,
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
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function changeStatus(active) {
    setBusy(true);
    setError('');
    try {
      await api('/products/' + id + '/status', { method: 'PATCH', body: { active } });
      setConfirm(false);
      state.retry();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <><Link className="back" to={back}>← Back to products</Link>
    <Data state={state}>{item => <Page title={item.name} detail={item.sku}
      action={admin && <div className="actions"><Link className="button primary" to={'/products/' + id + '/edit'} state={{ back }}>Edit product</Link>
        {item.stock_unit && <button type="button" onClick={() => { setError(''); setConfirm(true); }}>{item.active ? 'Deactivate' : 'Activate'}</button>}
      </div>}>
      <div className="split">
        <section className="panel"><h2>Overview</h2><dl className="specs">
          {[['Category', item.category], ['Status', item.active ? 'Active' : 'Archived'], ['Description', item.description],
            ['Machinery', item.machinery], ['Unit cost', item.unit_cost], ['Reorder level', item.reorder_level], ['Unit', labelFor(item.stock_unit || 'pieces')],
            ...(item.stock_unit ? [['Default storage location', item.default_location], ['Material form', labelFor(item.material_form)],
              ['Material grade', item.material_grade], ['Remnant tracking', item.remnant_tracking_enabled ? 'Enabled' : 'Disabled']] : [])]
            .map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value === null || value === '' ? '—' : value}</dd></div>)}
        </dl></section>
        <section className="panel"><h2>Dimensions</h2><dl className="specs">
          {[...sizes, ...(item.stock_unit ? [['wall_thickness_mm','Wall thickness'], ['second_leg_mm','Second leg']] : [])].map(([key, title]) =>
            <div key={key}><dt>{title}</dt><dd>{item[key] == null ? '—' : item[key] + ' mm'}</dd></div>)}
        </dl>{item.material_form && <MaterialPreview length={item.length_mm} width={item.width_mm} planar={['sheet','plate'].includes(item.material_form)} />}</section>
      </div>
      <section className="panel spaced"><h2>Stock by location</h2>
        <Table label="Product stock by location" columns={['Location',labelFor(item.stock_unit || 'pieces')]} rows={item.stock.map(row => ({ key: row.id ?? row.location, cells: [row.location, row.quantity] }))} />
      </section>
      {confirm && <Confirm title={(item.active ? 'Deactivate ' : 'Activate ') + item.name + '?'} busy={busy} error={error}
        onClose={() => setConfirm(false)} onConfirm={() => changeStatus(!item.active)}><p>Only the catalogue status will change.</p></Confirm>}
    </Page>}</Data>
  </>;
}

export function ProductEditor() {
  const { id } = useParams();
  const back = useLocation().state?.back || '/products';
  const lookups = useData('/lookups');
  return <Page title={id ? 'Edit product' : 'Add product'}>
    <Data state={lookups}>{options => id
      ? <LoadEditor id={id} options={options} back={back} />
      : <Editor options={options} back={back} />}</Data>
  </Page>;
}

function LoadEditor({ id, options, back }) {
  const item = useData('/products/' + id);
  return <Data state={item}>{data => <Editor key={id} item={data} options={options} back={back} />}</Data>;
}

function Editor({ item, options, back }) {
  const { categories, locations, catalogue } = options;
  const availableCategories = categories.filter(row => row.active == null || row.active || row.id === item?.category_id);
  const availableLocations = locations.filter(row => row.active == null || row.active || row.id === item?.default_location_id);
  const [form, setForm] = useState(item?.material_form ?? '');
  const [tracking, setTracking] = useState(Boolean(item?.remnant_tracking_enabled));
  const config = catalogue?.forms.find(option => option.id === (form || 'other'));
  const dimensionFields = config ? config.fields.map(key => [key, catalogue.labels[key]]) : sizes;
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    body.active = body.active === 'true';
    if (catalogue) body.remnantTracking = tracking;
    setBusy(true); setError('');
    try {
      const result = await api('/products' + (item ? '/' + item.id : ''), { method: item ? 'PUT' : 'POST', body });
      navigate('/products/' + (item?.id || result.id), { state: { back } });
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  if (!availableCategories.length) return <div className="panel">Create or activate a <Link to="/categories">category</Link> before adding products.</div>;
  return <form className="panel stack" onSubmit={save}>
    <div className="form-grid">
      <label>SKU<input required maxLength="80" name="sku" defaultValue={item?.sku} /></label>
      <label>Product name<input required maxLength="200" name="name" defaultValue={item?.name} /></label>
      <label>Category<select aria-label="Category" name="categoryId" required defaultValue={item?.category_id || ''}><option value="">Select category</option>
        {availableCategories.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}</select></label>
      {catalogue && <>
        <label>Default storage location<select aria-label="Default storage location" name="locationId" defaultValue={item?.default_location_id ?? ''}>
          <option value="">Select location</option>{availableLocations.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}
        </select></label>
        <label>Material form<select aria-label="Material form" name="materialForm" value={form} onChange={event => {
          setForm(event.target.value);
          if (!event.target.value || event.target.value === 'other') setTracking(false);
        }}><option value="">Select form</option>{catalogue.forms.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Material grade<input name="materialGrade" maxLength="120" required={tracking} defaultValue={item?.material_grade ?? ''} /></label>
        <label>Unit<select aria-label="Unit" name="stockUnit" required defaultValue={item?.stock_unit ?? ''}>
          <option value="">Select unit</option>{catalogue.units.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
        </select></label>
        <label className="catalogue-checkbox full"><input type="checkbox" checked={tracking}
          disabled={!form || form === 'other'} onChange={event => setTracking(event.target.checked)} />Remnant tracking supported</label>
      </>}
      <label>Machinery<input maxLength="250" name="machinery" defaultValue={item?.machinery} /></label>
      {dimensionFields.map(([key, title]) => <label key={key}>{title} (mm)<input type="number" step="0.001" min={catalogue ? '0.001' : '0'}
        required={tracking} name={key} defaultValue={item?.[key] ?? ''} /></label>)}
      <label>Unit cost<input name="unitCost" type="number" step="0.0001" min="0" defaultValue={item?.unit_cost ?? ''} /></label>
      <label>Reorder level<input name="reorderLevel" type="number" min="0" step="1" defaultValue={item?.reorder_level ?? ''} /></label>
      {item && <label>Status<select name="active" defaultValue={String(Boolean(item.active))}><option value="true">Active</option><option value="false">Archived</option></select></label>}
      <label className="full">Description<textarea name="description" maxLength="500" defaultValue={item?.description} /></label>
    </div>
    <Notice error={error} />
    <div className="actions"><Link className="button" to={item ? '/products/' + item.id : back} state={{ back }}>Cancel</Link>
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save product'}</button></div>
  </form>;
}
