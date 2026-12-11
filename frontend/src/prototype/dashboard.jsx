import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import IconAlertTriangle from '@tabler/icons-react/icons/IconAlertTriangle';
import IconArrowBackUp from '@tabler/icons-react/icons/IconArrowBackUp';
import IconHistory from '@tabler/icons-react/icons/IconHistory';
import IconPackageExport from '@tabler/icons-react/icons/IconPackageExport';
import IconPackageImport from '@tabler/icons-react/icons/IconPackageImport';
import IconTrash from '@tabler/icons-react/icons/IconTrash';
import { Badge, Notice, Page, Table, number } from '../ui.jsx';
import { useDemo } from './components.jsx';
import { dashboardActivity, dashboardRange, dashboardSnapshot } from './dashboardData.js';
import { demoDate } from './fixtures.js';
import { displayMeasure } from './materialGeometry.js';
import { stockQuantity } from './stockUnits.js';
import { useDraftState } from './drafts.js';
import { tx } from './transactionLabels.js';
import { MovementQuantity } from './transactionPresentation.jsx';
import './dashboard.css';

const ranges = [
  ['today', 'Today'], ['week', 'Last 7 days'], ['month', 'Last 30 days'],
  ['current', 'This month'], ['all', 'All time'], ['custom', 'Custom date range'],
];
const actions = [
  ['/stock-in', 'Receive Stock'], ['/stock-out', 'Issue Stock'],
  ['/returns', 'Record Material Return'], ['/inventory', 'View Inventory'],
  ['/remnants', 'View Remnant Inventory'],
];
const healthPath = status => '/inventory?tab=full&health=' + encodeURIComponent(status);
const fraction = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthDate = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
const readableDay = date => shortDate.format(new Date(date + 'T00:00:00Z'));
const measureList = list => list.map(([unit, size]) => displayMeasure(unit, size)).join(' · ');
const listSummary = values => values.length <= 3 ? values.join(', ') : values.slice(0, 3).join(', ') + ' +' + (values.length - 3);
const activityIcons = { critical: IconTrash, outgoing: IconPackageExport, healthy: IconArrowBackUp, neutral: IconHistory, navy: IconPackageImport };

function Kpi({ label, value, note, tone, to }) {
  return <Link to={to} className={'inventory-kpi inventory-tone-' + tone}>
    <span className="inventory-kpi-value">{value}</span>
    <span className="inventory-kpi-label">{label}</span>
    <small>{note}</small>
  </Link>;
}

function Distribution({ title, subtitle, rows, empty, links = false }) {
  return <section className="panel inventory-distribution">
    <h2>{title}</h2><p className="inventory-caption">{subtitle}</p>
    {!rows.some(row => row.count > 0) ? <p className="empty">{empty}</p> : <ul className="inventory-bars">
      {rows.map(row => {
        const metadata = number(row.count) + ' · ' + fraction.format(row.percent) + '%';
        return <li key={row.label} className={'inventory-tone-' + (row.tone || 'navy')} title={row.label + ' · ' + metadata}>
          <div>{links ? <Link to={healthPath(row.status)}>{row.label}</Link> : <span>{row.label}</span>}
            <strong>{metadata}</strong></div>
          <span className="inventory-track" aria-hidden="true"><span style={{ width: row.percent + '%' }} /></span>
        </li>;
      })}
    </ul>}
  </section>;
}

