import { useRef, useState } from 'react';
import { Confirm, Notice, Page } from '../ui.jsx';
import { DemoTable, Modal, ReferenceField, Specs, useDemo } from './components.jsx';
import { demoAdmin } from './fixtures.js';
import { clearDrafts, useDraftState } from './drafts.js';
import { tx } from './transactionLabels.js';

const importTypes = {
  products: { label: 'Product Master', sheet: 'Products', headers: ['sku','name','category','length_mm','width_mm','thickness_mm'],
    rows: [['MSP-06','Mild Steel Plate','Plate & Sheet',2440,1220,6],['SSS-15','Stainless Steel Sheet','Plate & Sheet',2440,1220,1.5]] },
  opening: { label: 'Initial Inventory', sheet: 'Opening Stock', headers: ['sku','location','quantity'],
    rows: [['MSP-06','Main Steel Rack',26],['SSS-15','Sheet Storage',22]] },
};

function downloadSample(type) {
  const content = [type.headers, ...type.rows].map(row => row.join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([content],{ type:'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = type.sheet.toLowerCase().replaceAll(' ','-') + '-demo-template.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Import() {
  const { data, perform } = useDemo();
  const [kind, setKind] = useDraftState('import.kind', 'products');
  const [file, setFile, clearFile] = useDraftState('import.filename', '');
  const [preview, setPreview, clearPreview] = useDraftState('import.preview', false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const [requestId, setRequestId, clearRequest] = useDraftState('import.request', () => crypto.randomUUID());
  const input = useRef(null);
  const type = importTypes[kind];
  function select(candidate) {
    setPreview(false);
    setError('');
    if (!candidate) { setFile(''); return; }
    if (!candidate.name.toLowerCase().endsWith('.xlsx')) {
      setFile('');
      setError('Select an .xlsx workbook to try the import workflow.');
      return;
    }
    setRequestId(requestId);
    setFile(candidate.name);
  }
  return <Page title="Excel Import" detail="Preview the workbook workflow using illustrative rows."
    action={<button onClick={() => downloadSample(type)}>Download CSV sample template</button>}>
    <div className="stack">
      <section className="panel stack">
        <ReferenceField prefix="IMP" />
        <label>Import type<select value={kind} onChange={event => { setKind(event.target.value); setPreview(false); }}>
          {Object.entries(importTypes).map(([key,value]) => <option key={key} value={key}>{value.label}</option>)}
        </select></label>
        <div className={'demo-drop' + (drag ? ' drag' : '')}
          onDragOver={event => { event.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={event => { event.preventDefault(); setDrag(false); select(event.dataTransfer.files[0]); }}>
          <strong>{file || 'Drop an Excel workbook here'}</strong><p>.xlsx · Demo preview uses sample rows</p>
          <input ref={input} type="file" accept=".xlsx" hidden onChange={event => {
            select(event.target.files[0]); event.target.value = '';
          }} /><button onClick={() => input.current.click()}>Choose workbook</button>
        </div>
        <Notice error={error} />
        <div className="actions"><button className="primary" disabled={!file} onClick={() => setPreview(true)}>Preview demo import</button></div>
      </section>
      {preview && <section className="panel stack">
        <h2>Illustrative data preview</h2>
        <Notice message="Sample rows only. The selected workbook contents have not been read." />
        <DemoTable label="Sample rows" columns={type.headers} rows={type.rows.map((row,index) => ({ key:index,cells:row }))} />
        <details open><summary>Column mapping · preview</summary>
          <DemoTable label="Sample column mapping" columns={['Workbook column','Inventory field']}
            rows={type.headers.map(header => ({ key:header,cells:[header,header.replaceAll('_',' ')] }))} /></details>
        <details open><summary>Validation results · preview</summary>
          <p className="muted">Two illustrative rows ready for review. Real validation will be available with workbook processing.</p></details>
        <div className="actions"><button className="primary" onClick={() => setConfirm(true)}>Review simulated import</button></div>
      </section>}
      <section className="panel"><h2>Import history</h2>
        <DemoTable label="Demo import history" columns={[tx.date,tx.reference,'File','Import Type','Status']} rows={data.imports.map(row =>
          ({ key:row.id,cells:[row.date,row.reference || '—',row.file,importTypes[row.kind]?.label || row.kind,'Simulated'] }))} />
      </section>
    </div>
    {confirm && <Confirm title="Record simulated import?" error={error} onClose={() => { setConfirm(false); setError(''); }} onConfirm={() => {
      try {
        perform(service => service.recordImport({ file,kind,requestId }), {
          title: 'Import Simulation Successful', message: file + ' was recorded in demo import history.',
        });
      setConfirm(false); clearPreview(); clearFile(); clearRequest();
      } catch (failure) { setError(failure.message); }
    }}><ReferenceField prefix="IMP" /><p>This records the workflow in demo history. Workbook contents and inventory balances are unaffected.</p></Confirm>}
  </Page>;
}

export function Settings() {
  const { data, perform } = useDemo();
  const [preferences, setPreferences, clearPreferences] = useDraftState('settings.preferences', null);
  const [reset, setReset] = useState(false);
  const [placeholder, setPlaceholder] = useState('');
  return <Page title="Settings">
    <div className="stack">
      <section className="panel"><h2>Administrator profile</h2>
        <Specs items={[['Name',demoAdmin.name],['Role','Administrator'],['Status','Active (demo profile)']]} />
        <div className="actions"><button onClick={() => setPlaceholder('Account settings')}>Account settings</button>
          <button onClick={() => setPlaceholder('Change password')}>Change password</button></div></section>
      <form className="panel stack" onSubmit={event => {
        event.preventDefault();
        const fields=Object.fromEntries(new FormData(event.currentTarget));
        perform(service => service.saveSettings({ company:fields.company.trim(),pageSize:Number(fields.pageSize) }), {
          title: 'Settings Update Successful', message: 'Your demo preferences were saved.',
        });
        clearPreferences();
      }} key={data.settings.company + ':' + data.settings.pageSize}>
        <h2>Company and inventory preferences</h2>
        <div className="form-grid">
          <label>Company name<input name="company" required maxLength={120} pattern=".*\S.*" value={preferences?.company ?? data.settings.company}
            onChange={event => setPreferences(current => ({ ...current, company: event.target.value }))} /></label>
          <label>Rows per page<select name="pageSize" value={preferences?.pageSize ?? data.settings.pageSize}
            onChange={event => setPreferences(current => ({ ...current, pageSize: event.target.value }))}><option>5</option><option>10</option><option>25</option></select></label>
          <label>Stock unit<input readOnly value={data.settings.pieces} /></label>
          <label>Time zone<input readOnly value={data.settings.timeZone} /></label>
        </div>
        <div className="actions"><button className="primary">Save preferences</button></div>
      </form>
      <section className="panel"><h2>Demo data</h2><p>Restore the fictional inventory, demo users and preferences for this browser.</p>
        <button onClick={() => setReset(true)}>Reset demo data</button></section>
    </div>
    {placeholder && <Modal title={placeholder} onClose={() => setPlaceholder('')}>
      <p>This panel previews where account controls will appear when backend integration resumes.</p>
    </Modal>}
    {reset && <Confirm title="Reset demo data?" onClose={() => setReset(false)} onConfirm={() => {
      perform(service => service.reset(), { title: 'Demo Data Reset Successful', message: 'The original sample records were restored.' });
      clearDrafts();
      clearPreferences();
      setReset(false);
    }}><p>All simulated changes in this browser will be replaced with the original sample records.</p></Confirm>}
  </Page>;
}
