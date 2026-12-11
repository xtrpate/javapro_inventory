import { useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Badge, Confirm, Notice, Page, ProductLink, number } from '../ui.jsx';
import { ActiveBadge, DemoTable, Editor, Metrics, Modal, Search, Selection, Specs, StatusFilter, hasStatus, useDemo } from './components.jsx';
import {
  dimensionsLabel, displayMeasure, formName, matchingCut, materialForms, measure, measurements,
} from './materialGeometry.js';
import { MaterialPreview, RemnantDetail, conditionOptions, formOptions } from './remnantViews.jsx';
import { availableAt, availableRemnants, balancesFor, findById, inventoryRows, labelFor, matches, specification, stockRows } from './service.js';

function ProductEditor({ row, close }) {
  const { data, perform } = useDemo();
  const [form, setForm] = useState(row.form || 'other');
  const [tracking, setTracking] = useState(Boolean(row.tracking));
  const [previewDims, setPreviewDims] = useState({
    length_mm: row.length_mm ?? '',
    width_mm: row.width_mm ?? '',
  });
  const categories = data.categories.filter(item => item.active || row.category_id === item.id);
  const locations = data.locations.filter(item => item.active || row.location_id === item.id);
  const config = materialForms[form] || materialForms.other;

  return <Editor title={row.id ? 'Edit product' : 'Add product'} onClose={close} onSave={fields => {
    const record = {
      ...row,
      ...fields,
      form,
      tracking,
      category_id: Number(fields.category_id),
      location_id: Number(fields.location_id),
      reorder_level: fields.reorder_level,
      sku: fields.sku.trim().toUpperCase(),
      active: row.active ?? true,
    };
    for (const key of Object.keys(measurements)) {
      record[key] = config.fields.includes(key) && fields[key] !== '' && fields[key] != null ? fields[key] : null;
    }
    perform(service => service.save('products', record), row.id ? 'Demo product updated.' : 'Demo product added.');
  }}>
    <label>SKU<input name="sku" required maxLength={80} defaultValue={row.sku} /></label>
    <label>Product name<input name="name" required maxLength={200} defaultValue={row.name} /></label>
    <label>Category<select aria-label="Category" name="category_id" required defaultValue={row.category_id ?? ''}><option value="">Select category</option>
      {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>Default storage location<select aria-label="Default storage location" name="location_id" required defaultValue={row.location_id ?? ''}><option value="">Select location</option>
      {locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>Material form
      <select aria-label="Material form" name="form" value={form} onChange={event => {
        const nextForm = event.target.value;
        setForm(nextForm);
        if (nextForm === 'other') setTracking(false);
      }}>
        {formOptions.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </label>
    <label>Material or grade<input name="material" required={tracking} maxLength={120} defaultValue={row.material} /></label>
    <label className="demo-check-label full">
      <input type="checkbox" className="remnant-check" name="tracking" checked={tracking}
        onChange={event => setTracking(event.target.checked)} />
      <span>Remnant tracking supported (individually track reusable offcuts by physical dimensions)</span>
    </label>
    <label>Stock unit<input value="Pieces" readOnly /></label>
    <label>Reorder level<input name="reorder_level" type="number" min={0} max={2147483647} required defaultValue={row.reorder_level ?? 0} /></label>
    {config.fields.map(key => {
      const label = config.labels?.[key] || measurements[key];
      return <label key={key}>{label}
        <input name={key} type="number" min={0.001} max={50000} step={0.001} required={tracking}
          defaultValue={row[key] ?? ''}
          onChange={event => {
            if (key === 'length_mm' || key === 'width_mm') {
              setPreviewDims(current => ({ ...current, [key]: event.target.value }));
            }
          }} />
      </label>;
    })}
    {tracking && Number(previewDims.length_mm) > 0 && (
      <div className="full">
        <MaterialPreview length={previewDims.length_mm} width={previewDims.width_mm} planar={config.planar} />
      </div>
    )}
    <label className="full">Notes<textarea name="description" maxLength={500} defaultValue={row.description} /></label>
  </Editor>;
}

function ProductInfo({ row }) {
  const { data } = useDemo();
  const balances = balancesFor(data);
  const stored = data.locations.filter(location => row.active && location.active)
    .map(location => [location.name, availableAt(balances, row.id, location.id)])
    .filter(([, quantity]) => quantity > 0);
  const remnants = availableRemnants(data).filter(item => item.material.product_id === row.id);
  const fullMeasure = measure(row);
  const totalFullUnits = stored.reduce((sum, [, qty]) => sum + qty, 0) * fullMeasure.size;
  const remnantMeasures = new Map();
  for (const item of remnants) {
    const { unit, size } = measure(item.material);
    remnantMeasures.set(unit, (remnantMeasures.get(unit) || 0) + size);
  }

  return <div className="stack">
    <Specs items={[
      ['SKU', row.sku],
      ['Category', labelFor(data.categories, row.category_id)],
      ['Material form', formName(row)],
      ['Remnant tracking', row.tracking ? 'Supported' : 'Not applicable'],
      ['Specifications', specification(row)],
      ...(row.tracking ? [['Full-piece measure', displayMeasure(fullMeasure.unit, fullMeasure.size)]] : []),
      ...(row.tracking && stored.length ? [['Available full-material measure', displayMeasure(fullMeasure.unit, totalFullUnits)]] : []),
      ...(row.tracking || remnants.length ? [
        ['Available remnants', remnants.length + ' pieces'],
        ...[...remnantMeasures].map(([unit,size]) => ['Reusable ' + (unit === 'area' ? 'area' : 'length'), displayMeasure(unit,size)]),
      ] : []),
      ['Default location', labelFor(data.locations, row.location_id)],
      ['Unit', 'Pieces'],
      ['Reorder level', row.reorder_level],
      ['Status', <ActiveBadge active={row.active} />],
      ['Notes', row.description],
    ]} />
    <div><h2>Available stock (full-sized)</h2><DemoTable label="Stock by location" empty="No full-sized pieces currently in stock."
      columns={['Location', 'Pieces']} rows={stored.map(([name, quantity]) => ({ key: name, cells: [name, number(quantity)] }))} /></div>
    {(row.tracking || remnants.length > 0) && <div>
      <h2>Available remnants ({remnants.length})</h2>
      <DemoTable label="Available remnants" empty="No reusable remnants currently in stock for this product."
        columns={['Remnant ID', 'Dimensions', 'Measure', 'Location', 'Condition']}
        rows={remnants.map(item => ({
          key: item.id,
          cells: [
            item.code,
            dimensionsLabel(item.material),
            displayMeasure(measure(item.material).unit, measure(item.material).size),
            item.location,
            item.condition,
          ],
        }))} />
    </div>}
  </div>;
}

export function ProductDetails() {
  const { data } = useDemo();
  const { id } = useParams();
  const back = useLocation().state?.back || '/products';
  const row = findById(data.products, id);
  const [edit, setEdit] = useState(false);
  return <><Link className="back" to={back}>← Back to inventory</Link>
    {row ? <Page title={row.name} detail={row.sku} action={<button className="primary" onClick={() => setEdit(true)}>Edit product</button>}>
      <div className="panel"><ProductInfo row={row} /></div>{edit && <ProductEditor row={row} close={() => setEdit(false)} />}
    </Page> : <Page title="Product not found"><Notice error="This demo product is unavailable." /></Page>}
  </>;
}

function MainInventoryView() {
  const { data } = useDemo();
  const route = useLocation();
  const [params, setParams] = useSearchParams();
  const [detail, setDetail] = useState(null);
  const [remnantModal, setRemnantModal] = useState(null);
  const read = key => params.get(key) || '';
  const tab = ['full', 'remnants'].includes(read('tab')) ? read('tab') : 'all';
  const back = route.pathname + route.search;

  const filter = key => value => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    if (key === 'tab' && value === 'remnants') next.delete('health');
    return next;
  }, { replace: true });

  const inventory = inventoryRows(data);
  const products = stockRows(data);
  const health = read('health');
  const grades = [...new Set(inventory.map(row => row.material.material).filter(Boolean))].sort();
  const dimensions = [
    ['thickness', 'Thickness (mm)'], ['diameter', 'Diameter (mm)'],
    ['length', 'Minimum length (mm)'], ['width', 'Minimum width (mm)'],
  ];
  const invalid = dimensions.some(([key]) => read(key) &&
    (!/^\d+(?:\.\d{1,3})?$/.test(read(key)) || Number(read(key)) <= 0 || Number(read(key)) > 50000));
  const rows = inventory.filter(({ type, code, material, location, status, quantity }) =>
    (tab === 'all' || tab === type) &&
    (!read('category') || material.category_id === Number(read('category'))) &&
    (!read('location') || location.id === Number(read('location'))) &&
    (!read('grade') || material.material === read('grade')) &&
    (!read('form') || material.form === read('form')) &&
    (!health || (type === 'full' && material.status === health && (health === 'Out of Stock' || quantity > 0))) &&
    (!read('status') || (read('status') === 'Available' ? quantity > 0 : status === read('status'))) &&
    dimensions.every(([key]) => {
      const value = Number(read(key));
      const actual = material[key + '_mm'];
      return !value || (key === 'length' || key === 'width' ? actual >= value : Number(actual) === value);
    }) && matches(read('q'), code, material.sku, material.name, material.material, location.name, location.code)
  ).sort((a, b) => a.code.localeCompare(b.code) || a.location.name.localeCompare(b.location.name));

  return <Page title="Main Inventory" detail="View full-sized materials and reusable remnants across storage locations.">
    <div className="stack">
      <Metrics items={[
        ['Registered products', data.products.length],
        ['Available full-sized pieces', products.reduce((sum, row) => sum + row.quantity, 0)],
        ['Available remnant pieces', inventory.filter(row => row.remnant).length],
        ['Low-stock products', products.filter(row => row.status === 'Low Stock').length],
        ['Out-of-stock products', products.filter(row => row.status === 'Out of Stock').length],
      ]} />
      <div className="panel stack">
        {health && <div className="actions">
          <span>Product stock health · {health}</span><button type="button" onClick={() => filter('health')('')}>Clear stock health filter</button>
        </div>}
        <div className="demo-tabs" role="tablist" aria-label="Inventory type">
          {[['all','All Inventory'],['full','Full-sized Materials'],['remnants','Reusable Remnants']].map(([id,name]) =>
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'primary' : ''}
              onClick={() => filter('tab')(id === 'all' ? '' : id)}>{name}</button>)}
        </div>
        <div className="filters">
          <Search value={read('q')} onChange={filter('q')} placeholder="SKU, product name or remnant ID" />
          <Selection label="Category" items={data.categories} value={read('category')} onChange={filter('category')} />
          <Selection label="Storage location" items={data.locations} value={read('location')} onChange={filter('location')} />
          <Selection label="Material form" items={formOptions} value={read('form')} onChange={filter('form')} />
          <Selection label="Material grade" items={grades.map(name => ({ id: name, name }))} value={read('grade')} onChange={filter('grade')} />
          <Selection label="Availability status" value={read('status')} onChange={filter('status')}
            items={['Available','In Stock','Low Stock','Out of Stock','Unavailable'].map(name => ({ id: name, name }))} />
        </div>
        <details className="demo-filters"><summary>Dimension filters</summary>
          <div className="form-grid">{dimensions.map(([key,label]) => <label key={key}>{label}
            <input type="number" min="0.001" max="50000" step="0.001" value={read(key)}
              onChange={event => filter(key)(event.target.value)} />
          </label>)}</div>
        </details>
        {invalid ? <Notice error="Use positive measurements up to 50,000 mm with up to three decimals." /> :
          <DemoTable label="Main Inventory" empty="No materials match the selected filters."
            page={Math.max(1, Number(read('page')) || 1)} setPage={filter('page')} pageSize={data.settings.pageSize}
            columns={['Item code','Material','Inventory type','Category','Grade','Form','Dimensions','Location','Available','Stock status','Actions']}
            rows={rows.map(({ key, code, material, location, quantity, status, remnant }) => {
              const query = remnant ? 'remnant=' + remnant.id : 'product=' + material.id + '&location=' + location.id;
              return { key, cells: [
                code, material.name, <Badge>{remnant ? 'Remnant' : 'Full-sized'}</Badge>,
                labelFor(data.categories, material.category_id), material.material || '—', formName(material),
                remnant ? dimensionsLabel(material) : specification({ ...material, material: '' }) || '—',
                location.name, number(quantity), <Badge>{status}</Badge>,
                <div className="demo-row-actions">
                  <button onClick={() => remnant ? setRemnantModal({ row: remnant }) : setDetail(material)}>View details</button>
                  {remnant ? <>
                    <button onClick={() => setRemnantModal({ row: remnant, history: true })}>View remnant history</button>
                    <ProductLink id={material.product_id} back={back}>View original product</ProductLink>
                  </> : <Link className="button" to={'/movements?' + query}>View movement history</Link>}
                  {quantity > 0 && <Link className="button" to={'/stock-out?' + query}>Release material</Link>}
                </div>,
              ] };
            })} />}
      </div>
    </div>
    {detail && <Modal title={detail.sku + ' · ' + detail.name} className="demo-modal demo-modal-wide" onClose={() => setDetail(null)}>
      <ProductInfo row={detail} />
    </Modal>}
    {remnantModal && <RemnantDetail {...remnantModal} onClose={() => setRemnantModal(null)} />}
  </Page>;
}

