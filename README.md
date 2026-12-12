# JAVAPRO Inventory

Raw-material inventory for JAVAPRO. React and Vite provide the workspace, Express serves the API, and MySQL stores the catalogue, balances and posting history.

## Start the application

Use a current patch of Node.js 24 LTS (recommended) or 26 LTS. From the checkout root in PowerShell:

```powershell
& .\scripts\setup.ps1
npm.cmd run doctor
npm.cmd run dev
```

Open [http://localhost:5173/](http://localhost:5173/) and sign in to the live database-backed application. The command starts both Vite and Express. Existing browser-stored records from earlier development are ignored. A failed backend request shows an error with a retry option, and unfinished workflows show their integration status.

The setup script installs locked dependencies, creates a root `.env` only when absent, and runs read-only database checks. Configure your dedicated MySQL account and trusted RSA key or TLS CA for the intended instance. [Multi-device development setup](docs/multi-device-development-setup.md)

## Stage 4 database verification and account setup on Windows

The backend verifies the existing `javapro_inventory` database using the application account. Stages 4.2 and 4.3 open the account, catalogue, and lookup routes. Stage 4.3.1 adds verified, authenticated reads for recorded balances, movement history, dashboard activity and stock reconciliation. Transaction, remnant, import, customer, notification and other later-stage writes remain unavailable.

MySQL Configurator can install MySQL Community Server as a Windows service. Check it with `Get-Service '*mysql*'`. For local MySQL, configure a **Standard TCP/IP** Workbench connection to the intended local endpoint, typically `127.0.0.1:3306`. [MySQL installation](https://dev.mysql.com/doc/refman/26.10/en/windows-installation.html) · [Workbench TCP/IP setup](https://dev.mysql.com/doc/workbench/en/wb-mysql-connections-methods-standard.html)

Copy `.env.example` to `.env` only if `.env` is absent. Use `DB_NAME=javapro_inventory`, `DB_USER=javapro`, and the existing private account password. Use a quoted dotenv value if it contains a literal `#`. The backend loads the root file regardless of its working directory. Process environment variables take precedence. Key and CA paths are relative to the repository root unless absolute.

Schema verification uses the `SELECT` grant for the existing `javapro_inventory` schema. Inventory write grants and schema changes are reviewed separately. See the [Stage 4.1 compatibility report](docs/stage-4-1-database-compatibility.txt).

### Trusted RSA public key

Use `DB_SERVER_PUBLIC_KEY_FILE` for a trusted local MySQL RSA key. The older `DB_SERVER_PUBLIC_KEY` setting still accepts a path. For a remote database or production, configure `DB_TLS_CA` and use the server hostname on its certificate. The setup guide covers exporting, importing, and verifying the trusted public key. [Trusted MySQL key or CA](docs/multi-device-development-setup.md#trust-the-intended-mysql-server)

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
npm.cmd run dev
```

The default development command and `dev:full` both start the live workspace. Vite proxies `/api` to Express on port 3001, and Ctrl+C stops both processes. Use `npm.cmd run dev:frontend` only when Express is already running. Use `npm.cmd run build` for the production frontend.

Database or schema problems return HTTP 503. The backend terminal provides more specific diagnostics.

### Product Master, inventory, categories, and storage locations

Signed-in users can open Product Master, Inventory, and Product Search. Administrators review confirmations before creating products, editing specifications, or changing active status. When creating a product, enter a whole-number Quantity and select a default storage location to record an automatic Stock In. Quantity defaults to zero. Editing a product cannot change its stock balance. Categories and storage locations use status changes that retain existing product relationships.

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

Dashboard counts and charts use verified API data. Main Inventory shows registered products, their recorded balances, and uninitialized stock status. Stock In History and Movements use the same receipt entries. Reports can export stock reconciliation as CSV when there are results. Manual stock posting, reversals, transfers, adjustments, returns, remnants, notifications, customers, Excel imports, and workbook report export remain gated. See the [product quantity and Stock In report](docs/product-quantity-stock-in-report.md).

## Verification and deployment

`npm.cmd test` runs backend validation, authentication, catalogue and inventory-read tests. The older write-capable integration test requires a separate legacy harness and must never be targeted at the live database. Frontend checks use `npm.cmd run lint`, `npm.cmd run build` and the integrated Playwright suites. Run `npm.cmd run db:transition:verify` with the masked password procedure in the transition report for live browser and catalogue verification.

The Dockerfile builds the frontend and packages Express. The server requires `DB_NAME=javapro_inventory` and checks the provisioned schema without applying migrations. For HTTPS deployments, set `COOKIE_SECURE=true`. Keep the operational readiness endpoint at HTTP 503 until the gated workflows are integrated.
