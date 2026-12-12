import { useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Badge, Data, Page, Pager, Table, displayDate } from './ui.jsx';
import { RecordedGeometry } from './MaterialPreview.jsx';
import { RemnantActions } from './RemnantActions.jsx';
import { InventorySummary } from './InventorySummary.jsx';
import { dimensionLabel, productForms } from '../../shared/product-validation.js';
import './material-returns.css';

const statuses = { available: 'Available', issued: 'Issued', consumed: 'Consumed', disposed: 'Disposed', replaced_by_children: 'Replaced by children' };
const formName = form => productForms.find(item => item.id === form)?.name || 'Not provided';
const recorded = row => row.geometry_version === 1 ? row.geometry : null;
const optional = value => value || 'Not provided';
const metrics = [
  ['total', 'Total Remnants', 'All registered material remnants'],
  ['available', 'Available Remnants', 'Remnants ready for reuse'],
  ['issued', 'Issued Remnants', 'Remnants currently issued'],
  ['consumed', 'Consumed Remnants', 'Fully utilized remnants'],
];
const statusButtons = [['', 'All Remnants'], ['available', 'Available'], ['issued', 'Issued'], ['consumed', 'Consumed']];
const activityTypes = { created: 'Created', issued: 'Issued', returned: 'Returned', consumed: 'Consumed',
  disposed: 'Disposed', transferred: 'Transferred', replaced: 'Replaced' };

function RemnantStatus({ row }) {
  return <Badge>{statuses[row.status]}{row.status === 'available' && !row.location_active && ' · Inactive location'}
    {row.status === 'available' && row.product_active === 0 && ' · Inactive product'}</Badge>;
}

export function RemnantInventory() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const status = params.get('status') || '';
  const location = params.get('location') || '';
  const sort = params.get('sort') || 'newest';
  const requested = Number(params.get('page') || 1);
  const page = Number.isInteger(requested) && requested >= 1 && requested <= 100000 ? requested : 1;
  const state = useData('/remnants?' + new URLSearchParams({ q, status, location, sort, page }));
  const summary = useData('/remnants/summary');
  const lookups = useData('/lookups');
  const back = '/remnants' + (params.size ? '?' + params : '');
  function change(key, value) {
    setParams(current => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: key === 'q' });
  }
  const filtered = Boolean(q.trim() || status || location);
  return <Page title="Remnant Inventory" detail="Monitor reusable material remnants, check availability, and track storage locations and usage history.">
    <div className="stack inventory-dashboard inventory-activity">
      <InventorySummary label="Remnant inventory summary" metrics={metrics} summary={summary} />
      <section className="panel stack" aria-label="Remnant Inventory Records">
        <h2>Remnant Inventory Records</h2>
        <div className="return-tabs" role="group" aria-label="Quick availability filters">
          {statusButtons.map(([value, label]) => <button type="button" key={value} aria-pressed={value === status}
            className={value === status ? 'primary' : undefined} onClick={() => change('status', value)}>{label}</button>)}
        </div>
        <div className="filters return-filters">
          <label>Search<input type="search" placeholder="Remnant ID, SKU, material, or reference" maxLength={120} value={q}
            onChange={event => change('q', event.target.value)} /></label>
          <label>Availability<select aria-label="Availability" value={status} onChange={event => change('status', event.target.value)}>
            <option value="">All statuses</option>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Storage Location<select aria-label="Storage Location" value={location} onChange={event => change('location', event.target.value)}>
            <option value="">All locations</option>{lookups.data?.locations.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>
          <label>Sort by<select aria-label="Sort by" value={sort} onChange={event => change('sort', event.target.value)}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="code">Remnant ID</option>
          </select></label>
          <button className="clear-activity-filters" type="button" onClick={() => setParams({})}
            disabled={!filtered && sort === 'newest'}>Clear Filters</button>
        </div>
        {lookups.error && <Data state={lookups} />}
        <Data state={state}>{data => <>
          <Table className="return-table remnant-records" label="Remnant inventory" showEmptyHeader
            columns={['Remnant ID', 'SKU', 'Material / Product', 'Dimensions', 'Quantity', 'Storage Location', 'Availability',
              'Date Recorded', 'Actions']}
            empty={filtered ? 'No remnants match the selected filters.' : 'No remnants have been recorded.'}
            rows={data.remnants.map(row => {
              const dimensions = recorded(row)?.dimensions;
              const target = '/remnants/' + row.id;
              return { key: row.id, cells: [
                <div className="activity-reference"><Link to={target} state={{ back }}>{row.code}</Link>
                  {row.return_reference && <small>{row.return_reference}</small>}</div>, row.sku,
                <div className="activity-product">{row.name}<small>{[formName(row.material_form), row.material_grade].filter(Boolean).join(' · ')}</small></div>,
                dimensions ? <ul className="activity-dimensions">
                  {Object.entries(dimensions).map(([key, value]) =>
                    <li key={key}>{dimensionLabel(row.material_form, key)} {value} mm</li>)}
                </ul> : 'Not provided',
                '1 remnant',
                row.location, <RemnantStatus row={row} />, displayDate(row.created_at),
                <Link className="button return-action" to={target} state={{ back }}
                  aria-label={'View Details for ' + row.code}>View Details</Link>,
              ] };
            })} />
          {(page > 1 || data.hasNext) && <Pager page={page} hasNext={data.hasNext} onChange={value => change('page', value)} />}
        </>}</Data>
      </section>
      <RemnantActivity back={back} />
    </div>
  </Page>;
}

