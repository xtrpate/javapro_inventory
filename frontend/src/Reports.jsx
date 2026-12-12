import { useRef, useState } from 'react';
import { api, useData } from './api.js';
import { Confirm, Data, Notice, Page, Pager, Table, displayDate, number } from './ui.jsx';
import { reportChoices, reportColumns, reportExportLimit, reportFilterLabels, reportPrintLimit, reports,
  reportValue } from '../../shared/inventory-reports.js';
import './reports.css';
import { calendarDate, textError, useFieldValidation, wholeNumber } from './form-validation.jsx';

const dates = new Set(['date', 'return_date', 'approved_at', 'committed_at']);
const numeric = new Set(['quantity', 'reorder', 'delta', 'stock_before', 'stock_after', 'returned',
  'restoration', 'uploaded', 'posted', 'catalogue_changes', 'balance', 'ledger', 'difference']);
const money = value => {
  const [whole, fraction = ''] = String(value).split('.');
  return '₱' + number(BigInt(whole)) + '.' + fraction.padEnd(4, '0');
};

function textValue(key, value) {
  const label = reportValue(key, value);
  if (label === null) return '—';
  if (dates.has(key)) return displayDate(label);
  if (['unit_cost', 'value'].includes(key)) return money(label);
  if (numeric.has(key)) return (key === 'delta' && Number(label) > 0 ? '+' : '') + number(BigInt(label));
  if (['status', 'event'].includes(key)) return label.replaceAll('_', ' ').replace(/^./, char => char.toUpperCase());
  return label;
}

