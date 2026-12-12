# Stage 4.4 transaction integrity source changes

See the [inspection report](stage-4-4-transaction-integrity-report.md) for verification.

## File: `backend/src/movements.js`

**Replace this:**

~~~~javascript
const receiptUnits = ['pieces', 'lengths', 'sheets', 'plates'];
const maxBalance = 4294967295;
const kinds = ['opening', 'in', 'out'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment'];
~~~~

**With this:**

~~~~javascript
const receiptUnits = ['pieces', 'lengths', 'sheets', 'plates'];
const maxBalance = 4294967295;
const maxTrackedUnitsPerMovement = 10000;
const issueDimensions = ['length_mm', 'width_mm', 'height_mm', 'diameter_mm', 'thickness_mm', 'wall_thickness_mm', 'second_leg_mm'];
const kinds = ['opening', 'in', 'out'];
const ledgerKinds = ['opening', 'in', 'out', 'transfer', 'adjustment'];
~~~~

**Replace this:**

~~~~javascript
  'Warehouse material disposal', 'Other inventory correction'];

export function productMovementInput(productId, body) {
  const { kind } = body;
~~~~

**With this:**

~~~~javascript
  'Warehouse material disposal', 'Other inventory correction'];

function balanceVersion(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new HttpError(400, 'Refresh the balances before reviewing this transaction.');
  }
  return BigInt(value).toString();
}

export function productMovementInput(productId, body) {
  const { kind } = body;
~~~~

**Replace this:**

~~~~javascript
  const locationId = integer(body.locationId, 'Storage location', { max: maxBalance });
  const expectedQuantity = integer(body.expectedQuantity, 'Current quantity', { min: 0, max: maxBalance });
  const reason = field(body.reason, 'Reason', 400);
  const common = { kind, requestId: movementRequestId(body.requestId), remarks: field(body.remarks, 'Remarks', 500, { optional: true }) };
~~~~

**With this:**

~~~~javascript
  const locationId = integer(body.locationId, 'Storage location', { max: maxBalance });
  const expectedQuantity = integer(body.expectedQuantity, 'Current quantity', { min: 0, max: maxBalance });
  const expectedVersion = balanceVersion(body.expectedVersion);
  const reason = field(body.reason, 'Reason', 400);
  const common = { kind, requestId: movementRequestId(body.requestId), remarks: field(body.remarks, 'Remarks', 500, { optional: true }) };
~~~~

**Replace this:**

~~~~javascript
    const quantity = integer(body.quantity, 'Quantity', { max: maxMovementQuantity });
    return { ...common, reason, lines: movementLines(kind, [
      { productId, locationId, delta: -quantity, expectedQuantity },
      { productId, locationId: destination, delta: quantity,
        expectedQuantity: integer(body.expectedDestination, 'Destination quantity', { min: 0, max: maxBalance }) },
    ]) };
  }
  const delta = integer(body.delta, 'Adjustment quantity', { min: -maxMovementQuantity, max: maxMovementQuantity });
  const index = adjustmentReasons.indexOf(body.adjustmentReason);
  if (index < 0 || delta === 0 || (index === 0 && delta < 0) || (index > 0 && index < 5 && delta > 0)) {
~~~~

**With this:**

~~~~javascript
    const quantity = integer(body.quantity, 'Quantity', { max: maxMovementQuantity });
    return { ...common, reason, lines: movementLines(kind, [
      { productId, locationId, delta: -quantity, expectedQuantity, expectedVersion },
      { productId, locationId: destination, delta: quantity,
        expectedQuantity: integer(body.expectedDestination, 'Destination quantity', { min: 0, max: maxBalance }),
        expectedVersion: balanceVersion(body.expectedDestinationVersion) },
    ]) };
  }
  if (body.countedQuantity != null && body.delta != null) throw new HttpError(400, 'Choose a physical count or an adjustment quantity.');
  const change = body.countedQuantity == null ? body.delta :
    integer(body.countedQuantity, 'Actual counted quantity', { min: 0, max: maxBalance }) - expectedQuantity;
  const delta = integer(change, 'Adjustment quantity', { min: -maxMovementQuantity, max: maxMovementQuantity });
  const index = adjustmentReasons.indexOf(body.adjustmentReason);
  if (index < 0 || delta === 0 || (index === 0 && delta < 0) || (index > 0 && index < 5 && delta > 0)) {
~~~~

**Replace this:**

~~~~javascript
  }
  return { ...common, reason: body.adjustmentReason + ' — ' + reason,
    lines: [{ productId, locationId, delta, expectedQuantity }] };
}

~~~~

**With this:**

~~~~javascript
  }
  return { ...common, reason: body.adjustmentReason + ' — ' + reason,
    lines: [{ productId, locationId, delta, expectedQuantity, expectedVersion }] };
}

