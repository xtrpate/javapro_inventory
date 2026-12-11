import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';

const movementLabel = kind => movementNames[kind] || kind.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());

export function Dashboard() {
  const summary = useData('/dashboard');
  const history = useData('/movements');
  const unavailable = ['Low-stock products', 'Out-of-stock products', 'Available remnants', 'Unread alerts'];
  return <Page title="Dashboard" detail="Current catalogue and recorded inventory activity.">
    <div className="stack">
      <Data state={summary}>{data => <>
        <div className="metrics">
          <Link className="metric" to="/products"><span>Registered products</span><strong>{number(data.products)}</strong></Link>
          <Link className="metric" to="/inventory"><span>Available full-sized stock</span>
            {data.stock.length ? <ul className="metric-data" aria-label="Available quantities by unit">
              {data.stock.map(row => <li key={row.unit}>{number(row.quantity)} {row.unit}</li>)}
            </ul> : <span className="integration-status">No stock balances recorded.</span>}</Link>
          <Link className="metric" to="/movements"><span>Posted movements</span>
            <strong>{number(data.activity.reduce((sum, row) => sum + BigInt(row.total), 0n))}</strong></Link>
          {unavailable.map(label => <div className="metric" key={label}><span>{label}</span>
            <span className="integration-status">Integration pending</span></div>)}
        </div>
        <section className="panel"><h2>Inventory activity</h2>
          {data.activity.length ? <div className="bars">
            {data.activity.map(row => <div className="bar" key={row.kind}><span>{movementLabel(row.kind)}</span>
              <meter aria-label={movementLabel(row.kind)} min="0" max={Math.max(1, ...data.activity.map(item => Number(item.total)))} value={row.total} />
              <strong>{number(row.total)}</strong></div>)}
          </div> : <p className="empty">No movements have been posted.</p>}
        </section>
      </>}</Data>
      <section className="panel"><div className="section-heading"><h2>Recent movements</h2><Link to="/movements">View history</Link></div>
        <Data state={history}>{data => <Table label="Recent movements" empty="No recent movements found." columns={['Reference No.','Movement Type','Processed By','Posted at']}
          rows={data.movements.slice(0, 5).map(row => ({ key: row.id,
            cells: [row.reference || '#' + row.id, movementLabel(row.kind), row.username, displayDate(row.created_at)],
          }))} />}</Data>
      </section>
    </div>
  </Page>;
}

export function Stock() {
  const [params, setParams] = useSearchParams();
  const location = params.get('location') || '';
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const lookup = useData('/lookups');
  const state = useData('/stock' + (location ? '?location=' + encodeURIComponent(location) : ''));
  return <Page title="Main Inventory" detail="Recorded stock balances by product and storage location.">
    <div className="panel">
      <div className="filters">
        <label>Search<input type="search" value={q} onChange={event => { setQ(event.target.value); setPage(1); }} placeholder="SKU or product" /></label>
        <label>Storage Location<select aria-label="Storage Location" value={location} onChange={event => {
          setParams(event.target.value ? { location: event.target.value } : {});
          setPage(1);
        }}><option value="">All locations</option>
          {lookup.data?.locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </div>
      <Notice error={lookup.error} />
      <Data state={state}>{balances => {
        const query = q.trim().toLowerCase();
        const rows = balances.filter(row => (row.sku + ' ' + row.name).toLowerCase().includes(query));
        return <>
          <Table label="Recorded stock balances" empty={balances.length ? 'No stock balances match the search.' : 'No stock balances have been recorded for this selection.'}
            columns={['SKU','Product Name','Storage Location','Quantity','Stock Unit']}
            rows={rows.slice((page - 1) * 25, page * 25).map(row => ({ key: row.id + ':' + row.location_id,
              cells: [<ProductLink id={row.id} back={'/inventory' + (params.size ? '?' + params : '')}>{row.sku}</ProductLink>,
                row.name, row.location, number(row.quantity), row.stock_unit],
            }))} />
          {rows.length > 25 && <Pager page={page} hasNext={rows.length > page * 25} onChange={setPage} />}
        </>;
      }}</Data>
    </div>
  </Page>;
}

export function History() {
  const [page, setPage] = useState(1);
  const state = useData('/movements?page=' + page);
  return <Page title="Movements" detail="Review posted transactions and their audit history.">
    <div className="panel">
      <Data state={state}>{data => <>
        <Table label="Movement history" empty="No movements have been posted." columns={['Reference No.','Movement Type','Transaction Date','Processed By','Details']}
          rows={data.movements.map(row => ({ key: row.id, cells: [row.reference || '#' + row.id, movementLabel(row.kind),
            displayDate(row.effective_at), row.username,
            <details><summary>View {row.lines.length} {row.lines.length === 1 ? 'line' : 'lines'}</summary>
              <ul>{row.lines.map(line => <li key={line.sku + ':' + line.location}>{line.sku} · {line.location} · {line.quantity_delta > 0 ? '+' : ''}{line.quantity_delta}
                {line.stock_before != null && <> · Stock Before {number(line.stock_before)} · Stock After {number(line.stock_after)}</>}</li>)}</ul>
              {row.reason && <p>{row.reason}</p>}
              {row.reversal_of && <p>Reverses #{row.reversal_of}</p>}
              {row.reversed_by && <p>Reversed by #{row.reversed_by}</p>}
            </details>,
          ] }))} />
        {(data.hasNext || page > 1) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
      </>}</Data>
      <p className="integration-status">Integration pending for new postings and reversals.</p>
    </div>
  </Page>;
}

const difference = row => BigInt(row.balance) - BigInt(row.ledger_quantity);

function exportReport(rows) {
  const sanitize = value => {
    const text = String(value ?? '');
    const safe = /^\s*[=+@-]/.test(text) && typeof value === 'string' ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const csv = [['SKU','Product','Location','Balance','Ledger','Difference'], ...rows.map(row => [
    row.sku,row.name,row.location,BigInt(row.balance),BigInt(row.ledger_quantity),difference(row),
  ])].map(row => row.map(sanitize).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'javapro-stock-reconciliation.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Reports() {
  const state = useData('/reports/reconciliation');
  return <Page title="Reports" action={<button className="primary" disabled={!state.data?.length} onClick={() => exportReport(state.data)}>Export CSV</button>}>
    <div className="panel stack"><h2>Stock reconciliation</h2>
      <Data state={state}>{rows => <Table label="Stock reconciliation" empty="No recorded stock balances to reconcile."
        columns={['SKU','Product Name','Storage Location','Balance','Ledger','Difference']}
        rows={rows.map(row => ({ key: row.sku + ':' + row.location,
          cells: [row.sku,row.name,row.location,number(row.balance),number(row.ledger_quantity),number(difference(row))],
        }))} />}</Data>
      <p className="integration-status">Integration pending for additional reports and workbook exports.</p>
    </div>
  </Page>;
}
