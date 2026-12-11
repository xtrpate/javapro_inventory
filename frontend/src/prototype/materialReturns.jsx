import { useMemo, useState } from 'react';
import { Badge, Confirm, Notice, Page } from '../ui.jsx';
import { DemoTable, Modal, ReferenceField, Search, Selection, Specs, useDemo } from './components.jsx';
import { demoAdmin, demoDate } from './fixtures.js';
import {
  conditions, dimensionsLabel, displayMeasure, formName, materialForms, measure,
} from './materialGeometry.js';
import { issueList, returnAllowance, statusNames } from './materialLedger.js';
import { nextReference } from './referenceNumbers.js';
import { EventsTable, MaterialPreview, conditionOptions } from './remnantViews.jsx';
import { matches, previewMaterialReturn } from './service.js';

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
  return <Modal title={'Material Return · ' + row.reference} className="demo-modal demo-modal-wide" onClose={onClose}>
    <div className="stack">
      <Specs items={[
        ['Return reference', row.reference],
        ['External reference', row.externalReference],
        ['Return date', row.date],
        ['Return condition', returnKindNames[row.kind] || row.kind],
        ['Stock Out reference', row.sourceReference],
        ['Stock Out line / piece', 'Line ' + row.lineId + ' · Piece ' + row.piece],
        ['Original product', row.material.sku + ' · ' + row.material.name],
        ['Material grade & form', (row.material.material || '—') + ' · ' + formName(row.material)],
        ['Issued specifications', dimensionsLabel(row.material)],
        ['Parent remnant', row.parentCode || null],
        ['Issued measurement', displayMeasure(row.unit, row.issued)],
        ['Prior accounted', displayMeasure(row.unit, row.prior)],
        ['Accounted in return', displayMeasure(row.unit, row.accounted)],
        ['Remaining unaccounted', displayMeasure(row.unit, row.remaining)],
        ['Project / purpose', row.project],
        ['Returned by', row.by],
        ['Remarks', row.remarks],
      ]} />
      {children.length > 0 && <section>
        <h3>Created remnants ({children.length})</h3>
        <DemoTable label="Created remnants" columns={['Remnant ID', 'Dimensions', 'Shape', 'Measure', 'Location', 'Condition', 'Status']}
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
    piece: '1',
    actorId: String(demoAdmin.id),
    project: firstIssue?.reason || '',
    remarks: '',
    kind: firstLine?.material?.tracking ? 'reusable' : 'unused',
    locationId: activeLoc,
    condition: 'Good',
    reason: '',
    reconcile: !firstLine?.material?.tracking,
    amount: '',
    rotate: false,
    manual: false,
    remnants: [blankRemnantRow(activeLoc)],
    useExtra: false,
    extra: { kind: 'consumed', reconcile: true, amount: '', reason: '' },
  };
}