function Trends({ trend }) {
  const [hovered, setHovered] = useState(null);
  const [focused, setFocused] = useState(null);
  const data = trend.buckets;
  const selected = data.find(row => row.from === (hovered ?? focused)) ?? data.findLast(row => row.incoming || row.outgoing);
  const high = data.reduce((max, row) => Math.max(max, row.incoming, row.outgoing), 0);
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(high / 4, 1)));
  const step = Math.ceil(Math.max(high / 4, 1) / magnitude) * magnitude;
  const ceiling = step * 4;
  const scale = Array.from({ length: 5 }, (_, index) => (4 - index) * step);
  const incoming = data.reduce((sum, row) => sum + row.incoming, 0);
  const outgoing = data.reduce((sum, row) => sum + row.outgoing, 0);
  const formatTick = row => trend.period.startsWith('month') ? monthDate.format(new Date(row.from + 'T00:00:00Z')) : readableDay(row.from);
  const bucketTitle = row => row.from === row.to ? row.from : row.from + ' to ' + row.to;
  return <section className="panel inventory-trends">
    <div className="section-heading"><div><h2>Full-sized stock movement</h2>
      <p className="inventory-caption">Posted quantities by {trend.period}, counted in each product’s unit. Opening Stock and returns are tracked in Movements.</p>
    </div><div className="inventory-legend"><span><i />Stock In · {number(incoming)} units</span><span><i />Stock Out · {number(outgoing)} units</span></div></div>
    {!selected ? <p className="empty">No full-sized Stock In or Stock Out in this period.</p> : <>
      <p className="inventory-readout"><strong>{bucketTitle(selected)}</strong>
        <span>Stock In <b>{number(selected.incoming)}</b> <small>({number(selected.initial)} initial · {number(selected.other)} other)</small></span>
        <span>Stock Out <b>{number(selected.outgoing)}</b></span></p>
      <div className="inventory-trend-layout">
        <div className="inventory-scale" aria-hidden="true">{scale.map(value => <span key={value}>{number(value)}</span>)}</div>
        <div className="inventory-trend-scroll" role="region" aria-label="Grouped stock movement chart in stock units" tabIndex={0}>
          <div className="inventory-trend-bars" style={{ '--bucket-count': data.length }}>
            {data.map(row => {
              const label = bucketTitle(row) + ' · Stock In ' + number(row.incoming) + ' units, including ' + number(row.initial) +
                ' initial and ' + number(row.other) + ' other · Stock Out ' + number(row.outgoing) + ' units';
              return <div key={row.from} className="inventory-trend-bucket" role="img" tabIndex={0} aria-label={label}
                onMouseEnter={() => setHovered(row.from)} onMouseLeave={() => setHovered(null)}
                onFocus={() => setFocused(row.from)} onBlur={() => setFocused(null)}>
                <div className="inventory-bar-pair" aria-hidden="true">
                  <i style={{ height: row.incoming / ceiling * 100 + '%' }} />
                  <i style={{ height: row.outgoing / ceiling * 100 + '%' }} />
                </div>
                <span aria-hidden="true">{formatTick(row)}</span>
              </div>;
            })}
          </div>
        </div>
      </div>
    </>}
  </section>;
}

function StockAlerts({ alerts, locations }) {
  const activeLocations = new Set(locations.map(row => row.id));
  return <section className="panel inventory-alerts">
    <div className="section-heading"><h2>Stock alerts</h2><div className="inventory-related">
      <Link to={healthPath('Out of Stock')}>View out of stock</Link><Link to={healthPath('Low Stock')}>View low stock</Link>
    </div></div>
    <Table label="Stock alerts" empty="No active products require a stock alert."
      columns={[tx.product, 'Full-Sized Quantity', 'Reorder Level', 'Storage Locations', 'Stock Status', 'Actions']}
      rows={alerts.slice(0, 6).map(row => ({
        key: row.id,
        cells: [<><strong>{row.sku}</strong><small>{row.name}</small></>, stockQuantity(row, row.quantity), number(row.reorder_level),
          row.places || 'No active location', <Badge>{row.status}</Badge>,
          <Link className="button inventory-receive" to={'/stock-in?product=' + row.id +
            (activeLocations.has(row.location_id) ? '&location=' + row.location_id : '')}>Receive Stock</Link>],
      }))} />
  </section>;
}

