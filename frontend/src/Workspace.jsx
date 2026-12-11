import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import IconArrowsExchange from '@tabler/icons-react/icons/IconArrowsExchange';
import IconBox from '@tabler/icons-react/icons/IconBox';
import IconBuildingWarehouse from '@tabler/icons-react/icons/IconBuildingWarehouse';
import IconAddressBook from '@tabler/icons-react/icons/IconAddressBook';
import IconAdjustments from '@tabler/icons-react/icons/IconAdjustments';
import IconArrowRight from '@tabler/icons-react/icons/IconArrowRight';
import IconTrash from '@tabler/icons-react/icons/IconTrash';
import IconChartBar from '@tabler/icons-react/icons/IconChartBar';
import IconFileSpreadsheet from '@tabler/icons-react/icons/IconFileSpreadsheet';
import IconLayoutDashboard from '@tabler/icons-react/icons/IconLayoutDashboard';
import IconLayoutSidebarLeftCollapse from '@tabler/icons-react/icons/IconLayoutSidebarLeftCollapse';
import IconLayoutSidebarLeftExpand from '@tabler/icons-react/icons/IconLayoutSidebarLeftExpand';
import IconMenu2 from '@tabler/icons-react/icons/IconMenu2';
import IconPackageExport from '@tabler/icons-react/icons/IconPackageExport';
import IconPackageImport from '@tabler/icons-react/icons/IconPackageImport';
import IconReport from '@tabler/icons-react/icons/IconReport';
import IconArrowBackUp from '@tabler/icons-react/icons/IconArrowBackUp';
import IconSearch from '@tabler/icons-react/icons/IconSearch';
import IconSettings from '@tabler/icons-react/icons/IconSettings';
import IconStack2 from '@tabler/icons-react/icons/IconStack2';
import IconTags from '@tabler/icons-react/icons/IconTags';
import IconUsers from '@tabler/icons-react/icons/IconUsers';
import IconX from '@tabler/icons-react/icons/IconX';
import { Notice } from './ui.jsx';

function RemnantIcon({ size, stroke, ...props }) {
  return <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d="M12 15.343V12l8.71-5" />
    <path d="m17 22-3-3 3-3" />
    <path d="M21 15V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4" />
    <path d="M22 22v-1a2 2 0 0 0-2-2h-6" />
    <path d="M3.29 7 12 12" />
    <path d="m7.5 4.27 9 5.15" />
  </svg>;
}

const groups = [
  ['Overview', [['/', 'Dashboard', IconLayoutDashboard]]],
  ['Catalogue', [['/products', 'Product Master', IconBox], ['/categories', 'Categories', IconTags], ['/locations', 'Locations', IconBuildingWarehouse]]],
  ['Inventory', [['/inventory', 'Inventory', IconChartBar],
    ['/opening-stock', 'Opening Stock', IconStack2, true], ['/stock-in', 'Stock In', IconPackageImport], ['/stock-out', 'Stock Out', IconPackageExport],
    ['/transfers', 'Storage Transfers', IconArrowRight], ['/adjustments', 'Stock Adjustments', IconAdjustments], ['/disposal', 'Material Disposal', IconTrash],
    ['/returns', 'Material Returns', IconArrowBackUp], ['/remnants', 'Remnant Inventory', RemnantIcon],
    ['/movements', 'Movements', IconArrowsExchange], ['/search', 'Product Search', IconSearch]]],
  ['Operations', [['/customers', 'Customers', IconAddressBook], ['/import', 'Excel Import', IconFileSpreadsheet, true], ['/reports', 'Reports', IconReport]]],
  ['Administration', [['/users', 'Users', IconUsers, true], ['/settings', 'Settings', IconSettings]]],
];
const links = groups.flatMap(([, entries]) => entries);
const sidebarStorageKey = 'javapro.sidebar.width';
const tabletQuery = '(min-width: 1024px) and (max-width: 1279px)';

