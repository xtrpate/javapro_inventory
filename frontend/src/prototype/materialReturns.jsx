import { useMemo, useState } from 'react';
import { Badge, Confirm, Notice, Page, number } from '../ui.jsx';
import { DemoTable, Modal, ReferenceField, Search, Selection, Specs, useDemo } from './components.jsx';
import { demoAdmin, demoDate } from './fixtures.js';
import {
  conditions, dimensionsLabel, displayMeasure, formName, materialForms, measure,
} from './materialGeometry.js';
import { allowanceForPiece, issuedPieceLedger, issueList, maxMeasuredReturnPieces, statusNames } from './materialLedger.js';
import { nextReference } from './referenceNumbers.js';
import { EventsTable, MaterialPreview, conditionOptions } from './remnantViews.jsx';
import { availableAt, balancesFor, labelFor, matches, previewMaterialReturn } from './service.js';
import { stockQuantity, stockUnit } from './stockUnits.js';
import { readDraft, useDraftState } from './drafts.js';
import { quantityLabel, tx } from './transactionLabels.js';
import { TransactionInfo, eventBalance, eventQuantity, provided, recordedBalance, returnedQuantity } from './transactionPresentation.jsx';
import { IssuedPiecesSelectionModal } from './IssuedPiecesSelectionModal.jsx';
import { countPieces, formatPieceRanges, pieceNumbers, returnPieceLabel, subtractPieces } from './pieceRanges.js';

const returnKindNames = {
  unused: 'Return — Unused Material',
  reusable: 'Return — Reusable Remnant',
  scrap: 'Return — Scrap',
  consumed: 'Material Consumed',
};

const extraDispositionOptions = [
  { id: 'consumed', name: 'Material Consumed' },
  { id: 'scrap', name: 'Unusable — Scrap' },
  { id: 'loss', name: 'Cutting Loss' },
];

const blankRemnantRow = (defaultLocationId = '') => ({
  key: crypto.randomUUID(),
  length_mm: '',
  width_mm: '',
  shape: 'rectangle',
  usable_length_mm: '',
  usable_width_mm: '',
  usable_area_mm2: '',
  shape_notes: '',
  photo: false,
  locationId: defaultLocationId ? String(defaultLocationId) : '',
  condition: 'Good',
  notes: '',
});

function ReturnDetail({ row, onClose }) {
  const { data } = useDemo();
  const children = data.remnants.filter(item => row.childIds?.includes(item.id));
  const events = data.materialEvents.filter(item => item.returnId === row.id);
  const unused = events.find(event => event.reference === row.reference && event.kind === 'unused-return');
  const returnedLocation = unused?.location || [...new Set(children.map(child => child.location))].join(', ') || row.location;
  const balances = unused && eventBalance(unused);
  const dispositions = events.filter(event => event.reference === row.reference && event.amount > 0 &&
    ['scrap', 'consumed', 'loss'].includes(event.kind));
  return <Modal title={'Material Return · ' + row.reference} className="demo-modal demo-modal-wide" onClose={onClose}>
    <div className="stack">
      <TransactionInfo row={row} type={returnKindNames[row.kind] || row.kind}
        extra={[['Source Stock Out Reference No.', row.sourceReference],
          ['Source Line / Issued Pieces', 'Line ' + row.lineId + ' · ' + returnPieceLabel(row)]]} />
      <section className="transaction-section">
        <h3>Material Information</h3>
        <Specs items={[
          ['SKU', row.material.sku], [tx.product, row.material.name], [tx.location, returnedLocation],
          [tx.unit, stockUnit(row.parentId ? null : row.material).label],
          ['Material Grade and Form', (row.material.material || '—') + ' · ' + formName(row.material)],
          ['Issued Dimensions', dimensionsLabel(row.material)], ['Parent Remnant', row.parentCode],
        ].map(([label, value]) => [label, provided(value)])} />
      </section>
      <section className="transaction-section">
        <h3>Stock Movement Summary</h3>
        <Specs items={[
          ...(balances ? [[balances.before, recordedBalance(unused.previous)]] : []),
          ['Quantity Returned', returnedQuantity(row, events)],
          ...(balances ? [[balances.after, recordedBalance(unused.balance)]] : []),
          ...dispositions.map(event => [quantityLabel(event.kind), eventQuantity(event)]),
          ['Issued Measurement', displayMeasure(row.unit, row.issued)],
          ['Previously Accounted', displayMeasure(row.unit, row.prior)],
          ['Accounted in This Return', displayMeasure(row.unit, row.accounted)],
          ['Remaining Allowance', displayMeasure(row.unit, row.remaining)],
          ...(row.remainingReturnable == null ? [] : [['Remaining Returnable Quantity', number(row.remainingReturnable)]]),
        ]} />
      </section>
      {row.allocations?.length > 0 && <DemoTable label="Piece Allowances"
        columns={['Issued Piece', 'Accounted', 'Remaining Allowance']}
        rows={row.allocations.map(item => ({ key: item.piece,
          cells: [item.piece, displayMeasure(row.unit, item.accounted), displayMeasure(row.unit, item.remaining)],
        }))} />}
      {children.length > 0 && <section>
        <h3>Remnants Created ({children.length})</h3>
        <DemoTable label="Remnants Created" columns={['Remnant ID', 'Dimensions', 'Shape', 'Usable Measure', tx.location, 'Condition', 'Remnant Status']}
          rows={children.map(child => ({
            key: child.id,
            cells: [
              child.code,
              dimensionsLabel(child.material),
              child.material.shape,
              displayMeasure(measure(child.material).unit, measure(child.material).size),
              child.location,
              child.condition,
              <Badge>{statusNames[child.status]}</Badge>,
            ],
          }))} />
      </section>}
      {events.length > 0 && <section>
        <h3>Recorded return & disposition events</h3>
        <EventsTable label="Return events" events={events} />
      </section>}
    </div>
  </Modal>;
}