function RecentActivity({ recent }) {
  return <section className="panel inventory-recent transaction-table">
    <div className="section-heading"><h2>Recent inventory activity</h2><Link to="/movements">View All Movements</Link></div>
    <Table label="Recent inventory activity" empty="No inventory transactions in this period."
      columns={[tx.date, tx.reference, tx.type, tx.product, 'Remnant ID', tx.quantity, tx.location, 'Status']}
      rows={recent.map(row => {
        const Icon = activityIcons[row.tone];
        const amounts = measureList(row.measures.filter(([unit]) => unit !== 'piece'));
        const quantity = row.quantities?.length ? row.quantities.map(item => stockQuantity(item, item.quantity)).join(' · ') :
          row.pieces ? number(row.pieces) + ' pc' : measureList(row.measures.filter(([unit]) => unit === 'piece'));
        const movement = [quantity, amounts].filter(Boolean).join(' · ');
        return { key: row.key, cells: [
          row.date, row.reference, <span className={'inventory-activity-type inventory-tone-' + row.tone}>
            <span className="inventory-icon"><Icon size={17} aria-hidden="true" /></span>
            <span>{row.type}{row.detail && <small>{row.detail}</small>}</span>
          </span>, row.product || '—', <span title={row.remnants.join(', ')}>{listSummary(row.remnants) || '—'}</span>,
          movement ? <MovementQuantity direction={['navy', 'healthy'].includes(row.tone) ? 'in' : 'out'}>{movement}</MovementQuantity> : '—',
          <span title={row.location.join(', ')}>{listSummary(row.location) || '—'}</span>,
          <span className="inventory-posted">Posted</span>,
        ] };
      })} />
  </section>;
}

function RecentReturns({ returns }) {
  return <section className="panel inventory-recent transaction-table">
    <div className="section-heading"><h2>Recent material returns</h2><Link to="/returns">View All Returns</Link></div>
    <Table label="Recent material returns" empty="No material returns in this period."
      columns={[tx.date, tx.reference, 'Source Stock Out', tx.product, tx.type, 'Quantity Returned', 'Remnants Created']}
      rows={returns.map(row => ({ key: row.id, cells: [
        row.date, row.reference, row.sourceReference, row.material?.sku, row.label,
        row.returned.map(([unit, size]) => unit === 'piece' && !row.parentId ? stockQuantity(row.material, size) : displayMeasure(unit, size)).join(' · ') || '—',
        <span title={row.remnantCodes.join(', ')}>{listSummary(row.remnantCodes) || '—'}</span>,
      ] }))} />
  </section>;
}

function MeasurementWarnings({ invalid }) {
  const groups = [[invalid.area, 'Reusable sheet area'], [invalid.linear, 'Reusable linear length'], [invalid.unknown, 'Unknown material form']];
  if (!groups.some(([rows]) => rows.length)) return null;
  return <div className="inventory-quality" role="status">
    <IconAlertTriangle aria-hidden="true" size={21} />
    <div><strong>Remnant measurement needs review</strong>
      <ul>{groups.filter(([rows]) => rows.length).map(([rows, label]) =>
        <li key={label}>{label} excludes {number(rows.length)} {rows.length === 1 ? 'record' : 'records'} with missing or invalid data.
          {' '}<span>{listSummary(rows)}</span></li>)}</ul>
    </div>
    <Link to="/remnants?status=available">Review remnants</Link>
  </div>;
}

