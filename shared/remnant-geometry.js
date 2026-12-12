import { dimensionLabel, geometryError, productForms, sameDecimal } from './product-validation.js';

export function remnantForm(specification) {
  return productForms.find(form => form.id === specification?.material_form && form.id !== 'other');
}

const decimalPattern = /^\d{1,11}(?:\.\d{1,3})?$/;
const scaled = value => {
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
};
const decimal = value => (value / 1000n).toString() + '.' + (value % 1000n).toString().padStart(3, '0');

export function remnantGeometry(specification, measurements) {
  const form = remnantForm(specification);
  if (!form || !specification.remnant_tracking_enabled) throw new Error('This piece has no supported issued geometry.');
  const editable = form.planar ? ['length_mm', 'width_mm'] : ['length_mm'];
  if (!measurements || typeof measurements !== 'object' || Array.isArray(measurements) ||
      Object.keys(measurements).some(key => !editable.includes(key))) {
    throw new Error('Supply only the measured remaining dimensions.');
  }
  const original = Object.fromEntries(form.fields.map(key => [key, specification[key]]));
  if (form.id === 'square_tube' && specification.height_mm != null && !sameDecimal(original.width_mm, specification.height_mm)) {
    throw new Error('The issued square tube has incompatible outside dimensions.');
  }
  const error = geometryError(form.id, true, specification.material_grade?.trim(), original);
  if (error) throw new Error('Issued geometry is incomplete or invalid. ' + error[1]);
  const dimensions = Object.fromEntries(form.fields.map(key => {
    if (!editable.includes(key)) return [key, decimal(scaled(original[key]))];
    const value = measurements[key];
    const label = dimensionLabel(form.id, key);
    if (typeof value !== 'string' || !decimalPattern.test(value) || scaled(value) === 0n) {
      throw new Error('Enter a positive remaining ' + label.toLowerCase() + ' with up to three decimal places.');
    }
    if (scaled(value) > scaled(original[key])) throw new Error('Remaining ' + label.toLowerCase() + ' exceeds the issued dimension.');
    return [key, decimal(scaled(value))];
  }));
  if (editable.every(key => sameDecimal(dimensions[key], original[key]))) {
    throw new Error('Choose a full unused return when no measured dimension changed.');
  }
  const area = form.planar ? (scaled(dimensions.length_mm) * scaled(dimensions.width_mm) + 500n) / 1000n : null;
  if (area !== null && (area === 0n || area >= 10n ** 20n)) throw new Error('The usable area is outside the supported precision.');
  return {
    shape: form.planar ? 'rectangle' : 'linear',
    dimensions,
    usable_area_mm2: area === null ? null : decimal(area),
    usable_length_mm: form.planar ? null : dimensions.length_mm,
  };
}