~~~~

**Replace this:**

~~~~javascript
    keys.add(key);
    return { productId, locationId, delta: kind === 'out' ? -quantity : quantity,
      ...(line.expectedQuantity != null && { expectedQuantity: integer(line.expectedQuantity, 'Current quantity', { min: 0, max: maxBalance }) }) };
  }).sort((a, b) => a.productId - b.productId || a.locationId - b.locationId);
~~~~

**With this:**

~~~~javascript
    keys.add(key);
    return { productId, locationId, delta: kind === 'out' ? -quantity : quantity,
      ...(line.expectedVersion != null && { expectedVersion: balanceVersion(line.expectedVersion) }),
      ...(line.expectedQuantity != null && { expectedQuantity: integer(line.expectedQuantity, 'Current quantity', { min: 0, max: maxBalance }) }) };
  }).sort((a, b) => a.productId - b.productId || a.locationId - b.locationId);
~~~~

**Replace this:**

~~~~javascript
    seen.add(key);
    return { productId, locationId, delta,
      ...(line.expectedQuantity != null && { expectedQuantity: integer(line.expectedQuantity, 'Current quantity', { min: 0, max: maxBalance }) }) };
  }).sort((a, b) => a.productId - b.productId || a.locationId - b.locationId);
~~~~

**With this:**

~~~~javascript
    seen.add(key);
    return { productId, locationId, delta,
      ...(line.expectedVersion != null && { expectedVersion: balanceVersion(line.expectedVersion) }),
      ...(line.expectedQuantity != null && { expectedQuantity: integer(line.expectedQuantity, 'Current quantity', { min: 0, max: maxBalance }) }) };
  }).sort((a, b) => a.productId - b.productId || a.locationId - b.locationId);
~~~~

**Replace this:**

~~~~javascript
}

async function applyLine(connection, movementId, line, kind, interactive) {
  const key = [line.productId, line.locationId];
  const [[product]] = await connection.execute(
    'SELECT sku,stock_unit,active,unit_cost,remnant_tracking_enabled FROM products WHERE id=? FOR SHARE', [line.productId],
  );
  if (!product) throw new HttpError(400, 'The selected product does not exist.');
~~~~

**With this:**

~~~~javascript
}

async function recordIssueUnits(connection, lineId, quantity, productId, product) {
  const specification = JSON.stringify({
    product_id: productId, sku: product.sku, name: product.name, category_id: product.category_id,
    material_form: product.material_form, material_grade: product.material_grade, stock_unit: product.stock_unit,
    remnant_tracking_enabled: true, ...Object.fromEntries(issueDimensions.map(key => [key, product[key] ?? null])),
  });
  for (let start = 0; start < quantity; start += 500) {
    const batch = Array.from({ length: Math.min(500, quantity - start) }, (_, index) => start + index + 1);
    await connection.execute(`INSERT INTO material_issue_units (source_movement_line_id,piece_number,specification_json)
      SELECT ?,units.piece_number,? FROM JSON_TABLE(?, '$[*]' COLUMNS (piece_number INT PATH '$')) AS units`,
    [lineId, specification, JSON.stringify(batch)]);
  }
}

async function applyLine(connection, movementId, line, kind, remainingTrackedUnits) {
  const key = [line.productId, line.locationId];
  const [[product]] = await connection.execute(
    'SELECT sku,name,category_id,material_form,material_grade,stock_unit,active,unit_cost,remnant_tracking_enabled,' +
    issueDimensions.join(',') + ' FROM products WHERE id=? FOR SHARE', [line.productId],
  );
  if (!product) throw new HttpError(400, 'The selected product does not exist.');
~~~~

**Replace this:**

~~~~javascript
    throw new HttpError(400, 'The product unit is not supported for this movement.');
  }
  if (interactive && kind === 'out' && product.remnant_tracking_enabled) {
    throw new HttpError(409, 'Individual issue tracking must be enabled before posting Stock Out for this product.');
  }
  const [[location]] = await connection.execute(
~~~~

**With this:**

~~~~javascript
    throw new HttpError(400, 'The product unit is not supported for this movement.');
  }
  const issuedUnits = kind === 'out' && product.remnant_tracking_enabled ? -line.delta : 0;
  if (issuedUnits > remainingTrackedUnits) {
    throw new HttpError(400, 'Post at most 10,000 individually tracked units per movement.');
  }
  const [[location]] = await connection.execute(
~~~~

**Replace this:**

~~~~javascript
    throw new HttpError(409, 'The recorded balance is outside the supported quantity range.');
  }
  if (line.expectedQuantity != null && before !== line.expectedQuantity) {
    throw new HttpError(409, 'Stock has changed since review. Refresh the balance and review the transaction again.');
  }
  const versionBefore = BigInt(balance.version).toString();
  const versionAfter = (BigInt(versionBefore) + 1n).toString();
  const hasMovementBefore = Boolean(balance.has_movement);
