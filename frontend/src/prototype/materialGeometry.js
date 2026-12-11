export const measurements = {
  length_mm: 'Length (mm)', width_mm: 'Width (mm)', height_mm: 'Height (mm)',
  thickness_mm: 'Thickness (mm)', diameter_mm: 'Diameter (mm)', wall_mm: 'Wall thickness (mm)',
};

export const materialForms = {
  sheet: { name: 'Sheet', planar: true, fields: ['length_mm','width_mm','thickness_mm'] },
  plate: { name: 'Plate', planar: true, fields: ['length_mm','width_mm','thickness_mm'] },
  round_bar: { name: 'Round Bar', fields: ['length_mm','diameter_mm'] },
  flat_bar: { name: 'Flat Bar', fields: ['length_mm','width_mm','thickness_mm'] },
  square_bar: { name: 'Square Bar', fields: ['length_mm','width_mm'] },
  round_pipe: { name: 'Round Pipe', fields: ['length_mm','diameter_mm','wall_mm'], labels: { diameter_mm: 'Outer diameter (mm)' } },
  square_tube: { name: 'Square Tube', fields: ['length_mm','width_mm','height_mm','wall_mm'] },
  rectangular_tube: { name: 'Rectangular Tube', fields: ['length_mm','width_mm','height_mm','wall_mm'] },
  angle_bar: { name: 'Angle Bar', fields: ['length_mm','width_mm','height_mm','thickness_mm'], labels: { width_mm: 'First leg (mm)', height_mm: 'Second leg (mm)' } },
  other: { name: 'Other', fields: Object.keys(measurements).filter(key => key !== 'wall_mm') },
};

export const conditions = ['Good', 'Surface marks', 'Needs inspection'];
const maxDimension = 50000;
const microns = value => Math.round(value * 1000);
const areaUnits = (length, width) => microns(length) * microns(width);
export const measureUnits = { area: 'mm²', linear: 'mm', piece: 'piece' };
export const formName = material => materialForms[material?.form]?.name || 'Other';

export function textField(value, name, limit, required = false) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && !result) throw new Error('Enter ' + name + '.');
  if (result.length > limit) throw new Error(name + ' must be ' + limit + ' characters or fewer.');
  return result;
}

export function decimal(value, name, { max = maxDimension, optional = false } = {}) {
  if (optional && (value === '' || value == null)) return null;
  const raw = String(value ?? '');
  const result = Number(raw);
  if (!/^\d{1,10}(?:\.\d{1,3})?$/.test(raw) || result <= 0 || result > max) {
    throw new Error(name + ' must be greater than zero and at most ' + max + ', with up to three decimals.');
  }
  return result;
}

function inferForm(name) {
  const forms = Object.entries(materialForms).filter(([id]) => id !== 'other');
  return forms.find(([, item]) => name.toLowerCase().includes(item.name.toLowerCase()))?.[0] ||
    (/pipe/i.test(name) ? 'round_pipe' : 'other');
}

export function validateProductMaterial(record) {
  const form = Object.hasOwn(materialForms, record.form) ? record.form : 'other';
  const config = materialForms[form];
  const tracking = record.tracking === true;
  if (tracking && form === 'other') throw new Error('Select a measurable material form for remnant tracking.');
  const material = textField(record.material, 'material grade', 120, tracking);
  const dimensions = Object.fromEntries(Object.keys(measurements).map(key => [key,
    config.fields.includes(key) ? decimal(record[key], config.labels?.[key] || measurements[key], { optional: !tracking }) : null]));
  if (tracking && ['square_bar','square_tube'].includes(form) && dimensions.height_mm != null && dimensions.width_mm !== dimensions.height_mm) {
    throw new Error('A square section must have equal width and height.');
  }
  const span = form === 'round_pipe' ? dimensions.diameter_mm : Math.min(dimensions.width_mm, dimensions.height_mm);
  if (tracking && config.fields.includes('wall_mm') && 2 * dimensions.wall_mm >= span) {
    throw new Error('Wall thickness must be less than half the outside cross-section.');
  }
  if (tracking && form === 'angle_bar' && dimensions.thickness_mm >= span) {
    throw new Error('Angle thickness must be smaller than both legs.');
  }
  return { form, tracking, material, ...dimensions };
}

