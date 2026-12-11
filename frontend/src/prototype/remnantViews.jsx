import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Confirm, Notice, Page } from '../ui.jsx';
import { DemoTable, Editor, Metrics, Modal, ReferenceField, Search, Selection, Specs, useDemo } from './components.jsx';
import { demoDate } from './fixtures.js';
import { conditions, dimensionsLabel, displayMeasure, formName, materialForms, measure } from './materialGeometry.js';
import { materialEventNames, prepareRemnantIssue, remnantHistory, statusNames } from './materialLedger.js';
import { availableRemnants, matches } from './service.js';

export const formOptions = Object.entries(materialForms).map(([id,value]) => ({ id, name: value.name }));
export const conditionOptions = conditions.map(name => ({ id: name, name }));

export function MaterialPreview({ length, width, planar, irregular }) {
  if (Number(length) <= 0 || (planar && Number(width) <= 0)) return null;
  return <figure className="material-preview">
    <div aria-hidden="true" className={'dimension-preview ' + (irregular ? 'irregular' : '')}
      style={{ aspectRatio: planar ? Math.max(0.7, Math.min(5, Number(length) / Number(width))) : 6 }} />
    <figcaption>{length} mm{planar ? ' × ' + width + ' mm' : ''} · Illustrative dimensions</figcaption>
  </figure>;
}

export function EventsTable({ events, label = 'Material events' }) {
  return <DemoTable label={label} columns={['Date','Reference','Event','SKU','Remnant','Location','Source / parent','Previous → updated','Notes']}
    rows={events.map(row => ({ key: row.id, cells: [
      row.date,row.reference,materialEventNames[row.kind] || row.kind,row.material.sku,row.remnantCode || '—',row.location || '—',
      [row.sourceReference,row.parentCode].filter(Boolean).join(' · ') || '—',
      [row.previous,row.balance].filter(value => value != null).join(' → ') || '—',
      [row.amount ? displayMeasure(row.unit,row.amount) : '',row.reason,row.remarks,row.by].filter(Boolean).join(' · '),
    ] }))} />;
}

export function RemnantDetail({ row, history = false, onClose }) {
  const { data } = useDemo();
  const parent = data.remnants.find(item => item.id === row.parentId);
  const children = data.remnants.filter(item => item.parentId === row.id);
  const root = remnantHistory(data,row);
  const sourceIssue = data.movements.find(item => 'full-' + item.id === row.rootId.split(':').at(0));
  return <Modal title={row.code + (history ? ' material history' : ' details')}
    className={history ? 'demo-modal demo-modal-wide' : 'demo-modal'} onClose={onClose}>
    <Specs items={[
      ['Original product',row.material.sku + ' · ' + row.material.name],['Grade',row.material.material],['Form',formName(row.material)],
      ['Dimensions',dimensionsLabel(row.material)],['Shape',row.material.shape],['Shape description',row.material.shape_notes],
      ['Usable measurement',displayMeasure(measure(row.material).unit, measure(row.material).size)],
      ['Verified usable rectangle',row.material.usable_length_mm ? row.material.usable_length_mm + ' × ' + row.material.usable_width_mm + ' mm' : null],
      ['Location',row.location],['Condition',row.condition],['Condition notes',row.notes],['Remarks',row.remarks],
      ['Status',statusNames[row.status]],['Returned',row.createdAt],['Last change',row.updatedAt],
      ['Stock Out line',row.sourceReference + ' / ' + row.lineId],['Material Return',row.returnReference],
      ['Parent remnant',parent?.code],['Child remnants',children.map(item => item.code).join(', ')],
      ['Root issue',sourceIssue?.reference],['Root piece',row.rootId],['Photo',row.photo ? 'Requested · photo placeholder' : null],
    ]} />
    <MaterialPreview length={row.material.length_mm} width={row.material.width_mm}
      planar={materialForms[row.material.form]?.planar} irregular={row.material.shape === 'irregular'} />
    {history && <EventsTable label="Material history" events={[...root].reverse()} />}
  </Modal>;
}