~~~~

**With this:**

~~~~javascript
    throw new HttpError(409, 'The recorded balance is outside the supported quantity range.');
  }
  const versionBefore = BigInt(balance.version).toString();
  if ((line.expectedQuantity != null && before !== line.expectedQuantity) ||
      (line.expectedVersion != null && versionBefore !== line.expectedVersion)) {
    throw new HttpError(409, 'Stock has changed since review. Refresh the balance and review the transaction again.');
  }
  const versionAfter = (BigInt(versionBefore) + 1n).toString();
  const hasMovementBefore = Boolean(balance.has_movement);
~~~~

**Replace this:**

~~~~javascript
  }
  if (after > maxBalance) throw new HttpError(409, 'Maximum balance exceeded for ' + product.sku + ' at ' + location.name + '.');
  await connection.execute(
    'INSERT INTO stock_movement_lines (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after) ' +
    'VALUES (?,?,?,?,?,?)', [movementId, ...key, line.delta, before, after],
  );
  await connection.execute(
    'UPDATE stock_balances SET quantity=?,has_movement=TRUE,version=version+1 WHERE product_id=? AND location_id=?',
~~~~

**With this:**

~~~~javascript
  }
  if (after > maxBalance) throw new HttpError(409, 'Maximum balance exceeded for ' + product.sku + ' at ' + location.name + '.');
  const [movementLine] = await connection.execute(
    'INSERT INTO stock_movement_lines (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after) ' +
    'VALUES (?,?,?,?,?,?)', [movementId, ...key, line.delta, before, after],
  );
  if (issuedUnits) await recordIssueUnits(connection, movementLine.insertId, issuedUnits, line.productId, product);
  await connection.execute(
    'UPDATE stock_balances SET quantity=?,has_movement=TRUE,version=version+1 WHERE product_id=? AND location_id=?',
~~~~

**Replace this:**

~~~~javascript
  return { productId: line.productId, sku: product.sku, locationId: line.locationId, unitCost: product.unit_cost ?? null,
    location: location.name, quantityDelta: line.delta, stockBefore: before, stockAfter: after,
    hasMovementBefore, balanceVersionBefore: versionBefore, balanceVersionAfter: versionAfter };
}

~~~~

**With this:**

~~~~javascript
  return { productId: line.productId, sku: product.sku, locationId: line.locationId, unitCost: product.unit_cost ?? null,
    location: location.name, quantityDelta: line.delta, stockBefore: before, stockAfter: after,
    hasMovementBefore, balanceVersionBefore: versionBefore, balanceVersionAfter: versionAfter, issuedUnits };
}

~~~~

**Replace this:**

