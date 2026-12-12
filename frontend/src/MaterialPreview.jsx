import { dimensionKeys, dimensionLabel } from '../../shared/product-validation.js';

export function MaterialPreview({ length, width, planar, irregular, schematic }) {
  if (!length || Number(length) <= 0 || (planar && (!width || Number(width) <= 0))) return null;
  return <figure className="material-preview">
    <div aria-hidden="true" className={'dimension-preview ' + (irregular ? 'irregular' : '')}
      style={{ aspectRatio: planar ? Math.max(0.7, Math.min(5, Number(length) / Number(width))) : 6 }} />
    <figcaption>{length} mm{planar ? ' × ' + width + ' mm' : ''} · {schematic ? 'Schematic, not to scale' : 'Illustrative dimensions'}</figcaption>
  </figure>;
}
export function RecordedGeometry({ geometry, form }) {
  if (!geometry || !['rectangle', 'linear'].includes(geometry.shape) || !geometry.dimensions) {
    return <p className="muted">A supported geometry preview is unavailable.</p>;
  }
  const { dimensions } = geometry;
  return <>
    <MaterialPreview length={dimensions.length_mm} width={dimensions.width_mm} planar={geometry.shape === 'rectangle'} schematic />
    <dl className="specs">{dimensionKeys.filter(key => dimensions[key] != null).map(key => <div key={key}>
      <dt>{dimensionLabel(form, key)}</dt><dd>{dimensions[key]} mm</dd>
    </div>)}
      {geometry.usable_area_mm2 && <div><dt>Usable area</dt><dd>{geometry.usable_area_mm2} mm²</dd></div>}
      {geometry.usable_length_mm && <div><dt>Usable length</dt><dd>{geometry.usable_length_mm} mm</dd></div>}
    </dl>
  </>;
}
