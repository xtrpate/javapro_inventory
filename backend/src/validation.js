export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function field(value, name, max, { optional = false } = {}) {
  if (value == null && optional) return '';
  if (typeof value !== 'string') throw new HttpError(400, name + ' must be text.');
  const result = value.trim();
  if ((!optional && !result) || result.length > max) {
    throw new HttpError(400, name + ' must contain ' + (optional ? 'at most ' : '1 to ') + max + ' characters.');
  }
  return result;
}

export function integer(value, name, { min = 1, max = 2147483647 } = {}) {
  const number = Number(value);
  if (!['string', 'number'].includes(typeof value) || String(value).trim() === '' ||
      !Number.isSafeInteger(number) || number < min || number > max) {
    throw new HttpError(400, name + ' must be a whole number between ' + min + ' and ' + max + '.');
  }
  return number;
}

export function username(value) {
  const result = field(value, 'Username', 80).toLowerCase();
  if (!/^[a-z0-9._-]+$/.test(result)) throw new HttpError(400, 'Use letters, numbers, dots, underscores or hyphens in the username.');
  return result;
}

export function password(value, creating = false) {
  if (typeof value !== 'string' || value.length > 128 || value.length < (creating ? 12 : 1)) {
    throw new HttpError(400, creating ? 'Use a password with 12 to 128 characters.' : 'Enter your password.');
  }
  return value;
}

export const dimensions = ['length_mm','width_mm','height_mm','diameter_mm','thickness_mm'];

function decimal(value, name, integralDigits, precision) {
  if (value == null || String(value).trim() === '') return null;
  const pattern = new RegExp('^\\d{1,' + integralDigits + '}(?:\\.\\d{1,' + precision + '})?$');
  if (!['number','string'].includes(typeof value) || !pattern.test(String(value).trim())) {
    throw new HttpError(400, name + ' must be non-negative with up to ' + precision + ' decimal places.');
  }
  return String(value).trim();
}

export function productInput(input, { maxId, maxReorderLevel = 2147483647 } = {}) {
  return {
    sku: field(input.sku, 'SKU', 80).normalize('NFC').toUpperCase(),
    name: field(input.name, 'Product name', 200),
    categoryId: integer(input.categoryId, 'Category', { max: maxId }),
    description: field(input.description, 'Description', 500, { optional: true }),
    dimensions: dimensions.map(key => decimal(input[key], key.replace('_mm', ' (mm)'), 11, 3)),
    machinery: field(input.machinery, 'Machinery', 250, { optional: true }),
    unitCost: decimal(input.unitCost, 'Unit cost', 12, 4),
    reorderLevel: input.reorderLevel == null || input.reorderLevel === '' ? null :
      integer(input.reorderLevel, 'Reorder level', { min: 0, max: maxReorderLevel }),
  };
}
