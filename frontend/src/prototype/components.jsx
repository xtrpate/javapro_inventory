import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Badge, Notice, Pager, Table } from '../ui.jsx';
import { createDemoService, storageKey } from './service.js';
import { nextReference } from './referenceNumbers.js';
import { readDraft, writeDraft } from './drafts.js';
import { tx } from './transactionLabels.js';
import { SuccessModal } from './SuccessModal.jsx';

const DemoContext = createContext(null);
let service;

export function DemoProvider({ children }) {
  if (!service) {
    try { service = createDemoService(window.localStorage); }
    catch { service = createDemoService(null); }
  }
  const data = useSyncExternalStore(service.subscribe, service.getSnapshot);
  const [toast, setToast] = useState(null);
  const [success, setSuccess] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    function sync(event) {
      if (event.key !== storageKey) return;
      try { service.syncStorage(); }
      catch { /* The existing inventory remains usable if the latest browser data cannot be loaded. */ }
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  function notify(message) {
    clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(() => setToast(null), 5000);
  }
  function perform(action, presentation) {
    const result = action(service);
    const persisted = typeof result === 'object' ? result.persisted : result;
    clearTimeout(timer.current);
    setToast(null);
    setSuccess({ ...presentation, result, persisted });
    return result;
  }
  function readStockAlerts(id) {
    try {
      if (!service.readStockAlerts(id)) notify('Read status could only be saved for this visit.');
    } catch (error) { notify(error.message); }
  }
  return <DemoContext.Provider value={{ data, perform, notify, readStockAlerts }}>
    {children}
    {!toast && !success && service.hasIncompatibleStorage() && <div className="demo-toast">
      <Notice error="Saved inventory could not be loaded. The original browser data is preserved. The demo is operating with temporary data." />
    </div>}
    {toast && <div className="demo-toast"><Notice message={toast} /><button onClick={() => setToast(null)} aria-label="Dismiss notification">×</button></div>}
    {success && <SuccessModal {...success} onClose={() => setSuccess(null)} />}
  </DemoContext.Provider>;
}

export function useDemo() {
  return useContext(DemoContext);
}

export function ReferenceField({ prefix, label = tx.reference }) {
  const { data } = useDemo();
  const hint = useId();
  let reference;
  try { reference = nextReference(data,prefix); }
  catch (error) { reference = error.message; }
  return <label>{label}<input aria-label={label} aria-describedby={hint} readOnly value={reference} />
    <small id={hint} className="muted">Assigned automatically on posting.</small></label>;
}

export function Selection({ label, items, value, onChange, empty = 'All', ...props }) {
  return <label>{label}<select aria-label={label} value={value} onChange={event => onChange(event.target.value)} {...props}>
    <option value="">{empty}</option>
    {items.map(item => <option key={item.id} value={item.id}>{item.option || item.name}</option>)}
  </select></label>;
}

export function Search({ value, onChange, placeholder }) {
  return <label>Search<input type="search" value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} /></label>;
}

export function StatusFilter({ value, onChange }) {
  return <Selection label="Status" value={value} onChange={onChange} items={[
    { id: 'active', name: 'Active' }, { id: 'inactive', name: 'Inactive' },
  ]} />;
}
export const hasStatus = (row, value) => !value || Boolean(row.active) === (value === 'active');
export const ActiveBadge = ({ active }) => <Badge>{active ? 'Active' : 'Inactive'}</Badge>;

export function DemoTable({ rows, columns, label, empty, page = 1, setPage, pageSize = 10 }) {
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visible = setPage ? rows.slice((current - 1) * pageSize, current * pageSize) : rows;
  return <>
    <Table rows={visible} columns={columns} label={label} empty={empty} />
    {setPage && rows.length > pageSize && <Pager page={current} hasNext={current * pageSize < rows.length} onChange={setPage} />}
  </>;
}

export function Modal({ title, onClose, children, className = 'demo-modal' }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const focus = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (focus?.isConnected) focus.focus();
    };
  }, []);
  return <dialog className={className} ref={ref} aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="section-heading"><h2 id={id}>{title}</h2><button type="button" onClick={onClose} aria-label="Close dialog">×</button></div>
    {children}
  </dialog>;
}

export function Editor({ title, onClose, onSave, children, dismissOnSave = true, draftKey }) {
  const [error, setError] = useState('');
  const form = useRef(null);
  useLayoutEffect(() => {
    const saved = draftKey && readDraft(draftKey);
    if (!saved) return;
    for (const control of form.current.elements) {
      if (!Object.hasOwn(saved, control.name) || control.disabled || control.readOnly) continue;
      if (control.type === 'select-one' && !Array.from(control.options).some(option => option.value === saved[control.name])) continue;
      if (control.type === 'checkbox') control.checked = saved[control.name] === true;
      else control.value = saved[control.name];
    }
  }, [draftKey]);
  function close() {
    if (draftKey) writeDraft(draftKey, null);
    onClose();
  }
  return <Modal title={title} onClose={close}>
    <form ref={form} className="stack" onChange={event => {
      if (!draftKey) return;
      const values = {};
      for (const control of event.currentTarget.elements) {
        if (!control.name || control.disabled || control.type === 'file' || control.type === 'password') continue;
        values[control.name] = control.type === 'checkbox' ? control.checked : control.value;
      }
      writeDraft(draftKey, values);
    }} onSubmit={event => {
      event.preventDefault();
      setError('');
      try {
        onSave(Object.fromEntries(new FormData(event.currentTarget)));
        if (dismissOnSave) close();
      } catch (failure) { setError(failure.message); }
    }}>
      <div className="form-grid">{children}</div><Notice error={error} />
      <div className="actions"><button type="button" onClick={close}>Cancel</button><button className="primary">Save</button></div>
    </form>
  </Modal>;
}

export function Specs({ items }) {
  return <dl className="specs">{items.map(([name, value]) =>
    <div key={name}><dt>{name}</dt><dd>{value === '' || value == null ? '—' : value}</dd></div>)}</dl>;
}

export function Metrics({ items }) {
  return <div className="metrics">{items.map(([label, value]) =>
    <div className="metric" key={label}><span>{label}</span><strong>{typeof value === 'number' ? new Intl.NumberFormat().format(value) : value}</strong></div>)}</div>;
}

export function Chart({ title, items }) {
  const max = Math.max(1, ...items.map(([, value]) => value));
  return <section className="panel"><h2>{title}</h2><div className="demo-chart">
    {items.map(([name, value]) => <div key={name}><span>{name}</span><meter aria-label={name} min={0} max={max} value={value} /><strong>{value}</strong></div>)}
  </div></section>;
}
