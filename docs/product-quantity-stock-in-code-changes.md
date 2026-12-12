# Product Quantity and Stock In source changes

These excerpts compare the workspace immediately before this task with the final files. See the [implementation report](product-quantity-stock-in-report.md) for verification.

## File: `backend/src/catalogue.js`

**Replace this:**

~~~~javascript
import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { field, HttpError, integer, productInput } from './validation.js';

~~~~


**With this:**

~~~~javascript
import { Router } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { maxMovementQuantity, movementInput, movementRequestId, writeMovement } from './movements.js';
import { field, HttpError, integer, productInput } from './validation.js';

~~~~


**Replace this:**

~~~~javascript
}

async function saveProduct(body, id = null) {
  const product = catalogueProductInput(body);
  if (id && typeof body.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
  return transaction(async connection => {
    let existing;
    if (id) {
      [[existing]] = await connection.execute('SELECT sku,name,category_id,default_location_id,stock_unit FROM products WHERE id=? FOR UPDATE', [id]);
      if (!existing) throw new HttpError(404, 'Product was not found.');
      if (body.sku === existing.sku) product.values[0] = existing.sku;
      if (body.name === existing.name) product.values[1] = existing.name;
      if (existing.stock_unit !== product.unit) {
        const [[history]] = await connection.execute('SELECT EXISTS(SELECT 1 FROM stock_movement_lines WHERE product_id=?) AS posted', [id]);
        if (Number(history.posted)) throw new HttpError(409, 'The stock unit is fixed after a stock movement is recorded.');
      }
    }
    for (const [table, selection, previous] of [['categories', product.category, existing?.category_id],
      ['locations', product.location, existing?.default_location_id]]) {
      if (selection === null || selection === previous) continue;
      const [[row]] = await connection.execute('SELECT id FROM ' + table + ' WHERE id=? AND active=TRUE FOR SHARE', [selection]);
      if (!row) throw new HttpError(400, 'Select an active category and, when supplied, an active storage location.');
    }
    if (id) {
      await connection.execute('UPDATE products SET ' + fields.map(key => key + '=?').join(',') + ',active=?,updated_at=UTC_TIMESTAMP() WHERE id=?',
        [...product.values, body.active, id]);
      return id;
    }
    const [result] = await connection.execute('INSERT INTO products (' + fields.join(',') + ') VALUES (' + fields.map(() => '?').join(',') + ')', product.values);
    return result.insertId;
  });
}

~~~~


**With this:**

~~~~javascript
}

async function saveProduct(connection, product, body, id = null) {
  if (id && typeof body.active !== 'boolean') throw new HttpError(400, 'Select a product status.');
  let existing;
  if (id) {
    [[existing]] = await connection.execute('SELECT sku,name,category_id,default_location_id,stock_unit FROM products WHERE id=? FOR UPDATE', [id]);
    if (!existing) throw new HttpError(404, 'Product was not found.');
    if (body.sku === existing.sku) product.values[0] = existing.sku;
    if (body.name === existing.name) product.values[1] = existing.name;
    if (existing.stock_unit !== product.unit) {
      const [[history]] = await connection.execute('SELECT EXISTS(SELECT 1 FROM stock_movement_lines WHERE product_id=?) AS posted', [id]);
      if (Number(history.posted)) throw new HttpError(409, 'The stock unit is fixed after a stock movement is recorded.');
    }
  }
  for (const [table, selection, previous] of [['categories', product.category, existing?.category_id],
    ['locations', product.location, existing?.default_location_id]]) {
    if (selection === null || selection === previous) continue;
    const [[row]] = await connection.execute('SELECT id FROM ' + table + ' WHERE id=? AND active=TRUE FOR SHARE', [selection]);
    if (!row) throw new HttpError(400, 'Select an active category and, when supplied, an active storage location.');
  }
  if (id) {
    await connection.execute('UPDATE products SET ' + fields.map(key => key + '=?').join(',') + ',active=?,updated_at=UTC_TIMESTAMP() WHERE id=?',
      [...product.values, body.active, id]);
    return id;
  }
  const [result] = await connection.execute('INSERT INTO products (' + fields.join(',') + ') VALUES (' + fields.map(() => '?').join(',') + ')', product.values);
  return result.insertId;
}

export function newProductInput({ quantity, requestId, ...body }) {
  const product = catalogueProductInput(body);
  const supplied = quantity === undefined ? 0 : quantity;
  if (typeof supplied === 'string' && !/^\d+$/.test(supplied)) throw new HttpError(400, 'Quantity must be a non-negative whole number.');
  const count = integer(supplied, 'Quantity', { min: 0, max: maxMovementQuantity });
  if (!count) return { product, body, count };
  if (!product.location) throw new HttpError(400, 'Select an active default storage location when Quantity is greater than zero.');
  return { product, body, count, requestId: movementRequestId(requestId === undefined ? randomUUID() : requestId) };
}

async function createProduct(input, actorId) {
  const { product, body, count, requestId } = newProductInput(input);
  if (!count) return { id: await transaction(connection => saveProduct(connection, product, body)) };
  const requestHash = createHash('sha256').update(JSON.stringify(['product-registration', actorId, product.values, count])).digest('hex');
  for (let attempt = 0; ; attempt++) {
    try {
      return await transaction(async connection => {
        const [[actor]] = await connection.execute("SELECT id FROM users WHERE id=? AND active=TRUE AND role='admin' FOR SHARE", [actorId]);
        if (!actor) throw new HttpError(403, 'Administrator access is required.');
        const id = await saveProduct(connection, product, body);
        const movement = movementInput({
          kind: 'in', requestId, reason: 'Product registration',
          lines: [{ productId: id, locationId: product.location, quantity: count }],
        });
        const receipt = await writeMovement(connection, movement, actorId, requestHash);
        return { id, movement: receipt };
      });
    } catch (error) {
      if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code) && attempt < 2) continue;
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const [[existing]] = await db.execute(`SELECT m.id,m.request_hash,m.transaction_code,x.product_id
        FROM stock_movements m JOIN stock_movement_lines x ON x.movement_id=m.id WHERE m.request_id=?`, [requestId]);
      if (!existing) throw error;
      if (existing.request_hash !== requestHash) throw new HttpError(409, 'This request ID belongs to a different posting.');
      return { id: existing.product_id, movement: { id: String(existing.id), reference: existing.transaction_code, replayed: true } };
    }
  }
}

~~~~


**Replace this:**

