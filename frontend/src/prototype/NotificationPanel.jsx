import { useState } from 'react';
import { Link } from 'react-router-dom';
import IconAlertTriangle from '@tabler/icons-react/icons/IconAlertTriangle';
import IconBoxMultiple from '@tabler/icons-react/icons/IconBoxMultiple';
import IconCircleCheck from '@tabler/icons-react/icons/IconCircleCheck';
import IconPackageImport from '@tabler/icons-react/icons/IconPackageImport';
import IconPackageOff from '@tabler/icons-react/icons/IconPackageOff';
import { Page } from '../ui.jsx';
import { Selection, useDemo } from './components.jsx';
import { addStockPath } from './inventoryLinks.js';
import { matches } from './service.js';
import { orderedStockAlerts, stockAlertTypes } from './stockAlerts.js';
import { stockQuantity } from './stockUnits.js';

const types = Object.entries(stockAlertTypes).map(([id, { label }]) => ({ id, name: label }));
const readStatuses = [{ id: 'unread', name: 'Unread' }, { id: 'read', name: 'Read' }];
const alertStatuses = [{ id: 'active', name: 'Active' }, { id: 'resolved', name: 'Resolved' }];
const panelFilters = [['all', 'All'], ['unread', 'Unread'], ['resolved', 'Resolved']];
const defaultFilters = { query: '', type: '', read: '', status: '', date: '' };

function NotificationList({ alerts, onNavigate, timeZone }) {
  const { readStockAlerts, data } = useDemo();
  const timestamp = new Intl.DateTimeFormat('en-SG', { dateStyle: 'medium', timeStyle: 'short', timeZone });
  return <ul className="stock-alert-list">
    {alerts.map(alert => {
      const Icon = alert.resolvedAt ? IconCircleCheck : alert.severity === 'critical' ? IconPackageOff : IconAlertTriangle;
      const tone = alert.resolvedAt ? 'resolved' : alert.severity;
      const { label } = stockAlertTypes[alert.type];
      const product = data.products.find(row => row.id === alert.productId && row.active);
      const inventoryQuery = new URLSearchParams({ tab: 'full', product: alert.productId });
      if (!alert.resolvedAt) inventoryQuery.set('health', label);
      function followAlert() { readStockAlerts(alert.id); onNavigate?.(); }
      const shortfall = alert.reorderLevel - alert.available;
      return <li key={alert.id} className="stock-alert">
        <div className={'stock-alert-icon ' + tone}><Icon size={19} aria-hidden="true" /></div>
        <div className="stock-alert-body">
          <div className="stock-alert-title">
            <strong>{alert.title}</strong>
            {!alert.readAt && <span className="stock-alert-unread" aria-label="Unread" role="img" />}
          </div>
          <p className="stock-alert-sku">{alert.sku}{alert.resolvedAt ? ' · Resolved' : ''}</p>
          {!alert.resolvedAt && <p>{alert.message}</p>}
          <dl className="stock-alert-figures">
            <div><dt>{alert.resolvedAt ? 'Last recorded stock' : 'Available'}</dt><dd>{stockQuantity(alert, alert.available)}</dd></div>
            <div><dt>Reorder level</dt><dd>{stockQuantity(alert, alert.reorderLevel)}</dd></div>
            {!alert.resolvedAt && shortfall > 0 && <div><dt>Shortfall</dt><dd>{stockQuantity(alert, shortfall)}</dd></div>}
          </dl>
          <p className="stock-alert-time">{alert.resolvedAt ? 'Resolved' : alert.updatedAt === alert.createdAt ? 'Created' : 'Updated'}{' '}
            <time dateTime={alert.updatedAt}>{timestamp.format(new Date(alert.updatedAt))}</time>
            {alert.updatedAt !== alert.createdAt && <> · Created <time dateTime={alert.createdAt}>{timestamp.format(new Date(alert.createdAt))}</time></>}
          </p>
          <div className="stock-alert-actions">
            {product && <Link to={'/inventory?' + inventoryQuery} onClick={followAlert}><IconBoxMultiple size={16} aria-hidden="true" />View Inventory</Link>}
            {product && !alert.resolvedAt && <Link to={addStockPath(alert.productId)} onClick={followAlert}>
              <IconPackageImport size={16} aria-hidden="true" />Add Stock</Link>}
            {!alert.readAt && <button type="button" onClick={() => readStockAlerts(alert.id)}>Mark as Read</button>}
          </div>
        </div>
      </li>;
    })}
  </ul>;
}

