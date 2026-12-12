import { db } from './db.js';
import { productUnits } from '../../shared/product-validation.js';

export const stockIssueSource = "m.kind='out' AND m.reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM stock_movements rev WHERE rev.reversal_of=m.id)";
export const openRemnantIssue = `r.status='issued' AND e.event_type='issued' AND m.kind='remnant_out'
  AND NOT EXISTS(SELECT 1 FROM material_return_lines x WHERE x.source_remnant_issue_event_id=e.id)
  AND NOT EXISTS(SELECT 1 FROM stock_movements rev WHERE rev.reversal_of=m.id)
  AND NOT EXISTS(SELECT 1 FROM material_events later WHERE later.remnant_id=r.id AND later.event_type='issued' AND later.id>e.id)`;

// The read projection mirrors sourceLines eligibility. Posting still locks and
// validates the source, product, pieces and destination through the existing engine.
export const stockReturnProjection = `WITH recorded AS (
  SELECT x.movement_id,x.product_id,p.stock_unit,p.active,p.remnant_tracking_enabled,-x.quantity_delta AS issued,
    (SELECT COALESCE(SUM(z.quantity),0) FROM material_return_lines z WHERE z.source_movement_line_id=x.id) AS returned,
    (SELECT COUNT(*) FROM material_issue_units u WHERE u.source_movement_line_id=x.id) AS pieces,
    (SELECT COUNT(*) FROM material_issue_units u WHERE u.source_movement_line_id=x.id AND u.unit_status='issued') AS open_pieces
  FROM stock_movement_lines x JOIN products p ON p.id=x.product_id
  JOIN stock_movements m ON m.id=x.movement_id WHERE x.quantity_delta<0 AND ${stockIssueSource}
), allowances AS (
  SELECT movement_id,product_id,stock_unit,issued,returned,
    CASE WHEN active AND stock_unit IN (${productUnits.map(() => '?').join(',')}) AND
      ((pieces=0 AND NOT remnant_tracking_enabled) OR (pieces=issued AND open_pieces=GREATEST(issued-returned,0)))
    THEN GREATEST(issued-returned,0) ELSE 0 END AS remaining
  FROM recorded
), issue_units AS (
  SELECT movement_id,stock_unit,SUM(issued) issued,SUM(remaining) remaining,
    MAX(returned>0) AS has_returns,MAX(returned<issued) AS incomplete
  FROM allowances GROUP BY movement_id,stock_unit
), issue_summary AS (
  SELECT movement_id,MAX(remaining>0) AS has_remaining,
    CASE WHEN MAX(remaining>0) AND MAX(has_returns) THEN 'partial'
      WHEN MAX(remaining>0) THEN 'open'
      WHEN NOT MAX(incomplete) THEN 'closed' ELSE 'unavailable' END AS return_status,
    JSON_ARRAYAGG(JSON_OBJECT('unit',stock_unit,'issued',CAST(issued AS CHAR),'remaining',CAST(remaining AS CHAR))) AS quantities
  FROM issue_units GROUP BY movement_id
)`;
export const stockReturnProjectionParams = productUnits;

// Count headers once, even if they contain several lines. Remnant-class returns
// take precedence if a historical header contains more than one class.
export const postedReturnWhere = `m.kind IN ('return','remnant_return','disposal')
  AND NOT EXISTS(SELECT 1 FROM stock_movements rev WHERE rev.reversal_of=m.id)`;
const returnProductJoins = `LEFT JOIN stock_movement_lines x ON x.id=rl.source_movement_line_id
  LEFT JOIN material_events e ON e.id=rl.source_remnant_issue_event_id LEFT JOIN remnants n ON n.id=e.remnant_id
  LEFT JOIN products p ON p.id=COALESCE(x.product_id,n.product_id)`;
const returnType = `CASE WHEN EXISTS(SELECT 1 FROM material_return_lines y WHERE y.return_id=r.id
    AND (y.disposition='remnant' OR (y.disposition='unused' AND y.source_remnant_issue_event_id IS NOT NULL))) THEN 'remnant'
  WHEN EXISTS(SELECT 1 FROM material_return_lines y WHERE y.return_id=r.id
    AND y.disposition='unused' AND y.source_movement_line_id IS NOT NULL) THEN 'full'
  WHEN EXISTS(SELECT 1 FROM material_return_lines y WHERE y.return_id=r.id AND y.disposition IN ('unusable','consumed')) THEN 'unusable'
  ELSE 'other' END`;

export async function readReturnMetrics() {
  const [[row]] = await db.execute(`${stockReturnProjection}, posted AS (
      SELECT ${returnType} AS return_type FROM material_returns r
      JOIN stock_movements m ON m.id=r.posting_movement_id WHERE ${postedReturnWhere}
    )
    SELECT COUNT(*) AS total,COUNT(CASE WHEN return_type='full' THEN 1 END) AS fullSize,
      COUNT(CASE WHEN return_type='remnant' THEN 1 END) AS remnant,
      (SELECT COUNT(*) FROM issue_summary WHERE has_remaining) +
      (SELECT COUNT(*) FROM material_events e JOIN remnants r ON r.id=e.remnant_id
        JOIN stock_movements m ON m.id=e.movement_id WHERE ${openRemnantIssue}) AS pending,
      EXISTS(SELECT 1 FROM locations WHERE active=TRUE) AS has_destination
    FROM posted`, stockReturnProjectionParams);
  return { total: Number(row.total), fullSize: Number(row.fullSize), remnant: Number(row.remnant),
    pending: Number(row.has_destination) ? Number(row.pending) : null };
}

export async function readReturnHistory(search, type, page, pageSize) {
  const [rows] = await db.execute(`SELECT * FROM (
    SELECT r.id,r.reference_no AS reference,r.effective_at,r.purpose,m.remarks,
      COALESCE(o.transaction_code,NULLIF(o.reference,'')) AS source_reference,COALESCE(NULLIF(u.display_name,''),u.username) AS processed_by,
      ${returnType} AS return_type
    FROM material_returns r JOIN stock_movements m ON m.id=r.posting_movement_id JOIN stock_movements o ON o.id=r.source_stock_out_id
    JOIN users u ON u.id=r.processed_by_user_id
    WHERE ${postedReturnWhere} AND (?='' OR LOCATE(?,CONCAT_WS(' ',r.reference_no,o.transaction_code,o.reference,
      r.purpose,u.display_name,u.username))>0 OR EXISTS(SELECT 1 FROM material_return_lines rl ${returnProductJoins}
      LEFT JOIN remnants created ON created.source_return_line_id=rl.id
      WHERE rl.return_id=r.id AND LOCATE(?,CONCAT_WS(' ',p.sku,p.name,n.remnant_code,created.remnant_code))>0))
    ) listed WHERE (?='' OR return_type=?) ORDER BY id DESC LIMIT ? OFFSET ?`, [search, search, search, type, type, pageSize + 1, (page - 1) * pageSize]);
  return rows;
}
