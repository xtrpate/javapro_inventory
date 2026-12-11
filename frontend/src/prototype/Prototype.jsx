import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Workspace } from '../Workspace.jsx';
import { Page } from '../ui.jsx';
import { DemoProvider } from './components.jsx';
import { Products, ProductDetails } from './catalogue.jsx';
import { Directory } from './directories.jsx';
import { History, Posting } from './movements.jsx';
import { Import, Settings } from './operations.jsx';
import { MaterialReturns } from './materialReturns.jsx';
import { RemnantInventory } from './remnantViews.jsx';
import { Dashboard } from './dashboard.jsx';
import { Reports } from './summary.jsx';
import { demoAdmin } from './fixtures.js';
import './prototype.css';

function LegacyInventoryRoute() {
  const { search } = useLocation();
  return <Navigate to={'/inventory' + search} replace />;
}

export function Prototype() {
  return <DemoProvider><Routes>
    <Route element={<Workspace prototype user={demoAdmin} account={<Link className="demo-mode" to="/settings" title="Demo changes are stored in this browser">Demo mode</Link>} />}>
      <Route index element={<Dashboard />} />
      <Route path="/products" element={<Products key="master" />} />
      <Route path="/products/:id" element={<ProductDetails />} />
      <Route path="/categories" element={<Directory key="categories" kind="categories" />} />
      <Route path="/locations" element={<Directory key="locations" kind="locations" />} />
      <Route path="/opening-stock" element={<Navigate to="/stock-in?type=initial" replace />} />
      <Route path="/stock-in" element={<Posting key="in" kind="in" />} />
      <Route path="/stock-out" element={<Posting key="out" kind="out" />} />
      <Route path="/returns" element={<MaterialReturns />} />
      <Route path="/remnants" element={<RemnantInventory />} />
      <Route path="/inventory" element={<Products key="stock" view="stock" />} />
      <Route path="/stock" element={<LegacyInventoryRoute />} />
      <Route path="/search" element={<Products key="search" view="search" />} />
      <Route path="/movements" element={<History />} />
      <Route path="/import" element={<Import />} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/users" element={<Directory key="users" kind="users" />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="*" element={<Page title="Page not found"><div className="panel"><Link to="/">Go to Dashboard</Link></div></Page>} />
    </Route>
  </Routes></DemoProvider>;
}
