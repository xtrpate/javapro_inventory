import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import IconCheck from '@tabler/icons-react/icons/IconCheck';
import { Notice, Table, number } from '../ui.jsx';
import { displayMeasure } from './materialGeometry.js';
import { materialEventNames } from './materialLedger.js';
import { stockQuantity } from './stockUnits.js';
import { quantityLabel, tx } from './transactionLabels.js';
import { eventBalance, eventQuantity, recordedBalance, returnedQuantity } from './transactionPresentation.jsx';

function SuccessSummary({ result }) {
  if (result?.movement) {
    const { kind, lines } = result.movement;
    return <Table label="Posted Transaction" columns={[tx.product, tx.location, quantityLabel(kind), tx.before, tx.after]}
      rows={lines.map(line => ({
        key: line.product_id + ':' + line.location_id,
        cells: [(line.material?.sku ? line.material.sku + ' · ' : '') + (line.material?.name || '—'), line.location,
          stockQuantity(line.material, line.quantity), recordedBalance(line.previous), recordedBalance(line.balance)],
      }))} />;
  }
  if (result?.issue) {
    const { lines } = result.issue;
    return <Table label="Posted Remnant Issue" columns={['Remnant ID', tx.product, tx.location, 'Remnant Status Before', 'Remnant Status After']}
      rows={lines.map(line => ({ key: line.id, cells: [line.remnantCode, line.material.name, line.location, 'Available', 'Released'] }))} />;
  }
  let fields = [];
  if (result?.returned) {
    const { returned, created, events } = result;
    const quantity = returnedQuantity(returned, events);
    const types = { reusable: 'remnant-return', unused: 'unused-return', scrap: 'scrap', consumed: 'consumed' };
    const restored = events.find(event => event.kind === 'unused-return' && typeof event.previous === 'number');
    fields = [['Source Stock Out Reference No.', returned.sourceReference], [tx.product, returned.material.name],
      ['Return Condition', materialEventNames[types[returned.kind]]]];
    if (quantity !== '—') fields.push(['Quantity Returned', restored ? stockQuantity(returned.material, restored.quantity) : quantity]);
    if (restored) fields.push([tx.before, number(restored.previous)], [tx.after, number(restored.balance)]);
    if (returned.remainingReturnable != null) fields.push(['Remaining Returnable Quantity', number(returned.remainingReturnable)]);
    if (created.length) fields.push(['Remnants Created', created.map(row => row.code).join(', ')]);
    fields.push(['Remaining Allowance', displayMeasure(returned.unit, returned.remaining)]);
    for (const event of events.filter(row => row.amount > 0 && ['scrap', 'consumed', 'loss'].includes(row.kind))) {
      fields.push([quantityLabel(event.kind), eventQuantity(event)]);
    }
  } else if (result?.event) {
    const { event } = result;
    const balance = eventBalance(event);
    fields = [['Remnant ID', event.remnantCode], [tx.location, event.location]];
    if (balance) fields.push([balance.before, event.previous], [balance.after, event.balance]);
    if (event.amount > 0) fields.push([quantityLabel(event.kind), eventQuantity(event)]);
  }
  return fields.length > 0 && <dl className="demo-success-fields">
    {fields.map(([label, value], index) => <div key={label + index}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

export function SuccessModal({ title, message, result, persisted, onClose }) {
  const dialog = useRef(null);
  const done = useRef(null);
  const titleId = useId();
  const messageId = useId();
  const movement = result?.movement || result?.issue || result?.returned || result?.event;
  useEffect(() => {
    const node = dialog.current;
    const previous = document.activeElement;
    node.showModal();
    done.current.focus({ preventScroll: true });
    return () => {
      if (node.open) node.close();
      const target = previous?.isConnected && previous !== document.body ? previous : document.getElementById('main');
      target?.focus({ preventScroll: true });
    };
  }, []);
  function trapFocus(event) {
    if (event.key !== 'Tab') return;
    const controls = [...dialog.current.querySelectorAll('button, a[href], [tabindex="0"]')];
    const edge = event.shiftKey ? controls[0] : controls.at(-1);
    if (document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }
  return <dialog ref={dialog} className="demo-success" aria-labelledby={titleId} aria-describedby={messageId}
    onKeyDown={trapFocus} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header>
      <span className="demo-success-mark" aria-hidden="true"><IconCheck size={26} stroke={2.4} /></span>
      <h2 id={titleId}>{title}</h2>
      <p id={messageId}>{message}</p>
    </header>
    {result?.reference && <p className="demo-success-reference"><span>{result.returned ? 'Return Reference No.' : tx.reference}</span>
      <strong>{result.reference}</strong></p>}
    <SuccessSummary result={result} />
    {!persisted && <Notice error="Browser storage could not be updated. Changes will last for this tab only." />}
    <div className="actions demo-success-actions">
      {movement && result.reference && <Link className="button" to={'/movements?q=' + encodeURIComponent(result.reference)}
        onClick={onClose}>View Movement</Link>}
      <button ref={done} type="button" className="primary" onClick={onClose}>Done</button>
    </div>
  </dialog>;
}