function RemnantEdit({ row, scrap, onClose }) {
  const { data, perform } = useDemo();
  const [draft, setDraft] = useState(() => ({
    requestId: crypto.randomUUID(), date: demoDate(), kind: scrap ? 'scrap' : 'metadata',
    condition: row.condition, locationId: String(row.location_id), reason: scrap ? '' : row.notes || '',
  }));
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const activeLocations = data.locations.filter(loc => loc.active || loc.id === row.location_id);
  const submit = fields => {
    perform(service => service.changeRemnant(row.id, fields), scrap ? 'Remnant marked as scrap.' : 'Remnant metadata updated.');
  };
  if (confirm) return <Confirm title={'Scrap ' + row.code + '?'} onClose={onClose} busy={busy} error={error} onConfirm={() => {
    if (busy) return;
    setBusy(true);
    try { submit(draft); onClose(); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }}><p>This records a scrap disposition and removes the piece from reusable stock.</p>
    <ReferenceField prefix="SCR" />
    <button type="button" disabled={busy} onClick={() => { setConfirm(false); setError(''); }}>Edit disposition</button>
  </Confirm>;
  return <Editor title={(scrap ? 'Mark as scrap · ' : 'Edit metadata · ') + row.code}
    onClose={onClose} onSave={fields => {
      const next = { ...draft, ...fields };
      if (scrap) { setDraft(next); setConfirm(true); }
      else submit(next);
    }} dismissOnSave={!scrap}>
    <ReferenceField prefix={scrap ? 'SCR' : 'META'} />
    <label>Date<input name="date" type="date" min={row.updatedAt} max={demoDate()} required defaultValue={draft.date}/></label>
    {!scrap && <>
      <label>Condition<select name="condition" defaultValue={row.condition}>
        {conditions.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Storage location<select name="locationId" defaultValue={draft.locationId}>
        {activeLocations.map(loc => <option key={loc.id} value={loc.id}>{loc.code} · {loc.name}</option>)}</select></label>
    </>}
    <label className="full">{scrap ? 'Scrap reason' : 'Condition notes'}<textarea name="reason" maxLength={250} required={scrap} defaultValue={draft.reason} /></label>
  </Editor>;
}

function remnantFilters(row, state) {
  const material = row.material;
  return matches(state.query, row.code, material.name, material.sku, material.material, row.location, dimensionsLabel(material)) &&
    (!state.form || material.form === state.form) && (!state.category || Number(state.category) === material.category_id) &&
    (!state.grade || material.material === state.grade) &&
    (!state.status || row.status === state.status) && (!state.condition || row.condition === state.condition) &&
    (!state.location || row.location_id === Number(state.location)) &&
    (!state.thickness || material.thickness_mm === Number(state.thickness)) &&
    (!state.diameter || material.diameter_mm === Number(state.diameter)) &&
    (!state.length || material.length_mm >= Number(state.length)) && (!state.width || material.width_mm >= Number(state.width)) &&
    (!state.from || row.createdAt >= state.from) && (!state.to || row.createdAt <= state.to);
}

const initialFilters = { query: '', form: '', category: '', grade: '', status: '', condition: '', location: '', thickness: '', diameter: '', length: '', width: '', from: '', to: '' };

export function RemnantInventory() {
  const { data } = useDemo();
  const [params] = useSearchParams();
  const initialStatus = Object.hasOwn(statusNames, params.get('status')) ? params.get('status') : '';
  const [state, setState] = useState(() => ({ ...initialFilters, status: initialStatus }));
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const [edit, setEdit] = useState(null);
  const change = key => value => { setState(current => ({ ...current, [key]: value })); setPage(1); };
  const available = availableRemnants(data);
  const grouped = available.reduce((totals,row) => {
    const { unit, size } = measure(row.material);
    const group = unit === 'area' ? 'Reusable sheets and plates' : [row.material.material, formName(row.material)].join(' · ');
    const previous = totals.get(group);
    totals.set(group, { unit, size: (previous?.size || 0) + size });
    return totals;
  }, new Map());
  const grades = [...new Set(data.remnants.map(row => row.material?.material).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b))
    .map(name => ({ id: name, name }));
  const rows = [...data.remnants].reverse().filter(row =>
    remnantFilters(row,state) && (state.status !== 'available' || available.includes(row)));
  const invalidDate = state.from && state.to && state.from > state.to;
  const invalidNumber = ['thickness','diameter','length','width'].some(key => state[key] && (Number(state[key]) <= 0 ||
    Number(state[key]) > 50000 || !/^\d+(?:\.\d{1,3})?$/.test(state[key])));
  const invalid = invalidDate || invalidNumber;
  return <Page title="Remnant Inventory" detail="Individually identified reusable pieces and their source history.">
    <div className="stack">
      <Metrics items={ [['Available remnants',available.length],['Released remnants',data.remnants.filter(row => row.status === 'released').length],
        ['Total tracked remnants',data.remnants.length],['Consumed or closed',data.remnants.filter(row => ['consumed','replaced','scrapped'].includes(row.status)).length]] } />
      {!!grouped.size && <section className="panel"><h2>Reusable measurements</h2><Specs items={[...grouped].map(([key,value]) => [key,displayMeasure(value.unit,value.size)])} /></section>}
      <div className="panel">
        <div className="filters"><Search value={state.query} onChange={change('query')} placeholder="Remnant ID, grade, product or location" />
          <Selection label="Material type" value={state.category} items={data.categories} onChange={change('category')} />
          <Selection label="Material grade" value={state.grade} items={grades} onChange={change('grade')} />
          <Selection label="Material form" value={state.form} items={formOptions} onChange={change('form')} />
          <Selection label="Storage location" value={state.location} items={data.locations} onChange={change('location')} />
          <Selection label="Condition" value={state.condition} items={conditionOptions} onChange={change('condition')} />
          <Selection label="Availability status" value={state.status} items={Object.entries(statusNames).map(([id,name]) => ({id,name}))} onChange={change('status')} />
        </div>
        <details className="demo-filters"><summary>Dimension and return date filters</summary>
          <div className="form-grid">
            {Object.entries({ thickness:'Thickness (mm)', diameter:'Diameter (mm)', length:'Minimum length (mm)', width:'Minimum width (mm)' })
              .map(([key,label]) => <label key={key}>{label}<input type="number" min="0.001" max="50000" step="0.001" value={state[key]} onChange={event => change(key)(event.target.value)} /></label>)}
            <label>Returned from<input type="date" max={state.to || undefined} value={state.from} onChange={event => change('from')(event.target.value)} /></label>
            <label>Returned through<input type="date" min={state.from || undefined} value={state.to} onChange={event => change('to')(event.target.value)} /></label>
          </div>
        </details>
        <div className="actions"><button onClick={() => { setState(initialFilters); setPage(1); }}>Reset filters</button></div>
        {invalid ? <Notice error={invalidDate ? 'Choose a valid date range.' : 'Use positive measurements up to 50,000 mm with up to three decimals.'} /> :
          <DemoTable label="Remnants" empty="No remnants match. Record a reusable Material Return to add a piece." page={page} setPage={setPage} pageSize={data.settings.pageSize}
            columns={['Remnant','Product','Grade / form','Dimensions / shape','Measure','Location','Condition','Source','Returned','Status','Actions']}
            rows={rows.map(row => ({ key: row.id, cells: [row.code, row.material.sku + ' · ' + row.material.name,
              row.material.material + ' · ' + formName(row.material), dimensionsLabel(row.material) + ' · ' + row.material.shape,
              displayMeasure(measure(row.material).unit,measure(row.material).size),row.location,row.condition,row.sourceReference,row.createdAt,
              <Badge>{row.status === 'available' && !available.includes(row) ? 'Unavailable' : statusNames[row.status]}</Badge>, <div className="demo-row-actions">
                <button onClick={() => setDetail({ row })}>View details</button><button onClick={() => setDetail({ row, history: true })}>View history</button>
                {row.status === 'available' && <>
                  {available.includes(row) &&
                    <Link className="button" to={'/stock-out?remnant=' + row.id}>Release</Link>}
                  <button onClick={() => setEdit({ row })}>Edit metadata</button>
                  <button onClick={() => setEdit({ row, scrap: true })}>Mark as scrap</button>
                </>}
              </div>,
            ] }))} />}
      </div>
    </div>
    {detail && <RemnantDetail {...detail} onClose={() => setDetail(null)} />}
    {edit && <RemnantEdit {...edit} onClose={() => setEdit(null)} />}
  </Page>;
}

const releaseFields = () => ({ requestId: crypto.randomUUID(), date: demoDate(), reason: '', remarks: '', externalReference: '' });

export function RemnantPosting({ action }) {
  const { data, perform } = useDemo();
  const [params] = useSearchParams();
  const [query, setQuery] = useState('');
  const [ids, setIds] = useState(() => params.has('remnant') ? [params.get('remnant')] : []);
  const [fields, setFields] = useState(releaseFields);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [busy,setBusy] = useState(false);
  const available = availableRemnants(data);
  const eligible = row => available.includes(row);
  const listed = data.remnants.filter(row => (eligible(row) || ids.includes(row.id)) &&
    matches(query,row.code,row.material.name,row.material.sku,row.material.material,row.location));
  const draft = { ...fields, ids };
  const field = name => event => setFields(current => ({ ...current, [name]:event.target.value }));
  return <Page title="Stock Out" action={action} detail="Release specific remnant pieces without reducing full-sized stock.">
    <form className="panel stack" onSubmit={event => {
      event.preventDefault();
      setError('');
      try { setReview(prepareRemnantIssue(data,draft).issue); }
      catch (failure) { setError(failure.message); }
    }}>
      <div className="form-grid">
        <ReferenceField prefix="OUT" />
        <label>External reference (optional)<input maxLength={120} value={fields.externalReference} onChange={field('externalReference')} /></label>
        <label>Transaction date<input type="date" required max={demoDate()} value={fields.date} onChange={field('date')} /></label>
        <label>Purpose or reason<input required maxLength={150} value={fields.reason} onChange={field('reason')} /></label>
        <label>Remarks<textarea maxLength={500} value={fields.remarks} onChange={field('remarks')} /></label>
      </div>
      <Search value={query} onChange={setQuery} placeholder="Find available remnants by ID, grade or location" />
      <p>{ids.length} selected</p>
      <DemoTable label="Remnants to release" columns={['Select','Remnant','Material','Dimensions','Condition','Location']} rows={listed.map(row => ({
        key: row.id, cells: [<input type="checkbox" className="remnant-check" aria-label={'Select ' + row.code}
          disabled={(!eligible(row) || ids.length >= 100) && !ids.includes(row.id)} checked={ids.includes(row.id)}
          onChange={event => setIds(previous => event.target.checked ? [...previous,row.id] : previous.filter(item => item !== row.id))} />,
          row.code,row.material.name + ' · ' + row.material.material,dimensionsLabel(row.material),row.condition,row.location],
      }))} />
      {ids.some(id => !listed.some(item => item.id === id)) && <button type="button" onClick={() => { setQuery(''); setIds([]); }}>Clear selection</button>}
      {!review && <Notice error={error} />}<div className="actions"><button className="primary" disabled={!ids.length}>Review posting</button></div>
    </form>
    {review && <Confirm title="Release selected remnants?" onClose={() => { setReview(null); setError(''); }} busy={busy} error={error} onConfirm={() => {
      if (busy) return;
      setBusy(true);
      try {
        perform(service => service.releaseRemnants(draft), 'Selected remnants released.');
        setReview(null); setIds([]); setFields(releaseFields());
      } catch (failure) { setError(failure.message); }
      finally { setBusy(false); }
    }}>
      <p>{review.reference}</p>
      <ul>{review.lines.map(line => <li key={line.id}>{line.remnantCode} · {dimensionsLabel(line.material)} · {line.location}</li>)}</ul>
    </Confirm>}
    <section className="panel spaced"><h2>Remnant Stock Out history</h2><EventsTable events={data.materialEvents.filter(row => row.kind === 'remnant-out').reverse()} /></section>
  </Page>;
}
