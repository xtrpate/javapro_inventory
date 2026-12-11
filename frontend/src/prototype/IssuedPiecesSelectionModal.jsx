import { useState } from 'react';
import { Notice, Pager, number } from '../ui.jsx';
import { Modal, Specs } from './components.jsx';
import { allowanceForPiece } from './materialLedger.js';
import { displayMeasure } from './materialGeometry.js';
import { containsPiece, countPieces, mergePieces, subtractPieces, takePieces } from './pieceRanges.js';

const pageSize = 20;

export function IssuedPiecesSelectionModal({ ledger, eligible, selection, location, onClose, onConfirm }) {
  const { issue, line } = ledger;
  const [selected, setSelected] = useState(() => subtractPieces(selection, subtractPieces(selection, eligible)));
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const count = countPieces(selected);
  const eligibleCount = countPieces(eligible);
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, Number(line.quantity));

  function choose(ranges) {
    setSelected(ranges);
    setError('');
  }

  function setQuantity(value) {
    const quantity = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(quantity) || quantity > eligibleCount) {
      setError('Enter a whole number between 0 and ' + number(eligibleCount) + '.');
      return;
    }
    const retained = takePieces(selected, quantity);
    const remaining = quantity - countPieces(retained);
    choose(mergePieces([...retained, ...takePieces(subtractPieces(eligible, retained), remaining)]));
  }

  return <Modal title="Select Issued Pieces" className="demo-modal demo-modal-wide" onClose={onClose}>
    <div className="stack">
      <Specs items={[
        ['Source Stock Out Reference No.', issue.reference], ['Source Stock Out Line', line.id],
        ['Product Name', line.material.name], ['SKU', line.material.sku],
        ['Original Storage Location', location], ['Originally Issued Quantity', number(line.quantity)],
        ['Previously Returned Quantity', number(ledger.previouslyReturned)],
        ['Previously Consumed or Otherwise Accounted', number(ledger.previouslyAccounted)],
        ['Remaining Returnable Quantity', number(ledger.remainingReturnable)],
      ]} />
      <div className="form-grid">
        <label>Quantity to Return<input type="number" inputMode="numeric" min="0" step="1"
          value={count} onChange={event => setQuantity(event.target.value)} /></label>
        <p className="muted">Quantity selection keeps your eligible selections first, then fills in ascending order.</p>
      </div>
      <Notice error={error} />
      <div className="actions">
        <button type="button" disabled={!eligibleCount} onClick={() => choose(eligible)}>Select All Eligible Pieces</button>
        <button type="button" onClick={() => choose([])}>Clear Selection</button>
      </div>
      <p role="status">{number(count)} selected · {number(eligibleCount - count)} additional eligible for this return condition</p>
      <ul className="issued-piece-list" aria-label="Issued pieces">
        {Array.from({ length: last - first + 1 }, (_, index) => {
          const piece = first + index;
          const { remaining, used, unit } = allowanceForPiece(ledger, piece);
          const canSelect = containsPiece(eligible, piece);
          const lastKind = used.at(-1)?.kind;
          const status = remaining <= 0 ? ({ unused: 'Returned', scrap: 'Scrapped', consumed: 'Consumed' }[lastKind] || 'Fully accounted')
            : used.length ? 'Partially accounted' : 'Returnable';
          return <li key={piece}><label className="demo-check-label">
            <input className="remnant-check" type="checkbox" disabled={!canSelect} checked={containsPiece(selected, piece)}
              onChange={event => choose(event.target.checked ? mergePieces([...selected, [piece, piece]]) : subtractPieces(selected, [[piece, piece]]))} />
            <span>Piece {piece} · {status}
              {line.material.tracking && remaining > 0 ? ' · ' + displayMeasure(unit, remaining) + ' remaining' : ''}</span>
          </label></li>;
        })}
      </ul>
      {Number(line.quantity) > pageSize && <Pager page={page} hasNext={last < line.quantity} onChange={setPage} />}
      <div className="actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={!count || Boolean(error)} onClick={() => onConfirm(selected)}>Confirm Selection</button>
      </div>
    </div>
  </Modal>;
}
