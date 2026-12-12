import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, ProductLink, Table, number, recordChange, useConfirmation } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';
import { ProductTransactions } from './ProductTransactions.jsx';
import { CatalogueLayout, DirectoryFooter, useDirectoryParams } from './CatalogueDirectories.jsx';
import { wholeNumber } from './form-validation.jsx';

import { catalogueGeometryError, catalogueMaterialForm, dimensionKeys, dimensionLabel, productFields, productForms, productLimits,
  productUnits, sameDecimal } from '../../shared/product-validation.js';

const sizes = [['length_mm','Length'],['width_mm','Width'],['height_mm','Height'],['diameter_mm','Diameter'],['thickness_mm','Thickness']];
export const labelFor = value => value ? value.split(/[_ ]+/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : '—';

export function Catalogue({ admin, search }) {
  return search ? <SearchCatalogue admin={admin} search={search} /> : <ProductDirectory admin={admin} />;
}

const catalogueMetrics = [
  ['total', 'Total Products', 'All registered catalogue items'],
  ['active', 'Active Products', 'Products available for inventory operations'],
  ['inactive', 'Inactive Products', 'Products currently deactivated'],
  ['uncategorized', 'Uncategorized Products', 'Products requiring classification'],
];
const pageSizes = [10, 25, 50, 100];

function ProductDirectory({ admin }) {
  const location = useLocation();
  const { params, page, change, clear } = useDirectoryParams();
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const storage = params.get('location') || '';
  const status = params.get('status') || '';
  const sort = params.get('sort') === 'name' ? 'name' : 'sku';
  const requestedSize = Number(params.get('pageSize'));
  const pageSize = pageSizes.includes(requestedSize) ? requestedSize : 25;
  const back = location.pathname + location.search;
  const lookups = useData('/lookups');
  const summary = useData('/products/summary');
  const state = useData('/products?' + new URLSearchParams({ q, category, location: storage, status, sort, page, pageSize }));
  const filtered = Boolean(q.trim() || category || storage || status);
  const select = key => event => change(key, event.target.value);

  return <CatalogueLayout title="Product Master" metrics={catalogueMetrics} summary={summary}
    subtitle="Manage product information, categories, material specifications, and default storage locations."
    action={admin && <Link className="button primary directory-add" to="/products/new" state={{ back }}>
      <span aria-hidden="true">+</span>Add Product</Link>}>
    <section className="panel stack" aria-label="Product Directory">
      <h2>Product Directory</h2>
      <div className="directory-filters product-directory-filters">
        <label>Search Products<input type="search" value={q} maxLength={200} onChange={select('q')}
          placeholder="Search SKU, product name, material, or machinery" /></label>
        <label>Category<select aria-label="Category" value={category} onChange={select('category')}>
          <option value="">All categories</option>
          {lookups.data?.categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
        <label>Default Storage Location<select aria-label="Default Storage Location" value={storage} onChange={select('location')}>
          <option value="">All locations</option>
          {lookups.data?.locations.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
        <label>Product Status<select aria-label="Product Status" value={status} onChange={select('status')}>
          <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select></label>
        <label>Sort By<select aria-label="Sort By" value={sort} onChange={select('sort')}>
          <option value="sku">SKU</option><option value="name">Product name</option>
        </select></label>
        <button type="button" onClick={clear} disabled={!filtered && sort === 'sku' && pageSize === 25}>Clear Filters</button>
      </div>
      {lookups.error && <Data state={lookups} />}
      <Data state={state}>{data => <>
        <Table label="Product directory records" className="return-table directory-table product-directory-table" showEmptyHeader
          columns={['SKU', 'Product Name', 'Category', 'Default Storage Location', 'Material Form', 'Unit', 'Status', 'Actions']}
          empty={filtered ? 'No products match the selected filters.' : 'No products have been registered.'}
          rows={data.products.map(row => ({ key: row.id, cells: [
            <ProductLink id={row.id} back={back}>{row.sku}</ProductLink>, <strong>{row.name}</strong>,
            row.category || null, row.default_location || null, labelFor(row.material_form), labelFor(row.stock_unit),
            <Badge>{row.active ? 'Active' : 'Inactive'}</Badge>,
            <div className="actions directory-actions">
              <Link className="button return-action" to={'/products/' + row.id} state={{ back }}>View</Link>
              {admin && <Link className="button return-action" to={'/products/' + row.id + '/edit'} state={{ back }}>Edit</Link>}
            </div>,
          ] }))} />
        <DirectoryFooter page={page} pageSize={pageSize} total={data.total} shown={data.products.length} name="products"
          pageOptions={pageSizes} onPageSize={select('pageSize')} onPageChange={value => change('page', value)} />
      </>}</Data>
    </section>
  </CatalogueLayout>;
}

function SearchCatalogue({ admin, search }) {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const storage = params.get('location') || '';
  const status = params.get('status') || '';
  const sort = params.get('sort') === 'name' ? 'name' : 'sku';
  const lookups = useData('/lookups');
  const state = useData('/products?' + new URLSearchParams({ q, category, sort, page, active: true, location: storage }));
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
        <Table columns={['SKU','Product','Category', ...(consolidated ? ['Default storage location','Material form','Unit'] : ['Machinery']),
          ...(search ? ['Available Quantity'] : []), 'Status']} label="Products"
          rows={data.products.map(row => ({ key: row.id, cells: [
            <ProductLink id={row.id} back={location.pathname + location.search}>{row.sku}</ProductLink>,
            row.name, row.category, ...(consolidated ? [row.default_location, labelFor(row.material_form), labelFor(row.stock_unit)] : [row.machinery || null]),
            ...(search ? [row.available_quantity == null ? 'Not Initialized' : number(BigInt(row.available_quantity))] : []),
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
  const base = location.pathname.startsWith('/inventory/') ? '/inventory/products' : '/products';
  const back = location.state?.back || (base === '/products' ? base : '/inventory');
  const state = useData('/products/' + id);
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  function changeStatus(item) {
    const active = !item.active;
    setMessage('');
    confirmation.review({ ...recordChange('Product', Boolean(item.active), active), children: <p>{item.sku} · {item.name}</p> }, async () => {
      await api('/products/' + id + '/status', { method: 'PATCH', body: { active } });
      setMessage(active ? 'Product restored.' : 'Product archived.');
      state.retry();
    });
  }
  return <><Link className="back" to={back}>← Back to products</Link>
    <Notice message={message || location.state?.message} />
    <Data state={state}>{item => <Page title={item.name} detail={item.sku}
      action={admin && <div className="actions"><Link className="button primary" to={base + '/' + id + '/edit'} state={{ back }}>Edit product</Link>
        {item.stock_unit && <button type="button" onClick={() => changeStatus(item)}>{item.active ? 'Deactivate' : 'Activate'}</button>}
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
        <p>Available Quantity <strong>{number(item.stock.reduce((total, row) => total + BigInt(row.quantity), 0n))}</strong></p>
        <Table label="Product stock by location" columns={['Location',labelFor(item.stock_unit || 'pieces')]} rows={item.stock.map(row => ({
          key: row.id, cells: [row.location + (row.active === 0 ? ' (inactive)' : ''), row.has_movement === 0 ? 'Not Initialized' : row.quantity],
        }))} />
      </section>
    </Page>}</Data>{confirmation.dialog}
  </>;
}

export function ProductEditor() {
  const { id } = useParams();
  const location = useLocation();
  const base = location.pathname.startsWith('/inventory/') ? '/inventory/products' : '/products';
  const back = location.state?.back || (base === '/products' ? base : '/inventory');
  const lookups = useData('/lookups');
  return <Page title={id ? 'Edit product' : 'Add product'}>
    <Data state={lookups}>{options => id
      ? <LoadEditor id={id} options={options} back={back} base={base} />
      : <Editor options={options} back={back} base={base} />}</Data>
  </Page>;
}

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
    <label>Quantity<input ref={input} form={form} inputMode="numeric" value={value} required={enabled}
      readOnly={!enabled} placeholder={row?.stock_status === 'not_initialized' ? 'Not Initialized' : undefined}
      onChange={event => { event.target.setCustomValidity(''); setDraft(event.target.value); }} /></label>
    {row?.stock_status === 'not_initialized' && <small>Initialize stock through Stock In or Opening Stock.</small>}
    {enabled && draft != null && <button className="spaced" form={form} type="button" disabled={value === String(available)}
      onClick={review}>Review Quantity Change</button>}
  </div>;
}

function Editor({ item, options, back, base, quantityControl }) {
  const { categories, locations } = options;
  const availableCategories = categories.filter(row => row.active == null || row.active || row.id === item?.category_id);
  const availableLocations = locations.filter(row => row.active == null || row.active || row.id === item?.default_location_id);
  const [form, setForm] = useState(item?.material_form ?? '');
  const [tracking, setTracking] = useState(Boolean(item?.remnant_tracking_enabled));
  const [dimensions, setDimensions] = useState(() => Object.fromEntries(dimensionKeys.map(key => [key, item?.[key] ?? ''])));
  const [error, setError] = useState(null);
  const [dirty, setDirty] = useState(false);
  const config = catalogueMaterialForm(form);
  const canTrack = config?.id === form && form !== 'other';
  const dimensionFields = dimensionKeys.filter(key => config?.fields.includes(key) ||
    (dimensions[key] !== '' && !sameDecimal(dimensions[key], item?.[key])) ||
    (item?.[key] != null && form !== (item.material_form ?? '')));
  const editor = useRef(null);
  const errorId = useId();
  const navigate = useNavigate();
  const confirmation = useConfirmation();
  const receiptRequest = useRef(null);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const locationRequired = !item || item.default_location_id != null;
  const formRequired = !item || Boolean(item.material_form);
  const controls = (name, label, required = false) => ({
    name, 'aria-label': label, required, 'aria-invalid': error?.[0] === name || undefined,
    'aria-describedby': error?.[0] === name ? errorId : undefined,
  });
  const caption = (label, required) => <>{label}{required && <span className="required-mark" aria-hidden="true"> *</span>}</>;
  function invalid(name, message) {
    setError([name, message]);
    requestAnimationFrame(() => editor.current?.elements.namedItem(name)?.focus());
  }
  function review(event) {
    event.preventDefault();
    setError(null);
    const raw = Object.fromEntries(new FormData(event.currentTarget));
    const body = Object.fromEntries(Object.entries(raw).map(([key, value]) => [
      key, value === item?.[key === 'materialGrade' ? 'material_grade' : key] ? value : value.trim(),
    ]));
    if (item) body.active = body.active === 'true';
    body.remnantTracking = tracking;
    for (const key of Object.keys(productFields)) {
      const limit = productLimits[key];
      const value = body[key];
      const stored = item?.[key === 'materialGrade' ? 'material_grade' : key];
      if ((key === 'sku' || key === 'name') && !value) return invalid(key, 'Enter ' + productFields[key].toLowerCase() + '.');
      if (value.length > limit && value !== stored) return invalid(key, 'Use at most ' + limit + ' characters.');
    }
    if (!availableCategories.some(row => String(row.id) === body.categoryId)) return invalid('categoryId', 'Select a category.');
    const location = availableLocations.find(row => String(row.id) === body.locationId);
    if ((locationRequired || body.locationId) && !location) return invalid('locationId', 'Select a storage location.');
    if (!config && !(item && form === (item.material_form ?? ''))) return invalid('materialForm', 'Select a material form.');
    if (!productUnits.includes(body.stockUnit) && !(item && body.stockUnit === item.stock_unit)) return invalid('stockUnit', 'Select a unit.');
    const quantity = item || !body.quantity ? 0 : Number(body.quantity);
    if (!item && body.quantity && !wholeNumber(body.quantity, 0, 2147483647)) {
      return invalid('quantity', 'Enter a whole number from 0 to 2,147,483,647.');
    }
    const geometry = catalogueGeometryError(form, tracking, body.materialGrade,
      Object.fromEntries(dimensionKeys.map(key => [key, body[key] ?? item?.[key]])), item);
    if (geometry) return invalid(...geometry);
    if (!(item && sameDecimal(body.unitCost, item.unit_cost)) && !/^\d{1,12}(?:\.\d{1,2})?$/.test(body.unitCost)) {
      return invalid('unitCost', 'Enter a non-negative unit cost with up to two decimal places.');
    }
    if (body.reorderLevel && !wholeNumber(body.reorderLevel, 0, 4294967295)) {
      return invalid('reorderLevel', 'Enter a whole number from 0 to 4,294,967,295.');
    }
    if (quantity > 0) {
      const signature = JSON.stringify(body);
      if (receiptRequest.current?.signature !== signature) receiptRequest.current = { signature, id: crypto.randomUUID() };
      body.requestId = receiptRequest.current.id;
    }
    confirmation.review({
      ...(item ? recordChange('Product', Boolean(item.active), body.active) : {
        title: 'Add Product', confirmLabel: 'Add Product', message: 'Are you sure you want to add this product to the Product Master?',
      }),
      onFieldError: invalid,
      children: <><p>{body.sku} · {body.name}</p>
        {quantity > 0 && <p>Stock In · {number(quantity)} {body.stockUnit} · {location.name}</p>}
      </>,
    }, async () => {
      const result = await api('/products' + (item ? '/' + item.id : ''), { method: item ? 'PUT' : 'POST', body });
      const message = item ? 'Product changes saved.' : result.movement ? 'Product added. Stock In ' + result.movement.reference + ' recorded.' : 'Product added.';
      navigate(base + '/' + (item?.id || result.id), { state: { back, message } });
    });
  }
  if (!availableCategories.length) return <div className="panel">Create or activate a <Link to="/categories">category</Link> before adding products.</div>;
  const fieldError = name => error?.[0] === name && <small id={errorId} className="field-error" role="alert">{error[1]}</small>;
  const textField = (key, placeholder, value, required = false) => <label>
    {caption(productFields[key], required)}
    <input {...controls(key, productFields[key], required)} placeholder={placeholder} defaultValue={value ?? ''} />
    {fieldError(key)}
  </label>;
  return <form ref={editor} className="panel stack" noValidate onSubmit={review}
    onChange={event => {
      if (event.target.form === editor.current) setDirty(true);
      if (event.target.name === error?.[0] || event.target.name === 'materialForm') setError(null);
    }}>
    <div className="form-grid">
      {textField('sku', 'Enter SKU', item?.sku, true)}
      {textField('name', 'Enter product name', item?.name, true)}
      <label>{caption('Category', true)}<select {...controls('categoryId', 'Category', true)} defaultValue={item?.category_id || ''}><option value="">Select category</option>
        {availableCategories.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}</select>{fieldError('categoryId')}</label>
      <label>{caption('Default storage location', locationRequired)}<select {...controls('locationId', 'Default storage location', locationRequired)} defaultValue={item?.default_location_id ?? ''}>
        <option value="">Select location</option>{availableLocations.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}
      </select>{fieldError('locationId')}</label>
      <label>{caption('Material form', formRequired)}<select {...controls('materialForm', 'Material form', formRequired)} value={form} onChange={event => {
        setForm(event.target.value);
      }}><option value="">Select material form</option>{productForms.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        {item?.material_form && !productForms.some(row => row.id === item.material_form) &&
          <option value={item.material_form}>{labelFor(item.material_form)} (recorded)</option>}
      </select>{fieldError('materialForm')}</label>
      {textField('materialGrade', 'e.g. SS304, SS316, A36', item?.material_grade, tracking)}
      <label>{caption('Unit', true)}<select {...controls('stockUnit', 'Unit', true)} defaultValue={item?.stock_unit ?? ''}>
        <option value="">Select unit</option>{productUnits.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
        {item?.stock_unit && !productUnits.includes(item.stock_unit) && <option value={item.stock_unit}>{labelFor(item.stock_unit)}</option>}
      </select>{fieldError('stockUnit')}</label>
      {item ? quantityControl : <label>Quantity<input {...controls('quantity', 'Quantity')} inputMode="numeric" placeholder="Enter quantity" />{fieldError('quantity')}</label>}
      <label className="catalogue-checkbox full"><input type="checkbox" checked={tracking}
        disabled={!tracking && !canTrack} onChange={event => setTracking(event.target.checked)} />Remnant tracking supported</label>
      {textField('machinery', 'Enter machinery name or model', item?.machinery)}
      {dimensionFields.map(key => {
        const title = dimensionLabel(config?.id ?? form, key);
        const required = tracking && config?.fields.includes(key);
        const label = title + ' (mm)';
        return <label key={key}>{caption(label, required)}
          <input {...controls(key, label, required)} inputMode="decimal" placeholder={'Enter ' + title.toLowerCase()}
            value={dimensions[key]} onChange={event => setDimensions(previous => ({ ...previous, [key]: event.target.value }))} />{fieldError(key)}
        </label>;
      })}
      <label>{caption('Unit cost', !item || item.unit_cost != null)}<input {...controls('unitCost', 'Unit cost', !item || item.unit_cost != null)}
        inputMode="decimal" placeholder="Enter unit cost" defaultValue={item?.unit_cost ?? ''} />{fieldError('unitCost')}</label>
      <label>Reorder level<input {...controls('reorderLevel', 'Reorder level')} inputMode="numeric"
        placeholder="Enter reorder level" defaultValue={item?.reorder_level ?? ''} />{fieldError('reorderLevel')}</label>
      {item && <label>Status<select {...controls('active', 'Status')} defaultValue={String(Boolean(item.active))}><option value="true">Active</option><option value="false">Archived</option></select>{fieldError('active')}</label>}
      <label className="full">Description<textarea {...controls('description', 'Description')} placeholder="Enter product description"
        defaultValue={item?.description} />{fieldError('description')}</label>
    </div>
    <div className="actions"><Link className="button" to={item ? base + '/' + item.id : back} state={{ back }}>Cancel</Link>
      <button className="primary" disabled={confirmation.busy}>{item ? 'Save Product Changes' : 'Save product'}</button></div>
    {confirmation.dialog}
  </form>;
}
