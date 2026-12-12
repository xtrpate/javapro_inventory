import { useRef, useState } from 'react';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, Table, displayDate, useConfirmation } from './ui.jsx';
import { inventoryColumns, previewLabels, suggestMapping } from '../../shared/inventory-workbook.js';
import { textError, useFieldValidation } from './form-validation.jsx';

const base = '/inventory-excel';
const pageSize = 25;
const workbookMime = 'application/octet-stream';
const value = (item, fallback = 'Not provided') => item == null || item === '' ? fallback : String(item);
const batchStatuses = { previewed: 'Previewed', approved: 'Approved', committed: 'Posted', rejected: 'Rejected', failed: 'Failed' };

export function InventoryExcelExport() {
  return <a className="button" href={'/api' + base + '/export'} download="javapro-inventory.xlsx">Export to Excel</a>;
}

export function InventoryExcel() {
  const [file, setFile] = useState(null);
  const [workbook, setWorkbook] = useState(null);
  const [sheetName, setSheetName] = useState('');
  const [header, setHeader] = useState(0);
  const [mapping, setMapping] = useState({});
  const [result, setResult] = useState(null);
  const [historyId, setHistoryId] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const history = useData(base + '/batches?' + new URLSearchParams({ page: historyPage, q: historySearch, status: historyStatus }));
  const sheet = workbook?.sheets.find(item => item.name === sheetName);
  const columns = sheet?.headers.find(item => item.row === header)?.cells || [];

  function chooseHeader(currentSheet, row) {
    const cells = currentSheet.headers.find(candidate => candidate.row === row)?.cells || [];
    setHeader(row);
    setMapping(suggestMapping(cells));
    setResult(null);
  }
  function chooseSheet(currentSheet) {
    if (!currentSheet) return;
    setSheetName(currentSheet.name);
    const suggested = currentSheet.headers.find(candidate => {
      const recognized = suggestMapping(candidate.cells);
      return recognized.productId || recognized.sku;
    });
    chooseHeader(currentSheet, suggested?.row ?? currentSheet.headers[0]?.row ?? 0);
  }
  async function request(work) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try { await work(); }
    catch (failure) { setError(failure.message); }
    finally { pending.current = false; setBusy(false); }
  }
  function inspect(event) {
    event.preventDefault();
    if (!file) return;
    if (!/\.(xlsx|xlsm)$/i.test(file.name) || file.size === 0 || file.size > 4 * 1024 * 1024) {
      setError('Choose a nonempty .xlsx or .xlsm workbook up to 4 MiB.');
      return;
    }
    request(async () => {
      const data = await api(base + '/workbook', { method: 'POST', body: file, headers: { 'Content-Type': workbookMime } });
      setWorkbook(data);
      chooseSheet(data.sheets.find(item => item.name === 'Inventory by Location') || data.sheets[0]);
    });
  }
  function compare(event) {
    event.preventDefault();
    if (!file || !sheet || !columns.length) {
      setError('Select a worksheet and a header row before previewing.');
      return;
    }
    if (!mapping.productId && !mapping.sku) {
      setError('Map JAVAPRO Product ID or SKU before previewing.');
      return;
    }
    const selected = Object.values(mapping);
    if (new Set(selected).size !== selected.length || selected.some(column => !columns.some(cell => cell.column === column))) {
      setError('Map each field to a different named worksheet column.');
      return;
    }
    request(async () => {
      const params = new URLSearchParams({ sheet: sheetName, header, name: file.name, mapping: JSON.stringify(mapping) });
      const data = await api(base + '/preview?' + params, { method: 'POST', body: file, headers: { 'Content-Type': workbookMime } });
      setHistoryId(null);
      setResult(data);
      if (historyPage === 1) history.retry();
      else setHistoryPage(1);
    });
  }
  return <Page title="Excel Import" detail="Compare a workbook with current inventory, then review and post verified changes."
    action={<InventoryExcelExport />}>
    <section className="panel stack" aria-label="Workbook upload and mapping">
      <form className="inline-form" onSubmit={inspect}>
        <label>Excel workbook<input type="file" accept=".xlsx,.xlsm" required disabled={busy} onChange={event => {
          setFile(event.target.files[0] ?? null);
          setWorkbook(null);
          setResult(null);
          setError('');
        }} /></label>
        <button type="submit" disabled={busy || !file}>Inspect workbook</button>
      </form>
      {workbook && <form className="stack" onSubmit={compare}>
        <div className="form-grid">
          <label>Worksheet<select aria-label="Worksheet" value={sheetName} disabled={busy}
            onChange={event => chooseSheet(workbook.sheets.find(item => item.name === event.target.value))}>
            {workbook.sheets.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
          </select></label>
          <label>Header row<select aria-label="Header row" value={header} disabled={busy || !sheet?.headers.length}
            onChange={event => chooseHeader(sheet, Number(event.target.value))}>
            {sheet?.headers.map(item => <option key={item.row} value={item.row}>Row {item.row} · {item.cells.slice(0, 4).map(cell => cell.value).join(', ')}</option>)}
          </select></label>
        </div>
        {workbook.format === 'xlsm' && <p>Macros are ignored. Mapped formulas are flagged for correction.</p>}
        {columns.length ? <fieldset className="form-grid" disabled={busy}>
          <legend>Column mapping</legend>
          {Object.entries(inventoryColumns).map(([key, label]) => <label key={key}>{label}
            <select aria-label={'Map ' + label} value={mapping[key] || ''} onChange={event => {
              const column = Number(event.target.value);
              setMapping(previous => Object.fromEntries([...Object.entries(previous).filter(([field]) => field !== key),
                ...(column ? [[key, column]] : [])]));
              setResult(null);
            }}>
              <option value="">Do not map</option>{columns.map(cell => <option key={cell.column} value={cell.column}
                disabled={Object.entries(mapping).some(([field, selected]) => field !== key && selected === cell.column)}>
                {cell.column} · {cell.value}
              </option>)}
            </select>
          </label>)}
        </fieldset> : <Notice message="This worksheet has no plain text headers in its first 20 rows." />}
        <div className="actions"><button type="submit" className="primary" disabled={busy || !columns.length}>Preview changes</button></div>
      </form>}
      {busy && <Notice message="Reading workbook…" />}
      <Notice error={error} />
    </section>
    {result && historyId == null && <>
      <WorkbookPreview key={String(result.batchId ?? 'live') + ':' + result.rows.length} data={result} />
      {result.batchId && <div className="actions"><button type="button" onClick={() => setHistoryId(result.batchId)}>Review Batch #{result.batchId}</button></div>}
    </>}
    <section className="panel spaced stack">
      <h2>Excel Synchronization History</h2>
      <div className="filters">
        <label>Search synchronization history<input type="search" value={historySearch} maxLength={120}
          onChange={event => { setHistorySearch(event.target.value); setHistoryPage(1); }} /></label>
        <label>Batch Status<select aria-label="Batch Status" value={historyStatus}
          onChange={event => { setHistoryStatus(event.target.value); setHistoryPage(1); }}>
          <option value="">All statuses</option>{Object.entries(batchStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>
      <Data state={history}>{data => <>
        <Table label="Excel Synchronization History" empty="No Excel batches match these filters." showEmptyHeader
          columns={['Batch', 'Workbook', 'Worksheet', 'Status', 'Uploaded', 'Uploaded By', 'Rows', 'Actions']}
          rows={data.batches.map(row => ({ key: row.id, cells: ['#' + row.id, row.source_name, row.sheet, batchStatuses[row.status] || 'Previewed',
            displayDate(row.created_at), row.uploadedBy, Object.values(row.counts ?? {}).reduce((sum, count) => sum + count, 0),
            <button type="button" onClick={() => setHistoryId(row.id)}>View preview</button>,
          ] }))} />
        {(historyPage > 1 || data.hasNext) && <Pager page={historyPage} hasNext={data.hasNext} onChange={setHistoryPage} />}
      </>}</Data>
    </section>
    {historyId != null && <SavedPreview key={historyId} id={historyId} onChanged={history.retry} />}
  </Page>;
}

function SavedPreview({ id, onChanged }) {
  const state = useData(base + '/batches/' + id);
  const confirmation = useConfirmation();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const validation = useFieldValidation();
  function review(action, data) {
    if (!data.canManage || (action === 'post' ? data.status !== 'approved' :
      action === 'approve' ? data.status !== 'previewed' : !['previewed', 'approved'].includes(data.status))) return;
    if (action !== 'reject' && !data.eligible) return;
    if (action === 'reject') {
      const error = textError(reason, 'Rejection reason', 500, true);
      if (error) return validation.invalid('reason', error);
    }
    const labels = { approve: 'Approve Batch', reject: 'Reject Batch', post: 'Post Synchronization' };
    const messages = {
      approve: 'Approve the saved proposal after checking it against current inventory.',
      reject: 'Reject this synchronization batch. Its history will be retained.',
      post: 'Recheck the signed baselines and apply the approved changes in one transaction.',
    };
    confirmation.review({ title: labels[action], confirmLabel: labels[action], message: messages[action],
      variant: action === 'reject' ? 'destructive' : 'normal',
      children: <><p>Batch #{id} · {data.name}</p>{action === 'reject' && <p>{reason.trim()}</p>}</> }, async () => {
      const result = await api(base + '/batches/' + id + '/' + action, {
        method: 'POST', body: action === 'reject' ? { reason: reason.trim() } : {},
      });
      setMessage('Batch #' + id + ' ' + batchStatuses[result.status].toLowerCase() + '.');
      setReason('');
      state.retry();
      onChanged();
    });
  }
  return <>
    <Notice message={message} />
    <Data state={state}>{data => <>
      {data.status && <section className="panel spaced stack" aria-label="Batch details">
        <h2>Batch #{id}</h2>
        <dl className="specs">
          <div><dt>Status</dt><dd>{batchStatuses[data.status]}</dd></div>
          <div><dt>Uploaded By</dt><dd>{value(data.uploadedBy)}</dd></div>
          <div><dt>Approved By</dt><dd>{value(data.approvedBy)}</dd></div>
          <div><dt>Approved At</dt><dd>{data.approvedAt ? displayDate(data.approvedAt) : 'Not provided'}</dd></div>
          {data.committedAt && <div><dt>Posted At</dt><dd>{displayDate(data.committedAt)}</dd></div>}
          {data.applied && <>
            <div><dt>Quantity Adjustments</dt><dd>{data.applied.quantityAdjustments}</dd></div>
            <div><dt>Products Updated</dt><dd>{data.applied.catalogueChanges}</dd></div>
            <div><dt>Movement References</dt><dd>{data.applied.movementReferences.join(', ') || 'None'}</dd></div>
          </>}
        </dl>
        {data.rejection && <p>Rejection reason · {data.rejection.reason}</p>}
        {data.lastFailure && <Notice message={'Last failed attempt · ' + displayDate(data.lastFailure.at) + ' · ' + data.lastFailure.message} />}
        {['previewed', 'approved'].includes(data.status) && (data.canManage ? <>
          {!data.eligible && <p>Resolve the validation issues against a fresh JAVAPRO export and stage a new preview before approval.</p>}
          <div className="actions">
            {data.status === 'previewed' && <button type="button" className="primary" disabled={!data.eligible || confirmation.busy}
              onClick={() => review('approve', data)}>Approve Batch</button>}
            {data.status === 'approved' && <button type="button" className="primary" disabled={!data.eligible || confirmation.busy}
              onClick={() => review('post', data)}>Post Synchronization</button>}
          </div>
          <form className="inline-form" ref={validation.form} noValidate onChange={validation.clearField}
            onSubmit={event => { event.preventDefault(); review('reject', data); }}>
            <label>Rejection reason<input {...validation.input('reason')} aria-label="Rejection reason" required value={reason}
              onChange={event => setReason(event.target.value)} />{validation.message('reason')}</label>
            <button type="submit" disabled={confirmation.busy}>Reject Batch</button>
          </form>
        </> : <Notice message="Approval and posting await database permissions." />)}
      </section>}
      <WorkbookPreview key={id} data={data} />
    </>}</Data>
    {confirmation.dialog}
  </>;
}

function WorkbookPreview({ data }) {
  const [q, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = q.trim().toLowerCase();
  const filtered = data.rows.filter(row => (!status || status === row.status) &&
    [row.row, row.sku, row.name, row.location, row.message].some(item => String(item ?? '').toLowerCase().includes(query)));
  const statusLabel = row => previewLabels[row.status] +
    (row.status === 'conflict' && row.proposed && row.proposed !== 'unchanged' ? ' · ' + previewLabels[row.proposed] : '');
  return <section className="panel spaced stack" aria-label="Change preview">
    <h2>{data.name ? 'Staged preview · ' + data.name : 'Change preview'}</h2>
    <Notice message={data.duplicate ? 'This workbook and mapping were already staged. The visible preview uses current inventory.' :
      data.staged ? 'Preview staged. No changes were applied.' : data.historyAvailable === false ? 'Read-only preview. Staging permissions are unavailable.' :
        data.createdAt ? 'Saved validation results as of ' + displayDate(data.createdAt) + '.' : undefined} />
    <dl className="specs">{Object.entries(previewLabels).map(([key, label]) => <div key={key}>
      <dt>{label}</dt><dd>{data.counts[key] ?? 0}</dd>
    </div>)}</dl>
    <div className="filters">
      <label>Search preview<input type="search" value={q} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
      <label>Validation status<select aria-label="Validation status" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="">All statuses</option>{Object.entries(previewLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </div>
    <Table label="Workbook change preview" columns={['Excel Row', 'Product', 'Storage Location', 'Current Quantity', 'Proposed Quantity',
      'Difference', 'Catalogue Changes', 'Validation Status']}
      empty="No rows match these filters." rows={filtered.slice((page - 1) * pageSize, page * pageSize).map(row => ({ key: row.row, cells: [
        row.row, [row.sku, row.name, row.productId && 'ID ' + row.productId].filter(Boolean).join(' · ') || 'Not identified', value(row.location),
        value(row.current, 'No available balance'), value(row.quantity, 'Unspecified'),
        row.delta == null ? '—' : (row.delta > 0 ? '+' : '') + row.delta,
        Object.keys(row.changes || {}).length ? <details><summary>View changes</summary>
          <ul>{Object.entries(row.changes).map(([key, change]) => <li key={key}>{inventoryColumns[key]} · {value(change.current)} → {value(change.proposed)}</li>)}</ul>
        </details> : '—',
        <><Badge>{statusLabel(row)}</Badge>{row.message && <p>{row.message}</p>}
          {row.applied && <p>{row.movementReference || 'Catalogue changes posted'}</p>}</>,
      ] }))} />
    {(page > 1 || filtered.length > pageSize) && <Pager page={page} hasNext={filtered.length > page * pageSize} onChange={setPage} />}
  </section>;
}
