import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Confirm, Data, Notice, Page, Table, number, recordChange, reportFieldError, useConfirmation } from './ui.jsx';

function useSubmission() {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({});
  async function run(operation) {
    setBusy(true); setFeedback({});
    try { setFeedback({ message: await operation() }); }
    catch (error) { setFeedback({ error: error.message }); }
    finally { setBusy(false); }
  }
  return { busy, feedback, run, clear: () => setFeedback({}) };
}

export function Lookups({ type, admin }) {
  const state = useData('/lookups');
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(null);
  const title = type === 'categories' ? 'Categories' : 'Locations';
  const singular = type === 'categories' ? 'category' : 'location';
  return <Page title={title}>
    {admin && <form key={editing?.id ?? 'new'} className="panel inline-form" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      const active = body.active === 'true';
      const label = type === 'categories' ? 'Category' : 'Location';
      setMessage('');
      confirmation.review({
        ...(editing ? recordChange(label, Boolean(editing.active), active) : {
          title: 'Add ' + label, message: 'Add this ' + singular + '?', confirmLabel: 'Add ' + label,
        }),
        children: <p>{body.name}</p>,
      }, async () => {
        if (editing) await api('/' + type + '/' + editing.id, { body: { ...body, active }, method: 'PATCH' });
        else await api('/' + type, { body, method: 'POST' });
        form.reset(); setEditing(null); state.retry();
        setMessage((editing ? 'Updated ' : 'Added ') + body.name + '.');
      });
    }}><label>Name<input name="name" required pattern=".*\S.*" maxLength="120" defaultValue={editing?.name} /></label>
      {editing && <label>Status<select aria-label="Status" name="active" defaultValue={String(Boolean(editing.active))}>
        <option value="true">Active</option><option value="false">Inactive</option>
      </select></label>}
      <button disabled={confirmation.busy} className="primary">{editing ? 'Save ' : 'Add '}{singular}</button>
      {editing && <button disabled={confirmation.busy} type="button" onClick={() => { setEditing(null); setMessage(''); }}>Cancel</button>}
    </form>}
    <Notice message={message} />
    <div className="panel spaced"><Data state={state}>{data =>
      <Table label={title} columns={['Name', ...(data.catalogue ? ['Status', ...(admin ? ['Actions'] : [])] : [])]}
        rows={data[type].map(row => ({ key: row.id, cells: [row.name, ...(data.catalogue ? [<Badge>{row.active ? 'Active' : 'Inactive'}</Badge>,
          ...(admin ? [<button disabled={confirmation.busy} type="button" onClick={() => { setMessage(''); setEditing(row); }}>Edit</button>] : [])] : [])] }))} />
    }</Data></div>
    {confirmation.dialog}
  </Page>;
}

export function Import() {
  const [kind, setKind] = useState('products');
  const [date, setDate] = useState('');
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const submission = useSubmission();
  const commit = useSubmission();
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  function preview(event) {
    event.preventDefault();
    setResult(null); commit.clear();
    submission.run(async () => {
      const params = new URLSearchParams({ kind, date, name: file.name });
      const data = await api('/imports/preview?' + params, {
        method: 'POST', body: file, headers: { 'Content-Type': type },
      });
      setResult(data);
      if (data.alreadyCommitted) return 'This workbook was already imported.';
      return number(data.products.length) + ' valid rows · ' + number(data.errors.length) + ' rows with errors.';
    });
  }
  function save() {
    commit.run(async () => {
      const data = await api('/imports/' + result.id + '/commit', { method: 'POST' });
      setConfirm(false); setResult(null);
      return (data.replayed ? 'Already imported ' : 'Imported ') + number(data.count) +
        (kind === 'opening' ? ' opening balances.' : ' products.');
    });
  }
  return <Page title="Excel Import" detail="Validate and review workbooks before importing products or opening balances."
    action={<a className="button" href={'/api/imports/template?kind=' + kind} download>Download template</a>}>
    <form className="panel stack" onSubmit={preview}>
      <div className="form-grid">
        <label>Import type<select value={kind} disabled={submission.busy || commit.busy} onChange={event => {
          setKind(event.target.value); setFile(null); setResult(null); submission.clear(); commit.clear();
        }}><option value="products">Products</option><option value="opening">Opening Stock</option></select></label>
        {kind === 'opening' && <label>Cutover date<input type="date" value={date} required disabled={submission.busy || commit.busy}
          onChange={event => { setDate(event.target.value); setResult(null); submission.clear(); commit.clear(); }} /></label>}
      </div>
      <p className="muted">Format SKUs as text. {kind === 'opening' ? <>Use existing products and <Link to="/locations">locations</Link>. Enter the balances as of the cutover date.</>
        : <>Create matching <Link to="/categories">categories</Link> before uploading.</>}</p>
      <div className="inline-form"><label>Workbook (.xlsx)<input type="file" accept=".xlsx" required
        key={kind}
        onChange={event => { setFile(event.target.files[0] ?? null); setResult(null); submission.clear(); commit.clear(); }}
        disabled={submission.busy || commit.busy} /></label>
        <button className="primary" disabled={!file || submission.busy}>{submission.busy ? 'Checking…' : 'Preview workbook'}</button></div>
      <Notice {...submission.feedback} />
      {commit.feedback.message && <Notice message={commit.feedback.message} />}
    </form>
    {result?.errors?.length > 0 && <section className="panel spaced"><h2>Rows to correct</h2>
      <Table columns={['Excel row','Issue']} label="Workbook errors" rows={result.errors.map(row => ({ key: row.row, cells: [row.row,row.message] }))} />
    </section>}
    {result?.products?.length > 0 && <section className="panel spaced"><div className="section-heading"><h2>{kind === 'opening' ? 'Opening stock preview' : 'Product preview'}</h2>
      {result.id && <button className="primary" onClick={() => { commit.clear(); setConfirm(true); }}>Review import</button>}</div>
      <Table columns={kind === 'opening' ? ['Excel row','SKU','Location','Pieces'] : ['Excel row','SKU','Product','Reorder level']} label="Import preview"
        rows={result.products.slice(0, 50).map(row => ({ key: row.row, cells: kind === 'opening'
          ? [row.row,row.sku,row.location,row.delta] : [row.row,row.sku,row.name,row.reorderLevel] }))} />
      {result.products.length > 50 && <p className="muted">Showing the first 50 valid rows. Confirmation imports all {number(result.products.length)} rows.</p>}
    </section>}
    {confirm && <Confirm title={kind === 'opening' ? 'Post opening stock?' : 'Import products?'} busy={commit.busy} onClose={() => setConfirm(false)} onConfirm={save} error={commit.feedback.error}>
      <p>{kind === 'opening' ? 'Post ' : 'Add '}{number(result.products.length)} {kind === 'opening' ? 'opening balances' : 'new products'} from {file.name}.</p>
    </Confirm>}
  </Page>;
}

