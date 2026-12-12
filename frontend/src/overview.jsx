import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useData } from './api.js';
import { Data, Notice, Page, Pager, ProductLink, Table, displayDate, movementNames, number } from './ui.jsx';

const movementLabel = kind => movementNames[kind] || kind.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());

export { Dashboard } from './Dashboard.jsx';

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

export function History({ productId }) {
  const [page, setPage] = useState(1);
  const state = useData('/movements?page=' + page + (productId ? '&productId=' + productId : ''));
  const table = <>
      <Data state={state}>{data => <>
        <Table label="Movement history" empty="No movements have been posted." columns={['Reference No.','Movement Type','Transaction Date','Processed By','Details']}
          rows={data.movements.map(row => ({ key: row.id, cells: [row.reference || '#' + row.id, movementLabel(row.kind),
            displayDate(row.effective_at), row.username,
            <details><summary>{row.lines.length ? 'View ' + row.lines.length + (row.lines.length === 1 ? ' line' : ' lines') : 'View Details'}</summary>
              <ul>{row.lines.map(line => <li key={line.id ?? line.sku + ':' + line.location}>{line.sku}{line.name && ' · ' + line.name} · {line.location} · {line.quantity_delta > 0 ? '+' : ''}{line.quantity_delta}
                {line.stock_unit && ' ' + line.stock_unit}
                {line.stock_before != null && <> · Stock Before {number(line.stock_before)} · Stock After {number(line.stock_after)}</>}</li>)}</ul>
              {row.reason && <p>{row.reason}</p>}
              {row.remnants?.map(remnant => <p key={remnant.id + ':' + remnant.event}>
                <Link to={'/remnants/' + remnant.id}>{remnant.code}</Link> · {remnant.event}
              </p>)}
              {row.unusableItems?.map(item => <p key={item.id}>{item.sku} · {item.name} · Quantity scrapped {number(item.quantity)} {item.stock_unit}</p>)}
              {row.remarks && <p>{row.remarks}</p>}
              {row.reversal_of && <p>Reverses #{row.reversal_of}</p>}
              {row.reversed_by && <p>Reversed by #{row.reversed_by}</p>}
            </details>,
          ] }))} />
        {(data.hasNext || page > 1) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
      </>}</Data>
  </>;
  return productId ? <section className="spaced" aria-label="Product movement history">
    <h3>Product movement history</h3>{table}
  </section> : <Page title="Movements" detail="Review posted transactions and their audit history.">
    <div className="panel">{table}</div>
  </Page>;
}

export function StockInHistory({ kind = 'in' }) {
  const [page, setPage] = useState(1);
  const state = useData('/movements?kind=' + kind + '&page=' + page);
  const receiving = kind === 'in';
  const title = movementNames[kind];
  return <section className="panel spaced" aria-labelledby={kind + '-history'}>
    <h2 id={kind + '-history'}>{title} History</h2>
    <Data state={state}>{data => <>
      <Table label={title + ' transactions'} empty={'No ' + title + ' transactions have been posted.'}
        columns={['Reference No.', 'Transaction Date', 'SKU', 'Product Name', receiving ? 'Quantity Received' : 'Quantity Issued',
          'Unit', 'Storage Location', ...(receiving ? ['Unit Cost'] : []), 'Recorded By', 'Transaction Status']}
        rows={data.movements.flatMap(row => row.lines.map(line => ({ key: line.id, cells: [
          row.reference || '#' + row.id, displayDate(row.effective_at), line.sku, line.name,
          number(Math.abs(line.quantity_delta)), line.stock_unit, line.location, ...(receiving ? [line.unit_cost] : []), row.reversed_by ? 'Reversed' : 'Posted',
        ] })))} />
      {(data.hasNext || page > 1) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
    </>}</Data>
  </section>;
}
