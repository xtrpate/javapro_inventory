import { useState } from 'react';
import { Confirm, Page } from '../ui.jsx';
import { ActiveBadge, DemoTable, Editor, Search, StatusFilter, hasStatus, useDemo } from './components.jsx';
import { availableAt, balancesFor, matches } from './service.js';
import { useDraftState } from './drafts.js';

const directories = {
  categories: { title: 'Categories', singular: 'category' },
  locations: { title: 'Storage Locations', singular: 'location' },
  users: { title: 'Users', singular: 'user' },
};

function DirectoryEditor({ kind, item, name, onClose }) {
  const { perform } = useDemo();
  const user = kind === 'users';
  return <Editor draftKey={kind + '.fields.' + (item.id || 'new')} title={(item.id ? 'Edit ' : 'Add ') + name} onClose={onClose} onSave={fields => {
    perform(api => api.save(kind, { ...item, ...fields, active: item.active ?? true }), {
      title: name[0].toUpperCase() + name.slice(1) + (item.id ? ' Update Successful' : ' Creation Successful'),
      message: fields.name + (item.id ? ' was updated.' : ' was added.'),
    });
  }}>
    {kind === 'locations' && <label>Location code<input name="code" required maxLength={40} defaultValue={item.code} /></label>}
    {user && <label>Username<input name="username" required maxLength={80} defaultValue={item.username} /></label>}
    <label>{user ? 'Full name' : kind === 'locations' ? 'Location name' : 'Category name'}<input name="name" required
      maxLength={120} defaultValue={item.name} /></label>
    {user ? <label>Role<select name="role" defaultValue={item.role ?? 'staff'}>
      <option value="staff">Inventory staff</option><option value="admin">Administrator</option>
    </select></label> : <label className="full">Description<textarea name="description" defaultValue={item.description} maxLength={500} /></label>}
  </Editor>;
}

export function Directory({ kind }) {
  const { data, perform } = useDemo();
  const [search, setSearch] = useDraftState(kind + '.search', '');
  const [status, setStatus] = useDraftState(kind + '.status', '');
  const [page, setPage] = useState(1);
  const [item, setItem] = useDraftState(kind + '.editor', null);
  const [toggle, setToggle] = useState(null);
  const [error, setError] = useState('');
  const { title, singular } = directories[kind];
  const users = kind === 'users';
  const locations = kind === 'locations';
  const balances = locations ? balancesFor(data) : null;
  const rows = data[kind].filter(row => matches(search, row.code, row.username, row.name, row.description, row.role) &&
    hasStatus(row, status)).sort((a, b) => a.name.localeCompare(b.name));
  const headings = users ? ['Username','Full name','Role'] : locations ? ['Code','Location','Description','Stored products']
    : ['Category','Description','Products'];
  function cells(row) {
    if (users) return [row.username, row.name, row.role === 'admin' ? 'Administrator' : 'Inventory staff'];
    if (locations) return [row.code, row.name, row.description || '—',
      data.products.filter(product => availableAt(balances, product.id, row.id) > 0).length];
    return [row.name, row.description || '—', data.products.filter(product => product.category_id === row.id).length];
  }
  return <Page title={title} detail={users ? 'Demo accounts for previewing user management.' : undefined}
    action={<button className="primary" onClick={() => setItem({})}>Add {singular}</button>}>
    <div className="panel">
      <div className="filters"><Search value={search} onChange={value => { setPage(1); setSearch(value); }} placeholder={'Find a ' + singular} />
        <StatusFilter value={status} onChange={value => { setPage(1); setStatus(value); }} /></div>
      <DemoTable label={title} page={page} setPage={setPage} pageSize={data.settings.pageSize} columns={[...headings,'Status','Actions']}
        rows={rows.map(row => ({ key: row.id, cells: [...cells(row),<ActiveBadge active={row.active} />,
          <div className="demo-row-actions"><button onClick={() => setItem(row)}>Edit</button>
            <button onClick={() => { setError(''); setToggle(row); }}>{row.active ? 'Deactivate' : 'Activate'}</button></div>,
        ] }))} />
    </div>
    {item && <DirectoryEditor kind={kind} item={item} name={singular} onClose={() => setItem(null)} />}
    {toggle && <Confirm title={(toggle.active ? 'Deactivate ' : 'Activate ') + toggle.name + '?'} onClose={() => setToggle(null)}
      error={error} onConfirm={() => {
        try {
          perform(api => api.save(kind, { ...toggle, active: !toggle.active }), {
            title: singular[0].toUpperCase() + singular.slice(1) + (toggle.active ? ' Deactivated Successfully' : ' Activated Successfully'),
            message: toggle.name + (toggle.active ? ' is now inactive.' : ' is now active.'),
          });
          setToggle(null);
        } catch (failure) { setError(failure.message); }
      }}><p>{users ? 'This updates the mock account used in the user list.' : 'Existing inventory links and movement history are retained.'}</p></Confirm>}
  </Page>;
}