export function Settings({ user }) {
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  return <Page title="Settings">
    <section className="panel"><h2>Account details</h2><dl className="specs">
      <div><dt>Account</dt><dd>{user.username}</dd></div>
      {user.name && <div><dt>Display name</dt><dd>{user.name}</dd></div>}
      <div><dt>Role</dt><dd>{user.role === 'admin' ? 'Administrator' : 'Inventory staff'}</dd></div>
    </dl></section>
    <form className="panel stack spaced" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      setMessage('');
      if (body.replacement !== body.confirmation) return reportFieldError(form, 'confirmation', 'The new passwords do not match.');
      confirmation.review({
        title: 'Change Password', message: 'Update your password? Other sessions will be signed out.', confirmLabel: 'Update Password',
      }, async () => {
        await api('/account/password', { method: 'PUT', body: { current: body.current, replacement: body.replacement } });
        form.reset();
        setMessage('Password updated. Other sessions have been signed out.');
      });
    }}><h2>Change password</h2><div className="form-grid">
      <label className="full">Current password<input name="current" type="password" required maxLength="128" autoComplete="current-password" /></label>
      <label>New password<input name="replacement" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
      <label>Confirm new password<input name="confirmation" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
    </div><Notice message={message} /><div className="actions"><button className="primary" disabled={confirmation.busy}>Update password</button></div></form>
    {confirmation.dialog}
  </Page>;
}

export function Users({ user }) {
  const state = useData('/users');
  const confirmation = useConfirmation();
  const [message, setMessage] = useState('');
  function changeStatus(row) {
    setMessage('');
    confirmation.review({
      title: row.active ? 'Deactivate Account' : 'Reactivate Account',
      message: row.active ? 'Deactivate this account? Its active sessions will end.' : 'Allow this account to sign in again?',
      variant: row.active ? 'destructive' : 'normal',
      confirmLabel: row.active ? 'Deactivate' : 'Reactivate',
      children: <p>{row.username}</p>,
    }, async () => {
      await api('/users/' + row.id, { method: 'PATCH', body: { active: !row.active } });
      state.retry();
      setMessage(row.active ? 'Account deactivated.' : 'Account reactivated.');
    });
  }
  return <Page title="Users" detail="Manage administrator and inventory staff accounts.">
    <form className="panel stack" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      setMessage('');
      if (!/^[a-z0-9._-]+$/i.test(body.username.trim())) {
        return reportFieldError(form, 'username', 'Use letters, numbers, dots, underscores, or hyphens.');
      }
      confirmation.review({
        title: 'Add Account', message: 'Create this account?', confirmLabel: 'Create Account', children: <p>{body.username}</p>,
      }, async () => {
        await api('/users', { body, method: 'POST' });
        form.reset(); state.retry();
        setMessage('Created ' + body.username + '.');
      });
    }}><h2>Add account</h2><div className="form-grid">
      <label>Username<input name="username" required maxLength="80" autoComplete="off" /></label>
      <label>Display name<input name="displayName" maxLength="160" /></label>
      <label>Temporary password<input name="password" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
      <label>Role<select name="role"><option value="staff">Inventory staff</option><option value="admin">Administrator</option></select></label>
    </div><div className="actions"><button className="primary" disabled={confirmation.busy}>Create account</button></div></form>
    <div className="panel spaced"><Notice message={message} />
      <Data state={state}>{data => <Table label="User accounts" columns={['Username', 'Display name', 'Role','Status','Actions']}
        rows={data.map(row => ({ key: row.id, cells: [
          row.username, row.name || '—',
          row.role === 'admin' ? 'Administrator' : 'Inventory staff', <Badge>{row.active ? 'Active' : 'Inactive'}</Badge>,
          row.id === user.id ? null : <button type="button" disabled={confirmation.busy} onClick={() => changeStatus(row)}>{row.active ? 'Deactivate' : 'Reactivate'}</button>,
        ] }))} />}</Data>
    </div>
    {confirmation.dialog}
  </Page>;
}