export function migrateMaterialProduct(product) {
  if (typeof product.form === 'string') return product;
  const form = inferForm(product.name || '');
  const declared = { ...product, form, tracking: form !== 'other' };
  if (materialForms[form].fields.includes('wall_mm')) declared.wall_mm = product.thickness_mm;
  if (['square_bar', 'square_tube', 'angle_bar'].includes(form) && declared.height_mm == null) {
    declared.height_mm = product.width_mm;
  }
  try {
    validateProductMaterial(declared);
    return declared;
  }
  catch { return { ...product, form, tracking: false }; }
}

export function snapshotMaterial(row) {
  return {
    product_id: row.product_id ?? row.id, sku: row.sku, name: row.name, material: row.material || '',
    category_id: row.category_id, form: row.form || 'other', tracking: row.tracking === true,
    unit: row.unit ?? 'pieces', quantity_per_box: row.quantity_per_box ?? null,
    ...Object.fromEntries(Object.keys(measurements).map(key => [key, row[key] ?? null])),
    shape: row.shape || (materialForms[row.form]?.planar ? 'rectangle' : 'linear'),
    usable_length_mm: row.usable_length_mm ?? null, usable_width_mm: row.usable_width_mm ?? null,
    usable_area_mm2: row.usable_area_mm2 ?? null, shape_notes: row.shape_notes ?? '',
  };
}

export function measure(material) {
  if (!material.tracking) return { unit: 'piece', size: 1 };
  if (!materialForms[material.form]?.planar) return { unit: 'linear', size: microns(material.length_mm) };
  return { unit: 'area', size: material.shape === 'irregular'
    ? Math.round(material.usable_area_mm2 * 1000000) : areaUnits(material.length_mm, material.width_mm) };
}

export function measuredRemnant(material) {
  const form = Object.hasOwn(materialForms, material.form) ? materialForms[material.form] : null;
  if (!form) return { unit: 'unknown', size: null };
  if (material.form === 'other') return { unit: 'piece', size: 1 };
  const unit = form.planar ? 'area' : 'linear';
  try {
    const length = decimal(material.length_mm, 'length');
    if (!form.planar) return { unit, size: microns(length) };
    const bounds = areaUnits(length, decimal(material.width_mm, 'width'));
    if (material.shape === 'irregular') {
      const area = dispositionSize('area', material.usable_area_mm2);
      return { unit, size: area <= bounds ? area : null };
    }
    return { unit, size: !material.shape || material.shape === 'rectangle' ? bounds : null };
  } catch {
    return { unit, size: null };
  }
}

export function displayMeasure(unit, size) {
  const divisor = unit === 'area' ? 1e12 : unit === 'linear' ? 1e6 : 1;
  return new Intl.NumberFormat('en', { maximumFractionDigits: 9 }).format(size / divisor) +
    (unit === 'area' ? ' m²' : unit === 'linear' ? ' m' : ' pc');
}

export function dispositionSize(unit, value) {
  if (unit === 'piece') return 1;
  return Math.round(decimal(value, 'disposition amount', { max: unit === 'area' ? 2500000000 : maxDimension }) *
    (unit === 'area' ? 1e6 : 1000));
}

export function dimensionsLabel(row) {
  const config = materialForms[row.form] || materialForms.other;
  const values = config.fields.filter(key => row[key] != null).map(key => {
    const label = (config.labels?.[key] || measurements[key]).replace(' (mm)', '');
    return label + ' ' + row[key];
  });
  return values.length ? values.join(' · ') + ' mm' : '—';
}

