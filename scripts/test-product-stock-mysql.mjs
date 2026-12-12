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
  import_batches: 'INSERT (digest,source_name,user_id,payload,kind), UPDATE (status,approved_by_user_id,approved_at,committed_at,payload)',
  import_batch_rows: 'INSERT (batch_id,sheet_name,source_row_number,raw_json,product_id,location_id,exported_quantity,uploaded_quantity,baseline_balance_version,adjustment_quantity,validation_status,validation_message), UPDATE (validation_status,posted_movement_line_id)',
  categories: 'INSERT (name), UPDATE (name, active)',
  locations: 'INSERT (name), UPDATE (name,active)',
  stock_alerts: 'INSERT (product_id,alert_type), UPDATE (alert_type,revision,last_changed_at,resolved_at)',
  stock_alert_reads: 'INSERT (alert_id,user_id,read_revision), UPDATE (read_revision,read_at)',
  products: 'INSERT (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level), UPDATE (sku,name,category_id,default_location_id,description,material_form,material_grade,stock_unit,remnant_tracking_enabled,length_mm,width_mm,height_mm,diameter_mm,thickness_mm,wall_thickness_mm,second_leg_mm,machinery,unit_cost,reorder_level,active,updated_at)',
  users: 'INSERT (username,password_hash,role,display_name), UPDATE (active,password_hash,updated_at)',
  sessions: 'INSERT (expires_at,token_hash,user_id), DELETE',
  reference_sequences: 'INSERT (sequence_key,next_value), UPDATE (next_value)',
  stock_balances: 'INSERT (location_id,product_id,quantity,has_movement,version), UPDATE (quantity,has_movement,version)',
  stock_movements: 'INSERT (kind,request_id,request_hash,transaction_code,user_id,reference,reason,effective_at,created_at,reversal_of,remarks,customer_reference)',
  stock_movement_lines: 'INSERT (movement_id,product_id,location_id,quantity_delta,stock_before,stock_after)',
  audit_events: 'INSERT (actor_user_id,action,entity_type,entity_id,before_json,after_json,occurred_at)',
  material_returns: 'INSERT (reference_no,source_stock_out_id,posting_movement_id,processed_by_user_id,purpose,effective_at)',
  material_issue_units: 'INSERT (source_movement_line_id,piece_number,specification_json), UPDATE (unit_status)',
  material_return_lines: 'INSERT (return_id,source_movement_line_id,source_remnant_issue_event_id,issued_unit_id,destination_location_id,quantity,disposition)',
  remnants: 'INSERT (remnant_code,product_id,source_return_line_id,location_id,status,parent_remnant_id), UPDATE (status,location_id,updated_at)',
  remnant_geometries: 'INSERT (remnant_id,shape,length_mm,width_mm,thickness_mm,usable_area_mm2,usable_length_mm,geometry_json,geometry_hash)',
  material_events: 'INSERT (remnant_id,movement_id,actor_user_id,event_type,from_location_id,to_location_id,remarks)',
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
  await root.query(`CREATE TRIGGER product_stock_test_alert_failure BEFORE INSERT ON audit_events FOR EACH ROW
    BEGIN
      IF NEW.action='stock_movement.posted' AND JSON_UNQUOTE(JSON_EXTRACT(NEW.after_json,'$.reason'))='Force alert rollback' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only failure after alert changes';
      END IF;
    END`);
  await root.query(`CREATE TRIGGER product_stock_test_sync_failure BEFORE UPDATE ON import_batches FOR EACH ROW
    BEGIN
      IF NEW.status='committed' AND OLD.source_name='rollback-sync.xlsx' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only synchronization failure';
      END IF;
    END`);
  await root.query(`CREATE TRIGGER product_stock_test_failure BEFORE INSERT ON stock_movement_lines FOR EACH ROW
    BEGIN
      IF EXISTS(SELECT 1 FROM products WHERE id=NEW.product_id AND sku='TEST-ROLLBACK-RECEIPT') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only movement line write failure';
      END IF;
    END`);
  await root.query(`CREATE TRIGGER product_stock_test_issue_failure BEFORE INSERT ON material_issue_units FOR EACH ROW
    BEGIN
      IF NEW.piece_number=2 AND JSON_UNQUOTE(JSON_EXTRACT(NEW.specification_json,'$.sku'))='TEST-RECEIPT' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only material issue write failure';
      END IF;
    END`);
  await root.query(`CREATE TRIGGER product_stock_test_return_failure BEFORE UPDATE ON material_issue_units FOR EACH ROW
    BEGIN
      IF NEW.unit_status='returned_full' AND EXISTS(SELECT 1 FROM material_return_lines x
        JOIN material_returns r ON r.id=x.return_id WHERE x.issued_unit_id=NEW.id AND r.purpose='Test return rollback') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only return status write failure';
      END IF;
    END`);
  await root.query(`CREATE TRIGGER product_stock_test_remnant_failure BEFORE INSERT ON material_events FOR EACH ROW
    BEGIN
      IF NEW.remarks='Test geometry rollback' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test-only remnant event failure';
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
      DB_SERVER_PUBLIC_KEY_SHA256: '', DB_TLS_CA: '', COOKIE_SECURE: 'false',
      INVENTORY_BASELINE_KEY: randomBytes(32).toString('hex'), JAVAPRO_PRODUCT_STOCK_MYSQL: '1' },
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
