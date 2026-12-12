import { productBalances, productStockStatus } from './stock-classification.js';

const product = 'p.id AS product_id,p.sku,p.name AS product,p.category_id,c.name AS category';
const catalogue = 'JOIN products p ON p.id='; // The remaining expression is fixed by each report.
const reference = alias => `COALESCE(${alias}.transaction_code,NULLIF(${alias}.reference,''))`;
const actor = alias => `COALESCE(NULLIF(${alias}.display_name,''),${alias}.username)`;
const historicalProduct = `p.id AS product_id,
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.specification_json,'$.sku')),p.sku) AS sku,
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.specification_json,'$.name')),p.name) AS product,p.category_id,c.name AS category`;
const specifications = `JSON_OBJECT('material_form',p.material_form,'material_grade',p.material_grade,
  'length_mm',p.length_mm,'width_mm',p.width_mm,'height_mm',p.height_mm,'diameter_mm',p.diameter_mm,
  'thickness_mm',p.thickness_mm,'wall_thickness_mm',p.wall_thickness_mm,'second_leg_mm',p.second_leg_mm,
  'description',NULLIF(p.description,''))`;

export function inventoryQuery(type, location) {
  const byLocation = type === 'location' || !!location;
  const quantity = byLocation ? 'IF(b.product_id IS NULL,NULL,COALESCE(s.quantity,0))' : 'b.quantity';
  const storage = byLocation ? 'COALESCE(s.location_id,IF(b.product_id IS NULL,p.default_location_id,NULL))' : 'p.default_location_id';
  return `SELECT p.id,${product},${storage} AS location_id,l.name AS location,
    default_storage.name AS default_location,${specifications} AS specification,p.stock_unit AS unit,${quantity} AS quantity,p.reorder_level AS reorder,
    ${productStockStatus} AS stock_status,p.unit_cost,CAST(${quantity}*p.unit_cost AS DECIMAL(40,4)) AS value,
    CASE WHEN b.product_id IS NULL THEN 'Not initialized' WHEN p.unit_cost IS NULL THEN 'Missing unit cost'
      WHEN p.unit_cost=0 THEN 'Confirmed zero cost' ELSE 'Known unit cost' END AS valuation
    FROM products p JOIN categories c ON c.id=p.category_id
    LEFT JOIN (${productBalances}) b ON b.product_id=p.id
    ${byLocation ? `LEFT JOIN (SELECT sb.product_id,sb.location_id,sb.quantity FROM stock_balances sb
      JOIN locations active_location ON active_location.id=sb.location_id AND active_location.active=TRUE
      WHERE sb.has_movement=TRUE) s ON s.product_id=p.id` : ''}
    LEFT JOIN locations l ON l.id=${storage}
    LEFT JOIN locations default_storage ON default_storage.id=p.default_location_id WHERE p.active=TRUE`;
}

const header = `m.id AS transaction_id,${reference('m')} AS reference,m.effective_at AS date,
  m.reason,m.remarks,m.customer_reference AS customer,m.external_reference,m.user_id,u.username AS user_name,${actor('u')} AS actor`;
const movementJoins = 'JOIN users u ON u.id=m.user_id';
const eventJoins = `JOIN remnants n ON n.id=e.remnant_id ${catalogue}n.product_id JOIN categories c ON c.id=p.category_id
  LEFT JOIN remnants parent ON parent.id=n.parent_remnant_id
  LEFT JOIN remnant_geometries g ON g.remnant_id=n.id
  LEFT JOIN locations origin ON origin.id=e.from_location_id LEFT JOIN locations destination ON destination.id=e.to_location_id`;

