import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { databaseIssue, db, transaction } from './db.js';
import { consolidatedDatabase } from './schema.js';
import { admin, authenticate, changePassword, hashPassword, signIn, signOut } from './auth.js';
import { field, HttpError, integer, requestFields, username } from './validation.js';
import { catalogueRouter } from './catalogue.js';
import { inventoryReadRouter } from './inventory-read.js';
import { inventoryWriteRouter } from './inventory-write.js';
import { materialReturnsRouter } from './material-returns.js';
import { remnantsRouter } from './remnants.js';
import { remnantLifecycleRouter } from './remnant-lifecycle.js';
import { inventoryExcelRouter } from './inventory-excel-router.js';
import { workbookTypes } from './inventory-workbook.js';
import { configureStockAlerts } from './stock-alerts.js';
import { stockAlertRouter } from './stock-alert-router.js';
import { baselineSigningKey } from './baseline-key.js';
import { inventoryReadiness } from './readiness.js';

const app = express();
configureStockAlerts();
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
app.use(helmet({ strictTransportSecurity: process.env.COOKIE_SECURE === 'true' ? undefined : false,
  contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
const api = express.Router();
app.use('/api', api);
api.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
api.use((req, res, next) => {
  const site = req.get('Sec-Fetch-Site');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && ['cross-site', 'same-site'].includes(site)) {
    return res.status(403).json({ error: 'Submit changes from the JAVAPRO website.' });
  }
  next();
});
api.use((req, _res, next) => {
  const hasBody = Number(req.get('Content-Length')) > 0 || req.get('Transfer-Encoding') !== undefined;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && hasBody) {
    const workbook = req.method === 'POST' && /^\/inventory-excel\/(workbook|preview)\/?$/i.test(req.path);
    if (!req.is(workbook ? workbookTypes : 'application/json')) {
      throw new HttpError(415, workbook ? 'Upload a supported Excel workbook.' : 'Send request data as application/json.');
    }
  }
  next();
});
api.use(express.json({ limit: '128kb', strict: true }));
if (process.env.DB_NAME !== consolidatedDatabase) throw new Error('Set DB_NAME=javapro_inventory to start the application.');
if (process.env.NODE_ENV === 'production' || process.env.DB_ENV === 'production') baselineSigningKey();
api.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
async function inventoryHealth(res, databaseOnly = false) {
  const result = await inventoryReadiness(databaseOnly);
  res.status(result.status === 'ok' ? 200 : 503).json(result);
}
api.get(['/health', '/health/ready'], (_req, res) => inventoryHealth(res));
api.get('/health/database', (_req, res) => inventoryHealth(res, true));
api.post('/session', rateLimit({
  windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again later.' },
}), (_req, res, next) => { res.locals.stockAlerts = true; next(); }, signIn);
api.get('/session', authenticate, (req, res) => res.json({ ...req.user, stockAlerts: true }));
api.delete('/session', authenticate, signOut);
api.put('/account/password', authenticate, changePassword);

async function rows(res, sql, params = []) {
  const [result] = await db.execute(sql, params);
  res.json(result);
}

api.get('/users', authenticate, admin, (_req, res) => rows(res, 'SELECT id,username,role,active,display_name AS name FROM users ORDER BY username'));
api.post('/users', authenticate, admin, async (req, res) => {
  requestFields(req.body, ['username', 'password', 'role', 'displayName']);
  if (!['admin','staff'].includes(req.body?.role)) throw new HttpError(400, 'Choose a user role.');
  const { role, displayName } = req.body;
  const name = username(req.body.username);
  const hash = await hashPassword(req.body.password);
  const [result] = await db.execute('INSERT INTO users (username,password_hash,role,display_name) VALUES (?,?,?,?)',
      [name, hash, role, field(displayName, 'Display name', 160, { optional: true }) || null]);
  res.status(201).json({ id: result.insertId });
});
api.patch('/users/:id', authenticate, admin, async (req, res) => {
  requestFields(req.body, ['active']);
  const id = integer(req.params.id, 'User', { max: 4294967295 });
  if (id === req.user.id) throw new HttpError(409, 'Your own account cannot be deactivated here.');
  if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select an account status.');
  await transaction(async connection => {
    // Lock the actor and target in ID order to prevent simultaneous administrator deactivations.
    const [accounts] = await connection.execute('SELECT id,role,active FROM users WHERE id IN (?,?) ORDER BY id FOR UPDATE', [req.user.id, id]);
    if (!accounts.some(row => row.id === req.user.id && row.role === 'admin' && row.active)) {
      throw new HttpError(403, 'Administrator access is required.');
    }
    const [result] = await connection.execute('UPDATE users SET active=?, updated_at=UTC_TIMESTAMP() WHERE id=?',
      [req.body.active, id]);
    if (!result.affectedRows) throw new HttpError(404, 'Account was not found.');
    if (!req.body.active) await connection.execute('DELETE FROM sessions WHERE user_id=?', [id]);
  });
  res.sendStatus(204);
});
api.use(catalogueRouter(), inventoryReadRouter(), inventoryWriteRouter(), materialReturnsRouter(), remnantsRouter(), remnantLifecycleRouter(), inventoryExcelRouter(), stockAlertRouter());
api.use((_req, res) => res.status(404).json({ error: 'This API route is unavailable.' }));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist, { maxAge: '1h' }));
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: dist, cacheControl: false }));
}
app.use((err, _req, res, _next) => {
  if (err.status >= 400 && err.status < 500) {
    const safeMessage = err instanceof HttpError ? err.message : err.status === 413 ? 'The request is too large.' : 'Invalid request data.';
    return res.status(err.status).json({ error: safeMessage, ...(err instanceof HttpError && err.field && { field: err.field }) });
  }
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json(err.field === 'sku'
    ? { error: 'That SKU already exists.', field: 'sku' } : { error: 'That record already exists.' });
  if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'A selected record does not exist.' });
  if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(err.code)) {
    return res.status(409).json({ error: 'The database record is busy. Refresh and retry the request.' });
  }
  const issue = databaseIssue(err);
  if (issue) {
    console.error('Database:', issue);
    return res.status(503).json({ error: 'The inventory database is unavailable.' });
  }
  console.error('Request failed:', err.code || err.name);
  res.status(500).json({ error: 'The request could not be completed.' });
});

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3001);
const server = app.listen(port, host, error => {
  if (error) return;
  console.log('JAVAPRO Inventory listening at http://' + host + ':' + port);
  if (process.connected) process.send('ready');
});
server.once('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? 'Backend port ' + port + ' is already in use. Stop the other server before starting JAVAPRO.'
    : 'Could not start the backend (' + (error.code || error.name) + ').');
  process.exitCode = 1;
  if (process.connected) process.disconnect();
});

let closing = false;
function shutdown(signal) {
  if (closing) return;
  if (!server.listening) {
    server.once('listening', () => shutdown(signal));
    return;
  }
  closing = true;
  console.log('Backend received ' + signal + '. Closing HTTP and database connections.');
  const deadline = setTimeout(() => server.closeAllConnections(), 5000);
  deadline.unref();
  server.close(async error => {
    clearTimeout(deadline);
    try {
      await db.end();
      if (error) throw error;
      console.log('Backend stopped.');
    } catch (failure) {
      console.error('Backend shutdown failed (' + (failure.code || failure.name) + ').');
      process.exitCode = 1;
    } finally {
      if (process.connected) process.disconnect();
    }
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
if (process.send) {
  process.on('message', message => { if (message === 'shutdown') shutdown('development supervisor'); });
  process.once('disconnect', () => shutdown('development supervisor disconnect'));
}
