import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkConnection, databaseIssue, db, transaction } from './db.js';
import { verifyInventorySchema } from './schema.js';
import { admin, authenticate, changePassword, hashPassword, signIn, signOut } from './auth.js';
import { field, HttpError, integer, productInput, username } from './validation.js';
import { insertProduct, stockByProduct, updateProduct } from './products.js';
import { movementInput, postMovement } from './movements.js';
import { commitImport, preview, template } from './imports.js';

const app = express();
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
app.use(helmet({ strictTransportSecurity: process.env.COOKIE_SECURE === 'true' ? undefined : false,
  contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
const api = express.Router();
app.use('/api', api);
api.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
api.use(express.json({ limit: '128kb', strict: true }));
api.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
api.get(['/health', '/health/ready'], async (_req, res) => {
  let connected = false;
  try {
    await checkConnection();
    connected = true;
    await verifyInventorySchema(db);
    res.json({ status: 'ok', database: 'connected', schema: 'ready' });
  } catch (error) {
    console.error('Database readiness:', databaseIssue(error) || error.code || error.name);
    res.status(503).json({ status: 'unavailable', database: connected ? 'connected' : 'unavailable',
      schema: connected ? 'unavailable' : 'unchecked', error: 'The inventory database is unavailable.' });
  }
});
api.post('/session', rateLimit({
  windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again later.' },
}), signIn);
api.use(authenticate);
api.get('/session', (req, res) => res.json(req.user));
api.delete('/session', signOut);
api.put('/account/password', changePassword);

async function rows(res, sql, params = []) {
  const [result] = await db.execute(sql, params);
  res.json(result);
}

api.get('/lookups', async (_req, res) => {
  const [[categories], [locations]] = await Promise.all([
    db.query('SELECT id,name FROM categories ORDER BY name'),
    db.query('SELECT id,name FROM locations ORDER BY name'),
  ]);
  res.json({ categories, locations });
});
for (const table of ['categories', 'locations']) {
  api.post('/' + table, admin, async (req, res) => {
    const name = field(req.body?.name, 'Name', 120);
    const [result] = await db.execute('INSERT INTO ' + table + ' (name) VALUES (?)', [name]);
    res.status(201).json({ id: result.insertId, name });
  });
}

api.get('/products', async (req, res) => {
  const q = field(req.query.q, 'Search', 200, { optional: true });
  const category = req.query.category ? integer(req.query.category, 'Category') : null;
  const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
  const active = req.query.active === 'true';
  const sort = req.query.sort === 'name' ? 'p.name, p.sku' : 'p.sku';
  const filter = "WHERE (? = '' OR LOCATE(?,p.sku) OR LOCATE(?,p.name) OR LOCATE(?,p.machinery)) " +
    'AND (? IS NULL OR p.category_id = ?) AND (? = FALSE OR p.active = TRUE)';
  const params = [q, q, q, q, category, category, active];
  const [[products], [[{ total }]]] = await Promise.all([
    db.execute('SELECT p.id,p.sku,p.name,p.active,c.name AS category,p.machinery FROM products p ' +
      'JOIN categories c ON c.id=p.category_id ' + filter + ' ORDER BY ' + sort + ' LIMIT 25 OFFSET ?', [...params, (page - 1) * 25]),
    db.execute('SELECT COUNT(*) AS total FROM products p ' + filter, params),
  ]);
  res.json({ products, total: Number(total), page });
});
api.get('/products/:id', async (req, res) => {
  const id = integer(req.params.id, 'Product');
  const [[product]] = await db.execute('SELECT p.*, c.name AS category FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=?', [id]);
  if (!product) throw new HttpError(404, 'Product was not found.');
  const [stock] = await db.execute('SELECT l.name AS location,b.quantity FROM stock_balances b JOIN locations l ON l.id=b.location_id ' +
    'WHERE b.product_id=? ORDER BY l.name', [id]);
  res.json({ ...product, stock });
});
api.post('/products', admin, async (req, res) => {
  const [result] = await insertProduct(db, productInput(req.body ?? {}));
  res.status(201).json({ id: result.insertId });
});
api.put('/products/:id', admin, async (req, res) => {
  await updateProduct(integer(req.params.id, 'Product'), req.body ?? {});
  res.sendStatus(204);
});
api.get('/stock', async (req, res) => {
  const location = req.query.location ? integer(req.query.location, 'Location') : null;
  if (!location) return rows(res, stockByProduct + ' ORDER BY p.sku');
  return rows(res, `SELECT p.id,p.sku,p.name,p.reorder_level,COALESCE(b.quantity,0) AS quantity,
    CASE WHEN COALESCE(b.quantity,0)=0 THEN 'Out of Stock' ELSE 'In Stock' END AS status
    FROM products p LEFT JOIN stock_balances b ON b.product_id=p.id AND b.location_id=?
    WHERE p.active=TRUE ORDER BY p.sku`, [location]);
});
api.post('/movements', async (req, res) => {
  const input = movementInput(req.body ?? {});
  if (input.kind === 'opening' && req.user.role !== 'admin') throw new HttpError(403, 'Only administrators can post opening stock.');
  const result = await postMovement(input, req.user.id);
  res.status(result.replayed ? 200 : 201).json(result);
});
api.post('/movements/:id/reverse', admin, async (req, res) => {
  const id = req.params.id;
  if (!/^[1-9]\d{0,19}$/.test(id) || BigInt(id) > 18446744073709551615n) throw new HttpError(400, 'Invalid movement ID.');
  const result = await postMovement(movementInput(req.body ?? {}, id), req.user.id);
  res.status(result.replayed ? 200 : 201).json(result);
});
api.get('/movements', async (req, res) => {
  const page = integer(req.query.page ?? 1, 'Page', { max: 100000 });
  const [result] = await db.execute(`SELECT m.id,m.kind,m.reference,m.reason,m.effective_at,m.created_at,m.reversal_of,
    u.username, r.id AS reversed_by
    FROM stock_movements m JOIN users u ON u.id=m.user_id LEFT JOIN stock_movements r ON r.reversal_of=m.id
    ORDER BY m.id DESC LIMIT 26 OFFSET ?`, [(page - 1) * 25]);
  const movements = result.slice(0, 25);
  const items = new Map(movements.map(movement => [movement.id, []]));
  if (movements.length) {
    const ids = movements.map(movement => movement.id);
    const [lines] = await db.execute(`SELECT x.movement_id,p.sku,l.name AS location,x.quantity_delta
      FROM stock_movement_lines x JOIN products p ON p.id=x.product_id JOIN locations l ON l.id=x.location_id
      WHERE x.movement_id IN (${ids.map(() => '?').join(',')}) ORDER BY x.product_id,x.location_id`, ids);
    for (const line of lines) items.get(line.movement_id).push(line);
  }
  res.json({ movements: movements.map(movement => ({ ...movement, lines: items.get(movement.id) })), hasNext: result.length > 25 });
});
api.get('/dashboard', async (_req, res) => {
  const [[summary], [activity]] = await Promise.all([
    db.query(`SELECT COUNT(*) AS products,
      COALESCE(SUM(CASE WHEN reorder_level IS NOT NULL AND quantity <= reorder_level THEN 1 ELSE 0 END),0) AS needs_reorder,
      COALESCE(SUM(quantity=0),0) AS out_of_stock FROM (${stockByProduct}) totals`),
    db.query('SELECT kind,COUNT(*) AS total FROM stock_movements GROUP BY kind'),
  ]);
  res.json({ ...summary[0], activity });
});
api.get('/reports/reconciliation', async (_req, res) => {
  return rows(res, `SELECT p.sku,p.name,l.name AS location,b.quantity AS balance,
    COALESCE(SUM(x.quantity_delta),0) AS ledger_quantity
    FROM stock_balances b JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id
    LEFT JOIN stock_movement_lines x ON x.product_id=b.product_id AND x.location_id=b.location_id
    GROUP BY b.product_id,b.location_id,p.sku,p.name,l.name,b.quantity ORDER BY p.sku,l.name`);
});

api.get('/imports/template', admin, template);
api.post('/imports/preview', admin, express.raw({
  limit: '2mb', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}), preview);
api.post('/imports/:id/commit', admin, async (req, res) => {
  res.json(await commitImport(integer(req.params.id, 'Import batch'), req.user.id));
});
api.get('/users', admin, (_req, res) => rows(res, 'SELECT id,username,role,active FROM users ORDER BY username'));
api.post('/users', admin, async (req, res) => {
  if (!['admin','staff'].includes(req.body?.role)) throw new HttpError(400, 'Choose a user role.');
  const [result] = await db.execute('INSERT INTO users (username,password_hash,role) VALUES (?,?,?)',
    [username(req.body.username), await hashPassword(req.body.password), req.body.role]);
  res.status(201).json({ id: result.insertId });
});
api.patch('/users/:id', admin, async (req, res) => {
  const id = integer(req.params.id, 'User');
  if (id === req.user.id) throw new HttpError(409, 'Your own account cannot be deactivated here.');
  if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Select an account status.');
  await transaction(async connection => {
    const [result] = await connection.execute('UPDATE users SET active=? WHERE id=?', [req.body.active, id]);
    if (!result.affectedRows) throw new HttpError(404, 'Account was not found.');
    if (!req.body.active) await connection.execute('DELETE FROM sessions WHERE user_id=?', [id]);
  });
  res.sendStatus(204);
});

api.use((_req, _res, next) => next(new HttpError(404, 'API route not found.')));
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist, { maxAge: '1h' }));
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: dist, cacheControl: false }));
}
app.use((err, _req, res, _next) => {
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.type === 'entity.parse.failed' ? 'Invalid request data.' : err.message });
  }
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That record already exists.' });
  if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'A selected record does not exist.' });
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
const server = app.listen(port, host, () => {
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
