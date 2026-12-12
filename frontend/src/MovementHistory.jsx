import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from './api.js';
import { Badge, Data, Page, Pager, Table, displayDate, number } from './ui.jsx';
import { InventorySummary } from './InventorySummary.jsx';
import { transactionTypes } from '../../shared/inventory-reports.js';
import './material-returns.css';

const metrics = [
  ['total', 'Total Movements', 'All posted inventory transactions'],
  ['stockIn', 'Stock In', 'Incoming inventory transactions'],
  ['stockOut', 'Stock Out', 'Issued inventory transactions'],
  ['returns', 'Material Returns', 'Returned inventory transactions'],
];
const options = Object.entries(transactionTypes).filter(([type]) => type !== 'excel');
const emptyFilters = { q: '', kind: '', from: '', to: '', user: '' };
const formatQuantity = value => (value > 0 ? '+' : '') + number(value);

export function History({ productId }) {
  return productId ? <section className="spaced inventory-activity" aria-label="Product movement history">
    <h3>Product movement history</h3><MovementTable productId={productId} />
  </section> : <MovementsPage />;
}

function MovementsPage() {
  const summary = useData('/movements/summary');
  return <Page title="Movements" detail="Review inventory transactions, track stock movements, and inspect posted transaction history.">
    <div className="stack inventory-dashboard inventory-activity">
      <InventorySummary label="Movement summary" metrics={metrics} summary={summary} />
      <section className="panel stack" aria-label="Movement History">
        <h2>Movement History</h2><MovementTable />
      </section>
    </div>
  </Page>;
}

function MovementTable({ productId }) {
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(null);
  const instance = useId();
  const params = new URLSearchParams({ page, ...(!productId ? filters : { productId }) });
  const history = useData('/movements/history?' + params);
  const filtered = Object.values(filters).some(value => value.trim() !== '');

  function update(nextFilters, nextPage = 1) {
    setFilters(nextFilters);
    setPage(nextPage);
    setExpanded(null);
  }
  const change = key => event => update({ ...filters, [key]: event.target.value });

  return <>
    {!productId && <div className="filters return-filters movement-filters">
      <label>Search movements<input type="search" maxLength={120} value={filters.q} onChange={change('q')}
        placeholder="Reference, product name, SKU, or processed by" /></label>
      <label>Movement Type<select aria-label="Movement Type" value={filters.kind} onChange={change('kind')}>
        <option value="">All movement types</option>
        {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Date From<input type="date" value={filters.from} onChange={change('from')} /></label>
      <label>Date To<input type="date" value={filters.to} onChange={change('to')} /></label>
      <label>Processed By<input type="search" maxLength={120} value={filters.user} onChange={change('user')} placeholder="Name or username" /></label>
      <button className="clear-activity-filters" type="button" onClick={() => update(emptyFilters)} disabled={!filtered}>Clear Filters</button>
    </div>}
    <Data state={history}>{data => <>
      <Table className="return-table" label={productId ? 'Product movements' : 'Inventory movements'} showEmptyHeader
        empty={filtered ? 'No movements match the selected filters.' : 'No inventory movements have been recorded.'}
        columns={['Reference No.', 'Movement Type', 'Transaction Date', 'Processed By', 'Total Lines', 'Details']}
        rows={data.movements.map(row => {
          const open = expanded === row.id;
          const target = instance + '-movement-' + row.id;
          const reference = row.reference || '#' + row.id;
          return { key: row.id, cells: [
            reference, <Badge>{transactionTypes[row.kind] || row.kind.replaceAll('_', ' ')}</Badge>,
            displayDate(row.effective_at), row.processed_by, number(row.lineCount),
            <button type="button" className="return-action" aria-expanded={open} aria-controls={open ? target : undefined}
              onClick={() => setExpanded(open ? null : row.id)}>
              {open ? 'Hide Details' : row.lineCount ? 'View ' + number(row.lineCount) + (row.lineCount === 1 ? ' line' : ' lines') : 'View Details'}
            </button>,
          ], detail: open && <MovementDetails key={row.id} target={target} reference={reference} id={row.id} productId={productId} /> };
        })} />
      {(data.hasNext || page > 1) && <Pager page={page} hasNext={data.hasNext} onChange={value => update(filters, value)} />}
    </>}</Data>
  </>;
}

function MovementDetails({ id, target, reference, productId }) {
  const [page, setPage] = useState(1);
  const state = useData('/movements/' + id + '/lines?' + new URLSearchParams({ page, ...(productId && { productId }) }));
  return <section className="stack" id={target} aria-label={'Details for ' + reference}>
    <Data state={state}>{row => <>
      {row.reason && <p><strong>Purpose / Reason</strong> {row.reason}</p>}
      <Table className="return-table" label={'Transaction lines for ' + reference} showEmptyHeader
        empty="No stock balance lines were recorded for this movement."
        columns={['SKU', 'Product Name', 'Storage Location', 'Movement Quantity', 'Unit', 'Stock Before', 'Stock After', 'Remarks']}
        rows={row.lines.map(line => ({ key: line.id, cells: [line.sku, line.name, line.location, formatQuantity(line.quantity_delta),
          line.stock_unit, line.stock_before == null ? null : number(line.stock_before),
          line.stock_after == null ? null : number(line.stock_after), line.remarks || null] }))} />
      {(row.hasNext || page > 1) && <Pager page={page} hasNext={row.hasNext} onChange={setPage} />}
      {row.remnants.map(remnant => <p key={remnant.id + ':' + remnant.event}>
        <Link to={'/remnants/' + remnant.id}>{remnant.code}</Link> · {remnant.event}
      </p>)}
      {row.unusableItems.map(item => <p key={item.id}>{item.sku} · {item.name} · Quantity scrapped {number(item.quantity)} {item.stock_unit}</p>)}
      {row.remarks && <p><strong>Remarks</strong> {row.remarks}</p>}
      {row.reversal_of && <p>Reverses #{row.reversal_of}</p>}
      {row.reversed_by && <p>Reversed by #{row.reversed_by}</p>}
    </>}</Data>
  </section>;
}