~~~~javascript
  );
  const lines = [];
  for (const line of linesToApply) lines.push(await applyLine(connection, result.insertId, line, input.kind, interactive));
  await connection.execute(
    'INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at) ' +
~~~~

**With this:**

~~~~javascript
  );
  const lines = [];
  let remainingTrackedUnits = maxTrackedUnitsPerMovement;
  for (const line of linesToApply) {
    const posted = await applyLine(connection, result.insertId, line, input.kind, remainingTrackedUnits);
    lines.push(posted);
    remainingTrackedUnits -= posted.issuedUnits;
  }
  await connection.execute(
    'INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at) ' +
~~~~

## File: `backend/src/unified-inventory.js`

**Replace this:**

~~~~javascript
  )
  SELECT summary.*, (SELECT COUNT(*) FROM matches) AS total, paged.*,
    (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',l.id,'name',l.name,'quantity',b.quantity))
      FROM stock_balances b JOIN locations l ON l.id=b.location_id
      WHERE b.product_id=paged.id AND b.has_movement=TRUE AND (l.active=TRUE OR ? IS NOT NULL)) AS stock_locations
  FROM summary LEFT JOIN paged ON TRUE ORDER BY ${sort}`,
  [search, search, search, category, category, active, active, product, product, stockStatus, stockStatus,
~~~~

**With this:**

~~~~javascript
  )
  SELECT summary.*, (SELECT COUNT(*) FROM matches) AS total, paged.*,
    (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',l.id,'name',l.name,'quantity',b.quantity,'version',CAST(b.version AS CHAR)))
      FROM stock_balances b JOIN locations l ON l.id=b.location_id
      WHERE b.product_id=paged.id AND ((l.active=TRUE AND b.has_movement=TRUE) OR ? IS NOT NULL)) AS stock_locations
  FROM summary LEFT JOIN paged ON TRUE ORDER BY ${sort}`,
  [search, search, search, category, category, active, active, product, product, stockStatus, stockStatus,
~~~~

## File: `backend/src/inventory-read.js`

**Replace this:**

~~~~javascript
    const productId = req.query.productId ? integer(req.query.productId, 'Product', { max: 4294967295 }) : null;
    const kind = req.query.kind ?? null;
    if (kind !== null && kind !== 'in') throw new HttpError(400, 'Select a supported movement filter.');
    const [result] = await db.execute(`SELECT m.id,m.kind,COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,
      m.reason,m.remarks,m.effective_at,m.created_at,m.reversal_of,u.username,r.id AS reversed_by
~~~~

**With this:**

~~~~javascript
    const productId = req.query.productId ? integer(req.query.productId, 'Product', { max: 4294967295 }) : null;
    const kind = req.query.kind ?? null;
    if (kind !== null && !['in', 'out'].includes(kind)) throw new HttpError(400, 'Select a supported movement filter.');
    const [result] = await db.execute(`SELECT m.id,m.kind,COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,
      m.reason,m.remarks,m.effective_at,m.created_at,m.reversal_of,u.username,r.id AS reversed_by
~~~~

## File: `frontend/src/ProductTransactions.jsx`

**Replace this:**

~~~~jsx
      const row = products[0];
      if (!row) return <p className="empty">Product unavailable.</p>;
      const byLocation = new Map(row.locations.map(location => [String(location.id), Number(location.quantity)]));
      const listed = locations.filter(location => location.active || byLocation.has(String(location.id)));
      return <>
~~~~

**With this:**

~~~~jsx
      const row = products[0];
      if (!row) return <p className="empty">Product unavailable.</p>;
      const byLocation = new Map(row.locations.map(location => [String(location.id), location]));
      const listed = locations.filter(location => location.active || byLocation.has(String(location.id)));
      return <>
~~~~

**Replace this:**

~~~~jsx
        </dl>
        <div className="actions spaced">{Object.entries(actions).map(([kind, title]) =>
          <button key={kind} type="button" disabled={!row.active || !activeLocations.length || (kind === 'out' && product.remnant_tracking_enabled)}
            onClick={() => setEditor({ kind, byLocation, defaultId: row.default_location_id })}>{title}</button>)}</div>
        {!!product.remnant_tracking_enabled && <p className="muted">Stock Out for this product requires individual issue tracking.</p>}
        <Table label="Storage location quantities" columns={['Storage Location', 'Recorded Quantity']}
          rows={listed.map(location => ({ key: location.id,
            cells: [location.name + (location.active ? '' : ' (inactive)'), number(byLocation.get(String(location.id)) ?? 0)] }))} />
      </>;
    }}</Data>
~~~~

**With this:**

~~~~jsx
        </dl>
        <div className="actions spaced">{Object.entries(actions).map(([kind, title]) =>
          <button key={kind} type="button" disabled={!row.active || !activeLocations.length}
            onClick={() => setEditor({ kind, byLocation, defaultId: row.default_location_id })}>{title}</button>)}</div>
        <Table label="Storage location quantities" columns={['Storage Location', 'Recorded Quantity']}
          rows={listed.map(location => ({ key: location.id,
            cells: [location.name + (location.active ? '' : ' (inactive)'), number(byLocation.get(String(location.id))?.quantity ?? 0)] }))} />
      </>;
    }}</Data>
~~~~

**Replace this:**

~~~~jsx
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const source = byLocation.get(locationId) ?? 0;
  const destination = byLocation.get(destinationId) ?? 0;
  const adjustment = kind === 'adjustment';
  const transfer = kind === 'transfer';
~~~~

**With this:**

~~~~jsx
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const source = Number(byLocation.get(locationId)?.quantity ?? 0);
  const destination = Number(byLocation.get(destinationId)?.quantity ?? 0);
  const adjustment = kind === 'adjustment';
  const transfer = kind === 'transfer';
~~~~

**Replace this:**

~~~~jsx
    if (source + delta > maxBalance || (transfer && destination + amount > maxBalance)) return setError('The resulting quantity exceeds the supported balance.');
    const body = { kind, locationId, reason: fields.reason, remarks: fields.remarks, expectedQuantity: source,
      ...(adjustment ? { delta, adjustmentReason: fields.adjustmentReason } : { quantity: amount }),
      ...(transfer && { destinationId, expectedDestination: destination }) };
    const signature = JSON.stringify(body);
    if (previous.current?.signature !== signature) previous.current = { signature, id: crypto.randomUUID() };
~~~~

**With this:**

