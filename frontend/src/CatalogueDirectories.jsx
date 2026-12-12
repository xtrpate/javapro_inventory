import { useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Pager, Table, number, recordChange } from './ui.jsx';
import { InventorySummary } from './InventorySummary.jsx';
import './material-returns.css';
import './catalogue-directories.css';

const directory = {
  categories: { title: 'Categories', singular: 'Category', heading: 'Category Directory', name: 'Category Name', link: 'category',
    subtitle: 'Organize products into categories and manage catalogue classifications.',
    search: 'Search category name', assigned: 'Assigned Products', unused: 'Unused Categories',
    totalDetail: 'Registered product classifications', activeDetail: 'Categories available for product assignment',
    inactiveDetail: 'Categories currently deactivated', unusedDetail: 'Categories without assigned products',
    empty: 'No categories have been created.', noMatches: 'No categories match the selected filters.',
  },
  locations: { title: 'Locations', singular: 'Location', heading: 'Storage Location Directory', name: 'Location Name', link: 'location',
    subtitle: 'Manage storage locations and review product assignments across the inventory.',
    search: 'Search location name or rack', assigned: 'Default Product Assignments', unused: 'Unassigned Locations',
    totalDetail: 'Registered storage locations', activeDetail: 'Locations available for inventory operations',
    inactiveDetail: 'Locations currently deactivated', unusedDetail: 'No products assigned by default',
    empty: 'No storage locations have been created.', noMatches: 'No locations match the selected filters.',
  },
};

const customerMetrics = [
  ['total', 'Total Customers', 'All registered customer records'],
  ['active', 'Active Customers', 'Customers available for transactions'],
  ['inactive', 'Inactive Customers', 'Customers currently deactivated'],
  ['withTransactions', 'Customers with Transactions', 'Customers with recorded inventory activity'],
];

export function useDirectoryParams() {
  const [params, setParams] = useSearchParams();
  const requested = Number(params.get('page') || 1);
  const page = Number.isInteger(requested) && requested >= 1 && requested <= 100000 ? requested : 1;

  function change(key, value) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: key === 'q' });
  }
  return { params, page, change, clear: () => setParams({}) };
}

export function CatalogueLayout({ title, subtitle, action, metrics, summary, summaryRetry, children }) {
  return <Page title={title} detail={subtitle} action={action}>
    <div className="stack inventory-dashboard inventory-activity catalogue-directory">
      <InventorySummary label={title + ' summary'} metrics={metrics} summary={summary} showRetry={summaryRetry} />
      {children}
    </div>
  </Page>;
}

export function DirectoryFooter({ page, pageSize, total, shown, name, onPageChange, pageOptions, onPageSize }) {
  const first = (page - 1) * pageSize + 1;
  const range = shown === 1 ? number(first) : number(first) + '–' + number(first + shown - 1);
  const noun = total === 1 ? { products: 'product', categories: 'category', locations: 'location' }[name] : name;
  return <div className="directory-footer">
    <p role="status">{shown ? 'Showing ' + range + ' of ' + number(total) + ' ' + noun : number(total) + ' matching ' + noun}</p>
    <div className="directory-pagination">
      {pageOptions && <label>Rows per page<select aria-label="Rows per page" value={pageSize} onChange={onPageSize}>
        {pageOptions.map(size => <option key={size} value={size}>{size}</option>)}
      </select></label>}
      <Pager page={page} hasNext={page * pageSize < total} onChange={onPageChange} />
    </div>
  </div>;
}