function initialDraft(data) {
  const issues = issueList(data);
  const firstIssue = issues[0] || null;
  const firstLine = firstIssue?.lines?.[0] || null;
  const activeLoc = firstLine && data.locations.some(loc => loc.id === firstLine.location_id && loc.active)
    ? String(firstLine.location_id) : '';
  return {
    requestId: crypto.randomUUID(),
    externalReference: '',
    date: demoDate(),
    issueId: firstIssue?.id || '',
    lineId: firstLine?.id || '',
    selection: null,
    details: {},
    verifyPieces: false,
    actorId: String(demoAdmin.id),
    project: firstIssue?.reason || '',
    remarks: '',
    kind: firstLine?.material?.tracking ? 'reusable' : 'unused',
    ...pieceFields(activeLoc, firstLine?.material?.tracking),
  };
}

function pieceFields(locationId, tracking) {
  return { locationId, condition: 'Good', reason: '', reconcile: !tracking, amount: '', rotate: false, manual: false,
    remnants: [blankRemnantRow(locationId)], useExtra: false,
    extra: { kind: 'consumed', reconcile: true, amount: '', reason: '' } };
}

function fieldsForPosting(fields, material) {
  const planar = materialForms[material.form]?.planar;
  return {
    locationId: fields.locationId, condition: fields.condition, reason: fields.reason, reconcile: fields.reconcile,
    amount: fields.amount, rotate: fields.rotate, manual: fields.manual,
    extra: fields.useExtra ? fields.extra : undefined,
    remnants: fields.remnants.map(row => ({ ...row, width_mm: planar ? row.width_mm : material.width_mm,
      shape: planar ? row.shape : 'linear' })),
  };
}

