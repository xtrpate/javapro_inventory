// Deactivating a location preserves initialization and removes its quantity
// from stock available for active operations.
export const productBalances = `SELECT b.product_id,
  SUM(CASE WHEN l.active=TRUE THEN b.quantity ELSE 0 END) AS quantity
  FROM stock_balances b JOIN locations l ON l.id=b.location_id
  WHERE b.has_movement=TRUE GROUP BY b.product_id`;

// Both readers alias their product row as p and the grouped balance as b.
export const productStockStatus = `CASE WHEN b.product_id IS NULL THEN 'not_initialized'
  WHEN b.quantity=0 THEN 'out_of_stock'
  WHEN b.quantity<=COALESCE(p.reorder_level,0) THEN 'low_stock'
  ELSE 'in_stock' END`;
