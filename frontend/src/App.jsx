import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Data, Notice } from './ui.jsx';
import { Brand, Workspace } from './Workspace.jsx';
import { Dashboard, History, Reports } from './overview.jsx';
import { Catalogue, Product, ProductEditor } from './catalogue.jsx';
import { Inventory } from './Inventory.jsx';
import { Lookups, Settings, Users } from './operations.jsx';
import { AccountProfile } from './AccountProfile.jsx';
import { PendingFields, PendingWorkflow, postingFields } from './PendingWorkflow.jsx';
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
    return field;
  })} />}</Data>;
}

function Login({ onLogin }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try { onLogin(await api('/session', { method: 'POST', body })); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <main className="login"><div className="login-card">
    <div className="login-brand"><Brand /></div>
    <h1>Sign in</h1><Notice error={error} />
    <form onSubmit={submit} className="stack">
      <label>Username<input name="username" required autoComplete="username" maxLength="80" /></label>
      <label>Password<input name="password" type="password" required autoComplete="current-password" maxLength="128" /></label>
      <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  </div></main>;
}

function AuthenticatedAccount({ user, onLogOut }) {
  const [open, setOpen] = useState(false);
  const container = useRef(null);
  const trigger = useRef(null);
  useEffect(() => {
    if (!open) return;
    const content = container.current;
    content.querySelector('[data-popover-start]')?.focus();
    const closeOutside = event => { if (!content.contains(event.target)) setOpen(false); };
    const closeOnEscape = event => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return <div className="authenticated-account" ref={container}>
    <Link className="button notification-trigger" to="/notifications" aria-label="Notifications">
      <IconBell size={22} aria-hidden="true" />
    </Link>
    <span className="account-separator" aria-hidden="true" />
    <AccountProfile user={user} open={open} triggerRef={trigger} onToggle={() => setOpen(value => !value)}
      onSettings={() => setOpen(false)} onLogOut={() => { setOpen(false); trigger.current?.focus(); onLogOut(); }} />
  </div>;
}

export function App() {
  const { key: routeKey } = useLocation();
  const [user, setUser] = useState(undefined);
  const [signOutError, setSignOutError] = useState('');
  const [error, setError] = useState('');
  async function loadSession() {
    setError('');
    setUser(undefined);
    try {
      const session = await api('/session').catch(failure => {
        if (failure.status !== 401) throw failure;
        return api('/health/database').then(() => null);
      });
      setUser(session);
    } catch (failure) {
      setError(failure.message);
      setUser(null);
    }
  }
  useEffect(() => {
    loadSession();
    const expire = () => setUser(null);
    window.addEventListener('inventory-session-expired', expire);
    return () => window.removeEventListener('inventory-session-expired', expire);
  }, []);
  if (user === undefined) return <main className="login"><p role="status">Loading…</p></main>;
  if (error) return <main className="login"><div className="login-card"><Notice error={error} /><button onClick={loadSession}>Retry</button></div></main>;
  if (!user) return <Login onLogin={setUser} />;
  const admin = user.role === 'admin';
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
      <Route path="/inventory/products/:id/edit" element={restricted(<ProductEditor />)} />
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
        fields={[['Source Stock Out Reference No.'], ['Return Condition','select','',returnConditions], ['Quantity to Return','number'], ['Disposal Reason']]} />} />
      <Route path="/remnants" element={<PendingWorkflow title="Remnant Inventory" action="Release remnant" />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
      <Route path="/stock" element={<LegacyRoute to="/inventory" />} />
      <Route path="/search" element={<Catalogue />} />
      <Route path="/movements" element={<History />} />
      <Route path="/import" element={restricted(<PendingWorkflow title="Excel Import" action="Preview workbook" fields={[["Excel workbook","file"]]} />)} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/notifications" element={<PendingWorkflow title="Notifications" detail="Inventory alerts and unread counts are unavailable until the notification API is connected." />} />
      <Route path="/customers" element={<PendingWorkflow title="Customers" action="Add customer" detail="Customer records require an approved database structure." />} />
      <Route path="/users" element={restricted(<Users user={user} />)} />
      <Route path="/settings" element={<Settings user={user} />} />
      <Route path="*" element={<div className="panel"><h1>Page not found</h1><Link to="/">Go to Dashboard</Link></div>} />
    </Route>
  </Routes>;
}