~~~~jsx
    if (source + delta > maxBalance || (transfer && destination + amount > maxBalance)) return setError('The resulting quantity exceeds the supported balance.');
    const body = { kind, locationId, reason: fields.reason, remarks: fields.remarks, expectedQuantity: source,
      expectedVersion: byLocation.get(locationId)?.version ?? '0',
      ...(adjustment ? { ...(mode === 'count' ? { countedQuantity: amount } : { delta }), adjustmentReason: fields.adjustmentReason } : { quantity: amount }),
      ...(transfer && { destinationId, expectedDestination: destination, expectedDestinationVersion: byLocation.get(destinationId)?.version ?? '0' }) };
    const signature = JSON.stringify(body);
    if (previous.current?.signature !== signature) previous.current = { signature, id: crypto.randomUUID() };
~~~~

## File: `frontend/src/App.jsx`

**Replace this:**

~~~~jsx
}

function Login({ onLogin }) {
  const [error, setError] = useState('');
~~~~

**With this:**

~~~~jsx
}

function StockOut({ admin }) {
  const [historyRevision, setHistoryRevision] = useState(0);
  return <>
    {admin ? <Posting kind="out" onPosted={() => setHistoryRevision(value => value + 1)} />
      : <Page title="Stock Out" detail="Only administrators can post stock." />}
    <StockInHistory kind="out" key={historyRevision} />
  </>;
}

