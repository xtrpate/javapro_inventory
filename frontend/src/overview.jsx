import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';

export function Dashboard() {
  const state = useData('/dashboard');
  const history = useData('/movements');
  return <Page title="Dashboard" detail="Raw materials inventory">
    <Data state={state}>{data => <>
      <div className="metrics">
        {[['Products', data.products, '/products'], ['Needs reorder', data.needs_reorder, '/stock?status=Reorder'],
          ['Out of stock', data.out_of_stock, '/stock?status=Out+of+Stock'],
          ['Posted movements', data.activity.reduce((sum, row) => sum + Number(row.total), 0), '/movements']]
          .map(([label, value, link]) => <Link key={label} className="metric" to={link}><span>{label}</span><strong>{number(value)}</strong></Link>)}
      </div>
      <div className="panel spaced"><h2>Inventory activity</h2>
        <div className="bars">
          {Object.entries(movementNames).map(([kind, label]) => {
            const value = Number(data.activity.find(row => row.kind === kind)?.total ?? 0);
            const max = Math.max(1, ...data.activity.map(row => Number(row.total)));
            return <div className="bar" key={kind}><span>{label}</span><meter aria-label={label} min="0" max={max} value={value} />
              <strong>{number(value)}</strong></div>;
          })}
        </div>
      </div>
    </>}</Data>
    <section className="panel spaced"><div className="section-heading"><h2>Recent movements</h2><Link to="/movements">View history</Link></div>
      <Data state={history}>{data => <Table label="Recent movements" columns={['Movement','Type','Posted by','Posted at']}
        rows={data.movements.slice(0, 5).map(row => ({ key: row.id, cells: [
          '#' + row.id, movementNames[row.kind], row.username, displayDate(row.created_at),
        ] }))} />}</Data>
    </section>
  </Page>;
}

export function Stock() {
  const [params, setParams] = useSearchParams();
  const location = params.get('location') || '';
  const status = params.get('status') || '';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('sku');
  const [page, setPage] = useState(1);
  const lookup = useData('/lookups');
  const state = useData('/stock' + (location ? '?location=' + encodeURIComponent(location) : ''));
  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    return (state.data ?? []).filter(row =>
      (!status || (status === 'Reorder' ? row.reorder_level != null && Number(row.quantity) <= row.reorder_level : row.status === status)) &&
      (!query || (row.sku + ' ' + row.name).toLowerCase().includes(query)),
    ).sort((left, right) => sort === 'name' ? left.name.localeCompare(right.name) :
      sort === 'quantity' ? Number(left.quantity) - Number(right.quantity) : left.sku.localeCompare(right.sku));
  }, [state.data, q, sort, status]);
  function change(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key === 'location') next.delete('status');
    setParams(next); setPage(1);
  }
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / 25)));
  return <Page title="Stock Levels" detail={location ? 'Location balances in pieces.' : 'Balances and reorder levels across all locations.'}>
    <div className="panel">
      <div className="filters">
        <label>Search<input type="search" value={q} onChange={event => { setQ(event.target.value); setPage(1); }} placeholder="SKU or product" /></label>
        <label>Location<select value={location} onChange={event => change('location', event.target.value)}>
          <option value="">All locations</option>
          {lookup.data?.locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Status<select value={status} onChange={event => change('status', event.target.value)}>
          <option value="">All statuses</option>
          {!location && <><option>Reorder</option><option>Low Stock</option></>}
          <option>In Stock</option><option>Out of Stock</option>
        </select></label>
        <label>Sort by<select value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
          <option value="sku">SKU</option><option value="name">Product name</option><option value="quantity">Lowest stock first</option>
        </select></label>
      </div>
      <Notice error={lookup.error} />
      <Data state={state}>{() => <>
        <Table label="Current stock levels" columns={location ? ['SKU','Product','Pieces','Status'] : ['SKU','Product','Pieces','Reorder level','Status']}
          rows={rows.slice((currentPage - 1) * 25, currentPage * 25).map(row => ({
            key: row.id, cells: [<ProductLink id={row.id} back={'/stock' + (params.size ? '?' + params : '')}>{row.sku}</ProductLink>,
              row.name, number(row.quantity), ...(location ? [] : [row.reorder_level]), <Badge>{row.status}</Badge>],
          }))} />
        {rows.length > 25 && <Pager page={currentPage} hasNext={currentPage * 25 < rows.length} onChange={setPage} />}
      </>}</Data>
    </div>
  </Page>;
}

