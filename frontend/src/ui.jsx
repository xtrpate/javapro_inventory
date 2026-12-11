import { Link } from 'react-router-dom';
import { useEffect, useId, useRef } from 'react';

export function Page({ title, detail, action, children }) {
  return <>
    <div className="page-heading"><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>{action}</div>
    {children}
  </>;
}

export function Notice({ error, message }) {
  if (error) return <p className="notice error" role="alert">{error}</p>;
  return message ? <p className="notice" role="status">{message}</p> : null;
}

export function Data({ state, children }) {
  if (state.error) return <div className="panel">
    <Notice error={state.error} /><button onClick={state.retry}>Retry</button>
  </div>;
  return state.data ? children(state.data) : <p role="status" className="panel">Loading…</p>;
}

export function Table({ columns, rows, empty = 'No records found.', label }) {
  if (!rows.length) return <p className="empty">{empty}</p>;
  return <div className="table-wrap" tabIndex="0" role="region" aria-label={label || 'Table'}>
    <table><thead><tr>{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{rows.map(({ key, cells }) => <tr key={key}>{cells.map((cell, index) => <td key={index}>{cell ?? '—'}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

export function Pager({ page, hasNext, onChange }) {
  return <div className="pager">
    <button disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
    <span>Page {page}</span>
    <button disabled={!hasNext} onClick={() => onChange(page + 1)}>Next</button>
  </div>;
}

export function Badge({ children }) {
  return <span className={'badge ' + String(children).toLowerCase().replaceAll(' ', '-')}>{children}</span>;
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

export const number = value => new Intl.NumberFormat().format(value);
export const movementNames = {
  opening: 'Opening Stock',
  in: 'Stock In',
  out: 'Stock Out',
  reversal: 'Reversal',
  'return-unused-full': 'Return — Unused Material',
};

export function displayDate(value) {
  return new Intl.DateTimeFormat('en-SG', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Singapore',
  }).format(new Date(value.replace(' ', 'T') + 'Z'));
}