function subscribeToTabletWidth(listener) {
  const media = window.matchMedia(tabletQuery);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

const isTabletWidth = () => window.matchMedia(tabletQuery).matches;

function readSidebarWidth() {
  try {
    const width = window.localStorage.getItem(sidebarStorageKey);
    return width === 'compact' || width === 'expanded' ? width : null;
  } catch { return null; }
}

export function Brand() {
  return <div className="brand">
    <img className="brand-mark" src={`${import.meta.env.BASE_URL}javapro-logo.jpg`} width="48" height="48" alt="" />
    <div><strong>JAVA<span>PRO</span></strong><small>Inventory Management</small></div>
  </div>;
}

export function Workspace({ user, account, error }) {
  const { pathname } = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [width, setWidth] = useState(readSidebarWidth);
  const tablet = useSyncExternalStore(subscribeToTabletWidth, isTabletWidth);
  const compact = width ? width === 'compact' : tablet;
  const mobileToggle = useRef(null);
  const closeToggle = useRef(null);
  const WidthIcon = compact ? IconLayoutSidebarLeftExpand : IconLayoutSidebarLeftCollapse;
  const widthLabel = compact ? 'Expand sidebar' : 'Collapse sidebar';
  const current = links.find(([path]) => path === pathname)?.[1] ||
    (pathname.startsWith('/products/') ? 'Product Master' : pathname === '/notifications' ? 'Notifications' : 'Inventory');

  function toggleWidth() {
    const next = compact ? 'expanded' : 'compact';
    setWidth(next);
    try { window.localStorage.setItem(sidebarStorageKey, next); }
    catch { /* Keep the current choice in memory when browser storage is unavailable. */ }
  }

  function closeDrawer() {
    setDrawer(false);
    mobileToggle.current?.focus();
  }

  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    if (!drawer) return;
    closeToggle.current?.focus();
    const close = event => { if (event.key === 'Escape') closeDrawer(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [drawer]);
  return <div className={'workspace' + (compact ? ' compact' : '') + (drawer ? ' drawer-open' : '')}>
    <a className="skip" href="#main">Skip to content</a>
    {drawer && <div className="overlay" aria-hidden="true" onClick={closeDrawer} />}
    <aside className="sidebar" id="navigation">
      <div className="sidebar-heading">
        <Link to="/" className="brand-link" onClick={() => setDrawer(false)}><Brand /><span className="sr-only">Home</span></Link>
        <button className="sidebar-close" ref={closeToggle} type="button" aria-label="Close navigation" onClick={closeDrawer}>
          <IconX size={20} aria-hidden="true" />
        </button>
      </div>
      <nav aria-label="Main navigation">
        {groups.map(([group, entries]) => {
          const visible = entries.filter(([, , , adminOnly]) => !adminOnly || user.role === 'admin');
          return visible.length > 0 && <div className="nav-group" key={group}>
            <div className="nav-label">{group}</div>
            {visible.map(([path, label, Icon]) => <NavLink end={path === '/'} key={path} to={path} onClick={() => setDrawer(false)}>
              <Icon className="nav-icon" size={20} stroke={1.7} aria-hidden="true" />
              <span className="nav-text">{label}</span>
            </NavLink>)}
          </div>;
        })}
      </nav>
    </aside>
    <header className="topbar">
      <div className="crumbs">
        <button className="menu-mobile" ref={mobileToggle} type="button" aria-label="Toggle navigation" aria-expanded={drawer}
          aria-controls="navigation" onClick={() => setDrawer(!drawer)}><IconMenu2 size={20} aria-hidden="true" /></button>
        <button className="menu-desktop" type="button" aria-label={widthLabel} title={widthLabel} aria-expanded={!compact}
          aria-controls="navigation" onClick={toggleWidth}><WidthIcon size={20} aria-hidden="true" /></button>
        <span>Inventory <span aria-hidden="true">/</span> <strong>{current}</strong></span>
      </div>
      <div className="account">{account}</div>
    </header>
    <main id="main" tabIndex="-1"><Notice error={error} /><Outlet /></main>
  </div>;
}