function ReportFilter({ name, value, onChange, lookups, type, validation }) {
  const options = name === 'category' ? lookups?.categories?.map(row => [row.id, row.name])
    : name === 'location' ? lookups?.locations?.map(row => [row.id, row.name])
      : Object.hasOwn(reportChoices, name) ? Object.entries(reportChoices[name]) : undefined;
  const allowed = name === 'kind' ? ({ 'stock-in': ['opening', 'in'], 'stock-out': ['out'], usage: ['out', 'remnant_out'],
    lifecycle: ['remnant_out', 'remnant_return', 'remnant_transfer', 'return', 'disposal'] })[type]
    : name === 'stockStatus' && type === 'shortages' ? ['low_stock', 'out_of_stock'] : undefined;
  const select = options || name === 'category' || name === 'location';
  const inputType = ['from', 'to'].includes(name) ? 'date' : 'search';
  return <label>{reportFilterLabels[name]}
    {select ? <select {...validation.input(name)} aria-label={reportFilterLabels[name]} value={value} onChange={onChange}>
      <option value="">All</option>
      {options?.filter(([key]) => !allowed || allowed.includes(key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select> : <input {...validation.input(name)} aria-label={reportFilterLabels[name]} type={inputType} value={value} onChange={onChange}
      min={inputType === 'date' ? '1900-01-01' : undefined} max={inputType === 'date' ? '9998-12-31' : undefined} />}
    {validation.message(name)}
  </label>;
}

function FilterSummary({ result }) {
  return <p className="report-filter-summary">Generated {displayDate(result.generatedAt.slice(0, 19))} (Singapore time)
    {result.appliedFilters.length ? ' · ' + result.appliedFilters.map(([label, value]) => label + ' — ' + value).join(' · ') : ' · All applicable records'}</p>;
}

function ReportTotals({ result }) {
  return <>
    <section className="report-metrics" aria-label="Filtered report totals">{result.metrics.map(({ label, value }) =>
      <article className="metric dashboard-metric" key={label}>
        <h2>{label}</h2>
        <strong className="dashboard-value">{/^\d+$/.test(value) ? number(BigInt(value))
          : /^\d+\.\d{4}$/.test(value) ? money(value) : value}</strong>
      </article>)}</section>
    {result.groups.map(group => <section className="panel stack" key={group.title}>
      <h2>{group.title}</h2><Table label={group.title} className="report-table" columns={group.columns} showEmptyHeader
        rows={group.rows.map((cells, index) => ({ key: index,
          cells: cells.map((value, column) => /^\d+\.\d{4}$/.test(value) && group.columns[column] === 'Known Inventory Value' ? money(value) : value) }))} />
    </section>)}
  </>;
}

function ReportTable({ result, columns }) {
  return <Table label={result.title} className="report-table" columns={columns.map(key => reportColumns[key])}
    empty="No records match this report." showEmptyHeader
    rows={result.rows.map(row => ({ key: row.key,
      cells: columns.map(key => <span className={['remarks', 'reason', 'specification', 'original_spec', 'geometry'].includes(key)
        ? 'report-long-cell' : key === 'delta' && Number(row.delta) !== 0 && row.delta != null
          ? (Number(row.delta) > 0 ? 'report-positive' : 'report-negative') : undefined}>{textValue(key, row[key])}</span>) }))} />;
}

function PrintableReport({ result, columns }) {
  return <section className="printable-report" aria-hidden="true">
    <h1>{result.title}</h1><FilterSummary result={result} /><ReportTotals result={result} />
    {columns.length <= 12 ? <ReportTable result={result} columns={columns} />
      : result.rows.map(row => <dl className="print-record" key={row.key}>{columns.map(key => row[key] != null &&
        <div key={key}><dt>{reportColumns[key]}</dt><dd>{textValue(key, row[key])}</dd></div>)}</dl>)}
  </section>;
}

export function Reports({ admin }) {
  const [type, setType] = useState('inventory');
  const [draft, setDraft] = useState({});
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [print, setPrint] = useState(null);
  const outputPending = useRef(false);
  const validation = useFieldValidation();
  const { columns, title, filters: filterKeys } = reports[type];
  const lookup = useData('/lookups');
  const path = '/reports/' + type;
  const search = new URLSearchParams(filters);
  const dataSearch = new URLSearchParams(search);
  dataSearch.set('page', page);
  const result = useData(path + '/data?' + dataSearch);
  const query = search.size ? '?' + search : '';

  function apply(values) {
    setError('');
    validation.clear();
    for (const key of filterKeys) {
      const value = values[key]?.trim();
      if (!value) continue;
      const label = reportFilterLabels[key];
      const lengthError = textError(value, label, ['q', 'customer'].includes(key) ? 200 : 160);
      if (lengthError) return validation.invalid(key, lengthError);
      if (['from', 'to'].includes(key) && !calendarDate(value, '1900-01-01', '9998-12-31')) {
        return validation.invalid(key, label + ' must be a valid calendar date.');
      }
      if (['category', 'location'].includes(key) && !wholeNumber(value, 1, 4294967295)) {
        return validation.invalid(key, 'Select a valid ' + label.toLowerCase() + '.');
      }
      if (Object.hasOwn(reportChoices, key) && !Object.hasOwn(reportChoices[key], value)) {
        return validation.invalid(key, 'Select a valid ' + label.toLowerCase() + '.');
      }
    }
    if (values.from && values.to && values.from > values.to) {
      return validation.invalid('to', 'To Date must be on or after From Date.');
    }
    setPage(1);
    setFilters(Object.fromEntries(filterKeys.filter(key => values[key]?.trim()).map(key => [key, values[key].trim()])));
  }

  async function output(mode) {
    const limit = mode === 'print' ? reportPrintLimit : reportExportLimit;
    if (outputPending.current || !result.data?.total || result.data.total > limit) return;
    outputPending.current = true;
    setBusy(mode);
    setError('');
    try {
      if (mode === 'print') {
        setPrint(await api(path + '/print' + query));
      } else {
        const blob = await api(path + '/export' + query, { download: true });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'javapro-report-' + type + '.xlsx';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch (failure) { setError(failure.message); }
    finally { outputPending.current = false; setBusy(''); }
  }

  const total = result.data?.total;
  return <section className="inventory-reports"><Page title="Reports"
    detail="Review current stock, historical movements, material records, and Excel synchronization.">
    <form className="panel stack" ref={validation.form} noValidate onChange={validation.clearField}
      onSubmit={event => { event.preventDefault(); apply(draft); }}>
      <div className="report-filters">
        <label className="report-kind">Report Type<select value={type} disabled={!!busy} onChange={event => {
          setType(event.target.value); setDraft({}); setFilters({}); setPage(1); setError(''); validation.clear();
        }}>
          {Object.entries(reports).filter(([key]) => admin || key !== 'synchronization').map(([key, row]) =>
            <option key={key} value={key}>{row.title}</option>)}
        </select></label>
        {filterKeys.map(name => <ReportFilter key={name} name={name} type={type} lookups={lookup.data} validation={validation}
          value={draft[name] ?? ''} onChange={event => setDraft(previous => ({ ...previous, [name]: event.target.value }))} />)}
      </div>
      {filterKeys.includes('from') && <small>Date filters use Singapore time.</small>}
      {lookup.error && filterKeys.includes('location') && <div><Notice error={lookup.error} />
        <button type="button" onClick={lookup.retry}>Retry filter options</button></div>}
      <div className="report-controls">
        <div className="actions"><button type="button" disabled={!!busy} onClick={() => { setDraft({}); apply({}); }}>Clear Filters</button>
          <button className="primary" disabled={!!busy}>Apply Filters</button></div>
        <div className="actions">
          <button type="button" disabled={!total || !!busy || total > reportPrintLimit} onClick={() => output('print')}>Print Preview</button>
          <button type="button" disabled={!total || !!busy || total > reportExportLimit} onClick={() => output('excel')}>Export to Excel</button>
        </div>
      </div>
      {busy && <p role="status">{busy === 'print' ? 'Preparing print preview…' : 'Preparing Excel workbook…'}</p>}
      {total > reportPrintLimit && <small>Narrow the filters for {total > reportExportLimit ? 'printing or Excel export' : 'printing'}.</small>}
      <Notice error={error} />
    </form>
    <Data state={result}>{data => <>
      <ReportTotals result={data} />
      <section className="panel stack">
        <h2>{title}</h2><FilterSummary result={data} />
        {columns.includes('unit_cost') && <p className="report-filter-summary">
          Known value covers priced full-sized stock in active locations. Quantities without recorded costs are shown separately.
        </p>}
        {columns.includes('unit_basis') && <p className="report-filter-summary">
          Ledger lines use recorded balances. Transfers and material-only records are shown separately from receipts and issues.
        </p>}
        {columns.includes('restoration') && <p className="report-filter-summary">
          Full-sized restoration is shown when the recorded ledger matches the unused return lines.
        </p>}
        <ReportTable result={data} columns={columns} />
        <div className="report-controls">
          <p>{number(data.total)} matching {data.total === 1 ? 'record' : 'records'}</p>
          <Pager page={page} hasNext={page * data.pageSize < data.total} onChange={setPage} />
        </div>
      </section>
    </>}</Data>
    {print && <>
      <Confirm title={title + ' Print Preview'} className="report-preview" backLabel="Close" confirmLabel="Print"
        onClose={() => setPrint(null)} onConfirm={() => window.print()}>
        <FilterSummary result={print} /><p>{number(print.total)} matching records</p>
        <ReportTable result={print} columns={columns} />
      </Confirm>
      <PrintableReport result={print} columns={columns} />
    </>}
  </Page></section>;
}
