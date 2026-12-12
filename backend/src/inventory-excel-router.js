import { createHash } from 'node:crypto';
import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { admin, authenticate } from './auth.js';
import { db, transaction } from './db.js';
import { compareWorksheet, exportInventoryWorkbook, inventorySnapshot, sheetHeaders } from './inventory-sync.js';
import { maxWorkbookBytes, readInventoryWorkbook, workbookType, workbookTypes } from './inventory-workbook.js';
import { HttpError, field, integer, queryFields, requestFields } from './validation.js';
import { reviewEligible, synchronizationScope as userScope, syncPostingAvailable, transitionSyncBatch } from './inventory-sync-posting.js';
import { inventoryColumns } from '../../shared/inventory-workbook.js';

const maxId = 4294967295;
const batchInsert = `INSERT INTO import_batches (digest,source_name,user_id,payload,kind) VALUES (?,?,?,?,'synchronization')`;
const rowInsert = `INSERT INTO import_batch_rows (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,
  exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message) VALUES `;
const rowPlaceholders = '(?,?,?,?,?,?,?,?,?,?,?,?)';
const upload = express.raw({ limit: maxWorkbookBytes, type: workbookTypes, inflate: false });
const throttle = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many workbook requests. Try again in a minute.' } });
const publicRow = ({ input: _input, ...row }) => row;

export async function stagingAvailable(reader) {
  try {
    await reader.execute('EXPLAIN ' + batchInsert, ['0'.repeat(64), 'preview.xlsx', 0, '{}']);
    await reader.execute('EXPLAIN ' + rowInsert + rowPlaceholders, [0, 'Inventory', 2, '{}', null, null, null, null, null, null, 'pending', null]);
    return true;
  } catch (error) {
    if (['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(error.code)) return false;
    throw error;
  }
}

function previewStatus(row) {
  if (row.status === 'unchanged') return 'skipped';
  if (row.status === 'invalid' || row.status === 'unknown_product') return 'invalid';
  if (row.status === 'conflict') return 'conflict';
  return 'valid';
}

async function stagePreview(name, actor, workbookBytes, sheet, header, preview) {
  const workbookDigest = createHash('sha256').update(workbookBytes).digest('hex');
  // A worksheet with a different mapping is a separate proposal.
  const batchDigest = createHash('sha256').update(JSON.stringify([
    'javapro-synchronization-v1', actor, workbookDigest, sheet, header, Object.entries(preview.mapping).sort(),
  ])).digest('hex');
  const available = await stagingAvailable(db);
  if (!available) return { staged: false, historyAvailable: false };
  const find = async () => {
    const [[batch]] = await db.execute(`SELECT id FROM import_batches WHERE digest=? AND ${userScope}`, [batchDigest, actor]);
    return batch;
  };
  const existing = await find();
  if (existing) return { staged: false, duplicate: true, batchId: existing.id, historyAvailable: true };
  try {
    return await transaction(async connection => {
      const summary = { workbookDigest, sheet, header, mapping: preview.mapping, counts: preview.counts };
      const [batch] = await connection.execute(batchInsert, [batchDigest, name, actor, JSON.stringify(summary)]);
      for (let offset = 0; offset < preview.rows.length; offset += 40) {
        const rows = preview.rows.slice(offset, offset + 40);
        await connection.execute(rowInsert + rows.map(() => rowPlaceholders).join(','),
          rows.flatMap(row => [batch.insertId, sheet, row.row, JSON.stringify(row), row.productId ?? null, row.locationId ?? null,
            row.exportedQuantity ?? null, row.quantity ?? null, row.baselineVersion ?? null, row.delta ?? null, previewStatus(row), row.message ?? null]));
      }
      await connection.execute(`INSERT INTO audit_events (actor_user_id,action,entity_type,entity_id,after_json,occurred_at)
        VALUES (?,'inventory_sync.previewed','import_batch',?,?,UTC_TIMESTAMP())`,
      [actor, String(batch.insertId), JSON.stringify({ name, sheet, counts: preview.counts })]);
      return { staged: true, batchId: batch.insertId, historyAvailable: true };
    });
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    const duplicate = await find();
    if (!duplicate) throw error;
    return { staged: false, duplicate: true, batchId: duplicate.id, historyAvailable: true };
  }
}

function parseMapping(value) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 4096) throw new HttpError(400, 'Invalid column mapping.');
  let mapping;
  try { mapping = JSON.parse(value); } catch { throw new HttpError(400, 'Invalid column mapping.'); }
  requestFields(mapping, Object.keys(inventoryColumns));
  return mapping;
}

