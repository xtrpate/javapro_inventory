export const stockUnits = [
  { id: 'pieces', label: 'Pieces', singular: 'piece', search: 'pc pcs each' },
  { id: 'lengths', label: 'Lengths', singular: 'length', search: 'tube pipe bar angle profile' },
  { id: 'sheets', label: 'Sheets', singular: 'sheet', search: '' },
  { id: 'plates', label: 'Plates', singular: 'plate', search: '' },
  { id: 'boxes', label: 'Boxes', singular: 'box', search: 'box per box' },
];

export function findStockUnit(value) {
  const query = String(value ?? '').trim().toLowerCase();
  return stockUnits.find(unit => [unit.id, unit.singular].includes(query)) ??
    (['pc', 'pcs', 'each'].includes(query) ? stockUnits[0] : query === 'per box' ? stockUnits.at(-1) : undefined);
}

export const stockUnit = item => findStockUnit(item?.unit) ?? stockUnits[0];

export function stockQuantity(item, quantity) {
  const unit = stockUnit(item);
  return new Intl.NumberFormat().format(quantity) + ' ' + (Math.abs(Number(quantity)) === 1 ? unit.singular : unit.label.toLowerCase());
}

export function quantityInBoxes(item, boxes) {
  return BigInt(boxes) * BigInt(item.quantity_per_box);
}
