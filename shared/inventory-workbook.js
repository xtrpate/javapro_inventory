import { dimensionLabels } from './product-validation.js';

export const inventoryColumns = {
  productId: 'JAVAPRO Product ID', sku: 'SKU', name: 'Product Name', category: 'Category',
  defaultLocation: 'Default Storage Location', location: 'Storage Location', materialForm: 'Material Form',
  materialGrade: 'Material Grade', stockUnit: 'Stock Unit', quantity: 'Location Quantity',
  ...Object.fromEntries(Object.entries(dimensionLabels).map(([key, label]) => [key, label + ' (mm)'])),
  unitCost: 'Unit Cost', reorderLevel: 'Reorder Level', description: 'Description', machinery: 'Machinery',
  baseline: 'JAVAPRO Baseline',
};

const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const aliases = new Map(Object.entries(inventoryColumns).map(([field, label]) => [normalize(label), field]));
for (const [label, field] of [['Cost per unit', 'unitCost'], ['Grade', 'materialGrade'], ['Unit', 'stockUnit'],
  ['Warehouse', 'location'], ['Material Description', 'description'], ['Stock Keeping Unit', 'sku'],
  ['Quantity', 'quantity'], ['Location Quantity On Hand', 'quantity']]) aliases.set(normalize(label), field);

export function suggestMapping(cells) {
  const groups = new Map();
  for (const { column, value } of cells) {
    const field = typeof value === 'string' && aliases.get(normalize(value));
    if (field) groups.set(field, [...(groups.get(field) || []), column]);
  }
  return Object.fromEntries([...groups].filter(([, columns]) => columns.length === 1)
    .map(([field, [column]]) => [field, column]));
}

export const previewLabels = {
  unchanged: 'Unchanged', quantity_increase: 'Quantity increase', quantity_decrease: 'Quantity decrease',
  product_change: 'Product information change', unknown_product: 'Unknown product', invalid: 'Invalid row',
  conflict: 'Conflicting change',
};
