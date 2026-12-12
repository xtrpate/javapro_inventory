export const productLimits = {
  sku: 50, name: 150, materialGrade: 100, machinery: 150, description: 500,
};
export const productFields = {
  sku: 'SKU', name: 'Product name', materialGrade: 'Material grade', machinery: 'Machinery', description: 'Description',
};
export const dimensionLabels = {
  length_mm: 'Length', width_mm: 'Width', height_mm: 'Height', diameter_mm: 'Diameter',
  thickness_mm: 'Thickness', wall_thickness_mm: 'Wall thickness', second_leg_mm: 'Second leg',
};
export const dimensionKeys = Object.keys(dimensionLabels);
export const productUnits = ['pieces', 'lengths', 'sheets', 'plates'];
export const productForms = [
  ['sheet', 'Sheet', ['length_mm','width_mm','thickness_mm'], true],
  ['plate', 'Plate', ['length_mm','width_mm','thickness_mm'], true],
  ['round_bar', 'Round Bar', ['length_mm','diameter_mm']],
  ['flat_bar', 'Flat Bar', ['length_mm','width_mm','thickness_mm']],
  ['square_bar', 'Square Bar', ['length_mm','width_mm']],
  ['round_pipe', 'Round Pipe', ['length_mm','diameter_mm','wall_thickness_mm']],
  ['square_tube', 'Square Tube', ['length_mm','width_mm','wall_thickness_mm']],
  ['rectangular_tube', 'Rectangular Tube', ['length_mm','width_mm','height_mm','wall_thickness_mm']],
  ['angle_bar', 'Angle Bar', ['length_mm','width_mm','second_leg_mm','thickness_mm']],
  ['other', 'Other', dimensionKeys],
].map(([id, name, fields, planar = false]) => ({ id, name, fields, planar }));

export function catalogueMaterialForm(value) {
  return productForms.find(form => form.id === value || form.name === value);
}

export function catalogueGeometryError(form, tracking, grade, dimensions, previous = null) {
  const canonical = catalogueMaterialForm(form)?.id;
  if (canonical && canonical !== form && previous?.material_form === form && !tracking) {
    return geometryError(canonical, false, grade, dimensions, { ...previous, material_form: canonical });
  }
  return geometryError(form, tracking, grade, dimensions, previous);
}

export function dimensionLabel(form, key) {
  if (form === 'angle_bar' && key === 'width_mm') return 'First leg';
  if (form === 'round_pipe' && key === 'diameter_mm') return 'Outside diameter';
  if (['square_tube', 'rectangular_tube'].includes(form) && ['width_mm', 'height_mm'].includes(key)) {
    return 'Outside ' + dimensionLabels[key].toLowerCase();
  }
  return dimensionLabels[key];
}

export const absent = value => value == null || (typeof value === 'string' && value.trim() === '');
export const sameDecimal = (left, right) => absent(left) || absent(right)
  ? absent(left) && absent(right)
  : String(left).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^0+(?=\d)/, '') ===
    String(right).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^0+(?=\d)/, '');

export function geometryError(form, tracking, grade, dimensions, previous = null) {
  const config = productForms.find(entry => entry.id === form);
  const sameForm = previous && form === (previous.material_form ?? '');
  const unchanged = sameForm && tracking === Boolean(previous.remnant_tracking_enabled) &&
    grade === (previous.material_grade ?? '') && dimensionKeys.every(key => sameDecimal(dimensions[key], previous[key]));
  if (unchanged) return;
  if (tracking && (!config || form === 'other')) return ['materialForm', 'Select a measurable form for remnant tracking.'];
  if (tracking && !grade) return ['materialGrade', 'Enter a material grade for remnant tracking.'];
  for (const key of dimensionKeys) {
    const applicable = config?.fields.includes(key);
    const label = dimensionLabel(form, key);
    const value = dimensions[key];
    if (absent(value)) {
      if (tracking && applicable) return [key, label + ' is required for remnant tracking.'];
      continue;
    }
    if (!applicable && !(sameForm && sameDecimal(value, previous[key]))) {
      return [key, 'Clear ' + label.toLowerCase() + ' because it does not apply to the selected material form.'];
    }
    if (!/^\d{1,11}(?:\.\d{1,3})?$/.test(String(value)) || Number(value) <= 0) {
      return [key, label + ' must be positive with up to 11 whole digits and three decimal places.'];
    }
  }
  // DECIMAL(14,3) values fit below the safe-integer limit in thousandths.
  const [width, height, wall, diameter, leg, thickness] =
    ['width_mm','height_mm','wall_thickness_mm','diameter_mm','second_leg_mm','thickness_mm']
      .map(key => Math.round(Number(dimensions[key] || 0) * 1000));
  if (form === 'square_tube' && height && width && height !== width) return ['height_mm', 'A square tube must have equal outside widths.'];
  const spans = form === 'round_pipe' ? [diameter] :
    form === 'square_tube' ? [width] : form === 'rectangular_tube' ? [width, height] : [];
  if (wall && spans.some(span => span && 2 * wall >= span)) {
    return ['wall_thickness_mm', 'Wall thickness must be less than half the outside cross-section.'];
  }
  if (form === 'angle_bar' && thickness && [width, leg].some(span => span && thickness >= span)) {
    return ['thickness_mm', 'Angle thickness must be smaller than both legs.'];
  }
}
