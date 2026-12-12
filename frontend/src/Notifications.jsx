import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import IconBell from '@tabler/icons-react/icons/IconBell';
import { alertsChanged, api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Pager, Table, displayDate, number, useConfirmation } from './ui.jsx';

const base = '/stock-alerts';
const titles = { low_stock: 'Low Stock', out_of_stock: 'Out of Stock' };
const eventNames = { 'stock_alert.opened': 'Opened', 'stock_alert.escalated': 'Escalated',
  'stock_alert.de_escalated': 'De-escalated', 'stock_alert.resolved': 'Resolved' };
const quantity = value => value == null ? 'Not initialized' : number(value);
const reorder = value => value == null ? 'Not set' : number(value);

function useAlertData(path) {
  const state = useData(path);
  const refresh = state.retry;
  useEffect(() => {
    window.addEventListener(alertsChanged, refresh);
    return () => window.removeEventListener(alertsChanged, refresh);
  }, [refresh]);
  return state;
}

const NotificationSummary = createContext(null);

export function NotificationProvider({ enabled, children }) {
  const summary = useAlertData(enabled ? base + '/summary' : null);
  return <NotificationSummary.Provider value={summary}>{children}</NotificationSummary.Provider>;
}

export function NotificationBell({ enabled }) {
  const { data, error } = useContext(NotificationSummary);
  if (!enabled) return <BellLink />;
  return <BellLink unread={data?.unread} unavailable={Boolean(error)} />;
}

function BellLink({ unread, unavailable }) {
  const label = unavailable ? 'Notifications, unread count unavailable' : unread ? 'Notifications, ' + unread + ' unread' : 'Notifications';
  return <Link className="button notification-trigger" to="/notifications" aria-label={label}>
    <IconBell size={22} aria-hidden="true" />
    {unread > 0 && <span className="notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
  </Link>;
}

export function Notifications({ admin }) {
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const state = useAlertData(base + '?' + new URLSearchParams({ status: filter, page }));
  const summary = useContext(NotificationSummary);
  const confirmation = useConfirmation();

  async function mark(path, body) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try { await api(path, { method: 'POST', body }); }
    catch (failure) { setError(failure.message); }
    finally { pending.current = false; setBusy(false); }
  }
  function reconcile() {
    confirmation.review({
      title: 'Reconcile Stock Alerts', confirmLabel: 'Reconcile Alerts',
      message: 'Check current inventory and update notification episodes for existing products.',
    }, async () => {
      const result = await api(base + '/reconcile', { method: 'POST', body: {} });
      setMessage(number(result.changed) + (result.changed === 1 ? ' alert episode updated.' : ' alert episodes updated.'));
    });
  }

  return <Page title="Notifications" detail="View current stock shortages and resolved alerts.">
    <section className="panel stack">
      <Data state={summary}>{data => <dl className="specs">
        <div><dt>Active Episodes</dt><dd>{number(data.active)}</dd></div>
        <div><dt>Unread</dt><dd>{number(data.unread)}</dd></div>
        <div><dt>Resolved</dt><dd>{number(data.resolved)}</dd></div>
      </dl>}</Data>
      <div className="section-heading">
        <div className="filters notification-filters"><label>Alert Status
          <select aria-label="Alert Status" value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}>
            <option value="">All alerts</option><option value="active">Active</option><option value="resolved">Resolved</option>
          </select>
        </label></div>
        <div className="actions">
          <button type="button" disabled={busy || !state.data?.canWrite || !summary.data?.unread} onClick={() => mark(base + '/read-all', {})}>Mark All as Read</button>
          {admin && <button type="button" disabled={busy || !state.data?.canWrite || confirmation.busy} onClick={reconcile}>Reconcile Alerts</button>}
        </div>
      </div>
      <Notice error={error} message={message} />
      <Data state={state}>{data => <>
        {!data.canWrite && <Notice message="Notification updates are unavailable." />}
        <Table className="notification-table" label="Notification history" showEmptyHeader empty="No notifications match this view."
          columns={['Product', 'Alert Type', 'Current Quantity', 'Reorder Level', 'Created', 'Resolution', 'Read Status', 'Actions']}
          rows={data.alerts.map(row => ({ key: row.id, cells: [
            <Link to={'/inventory/products/' + row.product_id} state={{ back: '/notifications' }}>{row.sku} · {row.name}</Link>,
            <Badge>{titles[row.alert_type]}</Badge>, quantity(row.quantity), reorder(row.reorder_level), displayDate(row.opened_at),
            row.resolved_at ? 'Resolved' : 'Active', row.is_read ? 'Read' : 'Unread',
            <div className="actions notification-row-actions">
              <button type="button" onClick={() => setView(row.id)}>View</button>
              {!row.is_read && <button type="button" disabled={busy || !data.canWrite}
                onClick={() => mark(base + '/' + row.id + '/read', { revision: row.revision })}>Mark as Read</button>}
            </div>,
          ] }))} />
        {(page > 1 || data.hasNext) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
      </>}</Data>
    </section>
    {view && <AlertDetails id={view} close={() => setView(null)} />}
    {confirmation.dialog}
  </Page>;
}

function AlertDetails({ id, close }) {
  const state = useData(base + '/' + encodeURIComponent(id));
  return <Confirm title="Notification Details" backLabel="Close" confirmLabel="Done" onClose={close} onConfirm={close}>
    <Data state={state}>{row => <>
      <p><strong>{titles[row.alert_type]}</strong> · {row.sku} · {row.name}</p>
      <dl className="specs">
        <div><dt>Current Quantity</dt><dd>{quantity(row.quantity)}</dd></div>
        <div><dt>Reorder Level</dt><dd>{reorder(row.reorder_level)}</dd></div>
        <div><dt>Resolution</dt><dd>{row.resolved_at ? displayDate(row.resolved_at) : 'Active'}</dd></div>
      </dl>
      <Table label="Alert episode history" empty="No status changes were recorded."
        columns={['Event', 'Date', 'Quantity at Event', 'Reorder Level at Event']} rows={row.events.map((event, index) => ({ key: index,
          cells: [eventNames[event.action] || event.action, displayDate(event.occurred_at), quantity(event.quantity), reorder(event.reorderLevel)] }))} />
    </>}</Data>
  </Confirm>;
}