function RemnantActivity({ back }) {
  const [q, setQuery] = useState('');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const state = useData('/remnants/activity?' + new URLSearchParams({ q, type, page }));
  return <section className="panel stack" aria-label="Remnant Activity History">
    <h2>Remnant Activity History</h2>
    <div className="filters return-filters">
      <label>Search activity history<input type="search" maxLength={120} value={q} placeholder="Reference, remnant ID, SKU, or processed by"
        onChange={event => { setQuery(event.target.value); setPage(1); }} /></label>
      <label>Activity Type<select aria-label="Activity Type" value={type}
        onChange={event => { setType(event.target.value); setPage(1); }}>
        <option value="">All activity types</option>
        {Object.entries(activityTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>
    <Data state={state}>{data => <>
      <Table className="return-table return-history-table" label="Recorded remnant activity" showEmptyHeader
        columns={['Reference No.', 'Remnant ID', 'Material / Product', 'Activity Type', 'Quantity', 'Processed By', 'Transaction Date']}
        empty={q.trim() || type ? 'No remnant activity matches the selected filters.' : 'No remnant activity has been recorded.'}
        rows={data.events.map(event => ({ key: event.id, cells: [event.reference,
          <Link to={'/remnants/' + event.remnant_id} state={{ back }}>{event.code}</Link>,
          <div className="activity-product">{event.product}<small>{event.sku}</small></div>,
          <Badge>{activityTypes[event.event_type] || event.event_type}</Badge>, '1 remnant', event.processed_by,
          displayDate(event.occurred_at)] }))} />
      {(page > 1 || data.hasNext) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
    </>}</Data>
  </section>;
}

export function RemnantDetails({ admin }) {
  const { id } = useParams();
  const { state: navigation } = useLocation();
  const state = useData('/remnants/' + encodeURIComponent(id));
  return <Page title={state.data?.code || 'Remnant Details'}
    action={<Link className="button" to={navigation?.back || '/remnants'}>Back to Remnant Inventory</Link>}>
    <Data state={state}>{row => {
      const original = row.original_specification;
      const form = productForms.find(item => item.id === original?.material_form);
      return <div className="stack">
        <section className="panel"><h2>Remnant geometry</h2>
          <dl className="specs">
            <div><dt>Original product</dt><dd>{row.sku} · {row.name}</dd></div>
            <div><dt>Material form</dt><dd>{formName(row.material_form)}</dd></div>
            <div><dt>Grade</dt><dd>{optional(row.material_grade)}</dd></div>
            <div><dt>Storage location</dt><dd>{row.location}</dd></div>
            <div><dt>Availability</dt><dd><RemnantStatus row={row} /></dd></div>
            <div><dt>Created</dt><dd>{displayDate(row.created_at)}</dd></div>
            {row.parent_remnant_id && <div><dt>Parent remnant</dt><dd><Link to={'/remnants/' + row.parent_remnant_id}>View parent remnant</Link></dd></div>}
          </dl>
          <RecordedGeometry geometry={recorded(row)} form={row.material_form} />
        </section>
        {admin && row.status === 'available' && Boolean(row.location_active) && <RemnantActions key={row.id} remnant={row} onPosted={state.retry} />}
        {(row.parent_remnant_id || row.children?.length > 0) && <section className="panel">
          <h2>Remnant lineage</h2>
          {row.parent_remnant_id && row.root_code && <p>Original remnant <Link to={'/remnants/' + row.root_id}>{row.root_code}</Link></p>}
          {row.children?.length > 0 && <ul>{row.children.map(child => <li key={child.id}>
            <Link to={'/remnants/' + child.id}>{child.code}</Link> · {statuses[child.status]}
          </li>)}</ul>}
        </section>}
        <section className="panel"><h2>Original material specifications</h2>
          {form ? <RecordedGeometry geometry={{ shape: form.planar ? 'rectangle' : 'linear', dimensions: original }} form={form.id} />
            : <p>Not provided</p>}
        </section>
        <section className="panel"><h2>Source transaction history</h2>
          <dl className="specs">
            <div><dt>Original Stock Out</dt><dd>{optional(row.issue_reference)}</dd></div>
            <div><dt>Issued date</dt><dd>{displayDate(row.issued_at)}</dd></div>
            <div><dt>Issued piece</dt><dd>{row.piece_number ?? 'Not provided'}</dd></div>
            <div><dt>Source Material Return</dt><dd>{row.return_reference}</dd></div>
            <div><dt>Return date</dt><dd>{displayDate(row.returned_at)}</dd></div>
            <div><dt>Return reason</dt><dd>{optional(row.return_reason)}</dd></div>
          </dl>
          <Table label="Remnant events" columns={['Transaction Date', 'Event', 'Reference No.', 'Processed By', 'Purpose / Reason', 'Customer', 'Remarks']}
            rows={row.events.map(event => ({ key: event.id, cells: [displayDate(event.occurred_at),
              event.event_type.replaceAll('_', ' '), optional(event.reference), event.processed_by,
              optional(event.reason), optional(event.customer_reference), optional(event.remarks)] }))} />
        </section>
      </div>;
    }}</Data>
  </Page>;
}
