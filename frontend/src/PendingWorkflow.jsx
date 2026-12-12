import { Page } from './ui.jsx';

export function PendingFields({ title, fields }) {
  return <fieldset className="form-grid" disabled>
    <legend>{title} details</legend>
    {fields.map(([label, type, value, options]) => <label key={label}>{label}{options
      ? <select defaultValue={value}>{!value && <option value="">Select condition</option>}
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      : <input type={type || 'text'} defaultValue={value} />}</label>)}
  </fieldset>;
}

export function PendingWorkflow({ title, action, fields = [], children, history, detail = 'This workflow is awaiting backend integration.' }) {
  return <Page title={title}>
    <section className="panel stack" aria-label={title + ' availability'}>
      <p className="integration-status" role="status">Integration pending. {detail}</p>
      {fields.length > 0 && <PendingFields title={title} fields={fields} />}
      {children}
      {action && <div className="actions"><button type="button" disabled>{action}</button></div>}
    </section>
    {history}
  </Page>;
}

export const postingFields = [['Reference No.'], ['Transaction Date','date'], ['Product Name'], ['Storage Location'], ['Quantity','number'], ['Remarks']];
