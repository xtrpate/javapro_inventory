# JAVAPRO Inventory

Raw-material inventory for JAVAPRO. React and Vite provide the workspace, Express serves the API, and MySQL stores the catalogue, balances and posting history.

## Start the application

Run these commands from the repository root:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [http://localhost:5173/](http://localhost:5173/) and sign in to the live database-backed application. The command starts both Vite and Express. Existing browser-stored records from earlier development are ignored. A failed backend request shows an error with a retry option, and unfinished workflows show their integration status.

## Stage 4 database verification and account setup on Windows

The backend verifies the existing `javapro_inventory` database using the application account. Stages 4.2 and 4.3 open the account, catalogue, and lookup routes. Stage 4.3.1 adds verified, authenticated reads for recorded balances, movement history, dashboard activity and stock reconciliation. Transaction, remnant, import, customer, notification and other later-stage writes remain unavailable.

Use Node.js 24 or later and standalone MySQL Community Server. This setup was tested with MySQL 26.10 and mysql2 3.26.5. MySQL Configurator can install MySQL as a Windows service. Check it with `Get-Service '*mysql*'`. In Workbench, create a **Standard TCP/IP** connection to `127.0.0.1:3306`. The Windows service runs independently of Workbench. [MySQL installation](https://dev.mysql.com/doc/refman/26.10/en/windows-installation.html) · [Workbench TCP/IP setup](https://dev.mysql.com/doc/workbench/en/wb-mysql-connections-methods-standard.html)

Copy `.env.example` to `.env` only if `.env` is absent. Use `DB_NAME=javapro_inventory`, `DB_USER=javapro`, and the existing private account password. Use a quoted dotenv value if it contains a literal `#`. The backend loads the root file regardless of its working directory. Process environment variables take precedence. Key and CA paths are relative to the repository root unless absolute.

Schema verification uses the `SELECT` grant for the existing `javapro_inventory` schema. Inventory write grants and schema changes are reviewed separately. See the [Stage 4.1 compatibility report](docs/stage-4-1-database-compatibility.txt).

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

### Verify the existing schema

```powershell
npm.cmd ci
npm.cmd run db:check
```

`db:check` compares all 21 live table definitions with the [verified schema contract](database/schema/javapro_inventory.sql), then reports the recorded migration count and whether an active administrator exists. Treat the contract as reference SQL. The historical migration command is disabled for `javapro_inventory`. Use `npm.cmd run dev:backend` to check the API endpoints.

| Endpoint | Status on the verified Stage 4.1 database |
| --- | --- |
| `/api/health/live` | HTTP 200 when Express is serving requests |
| `/api/health/database` | HTTP 200 after the database connection and schema checks pass |
| `/api/health/ready`, `/api/health` | HTTP 503 while stock workflow integration is pending |

If a schema definition changes, review its impact on the backend before updating the reference contract. Keep maintenance credentials separate from the application account.

### Create the first administrator

Run these grants in an administrative MySQL Workbench connection to authorize account and session changes for the existing application account. Keep the schema-level `SELECT` grant for connection verification and authentication lookups.

```sql
GRANT INSERT (username, password_hash, role, active, display_name),
      UPDATE (active, password_hash, updated_at)
ON `javapro_inventory`.`users` TO 'javapro'@'localhost';

GRANT INSERT (token_hash, user_id, expires_at), DELETE
ON `javapro_inventory`.`sessions` TO 'javapro'@'localhost';
```

Create the initial account from the repository root in PowerShell. Enter a password of 12 to 128 characters at the masked prompt.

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

The command verifies the selected schema, then hashes the password and creates the initial active administrator. It rejects an existing username and refuses a second bootstrap when an active administrator already exists. Remove any stale `ADMIN_PASSWORD` line from your local `.env` after bootstrapping.

For an existing administrator whose stored hash has an incompatible format, use the [masked recovery and live verification procedure](docs/stage-4-2-authentication-report.txt). It targets the account by both ID and username.

### Launch the integrated interface

```powershell
Set-Location 'C:\Users\Windows\Desktop\Javapro_website'
npm.cmd run dev:full
```

The default development command and `dev:full` both start the live workspace. Vite proxies `/api` to Express on port 3001, and Ctrl+C stops both processes. Use `npm.cmd run dev:frontend` only when Express is already running. Use `npm.cmd run build` for the production frontend.

Database or schema problems return HTTP 503. The backend terminal provides more specific diagnostics.

### Product Master, categories, and storage locations

Signed-in users can open Product Master and Product Search. Administrators can create products, edit specifications, and activate or deactivate catalogue entries. Categories and storage locations use soft status changes that retain existing product relationships. A default storage location is optional. Product Master accepts metadata fields. Stock quantity changes belong to the stock posting workflows.

`npm.cmd run db:catalogue:verify` compares the authenticated catalogue API and browser with the live imported rows. Use the masked password procedure in the [Stage 4.3 catalogue report](docs/stage-4-3-catalog-report.txt).

| Symptom | What to check |
| --- | --- |
| `ECONNREFUSED 127.0.0.1:3001` | Run the combined command and check the `[backend]` lines. If the backend reports an occupied port, stop the previous Express process in its terminal. |
| `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` | Configure the readable, trusted MySQL RSA public key, or configure verified TLS using the CA. |
| `ENOENT` | Check the configured public key or CA path. Relative paths start at the repository root. |
| `Access is denied` reading a key | Use the one-time elevated public key copy or the trusted Workbench export. |
| `Access denied for user` | Verify the dedicated account, its host entry, private password and schema grants in Workbench. If the server keys rotated, refresh the trusted public key. |
| `Unknown database` | Confirm `DB_NAME=javapro_inventory` matches the existing Workbench schema. |
| Table does not exist | Run `npm.cmd run db:check` and review the schema-contract diagnostic. |
| `Use a password with 12 to 128 characters` | Re-run the masked administrator setup with a compliant password. |

## Current workflow availability

Dashboard counts and charts use verified API data. Inventory shows recorded balance rows only. The Reports page shows stock reconciliation and can export it as CSV when there are results. Reorder metrics, intake and issue posting, reversals, transfers, adjustments, disposal, returns, remnants, notifications, customers, Excel imports, and workbook report export remain pending. See the [Stage 4.3.1 transition report](docs/stage-4-3-1-live-data-transition-report.txt).

## Verification and deployment

`npm.cmd test` runs backend validation, authentication, catalogue and inventory-read tests. The older write-capable integration test requires a separate legacy harness and must never be targeted at the live database. Frontend checks use `npm.cmd run lint`, `npm.cmd run build` and the integrated Playwright suites. Run `npm.cmd run db:transition:verify` with the masked password procedure in the transition report for live browser and catalogue verification.

The Dockerfile builds the frontend and packages Express. The server requires `DB_NAME=javapro_inventory` and checks the provisioned schema without applying migrations. For HTTPS deployments, set `COOKIE_SECURE=true`. Keep the operational readiness endpoint at HTTP 503 until the gated workflows are integrated.
