import { Notice, number } from './ui.jsx';
import { Metric } from './Dashboard.jsx';

export function InventorySummary({ label, metrics, summary, showRetry = true }) {
  return <>
    <section className="dashboard-kpis return-kpis" aria-label={label}>
      {metrics.map(([key, title, description]) => <Metric key={key} title={title}
        value={summary.data?.[key] != null ? number(summary.data[key]) : summary.error || summary.data ? 'Unavailable' : '—'}>
        {description}
      </Metric>)}
    </section>
    {summary.error && showRetry && <div><Notice error={summary.error} /><button type="button" onClick={summary.retry}>Retry summary</button></div>}
  </>;
}
