import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { api } from './api.js';
import { Notice } from './ui.jsx';
import { Brand, Workspace } from './Workspace.jsx';
import { Dashboard, History, Reports, Stock } from './overview.jsx';
import { Catalogue, Product, ProductEditor } from './catalogue.jsx';
import { Import, Lookups, Settings, Users } from './operations.jsx';
import { Posting } from './posting.jsx';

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

export function App() {
  const [user, setUser] = useState(undefined);
  const [signOutError, setSignOutError] = useState('');
  const [error, setError] = useState('');
  async function loadSession() {
    setError('');
    setUser(undefined);
    try {
      const session = await api('/session').catch(failure => {
        if (failure.status !== 401) throw failure;
        return api('/health/ready').then(() => null);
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
  return <Routes>
    <Route element={<Workspace user={user} error={signOutError} account={<>
      <span>{user.username}</span><button onClick={async () => {
        setSignOutError('');
        try { await api('/session', { method: 'DELETE' }); setUser(null); }
        catch (failure) { if (failure.status === 401) setUser(null); else setSignOutError(failure.message); }
      }}>Sign out</button>
    </>} />}>
      <Route index element={<Dashboard />} />
      <Route path="/products" element={<Catalogue admin={admin} />} />
      <Route path="/products/new" element={restricted(<ProductEditor />)} />
      <Route path="/products/:id" element={<Product admin={admin} />} />
      <Route path="/products/:id/edit" element={restricted(<ProductEditor />)} />
      <Route path="/categories" element={<Lookups key="categories" type="categories" admin={admin} />} />
      <Route path="/locations" element={<Lookups key="locations" type="locations" admin={admin} />} />
      <Route path="/opening-stock" element={restricted(<Posting key="opening" kind="opening" />)} />
      <Route path="/stock-in" element={<Posting key="in" kind="in" />} />
      <Route path="/stock-out" element={<Posting key="out" kind="out" />} />
      <Route path="/stock" element={<Stock />} />
      <Route path="/search" element={<Catalogue key="search" search />} />
      <Route path="/movements" element={<History admin={admin} />} />
      <Route path="/import" element={restricted(<Import />)} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/users" element={restricted(<Users user={user} />)} />
      <Route path="/settings" element={<Settings user={user} />} />
      <Route path="*" element={<div className="panel"><h1>Page not found</h1><Link to="/">Go to Dashboard</Link></div>} />
    </Route>
  </Routes>;
}
