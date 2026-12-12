import { createHash } from 'node:crypto';
import { Router } from 'express';
import { authenticate } from './auth.js';
import { db } from './db.js';
import { allocateReference } from './movements.js';
import { field, HttpError, integer, queryFields, recordId } from './validation.js';

const insertRemnant = `INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,status)
  VALUES (?,?,?,?,'available')`;
export const insertChildRemnant = `INSERT INTO remnants (remnant_code,product_id,source_return_line_id,location_id,parent_remnant_id,status)
  VALUES (?,?,?,?,?,'available')`;
const insertGeometry = `INSERT INTO remnant_geometries (remnant_id,shape,length_mm,width_mm,thickness_mm,
  usable_area_mm2,usable_length_mm,geometry_json,geometry_hash) VALUES (?,?,?,?,?,?,?,?,?)`;
const insertEvent = `INSERT INTO material_events (remnant_id,movement_id,actor_user_id,event_type,to_location_id,remarks)
  VALUES (?,?,?,'created',?,?)`;

export async function canCreateRemnant(reader = db) {
  try {
    await reader.execute('EXPLAIN ' + insertRemnant, ['REM-CHECK', 0, '0', 0]);
    await reader.execute('EXPLAIN ' + insertGeometry, ['0', 'linear', '1', null, null, null, '1', '{}', '0'.repeat(64)]);
    await reader.execute('EXPLAIN ' + insertEvent, ['0', '0', 0, 0, null]);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
  }
}

export async function createRemnant(connection, { productId, sourceLineId, locationId, movementId, actor, remarks, geometry, parentId }) {
  const code = await allocateReference(connection, 'remnant');
  const values = [code, productId, sourceLineId, locationId];
  const [result] = await connection.execute(parentId ? insertChildRemnant : insertRemnant, parentId ? [...values, parentId] : values);
  const id = String(result.insertId);
  const json = JSON.stringify(geometry);
  const { length_mm, width_mm, thickness_mm } = geometry.dimensions;
  await connection.execute(insertGeometry, [id, geometry.shape, length_mm, width_mm ?? null, thickness_mm ?? null,
    geometry.usable_area_mm2, geometry.usable_length_mm, json, createHash('sha256').update(json).digest('hex')]);
  await connection.execute(insertEvent, [id, movementId, actor, locationId, remarks || null]);
  return { id, code };
}

const statuses = ['available', 'issued', 'consumed', 'disposed', 'replaced_by_children'];
const eventTypes = ['created', 'issued', 'returned', 'consumed', 'disposed', 'transferred', 'replaced'];
const orders = { newest: 'created_at DESC,id DESC', oldest: 'created_at,id', code: 'code,id' };
export const remnantOrigins = `WITH RECURSIVE origins (id,root_id) AS (
  SELECT id,id FROM remnants WHERE parent_remnant_id IS NULL UNION ALL
  SELECT child.id,origins.root_id FROM remnants child JOIN origins ON origins.id=child.parent_remnant_id
)`;
const from = `FROM remnants r JOIN products p ON p.id=r.product_id JOIN locations l ON l.id=r.location_id
  JOIN origins lineage ON lineage.id=r.id JOIN remnants root ON root.id=lineage.root_id
  JOIN material_return_lines x ON x.id=r.source_return_line_id JOIN material_returns rt ON rt.id=x.return_id
  JOIN material_return_lines original_line ON original_line.id=root.source_return_line_id
  JOIN material_returns original_return ON original_return.id=original_line.return_id
  LEFT JOIN material_issue_units u ON u.id=original_line.issued_unit_id LEFT JOIN remnant_geometries g ON g.remnant_id=r.id`;
const columns = `r.id,r.remnant_code AS code,r.product_id,r.status,r.created_at,r.parent_remnant_id,
  l.name AS location,l.active AS location_active,p.active AS product_active,rt.reference_no AS return_reference,
  COALESCE(u.specification_json->>'$.sku',p.sku) AS sku,COALESCE(u.specification_json->>'$.name',p.name) AS name,
  COALESCE(NULLIF(u.specification_json->>'$.material_form','null'),p.material_form) AS material_form,
  COALESCE(NULLIF(u.specification_json->>'$.material_grade','null'),p.material_grade) AS material_grade,
  g.geometry_version,g.geometry_json AS geometry`;

