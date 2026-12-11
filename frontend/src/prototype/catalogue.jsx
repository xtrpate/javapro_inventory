import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import IconAlertTriangle from '@tabler/icons-react/icons/IconAlertTriangle';
import IconBoxMultiple from '@tabler/icons-react/icons/IconBoxMultiple';
import IconComponents from '@tabler/icons-react/icons/IconComponents';
import IconEye from '@tabler/icons-react/icons/IconEye';
import IconHistory from '@tabler/icons-react/icons/IconHistory';
import IconPackage from '@tabler/icons-react/icons/IconPackage';
import IconPackageImport from '@tabler/icons-react/icons/IconPackageImport';
import IconPackageOff from '@tabler/icons-react/icons/IconPackageOff';
import { Badge, Confirm, Notice, Page, ProductLink, number } from '../ui.jsx';
import { ActiveBadge, DemoTable, Editor, Modal, Search, Selection, Specs, StatusFilter, hasStatus, useDemo } from './components.jsx';
import {
  dimensionsLabel, displayMeasure, formName, matchingCut, materialForms, measure, measurements,
} from './materialGeometry.js';
import { MaterialPreview, RemnantDetail, conditionOptions, formOptions } from './remnantViews.jsx';
import { availableAt, availableRemnants, balancesFor, findById, inventoryRows, labelFor, matches, specification, stockRows } from './service.js';
import { findStockUnit, quantityInBoxes, stockQuantity, stockUnit, stockUnits } from './stockUnits.js';
import { readDraft, useDraftParams, useDraftState } from './drafts.js';
import { tx } from './transactionLabels.js';
import { addStockPath } from './inventoryLinks.js';

