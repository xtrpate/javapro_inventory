export const tx = {
  date: 'Transaction Date', reference: 'Reference No.', type: 'Movement Type', product: 'Product Name',
  location: 'Storage Location', quantity: 'Movement Quantity', before: 'Stock Before', after: 'Stock After',
  by: 'Processed By', details: 'View Details', purpose: 'Purpose / Reason', external: 'External Reference No.',
  unit: 'Stock Unit', fullOut: 'Stock Out — Full-Sized Material',
};

const quantities = {
  in: 'Quantity Received', opening: 'Quantity Received', out: 'Quantity Issued',
  'return-unused-full': 'Quantity Returned', 'unused-return': 'Quantity Returned',
  'remnant-return': 'Remnants Created', 'remnant-out': 'Remnants Issued',
  scrap: 'Quantity Scrapped', 'inventory-scrap': 'Quantity Scrapped', consumed: 'Quantity Consumed', loss: 'Cutting Loss',
};

export function quantityLabel(kind, preview = false) {
  if (preview && kind === 'in') return 'Quantity to Receive';
  if (preview && kind === 'out') return 'Quantity to Issue';
  return quantities[kind] ?? tx.quantity;
}
