import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Pager, Table, displayDate, useConfirmation } from './ui.jsx';
import { RecordedGeometry } from './MaterialPreview.jsx';
import { remnantForm, remnantGeometry } from '../../shared/remnant-geometry.js';
import { dimensionLabel } from '../../shared/product-validation.js';
import { textError, useFieldValidation } from './form-validation.jsx';

const actionLabels = { issue: 'Issue Remnant', dispose: 'Dispose Remnant', return: 'Return Remnant' };

export function RemnantActions({ remnant, onPosted }) {
  const readiness = useData('/remnant-lifecycle');
  const [action, setAction] = useState('');
  const [receipt, setReceipt] = useState(null);
  return <section className="panel stack" aria-label="Remnant actions">
    <Data state={readiness}>{data => data.canManage ? <div className="actions">
      <button type="button" disabled={!remnant.geometry || remnant.product_active === 0} onClick={() => setAction('issue')}>Issue Remnant</button>
      <button type="button" onClick={() => setAction('dispose')}>Dispose Remnant</button>
    </div> : <Notice message="Remnant lifecycle posting is awaiting database permissions." />}</Data>
    {action && <ActionForm key={action} remnant={remnant} action={action} onCancel={() => setAction('')} onPosted={result => {
      setAction('');
      setReceipt(result);
    }} />}
    {receipt && <Posted receipt={receipt} close={() => { setReceipt(null); onPosted(); }} />}
  </section>;
}