export function rectangleFits(length, width, availableLength, availableWidth, rotate = false) {
  return (length <= availableLength && width <= availableWidth) ||
    (rotate && width <= availableLength && length <= availableWidth);
}

export function validateRemnantGeometry(source, values, rotate) {
  if (!source.tracking) throw new Error('This issued product has no measured remnant allowance.');
  const inherited = ['material','form','thickness_mm','diameter_mm','height_mm','wall_mm',
    ...(!materialForms[source.form].planar ? ['width_mm'] : [])];
  if (inherited.some(key => {
    if (values[key] == null || values[key] === '') return false;
    if (key === 'material' || key === 'form') return String(values[key]) !== String(source[key]);
    return source[key] == null || Number(values[key]) !== Number(source[key]);
  })) {
    throw new Error('Remnants must retain the source grade, form and cross-section.');
  }
  const length_mm = decimal(values.length_mm, 'Remaining length');
  if (!materialForms[source.form].planar) {
    if (length_mm > source.length_mm) throw new Error('Remaining length exceeds the issued material.');
    return { ...source, length_mm };
  }
  const width_mm = decimal(values.width_mm, 'Remaining width');
  if (!rectangleFits(length_mm, width_mm, source.length_mm, source.width_mm, rotate)) {
    throw new Error('The remnant exceeds the issued length or width.');
  }
  const shape = values.shape;
  if (!['rectangle','irregular'].includes(shape)) throw new Error('Select a valid shape.');
  if (shape === 'rectangle') return { ...source, length_mm, width_mm, shape, usable_length_mm: null, usable_width_mm: null,
    usable_area_mm2: null, shape_notes: '' };
  const usable_length_mm = decimal(values.usable_length_mm, 'Verified usable length', { optional: true });
  const usable_width_mm = decimal(values.usable_width_mm, 'Verified usable width', { optional: true });
  const usable_area_mm2 = decimal(values.usable_area_mm2, 'Usable area (mm²)', { max: 2500000000 });
  const usableArea = Math.round(usable_area_mm2 * 1e6);
  if ((usable_length_mm == null) !== (usable_width_mm == null)) throw new Error('Enter both verified usable dimensions or leave both blank.');
  if (usableArea > areaUnits(length_mm, width_mm) || (usable_length_mm &&
      (!rectangleFits(usable_length_mm, usable_width_mm, length_mm, width_mm) ||
       areaUnits(usable_length_mm, usable_width_mm) > usableArea))) {
    throw new Error('Verified dimensions and usable area must fit within the measured remnant.');
  }
  return { ...source, length_mm, width_mm, shape, usable_length_mm, usable_width_mm, usable_area_mm2,
    shape_notes: textField(values.shape_notes, 'shape description', 250, true) };
}

export function matchingCut(material, cut) {
  const config = materialForms[material.form] || materialForms.other;
  if (cut.form && material.form !== cut.form) return null;
  for (const key of ['thickness_mm','diameter_mm','wall_mm','height_mm']) {
    if (cut[key] != null && (config.fields.includes(key) ? material[key] !== cut[key] : true)) return null;
  }
  const length = microns(cut.length_mm || 0) + (cut.length_mm ? microns(cut.allowance || 0) : 0);
  const width = microns(cut.width_mm || 0) + (cut.width_mm && config.planar ? microns(cut.allowance || 0) : 0);
  if (!length && !width) return 'available';
  if ((length && material.length_mm == null) || (width && material.width_mm == null)) return null;
  if (!config.planar) {
    return ((!length || length <= microns(material.length_mm)) && (!width || width === microns(material.width_mm)))
      ? 'candidate' : null;
  }
  if (!rectangleFits(length, width, microns(material.length_mm), microns(material.width_mm), cut.rotate)) return null;
  if (material.shape !== 'irregular') return 'candidate';
  return material.usable_length_mm && material.usable_width_mm &&
    rectangleFits(length, width, microns(material.usable_length_mm), microns(material.usable_width_mm), cut.rotate)
    ? 'candidate' : 'inspect';
}