export function History({ admin }) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const state = useData('/movements?page=' + page);
  async function reverse() {
    if (!reason.trim()) { setError('Enter a reason for the reversal.'); return; }
    setBusy(true); setError('');
    try {
      const result = await api('/movements/' + selected.id + '/reverse', { method: 'POST', body: {
        reason: reason.trim(), requestId: selected.requestId,
      } });
      setMessage('Reversal #' + result.id + ' posted.');
      setSelected(null); setPage(1); state.retry();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <Page title="Movements" detail="Review posted transactions and their audit history.">
    <Notice message={message} />
    <div className="panel">
      <Data state={state}>{data => <>
        <Table label="Movement history" columns={['Movement','Effective date','Reference','Posted by','Details']}
          rows={data.movements.map(row => ({ key: row.id, cells: [
            <div><strong>#{row.id}</strong><div className="muted">{movementNames[row.kind]}</div></div>,
            row.kind === 'opening' ? row.effective_at.slice(0, 10) : displayDate(row.effective_at),
            row.reference || null, row.username,
            <details><summary>View {row.lines.length} {row.lines.length === 1 ? 'line' : 'lines'}</summary>
              <ul>{row.lines.map((line, index) => <li key={index}>{line.sku} · {line.location} · {line.quantity_delta > 0 ? '+' : ''}{line.quantity_delta}</li>)}</ul>
              {row.reason && <p>{row.reason}</p>}
              {row.reversal_of && <p>Reverses #{row.reversal_of}</p>}
              {row.reversed_by && <p>Reversed by #{row.reversed_by}</p>}
              {admin && !row.reversed_by && !row.reversal_of && <button onClick={() => {
                setSelected({ id: row.id, requestId: crypto.randomUUID() }); setReason(''); setError('');
              }}>Reverse movement</button>}
            </details>,
          ] }))} />
        {(data.hasNext || page > 1) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
      </>}</Data>
    </div>
    {selected && <Confirm title={'Reverse movement #' + selected.id + '?'} onClose={() => setSelected(null)}
      onConfirm={reverse} busy={busy} error={error}>
      <p>The original movement stays in history and an offsetting movement is posted.</p>
      <label>Reason<textarea required maxLength="500" value={reason} onChange={event => setReason(event.target.value)} /></label>
    </Confirm>}
  </Page>;
}

function exportReport(rows) {
  const sanitize = value => {
    const text = String(value ?? '');
    const safe = /^[\s]*[=+@-]/.test(text) && typeof value === 'string' ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const csv = [['SKU','Product','Location','Balance','Ledger','Difference'], ...rows.map(row => [
    row.sku,row.name,row.location,Number(row.balance),Number(row.ledger_quantity),Number(row.balance) - Number(row.ledger_quantity),
  ])].map(row => row.map(sanitize).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'javapro-stock-reconciliation.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Reports() {
  const state = useData('/reports/reconciliation');
  const discrepancies = state.data?.filter(row => Number(row.balance) !== Number(row.ledger_quantity)).length;
  return <Page title="Reports" action={state.data?.length > 0 && <button className="primary" onClick={() => exportReport(state.data)}>Export CSV</button>}>
    <div className="panel"><h2>Stock reconciliation</h2>
      <Data state={state}>{rows => <>
        {rows.length > 0 && <Notice message={discrepancies + ' ' + (discrepancies === 1 ? 'discrepancy' : 'discrepancies')} />}
        <Table label="Stock reconciliation" columns={['SKU','Product','Location','Balance','Ledger','Difference']}
          rows={rows.map(row => ({ key: row.sku + ':' + row.location, cells: [
            row.sku,row.name,row.location,number(row.balance),number(row.ledger_quantity),
            number(Number(row.balance) - Number(row.ledger_quantity)),
          ] }))} />
      </>}</Data>
    </div>
  </Page>;
}