export function remnantsRouter() {
  const router = Router();
  router.get('/remnants/summary', authenticate, async (_req, res) => {
    const [[counts]] = await db.query(`SELECT COUNT(*) AS total,
      COUNT(CASE WHEN r.status='available' AND l.active AND p.active THEN 1 END) AS available,
      COUNT(CASE WHEN r.status='issued' THEN 1 END) AS issued,COUNT(CASE WHEN r.status='consumed' THEN 1 END) AS consumed
      FROM remnants r JOIN products p ON p.id=r.product_id JOIN locations l ON l.id=r.location_id`);
    res.json(Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)])));
  });
  router.get('/remnants/activity', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'type', 'page']);
    const q = field(req.query.q, 'Search activity history', 120, { optional: true });
    const type = field(req.query.type, 'Activity type', 30, { optional: true });
    if (type && !eventTypes.includes(type)) throw new HttpError(400, 'Select a supported remnant activity type.');
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [rows] = await db.execute(`SELECT e.id,e.remnant_id,e.event_type,e.occurred_at,n.remnant_code AS code,p.sku,p.name AS product,
      COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by
      FROM material_events e JOIN remnants n ON n.id=e.remnant_id JOIN products p ON p.id=n.product_id
      JOIN stock_movements m ON m.id=e.movement_id JOIN users u ON u.id=e.actor_user_id
      WHERE (?='' OR e.event_type=?) AND (?='' OR LOCATE(?,CONCAT_WS(' ',m.transaction_code,m.reference,
        n.remnant_code,p.sku,p.name,u.display_name,u.username))>0)
      ORDER BY e.occurred_at DESC,e.id DESC LIMIT 21 OFFSET ?`, [type, type, q, q, (page - 1) * 20]);
    res.json({ events: rows.slice(0, 20), hasNext: rows.length > 20 });
  });
  router.get('/remnants', authenticate, async (req, res) => {
    queryFields(req.query, ['q', 'status', 'sort', 'location', 'page']);
    const q = field(req.query.q, 'Search', 120, { optional: true });
    const status = req.query.status ?? '';
    const order = req.query.sort ?? 'newest';
    if (status !== '' && !statuses.includes(status)) throw new HttpError(400, 'Select a supported remnant status.');
    if (typeof order !== 'string' || !Object.hasOwn(orders, order)) throw new HttpError(400, 'Select a supported sort order.');
    const location = req.query.location ? integer(req.query.location, 'Storage location', { max: 4294967295 }) : null;
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [rows] = await db.execute(`${remnantOrigins} SELECT * FROM (SELECT ${columns},
      COALESCE(issue.transaction_code,NULLIF(issue.reference,'')) AS issue_reference ${from}
      JOIN stock_movements issue ON issue.id=original_return.source_stock_out_id
      WHERE (?='' OR r.status=?) AND (? IS NULL OR r.location_id=?)) listing
      WHERE (?='' OR LOCATE(?,CONCAT_WS(' ',code,sku,name,REPLACE(material_form,'_',' '),material_grade,return_reference,issue_reference,location))>0)
      ORDER BY ${orders[order]} LIMIT 21 OFFSET ?`,
    [status, status, location, location, q, q, (page - 1) * 20]);
    res.json({ remnants: rows.slice(0, 20), hasNext: rows.length > 20 });
  });
  router.get('/remnants/:id', authenticate, async (req, res) => {
    const id = recordId(req.params.id);
    const [[remnant]] = await db.execute(`${remnantOrigins} SELECT ${columns},u.piece_number,u.specification_json AS original_specification,
      root.id AS root_id,root.remnant_code AS root_code,
      COALESCE(o.transaction_code,NULLIF(o.reference,'')) AS issue_reference,o.effective_at AS issued_at,
      rt.effective_at AS returned_at,rt.purpose AS return_reason ${from}
      JOIN stock_movements o ON o.id=original_return.source_stock_out_id WHERE r.id=?`, [id]);
    if (!remnant) throw new HttpError(404, 'Remnant was not found.');
    const [events] = await db.execute(`SELECT e.id,e.event_type,e.occurred_at,e.remarks,
      COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by,m.transaction_code AS reference,m.reason,m.customer_reference
      FROM material_events e JOIN users u ON u.id=e.actor_user_id JOIN stock_movements m ON m.id=e.movement_id
      WHERE e.remnant_id=? ORDER BY e.occurred_at,e.id`, [id]);
    const [children] = await db.execute('SELECT id,remnant_code AS code,status FROM remnants WHERE parent_remnant_id=? ORDER BY id', [id]);
    res.json({ ...remnant, events, children });
  });
  return router;
}
