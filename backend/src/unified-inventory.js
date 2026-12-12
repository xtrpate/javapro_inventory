import { db } from './db.js';
import { field, HttpError, integer, queryFields } from './validation.js';
import { productBalances, productStockStatus } from './stock-classification.js';

const pageSize = 25;
const stockStatuses = ['in_stock', 'low_stock', 'out_of_stock', 'not_initialized'];
const sorts = {
  sku: 'sku,id',
  name: 'name,sku,id',
  quantity: 'available_quantity IS NULL,available_quantity DESC,sku,id',
};

export async function readUnifiedInventory(query, reader = db) {
  queryFields(query, ['q', 'page', 'category', 'productId', 'location', 'stockStatus', 'status', 'sort']);
  const search = field(query.q, 'Search', 200, { optional: true });
  const page = integer(query.page ?? 1, 'Page', { max: 100000 });
  const category = query.category ? integer(query.category, 'Category', { max: 4294967295 }) : null;
  const product = query.productId ? integer(query.productId, 'Product', { max: 4294967295 }) : null;
  const location = query.location ? integer(query.location, 'Storage location', { max: 4294967295 }) : null;
  const stockStatus = query.stockStatus || '';
  const productStatus = query.status || '';
  if (stockStatus && !stockStatuses.includes(stockStatus)) throw new HttpError(400, 'Select a stock status.');
  if (productStatus && !['active', 'inactive'].includes(productStatus)) throw new HttpError(400, 'Select a product status.');
  const active = productStatus ? Number(productStatus === 'active') : null;
  const order = query.sort || 'sku';
  if (!Object.hasOwn(sorts, order)) throw new HttpError(400, 'Select a supported sort order.');
  const sort = sorts[order];

  const [rows] = await reader.execute(`WITH balances AS (
    ${productBalances}
  ), inventory AS (
    SELECT p.id,p.sku,p.name,p.category_id,c.name AS category,p.default_location_id,
      l.name AS default_location,p.material_form,p.stock_unit,p.reorder_level,p.active,b.quantity AS available_quantity,
      ${productStockStatus} AS stock_status
    FROM products p LEFT JOIN categories c ON c.id=p.category_id
    LEFT JOIN locations l ON l.id=p.default_location_id LEFT JOIN balances b ON b.product_id=p.id
  ), summary AS (
    SELECT COUNT(*) AS registered, COUNT(CASE WHEN stock_status='in_stock' THEN 1 END) AS in_stock,
      COUNT(CASE WHEN stock_status='low_stock' THEN 1 END) AS low_stock,
      COUNT(CASE WHEN stock_status='out_of_stock' THEN 1 END) AS out_of_stock,
      COUNT(CASE WHEN stock_status='not_initialized' THEN 1 END) AS not_initialized
    FROM inventory
  ), matches AS (
    SELECT i.* FROM inventory i WHERE
      (?='' OR LOCATE(?,i.sku)>0 OR LOCATE(?,i.name)>0)
      AND (? IS NULL OR i.category_id=?) AND (? IS NULL OR i.active=?) AND (? IS NULL OR i.id=?)
      AND (?='' OR i.stock_status=?)
      AND (? IS NULL OR EXISTS (
        SELECT 1 FROM stock_balances b WHERE b.product_id=i.id AND b.location_id=? AND b.has_movement=TRUE
      ) OR (i.available_quantity IS NULL AND i.default_location_id=?))
  ), paged AS (
    SELECT * FROM matches ORDER BY ${sort} LIMIT ${pageSize} OFFSET ?
  )
  SELECT summary.*, (SELECT COUNT(*) FROM matches) AS total, paged.*,
    (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',l.id,'name',l.name,'quantity',b.quantity,'version',CAST(b.version AS CHAR)))
      FROM stock_balances b JOIN locations l ON l.id=b.location_id
      WHERE b.product_id=paged.id AND ((l.active=TRUE AND b.has_movement=TRUE) OR ? IS NOT NULL)) AS stock_locations
  FROM summary LEFT JOIN paged ON TRUE ORDER BY ${sort}`,
  [search, search, search, category, category, active, active, product, product, stockStatus, stockStatus,
    location, location, location, (page - 1) * pageSize, product]);

  const summary = Object.fromEntries(['registered', ...stockStatuses].map(key => [key, Number(rows[0][key])]));
  const products = rows.filter(row => row.id != null).map(({ registered, in_stock, low_stock, out_of_stock, not_initialized,
    total, stock_locations, ...product }) => ({
    ...product,
    locations: (stock_locations ?? []).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id),
  }));
  return { summary, total: Number(rows[0].total), page, pageSize, products };
}