const initialSearchCut = {
  q: '', source: 'all', category: '', form: '', grade: '', location: '', condition: '',
  thickness: '', diameter: '', wall: '', height: '', length: '', width: '', allowance: '', rotate: false,
};

function ProductSearchView() {
  const { data } = useDemo();
  const route = useLocation();
  const [params, setParams] = useSearchParams();
  const [cut, setCut] = useState(() => ({
    ...initialSearchCut,
    q: params.get('q') || '',
    category: params.get('category') || '',
    location: params.get('location') || '',
  }));
  const [page, setPage] = useState(1);
  const [previewProduct, setPreviewProduct] = useState(null);
  const [previewRemnant, setPreviewRemnant] = useState(null);

  const setField = key => value => {
    setCut(current => ({ ...current, [key]: value }));
    setPage(1);
    if (['q', 'category', 'location'].includes(key)) {
      setParams(previous => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      }, { replace: true });
    }
  };

  const invalidNumber = ['thickness', 'diameter', 'wall', 'height', 'length', 'width'].some(key =>
    cut[key] && (!/^\d{1,10}(?:\.\d{1,3})?$/.test(cut[key]) || Number(cut[key]) <= 0 || Number(cut[key]) > 50000)
  ) || (cut.allowance && (!/^\d{1,4}(?:\.\d{1,3})?$/.test(cut.allowance) || Number(cut.allowance) < 0 || Number(cut.allowance) > 500));

  const cutCriteria = {
    form: cut.form || undefined,
    thickness_mm: cut.thickness ? Number(cut.thickness) : null,
    diameter_mm: cut.diameter ? Number(cut.diameter) : null,
    wall_mm: cut.wall ? Number(cut.wall) : null,
    height_mm: cut.height ? Number(cut.height) : null,
    length_mm: cut.length ? Number(cut.length) : null,
    width_mm: cut.width ? Number(cut.width) : null,
    allowance: cut.allowance ? Number(cut.allowance) : 0,
    rotate: cut.rotate,
  };
  const hasCutDimensions = Boolean(cut.form || cut.thickness || cut.diameter || cut.wall || cut.height || cut.length || cut.width);

  const grades = [...new Set([
    ...data.products.filter(p => p.active).map(p => p.material),
    ...availableRemnants(data).map(r => r.material.material),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b)).map(name => ({ id: name, name }));

  const stock = stockRows(data, cut.location);

  let candidateRemnants = [];
  let fullMaterials = [];

  if (!invalidNumber) {
    if (cut.source !== 'full') {
      candidateRemnants = availableRemnants(data).filter(row => {
        if (cut.category && row.material.category_id !== Number(cut.category)) return false;
        if (cut.grade && row.material.material !== cut.grade) return false;
        if (cut.location && row.location_id !== Number(cut.location)) return false;
        if (cut.condition && row.condition !== cut.condition) return false;
        const type = labelFor(data.categories, row.material.category_id);
        if (!matches(cut.q, row.code, row.material.sku, row.material.name, type,
          row.material.material, dimensionsLabel(row.material), row.location, row.condition, row.notes)) {
          return false;
        }
        return Boolean(matchingCut(row.material, cutCriteria));
      }).map(row => {
        const match = matchingCut(row.material, cutCriteria);
        const m = measure(row.material);
        return {
          kind: 'remnant',
          match,
          size: m.size,
          unit: m.unit,
          row,
        };
      }).sort((a, b) => {
        const rank = value => value === 'candidate' ? 0 : value === 'available' ? 1 : 2;
        if (rank(a.match) !== rank(b.match)) return rank(a.match) - rank(b.match);
        return a.size - b.size;
      });
    }

    if (cut.source !== 'remnants' && !cut.condition) {
      fullMaterials = stock.filter(row => {
        if (cut.category && row.category_id !== Number(cut.category)) return false;
        if (cut.grade && row.material !== cut.grade) return false;
        const type = labelFor(data.categories, row.category_id);
        if (!matches(cut.q, row.sku, row.name, type, specification(row), row.places, row.description)) return false;
        if (hasCutDimensions && !matchingCut(row, cutCriteria)) return false;
        return true;
      }).map(row => ({
        kind: 'full',
        match: hasCutDimensions ? matchingCut(row, cutCriteria) : 'available',
        size: measure(row).size,
        row,
      })).sort((a, b) => {
        if ((b.row.quantity > 0) !== (a.row.quantity > 0)) return a.row.quantity > 0 ? -1 : 1;
        return a.row.sku.localeCompare(b.row.sku);
      });
    }
  }

  // Reuse-first ordering: verified candidate remnants -> inspection-required remnants -> full-sized materials
  const combined = [...candidateRemnants, ...fullMaterials];
  const recommendedCandidate = candidateRemnants.find(item =>
    item.row.condition !== 'Needs inspection' && (item.match === 'candidate' || item.match === 'available'));

  return <Page title="Product Search" detail="Search full-sized materials and reusable remnants with reuse-first cut matching.">
    <div className="stack">
      <div className="panel stack">
        <div className="filters">
          <Search value={cut.q} onChange={setField('q')} placeholder="SKU, product, remnant ID, grade or location" />
          <Selection label="Material source" empty="All Materials" value={cut.source === 'all' ? '' : cut.source}
            onChange={val => setField('source')(val || 'all')}
            items={[{ id: 'full', name: 'Full-sized Materials' }, { id: 'remnants', name: 'Reusable Remnants' }]} />
          <Selection label="Material type" value={cut.category} items={data.categories} onChange={setField('category')} />
          <Selection label="Material form" value={cut.form} items={formOptions} onChange={setField('form')} />
          <Selection label="Material grade" value={cut.grade} items={grades} onChange={setField('grade')} />
          <Selection label="Location" items={data.locations} value={cut.location} onChange={setField('location')} />
          <Selection label="Remnant condition" value={cut.condition} items={conditionOptions} onChange={setField('condition')} />
        </div>

        <details className="demo-filters" open>
          <summary>Dimension-based cut search & allowances</summary>
          <div className="form-grid">
            <label>Thickness (mm)<input type="number" min="0.001" max="50000" step="0.001" value={cut.thickness}
              onChange={e => setField('thickness')(e.target.value)} /></label>
            <label>Diameter (mm)<input type="number" min="0.001" max="50000" step="0.001" value={cut.diameter}
              onChange={e => setField('diameter')(e.target.value)} /></label>
            <label>Wall thickness (mm)<input type="number" min="0.001" max="50000" step="0.001" value={cut.wall}
              onChange={e => setField('wall')(e.target.value)} /></label>
            <label>Height or second leg (mm)<input type="number" min="0.001" max="50000" step="0.001" value={cut.height}
              onChange={e => setField('height')(e.target.value)} /></label>
            <label>Required length (mm)<input type="number" min="0.001" max="50000" step="0.001" value={cut.length}
              onChange={e => setField('length')(e.target.value)} /></label>
            <label>Required width (mm)<input type="number" min="0.001" max="50000" step="0.001" value={cut.width}
              onChange={e => setField('width')(e.target.value)} /></label>
            <label>Cutting allowance (mm)<input type="number" min="0" max="500" step="0.001" value={cut.allowance}
              onChange={e => setField('allowance')(e.target.value)} /></label>
            <label className="demo-check-label">
              <input type="checkbox" className="remnant-check" checked={cut.rotate}
                onChange={e => setField('rotate')(e.target.checked)} />
              <span>Allow 90° rotation for rectangular cuts</span>
            </label>
          </div>
        </details>

        <div className="actions">
          <button type="button" onClick={() => {
            setCut(initialSearchCut);
            setPage(1);
            setParams({}, { replace: true });
          }}>Reset search</button>
        </div>

        {recommendedCandidate && (cut.length || cut.width || cut.source !== 'full') && (
          <Notice message={'Reuse-first recommendation: ' + recommendedCandidate.row.code + ' (' +
            dimensionsLabel(recommendedCandidate.row.material) + ') at ' + recommendedCandidate.row.location +
            '. Verify condition, tolerance, and cutting requirements before release.'} />
        )}

        {invalidNumber ? (
          <Notice error="Enter positive dimensions up to 50,000 mm (up to 3 decimals) and cutting allowance from 0 to 500 mm." />
        ) : (
          <DemoTable label="Product Search" empty="No full-sized materials or reusable remnants match the search criteria."
            page={page} setPage={setPage} pageSize={data.settings.pageSize}
            columns={['Source / Fit', 'Code / SKU', 'Material', 'Grade & Form', 'Specifications', 'Location', 'Available', 'Actions']}
            rows={combined.map(item => {
              if (item.kind === 'remnant') {
                const r = item.row;
                const isBest = recommendedCandidate?.row.id === r.id;
                const badgeText = item.match === 'inspect'
                  ? 'Manual inspection required'
                  : isBest ? 'Recommended reuse' : 'Reusable remnant';
                return {
                  key: 'rem-' + r.id,
                  cells: [
                    <Badge>{badgeText}</Badge>,
                    r.code,
                    r.material.name + ' (from ' + r.material.sku + ')',
                    r.material.material + ' · ' + formName(r.material),
                    dimensionsLabel(r.material) + (item.match === 'inspect' ? ' · irregular shape (verify usable area)' : ''),
                    r.location,
                    '1 pc (' + displayMeasure(item.unit, item.size) + ') · ' + r.condition,
                    <div className="demo-row-actions">
                      <button onClick={() => setPreviewRemnant(r)}>Preview</button>
                      <Link className="button" to={'/stock-out?remnant=' + r.id}>Release</Link>
                    </div>,
                  ],
                };
              }
              const row = item.row;
              return {
                key: 'prod-' + row.id,
                cells: [
                  <Badge>Full-sized material</Badge>,
                  <ProductLink id={row.id} back={route.pathname + route.search}>{row.sku}</ProductLink>,
                  row.name,
                  (row.material || '—') + ' · ' + formName(row),
                  specification(row) || '—',
                  row.places || '—',
                  number(row.quantity) + ' pc · ' + row.status,
                  <button onClick={() => setPreviewProduct(row)}>Preview</button>,
                ],
              };
            })} />
        )}
      </div>
    </div>
    {previewProduct && <Modal title={previewProduct.name} onClose={() => setPreviewProduct(null)}><ProductInfo row={previewProduct} /></Modal>}
    {previewRemnant && <RemnantDetail row={previewRemnant} onClose={() => setPreviewRemnant(null)} />}
  </Page>;
}

