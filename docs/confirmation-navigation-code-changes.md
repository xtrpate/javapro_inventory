# Confirmation and navigation source changes

These excerpts compare the workspace immediately before this task with the final files. The test file added by this task appears in full.

The [development report](confirmation-navigation-validation-report.md) describes the changes and verification.

## File: `frontend/src/App.jsx`

**Replace this:**

~~~~jsx
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Data, Notice } from './ui.jsx';
import { Brand, Workspace } from './Workspace.jsx';
import { Dashboard, History, Reports } from './overview.jsx';
~~~~


**With this:**

~~~~jsx
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Data, Notice, useConfirmation } from './ui.jsx';
import { Brand, Workspace } from './Workspace.jsx';
import { Dashboard, History, Reports } from './overview.jsx';
~~~~


**Replace this:**

~~~~jsx
import IconBell from '@tabler/icons-react/icons/IconBell';

function LegacyRoute({ to, edit, opening }) {
  const { id } = useParams();
  const { search, state } = useLocation();
  const params = new URLSearchParams(search);
  if (opening) params.set('type', 'opening');
  const path = id ? to + '/' + encodeURIComponent(id) + (edit ? '/edit' : '') : to;
  return <Navigate to={{ pathname: path, search: params.toString() }} state={state} replace />;
}

const stockInTypes = [['received', 'Purchase or Received Stock'], ['opening', 'Initial or Opening Stock']];
const returnConditions = [['unused', 'Full unused material'], ['remnant', 'Partially used reusable material'], ['unusable', 'Damaged or unusable material']];

function StockIn() {
  const [params] = useSearchParams();
  const productId = params.get('product');
  const { state } = useLocation();
  const fields = [['Stock In Type', 'select', params.get('type') === 'opening' ? 'opening' : 'received', stockInTypes], ...postingFields];
  return <PendingWorkflow title="Stock In" action="Review posting" fields={productId ? [] : fields}>
    {productId && <StockInProduct id={productId} fields={fields} />}
    {state?.back && <Link className="back" to={state.back}>← Back to Main Inventory</Link>}
  </PendingWorkflow>;
}