function PieceReturnFields({ data, draft, patch, selectedLine, allowance, activeLocations, offset = 0 }) {
  const material = selectedLine.material;
  const planar = Boolean(materialForms[material.form]?.planar);
  const tracking = Boolean(material.tracking);
  const { unit, remaining } = allowance;
  const needsManualConfirm = draft.kind === 'reusable' && (
    draft.remnants.length > 1 || (planar && allowance.used.length > 0) ||
    material.shape === 'irregular' || draft.remnants.some(row => row.shape === 'irregular')
  );
  function updateRemnantRow(key, field, value) {
    patch({ remnants: draft.remnants.map(row => row.key === key ? { ...row, [field]: value } : row) });
  }
  function estimatedRemnantUnits(row) {
    const length = Number(row.length_mm);
    if (!Number.isFinite(length) || length <= 0) return 0;
    if (!planar) return Math.round(length * 1000);
    if (row.shape === 'irregular') {
      const usable = Number(row.usable_area_mm2);
      return Number.isFinite(usable) && usable > 0 ? Math.round(usable * 1e6) : 0;
    }
    const width = Number(row.width_mm);
    return Number.isFinite(width) && width > 0 ? Math.round(length * 1000) * Math.round(width * 1000) : 0;
  }
  const totalPreviewUnits = draft.kind === 'reusable'
    ? draft.remnants.reduce((sum, row) => sum + estimatedRemnantUnits(row), 0) : 0;
  const previewExceeds = totalPreviewUnits > remaining;
  return <>
      {draft.kind === 'reusable' && tracking && remaining > 0 && <div className="stack">
        <div className="section-heading">
          <h3>Reusable remnants ({draft.remnants.length})</h3>
          <button type="button" disabled={draft.remnants.length >= 24}
            onClick={() => patch({ remnants: [...draft.remnants, blankRemnantRow(draft.locationId || selectedLine?.location_id)] })}>
            Add Remnant
          </button>
        </div>

        {planar && <label className="demo-check-label">
          <input type="checkbox" className="remnant-check" checked={draft.rotate} onChange={e => patch({ rotate: e.target.checked })} />
          <span>Allow 90° orientation rotation when validating length/width against issued sheet or plate</span>
        </label>}

        {draft.remnants.map((row, idx) => {
          let nextCode;
          try { nextCode = nextReference(data, 'REM', offset + idx + 1); }
          catch { nextCode = 'Sequence exhausted'; }
          const rectAreaM2 = planar && Number(row.length_mm) > 0 && Number(row.width_mm) > 0
            ? ((Number(row.length_mm) * Number(row.width_mm)) / 1_000_000).toFixed(4) : null;
          return <fieldset className="remnant-row-card stack" key={row.key}>
            <legend>Remnant {idx + 1} · Next ID: {nextCode}</legend>
            <div className="form-grid">
              <label>Inherited grade & cross-section
                <input readOnly value={[material.material, formName(material),
                  material.thickness_mm != null ? material.thickness_mm + ' mm thick' : null,
                  material.diameter_mm != null ? 'Ø ' + material.diameter_mm + ' mm' : null,
                  material.wall_mm != null ? material.wall_mm + ' mm wall' : null,
                  !planar && material.width_mm != null ? material.width_mm + ' mm wide' : null,
                  material.height_mm != null ? material.height_mm + ' mm high' : null].filter(Boolean).join(' · ')} />
              </label>
              {planar && <label>Shape classification
                <select aria-label={'Shape on remnant ' + (idx + 1)} value={row.shape}
                  onChange={e => updateRemnantRow(row.key, 'shape', e.target.value)}>
                  <option value="rectangle">Rectangle</option>
                  <option value="irregular">Irregular shape</option>
                </select>
              </label>}
              <label>{planar ? 'Length (mm)' : 'Remaining length (mm)'}
                <input aria-label={(planar ? 'Length (mm)' : 'Remaining length (mm)') + ' on remnant ' + (idx + 1)}
                  type="number" min="0.001" max="50000" step="0.001" required
                  value={row.length_mm} onChange={e => updateRemnantRow(row.key, 'length_mm', e.target.value)} />
              </label>
              {planar && <label>Width (mm)
                <input aria-label={'Width (mm) on remnant ' + (idx + 1)}
                  type="number" min="0.001" max="50000" step="0.001" required
                  value={row.width_mm} onChange={e => updateRemnantRow(row.key, 'width_mm', e.target.value)} />
              </label>}
              {planar && row.shape === 'irregular' && <>
                <label>Estimated or measured usable area (mm²)
                  <input aria-label={'Usable area (mm²) on remnant ' + (idx + 1)}
                    type="number" min="0.001" max="2500000000" step="0.001" required
                    value={row.usable_area_mm2} onChange={e => updateRemnantRow(row.key, 'usable_area_mm2', e.target.value)} />
                </label>
                <label>Verified usable rectangle length (mm, optional)
                  <input aria-label={'Verified usable length (mm) on remnant ' + (idx + 1)}
                    type="number" min="0.001" max="50000" step="0.001"
                    value={row.usable_length_mm} onChange={e => updateRemnantRow(row.key, 'usable_length_mm', e.target.value)} />
                </label>
                <label>Verified usable rectangle width (mm, optional)
                  <input aria-label={'Verified usable width (mm) on remnant ' + (idx + 1)}
                    type="number" min="0.001" max="50000" step="0.001"
                    value={row.usable_width_mm} onChange={e => updateRemnantRow(row.key, 'usable_width_mm', e.target.value)} />
                </label>
                <label>Shape description
                  <input aria-label={'Shape description on remnant ' + (idx + 1)}
                    required maxLength={250} placeholder="e.g. L-shaped corner offcut with notch"
                    value={row.shape_notes} onChange={e => updateRemnantRow(row.key, 'shape_notes', e.target.value)} />
                </label>
                <label className="demo-check-label">
                  <input type="checkbox" className="remnant-check" checked={row.photo}
                    onChange={e => updateRemnantRow(row.key, 'photo', e.target.checked)} />
                  <span>Request photo placeholder (actual file upload deferred to backend)</span>
                </label>
              </>}
              <label>Storage location
                <select aria-label={'Storage location on remnant ' + (idx + 1)} required
                  value={row.locationId} onChange={e => updateRemnantRow(row.key, 'locationId', e.target.value)}>
                  <option value="">Select location</option>
                  {activeLocations.map(loc => <option key={loc.id} value={loc.id}>{loc.code} · {loc.name}</option>)}
                </select>
              </label>
              <label>Condition
                <select aria-label={'Condition on remnant ' + (idx + 1)} required
                  value={row.condition} onChange={e => updateRemnantRow(row.key, 'condition', e.target.value)}>
                  {conditionOptions.map(opt => <option key={opt.id} value={opt.id}>{opt.name}</option>)}
                </select>
              </label>
              <label className="full">Condition notes
                <input aria-label={'Condition notes on remnant ' + (idx + 1)} maxLength={250}
                  value={row.notes} onChange={e => updateRemnantRow(row.key, 'notes', e.target.value)} />
              </label>
            </div>
            {rectAreaM2 && <p className="muted">Calculated bounding rectangular area: {rectAreaM2} m²</p>}
            <MaterialPreview length={row.length_mm} width={row.width_mm} planar={planar} irregular={row.shape === 'irregular'} />
            {draft.remnants.length > 1 && <div className="actions">
              <button type="button" onClick={() => patch({ remnants: draft.remnants.filter(item => item.key !== row.key) })}>
                Remove Remnant {idx + 1}
              </button>
            </div>}
          </fieldset>;
        })}

        {allowance && <div className="remnant-summary-box">
          <p>
            <strong>Combined remnant measurement:</strong> {displayMeasure(unit, totalPreviewUnits)} ·{' '}
            <strong>Remaining allowance:</strong> {displayMeasure(unit, remaining)}
          </p>
          {previewExceeds && <p className="notice error" role="status">Combined remnant measurements exceed the remaining returnable allowance for this piece.</p>}
        </div>}

        <label className="demo-check-label">
          <input type="checkbox" className="remnant-check" checked={draft.useExtra}
            onChange={e => patch({ useExtra: e.target.checked })} />
          <span>Also record consumed material, scrap, or cutting loss on the same issued piece</span>
        </label>

        {draft.useExtra && <div className="remnant-row-card stack">
          <div className="form-grid">
            <label>Additional disposition type
              <select aria-label="Additional disposition type" value={draft.extra.kind}
                onChange={e => patch({ extra: { ...draft.extra, kind: e.target.value } })}>
                {extraDispositionOptions.map(opt => <option key={opt.id} value={opt.id}>{opt.name}</option>)}
              </select>
            </label>
            {!draft.extra.reconcile && <label>Disposition amount ({planar ? 'mm²' : 'mm'})
              <input type="number" min="0.001" step="0.001" required
                value={draft.extra.amount} onChange={e => patch({ extra: { ...draft.extra, amount: e.target.value } })} />
            </label>}
            <label className="demo-check-label full">
              <input type="checkbox" className="remnant-check" checked={draft.extra.reconcile}
                onChange={e => patch({ extra: { ...draft.extra, reconcile: e.target.checked } })} />
              <span>Reconcile full remaining balance after the returned remnants</span>
            </label>
            <label className="full">Additional disposition reason
              <textarea required maxLength={250} value={draft.extra.reason}
                onChange={e => patch({ extra: { ...draft.extra, reason: e.target.value } })} />
            </label>
          </div>
        </div>}

        {needsManualConfirm && <label className="demo-check-label">
          <input type="checkbox" className="remnant-check" checked={draft.manual}
            onChange={e => patch({ manual: e.target.checked })} />
          <span>I confirm the physical pieces, dimensions, and layout fit have been manually verified</span>
        </label>}
      </div>}

      {(draft.kind === 'scrap' || draft.kind === 'consumed') && remaining > 0 && <div className="form-grid">
        {unit !== 'piece' && <>
          <label className="demo-check-label full">
            <input type="checkbox" className="remnant-check" checked={draft.reconcile}
              onChange={e => patch({ reconcile: e.target.checked })} />
            <span>Reconcile full remaining allowance ({displayMeasure(unit, remaining)})</span>
          </label>
          {!draft.reconcile && <label>Accounted amount ({planar ? 'mm²' : 'mm'})
            <input type="number" min="0.001" step="0.001" required
              value={draft.amount} onChange={e => patch({ amount: e.target.value })} />
          </label>}
        </>}
        <label className="full">{draft.kind === 'scrap' ? 'Scrap disposition reason' : 'Consumption / reconciliation notes'}
          <textarea name="reason" required maxLength={250} value={draft.reason} onChange={e => patch({ reason: e.target.value })} />
        </label>
      </div>}

  </>;
}

