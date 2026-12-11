# JAVAPRO Inventory

Raw-material inventory for JAVAPRO. React and Vite provide the workspace, Express serves the API, and MySQL stores the catalogue, balances and posting history.

## Frontend prototype

The current development stage uses fictional industrial materials and a mock administrator profile. Start the prototype from the repository root:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [http://localhost:5173/](http://localhost:5173/). The dashboard opens directly and the `Demo mode` link opens Settings. This mode runs Vite alone. It uses browser storage and works without Express, MySQL, Workbench, a root `.env`, or an administrator account.

- Product Master, categories, storage locations and users support local editing and status changes. Product Search includes material, dimensions and storage location.
- **Main Inventory** shows full-sized balances by location and individual reusable remnants. Use **Stock In → Initial Inventory** for the first receipt at a product and location, and **Stock Out** for releases. **Material Returns** reconciles unused stock, reusable offcuts, scrap, and consumption against issued pieces. Historical Opening Stock entries remain in Movements and reports.
- Stock In, Stock Out, Material Returns and remnant identifiers use automatic references. See the [inventory guide](docs/inventory-management.md), [remnant workflow](docs/remnant-inventory.md) and [reference-numbering guide](docs/reference-numbering.md).
- Excel Import demonstrates file selection, drag and drop, column mapping, validation review and confirmation with illustrative rows. The downloadable CSV is a sample template. Confirmation adds an entry to demo import history. The workbook itself is never parsed and the demo inventory is unchanged by import confirmation.
- Reports provide a print preview and browser printing. Excel and PDF export buttons display placeholder notices. Password changes and account settings are visual placeholders.

The prototype stores changes under the dedicated `javapro.inventory.prototype.v1` browser key. This data is fictional and browser-local. To restore the sample catalogue, transactions, users and preferences, use **Settings → Reset demo data** and confirm.

`npm.cmd run lint`, `npm.cmd run test:prototype`, `node --test frontend/test/material-service.test.js` and `npm.cmd run build:prototype` verify the frontend. The prototype build is written to `frontend/dist-prototype`.

## Integrated setup on Windows

Authentication, administrator setup, real Excel imports, Express changes and database work are paused for the prototype stage. The integrated setup below is available when development resumes.

Use Node.js 24 or later and standalone MySQL Community Server. This setup was tested with MySQL 26.10 and mysql2 3.26.5. MySQL Configurator can install MySQL as a Windows service. Check it with `Get-Service '*mysql*'`. In Workbench, create a **Standard TCP/IP** connection to `127.0.0.1:3306`. The Windows service runs independently of Workbench. [MySQL installation](https://dev.mysql.com/doc/refman/26.10/en/windows-installation.html) · [Workbench TCP/IP setup](https://dev.mysql.com/doc/workbench/en/wb-mysql-connections-methods-standard.html)

For a **new** installation, create the schema first using your Workbench administrative connection:

```sql
CREATE DATABASE javapro CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

In Workbench **Users and Privileges**, create the application account `javapro` for the local host using `caching_sha2_password` and a private password. Give it access only to the `javapro` schema. Runtime access requires `SELECT`, `INSERT`, `UPDATE` and `DELETE`. Use a maintenance account with schema permissions for migrations. For an existing installation, verify the existing database and account in Workbench and keep their records and credentials.

Copy `.env.example` to `.env` only if `.env` is absent. Set `DB_NAME=javapro`, `DB_USER=javapro`, and the account password there. Use a quoted dotenv value if it contains a literal `#`. The backend loads the root file regardless of its working directory. Process environment variables take precedence. Key and CA paths are relative to the repository root unless absolute.

### Trusted RSA public key

For the local MySQL connection, set `DB_SERVER_PUBLIC_KEY=mysql-public-key.pem`. In the administrative Workbench connection, find the server's configured public key:

```sql
SELECT @@datadir, @@caching_sha2_password_public_key_path;
SHOW STATUS LIKE 'Caching_sha2_password_rsa_public_key';
```

Use the trusted RSA public key returned by that connection, or copy the configured public key file. If Windows restricts access to the Data directory, use an elevated PowerShell window **once** to copy the public key. For the current installation:

```powershell
Copy-Item -LiteralPath 'C:\Users\Windows\Desktop\mysql_workbench\Data\public_key.pem' -Destination 'C:\Users\Windows\Desktop\Javapro_website\mysql-public-key.pem'
```

Return to a normal PowerShell window for Node and VS Code. Use only the public PEM file, and leave the data directory permissions and the server private key in place. `.env` and the workspace key copy are excluded from Git. For a remote database, configure `DB_TLS_CA` and use the server hostname on its certificate. [MySQL RSA authentication](https://dev.mysql.com/doc/refman/26.10/en/caching-sha2-pluggable-authentication.html)

### One-time verification and administrator setup

```powershell
npm.cmd ci
npm.cmd run db:check
```

`db:check` verifies the database connection, selected schema, inventory tables, primary and required unique keys, and opening import columns. On an empty database, run `npm.cmd run db:migrate` and then rerun the check. A database with both SQL migrations already applied through Workbench can run the app as-is. To reconcile migration history, `npm.cmd run db:migrate` verifies the existing schema before recording the migrations. It creates only absent initial tables and runs migration 002 only when the original `import_batches.products` definition is present. If the check reports a schema mismatch, compare `SHOW CREATE TABLE` with the migration SQL before changing the database.

Create the initial administrator from a normal PowerShell terminal. Enter a password of 12 to 128 characters at the masked prompt:

```powershell
$env:ADMIN_USERNAME = 'admin'
$inventoryAdminInput = Read-Host 'New JAVAPRO administrator password' -AsSecureString
try {
    $env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $inventoryAdminInput).Password
    npm.cmd run db:admin
} finally {
    Remove-Item Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
    Remove-Variable inventoryAdminInput -ErrorAction SilentlyContinue
}
```

The command checks the selected database, hashes the password and creates one active administrator. An existing username is rejected with its account intact. Remove any stale `ADMIN_PASSWORD` line from your local `.env` after bootstrapping.

### Resume integrated development

```powershell
Set-Location 'C:\Users\Windows\Desktop\Javapro_website'
npm.cmd run dev:full
```

Stop the prototype before starting integrated mode on the same port. `dev:full` selects integrated mode, starts Vite and Express, and opens the existing sign-in flow at [http://localhost:5173/](http://localhost:5173/). Vite proxies `/api` to Express on port 3001, and Ctrl+C stops both processes. Start Express separately with `npm.cmd run dev:backend` if needed. To run the integrated Vite frontend separately, set `$env:VITE_APP_MODE = 'integrated'` in that terminal before `npm.cmd run dev:frontend`. Clear the shell setting with `Remove-Item Env:VITE_APP_MODE` to return to the default, or explicitly select `prototype`. `npm.cmd run build` defaults to the integrated production build.

`/api/health/live` checks the HTTP process. `/api/health/ready` through Vite or Express checks the MySQL connection and inventory schema. A database or schema problem returns HTTP 503 with diagnostic details in the backend terminal.

| Symptom | What to check |
| --- | --- |
| `ECONNREFUSED 127.0.0.1:3001` | Run the combined command and check the `[backend]` lines. If the backend reports an occupied port, stop the previous Express process in its terminal. |
| `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` | Configure the readable, trusted MySQL RSA public key, or configure verified TLS using the CA. |
| `ENOENT` | Check the configured public key or CA path. Relative paths start at the repository root. |
| `Access is denied` reading a key | Use the one-time elevated public key copy or the trusted Workbench export. |
| `Access denied for user` | Verify the dedicated account, its host entry, private password and schema grants in Workbench. If the server keys rotated, refresh the trusted public key. |
| `Unknown database` | Confirm `DB_NAME=javapro` matches the existing Workbench schema. Create it only for a new installation. |
| Table does not exist | Run `npm.cmd run db:check` and review the migration diagnostics. |
| `Use a password with 12 to 128 characters` | Re-run the masked administrator setup with a compliant password. |

## Excel cutover

1. Create categories and locations and choose the cutover date. Decide which stock activity is already represented in the opening snapshot.
2. In **Excel Import**, download the **Products** template, map the source workbook columns to it, and keep SKUs as text. Preview, correct flagged rows, then confirm. Imports insert new products and flag existing SKUs. Dimensions use millimetres and stock uses whole pieces.
3. Download the **Opening Stock** template. Enter the product SKU, location, and opening quantity for each balance. Select the cutover date, preview the workbook and confirm. This posts one movement for the batch and requires the affected product/location pairs to have no prior movements. Individual opening entries are available on the **Opening Stock** page.
4. Verify counts by SKU and location in **Reports → Stock reconciliation** before operators start posting live receipts and issues. Retain the approved source workbook and reconcile totals against it. Historical Excel transactions that predate and are included in the chosen snapshot remain in the workbook archive.

The template supports up to 2,000 rows per workbook. The application stages valid data on the server and confirms all rows together. An identical committed workbook and cutover date cannot post twice. Actual JAVAPRO workbook mappings and cutover totals need verification against the original files.

## Posting rules

- Opening Stock and reversals require an administrator. Inventory staff can post Stock In and Stock Out.
- Each posted movement has an actor, a timestamp, a type and one or more signed quantity lines. An administrator can reverse a posting once with a reason. A reversal that would make any balance negative is rejected.
- A posting updates the ledger and balance together. Whole requests fail when any line is short. Using the same request ID and payload returns the original posting.
- Reorder levels apply to the product total across locations. A zero balance displays **Out of Stock**. A positive balance at or below its configured threshold displays **Low Stock**. Archived products remain visible in history.

## Verification and deployment

`npm test` runs the validation and Excel parser tests. To run the MySQL integration and responsive browser tests, start a disposable instance with migrated tables, set `INVENTORY_TEST_URL` and the test administrator environment variables, then run `npm test` and `npm run test:e2e`. Install a matching Chromium build with `npx playwright install chromium` if needed. These tests create synthetic records.

The Dockerfile builds the UI and packages the Express server. For live use, connect it to the provisioned MySQL database, run the migrations, set `COOKIE_SECURE=true`, and serve through HTTPS. Set `TRUST_PROXY=true` only when exactly one trusted proxy connects to the app. Use `/api/health/ready` as a readiness check. Before cutover, verify the real workbook, practice restoring a database backup, and confirm administrator and staff sign-in on the deployment host.