export function inventoryExcelRouter() {
  const router = Router();
  router.get('/inventory-excel/export', authenticate, throttle, async (_req, res) => {
    const workbook = await exportInventoryWorkbook(await inventorySnapshot());
    res.attachment('javapro-inventory.xlsx').type(workbookType).send(workbook);
  });
  router.post('/inventory-excel/workbook', authenticate, admin, throttle, upload, async (req, res) => {
    queryFields(req.query, []);
    const workbook = await readInventoryWorkbook(req.body);
    res.json({ format: workbook.format, sheets: workbook.sheets.map(sheet => ({
      name: sheet.name, rowCount: sheet.rowCount,
      headers: Array.from({ length: Math.min(20, sheet.rowCount) }, (_, index) => ({
        row: index + 1, cells: sheetHeaders(sheet, index + 1),
      })).filter(candidate => candidate.cells.length),
    })) });
  });
  router.post('/inventory-excel/preview', authenticate, admin, throttle, upload, async (req, res) => {
    queryFields(req.query, ['sheet', 'header', 'name', 'mapping']);
    const selected = field(req.query.sheet, 'Worksheet', 128);
    const name = field(req.query.name, 'Workbook name', 255);
    const mapping = parseMapping(req.query.mapping);
    const { sheets, format } = await readInventoryWorkbook(req.body);
    if (!name.toLowerCase().endsWith('.' + format)) throw new HttpError(400, 'The workbook name must match its .' + format + ' format.');
    const sheet = sheets.find(row => row.name === selected);
    if (!sheet) throw new HttpError(400, 'Select a worksheet from the uploaded workbook.');
    const header = integer(req.query.header, 'Header row', { max: sheet.rowCount });
    const preview = compareWorksheet(sheet, header, mapping, await inventorySnapshot());
    const staged = await stagePreview(name, req.user.id, req.body, sheet.name, header, preview);
    res.json({ rows: preview.rows.map(publicRow), counts: preview.counts, ...staged });
  });
  router.get('/inventory-excel/batches', authenticate, admin, async (req, res) => {
    queryFields(req.query, ['page', 'q', 'status']);
    const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
    const search = field(req.query.q, 'Search', 120, { optional: true });
    const status = req.query.status ?? '';
    if (!['', 'previewed', 'approved', 'committed', 'rejected', 'failed'].includes(status)) throw new HttpError(400, 'Select a valid batch status.');
    const [rows] = await db.execute(`SELECT b.id,b.source_name,b.created_at,b.status,b.payload,u.username AS uploadedBy,
      b.approved_at,b.committed_at,a.username AS approvedBy
      FROM import_batches b JOIN users u ON u.id=b.user_id LEFT JOIN users a ON a.id=b.approved_by_user_id
      WHERE b.kind='synchronization' AND b.user_id=? AND (?='' OR b.status=?)
        AND (?='' OR LOCATE(?,CONCAT_WS(' ',b.id,b.source_name,u.username))>0)
      ORDER BY b.id DESC LIMIT 21 OFFSET ?`, [req.user.id, status, status, search, search, (page - 1) * 20]);
    res.json({ batches: rows.slice(0, 20).map(({ payload, ...row }) => ({ ...row, sheet: payload.sheet, counts: payload.counts,
      applied: payload.applied, rejection: payload.rejection })),
      hasNext: rows.length > 20 });
  });
  router.get('/inventory-excel/batches/:id', authenticate, admin, async (req, res) => {
    const id = integer(req.params.id, 'Batch ID', { max: maxId });
    const [[batch]] = await db.execute(`SELECT b.id,b.payload,b.source_name,b.created_at,b.status,b.approved_at,b.committed_at,
      u.username AS uploadedBy,a.username AS approvedBy
      FROM import_batches b JOIN users u ON u.id=b.user_id LEFT JOIN users a ON a.id=b.approved_by_user_id
      WHERE b.id=? AND b.kind='synchronization' AND b.user_id=?`, [id, req.user.id]);
    if (!batch) throw new HttpError(404, 'Staged preview was not found.');
    const [rows] = await db.execute(`SELECT x.raw_json,x.validation_status,m.transaction_code AS movementReference
      FROM import_batch_rows x LEFT JOIN stock_movement_lines l ON l.id=x.posted_movement_line_id
      LEFT JOIN stock_movements m ON m.id=l.movement_id WHERE x.batch_id=? ORDER BY x.source_row_number`, [id]);
    const [[failure]] = await db.execute(`SELECT after_json,occurred_at FROM audit_events
      WHERE action='inventory_sync.post_failed' AND entity_type='import_batch' AND entity_id=? ORDER BY id DESC LIMIT 1`, [String(id)]);
    const staging = batch.status === 'previewed' || batch.status === 'approved';
    res.json({ batchId: batch.id, name: batch.source_name, createdAt: batch.created_at, status: batch.status,
      uploadedBy: batch.uploadedBy, approvedBy: batch.approvedBy, approvedAt: batch.approved_at, committedAt: batch.committed_at,
      counts: batch.payload.counts, applied: batch.payload.applied, rejection: batch.payload.rejection,
      lastFailure: failure && { message: failure.after_json.message, at: failure.occurred_at },
      canManage: staging && await syncPostingAvailable(), eligible: reviewEligible(rows.map(row => row.raw_json)),
      rows: rows.map(row => ({ ...publicRow(row.raw_json),
        ...(row.validation_status === 'posted' && { applied: true, movementReference: row.movementReference }) })) });
  });
  for (const action of ['approve', 'reject', 'post']) {
    router.post('/inventory-excel/batches/:id/' + action, authenticate, admin, async (req, res) => {
      const body = req.body ?? {};
      requestFields(body, action === 'reject' ? ['reason'] : []);
      const reason = action === 'reject' ? field(body.reason, 'Rejection reason', 500) : undefined;
      const id = integer(req.params.id, 'Batch ID', { max: maxId });
      res.json(await transitionSyncBatch(id, req.user.id, action, reason));
    });
  }
  return router;
}