function ReturnModal({ onClose }) {
  const { data, perform } = useDemo();
  const issues = useMemo(() => issueList(data), [data]);
  const [draft, setDraft, clearDraft] = useDraftState('material-return.fields', () => initialDraft(data));
  const [dirty, setDirty] = useState(() => Boolean(readDraft('material-return.fields')));
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pendingSource, setPendingSource] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState(false);

  const activeLocations = data.locations.filter(loc => loc.active);
  const activeActors = data.users.filter(user => user.active);
  const selectedIssue = issues.find(item => item.id === draft.issueId) || null;
  const selectedLine = selectedIssue?.lines?.find(item => item.id === draft.lineId) || null;

  const ledger = useMemo(() => selectedLine ? issuedPieceLedger(data, selectedIssue, selectedLine) : null,
    [data, selectedIssue, selectedLine]);
  const eligible = (draft.kind === 'unused' ? ledger?.unused : ledger?.open) ?? [];
  const oldPiece = Number(draft.piece);
  const ranges = draft.selection ?? (oldPiece > 0 && oldPiece <= selectedLine?.quantity ? [[oldPiece, oldPiece]]
    : Number(selectedLine?.quantity) === 1 && ledger?.remainingReturnable ? [[1, 1]] : []);
  const selectedCount = countPieces(ranges);
  const allowance = ledger && selectedCount === 1 ? allowanceForPiece(ledger, ranges[0][0]) : null;
  const material = selectedLine?.material || null;
  const tracking = Boolean(material?.tracking);
  const canReturnUnused = Boolean(ledger?.unused.length && !subtractPieces(ranges, ledger.unused).length);
  const measuredGroup = tracking && selectedCount > 1 && draft.kind !== 'unused';
  const tooManyMeasured = measuredGroup && selectedCount > maxMeasuredReturnPieces;
  const invalidSelection = !selectedCount || Boolean(subtractPieces(ranges, eligible).length);
  const selectedMeasured = measuredGroup && !tooManyMeasured ? [...pieceNumbers(ranges)] : [];
  const stockBefore = draft.kind === 'unused' && material && !selectedLine?.remnantId &&
    activeLocations.some(row => row.id === Number(draft.locationId))
    ? availableAt(balancesFor(data), material.product_id, Number(draft.locationId)) : null;

  function patch(changes) {
    setDirty(true);
    setError('');
    setDraft(current => ({ ...current, ...changes }));
  }

  function selectIssue(issueId) {
    const nextIssue = issues.find(item => item.id === issueId) || null;
    const nextLine = nextIssue?.lines?.[0] || null;
    const loc = nextLine && activeLocations.some(item => item.id === nextLine.location_id) ? String(nextLine.location_id) : '';
    patch({
      issueId,
      lineId: nextLine?.id || '',
      piece: null, selection: null, details: {}, verifyPieces: false, editedPiece: false,
      project: nextIssue?.reason || '',
      kind: nextLine?.material?.tracking ? 'reusable' : 'unused',
      ...pieceFields(loc, nextLine?.material?.tracking),
    });
  }

  function selectLine(lineId) {
    const nextLine = selectedIssue?.lines?.find(item => item.id === lineId) || null;
    const loc = nextLine && activeLocations.some(item => item.id === nextLine.location_id) ? String(nextLine.location_id) : '';
    patch({
      lineId,
      piece: null, selection: null, details: {}, verifyPieces: false, editedPiece: false,
      kind: nextLine?.material?.tracking ? 'reusable' : 'unused',
      ...pieceFields(loc, nextLine?.material?.tracking),
    });
  }

  function changeSource(field, value) {
    if (draft.selection?.length || draft.editedPiece || draft.piece) {
      setPendingSource({ field, value });
      return;
    }
    (field === 'issueId' ? selectIssue : selectLine)(value);
  }

  function confirmSelection(selection) {
    const count = countPieces(selection);
    if (selection.length === ranges.length && selection.every(([start, end], index) =>
      start === ranges[index][0] && end === ranges[index][1])) {
      setSelecting(false);
      return;
    }
    const details = { ...draft.details };
    if (selectedCount === 1) {
      const previous = ranges[0][0];
      const keys = ['locationId', 'condition', 'reason', 'reconcile', 'amount', 'rotate', 'manual', 'remnants', 'useExtra', 'extra'];
      details[previous] = Object.fromEntries(keys.map(key => [key, draft[key]]));
    }
    if (tracking && count <= maxMeasuredReturnPieces) {
      for (const piece of pieceNumbers(selection)) details[piece] ??= pieceFields(draft.locationId, tracking);
    }
    const single = count === 1 && draft.kind !== 'unused'
      ? details[selection[0][0]] ?? pieceFields(draft.locationId, tracking) : {};
    patch({ ...single, selection, piece: null, details, verifyPieces: false });
    setSelecting(false);
  }

  function requestClose() {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  function buildSubmissionDraft() {
    return {
      requestId: draft.requestId,
      externalReference: draft.externalReference,
      date: draft.date,
      issueId: draft.issueId,
      lineId: draft.lineId,
      selection: { issueId: draft.issueId, lineId: draft.lineId, ranges },
      actorId: draft.actorId,
      project: draft.project,
      remarks: draft.remarks,
      kind: draft.kind,
      verifyPieces: draft.verifyPieces,
      ...fieldsForPosting(draft, material),
      ...(measuredGroup ? { details: selectedMeasured.map(piece => ({
        piece, ...fieldsForPosting(draft.details?.[piece] ?? pieceFields(draft.locationId, tracking), material),
      })) } : {}),
    };
  }

  function submit(event) {
    event.preventDefault();
    setError('');
    try {
      const payload = buildSubmissionDraft();
      setReview({ payload, preview: previewMaterialReturn(data, payload) });
    } catch (failure) {
      setError(failure.message);
    }
  }

  function confirmReturn() {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      perform(service => service.returnMaterial(review.payload), {
        title: 'Material Return Successful', message: 'The material return has been recorded.',
      });
      clearDraft();
      onClose();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (review) {
    const { posted, remnants, restore, movements } = review.preview;
    const children = remnants.filter(row => posted.childIds.includes(row.id));
    const returnedLocation = movements.find(event => event.kind === 'unused-return')?.location ||
      [...new Set(children.map(row => row.location))].join(', ') || posted.location;
    return <Confirm title="Confirm Material Return" confirmLabel="Confirm Material Return" backLabel="Back to Edit"
      busy={busy} error={error} onConfirm={confirmReturn}
      onClose={() => { setReview(null); setError(''); }}>
      <Specs items={[
        ['Return Reference No.', posted.reference], ['Source Stock Out Reference No.', posted.sourceReference],
        [tx.product, posted.material.name], ['SKU', posted.material.sku],
        ['Return Condition', returnKindNames[posted.kind]], ['Selected Quantity', number(selectedCount)],
        ['Selected Piece Identifiers', returnPieceLabel(posted)],
        ['Return Storage Location', returnedLocation],
        ...(restore ? [[tx.before, number(restore.previous)], [tx.after, number(restore.balance)]] : []),
        ['Quantity Returned', restore ? stockQuantity(posted.material, restore.quantity) : returnedQuantity(posted, movements)],
        ['Remnants to Create', children.length],
        ['Amount to Account For', displayMeasure(posted.unit, posted.accounted)],
        ['Remaining Allowance', displayMeasure(posted.unit, posted.remaining)],
      ]} />
      {children.length > 0 && <ul>{children.map(row => {
        const piece = posted.allocations?.find(item => item.childIds.includes(row.id))?.piece;
        return <li key={row.id}>{piece ? 'Piece ' + piece + ' · ' : ''}{row.code} · {dimensionsLabel(row.material)} · {row.location}</li>;
      })}</ul>}
    </Confirm>;
  }

  if (confirmDiscard) {
    return <Confirm title="Discard unsaved Material Return?" onClose={() => setConfirmDiscard(false)}
      onConfirm={() => { clearDraft(); onClose(); }}>
      <p>Closing now discards your unsaved entries. Inventory balances and remnant records will not be modified.</p>
    </Confirm>;
  }

  if (pendingSource) {
    return <Confirm title="Change the Stock Out source?" confirmLabel="Change Source" backLabel="Keep Current Source"
      onClose={() => setPendingSource(null)} onConfirm={() => {
        (pendingSource.field === 'issueId' ? selectIssue : selectLine)(pendingSource.value);
        setPendingSource(null);
      }}>
      <p>Changing the source clears the issued piece selection and the return details for those pieces.</p>
    </Confirm>;
  }

  if (selecting && ledger) {
    return <IssuedPiecesSelectionModal ledger={ledger} eligible={eligible} selection={ranges}
      location={selectedLine.location || labelFor(data.locations, selectedLine.location_id)}
      onClose={() => setSelecting(false)} onConfirm={confirmSelection} />;
  }

  let pieceEditors = null;
  if (!invalidSelection && draft.kind !== 'unused') {
    if (measuredGroup) {
      let offset = 0;
      pieceEditors = selectedMeasured.map((piece, index) => {
        const fields = { ...(draft.details?.[piece] ?? pieceFields(draft.locationId, tracking)), kind: draft.kind };
        const entry = <details className="remnant-row-card" key={piece} open={index === 0}>
          <summary>Piece {piece} · {returnKindNames[draft.kind]}</summary>
          <PieceReturnFields data={data} draft={fields} patch={changes => patch({
            editedPiece: true, details: { ...draft.details, [piece]: { ...fields, ...changes } },
          })} selectedLine={selectedLine} allowance={allowanceForPiece(ledger, piece)} activeLocations={activeLocations} offset={offset} />
        </details>;
        offset += fields.remnants.length;
        return entry;
      });
    } else {
      pieceEditors = <PieceReturnFields data={data} draft={draft} patch={changes => patch({ ...changes, editedPiece: true })} selectedLine={selectedLine}
        allowance={allowance ?? { unit: 'piece', remaining: selectedCount, used: [] }} activeLocations={activeLocations} />;
    }
  }

  return <Modal title="New Material Return" className="demo-modal demo-modal-wide" onClose={requestClose}>
    {!issues.length ? <div className="stack">
      <Notice error="No Stock Out transactions are available to return." />
      <div className="actions"><button type="button" onClick={onClose}>Close</button></div>
    </div> : <form className="stack" onSubmit={submit}>
      <div className="form-grid">
        <ReferenceField prefix="RET" />
        <label>{tx.external} (optional)<input maxLength={120}
          value={draft.externalReference} onChange={e => patch({ externalReference: e.target.value })} /></label>
        <label>{tx.date}
          <input name="date" type="date" required min={selectedIssue?.date || undefined} max={demoDate()}
            value={draft.date} onChange={e => patch({ date: e.target.value })} />
        </label>
        <label>Source Stock Out Reference No.
          <select required value={draft.issueId} onChange={e => changeSource('issueId', e.target.value)}>
            <option value="">Select Stock Out</option>
            {issues.map(issue => <option key={issue.id} value={issue.id}>
              {issue.reference} · {issue.date} · {issue.id.startsWith('full-') ? 'Full stock' : 'Remnant'} ({issue.reason})
            </option>)}
          </select>
        </label>
        <label>Source Stock Out Line
          <select required value={draft.lineId} onChange={e => changeSource('lineId', e.target.value)}>
            <option value="">Select transaction line</option>
            {(selectedIssue?.lines || []).map(line => <option key={line.id} value={line.id}>
              Line {line.id} · {line.remnantCode ? line.remnantCode + ' (' + line.material.sku + ')' : line.material.sku + ' · ' + line.material.name} ({stockQuantity(line.remnantCode ? null : line.material, line.quantity)})
            </option>)}
          </select>
        </label>
        <fieldset className="remnant-row-card">
          <legend>Issued Pieces to Return</legend>
          {selectedCount > 0 && <p>{number(selectedCount)} {selectedCount === 1 ? 'piece' : 'pieces'} selected</p>}
          <button type="button" disabled={!ledger} onClick={() => setSelecting(true)}>
            {selectedCount ? 'Edit Selection' : 'Select Issued Pieces'}
          </button>
        </fieldset>
        <label>{tx.by}
          <select required value={draft.actorId} onChange={e => patch({ actorId: e.target.value })}>
            {activeActors.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
          </select>
        </label>
        <label>{tx.purpose}
          <input name="project" maxLength={150} value={draft.project} onChange={e => patch({ project: e.target.value })} />
        </label>
        <label>Return Condition
          <select required value={draft.kind} onChange={e => patch({ kind: e.target.value })}>
            <option value="unused" disabled={!canReturnUnused}>Fully unused material {!canReturnUnused ? '(Unavailable — already partially accounted)' : ''}</option>
            <option value="reusable" disabled={!tracking || !ledger?.remainingReturnable}>Partially used — reusable remnant {!tracking ? '(Tracking not enabled)' : ''}</option>
            <option value="scrap" disabled={!ledger?.remainingReturnable}>Unusable — scrap</option>
            <option value="consumed" disabled={!ledger?.remainingReturnable}>Fully consumed</option>
          </select>
        </label>
      </div>

      {material && ledger && <section className="remnant-summary-box">
        <h3>Issued pieces and return allowance</h3>
        <Specs items={[
          ['Original product', material.sku + ' · ' + material.name],
          ['Material grade & form', (material.material || '—') + ' · ' + formName(material)],
          ['Source dimensions', dimensionsLabel(material)],
          ...(selectedLine.remnantCode ? [['Source remnant ID', selectedLine.remnantCode]] : []),
          ['Originally Issued Quantity', number(selectedLine.quantity)],
          ['Previously Returned Quantity', number(ledger.previouslyReturned)],
          ['Remaining Returnable Quantity', number(ledger.remainingReturnable)],
          ['Selected Quantity to Return', number(selectedCount)], ['Selected Piece Identifiers', formatPieceRanges(ranges)],
          ['Return Condition', returnKindNames[draft.kind]],
          ...(allowance && tracking ? [['Original allowance', displayMeasure(allowance.unit, allowance.size)],
            ['Previously accounted', displayMeasure(allowance.unit, allowance.size - allowance.remaining)],
            ['Remaining allowance', displayMeasure(allowance.unit, allowance.remaining)]] : []),
          ...(stockBefore == null || !selectedCount ? [] : [['Return Storage Location', labelFor(data.locations, draft.locationId)],
            [tx.before, number(stockBefore)], ['Quantity to Return', number(selectedCount)], [tx.after, number(stockBefore + selectedCount)]]),
        ]} />
      </section>}

      {ledger && !ledger.remainingReturnable && <Notice error="This issued piece or line has already been fully reconciled. Select another transaction line." />}
      {selectedCount > 0 && invalidSelection && <Notice error="Some selected pieces are unavailable for this condition. Edit the selection." />}
      {tooManyMeasured && <Notice error={'Select up to ' + maxMeasuredReturnPieces + ' pieces per individually measured return.'} />}
      {tracking && selectedCount > 1 && !invalidSelection && !tooManyMeasured && <label className="demo-check-label">
        <input className="remnant-check" type="checkbox" checked={Boolean(draft.verifyPieces)} required
          onChange={e => patch({ verifyPieces: e.target.checked })} />
        <span>I verified that the selection matches the physical materials being returned.</span>
      </label>}

      {draft.kind === 'unused' && selectedCount > 0 && !invalidSelection && <div className="form-grid">
        <label>Return storage location
          <select aria-label="Return storage location" required value={draft.locationId} onChange={e => patch({ locationId: e.target.value, editedPiece: true })}>
            <option value="">Select location</option>
            {activeLocations.map(loc => <option key={loc.id} value={loc.id}>{loc.code} · {loc.name}</option>)}
          </select>
        </label>
        <label>Returned material condition
          <select aria-label="Returned material condition" required value={draft.condition} onChange={e => patch({ condition: e.target.value, editedPiece: true })}>
            {conditions.slice(0, 2).map(cond => <option key={cond} value={cond}>{cond}</option>)}
          </select>
        </label>
      </div>}

      {pieceEditors}

      <label>Remarks
        <textarea name="remarks" maxLength={500} value={draft.remarks} onChange={e => patch({ remarks: e.target.value })} />
      </label>

      <Notice error={error} />
      <div className="actions">
        <button type="button" disabled={busy} onClick={requestClose}>Cancel</button>
        <button className="primary" disabled={invalidSelection || tooManyMeasured}>Review posting</button>
      </div>
    </form>}
  </Modal>;
}

const initialFilters = { query: '', kind: '', category: '', location: '', from: '', to: '' };

export function MaterialReturns() {
  const { data } = useDemo();
  const [filters, setFilters] = useDraftState('material-return.filters', initialFilters);
  const [page, setPage] = useState(1);
  const [openForm, setOpenForm] = useDraftState('material-return.open', false);
  const [detail, setDetail] = useState(null);

  const change = key => value => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  const invalidDate = filters.from && filters.to && filters.from > filters.to;

  const rows = [...data.returns].reverse().filter(row => {
    const children = data.remnants.filter(item => row.childIds?.includes(item.id));
    const childCodes = children.map(item => item.code).join(' ');
    const childLocs = children.map(item => item.location_id);
    return (!filters.kind || row.kind === filters.kind) &&
      (!filters.category || row.material.category_id === Number(filters.category)) &&
      (!filters.location || row.location_id === Number(filters.location) || childLocs.includes(Number(filters.location))) &&
      (!filters.from || row.date >= filters.from) &&
      (!filters.to || row.date <= filters.to) &&
      matches(filters.query, row.reference, row.sourceReference, row.material.sku, row.material.name,
        row.material.material, row.location, row.by, row.project, row.parentCode, childCodes);
  });

  return <Page title="Material Returns" detail="Record unused returns, reusable remnants, scrap dispositions, and consumed material."
    action={<button className="primary" onClick={() => setOpenForm(true)}>New Material Return</button>}>
    <div className="stack">
      <div className="panel">
        <div className="filters">
          <Search value={filters.query} onChange={change('query')} placeholder="Return ref, Stock Out ref, SKU, remnant ID or operator" />
          <Selection label="Return type" value={filters.kind} onChange={change('kind')}
            items={Object.entries(returnKindNames).map(([id, name]) => ({ id, name }))} />
          <Selection label="Material category" value={filters.category} items={data.categories} onChange={change('category')} />
          <Selection label="Storage location" value={filters.location} items={data.locations} onChange={change('location')} />
          <label>From<input type="date" value={filters.from} max={filters.to || undefined} onChange={e => change('from')(e.target.value)} /></label>
          <label>To<input type="date" value={filters.to} min={filters.from || undefined} onChange={e => change('to')(e.target.value)} /></label>
        </div>
        <div className="actions">
          <button type="button" onClick={() => { setFilters(initialFilters); setPage(1); }}>Reset filters</button>
        </div>
        {invalidDate ? <Notice error="Choose an end date on or after the start date." /> :
          <DemoTable label="Material Returns" empty="No material returns recorded yet. Click New Material Return to log returned materials or remnants."
            page={page} setPage={setPage} pageSize={data.settings.pageSize}
            columns={[tx.date, tx.reference, 'Source Stock Out', 'Issued Unit No.', 'SKU', tx.product, tx.type,
              'Quantity Returned', 'Remnants Created', 'Accounted', 'Remaining Allowance', tx.location, tx.by, 'Actions']}
            rows={rows.map(row => {
              const children = data.remnants.filter(item => row.childIds?.includes(item.id));
              const events = data.materialEvents.filter(event => event.returnId === row.id);
              return {
                key: row.id,
                cells: [
                  row.date,
                  row.reference,
                  row.sourceReference + (row.parentCode ? ' (' + row.parentCode + ')' : ''),
                  returnPieceLabel(row),
                  row.material.sku,
                  row.material.name,
                  <Badge>{returnKindNames[row.kind] || row.kind}</Badge>,
                  returnedQuantity(row, events),
                  children.length ? children.map(c => c.code).join(', ') : '—',
                  displayMeasure(row.unit, row.accounted),
                  displayMeasure(row.unit, row.remaining),
                  children.length ? [...new Set(children.map(c => c.location))].join(', ') : (row.location || '—'),
                  row.by,
                  <button className="movement-details-button" onClick={() => setDetail(row)}>{tx.details}</button>,
                ],
              };
            })} />}
      </div>
    </div>
    {openForm && <ReturnModal onClose={() => setOpenForm(false)} />}
    {detail && <ReturnDetail row={detail} onClose={() => setDetail(null)} />}
  </Page>;
}