function StockInProduct({ id, fields }) {
  const state = useData('/products/' + encodeURIComponent(id));
  return <Data state={state}>{product => <PendingFields title="Stock In" fields={fields.map(field => {
    if (field[0] === 'Product Name') return [field[0], 'text', product.sku + ' · ' + product.name];
    if (field[0] === 'Storage Location') return [field[0], 'text', product.default_location ?? ''];
~~~~


**With this:**

~~~~jsx
import IconBell from '@tabler/icons-react/icons/IconBell';

function LegacyStock() {
  const { search, state } = useLocation();
  return <Navigate to={{ pathname: '/inventory', search }} state={state} replace />;
}

const returnConditions = [['unused', 'Full unused material'], ['remnant', 'Partially used reusable material'], ['unusable', 'Damaged or unusable material']];

function StockIn({ opening = false }) {
  const [params] = useSearchParams();
  const productId = params.get('product');
  const { state, search } = useLocation();
  if (!opening && params.get('type') === 'opening') {
    return <Navigate to={{ pathname: '/opening-stock', search }} state={state} replace />;
  }
  const title = opening ? 'Opening Stock' : 'Stock In';
  const fields = opening ? postingFields.map(field => field[1] === 'date' ? ['Cutover Date', 'date'] : field) : postingFields;
  return <PendingWorkflow title={title} action="Review posting" fields={productId ? [] : fields}>
    {productId && <StockInProduct id={productId} title={title} fields={fields} />}
    {state?.back && <Link className="back" to={state.back}>← Back to Main Inventory</Link>}
  </PendingWorkflow>;
}

function StockInProduct({ id, title, fields }) {
  const state = useData('/products/' + encodeURIComponent(id));
  return <Data state={state}>{product => <PendingFields title={title} fields={fields.map(field => {
    if (field[0] === 'Product Name') return [field[0], 'text', product.sku + ' · ' + product.name];
    if (field[0] === 'Storage Location') return [field[0], 'text', product.default_location ?? ''];
~~~~


**Replace this:**

~~~~jsx
  const container = useRef(null);
  const trigger = useRef(null);
  useEffect(() => {
    if (!open) return;
~~~~


**With this:**

~~~~jsx
  const container = useRef(null);
  const trigger = useRef(null);
  const logout = useConfirmation();
  useEffect(() => {
    if (!open) return;
~~~~


**Replace this:**

~~~~jsx
    <span className="account-separator" aria-hidden="true" />
    <AccountProfile user={user} open={open} triggerRef={trigger} onToggle={() => setOpen(value => !value)}
      onSettings={() => setOpen(false)} onLogOut={() => { setOpen(false); trigger.current?.focus(); onLogOut(); }} />
  </div>;
}
~~~~


**With this:**

~~~~jsx
    <span className="account-separator" aria-hidden="true" />
    <AccountProfile user={user} open={open} triggerRef={trigger} onToggle={() => setOpen(value => !value)}
      onSettings={() => setOpen(false)} onLogOut={() => {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
        logout.review({
          title: 'Confirm Logout',
          message: 'Are you sure you want to log out of the JAVAPRO Inventory Management System?',
          confirmLabel: 'Log Out',
          pendingLabel: 'Logging out…',
        }, onLogOut);
      }} />
    {logout.dialog}
  </div>;
}
~~~~


**Replace this:**

~~~~jsx
export function App() {
  const { key: routeKey } = useLocation();
  const [user, setUser] = useState(undefined);
  const [signOutError, setSignOutError] = useState('');
  const [error, setError] = useState('');
  async function loadSession() {
~~~~


**With this:**

~~~~jsx
export function App() {
  const { key: routeKey } = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');
  async function loadSession() {
~~~~


**Replace this:**

~~~~jsx
    loadSession();
    const expire = () => setUser(null);
    window.addEventListener('inventory-session-expired', expire);
    return () => window.removeEventListener('inventory-session-expired', expire);
  }, []);
  if (user === undefined) return <main className="login"><p role="status">Loading…</p></main>;
~~~~


**With this:**

~~~~jsx
    loadSession();
    const expire = () => setUser(null);
    const restore = event => { if (event.persisted) loadSession(); };
    window.addEventListener('inventory-session-expired', expire);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('inventory-session-expired', expire);
      window.removeEventListener('pageshow', restore);
    };
  }, []);
  if (user === undefined) return <main className="login"><p role="status">Loading…</p></main>;
~~~~


**Replace this:**

~~~~jsx
  const restricted = element => admin ? element : <Navigate to="/" replace />;
  async function logOut() {
    setSignOutError('');
    try { await api('/session', { method: 'DELETE' }); setUser(null); }
    catch (failure) { if (failure.status === 401) setUser(null); else setSignOutError(failure.message); }
  }
  return <Routes>
    <Route element={<Workspace user={user} error={signOutError} account={<AuthenticatedAccount key={routeKey} user={user} onLogOut={logOut} />} />}>
      <Route index element={<Dashboard />} />
      <Route path="/products" element={<LegacyRoute to="/inventory" />} />
      <Route path="/products/new" element={<LegacyRoute to="/inventory/products/new" />} />
      <Route path="/products/:id" element={<LegacyRoute to="/inventory/products" />} />
      <Route path="/products/:id/edit" element={<LegacyRoute to="/inventory/products" edit />} />
      <Route path="/inventory/products/new" element={restricted(<ProductEditor />)} />
      <Route path="/inventory/products/:id" element={<Product admin={admin} />} />
~~~~


**With this:**

~~~~jsx
  const restricted = element => admin ? element : <Navigate to="/" replace />;
  async function logOut() {
    try { await api('/session', { method: 'DELETE' }); }
    catch (failure) { if (failure.status !== 401) throw failure; }
    setUser(null);
    navigate('/login', { replace: true });
  }
  return <Routes>
    <Route element={<Workspace user={user} account={<AuthenticatedAccount key={routeKey} user={user} onLogOut={logOut} />} />}>
      <Route index element={<Dashboard />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/products" element={<Catalogue admin={admin} />} />
      <Route path="/products/new" element={restricted(<ProductEditor />)} />
      <Route path="/products/:id" element={<Product admin={admin} />} />
      <Route path="/products/:id/edit" element={restricted(<ProductEditor />)} />
      <Route path="/inventory/products/new" element={restricted(<ProductEditor />)} />
      <Route path="/inventory/products/:id" element={<Product admin={admin} />} />
~~~~


**Replace this:**

~~~~jsx
      <Route path="/categories" element={<Lookups key="categories" type="categories" admin={admin} />} />
      <Route path="/locations" element={<Lookups key="locations" type="locations" admin={admin} />} />
      <Route path="/opening-stock" element={restricted(<LegacyRoute to="/stock-in" opening />)} />
      <Route path="/stock-in" element={<StockIn />} />
      <Route path="/stock-out" element={<PendingWorkflow title="Stock Out" action="Review posting" fields={postingFields} />} />
      <Route path="/transfers" element={<PendingWorkflow title="Storage Transfers" action="Review transfer" fields={[['Product Name'], ['From Location'], ['To Location'], ['Quantity','number']]} />} />
      <Route path="/adjustments" element={<PendingWorkflow title="Stock Adjustments" action="Review adjustment"
        detail="Use adjustments for approved stock reductions when material in storage is damaged, unusable, or lost."
        fields={[['Product Name'], ['Storage Location'], ['Quantity','number'], ['Purpose / Reason']]} />} />
      <Route path="/disposal" element={<LegacyRoute to="/adjustments" />} />
      <Route path="/returns" element={<PendingWorkflow title="Material Returns" action="New Material Return"
        detail="Unused material returns to full stock. Reusable offcuts go to remnant inventory. Unusable returns require a disposal reason and are recorded against the original Stock Out without a second stock deduction."
~~~~


**With this:**

~~~~jsx
      <Route path="/categories" element={<Lookups key="categories" type="categories" admin={admin} />} />
      <Route path="/locations" element={<Lookups key="locations" type="locations" admin={admin} />} />
      <Route path="/opening-stock" element={restricted(<StockIn key="opening" opening />)} />
      <Route path="/stock-in" element={<StockIn key="receive" />} />
      <Route path="/stock-out" element={<PendingWorkflow title="Stock Out" action="Review posting" fields={postingFields} />} />
      <Route path="/returns" element={<PendingWorkflow title="Material Returns" action="New Material Return"
        detail="Unused material returns to full stock. Reusable offcuts go to remnant inventory. Unusable returns require a disposal reason and are recorded against the original Stock Out without a second stock deduction."
~~~~


**Replace this:**

~~~~jsx
      <Route path="/remnants" element={<PendingWorkflow title="Remnant Inventory" action="Release remnant" />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
      <Route path="/stock" element={<LegacyRoute to="/inventory" />} />
      <Route path="/search" element={<Catalogue />} />
      <Route path="/movements" element={<History />} />
      <Route path="/import" element={restricted(<PendingWorkflow title="Excel Import" action="Preview workbook" fields={[["Excel workbook","file"]]} />)} />
~~~~


**With this:**

~~~~jsx
      <Route path="/remnants" element={<PendingWorkflow title="Remnant Inventory" action="Release remnant" />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
      <Route path="/stock" element={<LegacyStock />} />
      <Route path="/search" element={<Catalogue search />} />
      <Route path="/movements" element={<History />} />
      <Route path="/import" element={restricted(<PendingWorkflow title="Excel Import" action="Preview workbook" fields={[["Excel workbook","file"]]} />)} />
~~~~


## File: `frontend/src/Workspace.jsx`

**Replace this:**

~~~~jsx
import IconBuildingWarehouse from '@tabler/icons-react/icons/IconBuildingWarehouse';
import IconAddressBook from '@tabler/icons-react/icons/IconAddressBook';
import IconAdjustments from '@tabler/icons-react/icons/IconAdjustments';
import IconArrowRight from '@tabler/icons-react/icons/IconArrowRight';
import IconTrash from '@tabler/icons-react/icons/IconTrash';
import IconChartBar from '@tabler/icons-react/icons/IconChartBar';
import IconFileSpreadsheet from '@tabler/icons-react/icons/IconFileSpreadsheet';
~~~~


**With this:**

~~~~jsx
import IconBuildingWarehouse from '@tabler/icons-react/icons/IconBuildingWarehouse';
import IconAddressBook from '@tabler/icons-react/icons/IconAddressBook';
import IconChartBar from '@tabler/icons-react/icons/IconChartBar';
import IconFileSpreadsheet from '@tabler/icons-react/icons/IconFileSpreadsheet';
~~~~


**Replace this:**

~~~~jsx
import IconUsers from '@tabler/icons-react/icons/IconUsers';
import IconX from '@tabler/icons-react/icons/IconX';
import { Notice } from './ui.jsx';

function RemnantIcon({ size, stroke, ...props }) {
~~~~


**With this:**

~~~~jsx
import IconUsers from '@tabler/icons-react/icons/IconUsers';
import IconX from '@tabler/icons-react/icons/IconX';

function RemnantIcon({ size, stroke, ...props }) {
~~~~


**Replace this:**

~~~~jsx
  ['Inventory', [['/inventory', 'Inventory', IconChartBar],
    ['/opening-stock', 'Opening Stock', IconStack2, true], ['/stock-in', 'Stock In', IconPackageImport], ['/stock-out', 'Stock Out', IconPackageExport],
    ['/transfers', 'Storage Transfers', IconArrowRight], ['/adjustments', 'Stock Adjustments', IconAdjustments], ['/disposal', 'Material Disposal', IconTrash],
    ['/returns', 'Material Returns', IconArrowBackUp], ['/remnants', 'Remnant Inventory', RemnantIcon],
    ['/movements', 'Movements', IconArrowsExchange], ['/search', 'Product Search', IconSearch]]],
  ['Operations', [['/customers', 'Customers', IconAddressBook], ['/import', 'Excel Import', IconFileSpreadsheet, true], ['/reports', 'Reports', IconReport]]],
  ['Administration', [['/users', 'Users', IconUsers, true], ['/settings', 'Settings', IconSettings]]],
~~~~


**With this:**

~~~~jsx
  ['Inventory', [['/inventory', 'Inventory', IconChartBar],
    ['/opening-stock', 'Opening Stock', IconStack2, true], ['/stock-in', 'Stock In', IconPackageImport], ['/stock-out', 'Stock Out', IconPackageExport],
    ['/movements', 'Movements', IconArrowsExchange], ['/returns', 'Material Returns', IconArrowBackUp],
    ['/remnants', 'Remnant Inventory', RemnantIcon], ['/search', 'Product Search', IconSearch]]],
  ['Operations', [['/customers', 'Customers', IconAddressBook], ['/import', 'Excel Import', IconFileSpreadsheet, true], ['/reports', 'Reports', IconReport]]],
  ['Administration', [['/users', 'Users', IconUsers, true], ['/settings', 'Settings', IconSettings]]],
~~~~


**Replace this:**

~~~~jsx
}

export function Workspace({ user, account, error }) {
  const { pathname } = useLocation();
  const [drawer, setDrawer] = useState(false);
~~~~


**With this:**

~~~~jsx
}

export function Workspace({ user, account }) {
  const { pathname } = useLocation();
  const [drawer, setDrawer] = useState(false);
~~~~


**Replace this:**

~~~~jsx
  const WidthIcon = compact ? IconLayoutSidebarLeftExpand : IconLayoutSidebarLeftCollapse;
  const widthLabel = compact ? 'Expand sidebar' : 'Collapse sidebar';
  const current = links.find(([path]) => path === pathname)?.[1] ||
    (pathname.startsWith('/products/') ? 'Product Master' : pathname === '/notifications' ? 'Notifications' : 'Inventory');

  function toggleWidth() {
~~~~


**With this:**

~~~~jsx
  const WidthIcon = compact ? IconLayoutSidebarLeftExpand : IconLayoutSidebarLeftCollapse;
  const widthLabel = compact ? 'Expand sidebar' : 'Collapse sidebar';
  const current = links.find(([path]) => path === pathname || (path !== '/' && pathname.startsWith(path + '/')))?.[1] ||
    (pathname === '/notifications' ? 'Notifications' : 'Page not found');

  function toggleWidth() {
~~~~


**Replace this:**

~~~~jsx
      <div className="account">{account}</div>
    </header>
    <main id="main" tabIndex="-1"><Notice error={error} /><Outlet /></main>
  </div>;
}
~~~~


**With this:**

~~~~jsx
      <div className="account">{account}</div>
    </header>
    <main id="main" tabIndex="-1"><Outlet /></main>
  </div>;
}
~~~~


## File: `frontend/src/ui.jsx`

**Replace this:**

~~~~jsx
import { Link } from 'react-router-dom';
import { useEffect, useId, useRef } from 'react';

export function Page({ title, detail, action, children }) {
~~~~


**With this:**

~~~~jsx
import { Link } from 'react-router-dom';
import { useEffect, useId, useRef, useState } from 'react';

export function Page({ title, detail, action, children }) {
~~~~


**Replace this:**

~~~~jsx
}

export function Confirm({ title, children, onClose, onConfirm, busy, error, backLabel = 'Back', confirmLabel = 'Confirm', className }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const trigger = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (trigger?.isConnected) trigger.focus();
    };
  }, []);
  return <dialog ref={ref} className={className} aria-labelledby={id} onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <h2 id={id}>{title}</h2>{children}<Notice error={error} />
    <div className="actions"><button type="button" disabled={busy} onClick={onClose}>{backLabel}</button>
      <button type="button" className="primary" disabled={busy} onClick={onConfirm}>{busy ? 'Submitting…' : confirmLabel}</button>
    </div>
  </dialog>;
}

export function ProductLink({ id, children, back }) {
  return <Link to={'/products/' + id} state={back ? { back } : undefined}>{children}</Link>;
}

~~~~


**With this:**

~~~~jsx
}

export function Confirm({ title, message, children, onClose, onConfirm, busy, disabled, error,
  backLabel = 'Cancel', confirmLabel = 'Confirm', pendingLabel = 'Submitting…', variant = 'normal', className }) {
  const ref = useRef(null);
  const cancel = useRef(null);
  const id = useId();
  const messageId = useId();
  useEffect(() => {
    const trigger = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    cancel.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className={['confirmation-dialog', className].filter(Boolean).join(' ')}
    aria-labelledby={id} aria-describedby={message ? messageId : undefined} onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <h2 id={id}>{title}</h2>
    {message && <p id={messageId}>{message}</p>}
    {children}<Notice error={error} />
    {busy && <span role="status" className="sr-only">{pendingLabel}</span>}
    <div className="actions"><button ref={cancel} type="button" disabled={busy} onClick={onClose}>{backLabel}</button>
      <button type="button" className={variant === 'destructive' ? 'destructive' : 'primary'} disabled={busy || disabled}
        onClick={onConfirm}>{busy ? pendingLabel : confirmLabel}</button>
    </div>
  </dialog>;
}

export function useConfirmation() {
  const [options, setOptions] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const action = useRef(null);
  const inFlight = useRef(false);

  function review(dialog, submit) {
    if (action.current || inFlight.current) return;
    action.current = submit;
    setError('');
    setOptions(dialog);
  }

  function close() {
    if (inFlight.current) return;
    action.current = null;
    setOptions(null);
  }

  async function confirm() {
    if (inFlight.current || !action.current) return;
    inFlight.current = true;
    setError('');
    setBusy(true);
    try {
      await action.current();
      action.current = null;
      setOptions(null);
    } catch (failure) {
      setError(failure.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { review, busy, dialog: options && <Confirm {...options} busy={busy} error={error} onClose={close} onConfirm={confirm} /> };
}

export function reportFieldError(form, name, message) {
  const field = form.elements.namedItem(name);
  field.setCustomValidity(message);
  form.addEventListener('input', () => field.setCustomValidity(''), { once: true });
  field.reportValidity();
}

export function recordChange(label, previous, active) {
  if (active === false && previous !== false) return { title: 'Archive ' + label, confirmLabel: 'Archive', variant: 'destructive',
    message: 'Archive this ' + label.toLowerCase() + '? It will no longer be available for active operations.' };
  if (active === true && previous === false) return { title: 'Restore ' + label, confirmLabel: 'Restore',
    message: 'Restore this ' + label.toLowerCase() + ' for active operations?' };
  return { title: 'Confirm Changes', confirmLabel: 'Save Changes',
    message: 'Save the changes to this ' + label.toLowerCase() + '?' };
}

export function ProductLink({ id, children, back }) {
  const base = back?.split('?')[0] === '/inventory' ? '/inventory/products/' : '/products/';
  return <Link to={base + id} state={back ? { back } : undefined}>{children}</Link>;
}

~~~~


**Replace this:**

~~~~jsx
  out: 'Stock Out',
  reversal: 'Reversal',
  'return-unused-full': 'Return — Unused Material',
};
~~~~


**With this:**

~~~~jsx
  out: 'Stock Out',
  reversal: 'Reversal',
  transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment',
  disposal: 'Material Disposal',
  'return-unused-full': 'Return — Unused Material',
};
~~~~


## File: `frontend/src/styles.css`

**Replace this:**

~~~~css
}
* { box-sizing: border-box; }
body { margin: 0; min-width: 320px; }
h1, h2, h3 { font-family: 'Plus Jakarta Sans', sans-serif; line-height: 1.25; margin: 0; }
~~~~


**With this:**

~~~~css
}
* { box-sizing: border-box; }
html { scrollbar-gutter: stable; }
html:has(.confirmation-dialog[open]) { overflow: hidden; }
body { margin: 0; min-width: 320px; }
h1, h2, h3 { font-family: 'Plus Jakarta Sans', sans-serif; line-height: 1.25; margin: 0; }
~~~~


**Replace this:**

~~~~css
.primary { background: var(--action); color: #fff; border-color: var(--action); }
.primary:hover { background: #982e13; }
input, select, textarea {
  width: 100%; min-height: 44px; padding: .5rem .72rem; border: 1px solid #afbdd0;
~~~~


**With this:**

~~~~css
.primary { background: var(--action); color: #fff; border-color: var(--action); }
.primary:hover { background: #982e13; }
.destructive { background: #a32626; border-color: #a32626; color: white; }
.destructive:hover { background: #841a1a; }
input, select, textarea {
  width: 100%; min-height: 44px; padding: .5rem .72rem; border: 1px solid #afbdd0;
~~~~


**Replace this:**

~~~~css
dialog::backdrop { background: rgb(10 21 48 / 55%); }
dialog .actions { margin-top: 14px; }
.review-lines { max-height: 230px; overflow-y: auto; padding-inline-start: 20px; }
.login { min-height: 100dvh; display: grid; place-items: center; padding: 16px; background: var(--deep-navy); }
~~~~


**With this:**

~~~~css
dialog::backdrop { background: rgb(10 21 48 / 55%); }
dialog .actions { margin-top: 14px; }
.confirmation-dialog { background: var(--surface); box-shadow: 0 12px 36px rgb(10 21 48 / 18%); overscroll-behavior: contain; overflow-wrap: anywhere; }
.review-lines { max-height: 230px; overflow-y: auto; padding-inline-start: 20px; }
.login { min-height: 100dvh; display: grid; place-items: center; padding: 16px; background: var(--deep-navy); }
~~~~


## File: `frontend/src/catalogue.jsx`

**Replace this:**

~~~~jsx
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Pager, ProductLink, Table } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';

~~~~


**With this:**

~~~~jsx
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, ProductLink, Table, recordChange, reportFieldError, useConfirmation } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';

~~~~


**Replace this:**

~~~~jsx
  const { id } = useParams();
  const location = useLocation();
  const back = location.state?.back || '/products';
  const state = useData('/products/' + id);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function changeStatus(active) {
    setBusy(true);
    setError('');
    try {
      await api('/products/' + id + '/status', { method: 'PATCH', body: { active } });
      setConfirm(false);
      state.retry();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <><Link className="back" to={back}>← Back to products</Link>
    <Data state={state}>{item => <Page title={item.name} detail={item.sku}
      action={admin && <div className="actions"><Link className="button primary" to={'/products/' + id + '/edit'} state={{ back }}>Edit product</Link>
        {item.stock_unit && <button type="button" onClick={() => { setError(''); setConfirm(true); }}>{item.active ? 'Deactivate' : 'Activate'}</button>}
      </div>}>
      <div className="split">
~~~~


**With this:**

~~~~jsx
  const { id } = useParams();
  const location = useLocation();
  const base = location.pathname.startsWith('/inventory/') ? '/inventory/products' : '/products';
  const back = location.state?.back || (base === '/products' ? base : '/inventory');
  const state = useData('/products/' + id);
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  function changeStatus(item) {
    const active = !item.active;
    setMessage('');
    confirmation.review({ ...recordChange('Product', Boolean(item.active), active), children: <p>{item.sku} · {item.name}</p> }, async () => {
      await api('/products/' + id + '/status', { method: 'PATCH', body: { active } });
      setMessage(active ? 'Product restored.' : 'Product archived.');
      state.retry();
    });
  }
  return <><Link className="back" to={back}>← Back to products</Link>
    <Notice message={message || location.state?.message} />
    <Data state={state}>{item => <Page title={item.name} detail={item.sku}
      action={admin && <div className="actions"><Link className="button primary" to={base + '/' + id + '/edit'} state={{ back }}>Edit product</Link>
        {item.stock_unit && <button type="button" onClick={() => changeStatus(item)}>{item.active ? 'Deactivate' : 'Activate'}</button>}
      </div>}>
      <div className="split">
~~~~


**Replace this:**

~~~~jsx
        <Table label="Product stock by location" columns={['Location',labelFor(item.stock_unit || 'pieces')]} rows={item.stock.map(row => ({ key: row.id ?? row.location, cells: [row.location, row.quantity] }))} />
      </section>
      {confirm && <Confirm title={(item.active ? 'Deactivate ' : 'Activate ') + item.name + '?'} busy={busy} error={error}
        onClose={() => setConfirm(false)} onConfirm={() => changeStatus(!item.active)}><p>Only the catalogue status will change.</p></Confirm>}
    </Page>}</Data>
  </>;
}
~~~~


**With this:**

~~~~jsx
        <Table label="Product stock by location" columns={['Location',labelFor(item.stock_unit || 'pieces')]} rows={item.stock.map(row => ({ key: row.id ?? row.location, cells: [row.location, row.quantity] }))} />
      </section>
    </Page>}</Data>{confirmation.dialog}
  </>;
}
~~~~


**Replace this:**

~~~~jsx
export function ProductEditor() {
  const { id } = useParams();
  const back = useLocation().state?.back || '/products';
  const lookups = useData('/lookups');
  return <Page title={id ? 'Edit product' : 'Add product'}>
    <Data state={lookups}>{options => id
      ? <LoadEditor id={id} options={options} back={back} />
      : <Editor options={options} back={back} />}</Data>
  </Page>;
}

function LoadEditor({ id, options, back }) {
  const item = useData('/products/' + id);
  return <Data state={item}>{data => <Editor key={id} item={data} options={options} back={back} />}</Data>;
}

function Editor({ item, options, back }) {
  const { categories, locations, catalogue } = options;
  const availableCategories = categories.filter(row => row.active == null || row.active || row.id === item?.category_id);
~~~~


**With this:**

~~~~jsx
export function ProductEditor() {
  const { id } = useParams();
  const location = useLocation();
  const base = location.pathname.startsWith('/inventory/') ? '/inventory/products' : '/products';
  const back = location.state?.back || (base === '/products' ? base : '/inventory');
  const lookups = useData('/lookups');
  return <Page title={id ? 'Edit product' : 'Add product'}>
    <Data state={lookups}>{options => id
      ? <LoadEditor id={id} options={options} back={back} base={base} />
      : <Editor options={options} back={back} base={base} />}</Data>
  </Page>;
}

function LoadEditor({ id, options, back, base }) {
  const item = useData('/products/' + id);
  return <Data state={item}>{data => <Editor key={id} item={data} options={options} back={back} base={base} />}</Data>;
}

function productFieldError(body, dimensionFields) {
  for (const [key, label] of dimensionFields) {
    if (body[key] && !/^\d{1,11}(?:\.\d{1,3})?$/.test(body[key])) return [key, label + ' requires up to 11 whole digits and three decimal places.'];
  }
  if (body.unitCost && !/^\d{1,12}(?:\.\d{1,4})?$/.test(body.unitCost)) return ['unitCost', 'Enter up to 12 whole digits and four decimal places.'];
  const [width, height, wall, diameter, leg, thickness] = ['width_mm','height_mm','wall_thickness_mm','diameter_mm','second_leg_mm','thickness_mm']
    .map(key => Math.round(Number(body[key] || 0) * 1000));
  if (body.materialForm === 'square_tube' && width && height && width !== height) return ['height_mm', 'A square tube must have equal width and height.'];
  const span = body.materialForm === 'round_pipe' ? diameter : Math.min(width, height);
  if (wall && span && 2 * wall >= span) return ['wall_thickness_mm', 'Wall thickness must be less than half the outside cross-section.'];
  if (body.materialForm === 'angle_bar' && width && leg && thickness >= Math.min(width, leg)) {
    return ['thickness_mm', 'Angle thickness must be smaller than both legs.'];
  }
}

function Editor({ item, options, back, base }) {
  const { categories, locations, catalogue } = options;
  const availableCategories = categories.filter(row => row.active == null || row.active || row.id === item?.category_id);
~~~~


**Replace this:**

~~~~jsx
  const dimensionFields = config ? config.fields.map(key => [key, catalogue.labels[key]]) : sizes;
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    body.active = body.active === 'true';
    if (catalogue) body.remnantTracking = tracking;
    setBusy(true); setError('');
    try {
      const result = await api('/products' + (item ? '/' + item.id : ''), { method: item ? 'PUT' : 'POST', body });
      navigate('/products/' + (item?.id || result.id), { state: { back } });
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  if (!availableCategories.length) return <div className="panel">Create or activate a <Link to="/categories">category</Link> before adding products.</div>;
  return <form className="panel stack" onSubmit={save}>
    <div className="form-grid">
      <label>SKU<input required maxLength="80" name="sku" defaultValue={item?.sku} /></label>
      <label>Product name<input required maxLength="200" name="name" defaultValue={item?.name} /></label>
      <label>Category<select aria-label="Category" name="categoryId" required defaultValue={item?.category_id || ''}><option value="">Select category</option>
        {availableCategories.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}</select></label>
~~~~


**With this:**

~~~~jsx
  const dimensionFields = config ? config.fields.map(key => [key, catalogue.labels[key]]) : sizes;
  const navigate = useNavigate();
  const confirmation = useConfirmation();
  function review(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    body.active = body.active === 'true';
    if (catalogue) body.remnantTracking = tracking;
    const invalid = productFieldError(body, dimensionFields);
    if (invalid) return reportFieldError(event.currentTarget, ...invalid);
    confirmation.review({
      ...(item ? recordChange('Product', Boolean(item.active), body.active) : {
        title: 'Add Product', confirmLabel: 'Add Product', message: 'Are you sure you want to add this product to the Product Master?',
      }),
      children: <p>{body.sku} · {body.name}</p>,
    }, async () => {
      const result = await api('/products' + (item ? '/' + item.id : ''), { method: item ? 'PUT' : 'POST', body });
      navigate(base + '/' + (item?.id || result.id), { state: { back, message: item ? 'Product changes saved.' : 'Product added.' } });
    });
  }
  if (!availableCategories.length) return <div className="panel">Create or activate a <Link to="/categories">category</Link> before adding products.</div>;
  return <form className="panel stack" onSubmit={review}>
    <div className="form-grid">
      <label>SKU<input required pattern=".*\S.*" maxLength="80" name="sku" defaultValue={item?.sku} /></label>
      <label>Product name<input required pattern=".*\S.*" maxLength="200" name="name" defaultValue={item?.name} /></label>
      <label>Category<select aria-label="Category" name="categoryId" required defaultValue={item?.category_id || ''}><option value="">Select category</option>
        {availableCategories.map(row => <option key={row.id} value={row.id}>{row.name}{row.active === 0 ? ' (inactive)' : ''}</option>)}</select></label>
~~~~


**Replace this:**

~~~~jsx
          if (!event.target.value || event.target.value === 'other') setTracking(false);
        }}><option value="">Select form</option>{catalogue.forms.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Material grade<input name="materialGrade" maxLength="120" required={tracking} defaultValue={item?.material_grade ?? ''} /></label>
        <label>Unit<select aria-label="Unit" name="stockUnit" required defaultValue={item?.stock_unit ?? ''}>
          <option value="">Select unit</option>{catalogue.units.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
~~~~


**With this:**

~~~~jsx
          if (!event.target.value || event.target.value === 'other') setTracking(false);
        }}><option value="">Select form</option>{catalogue.forms.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Material grade<input name="materialGrade" maxLength="120" required={tracking} pattern={tracking ? '.*\\S.*' : undefined} defaultValue={item?.material_grade ?? ''} /></label>
        <label>Unit<select aria-label="Unit" name="stockUnit" required defaultValue={item?.stock_unit ?? ''}>
          <option value="">Select unit</option>{catalogue.units.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
~~~~


**Replace this:**

~~~~jsx
        required={tracking} name={key} defaultValue={item?.[key] ?? ''} /></label>)}
      <label>Unit cost<input name="unitCost" type="number" step="0.0001" min="0" defaultValue={item?.unit_cost ?? ''} /></label>
      <label>Reorder level<input name="reorderLevel" type="number" min="0" step="1" defaultValue={item?.reorder_level ?? ''} /></label>
      {item && <label>Status<select name="active" defaultValue={String(Boolean(item.active))}><option value="true">Active</option><option value="false">Archived</option></select></label>}
      <label className="full">Description<textarea name="description" maxLength="500" defaultValue={item?.description} /></label>
    </div>
    <Notice error={error} />
    <div className="actions"><Link className="button" to={item ? '/products/' + item.id : back} state={{ back }}>Cancel</Link>
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save product'}</button></div>
  </form>;
}
~~~~


**With this:**

~~~~jsx
        required={tracking} name={key} defaultValue={item?.[key] ?? ''} /></label>)}
      <label>Unit cost<input name="unitCost" type="number" step="0.0001" min="0" defaultValue={item?.unit_cost ?? ''} /></label>
      <label>Reorder level<input name="reorderLevel" type="number" min="0" max="4294967295" step="1" defaultValue={item?.reorder_level ?? ''} /></label>
      {item && <label>Status<select name="active" defaultValue={String(Boolean(item.active))}><option value="true">Active</option><option value="false">Archived</option></select></label>}
      <label className="full">Description<textarea name="description" maxLength="500" defaultValue={item?.description} /></label>
    </div>
    <div className="actions"><Link className="button" to={item ? base + '/' + item.id : back} state={{ back }}>Cancel</Link>
      <button className="primary" disabled={confirmation.busy}>Save product</button></div>
    {confirmation.dialog}
  </form>;
}
~~~~


## File: `frontend/src/operations.jsx`

**Replace this:**

~~~~jsx
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Table, number } from './ui.jsx';

function useSubmission() {
~~~~


**With this:**

~~~~jsx
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Table, number, recordChange, reportFieldError, useConfirmation } from './ui.jsx';

function useSubmission() {
~~~~


**Replace this:**

~~~~jsx
export function Lookups({ type, admin }) {
  const state = useData('/lookups');
  const submission = useSubmission();
  const [editing, setEditing] = useState(null);
  const title = type === 'categories' ? 'Categories' : 'Locations';
~~~~


**With this:**

~~~~jsx
export function Lookups({ type, admin }) {
  const state = useData('/lookups');
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(null);
  const title = type === 'categories' ? 'Categories' : 'Locations';
~~~~


**Replace this:**

~~~~jsx
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      submission.run(async () => {
        if (editing) await api('/' + type + '/' + editing.id, { body: { ...body, active: body.active === 'true' }, method: 'PATCH' });
        else await api('/' + type, { body, method: 'POST' });
        form.reset(); setEditing(null); state.retry();
        return (editing ? 'Updated ' : 'Added ') + body.name + '.';
      });
    }}><label>Name<input name="name" required maxLength="120" defaultValue={editing?.name} /></label>
      {editing && <label>Status<select aria-label="Status" name="active" defaultValue={String(Boolean(editing.active))}>
        <option value="true">Active</option><option value="false">Inactive</option>
      </select></label>}
      <button disabled={submission.busy} className="primary">{editing ? 'Save ' : 'Add '}{singular}</button>
      {editing && <button disabled={submission.busy} type="button" onClick={() => { setEditing(null); submission.clear(); }}>Cancel</button>}
    </form>}
    <Notice {...submission.feedback} />
    <div className="panel spaced"><Data state={state}>{data =>
      <Table label={title} columns={['Name', ...(data.catalogue ? ['Status', ...(admin ? ['Actions'] : [])] : [])]}
        rows={data[type].map(row => ({ key: row.id, cells: [row.name, ...(data.catalogue ? [<Badge>{row.active ? 'Active' : 'Inactive'}</Badge>,
          ...(admin ? [<button disabled={submission.busy} type="button" onClick={() => { submission.clear(); setEditing(row); }}>Edit</button>] : [])] : [])] }))} />
    }</Data></div>
  </Page>;
}
~~~~


**With this:**

~~~~jsx
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      const active = body.active === 'true';
      const label = type === 'categories' ? 'Category' : 'Location';
      setMessage('');
      confirmation.review({
        ...(editing ? recordChange(label, Boolean(editing.active), active) : {
          title: 'Add ' + label, message: 'Add this ' + singular + '?', confirmLabel: 'Add ' + label,
        }),
        children: <p>{body.name}</p>,
      }, async () => {
        if (editing) await api('/' + type + '/' + editing.id, { body: { ...body, active }, method: 'PATCH' });
        else await api('/' + type, { body, method: 'POST' });
        form.reset(); setEditing(null); state.retry();
        setMessage((editing ? 'Updated ' : 'Added ') + body.name + '.');
      });
    }}><label>Name<input name="name" required pattern=".*\S.*" maxLength="120" defaultValue={editing?.name} /></label>
      {editing && <label>Status<select aria-label="Status" name="active" defaultValue={String(Boolean(editing.active))}>
        <option value="true">Active</option><option value="false">Inactive</option>
      </select></label>}
      <button disabled={confirmation.busy} className="primary">{editing ? 'Save ' : 'Add '}{singular}</button>
      {editing && <button disabled={confirmation.busy} type="button" onClick={() => { setEditing(null); setMessage(''); }}>Cancel</button>}
    </form>}
    <Notice message={message} />
    <div className="panel spaced"><Data state={state}>{data =>
      <Table label={title} columns={['Name', ...(data.catalogue ? ['Status', ...(admin ? ['Actions'] : [])] : [])]}
        rows={data[type].map(row => ({ key: row.id, cells: [row.name, ...(data.catalogue ? [<Badge>{row.active ? 'Active' : 'Inactive'}</Badge>,
          ...(admin ? [<button disabled={confirmation.busy} type="button" onClick={() => { setMessage(''); setEditing(row); }}>Edit</button>] : [])] : [])] }))} />
    }</Data></div>
    {confirmation.dialog}
  </Page>;
}
~~~~


**Replace this:**

~~~~jsx

export function Settings({ user }) {
  const submission = useSubmission();
  return <Page title="Settings">
    <section className="panel"><h2>Account details</h2><dl className="specs">
~~~~


**With this:**

~~~~jsx

export function Settings({ user }) {
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  return <Page title="Settings">
    <section className="panel"><h2>Account details</h2><dl className="specs">
~~~~


**Replace this:**

~~~~jsx
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      submission.run(async () => {
        if (body.replacement !== body.confirmation) throw new Error('The new passwords do not match.');
        await api('/account/password', { method: 'PUT', body: { current: body.current, replacement: body.replacement } });
        form.reset();
        return 'Password updated. Other sessions have been signed out.';
      });
    }}><h2>Change password</h2><div className="form-grid">
~~~~


**With this:**

~~~~jsx
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      setMessage('');
      if (body.replacement !== body.confirmation) return reportFieldError(form, 'confirmation', 'The new passwords do not match.');
      confirmation.review({
        title: 'Change Password', message: 'Update your password? Other sessions will be signed out.', confirmLabel: 'Update Password',
      }, async () => {
        await api('/account/password', { method: 'PUT', body: { current: body.current, replacement: body.replacement } });
        form.reset();
        setMessage('Password updated. Other sessions have been signed out.');
      });
    }}><h2>Change password</h2><div className="form-grid">
~~~~


**Replace this:**

~~~~jsx
      <label>New password<input name="replacement" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
      <label>Confirm new password<input name="confirmation" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
    </div><Notice {...submission.feedback} /><div className="actions"><button className="primary" disabled={submission.busy}>Update password</button></div></form>
  </Page>;
}
~~~~


**With this:**

~~~~jsx
      <label>New password<input name="replacement" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
      <label>Confirm new password<input name="confirmation" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
    </div><Notice message={message} /><div className="actions"><button className="primary" disabled={confirmation.busy}>Update password</button></div></form>
    {confirmation.dialog}
  </Page>;
}
~~~~


**Replace this:**

~~~~jsx
export function Users({ user }) {
  const state = useData('/users');
  const submission = useSubmission();
  const activation = useSubmission();
  const [selected, setSelected] = useState(null);
  return <Page title="Users" detail="Manage administrator and inventory staff accounts.">
    <form className="panel stack" onSubmit={event => {
~~~~


**With this:**

~~~~jsx
export function Users({ user }) {
  const state = useData('/users');
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  function changeStatus(row) {
    setMessage('');
    confirmation.review({
      title: row.active ? 'Deactivate Account' : 'Reactivate Account',
      message: row.active ? 'Deactivate this account? Its active sessions will end.' : 'Allow this account to sign in again?',
      variant: row.active ? 'destructive' : 'normal',
      confirmLabel: row.active ? 'Deactivate' : 'Reactivate',
      children: <p>{row.username}</p>,
    }, async () => {
      await api('/users/' + row.id, { method: 'PATCH', body: { active: !row.active } });
      state.retry();
      setMessage(row.active ? 'Account deactivated.' : 'Account reactivated.');
    });
  }
  return <Page title="Users" detail="Manage administrator and inventory staff accounts.">
    <form className="panel stack" onSubmit={event => {
~~~~


**Replace this:**

~~~~jsx
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      submission.run(async () => {
        await api('/users', { body, method: 'POST' });
        form.reset(); state.retry();
        return 'Created ' + body.username + '.';
      });
    }}><h2>Add account</h2><div className="form-grid">
~~~~


**With this:**

~~~~jsx
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      setMessage('');
      if (!/^[a-z0-9._-]+$/i.test(body.username.trim())) {
        return reportFieldError(form, 'username', 'Use letters, numbers, dots, underscores, or hyphens.');
      }
      confirmation.review({
        title: 'Add Account', message: 'Create this account?', confirmLabel: 'Create Account', children: <p>{body.username}</p>,
      }, async () => {
        await api('/users', { body, method: 'POST' });
        form.reset(); state.retry();
        setMessage('Created ' + body.username + '.');
      });
    }}><h2>Add account</h2><div className="form-grid">
~~~~


**Replace this:**

~~~~jsx
      <label>Temporary password<input name="password" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
      <label>Role<select name="role"><option value="staff">Inventory staff</option><option value="admin">Administrator</option></select></label>
    </div><Notice {...submission.feedback} /><div className="actions"><button className="primary" disabled={submission.busy}>Create account</button></div></form>
    <div className="panel spaced"><Notice message={activation.feedback.message} />
      <Data state={state}>{data => <Table label="User accounts" columns={['Username', 'Display name', 'Role','Status','Actions']}
        rows={data.map(row => ({ key: row.id, cells: [
          row.username, row.name || '—',
          row.role === 'admin' ? 'Administrator' : 'Inventory staff', <Badge>{row.active ? 'Active' : 'Inactive'}</Badge>,
          row.id === user.id ? null : <button onClick={() => { activation.clear(); setSelected(row); }}>{row.active ? 'Deactivate' : 'Reactivate'}</button>,
        ] }))} />}</Data>
    </div>
    {selected && <Confirm title={(selected.active ? 'Deactivate ' : 'Reactivate ') + selected.username + '?'}
      error={activation.feedback.error} busy={activation.busy} onClose={() => setSelected(null)}
      onConfirm={() => activation.run(async () => {
        await api('/users/' + selected.id, { method: 'PATCH', body: { active: !selected.active } });
        setSelected(null); state.retry();
        return selected.active ? 'Account deactivated.' : 'Account reactivated.';
      })}>
      <p>{selected.active ? 'The account will be signed out.' : 'The account will be able to sign in again.'}</p>
    </Confirm>}
  </Page>;
}
~~~~


**With this:**

~~~~jsx
      <label>Temporary password<input name="password" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
      <label>Role<select name="role"><option value="staff">Inventory staff</option><option value="admin">Administrator</option></select></label>
    </div><div className="actions"><button className="primary" disabled={confirmation.busy}>Create account</button></div></form>
    <div className="panel spaced"><Notice message={message} />
      <Data state={state}>{data => <Table label="User accounts" columns={['Username', 'Display name', 'Role','Status','Actions']}
        rows={data.map(row => ({ key: row.id, cells: [
          row.username, row.name || '—',
          row.role === 'admin' ? 'Administrator' : 'Inventory staff', <Badge>{row.active ? 'Active' : 'Inactive'}</Badge>,
          row.id === user.id ? null : <button type="button" disabled={confirmation.busy} onClick={() => changeStatus(row)}>{row.active ? 'Deactivate' : 'Reactivate'}</button>,
        ] }))} />}</Data>
    </div>
    {confirmation.dialog}
  </Page>;
}
~~~~


## File: `frontend/src/posting.jsx`

**Replace this:**

~~~~jsx
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Page, movementNames } from './ui.jsx';

function newLine() {
~~~~


**With this:**

~~~~jsx
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Data, Notice, Page, movementNames, reportFieldError, useConfirmation } from './ui.jsx';

const postingReview = {
  opening: { title: 'Confirm Opening Stock', confirmLabel: 'Post Opening Stock',
    message: 'Post these starting balances? Opening stock must be the first posting for each product and location.' },
  in: { title: 'Confirm Stock In', confirmLabel: 'Confirm Stock In',
    message: 'Post this Stock In transaction and increase the recorded quantities?' },
  out: { title: 'Confirm Stock Out', confirmLabel: 'Confirm Stock Out',
    message: 'Post this Stock Out transaction and decrease the recorded quantities?' },
};

function newLine() {
~~~~


**Replace this:**

~~~~jsx
  const [lines, setLines] = useState(() => [newLine()]);
  const [form, setForm] = useState({ reference: '', reason: '', effectiveDate: '' });
  const [pending, setPending] = useState(null);
  const [retry, setRetry] = useState(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);

  function update(key, data) {
    setLines(previous => previous.map(line => line.key === key ? { ...line, ...data } : line));
  }
  function review(event) {
    event.preventDefault();
    setError(''); setResult('');
    const body = { kind, ...form, lines: lines.map(line => ({
      productId: line.product.id, locationId: Number(line.locationId), quantity: Number(line.quantity),
~~~~


**With this:**

~~~~jsx
  const [lines, setLines] = useState(() => [newLine()]);
  const [form, setForm] = useState({ reference: '', reason: '', effectiveDate: '' });
  const [retry, setRetry] = useState(null);
  const [result, setResult] = useState('');
  const confirmation = useConfirmation();

  function update(key, data) {
    setLines(previous => previous.map(line => line.key === key ? { ...line, ...data } : line));
  }
  function review(event, locations) {
    event.preventDefault();
    setResult('');
    if (kind === 'out' && !form.reason.trim()) return reportFieldError(event.currentTarget, 'reason', 'Enter a reason for issuing stock.');
    const pairs = new Set();
    for (const line of lines) {
      if (!line.product) return;
      if (line.product.stock_unit && line.product.stock_unit !== 'pieces') {
        return reportFieldError(event.currentTarget, 'quantity-' + line.key, 'Only products measured in pieces can be posted.');
      }
      const pair = line.product.id + ':' + line.locationId;
      if (pairs.has(pair)) return reportFieldError(event.currentTarget, 'quantity-' + line.key, 'Combine duplicate product and location lines.');
      pairs.add(pair);
    }
    const body = { kind, ...form, lines: lines.map(line => ({
      productId: line.product.id, locationId: Number(line.locationId), quantity: Number(line.quantity),
~~~~


**Replace this:**

~~~~jsx
    const signature = JSON.stringify(body);
    const requestId = retry?.signature === signature ? retry.requestId : crypto.randomUUID();
    setPending({ body: { ...body, requestId }, signature, requestId });
  }
  async function submit() {
    setBusy(true); setError(''); setRetry(pending);
    try {
      const response = await api('/movements', { method: 'POST', body: pending.body });
      setResult('Movement #' + response.id + ' posted.');
      setLines([newLine()]); setForm({ reference: '', reason: '', effectiveDate: '' });
      setPending(null); setRetry(null);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  const copy = {
~~~~


**With this:**

~~~~jsx
    const signature = JSON.stringify(body);
    const requestId = retry?.signature === signature ? retry.requestId : crypto.randomUUID();
    confirmation.review({ ...postingReview[kind], backLabel: 'Back to Edit', children: <>
      {body.reference && <p>Reference No. {body.reference}</p>}
      <ul className="review-lines">{lines.map(line => <li key={line.key}>{line.product.sku} · {line.product.name} · {
        locations.find(location => location.id === Number(line.locationId))?.name} · {line.quantity} {line.product.stock_unit || 'pieces'}</li>)}</ul>
    </> }, async () => {
      setRetry({ signature, requestId });
      const response = await api('/movements', { method: 'POST', body: { ...body, requestId } });
      setResult('Movement ' + (response.reference || '#' + response.id) + ' posted.');
      setLines([newLine()]); setForm({ reference: '', reason: '', effectiveDate: '' });
      setRetry(null);
    });
  }
  const copy = {
~~~~


**Replace this:**

~~~~jsx
  return <Page title={movementNames[kind]} detail={copy[kind]}>
    <Notice message={result} />
    <Data state={lookups}>{({ locations }) => locations.length ? <form className="panel stack" onSubmit={review}>
      <div className="form-grid">
        {kind === 'opening' && <label>Cutover date<input type="date" required value={form.effectiveDate}
          onChange={event => setForm({ ...form, effectiveDate: event.target.value })} /></label>}
        <label>Reference<input maxLength="120" value={form.reference}
          onChange={event => setForm({ ...form, reference: event.target.value })} /></label>
        <label className="full">Reason {kind !== 'out' && '(optional)'}<textarea maxLength="500" required={kind === 'out'}
          value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} /></label>
      </div>
~~~~


**With this:**

~~~~jsx
  return <Page title={movementNames[kind]} detail={copy[kind]}>
    <Notice message={result} />
    <Data state={lookups}>{({ locations }) => locations.length ? <form className="panel stack" onSubmit={event => review(event, locations)}>
      <div className="form-grid">
        {kind === 'opening' && <label>Cutover date<input type="date" required max={new Date().toISOString().slice(0, 10)} value={form.effectiveDate}
          onChange={event => setForm({ ...form, effectiveDate: event.target.value })} /></label>}
        <label>Reference<input maxLength="120" value={form.reference}
          onChange={event => setForm({ ...form, reference: event.target.value })} /></label>
        <label className="full">Reason {kind !== 'out' && '(optional)'}<textarea name="reason" maxLength="500" required={kind === 'out'}
          value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} /></label>
      </div>
~~~~


**Replace this:**

~~~~jsx
          {locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select></label>
        <label>Quantity (pieces)<input required type="number" min="1" max="2147483647" step="1" value={line.quantity}
          onChange={event => update(line.key, { quantity: event.target.value })} /></label>
        {lines.length > 1 && <button className="remove-line" type="button" onClick={() => setLines(lines.filter(item => item.key !== line.key))}
~~~~


**With this:**

~~~~jsx
          {locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select></label>
        <label>Quantity (pieces)<input name={'quantity-' + line.key} required type="number" min={kind === 'opening' ? 0 : 1} max="2147483647" step="1" value={line.quantity}
          onChange={event => update(line.key, { quantity: event.target.value })} /></label>
        {lines.length > 1 && <button className="remove-line" type="button" onClick={() => setLines(lines.filter(item => item.key !== line.key))}
~~~~


**Replace this:**

~~~~jsx
      <div className="actions"><button type="button" disabled={lines.length >= 100}
        onClick={() => setLines([...lines, newLine()])}>Add line</button>
        <button className="primary">Review posting</button></div>
      {pending && <Confirm title={'Post ' + movementNames[kind] + '?'} busy={busy} error={error}
        onClose={() => { setPending(null); setError(''); }} onConfirm={submit}>
        <p>{lines.length} {lines.length === 1 ? 'line' : 'lines'} · {lines.reduce((sum, line) => sum + Number(line.quantity), 0)} pieces</p>
        <ul className="review-lines">{lines.map(line => <li key={line.key}>{line.product.sku} · {locations.find(item => item.id === Number(line.locationId))?.name} · {line.quantity} pieces</li>)}</ul>
      </Confirm>}
    </form> : <p className="panel">A <Link to="/locations">location</Link> is required before posting stock.</p>}</Data>
  </Page>;
~~~~


**With this:**

~~~~jsx
      <div className="actions"><button type="button" disabled={lines.length >= 100}
        onClick={() => setLines([...lines, newLine()])}>Add line</button>
        <button className="primary" disabled={confirmation.busy}>Review posting</button></div>
      {confirmation.dialog}
    </form> : <p className="panel">A <Link to="/locations">location</Link> is required before posting stock.</p>}</Data>
  </Page>;
~~~~


## File: `frontend/test/account.spec.js`

**Replace this:**

~~~~javascript
  const user = { id: 7, username: 'test-admin', role: 'admin', name: 'Test Administrator', profileImage: null, inventoryAvailable: false };
  let signedIn = false;
  let loggedOut = false;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
~~~~


**With this:**

~~~~javascript
  const user = { id: 7, username: 'test-admin', role: 'admin', name: 'Test Administrator', profileImage: null, inventoryAvailable: false };
  let signedIn = false;
  let logoutRequests = 0;
  let finishLogout;
  const logoutResponse = new Promise(resolve => { finishLogout = resolve; });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
~~~~


**Replace this:**

~~~~javascript
    if (path !== '/api/session') throw new Error('Unexpected API request ' + path);
    if (method === 'POST') { signedIn = true; return route.fulfill({ json: user }); }
    if (method === 'DELETE') { signedIn = false; loggedOut = true; return route.fulfill({ status: 204 }); }
    return signedIn ? route.fulfill({ json: user }) : route.fulfill({ status: 401, json: { error: 'Sign in to continue.' } });
  });
~~~~


**With this:**

~~~~javascript
    if (path !== '/api/session') throw new Error('Unexpected API request ' + path);
    if (method === 'POST') { signedIn = true; return route.fulfill({ json: user }); }
    if (method === 'DELETE') {
      logoutRequests++;
      if (logoutRequests === 1) return route.fulfill({ status: 503, json: { error: 'Could not end your session.' } });
      await logoutResponse;
      signedIn = false;
      return route.fulfill({ status: 204 });
    }
    return signedIn ? route.fulfill({ json: user }) : route.fulfill({ status: 401, json: { error: 'Sign in to continue.' } });
  });
~~~~


**Replace this:**

~~~~javascript
  await page.evaluate(axe.source);
  expect(await page.evaluate(async () => (await window.axe.run()).violations.map(item => item.id))).toEqual([]);
  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(loggedOut).toBe(true);
});
~~~~


**With this:**

~~~~javascript
  await page.evaluate(axe.source);
  expect(await page.evaluate(async () => (await window.axe.run()).violations.map(item => item.id))).toEqual([]);
  const logout = page.getByRole('region', { name: 'Account menu' }).getByRole('button', { name: 'Log Out' });
  const dialog = page.getByRole('dialog', { name: 'Confirm Logout' });
  await page.getByLabel('New password', { exact: true }).fill('preserve-this-value');
  await logout.click();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Log Out' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(profile).toBeFocused();
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue('preserve-this-value');
  expect(logoutRequests).toBe(0);

  await profile.click();
  await logout.click();
  await dialog.getByRole('button', { name: 'Log Out' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Could not end your session.');
  await expect(page).toHaveURL(/\/settings$/);
  expect(signedIn).toBe(true);

  await dialog.getByRole('button', { name: 'Log Out' }).click();
  const pending = dialog.getByRole('button', { name: 'Logging out…' });
  await expect(pending).toBeDisabled();
  await pending.evaluate(button => button.click());
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  finishLogout();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  expect(logoutRequests).toBe(2);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(0);
});

test('account and password changes require validated confirmation', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Shared account forms are tested on desktop.');
  const actor = { id: 1, username: 'admin', name: 'Administrator', role: 'admin' };
  const records = [];
  const writes = [];
  await page.route('**/api/**', async route => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === '/api/session') return route.fulfill({ json: actor });
    if (pathname === '/api/users' && request.method() === 'GET') return route.fulfill({ json: records });
    writes.push(pathname);
    if (pathname === '/api/users') {
      const { username, displayName: name, role } = request.postDataJSON();
      records.push({ id: 2, username, name, role, active: true });
      return route.fulfill({ status: 201, json: { id: 2 } });
    }
    if (pathname === '/api/users/2') {
      records[0].active = request.postDataJSON().active;
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/account/password') return route.fulfill({ status: 204 });
    throw new Error('Unexpected API request ' + pathname);
  });
  await page.goto(new URL('/users', server).href);
  await page.getByLabel('Username').fill('new staff');
  await page.getByLabel('Temporary password').fill('test-password-123');
  const create = page.getByRole('button', { name: 'Create account', exact: true });
  await create.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Username').fill('new-staff');
  await create.click();
  const account = page.getByRole('dialog', { name: 'Add Account' });
  await account.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Username')).toHaveValue('new-staff');
  expect(writes).toEqual([]);
  await create.click();
  await account.getByRole('button', { name: 'Create Account' }).click();
  await expect(page.getByRole('row', { name: /new-staff/ })).toBeVisible();
  await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
  await page.getByRole('dialog', { name: 'Deactivate Account' }).getByRole('button', { name: 'Deactivate', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reactivate', exact: true })).toBeVisible();

  await page.goto(new URL('/settings', server).href);
  await page.getByLabel('Current password').fill('current-test-password');
  await page.getByLabel('New password', { exact: true }).fill('new-test-password');
  await page.getByLabel('Confirm new password').fill('mismatched-password');
  const update = page.getByRole('button', { name: 'Update password', exact: true });
  await update.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Confirm new password').fill('new-test-password');
  await update.click();
  const password = page.getByRole('dialog', { name: 'Change Password' });
  await expect(password).not.toContainText('new-test-password');
  await password.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue('new-test-password');
  expect(writes).toEqual(['/api/users', '/api/users/2']);
  await update.click();
  await password.getByRole('button', { name: 'Update Password' }).click();
  await expect(page.getByRole('status')).toHaveText('Password updated. Other sessions have been signed out.');
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue('');
  expect(writes).toEqual(['/api/users', '/api/users/2', '/api/account/password']);
});
~~~~


## File: `frontend/test/catalogue.spec.js`

**Replace this:**

~~~~javascript
    labels: { length_mm: 'Length', width_mm: 'Width', thickness_mm: 'Thickness' } } };
  const changes = [];
  let product;
  await page.route('**/api/**', async route => {
~~~~


**With this:**

~~~~javascript
    labels: { length_mm: 'Length', width_mm: 'Width', thickness_mm: 'Thickness' } } };
  const changes = [];
  let categoryAttempts = 0;
  let product;
  await page.route('**/api/**', async route => {
~~~~


**Replace this:**

~~~~javascript
    if (path === '/api/session') return route.fulfill({ json: { id: 1, role: 'admin', name: 'Test Administrator', inventoryAvailable: false } });
    if (path === '/api/lookups') return route.fulfill({ json: data });
    if (path === '/api/products' && req.method() === 'POST') {
      const input = req.postDataJSON();
~~~~


**With this:**

~~~~javascript
    if (path === '/api/session') return route.fulfill({ json: { id: 1, role: 'admin', name: 'Test Administrator', inventoryAvailable: false } });
    if (path === '/api/lookups') return route.fulfill({ json: data });
    if (path === '/api/categories' && req.method() === 'POST') {
      categoryAttempts++;
      if (categoryAttempts === 1) return route.fulfill({ status: 409, json: { error: 'That record already exists.' } });
      data.categories.push({ id: 4, name: req.postDataJSON().name, active: 1 });
      return route.fulfill({ status: 201, json: { id: 4 } });
    }
    if (path === '/api/products' && req.method() === 'POST') {
      const input = req.postDataJSON();
~~~~


**Replace this:**

~~~~javascript
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/products/3') return route.fulfill({ json: product });
    if (path === '/api/locations/2') {
~~~~


**With this:**

~~~~javascript
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/products/3' && req.method() === 'PUT') {
      const input = req.postDataJSON();
      changes.push(input);
      product.name = input.name;
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/products/3') return route.fulfill({ json: product });
    if (path === '/api/locations/2') {
~~~~


**Replace this:**

~~~~javascript

  await page.goto(new URL('/products/new', origin).href);
  await page.getByLabel('SKU').fill('000x-1');
  await page.getByLabel('Product name').fill('Sample plate');
~~~~


**With this:**

~~~~javascript

  await page.goto(new URL('/products/new', origin).href);
  const saveProduct = page.getByRole('button', { name: 'Save product' });
  await saveProduct.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('SKU').fill('000x-1');
  await page.getByLabel('Product name').fill('Sample plate');
~~~~


**Replace this:**

~~~~javascript
  await page.getByLabel('Thickness (mm)').fill('6.000');
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByRole('heading', { name: 'Sample plate' })).toBeVisible();
  expect(changes[0]).toMatchObject({ sku: '000x-1', stockUnit: 'plates', remnantTracking: true, length_mm: '1000.125', locationId: '2' });
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Activate', exact: true })).toBeVisible();

  await page.goto(new URL('/locations', origin).href);
~~~~


**With this:**

~~~~javascript
  await page.getByLabel('Thickness (mm)').fill('6.000');
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveCount(0);
  await saveProduct.click();
  const add = page.getByRole('dialog', { name: 'Add Product' });
  await expect(add).toContainText('000x-1 · Sample plate');
  await add.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('SKU')).toHaveValue('000x-1');
  expect(changes).toHaveLength(0);
  await saveProduct.click();
  await add.getByRole('button', { name: 'Add Product' }).click();
  await expect(page.getByRole('heading', { name: 'Sample plate' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Product added.');
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({ sku: '000x-1', stockUnit: 'plates', remnantTracking: true, length_mm: '1000.125', locationId: '2' });
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog', { name: 'Archive Product' }).getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Activate', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Activate', exact: true }).click();
  await page.getByRole('dialog', { name: 'Restore Product' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('link', { name: 'Edit product' }).click();
  await page.getByLabel('Product name').fill('Updated plate');
  await saveProduct.click();
  await page.getByRole('dialog', { name: 'Confirm Changes' }).getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('heading', { name: 'Updated plate' })).toBeVisible();
  expect(changes).toHaveLength(2);

  await page.goto(new URL('/locations', origin).href);
~~~~


**Replace this:**

~~~~javascript
  await page.getByLabel('Status', { exact: true }).selectOption('false');
  await page.getByRole('button', { name: 'Save location', exact: true }).click();
  await expect(page.getByRole('row', { name: /Renamed rack/ })).toContainText('Inactive');
});
~~~~


**With this:**

~~~~javascript
  await page.getByLabel('Status', { exact: true }).selectOption('false');
  await page.getByRole('button', { name: 'Save location', exact: true }).click();
  await page.getByRole('dialog', { name: 'Archive Location' }).getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('row', { name: /Renamed rack/ })).toContainText('Inactive');

  await page.goto(new URL('/categories', origin).href);
  await page.getByLabel('Name', { exact: true }).fill('New category');
  const addCategory = page.getByRole('button', { name: 'Add category', exact: true });
  await addCategory.click();
  const category = page.getByRole('dialog', { name: 'Add Category' });
  await category.getByRole('button', { name: 'Add Category' }).click();
  await expect(category.getByRole('alert')).toHaveText('That record already exists.');
  await expect(page.getByText('Added New category.')).toHaveCount(0);
  await category.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('New category');
  await addCategory.click();
  await category.getByRole('button', { name: 'Add Category' }).click();
  await expect(page.getByRole('row', { name: /New category/ })).toBeVisible();
  expect(categoryAttempts).toBe(2);
});
~~~~


## File: `frontend/test/workspace.spec.js`

**Replace this:**

~~~~javascript
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Main Inventory', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Main Inventory', exact: true })).toBeVisible();
  const session = await page.request.get('/api/session');
  expect(session.status()).toBe(200);
~~~~


**With this:**

~~~~javascript
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Product Master', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Product Master', exact: true })).toBeVisible();
  const session = await page.request.get('/api/session');
  expect(session.status()).toBe(200);
~~~~


**Replace this:**

~~~~javascript
  await page.getByRole('button', { name: /^Account menu/ }).click();
  await page.getByRole('button', { name: 'Log Out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect((await page.request.get('/api/products')).status()).toBe(401);
~~~~


**With this:**

~~~~javascript
  await page.getByRole('button', { name: /^Account menu/ }).click();
  await page.getByRole('button', { name: 'Log Out', exact: true }).click();
  await page.getByRole('dialog', { name: 'Confirm Logout' }).getByRole('button', { name: 'Log Out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect((await page.request.get('/api/products')).status()).toBe(401);
~~~~


## File: `scripts/verify-live-auth.js`

**Replace this:**

~~~~javascript
      item.id === expected[index].id && item.sku === expected[index].sku && item.name === expected[index].name));

  step = 'Render Main Inventory with the live catalogue table';
  await page.goto(origin + '/products');
  await page.getByRole('heading', { name: 'Main Inventory', exact: true }).waitFor();
  if (received.length) await page.getByRole('region', { name: 'Inventory products', exact: true }).getByRole('table').waitFor();
  check(step, true);
  const item = received[0];
~~~~


**With this:**

~~~~javascript
      item.id === expected[index].id && item.sku === expected[index].sku && item.name === expected[index].name));

  step = 'Render Product Master with the live catalogue table';
  await page.goto(origin + '/products');
  await page.getByRole('heading', { name: 'Product Master', exact: true }).waitFor();
  if (received.length) await page.getByRole('region', { name: 'Products', exact: true }).getByRole('table').waitFor();
  check(step, true);
  const item = received[0];
~~~~


**Replace this:**

~~~~javascript
  step = 'Profile logout revokes the MySQL session and blocks replay';
  await page.getByRole('region', { name: 'Account menu' }).getByRole('button', { name: 'Log Out', exact: true }).click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  const replay = await request('/session', { headers: { Cookie: 'javapro_session=' + cookie.value } });
~~~~


**With this:**

~~~~javascript
  step = 'Profile logout revokes the MySQL session and blocks replay';
  await page.getByRole('region', { name: 'Account menu' }).getByRole('button', { name: 'Log Out', exact: true }).click();
  const logout = page.getByRole('dialog', { name: 'Confirm Logout' });
  await logout.getByRole('button', { name: 'Cancel', exact: true }).click();
  check('Cancelling logout preserves the live MySQL session', await sessionExists(browserDigest, account.id));
  await profile.click();
  await page.getByRole('region', { name: 'Account menu' }).getByRole('button', { name: 'Log Out', exact: true }).click();
  await logout.getByRole('button', { name: 'Log Out', exact: true }).click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  const replay = await request('/session', { headers: { Cookie: 'javapro_session=' + cookie.value } });
~~~~


## File: `README.md`

**Replace this:**

~~~~markdown
Database or schema problems return HTTP 503. The backend terminal provides more specific diagnostics.

### Main Inventory, categories, and storage locations

Signed-in users can open Main Inventory and Product Search. Administrators can create products, edit specifications, and activate or deactivate catalogue entries. Categories and storage locations use status changes that retain existing product relationships. A default storage location is optional. Product forms accept metadata. Stock quantity changes belong to the stock posting workflows.

`npm.cmd run db:catalogue:verify` compares the authenticated catalogue API and browser with the live imported rows. Use the masked password procedure in the [Stage 4.3 catalogue report](docs/stage-4-3-catalog-report.txt).
~~~~


**With this:**

~~~~markdown
Database or schema problems return HTTP 503. The backend terminal provides more specific diagnostics.

### Product Master, inventory, categories, and storage locations

Signed-in users can open Product Master, Inventory, and Product Search. Administrators review confirmations before creating products, editing specifications, or changing active status. Categories and storage locations use status changes that retain existing product relationships. A default storage location is optional. Product forms accept metadata. Stock quantity changes belong to the stock posting workflows.

`npm.cmd run db:catalogue:verify` compares the authenticated catalogue API and browser with the live imported rows. Use the masked password procedure in the [Stage 4.3 catalogue report](docs/stage-4-3-catalog-report.txt).
~~~~


## File: `frontend/test/navigation.spec.js`

New file, complete contents.

~~~~javascript
import { expect, test } from '@playwright/test';

const origin = process.env.INVENTORY_ACCOUNT_TEST_URL;
test.skip(!origin, 'Requires the integrated frontend. Inventory API responses are mocked.');

test('sidebar retains the approved order and retired routes leave movement history accessible', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/session') return route.fulfill({ json: { id: 1, name: 'Test Administrator', role: 'admin' } });
    if (pathname === '/api/lookups') return route.fulfill({ json: { categories: [], locations: [] } });
    if (pathname === '/api/products') return route.fulfill({ json: { products: [], total: 0 } });
    if (pathname === '/api/movements') return route.fulfill({ json: {
      movements: ['transfer', 'adjustment', 'disposal'].map((kind, index) => ({
        id: index + 1, kind, reference: 'HISTORY-' + index, username: 'staff', effective_at: '2026-12-01 04:30:00',
        lines: [{ sku: 'HISTORY-SKU', location: 'Historical Rack', quantity_delta: -1, stock_before: 4, stock_after: 3 }],
      })), hasNext: false,
    } });
    throw new Error('Unexpected request ' + pathname);
  });
  await page.goto(new URL('/stock-out', origin).href);
  const menu = page.getByRole('navigation', { name: 'Main navigation', includeHidden: true });
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Toggle navigation' }).click();
  await expect(menu).toBeVisible();
  expect(await menu.locator('.nav-text').allTextContents()).toEqual([
    'Dashboard', 'Product Master', 'Categories', 'Locations', 'Inventory', 'Opening Stock', 'Stock In',
    'Stock Out', 'Movements', 'Material Returns', 'Remnant Inventory', 'Product Search',
    'Customers', 'Excel Import', 'Reports', 'Users', 'Settings',
  ]);
  await expect(menu.getByRole('link', { name: 'Stock Out', exact: true })).toHaveAttribute('aria-current', 'page');
  if (info.project.name !== 'mobile') {
    const toggle = page.getByRole('button', { name: /sidebar/ });
    const initiallyExpanded = await toggle.getAttribute('aria-expanded');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', String(initiallyExpanded !== 'true'));
  }
  await menu.getByRole('link', { name: 'Movements', exact: true }).click();
  for (const label of ['Storage Transfer', 'Stock Adjustment', 'Material Disposal']) {
    await expect(page.getByRole('row', { name: new RegExp(label) })).toBeVisible();
  }
  await page.getByText('View 1 line', { exact: true }).first().click();
  await expect(page.getByText(/Historical Rack.*Stock Before 4.*Stock After 3/).first()).toBeVisible();

  for (const route of ['/transfers', '/adjustments', '/disposal']) {
    await page.goto(new URL(route, origin).href);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  }
  for (const [path, title] of [['products', 'Product Master'], ['search','Product Search'], ['opening-stock','Opening Stock']]) {
    await page.goto(new URL('/' + path, origin).href);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Review posting' })).toBeDisabled();
  expect(errors).toEqual([]);
});
~~~~
