import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from './auth.js';
import { readInventoryReport, validateReport } from './inventory-reports.js';
import { workbookType } from './inventory-workbook.js';
import { reportWorkbook } from './report-export.js';

export function reportRouter() {
  const router = Router();
  const exportLimit = rateLimit({ windowMs: 60000, limit: 12, keyGenerator: req => String(req.user.id),
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many report exports. Try again in a minute.' } });
  router.get('/reports/:type/data', authenticate, async (req, res) => {
    res.json(await readInventoryReport(validateReport(req.params.type, req.query), req.user));
  });
  router.get('/reports/:type/print', authenticate, exportLimit, async (req, res) => {
    res.json(await readInventoryReport(validateReport(req.params.type, req.query, 'print'), req.user));
  });
  router.get('/reports/:type/export', authenticate, exportLimit, async (req, res) => {
    const spec = validateReport(req.params.type, req.query, 'excel');
    res.attachment('javapro-report-' + spec.type + '.xlsx').type(workbookType)
      .send(await reportWorkbook(spec.type, await readInventoryReport(spec, req.user)));
  });
  return router;
}