~~~~javascript
    const params = [...args, ...words];
    const [[products], [[{ total }]]] = await Promise.all([
      db.execute('SELECT p.id,p.sku,p.name,p.active,p.material_form,p.material_grade,p.stock_unit,c.name AS category,l.name AS default_location,p.machinery ' +
        from + match + ' ORDER BY ' + sort + ' LIMIT 25 OFFSET ?', [...params, (page - 1) * 25]),
      db.execute('SELECT COUNT(*) AS total ' + from + match, params),
~~~~


**With this:**

~~~~javascript
    const params = [...args, ...words];
    const [[products], [[{ total }]]] = await Promise.all([
      db.execute('SELECT p.id,p.sku,p.name,p.active,p.material_form,p.material_grade,p.stock_unit,c.name AS category,l.name AS default_location,p.machinery, ' +
        'COALESCE((SELECT SUM(b.quantity) FROM stock_balances b WHERE b.product_id=p.id),0) AS available_quantity ' +
        from + match + ' ORDER BY ' + sort + ' LIMIT 25 OFFSET ?', [...params, (page - 1) * 25]),
      db.execute('SELECT COUNT(*) AS total ' + from + match, params),
~~~~


**Replace this:**

~~~~javascript
    res.json({ ...product, stock });
  });
  router.post('/products', authenticate, admin, async (req, res) => res.status(201).json({ id: await saveProduct(req.body ?? {}) }));
  router.put('/products/:id', authenticate, admin, async (req, res) => {
    await saveProduct(req.body ?? {}, idField(req.params.id, 'Product'));
    res.sendStatus(204);
  });
~~~~


**With this:**

~~~~javascript
    res.json({ ...product, stock });
  });
  router.post('/products', authenticate, admin, async (req, res) => {
    const result = await createProduct(req.body ?? {}, req.user.id);
    res.status(result.movement?.replayed ? 200 : 201).json(result);
  });
  router.put('/products/:id', authenticate, admin, async (req, res) => {
    const body = req.body ?? {};
    const id = idField(req.params.id, 'Product');
    const product = catalogueProductInput(body);
    await transaction(connection => saveProduct(connection, product, body, id));
    res.sendStatus(204);
  });
~~~~


## File: `backend/src/movements.js`

**Replace this:**

~~~~javascript
// quantity_delta is INT while stock_balances.quantity is INT UNSIGNED. Keep
// individual postings within the common positive range supported by both.
const maxQuantity = 2147483647;
const maxBalance = 4294967295;
const kinds = ['opening', 'in', 'out'];
~~~~


**With this:**

~~~~javascript
// quantity_delta is INT while stock_balances.quantity is INT UNSIGNED. Keep
// individual postings within the common positive range supported by both.
export const maxMovementQuantity = 2147483647;
const receiptUnits = ['pieces', 'lengths', 'sheets', 'plates'];
const maxBalance = 4294967295;
const kinds = ['opening', 'in', 'out'];
~~~~


**Replace this:**

~~~~javascript
}

export function movementInput(input) {
  const requestId = field(input.requestId, 'Request ID', 36).toLowerCase();
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)) {
    throw new HttpError(400, 'Request ID must be a version 4 UUID.');
  }
  const kind = input.kind;
  if (!kinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
~~~~


**With this:**

~~~~javascript
}

export function movementRequestId(value) {
  const requestId = field(value, 'Request ID', 36).toLowerCase();
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)) {
    throw new HttpError(400, 'Request ID must be a version 4 UUID.');
  }
  return requestId;
}