function ProductEditor({ row, close }) {
  const { data, perform } = useDemo();
  const draftKey = 'product-fields.' + (row.id || 'new');
  const [restored] = useState(() => readDraft(draftKey) ?? {});
  const [form, setForm] = useState(restored.form || row.form || 'other');
  const unitLocked = Boolean(row.id && data.movements.some(movement => movement.lines.some(line => line.product_id === row.id)));
  const [unit, setUnit] = useState(() => (unitLocked ? stockUnit(row).id :
    findStockUnit(restored.unit)?.id ?? (row.id ? stockUnit(row).id : '')));
  const boxed = unit === 'boxes';
  const [tracking, setTracking] = useState(() => !boxed && (restored.tracking ?? Boolean(row.tracking)));
  const [previewDims, setPreviewDims] = useState({
    length_mm: restored.length_mm ?? row.length_mm ?? '',
    width_mm: restored.width_mm ?? row.width_mm ?? '',
  });
  const categories = data.categories.filter(item => item.active || row.category_id === item.id);
  const locations = data.locations.filter(item => item.active || row.location_id === item.id);
  const config = materialForms[form] || materialForms.other;

  return <Editor draftKey={draftKey} title={row.id ? 'Edit product' : 'Add product'} onClose={close} onSave={fields => {
    const record = {
      ...row,
      ...fields,
      form,
      tracking,
      unit,
      category_id: Number(fields.category_id),
      location_id: Number(fields.location_id),
      reorder_level: fields.reorder_level,
      sku: fields.sku.trim().toUpperCase(),
      active: row.active ?? true,
    };
    for (const key of Object.keys(measurements)) {
      record[key] = config.fields.includes(key) && fields[key] !== '' && fields[key] != null ? fields[key] : null;
    }
    perform(service => service.save('products', record), {
      title: row.id ? 'Product Update Successful' : 'Product Creation Successful',
      message: record.name + (row.id ? ' was updated in Product Master.' : ' was added to Product Master.'),
    });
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
      <input type="checkbox" className="remnant-check" name="tracking" checked={tracking} disabled={boxed}
        onChange={event => setTracking(event.target.checked)} />
      <span>Remnant tracking supported (individually track reusable offcuts by physical dimensions)</span>
    </label>
    <label>Unit{unitLocked ? <input value={stockUnit(row).label} readOnly /> :
      <select aria-label="Unit" name="unit" required value={unit} onChange={event => {
        const next = event.target.value;
        setUnit(next);
        if (next === 'boxes') setTracking(false);
      }}>
        <option value="">Select unit</option>
        {stockUnits.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>}
    </label>
    {!row.id && <label>Quantity<input name="initial_quantity" aria-label="Quantity" type="number" min={0} max={2147483647} step={1}
      defaultValue={0} /><small className="muted">Starting stock at the selected location{boxed ? ', in boxes' : ''}.</small></label>}
    {boxed && <label>Quantity per box<input name="quantity_per_box" type="number" min={1} max={2147483647} step={1}
      required readOnly={unitLocked} defaultValue={row.quantity_per_box} /></label>}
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
      ['Unit', stockUnit(row).label],
      ...(stockUnit(row).id === 'boxes' ? [['Quantity per box', number(row.quantity_per_box)]] : []),
      ['Reorder level', row.reorder_level],
      ['Status', <ActiveBadge active={row.active} />],
      ['Notes', row.description],
    ]} />
    <div><h2>Available stock (full-sized)</h2><DemoTable label="Stock by location" empty="No full-sized pieces currently in stock."
      columns={[tx.location, 'Available Quantity']} rows={stored.map(([name, quantity]) => ({ key: name, cells: [name,
        stockQuantity(row, quantity) + (stockUnit(row).id === 'boxes' && row.quantity_per_box
          ? ' (' + number(quantityInBoxes(row, quantity)) + ' pieces)' : ''),
      ] }))} /></div>
    {(row.tracking || remnants.length > 0) && <div>
      <h2>Available remnants ({remnants.length})</h2>
      <DemoTable label="Available remnants" empty="No reusable remnants currently in stock for this product."
        columns={['Remnant ID', 'Dimensions', 'Usable Measure', tx.location, 'Condition']}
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
  const [edit, setEdit] = useDraftState('product-detail.editor.' + id, false);
  return <><Link className="back" to={back}>← Back to inventory</Link>
    {row ? <Page title={row.name} detail={row.sku} action={<button className="primary" onClick={() => setEdit(true)}>Edit product</button>}>
      <div className="panel"><ProductInfo row={row} /></div>{edit && <ProductEditor row={row} close={() => setEdit(false)} />}
    </Page> : <Page title="Product not found"><Notice error="This demo product is unavailable." /></Page>}
  </>;
}

function MainInventoryView() {
  const { data } = useDemo();
  const route = useLocation();
  const [params, setParams] = useDraftParams('main-inventory.params');
  const [detail, setDetail] = useState(null);
  const [remnantModal, setRemnantModal] = useState(null);
  const read = key => params.get(key) || '';
  const tab = ['full', 'remnants'].includes(read('tab')) ? read('tab') : 'all';
  const back = route.pathname + route.search;
  const productFilter = read('product');
  const health = [read('health'), read('status')].find(value => value === 'Low Stock' || value === 'Out of Stock') || '';
  const statusFilter = health ? '' : read('status');
  const activeCard = health || (tab === 'remnants' && (!statusFilter || statusFilter === 'Available') ? 'Available Remnants'
    : tab === 'full' && statusFilter === 'Available' ? 'Full-Sized Stock' : '');

  const filter = key => value => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    if (key === 'tab' && (value || 'all') !== tab) {
      next.delete('health');
      if (value === 'remnants' && statusFilter !== 'Available') next.delete('status');
    }
    if (key === 'status') {
      next.delete('health');
      if (value === 'Low Stock' || value === 'Out of Stock') {
        next.set('tab', 'full');
        next.set('health', value);
        next.delete('status');
      }
    }
    return next;
  }, { replace: true });

  const inventory = inventoryRows(data);
  const products = stockRows(data);
  const cards = [
    { title: 'Products', value: data.products.length, icon: IconPackage, note: 'Product Master' },
    { title: 'Full-Sized Stock', value: products.reduce((sum, row) => sum + row.quantity, 0), icon: IconBoxMultiple, note: 'Available stock units' },
    { title: 'Available Remnants', value: inventory.filter(row => row.remnant).length, icon: IconComponents, note: 'Individually tracked pieces' },
    { title: 'Low Stock', value: products.filter(row => row.status === 'Low Stock').length, icon: IconAlertTriangle, note: 'Unique products', tone: 'low' },
    { title: 'Out of Stock', value: products.filter(row => row.status === 'Out of Stock').length, icon: IconPackageOff, note: 'Unique products', tone: 'critical' },
  ];
  function applyCard(title) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      for (const key of ['tab', 'status', 'health', 'page']) next.delete(key);
      if (title && title !== activeCard) {
        next.set('tab', title === 'Available Remnants' ? 'remnants' : 'full');
        if (title === 'Full-Sized Stock' || title === 'Available Remnants') next.set('status', 'Available');
        else next.set('health', title);
      }
      return next;
    }, { replace: true });
  }
  const grades = [...new Set(inventory.map(row => row.material.material).filter(Boolean))].sort();
  const dimensions = [
    ['thickness', 'Thickness (mm)'], ['diameter', 'Diameter (mm)'],
    ['length', 'Minimum length (mm)'], ['width', 'Minimum width (mm)'],
  ];
  const invalid = dimensions.some(([key]) => read(key) &&
    (!/^\d+(?:\.\d{1,3})?$/.test(read(key)) || Number(read(key)) <= 0 || Number(read(key)) > 50000));
  const rows = inventory.filter(({ type, code, material, location, status, quantity }) =>
    (tab === 'all' || tab === type) &&
    (!productFilter || Number(productFilter) === (type === 'full' ? material.id : material.product_id)) &&
    (!read('category') || material.category_id === Number(read('category'))) &&
    (!read('location') || location.id === Number(read('location'))) &&
    (!read('grade') || material.material === read('grade')) &&
    (!read('form') || material.form === read('form')) &&
    (!health || (type === 'full' && material.status === health && (health === 'Out of Stock' || quantity > 0))) &&
    (!statusFilter || (statusFilter === 'Available' ? quantity > 0 : status === statusFilter)) &&
    dimensions.every(([key]) => {
      const value = Number(read(key));
      const actual = material[key + '_mm'];
      return !value || (key === 'length' || key === 'width' ? actual >= value : Number(actual) === value);
    }) && matches(read('q'), code, material.sku, material.name, material.material, location.name, location.code)
  ).sort((a, b) => a.code.localeCompare(b.code) || a.location.name.localeCompare(b.location.name));

  return <Page title="Main Inventory" detail="View full-sized materials and reusable remnants across storage locations.">
    <div className="stack">
      <div className="main-inventory-cards" aria-label="Inventory Summary">
        {cards.map(({ title, value, note, icon: Icon, tone }) => {
          const contents = <><Icon size={21} stroke={1.7} aria-hidden="true" /><strong>{number(value)}</strong><span>{title}</span><small>{note}</small></>;
          const className = 'main-inventory-card' + (tone ? ' main-inventory-card-' + tone : '');
          return title === 'Products' ? <Link key={title} to="/products" className={className}>{contents}</Link>
            : <button key={title} type="button" className={className} aria-pressed={activeCard === title} onClick={() => applyCard(title)}>{contents}</button>;
        })}
      </div>
      <div className="panel stack">
        {productFilter && <div className="inventory-applied-filter">
          <span role="status">Product filter · {findById(data.products, productFilter)?.name || 'Unavailable product'}</span>
          <button type="button" onClick={() => filter('product')('')}>Clear Product Filter</button>
        </div>}
        {(activeCard || statusFilter) && <div className="inventory-applied-filter">
          <span role="status">{health ? 'Product stock health · ' + health : 'Inventory filter · ' + (activeCard || statusFilter)}</span>
          {health && <small>Cards count products. The table shows a row per storage location.</small>}
          <button type="button" onClick={() => applyCard('')}>Clear Filter</button>
        </div>}
        <div className="demo-tabs" role="tablist" aria-label="Inventory type">
          {[['all','All Inventory'],['full','Full-sized Materials'],['remnants','Reusable Remnants']].map(([id,name]) =>
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'primary' : ''}
              onClick={() => filter('tab')(id === 'all' ? '' : id)}>{name}</button>)}
        </div>
        <div className="filters">
          <Search value={read('q')} onChange={filter('q')} placeholder="SKU, product name or remnant ID" />
          <Selection label="Category" items={data.categories} value={read('category')} onChange={filter('category')} />
          <Selection label={tx.location} items={data.locations} value={read('location')} onChange={filter('location')} />
          <Selection label="Material form" items={formOptions} value={read('form')} onChange={filter('form')} />
          <Selection label="Material grade" items={grades.map(name => ({ id: name, name }))} value={read('grade')} onChange={filter('grade')} />
          <Selection label="Availability status" value={health || statusFilter} onChange={filter('status')}
            items={(tab === 'remnants' ? ['Available'] : ['Available','In Stock','Low Stock','Out of Stock','Unavailable'])
              .map(name => ({ id: name, name }))} />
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
            columns={['Item Code',tx.product,'Inventory Type','Category','Grade','Form','Dimensions',tx.location,'Available Quantity',tx.unit,'Stock Status','Actions']}
            rows={rows.map(({ key, code, material, location, quantity, status, remnant }) => {
              const query = remnant ? 'remnant=' + remnant.id : 'product=' + material.id + '&location=' + location.id;
              return { key, cells: [
                code, material.name, <Badge>{remnant ? 'Remnant' : 'Full-sized'}</Badge>,
                labelFor(data.categories, material.category_id), material.material || '—', formName(material),
                remnant ? dimensionsLabel(material) : specification({ ...material, material: '' }) || '—',
                location.name, number(quantity), remnant ? 'Pieces' : stockUnit(material).label, <Badge>{status}</Badge>,
                <div className="inventory-row-actions">
                  {!remnant && <Link className="button inventory-add-stock" to={addStockPath(material.id, location.id)}>
                    <IconPackageImport size={16} aria-hidden="true" />Add Stock
                  </Link>}
                  {quantity > 0 && <Link className="button" to={'/stock-out?' + query}>Release Material</Link>}
                  <button type="button" title={tx.details} aria-label={tx.details}
                    onClick={() => remnant ? setRemnantModal({ row: remnant }) : setDetail(material)}><IconEye size={17} aria-hidden="true" /></button>
                  {remnant ? <>
                    <button type="button" title="Remnant History" aria-label="Remnant History"
                      onClick={() => setRemnantModal({ row: remnant, history: true })}><IconHistory size={17} aria-hidden="true" /></button>
                    <ProductLink id={material.product_id} back={back}>View original product</ProductLink>
                  </> : <Link className="button" title="Movement History" aria-label="Movement History" to={'/movements?' + query}>
                    <IconHistory size={17} aria-hidden="true" />
                  </Link>}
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
  const [params, setParams] = useDraftParams('product-search.params');
  const [cutDetails, setCut] = useDraftState('product-search.filters', initialSearchCut);
  const cut = { ...cutDetails, q: params.get('q') || '', category: params.get('category') || '', location: params.get('location') || '' };
  const [page, setPage] = useState(1);
  const [previewProduct, setPreviewProduct] = useState(null);
  const [previewRemnant, setPreviewRemnant] = useState(null);

  const setField = key => value => {
    setPage(1);
    if (['q', 'category', 'location'].includes(key)) {
      setParams(previous => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      }, { replace: true });
    } else setCut(current => ({ ...current, [key]: value }));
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
            columns={['Source / Fit', 'Code / SKU', tx.product, 'Grade & Form', 'Specifications', tx.location, 'Available Quantity', 'Actions']}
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
                  stockQuantity(row, row.quantity) + ' · ' + row.status,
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
  const [params, setParams] = useDraftParams('product-master.params');
  const [edit, setEdit] = useDraftState('product-master.editor', null);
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
        columns={['SKU', tx.product, 'Category', 'Form / Tracking', 'Specifications', tx.location, 'Available Quantity', tx.unit, 'Reorder Level', 'Stock Status', 'Actions']}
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
            stockUnit(row).label,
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
          perform(service => service.save('products', { ...toggle, active: !toggle.active }), {
            title: toggle.active ? 'Product Deactivated Successfully' : 'Product Activated Successfully',
            message: toggle.name + (toggle.active ? ' is now inactive.' : ' is now active.'),
          });
          setToggle(null);
        } catch (failure) { setError(failure.message); }
      }}><p>Existing mock movements and stock balances remain in the demo history.</p></Confirm>}
  </Page>;
}