export function Dashboard() {
  const { data } = useDemo();
  const today = demoDate();
  const [preset, setPreset] = useDraftState('dashboard.range', 'week');
  const [dates, setDates] = useDraftState('dashboard.dates', () => ({ from: dashboardRange('week', data).from, to: today }));
  const snapshot = useMemo(() => dashboardSnapshot(data), [data]);
  const range = useMemo(() => dashboardRange(preset, data, dates, today), [data, dates, preset, today]);
  const activity = useMemo(() => dashboardActivity(data, range), [data, range]);
  const cards = [
    ['Registered products', number(snapshot.registered), 'Active and inactive', 'navy', '/products'],
    ['Available full-sized units', number(snapshot.fullPieces), 'Counted in each product’s unit', 'navy', '/inventory?tab=full&status=Available'],
    ['Low-stock products', number(snapshot.health[1].count), 'At or below reorder', 'low', healthPath('Low Stock')],
    ['Out-of-stock products', number(snapshot.health[2].count), 'Active products with zero stock', 'critical', healthPath('Out of Stock')],
    ['Available remnant pieces', number(snapshot.remnantCount), 'Individually tracked pieces', 'healthy', '/remnants?status=available'],
    ['Reusable sheet area', displayMeasure('area', snapshot.measurements.area), 'Usable sheet and plate area', 'navy', '/remnants?status=available'],
    ['Reusable linear length', displayMeasure('linear', snapshot.measurements.linear), 'Combined physical length', 'navy', '/remnants?status=available'],
    ['Material returns logged', number(snapshot.returnCount), 'All-time transactions', 'navy', '/returns'],
  ];
  return <div className="inventory-dashboard"><Page title="Dashboard" detail={data.settings.company} action={
    <label className="inventory-range">Activity date range
      <select value={preset} onChange={event => setPreset(event.target.value)}>
        {ranges.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>}>
    <section className="inventory-snapshot" aria-labelledby="inventory-snapshot">
      <h2 id="inventory-snapshot">Current inventory</h2>
      <div className="inventory-kpis">
        {cards.map(([label,value,note,tone,to]) => <Kpi key={label} {...{ label,value,note,tone,to }} />)}
      </div>
      <MeasurementWarnings invalid={snapshot.invalid} />
    </section>
    <nav className="panel inventory-quick" aria-label="Quick actions">
      <h2>Quick actions</h2><div>
        {actions.map(([to,label], index) => <Link key={to} to={to} className={'button' + (!index ? ' primary' : '')}>
          {label}
        </Link>)}
        {!snapshot.registered && <Link className="button" to="/products">Add Product</Link>}
      </div>
    </nav>
    <section className="inventory-activity" aria-labelledby="inventory-activity">
      <div className="section-heading"><div><h2 id="inventory-activity">Inventory activity</h2>
        {!range.error && <p className="inventory-caption">Effective dates · {range.from} to {range.to}</p>}</div>
        {preset === 'custom' && <div className="inventory-custom-range">
          <label>From<input type="date" value={dates.from} max={dates.to || today} onChange={event => setDates({ ...dates, from: event.target.value })} /></label>
          <label>To<input type="date" value={dates.to} min={dates.from} max={today} onChange={event => setDates({ ...dates, to: event.target.value })} /></label>
        </div>}
      </div>
      {activity ? <Trends key={range.from + '|' + range.to} trend={activity.trend} /> :
        <Notice error="Select a valid start and end date on or before today." />}
    </section>
    <div className="inventory-distributions">
      <Distribution title="Products by category" subtitle="Includes active and inactive products" rows={snapshot.productsByCategory} empty="No registered products." />
      <Distribution title="Stock health" subtitle="Active products · full-sized stock" rows={snapshot.health} empty="No active products." links />
      <Distribution title="Available remnants by category" subtitle="Grouped by the original product’s current category" rows={snapshot.remnantsByCategory} empty="No reusable remnants available." />
    </div>
    <div className="inventory-overview">
      <StockAlerts alerts={snapshot.alerts} locations={snapshot.locations} />
      <section className="panel inventory-locations"><h2>Storage locations</h2>
        <Table label="Storage locations overview" empty="No active storage locations." columns={[tx.location, 'Full-Sized Units', 'Remnants', 'Products']}
          rows={snapshot.locations.map(row => ({ key: row.id, cells: [
            <Link to={'/inventory?location=' + row.id}>{row.name}</Link>, number(row.pieces), number(row.remnants), number(row.stocked),
          ] }))} />
      </section>
    </div>
    {activity && <div className="inventory-activity">
        {activity.remnantMetrics.some(([, value]) => value > 0) && <section className="panel inventory-remnant-activity">
          <h2>Remnant activity and dispositions</h2>
          <dl>{activity.remnantMetrics.map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{number(value)}</dd></div>)}</dl>
        </section>}
        <RecentActivity recent={activity.recent} />
        <RecentReturns returns={activity.returns} />
    </div>}
  </Page></div>;
}