export function movementInput(input) {
  const requestId = movementRequestId(input.requestId);
  const kind = input.kind;
  if (!kinds.includes(kind)) throw new HttpError(400, 'Invalid movement type.');
~~~~


**Replace this:**

~~~~javascript
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const quantity = integer(line.quantity, 'Quantity', { min: kind === 'opening' ? 0 : 1, max: maxQuantity });
    const key = productId + ':' + locationId;
    if (keys.has(key)) throw new HttpError(400, 'Combine duplicate product and location lines.');
~~~~


**With this:**

~~~~javascript
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const quantity = integer(line.quantity, 'Quantity', { min: kind === 'opening' ? 0 : 1, max: maxMovementQuantity });
    const key = productId + ':' + locationId;
    if (keys.has(key)) throw new HttpError(400, 'Combine duplicate product and location lines.');
~~~~


**Replace this:**

~~~~javascript
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const delta = integer(line.delta, 'Quantity change', { min: -2147483648, max: maxQuantity });
    if ((kind === 'opening' && delta < 0) || (kind === 'in' && delta <= 0) ||
        (kind === 'out' && delta >= 0) || (['transfer', 'adjustment'].includes(kind) && delta === 0)) {
~~~~


**With this:**

~~~~javascript
    const productId = integer(line.productId, 'Product', { max: 4294967295 });
    const locationId = integer(line.locationId, 'Location', { max: 4294967295 });
    const delta = integer(line.delta, 'Quantity change', { min: -2147483648, max: maxMovementQuantity });
    if ((kind === 'opening' && delta < 0) || (kind === 'in' && delta <= 0) ||
        (kind === 'out' && delta >= 0) || (['transfer', 'adjustment'].includes(kind) && delta === 0)) {
~~~~


**Replace this:**

~~~~javascript
  const key = [line.productId, line.locationId];
  const [[product]] = await connection.execute(
    'SELECT sku,stock_unit,active FROM products WHERE id=? FOR SHARE', [line.productId],
  );
  if (!product) throw new HttpError(400, 'The selected product does not exist.');
  if (!product.active) throw new HttpError(400, 'The selected product is inactive.');
  if (product.stock_unit !== 'pieces') throw new HttpError(400, 'Only products measured in pieces can be posted.');
  const [[location]] = await connection.execute(
    'SELECT id,name,active FROM locations WHERE id=? FOR SHARE', [line.locationId],
~~~~


**With this:**

~~~~javascript
  const key = [line.productId, line.locationId];
  const [[product]] = await connection.execute(
    'SELECT sku,stock_unit,active,unit_cost FROM products WHERE id=? FOR SHARE', [line.productId],
  );
  if (!product) throw new HttpError(400, 'The selected product does not exist.');
  if (!product.active) throw new HttpError(400, 'The selected product is inactive.');
  if (!(kind === 'in' ? receiptUnits.includes(product.stock_unit) : product.stock_unit === 'pieces')) {
    throw new HttpError(400, 'The product unit is not supported for this movement.');
  }
  const [[location]] = await connection.execute(
    'SELECT id,name,active FROM locations WHERE id=? FOR SHARE', [line.locationId],
~~~~


**Replace this:**

~~~~javascript
  await connection.execute(
    'INSERT INTO stock_balances (product_id,location_id) VALUES (?,?) ' +
    'ON DUPLICATE KEY UPDATE product_id=stock_balances.product_id', key,
  );
  const [[balance]] = await connection.execute(
~~~~


**With this:**

~~~~javascript
  await connection.execute(
    'INSERT INTO stock_balances (product_id,location_id) VALUES (?,?) ' +
    'ON DUPLICATE KEY UPDATE quantity=stock_balances.quantity', key,
  );
  const [[balance]] = await connection.execute(
~~~~


**Replace this:**

~~~~javascript
    [after, ...key],
  );
  return { productId: line.productId, sku: product.sku, locationId: line.locationId,
    location: location.name, quantityDelta: line.delta, stockBefore: before, stockAfter: after,
    hasMovementBefore, balanceVersionBefore: versionBefore, balanceVersionAfter: versionAfter };
~~~~


**With this:**

~~~~javascript
    [after, ...key],
  );
  return { productId: line.productId, sku: product.sku, locationId: line.locationId, unitCost: product.unit_cost ?? null,
    location: location.name, quantityDelta: line.delta, stockBefore: before, stockAfter: after,
    hasMovementBefore, balanceVersionBefore: versionBefore, balanceVersionAfter: versionAfter };
~~~~


**Replace this:**

~~~~javascript
  const transactionCode = await allocateReference(connection, input.kind);
  const [result] = await connection.execute(
    'INSERT INTO stock_movements (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at,created_at) ' +
    'VALUES (?,?,?,?,?,?,?,COALESCE(?,UTC_TIMESTAMP()),UTC_TIMESTAMP())',
    [input.kind, input.requestId.toLowerCase(), requestHash, transactionCode, actorId, reference, reason,
      effectiveDate && effectiveDate + ' 00:00:00'],
~~~~


**With this:**

~~~~javascript
  const transactionCode = await allocateReference(connection, input.kind);
  const [result] = await connection.execute(
    'INSERT INTO stock_movements (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at) ' +
    'VALUES (?,?,?,?,?,?,?,COALESCE(?,UTC_TIMESTAMP()))',
    [input.kind, input.requestId.toLowerCase(), requestHash, transactionCode, actorId, reference, reason,
      effectiveDate && effectiveDate + ' 00:00:00'],
~~~~


## File: `backend/src/inventory-read.js`

**Replace this:**

~~~~javascript
import { authenticate } from './auth.js';
import { db } from './db.js';
import { integer } from './validation.js';
import { readUnifiedInventory } from './unified-inventory.js';

~~~~


**With this:**

~~~~javascript
import { authenticate } from './auth.js';
import { db } from './db.js';
import { HttpError, integer } from './validation.js';
import { readUnifiedInventory } from './unified-inventory.js';

~~~~


**Replace this:**

~~~~javascript
  router.get('/movements', authenticate, async (req, res) => {
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const [result] = await db.execute(`SELECT m.id,m.kind,COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,
      m.reason,m.effective_at,m.created_at,m.reversal_of,u.username,r.id AS reversed_by
      FROM stock_movements m JOIN users u ON u.id=m.user_id LEFT JOIN stock_movements r ON r.reversal_of=m.id
      ORDER BY m.id DESC LIMIT 26 OFFSET ?`, [(page - 1) * 25]);
    const movements = result.slice(0, 25);
    const items = new Map(movements.map(movement => [movement.id, []]));
    if (movements.length) {
      const ids = movements.map(movement => movement.id);
      const [lines] = await db.execute(`SELECT x.movement_id,p.sku,l.name AS location,x.quantity_delta,x.stock_before,x.stock_after
        FROM stock_movement_lines x JOIN products p ON p.id=x.product_id JOIN locations l ON l.id=x.location_id
        WHERE x.movement_id IN (${ids.map(() => '?').join(',')}) ORDER BY x.product_id,x.location_id`, ids);
      for (const line of lines) items.get(line.movement_id).push(line);
    }
    res.json({ movements: movements.map(movement => ({ ...movement, lines: items.get(movement.id) })), hasNext: result.length > 25 });
~~~~


**With this:**

~~~~javascript
  router.get('/movements', authenticate, async (req, res) => {
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const kind = req.query.kind ?? null;
    if (kind !== null && kind !== 'in') throw new HttpError(400, 'Select a supported movement filter.');
    const [result] = await db.execute(`SELECT m.id,m.kind,COALESCE(m.transaction_code,NULLIF(m.reference,'')) AS reference,
      m.reason,m.effective_at,m.created_at,m.reversal_of,u.username,r.id AS reversed_by
      FROM stock_movements m JOIN users u ON u.id=m.user_id LEFT JOIN stock_movements r ON r.reversal_of=m.id
      WHERE (? IS NULL OR m.kind=?) ORDER BY m.id DESC LIMIT 26 OFFSET ?`, [kind, kind, (page - 1) * 25]);
    const movements = result.slice(0, 25);
    const items = new Map(movements.map(movement => [movement.id, []]));
    if (movements.length) {
      const ids = movements.map(movement => movement.id);
      const [lines] = await db.execute(`SELECT x.id,x.movement_id,x.product_id,x.location_id,p.sku,p.name,p.stock_unit,
        l.name AS location,x.quantity_delta,x.stock_before,x.stock_after
        FROM stock_movement_lines x JOIN products p ON p.id=x.product_id JOIN locations l ON l.id=x.location_id
        WHERE x.movement_id IN (${ids.map(() => '?').join(',')}) ORDER BY x.product_id,x.location_id`, ids);
      const costs = new Map();
      if (kind === 'in') {
        const [audit] = await db.execute(`SELECT entity_id,after_json FROM audit_events
          WHERE entity_type='stock_movement' AND action='stock_movement.posted'
          AND entity_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids.map(String));
        for (const event of audit) {
          if (!Array.isArray(event.after_json?.lines)) continue;
          for (const snapshot of event.after_json.lines) {
            if (!snapshot) continue;
            const key = event.entity_id + ':' + snapshot.productId + ':' + snapshot.locationId;
            if (!costs.has(key)) costs.set(key, snapshot.unitCost ?? null);
          }
        }
      }
      for (const line of lines) items.get(line.movement_id).push({
        ...line, ...(kind === 'in' && { unit_cost: costs.get(line.movement_id + ':' + line.product_id + ':' + line.location_id) ?? null }),
      });
    }
    res.json({ movements: movements.map(movement => ({ ...movement, lines: items.get(movement.id) })), hasNext: result.length > 25 });
~~~~


## File: `frontend/src/catalogue.jsx`

**Replace this:**

~~~~jsx
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, ProductLink, Table, recordChange, reportFieldError, useConfirmation } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';

~~~~


**With this:**

~~~~jsx
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useData } from './api.js';
import { Badge, Data, Notice, Page, Pager, ProductLink, Table, number, recordChange, reportFieldError, useConfirmation } from './ui.jsx';
import { MaterialPreview } from './MaterialPreview.jsx';

~~~~


**Replace this:**

~~~~jsx
      <Notice error={lookups.error} />
      <Data state={state}>{data => <>
        <Table columns={['SKU','Product','Category', ...(consolidated ? ['Default storage location','Material form','Unit'] : ['Machinery']), 'Status']} label="Products"
          rows={data.products.map(row => ({ key: row.id, cells: [
            <ProductLink id={row.id} back={location.pathname + location.search}>{row.sku}</ProductLink>,
            row.name, row.category, ...(consolidated ? [row.default_location, labelFor(row.material_form), labelFor(row.stock_unit)] : [row.machinery || null]),
            <Badge>{row.active ? 'Active' : consolidated ? 'Inactive' : 'Archived'}</Badge>,
          ] }))} />
~~~~


**With this:**

~~~~jsx
      <Notice error={lookups.error} />
      <Data state={state}>{data => <>
        <Table columns={['SKU','Product','Category', ...(consolidated ? ['Default storage location','Material form','Unit'] : ['Machinery']),
          ...(search ? ['Available Quantity'] : []), 'Status']} label="Products"
          rows={data.products.map(row => ({ key: row.id, cells: [
            <ProductLink id={row.id} back={location.pathname + location.search}>{row.sku}</ProductLink>,
            row.name, row.category, ...(consolidated ? [row.default_location, labelFor(row.material_form), labelFor(row.stock_unit)] : [row.machinery || null]),
            ...(search ? [number(BigInt(row.available_quantity ?? 0))] : []),
            <Badge>{row.active ? 'Active' : consolidated ? 'Inactive' : 'Archived'}</Badge>,
          ] }))} />
~~~~


**Replace this:**

~~~~jsx
      </div>
      <section className="panel spaced"><h2>Stock by location</h2>
        <Table label="Product stock by location" columns={['Location',labelFor(item.stock_unit || 'pieces')]} rows={item.stock.map(row => ({ key: row.id ?? row.location, cells: [row.location, row.quantity] }))} />
      </section>
~~~~


**With this:**

~~~~jsx
      </div>
      <section className="panel spaced"><h2>Stock by location</h2>
        <p>Available Quantity <strong>{number(item.stock.reduce((total, row) => total + BigInt(row.quantity), 0n))}</strong></p>
        <Table label="Product stock by location" columns={['Location',labelFor(item.stock_unit || 'pieces')]} rows={item.stock.map(row => ({ key: row.id ?? row.location, cells: [row.location, row.quantity] }))} />
      </section>
~~~~


**Replace this:**

~~~~jsx
  const navigate = useNavigate();
  const confirmation = useConfirmation();
  function review(event) {
    event.preventDefault();
~~~~


**With this:**

~~~~jsx
  const navigate = useNavigate();
  const confirmation = useConfirmation();
  const receiptRequest = useRef(null);
  function review(event) {
    event.preventDefault();
~~~~


**Replace this:**

~~~~jsx
    const invalid = productFieldError(body, dimensionFields);
    if (invalid) return reportFieldError(event.currentTarget, ...invalid);
    confirmation.review({
      ...(item ? recordChange('Product', Boolean(item.active), body.active) : {
        title: 'Add Product', confirmLabel: 'Add Product', message: 'Are you sure you want to add this product to the Product Master?',
      }),
      children: <p>{body.sku} · {body.name}</p>,
    }, async () => {
      const result = await api('/products' + (item ? '/' + item.id : ''), { method: item ? 'PUT' : 'POST', body });
      navigate(base + '/' + (item?.id || result.id), { state: { back, message: item ? 'Product changes saved.' : 'Product added.' } });
    });
  }
~~~~


**With this:**

~~~~jsx
    const invalid = productFieldError(body, dimensionFields);
    if (invalid) return reportFieldError(event.currentTarget, ...invalid);
    const quantity = item ? 0 : Number(body.quantity);
    const location = availableLocations.find(row => String(row.id) === body.locationId);
    if (!item && !/^\d+$/.test(body.quantity)) return reportFieldError(event.currentTarget, 'quantity', 'Quantity must be a non-negative whole number.');
    if (quantity > 0 && !location) return reportFieldError(event.currentTarget, 'locationId', 'Select an active default storage location when Quantity is greater than zero.');
    if (quantity > 0) {
      const signature = JSON.stringify(body);
      if (receiptRequest.current?.signature !== signature) receiptRequest.current = { signature, id: crypto.randomUUID() };
      body.requestId = receiptRequest.current.id;
    }
    confirmation.review({
      ...(item ? recordChange('Product', Boolean(item.active), body.active) : {
        title: 'Add Product', confirmLabel: 'Add Product', message: 'Are you sure you want to add this product to the Product Master?',
      }),
      children: <><p>{body.sku} · {body.name}</p>
        {quantity > 0 && <p>Stock In · {number(quantity)} {body.stockUnit} · {location.name}</p>}
      </>,
    }, async () => {
      const result = await api('/products' + (item ? '/' + item.id : ''), { method: item ? 'PUT' : 'POST', body });
      const message = item ? 'Product changes saved.' : result.movement ? 'Product added. Stock In ' + result.movement.reference + ' recorded.' : 'Product added.';
      navigate(base + '/' + (item?.id || result.id), { state: { back, message } });
    });
  }
~~~~


**Replace this:**

~~~~jsx
          <option value="">Select unit</option>{catalogue.units.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
        </select></label>
        <label className="catalogue-checkbox full"><input type="checkbox" checked={tracking}
          disabled={!form || form === 'other'} onChange={event => setTracking(event.target.checked)} />Remnant tracking supported</label>
~~~~


**With this:**

~~~~jsx
          <option value="">Select unit</option>{catalogue.units.map(unit => <option key={unit} value={unit}>{labelFor(unit)}</option>)}
        </select></label>
        {!item && <label>Quantity<input name="quantity" type="number" required min="0" max="2147483647" step="1" defaultValue="0" /></label>}
        <label className="catalogue-checkbox full"><input type="checkbox" checked={tracking}
          disabled={!form || form === 'other'} onChange={event => setTracking(event.target.checked)} />Remnant tracking supported</label>
~~~~


## File: `frontend/src/Inventory.jsx`

**Replace this:**

~~~~jsx
              product.name, product.category, <StorageLocations product={product} />,
              labelFor(product.material_form), labelFor(product.stock_unit),
              product.available_quantity === null ? '—' : number(BigInt(product.available_quantity)), product.reorder_level,
              <Badge>{statuses[product.stock_status]}</Badge>, <Badge>{product.active ? 'Active' : 'Inactive'}</Badge>,
              <div className="inventory-actions">
~~~~


**With this:**

~~~~jsx
              product.name, product.category, <StorageLocations product={product} />,
              labelFor(product.material_form), labelFor(product.stock_unit),
              number(BigInt(product.available_quantity ?? 0)), product.reorder_level,
              <Badge>{statuses[product.stock_status]}</Badge>, <Badge>{product.active ? 'Active' : 'Inactive'}</Badge>,
              <div className="inventory-actions">
~~~~


## File: `frontend/src/App.jsx`

**Replace this:**

~~~~jsx
import { Data, Notice, useConfirmation } from './ui.jsx';
import { Brand, Workspace } from './Workspace.jsx';
import { Dashboard, History, Reports } from './overview.jsx';
import { Catalogue, Product, ProductEditor } from './catalogue.jsx';
import { Inventory } from './Inventory.jsx';
~~~~


**With this:**

~~~~jsx
import { Data, Notice, useConfirmation } from './ui.jsx';
import { Brand, Workspace } from './Workspace.jsx';
import { Dashboard, History, Reports, StockInHistory } from './overview.jsx';
import { Catalogue, Product, ProductEditor } from './catalogue.jsx';
import { Inventory } from './Inventory.jsx';
~~~~


**Replace this:**

~~~~jsx
  const title = opening ? 'Opening Stock' : 'Stock In';
  const fields = opening ? postingFields.map(field => field[1] === 'date' ? ['Cutover Date', 'date'] : field) : postingFields;
  return <PendingWorkflow title={title} action="Review posting" fields={productId ? [] : fields}>
    {productId && <StockInProduct id={productId} title={title} fields={fields} />}
    {state?.back && <Link className="back" to={state.back}>← Back to Main Inventory</Link>}
~~~~


**With this:**

~~~~jsx
  const title = opening ? 'Opening Stock' : 'Stock In';
  const fields = opening ? postingFields.map(field => field[1] === 'date' ? ['Cutover Date', 'date'] : field) : postingFields;
  return <PendingWorkflow title={title} action="Review posting" fields={productId ? [] : fields}
    detail={opening ? undefined : 'Manual posting is pending. Stock received when saving a new product appears below.'}
    history={!opening && <StockInHistory />}>
    {productId && <StockInProduct id={productId} title={title} fields={fields} />}
    {state?.back && <Link className="back" to={state.back}>← Back to Main Inventory</Link>}
~~~~


## File: `frontend/src/PendingWorkflow.jsx`

**Replace this:**

~~~~jsx
}

export function PendingWorkflow({ title, action, fields = [], children, detail = 'This workflow is awaiting backend integration.' }) {
  return <Page title={title}>
    <section className="panel stack" aria-label={title + ' availability'}>
~~~~


**With this:**

~~~~jsx
}

export function PendingWorkflow({ title, action, fields = [], children, history, detail = 'This workflow is awaiting backend integration.' }) {
  return <Page title={title}>
    <section className="panel stack" aria-label={title + ' availability'}>
~~~~


**Replace this:**

~~~~jsx
      {action && <div className="actions"><button type="button" disabled>{action}</button></div>}
    </section>
  </Page>;
}
~~~~


**With this:**

~~~~jsx
      {action && <div className="actions"><button type="button" disabled>{action}</button></div>}
    </section>
    {history}
  </Page>;
}
~~~~


## File: `frontend/src/overview.jsx`

**Replace this:**

~~~~jsx
            displayDate(row.effective_at), row.username,
            <details><summary>View {row.lines.length} {row.lines.length === 1 ? 'line' : 'lines'}</summary>
              <ul>{row.lines.map(line => <li key={line.sku + ':' + line.location}>{line.sku} · {line.location} · {line.quantity_delta > 0 ? '+' : ''}{line.quantity_delta}
                {line.stock_before != null && <> · Stock Before {number(line.stock_before)} · Stock After {number(line.stock_after)}</>}</li>)}</ul>
              {row.reason && <p>{row.reason}</p>}
~~~~


**With this:**

~~~~jsx
            displayDate(row.effective_at), row.username,
            <details><summary>View {row.lines.length} {row.lines.length === 1 ? 'line' : 'lines'}</summary>
              <ul>{row.lines.map(line => <li key={line.id ?? line.sku + ':' + line.location}>{line.sku}{line.name && ' · ' + line.name} · {line.location} · {line.quantity_delta > 0 ? '+' : ''}{line.quantity_delta}
                {line.stock_unit && ' ' + line.stock_unit}
                {line.stock_before != null && <> · Stock Before {number(line.stock_before)} · Stock After {number(line.stock_after)}</>}</li>)}</ul>
              {row.reason && <p>{row.reason}</p>}
~~~~


**Replace this:**

~~~~jsx
        {(data.hasNext || page > 1) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
      </>}</Data>
      <p className="integration-status">Integration pending for new postings and reversals.</p>
    </div>
  </Page>;
}

const difference = row => BigInt(row.balance) - BigInt(row.ledger_quantity);

~~~~


**With this:**

~~~~jsx
        {(data.hasNext || page > 1) && <Pager page={page} hasNext={data.hasNext} onChange={setPage} />}
      </>}</Data>
      <p className="integration-status">Manual posting and reversals are pending.</p>
    </div>
  </Page>;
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
    </>}</Data>
  </section>;
}

const difference = row => BigInt(row.balance) - BigInt(row.ledger_quantity);

~~~~


## File: `backend/test/catalogue.test.js`

**Replace this:**

~~~~javascript
import test from 'node:test';
import express from 'express';
import { catalogueProductInput, catalogueRouter } from '../src/catalogue.js';
import { db } from '../src/db.js';

~~~~


**With this:**

~~~~javascript
import test from 'node:test';
import express from 'express';
import { catalogueProductInput, catalogueRouter, newProductInput } from '../src/catalogue.js';
import { db } from '../src/db.js';

~~~~


**Replace this:**

~~~~javascript
});

test('catalogue routes enforce administrator writes and keep product status changes out of the ledger', async t => {
  let role = 'staff';
~~~~


**With this:**

~~~~javascript
});

test('product registration accepts only whole receipt quantities and needs an assigned location only for positive receipts', () => {
  assert.equal(newProductInput({ ...angle, quantity: '7' }).count, 7);
  assert.equal(newProductInput({ ...angle, locationId: '', quantity: 0 }).count, 0);
  assert.equal(newProductInput(angle).count, 0);
  for (const quantity of [-1, '1.25', 1.25, '', 'NaN', '1e3', Infinity, null, false, 2147483648]) {
    assert.throws(() => newProductInput({ ...angle, quantity }), { status: 400, message: /Quantity/ });
  }
  assert.throws(() => newProductInput({ ...angle, quantity: 1, locationId: '' }), /active default storage location/);
  assert.throws(() => newProductInput({ ...angle, quantity: 1, requestId: 'invalid-request' }), /Request ID/);
  assert.throws(() => catalogueProductInput({ ...angle, quantity: 0 }), /Stock changes/);
});

test('catalogue routes enforce administrator writes and keep product status changes out of the ledger', async t => {
  let role = 'staff';
~~~~


## File: `frontend/test/catalogue.spec.js`

**Replace this:**

~~~~javascript
  let categoryAttempts = 0;
  let product;
  await page.route('**/api/**', async route => {
    const req = route.request();
~~~~


**With this:**

~~~~javascript
  let categoryAttempts = 0;
  let product;
  let receipt;
  let finishCreate;
  const createResponse = new Promise(resolve => { finishCreate = resolve; });
  await page.route('**/api/**', async route => {
    const req = route.request();
~~~~


**Replace this:**

~~~~javascript
        default_location_id: Number(input.locationId), default_location: data.locations[0].name, material_form: input.materialForm,
        material_grade: input.materialGrade, stock_unit: input.stockUnit, remnant_tracking_enabled: Number(input.remnantTracking),
        length_mm: input.length_mm, width_mm: input.width_mm, thickness_mm: input.thickness_mm, active: 1, stock: [] };
      return route.fulfill({ status: 201, json: { id: product.id } });
    }
    if (path === '/api/products/3/status') {
      product.active = Number(req.postDataJSON().active);
~~~~


**With this:**

~~~~javascript
        default_location_id: Number(input.locationId), default_location: data.locations[0].name, material_form: input.materialForm,
        material_grade: input.materialGrade, stock_unit: input.stockUnit, remnant_tracking_enabled: Number(input.remnantTracking),
        length_mm: input.length_mm, width_mm: input.width_mm, thickness_mm: input.thickness_mm, active: 1,
        stock: [{ id: 2, location: data.locations[0].name, quantity: Number(input.quantity) }] };
      receipt = { id: '16', kind: 'in', reference: 'IN-000016', username: 'test-admin',
        effective_at: '2026-12-12 04:30:00', lines: [{ id: 19, sku: product.sku, name: product.name, location: data.locations[0].name,
          stock_unit: input.stockUnit, quantity_delta: Number(input.quantity), stock_before: 0, stock_after: Number(input.quantity) }] };
      await createResponse;
      return route.fulfill({ status: 201, json: { id: product.id, movement: { id: receipt.id, reference: receipt.reference } } });
    }
    if (path === '/api/movements') return route.fulfill({ json: { movements: [receipt], hasNext: false } });
    if (path === '/api/products/3/status') {
      product.active = Number(req.postDataJSON().active);
~~~~


**Replace this:**

~~~~javascript
  await page.getByLabel('Product name').fill('Sample plate');
  await page.getByLabel('Category', { exact: true }).selectOption('1');
  await page.getByLabel('Default storage location').selectOption('2');
  await page.getByLabel('Material form').selectOption('plate');
  await page.getByLabel('Material grade').fill('A36');
~~~~


**With this:**

~~~~javascript
  await page.getByLabel('Product name').fill('Sample plate');
  await page.getByLabel('Category', { exact: true }).selectOption('1');
  await page.getByLabel('Material form').selectOption('plate');
  await page.getByLabel('Material grade').fill('A36');
~~~~


**Replace this:**

~~~~javascript
  await page.getByLabel('Width (mm)').fill('500.250');
  await page.getByLabel('Thickness (mm)').fill('6.000');
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveCount(0);
  await saveProduct.click();
  const add = page.getByRole('dialog', { name: 'Add Product' });
  await expect(add).toContainText('000x-1 · Sample plate');
  await add.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('SKU')).toHaveValue('000x-1');
  expect(changes).toHaveLength(0);
  await saveProduct.click();
  await add.getByRole('button', { name: 'Add Product' }).click();
  await expect(page.getByRole('heading', { name: 'Sample plate' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Product added.');
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({ sku: '000x-1', stockUnit: 'plates', remnantTracking: true, length_mm: '1000.125', locationId: '2' });
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog', { name: 'Archive Product' }).getByRole('button', { name: 'Archive', exact: true }).click();
~~~~


**With this:**

~~~~javascript
  await page.getByLabel('Width (mm)').fill('500.250');
  await page.getByLabel('Thickness (mm)').fill('6.000');
  const quantity = page.getByLabel('Quantity', { exact: true });
  await expect(quantity).toHaveValue('0');
  for (const invalid of ['-1', '1.5', '1e2']) {
    await quantity.fill(invalid);
    await saveProduct.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await quantity.fill('7');
  await saveProduct.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Default storage location').selectOption('2');
  await saveProduct.click();
  const add = page.getByRole('dialog', { name: 'Add Product' });
  await expect(add).toContainText('000x-1 · Sample plate');
  await expect(add).toContainText('Stock In · 7 plates · Test rack');
  await add.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('SKU')).toHaveValue('000x-1');
  await expect(quantity).toHaveValue('7');
  expect(changes).toHaveLength(0);
  await saveProduct.click();
  await add.getByRole('button', { name: 'Add Product' }).click();
  const processing = add.getByRole('button', { name: 'Submitting…' });
  await expect(processing).toBeDisabled();
  await processing.evaluate(button => button.click());
  finishCreate();
  await expect(page.getByRole('heading', { name: 'Sample plate' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Stock In IN-000016 recorded.');
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({ sku: '000x-1', stockUnit: 'plates', remnantTracking: true, length_mm: '1000.125', locationId: '2', quantity: '7' });
  await expect(page.getByRole('row', { name: 'Test rack 7' })).toBeVisible();
  await page.goto(new URL('/stock-in', origin).href);
  const receiptRow = page.getByRole('row', { name: /IN-000016/ });
  await expect(receiptRow).toContainText('Sample plate');
  await expect(receiptRow).toContainText('Test rack');
  await expect(receiptRow).toContainText('Posted');
  await page.goto(new URL('/movements', origin).href);
  await expect(receiptRow).toContainText('Stock In');
  await receiptRow.getByText('View 1 line').click();
  await expect(receiptRow).toContainText('+7 plates');
  await page.goto(new URL('/products/3', origin).href);
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog', { name: 'Archive Product' }).getByRole('button', { name: 'Archive', exact: true }).click();
~~~~


**Replace this:**

~~~~javascript
  await page.getByRole('dialog', { name: 'Restore Product' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('link', { name: 'Edit product' }).click();
  await page.getByLabel('Product name').fill('Updated plate');
  await saveProduct.click();
~~~~


**With this:**

~~~~javascript
  await page.getByRole('dialog', { name: 'Restore Product' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('link', { name: 'Edit product' }).click();
  await expect(quantity).toHaveCount(0);
  await page.getByLabel('Product name').fill('Updated plate');
  await saveProduct.click();
~~~~


## File: `README.md`

**Replace this:**

~~~~markdown
### Product Master, inventory, categories, and storage locations

Signed-in users can open Product Master, Inventory, and Product Search. Administrators review confirmations before creating products, editing specifications, or changing active status. Categories and storage locations use status changes that retain existing product relationships. A default storage location is optional. Product forms accept metadata. Stock quantity changes belong to the stock posting workflows.

`npm.cmd run db:catalogue:verify` compares the authenticated catalogue API and browser with the live imported rows. Use the masked password procedure in the [Stage 4.3 catalogue report](docs/stage-4-3-catalog-report.txt).
~~~~


**With this:**

~~~~markdown
### Product Master, inventory, categories, and storage locations

Signed-in users can open Product Master, Inventory, and Product Search. Administrators review confirmations before creating products, editing specifications, or changing active status. When creating a product, enter a whole-number Quantity and select a default storage location to record an automatic Stock In. Quantity defaults to zero. Editing a product cannot change its stock balance. Categories and storage locations use status changes that retain existing product relationships.

`npm.cmd run db:catalogue:verify` compares the authenticated catalogue API and browser with the live imported rows. Use the masked password procedure in the [Stage 4.3 catalogue report](docs/stage-4-3-catalog-report.txt).
~~~~


**Replace this:**

~~~~markdown
## Current workflow availability

Dashboard counts and charts use verified API data. Main Inventory shows registered products, their recorded balances, and uninitialized stock status. Reports can export stock reconciliation as CSV when there are results. Intake and issue posting, reversals, transfers, adjustments, returns, remnants, notifications, customers, Excel imports, and workbook report export remain gated. See the [Stage 4.3.1 transition report](docs/stage-4-3-1-live-data-transition-report.txt).

## Verification and deployment
~~~~


**With this:**

~~~~markdown
## Current workflow availability

Dashboard counts and charts use verified API data. Main Inventory shows registered products, their recorded balances, and uninitialized stock status. Stock In History and Movements use the same receipt entries. Reports can export stock reconciliation as CSV when there are results. Manual stock posting, reversals, transfers, adjustments, returns, remnants, notifications, customers, Excel imports, and workbook report export remain gated. See the [product quantity and Stock In report](docs/product-quantity-stock-in-report.md).

## Verification and deployment
~~~~


## File: `backend/test/product-stock.mysql.test.js`

New file, complete contents.

~~~~javascript
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { hashPassword, signIn } from '../src/auth.js';
import { catalogueRouter } from '../src/catalogue.js';
import { databaseConfig } from '../src/db-config.js';
import { checkConnection, db } from '../src/db.js';
import { inventoryReadRouter } from '../src/inventory-read.js';

test('product registration commits one receipt and rolls back all rows on posting failure in isolated MySQL',
  { skip: process.env.JAVAPRO_PRODUCT_STOCK_MYSQL !== '1', timeout: 30000 }, async t => {
    const config = databaseConfig();
    assert.equal(config.environment, 'integration');
    assert.equal(config.database, 'javapro_inventory_test_product_stock');
    assert.equal((await checkConnection()).database_name, config.database);
    t.after(() => db.end());
    const [[before]] = await db.query(`SELECT (SELECT COUNT(*) FROM products) AS products,
      (SELECT COUNT(*) FROM users) AS users,(SELECT COUNT(*) FROM stock_movements) AS movements`);
    assert.ok(Object.values(before).every(value => Number(value) === 0), 'Use a newly provisioned disposable schema.');
    const password = randomUUID();
    const hash = await hashPassword(password);
    await db.execute("INSERT INTO users (username,password_hash,role) VALUES ('receipt-admin',?,'admin'),('receipt-staff',?,'staff')", [hash, hash]);
    const [category] = await db.query("INSERT INTO categories (name) VALUES ('Test Only')");
    const [location] = await db.query("INSERT INTO locations (name) VALUES ('Test Rack')");
    const [inactive] = await db.query("INSERT INTO locations (name) VALUES ('Inactive Test Rack')");
    await db.execute('UPDATE locations SET active=FALSE WHERE id=?', [inactive.insertId]);

    const app = express();
    app.use(express.json());
    app.post('/session', signIn);
    app.use(catalogueRouter(), inventoryReadRouter());
    app.use((error, _req, res, _next) => res.status(error.status ?? (error.code === 'ER_DUP_ENTRY' ? 409 : 500)).json({ code: error.code }));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = 'http://127.0.0.1:' + server.address().port;
    async function login(username) {
      const response = await fetch(origin + '/session', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }) });
      assert.equal(response.status, 200);
      return response.headers.get('set-cookie').split(';')[0];
    }
    const admin = await login('receipt-admin');
    const staff = await login('receipt-staff');
    const send = (path, body, cookie = admin, method = 'POST') => fetch(origin + path, {
      method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body),
    });
    const get = async path => {
      const response = await fetch(origin + path, { headers: { Cookie: admin } });
      assert.equal(response.status, 200);
      return response.json();
    };
    const product = { sku: 'TEST-RECEIPT', name: 'Fixture plate', categoryId: category.insertId, locationId: location.insertId,
      stockUnit: 'plates', materialForm: 'plate', remnantTracking: false, quantity: '7', unitCost: '12.5000', requestId: randomUUID() };
    assert.equal((await send('/products', product, '')).status, 401);
    assert.equal((await send('/products', product, staff)).status, 403);
    assert.equal((await send('/products', { ...product, locationId: inactive.insertId })).status, 400);
    assert.equal((await send('/products', { ...product, locationId: 4294967295 })).status, 400);

    const simultaneous = await Promise.all([send('/products', product), send('/products', product)]);
    assert.deepEqual(simultaneous.map(response => response.status).sort(), [200, 201]);
    const [created, replayed] = await Promise.all(simultaneous.sort((a, b) => b.status - a.status).map(response => response.json()));
    assert.equal(created.id, replayed.id);
    assert.equal(created.movement.id, replayed.movement.id);
    assert.match(created.movement.reference, /^IN-\d+$/);
    assert.equal((await send('/products', { ...product, requestId: randomUUID() })).status, 409);
    assert.equal((await send('/products', { ...product, sku: 'TEST-CONFLICT', quantity: '8' })).status, 409);
    const zero = await send('/products', { ...product, sku: 'TEST-ZERO', quantity: 0, locationId: '' });
    assert.equal(zero.status, 201);
    assert.equal((await zero.json()).movement, undefined);

    const { quantity, requestId, ...metadata } = product;
    assert.equal((await send('/products', { ...product, sku: 'TEST-REQUEST-REUSED', requestId })).status, 409);
    assert.equal((await send('/products/' + created.id, { ...metadata, active: true, quantity }, admin, 'PUT')).status, 400);
    assert.equal((await send('/products/' + created.id, { ...metadata, active: true, unitCost: '99' }, admin, 'PUT')).status, 204);
    const inventory = await get('/inventory');
    assert.equal(Number(inventory.products.find(row => row.sku === product.sku).available_quantity), 7);
    assert.equal(inventory.products.find(row => row.sku === 'TEST-ZERO').available_quantity, null);
    const search = await get('/products?active=true&q=TEST-RECEIPT');
    assert.equal(Number(search.products[0].available_quantity), 7);
    const [receiptHistory, movementHistory, dashboard] = await Promise.all([
      get('/movements?kind=in'), get('/movements'), get('/dashboard'),
    ]);
    assert.equal(receiptHistory.movements.length, 1);
    const [receipt] = receiptHistory.movements;
    const [movement] = movementHistory.movements;
    assert.equal(receipt.kind, 'in');
    assert.equal(receipt.username, 'receipt-admin');
    for (const key of ['id', 'reference', 'effective_at', 'username']) assert.equal(receipt[key], movement[key]);
    assert.equal(receipt.id, created.movement.id);
    assert.equal(receipt.reference, created.movement.reference);
    assert.deepEqual(receipt.lines.map(line => [line.sku, line.name, line.location, line.quantity_delta, line.stock_unit, line.stock_before, line.stock_after, line.unit_cost]),
      [[product.sku, product.name, 'Test Rack', 7, 'plates', 0, 7, '12.5000']]);
    assert.equal(Number(dashboard.stock.find(row => row.unit === 'plates').quantity), 7);
    assert.equal(Number(dashboard.activity.find(row => row.kind === 'in').total), 1);

    async function ledgerCounts() {
      const [[row]] = await db.query(`SELECT (SELECT COUNT(*) FROM products) AS products,
        (SELECT COUNT(*) FROM stock_movements) AS movements,(SELECT COUNT(*) FROM stock_movement_lines) AS movement_rows,
        (SELECT COUNT(*) FROM stock_balances) AS balances,(SELECT COUNT(*) FROM audit_events) AS audit,
        (SELECT next_value FROM reference_sequences WHERE sequence_key='stock_in') AS sequence_value`);
      return Object.values(row).map(Number);
    }
    assert.deepEqual(await ledgerCounts(), [2, 1, 1, 1, 1, 2]);
    const failed = await send('/products', { ...product, sku: 'TEST-ROLLBACK-RECEIPT', requestId: randomUUID() });
    assert.equal(failed.status, 500);
    assert.equal((await failed.json()).code, 'ER_SIGNAL_EXCEPTION');
    assert.deepEqual(await ledgerCounts(), [2, 1, 1, 1, 1, 2]);
  });
~~~~


## File: `scripts/test-product-stock-mysql.mjs`

New file, complete contents.

~~~~javascript
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import mysql from 'mysql2/promise';

const executable = process.env.JAVAPRO_MYSQLD || 'mysqld';
const workspace = new URL('../', import.meta.url);
const runtime = new URL('../.test-runtime/', import.meta.url);
const database = 'javapro_inventory_test_product_stock';
const testUser = 'javapro_test_product_stock';
const writeGrants = {
  categories: 'INSERT (name)',
  locations: 'INSERT (name), UPDATE (active)',
  products: 'INSERT (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level), UPDATE (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level,active,updated_at)',
  users: 'INSERT (username,password_hash,role)',
  sessions: 'INSERT (expires_at,token_hash,user_id), DELETE',
  reference_sequences: 'INSERT (sequence_key,next_value), UPDATE (next_value)',
  stock_balances: 'INSERT (location_id,product_id,quantity,has_movement,version), UPDATE (quantity,has_movement,version)',
  stock_movements: 'INSERT (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at)',
  stock_movement_lines: 'INSERT (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after)',
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
};

async function unusedPort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise(done => server.close(done));
  return port;
}

async function provision(root, password) {
  await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', [database]);
  await root.query('USE ??', [database]);
  await root.query('SET FOREIGN_KEY_CHECKS=0');
  await root.query(await readFile(new URL('database/schema/javapro_inventory.sql', workspace), 'utf8'));
  await root.query('SET FOREIGN_KEY_CHECKS=1');
  await root.query("CREATE USER 'javapro_test_product_stock'@'localhost' IDENTIFIED BY ?", [password]);
  const [tables] = await root.query('SHOW TABLES');
  for (const row of tables) await root.query("GRANT SELECT ON ??.?? TO 'javapro_test_product_stock'@'localhost'", [database, Object.values(row)[0]]);
  for (const [table, grant] of Object.entries(writeGrants)) {
    await root.query('GRANT ' + grant + " ON ??.?? TO 'javapro_test_product_stock'@'localhost'", [database, table]);
  }
  await root.query(`CREATE TRIGGER product_stock_test_failure BEFORE INSERT ON stock_movement_lines FOR EACH ROW
    BEGIN
      IF EXISTS(SELECT 1 FROM products WHERE id=NEW.product_id AND sku='TEST-ROLLBACK-RECEIPT') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only movement line write failure';
      END IF;
    END`);
}

const secrets = () => randomBytes(24).toString('hex');
let datadir;
let runtimeRoot;
let server;
let root;
try {
  await mkdir(runtime, { recursive: true });
  runtimeRoot = await realpath(runtime);
  if (dirname(runtimeRoot) !== await realpath(workspace) || basename(runtimeRoot) !== '.test-runtime') {
    throw new Error('The disposable runtime must be inside this repository.');
  }
  datadir = await mkdtemp(join(runtimeRoot, 'quantity-mysql-'));
  const common = ['--no-defaults', '--datadir=' + datadir, '--log-error=' + join(datadir, 'mysql.log')];
  const init = spawn(executable, [...common, '--initialize-insecure'], { windowsHide: true, stdio: 'ignore' });
  const [initCode] = await once(init, 'exit');
  if (initCode !== 0) throw new Error('MySQL could not initialize the disposable directory.');

  const port = await unusedPort();
  const rootPassword = secrets();
  const testPassword = secrets();
  const initFile = join(datadir, 'mysql-bootstrap.sql');
  const keyFile = join(datadir, 'public_key.pem');
  await writeFile(initFile, "ALTER USER 'root'@'localhost' IDENTIFIED BY '" + rootPassword + "';\n", { flag: 'wx', mode: 0o600 });
  // An isolated root account is provisioned before the loopback listener is available.
  server = spawn(executable, [...common, '--bind-address=127.0.0.1', '--port=' + port, '--mysqlx=OFF', '--init-file=' + initFile],
    { windowsHide: true, stdio: 'ignore' });
  await once(server, 'spawn');
  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null) throw new Error('Isolated MySQL exited during startup.');
    try {
      root = await mysql.createConnection({ host: '127.0.0.1', port, user: 'root', password: rootPassword, connectTimeout: 500,
        serverPublicKey: await readFile(keyFile, 'utf8'), allowPublicKeyRetrieval: false, multipleStatements: true });
      break;
    } catch (error) {
      if (attempt === 119) throw new Error('Could not authenticate to isolated MySQL (' + (error.code || error.name) + ').');
      await delay(250);
    }
  }
  await unlink(initFile);
  await provision(root, testPassword);
  const test = spawn(process.execPath, ['--test', 'backend/test/product-stock.mysql.test.js'], {
    cwd: workspace, stdio: 'inherit', windowsHide: true,
    env: { ...process.env, NODE_ENV: 'test', DB_ENV: 'integration', DB_HOST: '127.0.0.1', DB_PORT: String(port),
      DB_NAME: database, DB_USER: testUser, DB_PASSWORD: testPassword, DB_SERVER_PUBLIC_KEY: '', DB_SERVER_PUBLIC_KEY_FILE: keyFile,
      DB_SERVER_PUBLIC_KEY_SHA256: '', DB_TLS_CA: '', COOKIE_SECURE: 'false', JAVAPRO_PRODUCT_STOCK_MYSQL: '1' },
  });
  const [code] = await once(test, 'exit');
  process.exitCode = code ?? 1;
} catch (error) {
  console.error('Isolated MySQL verification failed:', error.code || error.message);
  process.exitCode = 1;
} finally {
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    const deadline = setTimeout(() => server.kill(), 7000);
    try {
      if (root) await root.query('SHUTDOWN').catch(() => {});
      else server.kill();
      await exited;
    } finally { clearTimeout(deadline); }
  }
  await root?.end().catch(() => {});
  if (datadir) {
    const target = await realpath(datadir);
    if (dirname(target) === runtimeRoot && basename(target).startsWith('quantity-mysql-')) {
      await rm(target, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}
~~~~