export function Products({ view = 'master' }) {
  const { data, perform } = useDemo();
  const route = useLocation();
  const [params, setParams] = useSearchParams();
  const [edit, setEdit] = useState(null);
  const [toggle, setToggle] = useState(null);
  const [error, setError] = useState('');

  if (view === 'stock') return <MainInventoryView />;
  if (view === 'search') return <ProductSearchView />;

  const query = params.get('q') || '';
  const category = params.get('category') || '';
  const status = params.get('status') || '';
  const sort = ['name', 'quantity'].includes(params.get('sort')) ? params.get('sort') : 'sku';
  const selectedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(selectedPage) && selectedPage > 0 ? selectedPage : 1;

  const balances = balancesFor(data);
  const rows = data.products.map(row => {
    const places = data.locations.filter(item => item.id === row.location_id || availableAt(balances, row.id, item.id) > 0);
    return {
      ...row,
      places: places.map(item => item.name).join(', '),
      quantity: places.reduce((total, item) => total + availableAt(balances, row.id, item.id), 0),
    };
  }).filter(row => {
    const type = labelFor(data.categories, row.category_id);
    return (!category || row.category_id === Number(category)) &&
      hasStatus(row, status) &&
      matches(query, row.sku, row.name, type, formName(row), specification(row), row.places, row.description);
  }).sort((a, b) => sort === 'quantity' ? a.quantity - b.quantity : a[sort].localeCompare(b[sort]));

  const filter = key => value => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    return next;
  }, { replace: true });

  return <Page title="Product Master" action={<button className="primary" onClick={() => setEdit({})}>Add product</button>}>
    <div className="panel">
      <div className="filters">
        <Search value={query} onChange={filter('q')} placeholder="SKU, product or specification" />
        <Selection label="Category" items={data.categories} value={category} onChange={filter('category')} />
        <StatusFilter value={status} onChange={filter('status')} />
        <Selection label="Sort by" empty="SKU" value={sort === 'sku' ? '' : sort} onChange={filter('sort')}
          items={[{ id: 'name', name: 'Product name' }, { id: 'quantity', name: 'Lowest stock first' }]} />
      </div>
      <DemoTable label="Product Master" page={page} setPage={filter('page')} pageSize={data.settings.pageSize}
        columns={['SKU', 'Product', 'Category', 'Form / Tracking', 'Specifications', 'Location', 'Pieces', 'Reorder', 'Status', 'Actions']}
        rows={rows.map(row => ({
          key: row.id,
          cells: [
            <ProductLink id={row.id} back={route.pathname + route.search}>{row.sku}</ProductLink>,
            row.name,
            labelFor(data.categories, row.category_id),
            formName(row) + (row.tracking ? ' · Tracked' : ' · Not tracked'),
            specification(row) || '—',
            row.places || '—',
            number(row.quantity),
            row.reorder_level,
            <ActiveBadge active={row.active} />,
            <div className="demo-row-actions">
              <button onClick={() => setEdit(row)}>Edit</button>
              <button onClick={() => { setError(''); setToggle(row); }}>{row.active ? 'Deactivate' : 'Activate'}</button>
            </div>,
          ],
        }))} />
    </div>
    {edit && <ProductEditor row={edit} close={() => setEdit(null)} />}
    {toggle && <Confirm title={(toggle.active ? 'Deactivate ' : 'Activate ') + toggle.sku + '?'}
      onClose={() => setToggle(null)} error={error} onConfirm={() => {
        try {
          perform(service => service.save('products', { ...toggle, active: !toggle.active }), 'Demo product status updated.');
          setToggle(null);
        } catch (failure) { setError(failure.message); }
      }}><p>Existing mock movements and stock balances remain in the demo history.</p></Confirm>}
  </Page>;
}
