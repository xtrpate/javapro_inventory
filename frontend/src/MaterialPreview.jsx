export function MaterialPreview({ length, width, planar, irregular }) {
  if (!length || Number(length) <= 0 || (planar && (!width || Number(width) <= 0))) return null;
  return <figure className="material-preview">
    <div aria-hidden="true" className={'dimension-preview ' + (irregular ? 'irregular' : '')}
      style={{ aspectRatio: planar ? Math.max(0.7, Math.min(5, Number(length) / Number(width))) : 6 }} />
    <figcaption>{length} mm{planar ? ' × ' + width + ' mm' : ''} · Illustrative dimensions</figcaption>
  </figure>;
}
