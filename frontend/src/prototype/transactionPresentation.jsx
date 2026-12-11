import { number } from '../ui.jsx';
import { Specs } from './components.jsx';
import { displayMeasure } from './materialGeometry.js';
import { statusNames } from './materialLedger.js';
import { stockQuantity } from './stockUnits.js';
import { tx } from './transactionLabels.js';

export const provided = value => value == null || value === '' ? 'Not provided' : value;
export const recordedBalance = value => typeof value === 'number' ? number(value) : value ?? '—';

export function MovementQuantity({ children, direction }) {
  return <span className={'movement-quantity' + (direction ? ' movement-quantity-' + direction : '')}>
    {direction === 'in' ? '+' : direction === 'out' ? '−' : ''}{children}
  </span>;
}

export function eventQuantity(event) {
  const material = event.remnantId ? null : event.material;
  const count = event.quantity > 0 ? stockQuantity(material, event.quantity) : '';
  const measure = event.amount > 0 && (!count || event.unit !== 'piece')
    ? event.unit === 'piece' ? stockQuantity(material, event.amount) : displayMeasure(event.unit, event.amount) : '';
  const value = [count, measure].filter(Boolean).join(' · ');
  if (!value) return '—';
  const incoming = ['remnant-return', 'unused-return'].includes(event.kind);
  const outgoing = ['remnant-out', 'inventory-scrap', 'scrap', 'consumed', 'loss'].includes(event.kind);
  return <MovementQuantity direction={incoming ? 'in' : outgoing ? 'out' : undefined}>{value}</MovementQuantity>;
}

const remnantStates = new Set([...Object.values(statusNames), 'Issued material']);

export function eventBalance(event) {
  const { previous, balance } = event;
  if (typeof previous === 'number' || typeof balance === 'number') return { before: tx.before, after: tx.after };
  if (remnantStates.has(previous) || remnantStates.has(balance)) return { before: 'Remnant Status Before', after: 'Remnant Status After' };
  if (event.kind === 'metadata') return { before: 'Condition / Location Before', after: 'Condition / Location After' };
  if (previous != null || balance != null) return { before: 'Allowance Before', after: 'Allowance After' };
  return null;
}

export function eventStock(event) {
  const { before } = eventBalance(event) ?? {};
  return before === tx.before || before === 'Remnant Status Before'
    ? [recordedBalance(event.previous), recordedBalance(event.balance)] : ['—', '—'];
}

export function returnedQuantity(row, events) {
  const usable = events.filter(event => event.reference === row.reference &&
    ['unused-return', 'remnant-return'].includes(event.kind) && event.unit === row.unit);
  const total = usable.reduce((sum, event) => sum + (Number.isFinite(event.amount) && event.amount > 0 ? event.amount : 0), 0);
  if (!total) return '—';
  if (row.unit === 'piece' && !row.parentId) return stockQuantity(row.material, total);
  return displayMeasure(row.unit, total);
}

export function TransactionInfo({ row, type, extra = [] }) {
  return <section className="transaction-section">
    <h3>Transaction Information</h3>
    <Specs items={[
      [tx.reference, row.reference], [tx.type, type], [tx.date, row.date], [tx.by, row.by],
      [tx.purpose, row.reason || row.project], [tx.external, row.externalReference], ['Remarks', row.remarks],
      ...extra,
    ].map(([label, value]) => [label, provided(value)])} />
  </section>;
}