export function LookupDirectory({ type, admin }) {
  const config = directory[type];
  const locations = type === 'locations';
  const { params, page, change, clear } = useDirectoryParams();
  const q = params.get('q') || '';
  const status = params.get('status') || '';
  const assignment = params.get('assignment') || '';
  const sort = params.get('sort') || 'name';
  const state = useData('/' + type + '/directory?' + new URLSearchParams({ q, status, assignment, sort, page }), { retainOnRetry: true });
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');
  const metrics = [
    ['total', 'Total ' + config.title, config.totalDetail],
    ['active', 'Active ' + config.title, config.activeDetail],
    ['inactive', 'Inactive ' + config.title, config.inactiveDetail],
    ['unassigned', config.unused, config.unusedDetail],
  ];
  const filtered = Boolean(q.trim() || status || assignment);
  const select = key => event => change(key, event.target.value);
  const open = item => { setMessage(''); setEditing(item); };

  return <CatalogueLayout title={config.title} subtitle={config.subtitle} metrics={metrics}
    summary={{ ...state, data: state.data?.summary }} summaryRetry={false}
    action={admin && <button type="button" className="primary directory-add" onClick={() => open({})}>
      <span aria-hidden="true">+</span>Add {config.singular}
    </button>}>
    <section className="panel stack" aria-label={config.heading}>
      <h2>{config.heading}</h2>
      <Notice message={message} />
      <div className="directory-filters">
        <label>Search {config.title}<input type="search" value={q} maxLength={120} onChange={select('q')} placeholder={config.search} /></label>
        <label>Status<select aria-label="Status" value={status} onChange={select('status')}>
          <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select></label>
        <label>Product Assignment<select aria-label="Product Assignment" value={assignment} onChange={select('assignment')}>
          <option value="">All {type}</option>
          <option value="with">{locations ? 'With default products' : 'With products'}</option>
          <option value="without">{locations ? 'Without default products' : 'Without products'}</option>
        </select></label>
        <label>Sort By<select aria-label="Sort By" value={sort} onChange={select('sort')}>
          <option value="name">Name A–Z</option><option value="name-desc">Name Z–A</option>
          <option value="most">{locations ? 'Most assigned products' : 'Most products'}</option>
          <option value="fewest">{locations ? 'Fewest assigned products' : 'Fewest products'}</option>
        </select></label>
        <button type="button" onClick={clear} disabled={!filtered && sort === 'name'}>Clear Filters</button>
      </div>
      <Data state={state}>{data => <>
        <Table label={config.title + ' directory records'} className="return-table directory-table" showEmptyHeader
          columns={[config.name, config.assigned, ...(locations ? ['Products in Stock'] : []), 'Status', 'Actions']}
          empty={!data.summary.total ? config.empty : config.noMatches}
          rows={data.entries.map(row => {
            const target = '/products?' + new URLSearchParams({ [config.link]: String(row.id) });
            return { key: row.id, cells: [
              <strong>{row.name}</strong>,
              <Link to={target} aria-label={number(row.assigned) + ' ' + (locations ? 'default ' : 'assigned ') + 'products for ' + row.name}>
                {number(row.assigned)}</Link>,
              ...(locations ? [number(row.inStock)] : []), <Badge>{row.active ? 'Active' : 'Inactive'}</Badge>,
              <div className="actions directory-actions">
                <Link className="button return-action" to={target}>{locations ? 'View Default Products' : 'View Products'}</Link>
                {admin && <button className="return-action" type="button" onClick={() => open(row)}>Edit</button>}
              </div>,
            ] };
          })} />
        <DirectoryFooter page={page} pageSize={data.pageSize} total={data.total} shown={data.entries.length} name={type}
          onPageChange={value => change('page', value)} />
      </>}</Data>
    </section>
    {editing && <LookupDialog type={type} item={editing} onClose={() => setEditing(null)} onSaved={value => {
      setEditing(null); setMessage(value); state.retry();
    }} />}
  </CatalogueLayout>;
}

function LookupDialog({ type, item, onClose, onSaved }) {
  const config = directory[type];
  const editing = item.id != null;
  const [name, setName] = useState(item.name || '');
  const [active, setActive] = useState(Boolean(item.active));
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState('');
  const [busy, setBusy] = useState(false);
  const fieldRef = useRef(null);
  const inFlight = useRef(false);
  const formId = useId();
  const errorId = useId();
  const title = (editing ? 'Edit ' : 'Add ') + config.singular;

  async function submit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    const trimmed = name.trim();
    setError('');
    setNameError('');
    if (!trimmed || trimmed.length > 120) {
      setNameError('Enter a name with 1 to 120 characters.');
      fieldRef.current.focus();
      return;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      await api('/' + type + (editing ? '/' + item.id : ''), {
        method: editing ? 'PATCH' : 'POST', body: editing ? { name: trimmed, active } : { name: trimmed },
      });
      onSaved((editing ? 'Updated ' : 'Added ') + trimmed + '.');
    } catch (failure) {
      if (failure.status === 409 || failure.field === 'name') {
        setNameError(failure.message);
        fieldRef.current.focus();
      } else setError(failure.message);
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <Confirm title={title} className="lookup-dialog" closeLabel={'Close ' + title} initialFocus={fieldRef}
    formId={formId} error={error} busy={busy} onClose={onClose} pendingLabel="Saving…"
    confirmLabel={editing ? 'Save Changes' : 'Save ' + config.singular}>
    <form className="stack" id={formId} onSubmit={submit} noValidate>
      <label>{config.name}<input ref={fieldRef} value={name} maxLength={120} required readOnly={busy}
        aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? errorId : undefined}
        placeholder={type === 'locations' ? 'Example: Rack A' : undefined}
        onChange={event => { setName(event.target.value); setNameError(''); }} /></label>
      {nameError && <p className="field-error" id={errorId} role="alert">{nameError}</p>}
      {editing && <label>Status<select aria-label="Status" value={String(active)} disabled={busy}
        onChange={event => setActive(event.target.value === 'true')}>
        <option value="true">Active</option><option value="false">Inactive</option>
      </select></label>}
      {editing && active !== Boolean(item.active) &&
        <p className="muted">{recordChange(config.singular, Boolean(item.active), active).message}</p>}
    </form>
  </Confirm>;
}

export function Customers() {
  const pending = useId();
  return <CatalogueLayout title="Customers" metrics={customerMetrics} summary={{ data: {} }}
    subtitle="Manage customer information and review associated material issuance and return activity."
    action={<button type="button" className="primary directory-add" disabled aria-describedby={pending}>
      <span aria-hidden="true">+</span>Add Customer
    </button>}>
    <section className="panel stack" aria-label="Customer Directory">
      <h2>Customer Directory</h2>
      <p className="notice directory-pending" id={pending}><strong>Integration Pending.</strong> Customer records and transaction history will be available once setup is complete.</p>
      <div className="directory-filters">
        <label>Search Customer<input type="search" disabled placeholder="Search customer name, company, or contact information" /></label>
      </div>
      <Table label="Planned customer directory columns" className="return-table directory-table" showEmptyHeader rows={[]}
        columns={['Customer Name', 'Company', 'Contact Person', 'Contact Number', 'Email Address', 'Status', 'Actions']}
        empty="Customer directory preview. Records are unavailable." />
    </section>
  </CatalogueLayout>;
}