export function movementQuery(type) {
  const movementFilter = ({ 'stock-in': "m.kind IN ('opening','in')", 'stock-out': "m.kind='out'", usage: "m.kind='out'" })[type];
  const ledger = `SELECT x.id,1 AS sort_kind,${header},${historicalProduct},x.location_id,l.name AS location,
    NULL AS from_location_id,NULL AS to_location_id,IF(imported.id IS NULL,m.kind,'excel') AS type,
    'Full-sized ledger' AS entry,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.specification_json,'$.stock_unit')),p.stock_unit) AS unit,
    IF(i.id IS NULL,'Current catalogue','Issue snapshot') AS unit_basis,
    x.quantity_delta AS delta,x.stock_before,x.stock_after,
    NULL AS remnant,i.specification_json AS original_spec,imported.batch_id AS batch
    FROM stock_movements m JOIN stock_movement_lines x ON x.movement_id=m.id ${movementJoins}
    ${catalogue}x.product_id JOIN categories c ON c.id=p.category_id JOIN locations l ON l.id=x.location_id
    LEFT JOIN material_issue_units i ON i.source_movement_line_id=x.id AND i.piece_number=1
    LEFT JOIN (SELECT posted_movement_line_id,MIN(id) AS id,MIN(batch_id) AS batch_id FROM import_batch_rows
      WHERE posted_movement_line_id IS NOT NULL GROUP BY posted_movement_line_id) imported ON imported.posted_movement_line_id=x.id
    ${movementFilter ? 'WHERE ' + movementFilter : ''}`;
  const headerOnly = `SELECT m.id,4,${header},NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,m.kind,
    'Movement header',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL
    FROM stock_movements m ${movementJoins}
    WHERE NOT EXISTS(SELECT 1 FROM stock_movement_lines line WHERE line.movement_id=m.id)
    AND NOT EXISTS(SELECT 1 FROM material_events event_row WHERE event_row.movement_id=m.id)
    AND NOT EXISTS(SELECT 1 FROM material_returns r JOIN material_return_lines x ON x.return_id=r.id
      WHERE r.posting_movement_id=m.id AND x.source_movement_line_id IS NOT NULL AND x.disposition IN ('unusable','consumed'))
    ${movementFilter ? 'AND ' + movementFilter : ''}`;
  if (type === 'stock-in' || type === 'stock-out') return ledger + ' UNION ALL ' + headerOnly;
  const events = `SELECT e.id,2,${header},${product},COALESCE(e.to_location_id,e.from_location_id),
    COALESCE(destination.name,origin.name),e.from_location_id,e.to_location_id,m.kind,
    CONCAT('Remnant event: ',REPLACE(e.event_type,'_',' ')),NULL,NULL,NULL,NULL,NULL,n.remnant_code,g.geometry_json,NULL
    FROM stock_movements m JOIN material_events e ON e.movement_id=m.id ${movementJoins} ${eventJoins}
    ${type === 'usage' ? "WHERE e.event_type='issued'" : ''}`;
  if (type === 'usage') return [ledger, events, headerOnly].join(' UNION ALL ');
  // Full restoration has a ledger row and remnant creation has an event. Add only
  // return outcomes that lack either representation to this combined history.
  const materialOnly = `SELECT rline.id,3,${header},${product},rline.destination_location_id,l.name,NULL,NULL,m.kind,
    CONCAT('Material disposition: ',rline.disposition),NULL,NULL,NULL,NULL,NULL,NULL,i.specification_json,NULL
    FROM stock_movements m ${movementJoins} JOIN material_returns r ON r.posting_movement_id=m.id
    JOIN material_return_lines rline ON rline.return_id=r.id
    JOIN stock_movement_lines source ON source.id=rline.source_movement_line_id ${catalogue}source.product_id
    JOIN categories c ON c.id=p.category_id JOIN locations l ON l.id=rline.destination_location_id
    LEFT JOIN material_issue_units i ON i.id=rline.issued_unit_id
    WHERE rline.disposition IN ('unusable','consumed')`;
  return [ledger, events, materialOnly, headerOnly].join(' UNION ALL ');
}

export const returnQuery = `SELECT x.id,r.id AS transaction_id,r.reference_no AS reference,${reference('original')} AS original_reference,
  ${historicalProduct},x.destination_location_id AS location_id,l.name AS location,r.effective_at AS date,r.effective_at AS return_date,
  original.customer_reference AS customer,r.processed_by_user_id AS user_id,u.username AS user_name,${actor('u')} AS actor,
  x.quantity AS returned,x.disposition,IF(n.id IS NULL,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.specification_json,'$.stock_unit')),p.stock_unit),'remnants') AS unit,
  CASE WHEN x.source_movement_line_id IS NULL OR x.disposition<>'unused' THEN 0
    WHEN posted.quantity_delta=(
      SELECT SUM(unused.quantity) FROM material_return_lines unused
      JOIN stock_movement_lines issued ON issued.id=unused.source_movement_line_id
      WHERE unused.return_id=r.id AND unused.destination_location_id=x.destination_location_id
        AND issued.product_id=line.product_id AND unused.disposition='unused'
    ) THEN x.quantity END AS restoration,
  CAST(i.id AS CHAR) AS issued_piece,n.remnant_code AS source_remnant,
  (SELECT JSON_ARRAYAGG(child.remnant_code) FROM remnants child WHERE child.source_return_line_id=x.id) AS created_ids,
  COALESCE(i.specification_json,source_geometry.geometry_json) AS original_spec,
  COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('code',child.remnant_code,'details',g.geometry_json))
    FROM remnants child JOIN remnant_geometries g ON g.remnant_id=child.id WHERE child.source_return_line_id=x.id),
    IF(x.disposition='unused',source_geometry.geometry_json,NULL)) AS geometry,
  COALESCE(r.purpose,NULLIF(m.reason,'')) AS reason,COALESCE(x.condition_notes,m.remarks) AS remarks
  FROM material_returns r JOIN stock_movements m ON m.id=r.posting_movement_id
  JOIN stock_movements original ON original.id=r.source_stock_out_id JOIN users u ON u.id=r.processed_by_user_id
  JOIN material_return_lines x ON x.return_id=r.id
  LEFT JOIN stock_movement_lines line ON line.id=x.source_movement_line_id LEFT JOIN material_issue_units i ON i.id=x.issued_unit_id
  LEFT JOIN material_events e ON e.id=x.source_remnant_issue_event_id LEFT JOIN remnants n ON n.id=e.remnant_id
  ${catalogue}COALESCE(line.product_id,n.product_id) JOIN categories c ON c.id=p.category_id
  JOIN locations l ON l.id=x.destination_location_id
  LEFT JOIN stock_movement_lines posted ON posted.movement_id=m.id AND posted.product_id=line.product_id
    AND posted.location_id=x.destination_location_id
  LEFT JOIN remnant_geometries source_geometry ON source_geometry.remnant_id=n.id`;

