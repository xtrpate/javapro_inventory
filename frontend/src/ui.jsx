import { Link } from 'react-router-dom';
import { Fragment, useEffect, useId, useRef, useState } from 'react';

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

export function AddProductButton({ back }) {
  return <Link className="button primary" to="/inventory/products/new" state={{ back }}>Add Product</Link>;
}

export function Table({ columns, rows, empty = 'No records found.', label, className, showEmptyHeader = false }) {
  if (!rows.length && !showEmptyHeader) return <p className="empty">{empty}</p>;
  return <div className={['table-wrap', className].filter(Boolean).join(' ')} tabIndex="0" role="region" aria-label={label || 'Table'}>
    <table><thead><tr>{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{!rows.length && <tr><td colSpan={columns.length} className="empty">{empty}</td></tr>}
        {rows.map(({ key, cells, onClick, detail }) => <Fragment key={key}><tr className={onClick ? 'clickable-row' : undefined}
        onClick={onClick && (event => {
          if (!event.defaultPrevented && !event.target.closest('a,button,details,input,select,textarea')) onClick();
        })}>{cells.map((cell, index) => <td key={index}>{cell ?? '—'}</td>)}</tr>
          {detail && <tr className="table-detail"><td colSpan={columns.length}>{detail}</td></tr>}
        </Fragment>)}</tbody>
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

export function Confirm({ title, message, children, onClose, onConfirm, busy, disabled, error,
  backLabel = 'Cancel', confirmLabel = 'Confirm', pendingLabel = 'Submitting…', variant = 'normal', className,
  initialFocus, closeLabel, formId }) {
  const ref = useRef(null);
  const cancel = useRef(null);
  const id = useId();
  const messageId = useId();
  useEffect(() => {
    const trigger = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    (initialFocus?.current || cancel.current)?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [initialFocus]);
  return <dialog ref={ref} className={['confirmation-dialog', className].filter(Boolean).join(' ')}
    aria-labelledby={id} aria-describedby={message ? messageId : undefined} onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <h2 id={id}>{title}</h2>
    {closeLabel && <button type="button" className="dialog-close" aria-label={closeLabel} disabled={busy} onClick={onClose}>×</button>}
    {message && <p id={messageId}>{message}</p>}
    {children}<Notice error={error} />
    {busy && <span role="status" className="sr-only">{pendingLabel}</span>}
    <div className="actions"><button ref={cancel} type="button" disabled={busy} onClick={onClose}>{backLabel}</button>
      <button type={formId ? 'submit' : 'button'} form={formId}
        className={variant === 'destructive' ? 'destructive' : 'primary'} disabled={busy || disabled}
        onClick={formId ? undefined : onConfirm}>{busy ? pendingLabel : confirmLabel}</button>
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
      if (failure.field && options.onFieldError) {
        action.current = null;
        setOptions(null);
        options.onFieldError(failure.field, failure.message);
      } else setError(failure.message);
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

export const number = value => new Intl.NumberFormat().format(value);
export const movementNames = {
  opening: 'Opening Stock',
  in: 'Stock In',
  out: 'Stock Out',
  reversal: 'Reversal',
  return: 'Material Return',
  remnant_return: 'Partial Material Return',
  remnant_out: 'Remnant Issue',
  transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment',
  disposal: 'Material Disposal',
  'return-unused-full': 'Return — Unused Material',
};

export function displayDate(value) {
  return new Intl.DateTimeFormat('en-SG', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Singapore',
  }).format(new Date(value.replace(' ', 'T') + 'Z'));
}