function ReturnModal({ onClose }) {
  const { data, perform } = useDemo();
  const issues = useMemo(() => issueList(data), [data]);
  const [draft, setDraft] = useState(() => initialDraft(data));
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState(false);

  const activeLocations = data.locations.filter(loc => loc.active);
  const activeActors = data.users.filter(user => user.active);
  const selectedIssue = issues.find(item => item.id === draft.issueId) || null;
  const selectedLine = selectedIssue?.lines?.find(item => item.id === draft.lineId) || null;

  let allowance = null;
  if (selectedIssue && selectedLine) {
    try {
      allowance = returnAllowance(data, { issueId: selectedIssue.id, lineId: selectedLine.id, piece: draft.piece || 1 });
    } catch {
      allowance = null;
    }
  }

  const material = selectedLine?.material || null;
  const formConfig = material ? (materialForms[material.form] || materialForms.other) : null;
  const planar = Boolean(formConfig?.planar);
  const tracking = Boolean(material?.tracking);
  const unit = allowance?.unit || 'piece';
  const remaining = allowance?.remaining ?? 0;
  const canReturnUnused = Boolean(allowance && allowance.used.length === 0 && remaining === allowance.size);
  const needsManualConfirm = draft.kind === 'reusable' && (
    draft.remnants.length > 1 ||
    (planar && allowance?.used.length > 0) ||
    material?.shape === 'irregular' ||
    draft.remnants.some(row => row.shape === 'irregular')
  );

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
      piece: '1',
      project: nextIssue?.reason || '',
      locationId: loc,
      kind: nextLine?.material?.tracking ? 'reusable' : 'unused',
      reconcile: !nextLine?.material?.tracking,
      remnants: [blankRemnantRow(loc)],
    });
  }

  function selectLine(lineId) {
    const nextLine = selectedIssue?.lines?.find(item => item.id === lineId) || null;
    const loc = nextLine && activeLocations.some(item => item.id === nextLine.location_id) ? String(nextLine.location_id) : '';
    patch({
      lineId,
      piece: '1',
      locationId: loc,
      kind: nextLine?.material?.tracking ? 'reusable' : 'unused',
      reconcile: !nextLine?.material?.tracking,
      remnants: [blankRemnantRow(loc)],
    });
  }

  function updateRemnantRow(key, field, value) {
    setDirty(true);
    setError('');
    setDraft(current => ({
      ...current,
      remnants: current.remnants.map(row => row.key === key ? { ...row, [field]: value } : row),
    }));
  }

  function estimatedRemnantUnits(row) {
    if (!material || !tracking) return 0;
    const length = Number(row.length_mm);
    if (!Number.isFinite(length) || length <= 0) return 0;
    if (!planar) return Math.round(length * 1000);
    if (row.shape === 'irregular') {
      const usableArea = Number(row.usable_area_mm2);
      return Number.isFinite(usableArea) && usableArea > 0 ? Math.round(usableArea * 1e6) : 0;
    }
    const width = Number(row.width_mm);
    if (!Number.isFinite(width) || width <= 0) return 0;
    return Math.round(length * 1000) * Math.round(width * 1000);
  }

  const totalPreviewUnits = draft.kind === 'reusable'
    ? draft.remnants.reduce((sum, row) => sum + estimatedRemnantUnits(row), 0)
    : 0;
  const previewExceeds = draft.kind === 'reusable' && allowance && totalPreviewUnits > remaining;

  function requestClose() {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  function buildSubmissionDraft() {
    const payload = {
      requestId: draft.requestId,
      externalReference: draft.externalReference,
      date: draft.date,
      issueId: draft.issueId,
      lineId: draft.lineId,
      piece: draft.piece,
      actorId: draft.actorId,
      project: draft.project,
      remarks: draft.remarks,
      kind: draft.kind,
      locationId: draft.locationId,
      condition: draft.condition,
      reason: draft.reason,
      reconcile: draft.reconcile,
      amount: draft.amount,
      rotate: draft.rotate,
      manual: draft.manual,
      remnants: draft.remnants.map(row => ({
        length_mm: row.length_mm,
        width_mm: planar ? row.width_mm : material?.width_mm,
        shape: planar ? row.shape : 'linear',
        usable_length_mm: row.usable_length_mm,
        usable_width_mm: row.usable_width_mm,
        usable_area_mm2: row.usable_area_mm2,
        shape_notes: row.shape_notes,
        photo: row.photo,
        locationId: row.locationId,
        condition: row.condition,
        notes: row.notes,
      })),
    };
    if (draft.kind === 'reusable' && draft.useExtra) {
      payload.extra = { ...draft.extra };
    }
    return payload;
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
      perform(service => service.returnMaterial(review.payload), 'Material return recorded.');
      onClose();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (review) {
    const { posted, remnants } = review.preview;
    const children = remnants.filter(row => posted.childIds.includes(row.id));
    return <Confirm title="Post Material Return?" busy={busy} error={error} onConfirm={confirmReturn}
      onClose={() => { setReview(null); setError(''); }}>
      <p>{posted.reference} · Source {posted.sourceReference}</p>
      <p>Accounted: {displayMeasure(posted.unit, posted.accounted)}. Remaining allowance: {displayMeasure(posted.unit, posted.remaining)}.</p>
      {children.length > 0 && <ul>{children.map(row =>
        <li key={row.id}>{row.code} · {dimensionsLabel(row.material)} · {row.location}</li>)}</ul>}
    </Confirm>;
  }

  if (confirmDiscard) {
    return <Confirm title="Discard unsaved Material Return?" onClose={() => setConfirmDiscard(false)} onConfirm={onClose}>
      <p>Closing now discards your unsaved entries. Inventory balances and remnant records will not be modified.</p>
    </Confirm>;
  }

  const pieceOptions = selectedLine?.quantity <= 100 ? Array.from({ length: selectedLine.quantity }, (_, idx) => {
    const pieceNo = idx + 1;
    let pieceLabel = 'Piece ' + pieceNo;
    try {
      const info = returnAllowance(data, { issueId: selectedIssue.id, lineId: selectedLine.id, piece: pieceNo });
      pieceLabel += info.remaining <= 0
        ? ' (Fully reconciled)'
        : ' · ' + displayMeasure(info.unit, info.remaining) + ' remaining';
    } catch {
      // Ignore fallback label issues.
    }
    return { id: String(pieceNo), name: pieceLabel };
  }) : [];

  return <Modal title="New Material Return" className="demo-modal demo-modal-wide" onClose={requestClose}>
    {!issues.length ? <div className="stack">
      <Notice error="No Stock Out transactions are available to return." />
      <div className="actions"><button type="button" onClick={onClose}>Close</button></div>
    </div> : <form className="stack" onSubmit={submit}>
      <div className="form-grid">
        <ReferenceField prefix="RET" label="Return reference number" />
        <label>External reference (optional)<input maxLength={120}
          value={draft.externalReference} onChange={e => patch({ externalReference: e.target.value })} /></label>
        <label>Return date
          <input name="date" type="date" required min={selectedIssue?.date || undefined} max={demoDate()}
            value={draft.date} onChange={e => patch({ date: e.target.value })} />
        </label>
        <label>Original Stock Out reference
          <select aria-label="Original Stock Out reference" required value={draft.issueId} onChange={e => selectIssue(e.target.value)}>
            <option value="">Select Stock Out</option>
            {issues.map(issue => <option key={issue.id} value={issue.id}>
              {issue.reference} · {issue.date} · {issue.id.startsWith('full-') ? 'Full stock' : 'Remnant'} ({issue.reason})
            </option>)}
          </select>
        </label>
        <label>Original Stock Out line
          <select aria-label="Original Stock Out line" required value={draft.lineId} onChange={e => selectLine(e.target.value)}>
            <option value="">Select transaction line</option>
            {(selectedIssue?.lines || []).map(line => <option key={line.id} value={line.id}>
              Line {line.id} · {line.remnantCode ? line.remnantCode + ' (' + line.material.sku + ')' : line.material.sku + ' · ' + line.material.name} ({line.quantity} pc)
            </option>)}
          </select>
        </label>
        {selectedLine && selectedLine.quantity > 1 && <label>Issued piece number
          {selectedLine.quantity > 100 ? <input type="number" min="1" max={selectedLine.quantity} step="1" required
            value={draft.piece} onChange={e => patch({ piece: e.target.value })} /> :
          <select aria-label="Issued piece number" required value={draft.piece} onChange={e => patch({ piece: e.target.value })}>
            {pieceOptions.map(opt => <option key={opt.id} value={opt.id}>{opt.name}</option>)}
          </select>}
        </label>}
        <label>Returned by
          <select aria-label="Returned by" required value={draft.actorId} onChange={e => patch({ actorId: e.target.value })}>
            {activeActors.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
          </select>
        </label>
        <label>Project / purpose reference
          <input name="project" maxLength={150} value={draft.project} onChange={e => patch({ project: e.target.value })} />
        </label>
        <label>Return condition
          <select aria-label="Return condition" required value={draft.kind} onChange={e => patch({ kind: e.target.value })}>
            <option value="unused" disabled={!canReturnUnused}>Fully unused material {!canReturnUnused ? '(Unavailable — already partially accounted)' : ''}</option>
            <option value="reusable" disabled={!tracking || remaining <= 0}>Partially used — reusable remnant {!tracking ? '(Tracking not enabled)' : ''}</option>
            <option value="scrap" disabled={remaining <= 0}>Unusable — scrap</option>
            <option value="consumed" disabled={remaining <= 0}>Fully consumed</option>
          </select>
        </label>
      </div>

      {material && allowance && <section className="remnant-summary-box">
        <h3>Inherited source specifications</h3>
        <Specs items={[
          ['Original product', material.sku + ' · ' + material.name],
          ['Material grade & form', (material.material || '—') + ' · ' + formName(material)],
          ['Source dimensions', dimensionsLabel(material)],
          ...(selectedLine.remnantCode ? [['Source remnant ID', selectedLine.remnantCode]] : []),
          ['Issued on line', selectedLine.quantity + ' pc (Piece ' + allowance.piece + ')'],
          ['Original allowance', displayMeasure(unit, allowance.size)],
          ['Previously accounted', displayMeasure(unit, allowance.size - remaining)],
          ['Remaining returnable', displayMeasure(unit, remaining)],
        ]} />
      </section>}

      {remaining <= 0 && selectedLine && <Notice error="This issued piece has already been fully reconciled. Select another piece or transaction line." />}

      {draft.kind === 'unused' && remaining > 0 && <div className="form-grid">
        <label>Return storage location
          <select aria-label="Return storage location" required value={draft.locationId} onChange={e => patch({ locationId: e.target.value })}>
            <option value="">Select location</option>
            {activeLocations.map(loc => <option key={loc.id} value={loc.id}>{loc.code} · {loc.name}</option>)}
          </select>
        </label>
        <label>Returned material condition
          <select aria-label="Returned material condition" required value={draft.condition} onChange={e => patch({ condition: e.target.value })}>
            {conditions.slice(0, 2).map(cond => <option key={cond} value={cond}>{cond}</option>)}
          </select>
        </label>
      </div>}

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
          try { nextCode = nextReference(data, 'REM', idx + 1); }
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

      <label>Remarks
        <textarea name="remarks" maxLength={500} value={draft.remarks} onChange={e => patch({ remarks: e.target.value })} />
      </label>

      <Notice error={error} />
      <div className="actions">
        <button type="button" disabled={busy} onClick={requestClose}>Cancel</button>
        <button className="primary" disabled={remaining <= 0}>Review posting</button>
      </div>
    </form>}
  </Modal>;
}

const initialFilters = { query: '', kind: '', category: '', location: '', from: '', to: '' };

export function MaterialReturns() {
  const { data } = useDemo();
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(1);
  const [openForm, setOpenForm] = useState(false);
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
            columns={['Date', 'Return Ref', 'Source Out', 'Piece', 'Product', 'Return Condition', 'Accounted / Remnants', 'Remaining', 'Location', 'Returned By', 'Actions']}
            rows={rows.map(row => {
              const children = data.remnants.filter(item => row.childIds?.includes(item.id));
              const accountedSummary = displayMeasure(row.unit, row.accounted) +
                (children.length ? ' · ' + children.map(c => c.code).join(', ') : '');
              return {
                key: row.id,
                cells: [
                  row.date,
                  row.reference,
                  row.sourceReference + (row.parentCode ? ' (' + row.parentCode + ')' : ''),
                  row.piece,
                  row.material.sku + ' · ' + row.material.name,
                  <Badge>{returnKindNames[row.kind] || row.kind}</Badge>,
                  accountedSummary,
                  displayMeasure(row.unit, row.remaining),
                  children.length ? [...new Set(children.map(c => c.location))].join(', ') : (row.location || '—'),
                  row.by,
                  <button onClick={() => setDetail(row)}>Details</button>,
                ],
              };
            })} />}
      </div>
    </div>
    {openForm && <ReturnModal onClose={() => setOpenForm(false)} />}
    {detail && <ReturnDetail row={detail} onClose={() => setDetail(null)} />}
  </Page>;
}
