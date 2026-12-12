export const reportColumns = {
  sku: 'SKU', product: 'Product Name', category: 'Category', location: 'Storage Location', default_location: 'Default Storage Location',
  specification: 'Current Specifications', original_spec: 'Original Specifications', geometry: 'Remnant Specifications',
  unit: 'Unit', quantity: 'Available Quantity', reorder: 'Reorder Level', stock_status: 'Stock Status',
  unit_cost: 'Unit Cost', value: 'Known Inventory Value', valuation: 'Valuation Status',
  reference: 'Reference No.', original_reference: 'Original Issue Reference', date: 'Transaction Date',
  return_date: 'Date Returned', type: 'Movement Type', entry: 'Record Type', delta: 'Movement Quantity',
  stock_before: 'Stock Before', stock_after: 'Stock After', reason: 'Purpose / Reason', remarks: 'Remarks',
  customer: 'Customer Reference', external_reference: 'External Reference No.', actor: 'Processed By',
  remnant: 'Remnant ID', source_remnant: 'Source Remnant', parent: 'Parent Remnant',
  remnant_status: 'Remnant Status', available: 'Available for Use', event: 'Lifecycle Event',
  from_location: 'From Storage Location', to_location: 'To Storage Location', issued_piece: 'Issued Piece ID',
  disposition: 'Return Disposition', returned: 'Quantity Returned', restoration: 'Full-Sized Stock Restored',
  batch: 'Batch ID', source: 'Workbook', status: 'Batch Status', approved_by: 'Approved By',
  approved_at: 'Approved At', committed_at: 'Posted At', uploaded: 'Uploaded Rows', posted: 'Posted Stock Rows',
  catalogue_changes: 'Catalogue Changes Posted',
  balance: 'Recorded Balance', ledger: 'Ledger Quantity', difference: 'Difference', unit_basis: 'Unit Source',
};

const inventoryFilters = ['q', 'category', 'location', 'stockStatus'];
const transactionFilters = ['q', 'category', 'location', 'from', 'to', 'kind', 'customer', 'user'];
const inventory = ['sku', 'product', 'category', 'specification', 'unit', 'quantity', 'reorder', 'stock_status'];
const valuation = ['unit_cost', 'value', 'valuation'];
const movement = ['reference', 'date', 'type', 'entry', 'sku', 'product', 'location', 'unit', 'unit_basis',
  'delta', 'stock_before', 'stock_after', 'remnant', 'original_spec', 'reason', 'customer', 'external_reference', 'actor', 'remarks', 'batch'];
const report = (title, filters, columns) => ({ title, filters, columns });

export const reports = {
  inventory: report('Inventory Summary', inventoryFilters, [...inventory.slice(0, 3), 'default_location', ...inventory.slice(3), ...valuation]),
  category: report('Inventory by Category', inventoryFilters, [...inventory.slice(0, 3), 'default_location', ...inventory.slice(3), ...valuation]),
  location: report('Inventory by Storage Location', inventoryFilters, ['location', ...inventory, ...valuation]),
  valuation: report('Stock Valuation', inventoryFilters, [...inventory.slice(0, 3), 'default_location', ...inventory.slice(3), ...valuation]),
  shortages: report('Low Stock and Out of Stock', inventoryFilters, [...inventory.slice(0, 3), 'default_location', ...inventory.slice(3)]),
  movements: report('Stock Movement History', transactionFilters, movement),
  'stock-in': report('Stock In', transactionFilters, movement),
  'stock-out': report('Stock Out', transactionFilters, movement),
  usage: report('Material Usage', transactionFilters, movement),
  returns: report('Material Returns', ['q', 'category', 'location', 'from', 'to', 'disposition', 'customer', 'user'],
    ['reference', 'original_reference', 'return_date', 'sku', 'product', 'issued_piece', 'source_remnant', 'disposition',
      'returned', 'unit', 'restoration', 'remnant', 'location', 'original_spec', 'geometry', 'reason', 'customer', 'actor', 'remarks']),
  remnants: report('Remnant Inventory', ['q', 'category', 'location', 'remnantStatus'],
    ['remnant', 'parent', 'original_reference', 'sku', 'product', 'category', 'location', 'remnant_status', 'available', 'original_spec', 'geometry']),
  lifecycle: report('Remnant Lifecycle', [...transactionFilters, 'remnantStatus'],
    ['remnant', 'parent', 'reference', 'date', 'type', 'event', 'sku', 'product', 'from_location', 'to_location',
      'remnant_status', 'original_spec', 'geometry', 'reason', 'customer', 'actor', 'remarks']),
  synchronization: report('Excel Synchronization History', ['from', 'to', 'user'],
    ['batch', 'source', 'status', 'date', 'actor', 'approved_by', 'approved_at', 'committed_at', 'uploaded', 'posted', 'catalogue_changes']),
  reconciliation: report('Stock Reconciliation', ['q', 'category', 'location'],
    ['sku', 'product', 'location', 'unit', 'balance', 'ledger', 'difference']),
};

export const stockStatuses = {
  in_stock: 'In Stock', low_stock: 'Low Stock', out_of_stock: 'Out of Stock', not_initialized: 'Not Initialized',
};
export const transactionTypes = {
  opening: 'Opening Stock', in: 'Stock In', out: 'Stock Out', transfer: 'Storage Transfer',
  adjustment: 'Stock Adjustment', excel: 'Excel Adjustment', return: 'Material Return',
  remnant_out: 'Remnant Issuance', remnant_return: 'Remnant Return', remnant_transfer: 'Remnant Transfer',
  disposal: 'Material Disposal', reversal: 'Reversal',
};
export const dispositions = {
  unused: 'Unused', remnant: 'Reusable Remnant', unusable: 'Unusable', consumed: 'Consumed',
};
export const remnantStatuses = {
  available: 'Available', issued: 'Issued', consumed: 'Consumed', disposed: 'Disposed',
  replaced_by_children: 'Replaced by Children',
};
export const reportChoices = { stockStatus: stockStatuses, kind: transactionTypes, disposition: dispositions, remnantStatus: remnantStatuses };
export const reportFilterLabels = {
  q: 'Product, SKU or Remnant ID', category: 'Category', location: 'Storage Location', stockStatus: 'Stock Status',
  from: 'From Date', to: 'To Date', kind: 'Transaction Type', customer: 'Customer Reference',
  user: 'Responsible User', disposition: 'Return Disposition', remnantStatus: 'Remnant Status',
};
export const reportExportLimit = 4999;
export const reportPrintLimit = 500;

export function reportValue(key, value) {
  if (value == null || value === '') return null;
  return ({ stock_status: stockStatuses, type: transactionTypes, disposition: dispositions,
    remnant_status: remnantStatuses })[key]?.[value] ?? value;
}