function Login({ onLogin }) {
  const [error, setError] = useState('');
~~~~

**Replace this:**

~~~~jsx
      <Route path="/opening-stock" element={restricted(<LegacyOpening />)} />
      <Route path="/stock-in" element={<StockIn admin={admin} />} />
      <Route path="/stock-out" element={admin ? <Posting kind="out" /> : <Page title="Stock Out" detail="Only administrators can post stock." />} />
      <Route path="/returns" element={<PendingWorkflow title="Material Returns" action="New Material Return"
        detail="Unused material returns to full stock. Reusable offcuts go to remnant inventory. Unusable returns require a disposal reason and are recorded against the original Stock Out without a second stock deduction."
~~~~

**With this:**

~~~~jsx
      <Route path="/opening-stock" element={restricted(<LegacyOpening />)} />
      <Route path="/stock-in" element={<StockIn admin={admin} />} />
      <Route path="/stock-out" element={<StockOut admin={admin} />} />
      <Route path="/returns" element={<PendingWorkflow title="Material Returns" action="New Material Return"
        detail="Unused material returns to full stock. Reusable offcuts go to remnant inventory. Unusable returns require a disposal reason and are recorded against the original Stock Out without a second stock deduction."
~~~~

## File: `frontend/src/overview.jsx`

**Replace this:**

~~~~jsx
}

export function StockInHistory() {
  const [page, setPage] = useState(1);
  const state = useData('/movements?kind=in&page=' + page);
  return <section className="panel spaced" aria-labelledby="stock-in-history">
    <h2 id="stock-in-history">Stock In History</h2>
    <Data state={state}>{data => <>
      <Table label="Stock In transactions" empty="No Stock In transactions have been posted."
        columns={['Reference No.', 'Transaction Date', 'SKU', 'Product Name', 'Quantity Received', 'Unit', 'Storage Location', 'Unit Cost', 'Recorded By', 'Transaction Status']}
        rows={data.movements.flatMap(row => row.lines.map(line => ({ key: line.id, cells: [
          row.reference || '#' + row.id, displayDate(row.effective_at), line.sku, line.name,
          number(line.quantity_delta), line.stock_unit, line.location, line.unit_cost, row.reversed_by ? 'Reversed' : 'Posted',
        ] })))} />
      {(data.hasNext || page > 1) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
~~~~

**With this:**

~~~~jsx
}

export function StockInHistory({ kind = 'in' }) {
  const [page, setPage] = useState(1);
  const state = useData('/movements?kind=' + kind + '&page=' + page);
  const receiving = kind === 'in';
  const title = movementNames[kind];
  return <section className="panel spaced" aria-labelledby={kind + '-history'}>
    <h2 id={kind + '-history'}>{title} History</h2>
    <Data state={state}>{data => <>
      <Table label={title + ' transactions'} empty={'No ' + title + ' transactions have been posted.'}
        columns={['Reference No.', 'Transaction Date', 'SKU', 'Product Name', receiving ? 'Quantity Received' : 'Quantity Issued',
          'Unit', 'Storage Location', ...(receiving ? ['Unit Cost'] : []), 'Recorded By', 'Transaction Status']}
        rows={data.movements.flatMap(row => row.lines.map(line => ({ key: line.id, cells: [
          row.reference || '#' + row.id, displayDate(row.effective_at), line.sku, line.name,
          number(Math.abs(line.quantity_delta)), line.stock_unit, line.location, ...(receiving ? [line.unit_cost] : []), row.reversed_by ? 'Reversed' : 'Posted',
        ] })))} />
      {(data.hasNext || page > 1) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
~~~~

## File: `scripts/test-product-stock-mysql.mjs`

**Replace this:**

~~~~javascript
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
  material_returns: 'INSERT',
  material_return_lines: 'INSERT',
  remnants: 'INSERT',
~~~~

**With this:**

~~~~javascript
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
  material_returns: 'INSERT',
  material_issue_units: 'INSERT (source_movement_line_id,piece_number,specification_json)',
  material_return_lines: 'INSERT',
  remnants: 'INSERT',
~~~~

**Replace this:**

~~~~javascript
      END IF;
    END`);
}

~~~~

**With this:**

~~~~javascript
      END IF;
    END`);
  await root.query(`CREATE TRIGGER product_stock_test_issue_failure BEFORE INSERT ON material_issue_units FOR EACH ROW
    BEGIN
      IF NEW.piece_number=2 AND JSON_UNQUOTE(JSON_EXTRACT(NEW.specification_json,'$.sku'))='TEST-RECEIPT' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only material issue write failure';
      END IF;
    END`);
}

~~~~

## File: `backend/test/product-stock.mysql.test.js`

**Replace this:**

~~~~javascript
    const endpoint = '/products/' + created.id + '/movements';
    const transfer = { kind: 'transfer', locationId: location.insertId, destinationId: extra.insertId, quantity: 3,
      expectedQuantity: 7, expectedDestination: 2, reason: 'Move to second rack', remarks: 'Ledger fixture', requestId: randomUUID() };
    assert.equal((await send(endpoint, transfer, staff)).status, 403);
    assert.equal((await send(endpoint, { ...transfer, destinationId: inactive.insertId })).status, 400);
~~~~

**With this:**

~~~~javascript
    const endpoint = '/products/' + created.id + '/movements';
    const transfer = { kind: 'transfer', locationId: location.insertId, destinationId: extra.insertId, quantity: 3,
      expectedQuantity: 7, expectedVersion: '1', expectedDestination: 2, expectedDestinationVersion: '0',
      reason: 'Move to second rack', remarks: 'Ledger fixture', requestId: randomUUID() };
    assert.equal((await send(endpoint, transfer, staff)).status, 403);
    assert.equal((await send(endpoint, { ...transfer, destinationId: inactive.insertId })).status, 400);
~~~~

**Replace this:**

~~~~javascript

    await db.execute('UPDATE stock_balances SET quantity=? WHERE product_id=? AND location_id=?', [4294967295, created.id, extra.insertId]);
    const failure = await send(endpoint, { ...transfer, quantity: 1, expectedQuantity: 4, expectedDestination: 4294967295, requestId: randomUUID() });
    assert.equal(failure.status, 409);
    const [[source]] = await db.execute('SELECT quantity FROM stock_balances WHERE product_id=? AND location_id=?', [created.id, location.insertId]);
~~~~

**With this:**

~~~~javascript

    await db.execute('UPDATE stock_balances SET quantity=? WHERE product_id=? AND location_id=?', [4294967295, created.id, extra.insertId]);
    const failure = await send(endpoint, { ...transfer, quantity: 1, expectedQuantity: 4, expectedVersion: '2',
      expectedDestination: 4294967295, expectedDestinationVersion: '1', requestId: randomUUID() });
    assert.equal(failure.status, 409);
    const [[source]] = await db.execute('SELECT quantity FROM stock_balances WHERE product_id=? AND location_id=?', [created.id, location.insertId]);
~~~~

**Replace this:**

~~~~javascript
    await db.execute('UPDATE stock_balances SET quantity=5 WHERE product_id=? AND location_id=?', [created.id, extra.insertId]);

    const adjust = { kind: 'adjustment', locationId: location.insertId, expectedQuantity: 4, delta: -3,
      adjustmentReason: 'Damaged stock', reason: 'Physical inspection', requestId: randomUUID() };
    const concurrent = await Promise.all([send(endpoint, adjust), send(endpoint, { ...adjust, requestId: randomUUID() })]);
    assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
    assert.equal((await send(endpoint, { ...adjust, delta: 1, requestId: randomUUID() })).status, 400);
    const outgoing = await send('/movements', { kind: 'out', requestId: randomUUID(), reason: 'Use in production',
      lines: [{ productId: created.id, locationId: location.insertId, quantity: 1 }, { productId: piecesId, locationId: location.insertId, quantity: 1 }] });
~~~~

**With this:**

~~~~javascript
    await db.execute('UPDATE stock_balances SET quantity=5 WHERE product_id=? AND location_id=?', [created.id, extra.insertId]);

    const adjust = { kind: 'adjustment', locationId: location.insertId, expectedQuantity: 4, expectedVersion: '2', countedQuantity: 1,
      adjustmentReason: 'Damaged stock', reason: 'Physical inspection', requestId: randomUUID() };
    for (const kind of ['in', 'out']) assert.equal((await send(endpoint, { kind, locationId: location.insertId,
      quantity: 1, reason: 'Version-change fixture', requestId: randomUUID() })).status, 201);
    assert.equal((await send(endpoint, adjust)).status, 409);
    assert.equal((await send(endpoint, { ...adjust, countedQuantity: 4, expectedVersion: '4' })).status, 400);
    const current = { ...adjust, expectedVersion: '4' };
    const concurrent = await Promise.all([send(endpoint, current), send(endpoint, { ...current, requestId: randomUUID() })]);
    assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
    assert.equal((await send(endpoint, { ...current, countedQuantity: 5, requestId: randomUUID() })).status, 400);
    const outgoing = await send('/movements', { kind: 'out', requestId: randomUUID(), reason: 'Use in production',
      lines: [{ productId: created.id, locationId: location.insertId, quantity: 1 }, { productId: piecesId, locationId: location.insertId, quantity: 1 }] });
~~~~

**Replace this:**

~~~~javascript
    const reference = (await incoming.json()).reference;
    assert.equal((await get('/movements?kind=in')).movements.find(row => row.reference === reference).lines.length, 2);
    await db.execute('UPDATE products SET remnant_tracking_enabled=TRUE WHERE id=?', [created.id]);
    const trackedIssue = await send(endpoint, { kind: 'out', requestId: randomUUID(), locationId: location.insertId,
      expectedQuantity: 2, quantity: 1, reason: 'Tracked issue' });
    assert.equal(trackedIssue.status, 409);
    const [reconciled] = await db.execute(`SELECT b.product_id,b.location_id,b.quantity,
      SUM(x.quantity_delta) AS movement_net FROM stock_balances b JOIN stock_movement_lines x
      ON x.product_id=b.product_id AND x.location_id=b.location_id AND x.movement_id>?
      GROUP BY b.product_id,b.location_id,b.quantity ORDER BY b.product_id,b.location_id`, [checkpoint.movement]);
    assert.deepEqual(reconciled.map(row => [row.quantity, Number(row.movement_net)]), [[2, -5], [5, 3], [6, 3]]);
    assert.equal(overview.totalValue, '891.0000');
    assert.equal(overview.categories[0].value, overview.totalValue);
~~~~

**With this:**

~~~~javascript
    const reference = (await incoming.json()).reference;
    assert.equal((await get('/movements?kind=in')).movements.find(row => row.reference === reference).lines.length, 2);
    await db.execute("UPDATE products SET remnant_tracking_enabled=TRUE, material_grade='A36',length_mm=100,width_mm=50,thickness_mm=2 WHERE id=?", [created.id]);
    const tracked = { kind: 'out', requestId: randomUUID(), locationId: location.insertId, expectedQuantity: 2, quantity: 1, reason: 'Tracked issue' };
    const beforeTracked = await ledgerCounts();
    assert.equal((await send(endpoint, { ...tracked, requestId: randomUUID(), quantity: 2 })).status, 500);
    assert.deepEqual(await ledgerCounts(), beforeTracked);
    const trackedIssue = await send(endpoint, tracked);
    assert.equal(trackedIssue.status, 201);
    const postedIssue = await trackedIssue.json();
    assert.equal((await send(endpoint, tracked)).status, 200);
    const [units] = await db.query(`SELECT x.specification_json,x.piece_number,x.unit_status,l.movement_id
      FROM material_issue_units x JOIN stock_movement_lines l ON l.id=x.source_movement_line_id`);
    assert.equal(units.length, 1);
    assert.equal(String(units[0].movement_id), postedIssue.id);
    assert.equal(units[0].unit_status, 'issued');
    assert.equal(units[0].piece_number, 1);
    assert.equal(units[0].specification_json.material_grade, 'A36');
    assert.equal(units[0].specification_json.length_mm, '100.000');
    assert.ok((await get('/movements?kind=out')).movements.some(row => row.id === postedIssue.id));
    const [reconciled] = await db.execute(`SELECT b.product_id,b.location_id,b.quantity,
      SUM(x.quantity_delta) AS movement_net FROM stock_balances b JOIN stock_movement_lines x
      ON x.product_id=b.product_id AND x.location_id=b.location_id AND x.movement_id>?
      GROUP BY b.product_id,b.location_id,b.quantity ORDER BY b.product_id,b.location_id`, [checkpoint.movement]);
    assert.deepEqual(reconciled.map(row => [row.quantity, Number(row.movement_net)]), [[1, -6], [5, 3], [6, 3]]);
    const [newRack] = await db.query("INSERT INTO locations (name) VALUES ('Third Rack')");
    const fresh = await send(endpoint, { ...transfer, locationId: extra.insertId, destinationId: newRack.insertId,
      quantity: 1, expectedQuantity: 5, expectedVersion: '1', expectedDestination: 0, expectedDestinationVersion: '0',
      requestId: randomUUID() });
    assert.equal(fresh.status, 201);
    assert.equal((await get('/inventory?productId=' + created.id)).products[0].locations.find(row => row.id === newRack.insertId).quantity, 1);
    assert.equal(overview.totalValue, '891.0000');
    assert.equal(overview.categories[0].value, overview.totalValue);
~~~~

## File: `frontend/test/product-transactions.spec.js`

**Replace this:**

~~~~javascript
  const item = { id: 12, sku: 'TEST-12', name: 'Test part', active: 1, stock_unit: 'pieces', category_id: 1, default_location_id: 2 };
  let counts = [7, 2];
  let writes = 0;
  await page.route('**/api/**', async route => {
~~~~

**With this:**

~~~~javascript
  const item = { id: 12, sku: 'TEST-12', name: 'Test part', active: 1, stock_unit: 'pieces', category_id: 1, default_location_id: 2 };
  let counts = [7, 2];
  let versions = ['3', '1'];
  let writes = 0;
  await page.route('**/api/**', async route => {
~~~~

**Replace this:**

~~~~javascript
    if (pathname === '/api/products/12' && req.method() === 'GET') return route.fulfill({ json: item });
    if (pathname === '/api/inventory') return route.fulfill({ json: { products: [{ ...item, stock_status: 'in_stock',
      available_quantity: 9, locations: locations.map((row, index) => ({ ...row, quantity: counts[index] })) }] } });
    if (pathname === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    if (pathname === '/api/products/12/movements') {
      writes++;
      expect(req.postDataJSON()).toMatchObject({ kind: 'transfer', locationId: '2', destinationId: '3',
        quantity: 3, expectedQuantity: 7, expectedDestination: 2, reason: 'Organize bin' });
      counts = [4, 5];
      return route.fulfill({ status: 201, json: { id: '42', reference: 'TRF-000042' } });
    }
~~~~

**With this:**

~~~~javascript
    if (pathname === '/api/products/12' && req.method() === 'GET') return route.fulfill({ json: item });
    if (pathname === '/api/inventory') return route.fulfill({ json: { products: [{ ...item, stock_status: 'in_stock',
      available_quantity: counts[0] + counts[1], locations: locations.map((row, index) => ({ ...row, quantity: counts[index], version: versions[index] })) }] } });
    if (pathname === '/api/movements') return route.fulfill({ json: { movements: [], hasNext: false } });
    if (pathname === '/api/products/12/movements') {
      writes++;
      if (req.postDataJSON().kind === 'adjustment') {
        expect(req.postDataJSON()).toMatchObject({ countedQuantity: 6, expectedQuantity: 4, expectedVersion: '4',
          adjustmentReason: 'Physical count surplus' });
        counts = [6, 5];
        versions = ['5', '2'];
        return route.fulfill({ status: 201, json: { id: '43', reference: 'ADJ-000043' } });
      }
      expect(req.postDataJSON()).toMatchObject({ kind: 'transfer', locationId: '2', destinationId: '3',
        quantity: 3, expectedQuantity: 7, expectedDestination: 2, expectedVersion: '3', expectedDestinationVersion: '1', reason: 'Organize bin' });
      counts = [4, 5];
      versions = ['4', '2'];
      return route.fulfill({ status: 201, json: { id: '42', reference: 'TRF-000042' } });
    }
~~~~

**Replace this:**

~~~~javascript
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
  expect(writes).toBe(1);
});
~~~~

**With this:**

~~~~javascript
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
  expect(writes).toBe(1);
  await page.getByRole('button', { name: 'Adjust Stock' }).click();
  await modal.getByRole('button', { name: 'Cancel' }).click();
  expect(writes).toBe(1);
  await expect(page.getByRole('row', { name: 'Rack A 4' })).toBeVisible();
  await page.getByRole('button', { name: 'Adjust Stock' }).click();
  await modal.getByLabel('Adjustment reason').selectOption('Physical count surplus');
  await modal.getByLabel('Actual counted quantity', { exact: true }).fill('6');
  await modal.getByLabel('Reason', { exact: true }).fill('New count');
  await modal.getByRole('button', { name: 'Review transaction' }).click();
  await expect(modal.getByRole('row', { name: 'Rack A 4 6' })).toBeVisible();
  await modal.getByRole('button', { name: 'Post transaction' }).click();
  await expect(modal).toContainText('ADJ-000043');
  await modal.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('row', { name: 'Rack A 6' })).toBeVisible();
  await expect(page.getByLabel('Product name')).toHaveValue('Unsaved metadata');
  expect(writes).toBe(2);
});
~~~~
