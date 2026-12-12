import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Data, Notice, Page, useConfirmation } from './ui.jsx';
import { Brand, Workspace } from './Workspace.jsx';
import { Dashboard, History, StockInHistory } from './overview.jsx';
import { Reports } from './Reports.jsx';
import { Catalogue, Product, ProductEditor } from './catalogue.jsx';
import { Inventory } from './Inventory.jsx';
import { InventoryExcel } from './InventoryExcel.jsx';
import { Settings, Users } from './operations.jsx';
import { AccountProfile } from './AccountProfile.jsx';
import { Customers, LookupDirectory } from './CatalogueDirectories.jsx';
import { passwordError, useFieldValidation, usernameError } from './form-validation.jsx';
import { MaterialReturns } from './MaterialReturns.jsx';
import { RemnantDetails, RemnantInventory } from './RemnantInventory.jsx';
import { Posting } from './posting.jsx';
import { NotificationBell, NotificationProvider, Notifications } from './Notifications.jsx';

function LegacyStock() {
  const { search, state } = useLocation();
  return <Navigate to={{ pathname: '/inventory', search }} state={state} replace />;
}

function LegacyOpening() {
  const { search, state } = useLocation();
  const params = new URLSearchParams(search);
  params.set('type', 'opening');
  return <Navigate to={{ pathname: '/stock-in', search: params.toString() }} state={state} replace />;
}

function StockIn({ admin }) {
  const [params] = useSearchParams();
  const productId = params.get('product');
  const opening = ['opening', 'initial'].includes(params.get('type'));
  const [historyRevision, setHistoryRevision] = useState(0);
  const options = {
    kind: opening ? 'opening' : 'in',
    title: 'Stock In',
    action: opening ? <Link className="button" to="/stock-in">Receive stock</Link> :
      <Link className="button" to="/stock-in?type=opening">Opening Stock</Link>,
    onPosted: () => setHistoryRevision(value => value + 1),
  };
  return <>
    {admin ? productId ? <PrefilledPosting key={productId + options.kind} id={productId} options={options} /> :
      <Posting key={options.kind} {...options} />
      : <Page title="Stock In" detail="Only administrators can post stock." />}
    <StockInHistory key={historyRevision} />
  </>;
}

function PrefilledPosting({ id, options }) {
  const state = useData('/products/' + encodeURIComponent(id));
  return <Data state={state}>{product => <Posting {...options} initialProduct={product} />}</Data>;
}

function StockOut({ admin }) {
  const [historyRevision, setHistoryRevision] = useState(0);
  return <>
    {admin ? <Posting kind="out" onPosted={() => setHistoryRevision(value => value + 1)} />
      : <Page title="Stock Out" detail="Only administrators can post stock." />}
    <StockInHistory kind="out" key={historyRevision} />
  </>;
}

function Login({ onLogin }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const validation = useFieldValidation();
  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    validation.clear();
    const nameError = usernameError(body.username);
    if (nameError) return validation.invalid('username', nameError);
    const secretError = passwordError(body.password);
    if (secretError) return validation.invalid('password', secretError);
    pending.current = true;
    setBusy(true);
    try { onLogin(await api('/session', { method: 'POST', body })); }
    catch (failure) { setError(failure.message); }
    finally { pending.current = false; setBusy(false); }
  }
  return <main className="login"><div className="login-card">
    <div className="login-brand"><Brand /></div>
    <h1>Sign in</h1><Notice error={error} />
    <form ref={validation.form} onSubmit={submit} onChange={validation.clearField} noValidate className="stack">
      <label>Username<input {...validation.input('username')} required autoComplete="username" />{validation.message('username')}</label>
      <label>Password<input {...validation.input('password')} type="password" required autoComplete="current-password" />
        {validation.message('password')}</label>
      <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  </div></main>;
}

function AuthenticatedAccount({ user, onLogOut }) {
  const [open, setOpen] = useState(false);
  const container = useRef(null);
  const trigger = useRef(null);
  const logout = useConfirmation();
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
    <NotificationBell enabled={user.stockAlerts === true} />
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

export function App() {
  const { key: routeKey, pathname } = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(undefined);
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
    const restore = event => { if (event.persisted) loadSession(); };
    window.addEventListener('inventory-session-expired', expire);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('inventory-session-expired', expire);
      window.removeEventListener('pageshow', restore);
    };
  }, []);
  if (user === undefined) return <main className="login"><p role="status">Loading…</p></main>;
  if (error) return <main className="login"><div className="login-card"><Notice error={error} /><button onClick={loadSession}>Retry</button></div></main>;
  if (!user) return <Login onLogin={setUser} />;
  const admin = user.role === 'admin';
  const restricted = element => admin ? element : <Navigate to="/" replace />;
  async function logOut() {
    try { await api('/session', { method: 'DELETE' }); }
    catch (failure) { if (failure.status !== 401) throw failure; }
    setUser(null);
    navigate('/login', { replace: true });
  }
  return <NotificationProvider key={user.id} enabled={user.stockAlerts === true || pathname === '/notifications'}><Routes>
    <Route element={<Workspace user={user} account={<AuthenticatedAccount key={routeKey} user={user} onLogOut={logOut} />} />}>
      <Route index element={<Dashboard admin={admin} />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/products" element={<Catalogue admin={admin} />} />
      <Route path="/products/new" element={restricted(<ProductEditor />)} />
      <Route path="/products/:id" element={<Product admin={admin} />} />
      <Route path="/products/:id/edit" element={restricted(<ProductEditor />)} />
      <Route path="/inventory/products/new" element={restricted(<ProductEditor />)} />
      <Route path="/inventory/products/:id" element={<Product admin={admin} />} />
      <Route path="/inventory/products/:id/edit" element={restricted(<ProductEditor />)} />
      <Route path="/categories" element={<LookupDirectory key="categories" type="categories" admin={admin} />} />
      <Route path="/locations" element={<LookupDirectory key="locations" type="locations" admin={admin} />} />
      <Route path="/opening-stock" element={restricted(<LegacyOpening />)} />
      <Route path="/stock-in" element={<StockIn admin={admin} />} />
      <Route path="/stock-out" element={<StockOut admin={admin} />} />
      <Route path="/returns" element={<MaterialReturns admin={admin} />} />
      <Route path="/remnants" element={<RemnantInventory />} />
      <Route path="/remnants/:id" element={<RemnantDetails admin={admin} />} />
      <Route path="/inventory" element={<Inventory admin={admin} />} />
      <Route path="/stock" element={<LegacyStock />} />
      <Route path="/search" element={<Catalogue search />} />
      <Route path="/movements" element={<History />} />
      <Route path="/import" element={restricted(<InventoryExcel />)} />
      <Route path="/reports" element={<Reports admin={admin} />} />
      <Route path="/notifications" element={<Notifications admin={admin} />} />
      <Route path="/customers" element={<Customers />} />
      <Route path="/users" element={restricted(<Users user={user} />)} />
      <Route path="/settings" element={<Settings user={user} />} />
      <Route path="*" element={<div className="panel"><h1>Page not found</h1><Link to="/">Go to Dashboard</Link></div>} />
    </Route>
  </Routes></NotificationProvider>;
}
