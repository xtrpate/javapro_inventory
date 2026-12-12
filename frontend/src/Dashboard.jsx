import { Link } from 'react-router-dom';
import { useData } from './api.js';
import { AddProductButton, Data, Page, Table, displayDate, movementNames } from './ui.jsx';
import './dashboard.css';

const numeric = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const percent = new Intl.NumberFormat('en-PH', { style: 'percent', maximumFractionDigits: 1 });
const statuses = [
  ['healthy', 'In Stock', 'Healthy Stock'],
  ['low', 'Low Stock', 'Need Attention'],
  ['out', 'Out of Stock', 'Urgent'],
  ['notInitialized', 'Not Initialized', 'Not Initialized'],
];

export function Metric({ title, value, children, tone = '' }) {
  return <article className={'metric dashboard-metric ' + tone}>
    <h2>{title}</h2><div className="dashboard-value">{value}</div><div className="dashboard-description">{children}</div>
  </article>;
}

function Categories({ rows }) {
  const largest = Number(rows[0]?.value ?? 0);
  return <section className="panel" aria-labelledby="dashboard-categories">
    <h2 id="dashboard-categories">Inventory by Category</h2>
    {rows.length ? <ul className="category-values" tabIndex={0} aria-label="Category inventory values">
      {rows.map(row => <li key={row.id ?? 'uncategorized'}>
        <div className="category-heading"><strong>{row.name}</strong><strong>{currency.format(row.value)}</strong></div>
        <div className="category-bar" aria-hidden="true"><div style={{ width: (largest ? Number(row.value) / largest * 100 : 0) + '%' }} /></div>
        <small>{numeric.format(row.products)} products · {row.quantities.map(({ unit, quantity }) => numeric.format(BigInt(quantity)) + ' ' + unit).join(' · ')}
          {row.missingCosts > 0 && ' · ' + numeric.format(row.missingCosts) + ' missing unit cost'}</small>
      </li>)}
    </ul> : <p className="empty">No active products to group by category.</p>}
  </section>;
}

function Distribution({ counts, total }) {
  let offset = 0;
  return <section className="panel" aria-labelledby="dashboard-distribution">
    <h2 id="dashboard-distribution">Stock Status Distribution</h2>
    {total ? <div className="stock-pie-layout">
      <svg viewBox="0 0 204 204" role="group" aria-label="Stock status pie chart" className="stock-pie">
        {statuses.map(([key, label]) => {
          const count = counts[key];
          if (!count) return null;
          const start = offset / total * 2 * Math.PI;
          offset += count;
          const end = offset / total * 2 * Math.PI;
          const point = angle => (102 + 98 * Math.sin(angle)) + ' ' + (102 - 98 * Math.cos(angle));
          const description = label + ': ' + numeric.format(count) + ' (' + percent.format(count / total) + ')';
          const tooltip = <title>{description}</title>;
          const props = { tabIndex: 0, 'aria-label': description, className: key };
          return count === total
            ? <circle key={key} cx="102" cy="102" r="98" {...props}>{tooltip}</circle>
            : <path key={key} d={`M 102 102 L ${point(start)} A 98 98 0 ${count > total / 2 ? 1 : 0} 1 ${point(end)} Z`} {...props}>{tooltip}</path>;
        })}
      </svg>
      <ul className="stock-legend">{statuses.map(([key, label]) => <li key={key}>
        <span className={key} aria-hidden="true" /><span>{label}</span>
        <strong>{numeric.format(counts[key])}</strong><small>{percent.format(counts[key] / total)}</small>
      </li>)}</ul>
    </div> : <p className="empty">No active products to classify.</p>}
    <dl className="stock-summaries">{statuses.map(([key, , label]) => <div key={key}>
      <dt>{label}</dt><dd>{numeric.format(counts[key])}</dd>
    </div>)}</dl>
  </section>;
}

export function Dashboard({ admin }) {
  const summary = useData('/dashboard');
  return <Page title="Dashboard" action={admin && <AddProductButton back="/" />}>
    <Data state={summary}>{data => <div className="stack inventory-dashboard">
      <section className="dashboard-kpis" aria-label="Inventory key metrics">
        <Metric title="Total Products" value={numeric.format(data.products)}>Registered products</Metric>
        <Metric title="Low Stock Alerts" value={numeric.format(data.distribution.low)} tone="low">Products at reorder level</Metric>
        <Metric title="Out of Stock" value={numeric.format(data.distribution.out)} tone="out">Products with no stock</Metric>
        <Metric title="Total Value" value={data.missingCosts > 0 && data.pricedStock === 0 ? '—' : currency.format(data.totalValue)}>Current inventory value
          {data.missingCosts > 0 && <small>Incomplete · {numeric.format(data.missingCosts)} stocked products missing unit cost</small>}
        </Metric>
        <Metric title="Avg Stock Level" value={data.averages.length ? <ul className="dashboard-averages">{data.averages.map(row =>
          <li key={row.unit}>{numeric.format(row.average)} <small>{row.unit}</small></li>)}</ul> : '—'}>Average per initialized product</Metric>
        <Metric title="Stock Health" value={data.stockHealth == null ? '—' : percent.format(data.stockHealth / 100)} tone="healthy">Healthy share of initialized products</Metric>
        <Metric title="Available Remnants" value={numeric.format(data.availableRemnants)}>Reusable material remnants</Metric>
        <Metric title="Returned Products" value={numeric.format(data.returnedProducts)}>Products with posted returns</Metric>
      </section>
      <div className="dashboard-analytics">
        <Categories rows={data.categories} />
        <Distribution counts={data.distribution} total={data.products} />
      </div>
      <section className="panel"><div className="section-heading"><h2>Recent Movement History</h2><Link to="/movements">View history</Link></div>
        <Table label="Recent movement history" empty="No recent movements found." columns={['Reference No.', 'Movement Type', 'Processed By', 'Posted At']}
          rows={data.recentMovements.map(row => ({ key: row.id, cells: [
            row.reference || '#' + row.id,
            movementNames[row.kind] || row.kind.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase()),
            row.username, displayDate(row.created_at),
          ] }))} />
      </section>
    </div>}</Data>
  </Page>;
}