export function IssuedRemnantReturns({ admin, lookups, onPosted }) {
  const [q, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [issue, setIssue] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const state = useData('/remnant-issues?' + new URLSearchParams({ q, page }));
  const readiness = useData('/remnant-lifecycle');
  return <>
    <div className="filters return-filters"><label>Search issued remnants<input type="search" maxLength={120} value={q}
      placeholder="Remnant ID, issue reference, product name, or SKU" onChange={event => { setSearch(event.target.value); setPage(1); }} /></label></div>
    {readiness.error && <Data state={readiness} />}
    <Data state={state}>{data => <>
      <Table className="return-table" label="Returnable remnant issues" showEmptyHeader
        columns={['Reference No.', 'Issue Date', 'Remnant ID', 'Purpose / Reason', 'Quantity Issued', 'Returnable Quantity', 'Return Status', 'Actions']}
        empty="No returnable remnant issuances found." rows={data.issues.map(row => ({ key: row.id, cells: [
          row.reference, displayDate(row.effective_at), row.code, row.reason, '1 remnant', '1 remnant', <span className="badge">Open</span>,
          admin && readiness.data?.canManage ? <button type="button" className="primary return-action"
            aria-label={'Return ' + row.reference} onClick={() => setIssue(row)}>Return</button> : '—',
        ] }))} />
      {(page > 1 || data.hasNext) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
    </>}</Data>
    {issue && <Data state={readiness}>{data => admin && data.canManage
      ? <SelectedIssue key={issue.id} issue={issue} lookups={lookups} onCancel={() => setIssue(null)} onPosted={result => {
        setIssue(null); setReceipt(result); state.retry(); onPosted();
      }} /> : <Notice message={admin ? 'Remnant lifecycle posting is awaiting database permissions.' : 'Only administrators can post remnant returns.'} />}</Data>}
    {receipt && <Posted receipt={receipt} close={() => setReceipt(null)} />}
  </>;
}

function SelectedIssue({ issue, lookups, onPosted, onCancel }) {
  const state = useData('/remnants/' + issue.remnant_id);
  return <Data state={state}>{remnant => remnant.status === 'issued' ?
    <ActionForm remnant={remnant} issue={issue} action="return" locations={lookups.data?.locations.filter(row => row.active) || []}
      onPosted={onPosted} onCancel={onCancel} /> : <Notice error="This remnant is no longer issued. Refresh the issue list." />}</Data>;
}

function Posted({ receipt, close }) {
  return <Confirm title="Remnant Transaction Posted" message={'Reference ' + receipt.reference + ' was recorded.'}
    backLabel="Close" confirmLabel="Done" onClose={close} onConfirm={close}>
    {receipt.remnant && <p>Created <Link to={'/remnants?q=' + encodeURIComponent(receipt.remnant)}>{receipt.remnant}</Link></p>}
  </Confirm>;
}

function ActionForm({ action, remnant, issue, locations = [], onPosted, onCancel }) {
  const [disposition, setDisposition] = useState('unused');
  const [error, setError] = useState('');
  const request = useRef(null);
  const confirmation = useConfirmation();
  const validation = useFieldValidation();
  const returning = action === 'return';
  const partial = returning && disposition === 'remnant';
  const original = remnant.original_specification;
  const form = remnantForm(original);
  const geometry = remnant.geometry_version === 1 ? remnant.geometry : null;
  const keys = form?.planar ? ['length_mm', 'width_mm'] : ['length_mm'];
  const label = actionLabels[action];
  function review(event) {
    event.preventDefault();
    setError('');
    validation.clear();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const body = { reason: fields.reason.trim(), remarks: fields.remarks.trim() };
    const reasonError = textError(body.reason, action === 'issue' ? 'Issuance purpose' : 'Reason', 500, true);
    if (reasonError) return validation.invalid('reason', reasonError);
    const remarksError = textError(body.remarks, 'Remarks', 500);
    if (remarksError) return validation.invalid('remarks', remarksError);
    let preview;
    if (action === 'issue') {
      const customerError = textError(fields.customerReference, 'Customer reference', 120);
      if (customerError) return validation.invalid('customerReference', customerError);
      body.customerReference = fields.customerReference.trim();
    }
    const destination = returning ? locations.find(row => String(row.id) === fields.destinationId) : null;
    if (returning) {
      if (!destination) return validation.invalid('destinationId', 'Select an active storage location.');
      Object.assign(body, { issueEventId: String(issue.id), destinationId: destination.id, disposition });
    }
    if (partial || action === 'issue') {
      if (!form || !geometry?.dimensions || geometry.shape !== (form.planar ? 'rectangle' : 'linear')) {
        return setError('This remnant has no supported recorded geometry.');
      }
      try {
        const measurements = Object.fromEntries(keys.map(key => [key, geometry.dimensions[key]]));
        const parent = remnantGeometry(original, measurements);
        if (partial) {
          body.dimensions = Object.fromEntries(keys.map(key => [key, fields[key].trim()]));
          preview = remnantGeometry({ ...original, ...parent.dimensions }, body.dimensions);
        } else preview = parent;
      } catch (failure) { return setError(failure.message); }
    }
    const signature = JSON.stringify(body);
    if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() };
    confirmation.review({
      title: 'Confirm ' + label, confirmLabel: label, backLabel: 'Back to Edit',
      message: 'Full-sized stock quantities will stay the same.',
      children: <>
        <p>{remnant.code} · {remnant.sku} · {remnant.name}</p>
        <p>{issue && issue.reference + ' · '}{destination?.name || remnant.location} · {body.reason}</p>
        {returning && <p>{({ unused: 'Full unused return', remnant: 'Create child remnant', unusable: 'Unusable return' })[disposition]}</p>}
        {body.customerReference && <p>{body.customerReference}</p>}
        {body.remarks && <p>{body.remarks}</p>}
        {preview && <RecordedGeometry geometry={preview} form={form.id} />}
      </>,
    }, async () => {
      const receipt = await api('/remnants/' + remnant.id + '/' + action, { method: 'POST', body: { ...body, requestId: request.current.id } });
      onPosted(receipt);
    });
  }
  return <form ref={validation.form} className="stack" onSubmit={review} onChange={validation.clearField}>
    <h3>{label} · {remnant.code}</h3>
    <p>{remnant.sku} · {remnant.name} · {remnant.material_grade || 'Grade not provided'} · {remnant.location}</p>
    {returning && <RecordedGeometry geometry={geometry} form={remnant.material_form} />}
    <div className="form-grid">
      {returning && <>
        <label>Remnant return condition<select aria-label="Remnant return condition" value={disposition} onChange={event => setDisposition(event.target.value)}>
          <option value="unused">Full unused return</option><option value="remnant">Partial reusable return</option><option value="unusable">Unusable return</option>
        </select></label>
        <label>Destination storage location<select {...validation.input('destinationId')} aria-label="Destination storage location" required>
          <option value="">Select location</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select>{validation.message('destinationId')}</label>
      </>}
      {partial && keys.map(key => <label key={key}>Remaining {dimensionLabel(form?.id, key).toLowerCase()} (mm)
        <input name={key} required inputMode="decimal" />
      </label>)}
      <label>{action === 'issue' ? 'Issuance purpose' : 'Reason'}<input {...validation.input('reason')} required />
        {validation.message('reason')}</label>
      {action === 'issue' && <label>Customer reference (optional)<input {...validation.input('customerReference')} />
        {validation.message('customerReference')}</label>}
      <label className="full">Remarks (optional)<textarea {...validation.input('remarks')} />{validation.message('remarks')}</label>
    </div>
    <Notice error={error} />
    <div className="actions"><button type="button" disabled={confirmation.busy} onClick={onCancel}>Cancel</button>
      <button type="submit" className="primary" disabled={confirmation.busy}>Review {label.toLowerCase()}</button></div>
    {confirmation.dialog}
  </form>;
}