export function NotificationPanel({ id, onClose }) {
  const { data, readStockAlerts } = useDemo();
  const [filter, setFilter] = useState('all');
  const alerts = orderedStockAlerts(data.stockAlerts);
  const unread = alerts.filter(alert => !alert.readAt).length;
  const active = alerts.filter(alert => !alert.resolvedAt).length;
  const visible = alerts.filter(alert => filter === 'all' || (filter === 'unread' ? !alert.readAt : alert.resolvedAt));
  return <section id={id} className="header-popover notice-popover" aria-labelledby={id + '-title'}>
    <div className="notice-popover-header">
      <div><h2 id={id + '-title'} tabIndex={-1} data-popover-start>Notifications</h2>
        <p role="status">{unread} unread · {active} active inventory {active === 1 ? 'alert' : 'alerts'}</p></div>
      <button type="button" disabled={!unread} onClick={() => readStockAlerts()}>Mark All as Read</button>
    </div>
    <div className="stock-alert-filters" role="group" aria-label="Quick notification filters">
      {panelFilters.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value}
        onClick={() => setFilter(value)}>{label}</button>)}
    </div>
    <div className="notice-popover-scroll">
      {!active && <p className="stock-alert-empty">No active inventory alerts.</p>}
      {!unread && filter !== 'resolved' && <p className="stock-alert-empty">You're all caught up.</p>}
      {filter === 'resolved' && !visible.length && <p className="stock-alert-empty">No resolved notifications.</p>}
      <NotificationList alerts={visible} onNavigate={onClose} timeZone={data.settings.timeZone} />
    </div>
    <Link className="notice-history-link" to="/notifications" onClick={onClose}>View All Notifications</Link>
  </section>;
}

export function NotificationHistory() {
  const { data, readStockAlerts } = useDemo();
  const [filters, setFilters] = useState(defaultFilters);
  const update = key => value => setFilters(current => ({ ...current, [key]: value }));
  const dateFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: data.settings.timeZone });
  const alerts = orderedStockAlerts(data.stockAlerts).filter(alert =>
    matches(filters.query, alert.productName, alert.sku) && (!filters.type || alert.type === filters.type) &&
    (!filters.read || filters.read === (alert.readAt ? 'read' : 'unread')) &&
    (!filters.status || filters.status === (alert.resolvedAt ? 'resolved' : 'active')) &&
    (!filters.date || filters.date === dateFormat.format(new Date(alert.createdAt))));
  return <Page title="Notifications" action={<button type="button" disabled={!data.stockAlerts.some(alert => !alert.readAt)}
    onClick={() => readStockAlerts()}>Mark All as Read</button>}>
    <div className="panel stack">
      <div className="filters">
        <label>Search<input type="search" placeholder="Product name or SKU" value={filters.query}
          onChange={event => update('query')(event.target.value)} /></label>
        <Selection label="Notification type" items={types} value={filters.type} onChange={update('type')} />
        <Selection label="Read status" items={readStatuses} value={filters.read} onChange={update('read')} />
        <Selection label="Alert status" items={alertStatuses} value={filters.status} onChange={update('status')} />
        <label>Created on<input type="date" value={filters.date} onChange={event => update('date')(event.target.value)} /></label>
      </div>
      {alerts.length ? <NotificationList alerts={alerts} timeZone={data.settings.timeZone} /> :
        <p className="stock-alert-empty" role="status">{data.stockAlerts.length ? 'No notifications match the selected filters.' : 'No active inventory alerts.'}</p>}
    </div>
  </Page>;
}
