import { db } from './db.js';
import { HttpError, productInput } from './validation.js';

const columns = 'sku, name, category_id, description, length_mm, width_mm, height_mm, diameter_mm, thickness_mm, machinery, unit_cost, reorder_level';

export async function insertProduct(connection, product) {
  return connection.execute('INSERT INTO products (' + columns + ') VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [product.sku, product.name, product.categoryId, product.description, ...product.dimensions,
      product.machinery, product.unitCost, product.reorderLevel]);
}

export async function updateProduct(id, input) {
  const product = productInput(input);
  if (typeof input.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
  const assignments = columns.split(', ').map(column => column + ' = ?').join(', ');
  const [result] = await db.execute('UPDATE products SET ' + assignments + ', active = ? WHERE id = ?',
    [product.sku, product.name, product.categoryId, product.description, ...product.dimensions,
      product.machinery, product.unitCost, product.reorderLevel, input.active, id]);
  if (!result.affectedRows) throw new HttpError(404, 'Product was not found.');
}

export const stockByProduct = `
  SELECT p.id,p.sku,p.name,p.reorder_level,
    CAST(COALESCE(b.quantity,0) AS UNSIGNED) AS quantity,
    CASE WHEN COALESCE(b.quantity,0) = 0 THEN 'Out of Stock'
         WHEN p.reorder_level IS NOT NULL AND b.quantity <= p.reorder_level THEN 'Low Stock'
         ELSE 'In Stock' END AS status
  FROM products p
  LEFT JOIN (SELECT product_id, SUM(quantity) AS quantity FROM stock_balances GROUP BY product_id) b
    ON b.product_id = p.id
  WHERE p.active = TRUE`;