const remnantOriginJoins = `JOIN material_return_lines creation ON creation.id=n.source_return_line_id
  LEFT JOIN material_issue_units issued_piece ON issued_piece.id=creation.issued_unit_id
  LEFT JOIN remnant_geometries parent_geometry ON parent_geometry.remnant_id=n.parent_remnant_id`;
const originalRemnantSpecification = 'COALESCE(issued_piece.specification_json,parent_geometry.geometry_json) AS original_spec';

export const remnantQuery = `SELECT n.id,${product},n.location_id,l.name AS location,n.remnant_code AS remnant,
  parent.remnant_code AS parent,${reference('m')} AS original_reference,n.status AS remnant_status,
  (n.status='available' AND l.active AND p.active) AS available,g.geometry_json AS geometry,${originalRemnantSpecification}
  FROM remnants n ${catalogue}n.product_id JOIN categories c ON c.id=p.category_id JOIN locations l ON l.id=n.location_id
  LEFT JOIN remnants parent ON parent.id=n.parent_remnant_id
  LEFT JOIN remnant_geometries g ON g.remnant_id=n.id
  ${remnantOriginJoins} JOIN material_returns r ON r.id=creation.return_id
  JOIN stock_movements m ON m.id=r.source_stock_out_id`;

export const lifecycleQuery = `SELECT e.id,m.id AS transaction_id,${reference('m')} AS reference,${product},
  COALESCE(e.to_location_id,e.from_location_id) AS location_id,e.from_location_id,e.to_location_id,
  origin.name AS from_location,destination.name AS to_location,m.effective_at AS date,
  m.kind AS type,e.event_type AS event,n.remnant_code AS remnant,parent.remnant_code AS parent,n.status AS remnant_status,
  g.geometry_json AS geometry,${originalRemnantSpecification},m.customer_reference AS customer,
  e.actor_user_id AS user_id,u.username AS user_name,${actor('u')} AS actor,
  m.reason,COALESCE(e.remarks,m.remarks) AS remarks
  FROM material_events e JOIN stock_movements m ON m.id=e.movement_id JOIN users u ON u.id=e.actor_user_id
  ${eventJoins} ${remnantOriginJoins}`;

export const synchronizationQuery = `SELECT b.id,b.id AS batch,b.source_name AS source,b.status,b.created_at AS date,
  b.user_id,u.username AS user_name,${actor('u')} AS actor,${actor('approver')} AS approved_by,b.approved_at,b.committed_at,
  (SELECT COUNT(*) FROM import_batch_rows x WHERE x.batch_id=b.id) AS uploaded,
  (SELECT COUNT(*) FROM import_batch_rows x WHERE x.batch_id=b.id AND x.posted_movement_line_id IS NOT NULL) AS posted,
  NULLIF(JSON_UNQUOTE(JSON_EXTRACT(b.payload,'$.applied.catalogueChanges')),'null') AS catalogue_changes
  FROM import_batches b JOIN users u ON u.id=b.user_id LEFT JOIN users approver ON approver.id=b.approved_by_user_id
  WHERE b.kind='synchronization' AND b.user_id=?`;

export const reconciliationQuery = `SELECT b.product_id AS id,${product},b.location_id,l.name AS location,p.stock_unit AS unit,
  b.quantity AS balance,COALESCE(ledger_lines.ledger,0) AS ledger,CAST(b.quantity AS SIGNED)-COALESCE(ledger_lines.ledger,0) AS difference
  FROM stock_balances b ${catalogue}b.product_id JOIN categories c ON c.id=p.category_id JOIN locations l ON l.id=b.location_id
  LEFT JOIN (SELECT product_id,location_id,SUM(quantity_delta) AS ledger FROM stock_movement_lines GROUP BY product_id,location_id) ledger_lines
    ON ledger_lines.product_id=b.product_id AND ledger_lines.location_id=b.location_id`;
