import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { field, HttpError, integer, queryFields } from './validation.js';

const pageSize = 25;
const directories = {
  categories: { assignment: 'category_id', physical: false },
  locations: { assignment: 'default_location_id', physical: true },
};
const suffix = "TRIM(LEADING '0' FROM REGEXP_SUBSTR(name,'[0-9]+$'))";
const naturalName = direction => [
  `REGEXP_REPLACE(name,'[0-9]+$','') ${direction}`,
  `LENGTH(${suffix}) ${direction}`,
  `${suffix} ${direction}`,
  `name ${direction}`,
].join(',');

export async function readCatalogueDirectory(type, query) {
  queryFields(query, ['q', 'status', 'assignment', 'sort', 'page']);
  const directory = directories[type];
  const q = field(query.q, 'Search', 120, { optional: true });
  const status = field(query.status, 'Status', 20, { optional: true });
  const assignment = field(query.assignment, 'Product assignment', 20, { optional: true });
  const sort = field(query.sort, 'Sort', 20, { optional: true }) || 'name';
  const page = integer(query.page ?? 1, 'Page', { max: 100000 });
  if (!['', 'active', 'inactive'].includes(status)) throw new HttpError(400, 'Select a supported status.');
  if (!['', 'with', 'without'].includes(assignment)) throw new HttpError(400, 'Select a supported product assignment filter.');
  if (!['name', 'name-desc', 'most', 'fewest'].includes(sort)) throw new HttpError(400, 'Select a supported sort order.');
  const direction = sort === 'name-desc' ? 'DESC' : 'ASC';
  const byName = directory.physical ? naturalName(direction) : 'name ' + direction;
  const order = ({ most: 'assigned DESC,', fewest: 'assigned ASC,' }[sort] || '') + byName + ',id';
  const physicalColumns = directory.physical ? ',COALESCE(stock.inStock,0) AS inStock' : '';
  const physicalJoin = directory.physical ? `LEFT JOIN (
    SELECT location_id,COUNT(DISTINCT product_id) AS inStock FROM stock_balances
    WHERE has_movement=TRUE AND quantity>0 GROUP BY location_id
  ) stock ON stock.location_id=entry.id` : '';

  const [rows] = await db.execute(`WITH directory AS (
    SELECT entry.id,entry.name,entry.active,COALESCE(a.assigned,0) AS assigned${physicalColumns}
    FROM ${type} entry LEFT JOIN (
      SELECT ${directory.assignment} AS lookup_id,COUNT(*) AS assigned FROM products
      WHERE ${directory.assignment} IS NOT NULL GROUP BY ${directory.assignment}
    ) a ON a.lookup_id=entry.id ${physicalJoin}
  ), summary AS (
    SELECT COUNT(*) AS records,COUNT(CASE WHEN active=TRUE THEN 1 END) AS enabled,
      COUNT(CASE WHEN active=FALSE THEN 1 END) AS disabled,COUNT(CASE WHEN assigned=0 THEN 1 END) AS unassigned
    FROM directory
  ), matches AS (
    SELECT * FROM directory WHERE (?='' OR LOCATE(?,name)>0) AND (? IS NULL OR active=?)
    AND (?='' OR (assigned>0)=(?='with'))
  ), paged AS (
    SELECT * FROM matches ORDER BY ${order} LIMIT ? OFFSET ?
  )
  SELECT summary.*, (SELECT COUNT(*) FROM matches) AS matching, paged.*
    FROM summary LEFT JOIN paged ON TRUE ORDER BY ${order}`,
  [q, q, status ? Number(status === 'active') : null, Number(status === 'active'), assignment, assignment, pageSize, (page - 1) * pageSize]);
  const { records, enabled, disabled, unassigned, matching } = rows[0];
  const entries = rows.filter(row => row.id != null).map(row => ({
    id: row.id, name: row.name, active: Boolean(row.active), assigned: Number(row.assigned),
    ...(directory.physical && { inStock: Number(row.inStock) }),
  }));
  return { entries, page, pageSize, total: Number(matching), summary: {
    total: Number(records), active: Number(enabled), inactive: Number(disabled), unassigned: Number(unassigned),
  } };
}

export function catalogueDirectoryRouter() {
  const router = Router();
  for (const type of Object.keys(directories)) {
    router.get('/' + type + '/directory', authenticate, async (req, res) => {
      res.json(await readCatalogueDirectory(type, req.query));
    });
  }
  router.get('/products/summary', authenticate, async (_req, res) => {
    const [[counts]] = await db.query(`SELECT COUNT(*) AS total,
      COUNT(CASE WHEN p.active=TRUE THEN 1 END) AS active,COUNT(CASE WHEN p.active=FALSE THEN 1 END) AS inactive,
      COUNT(CASE WHEN p.category_id IS NULL OR LOWER(TRIM(c.name))='uncategorized' THEN 1 END) AS uncategorized
      FROM products p LEFT JOIN categories c ON c.id=p.category_id`);
    res.json(Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)])));
  });
  return router;
}
