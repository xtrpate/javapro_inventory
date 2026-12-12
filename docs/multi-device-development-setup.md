# Multi-device development setup

## Set up a new checkout

1. Clone the existing GitHub repository to any writable directory and open that checkout in a normal PowerShell terminal. Git transfers source and reviewed schema files. Each MySQL instance keeps its own records, server keys, application account, and grants.
2. Install a current patch of **Node.js 24 LTS**, the default in `.nvmrc` and the Docker image. The repository also supports Node.js 26 LTS. Check with `node --version` and `npm.cmd --version`. [Node.js release schedule](https://nodejs.org/en/about/previous-releases)
3. Run `& .\scripts\setup.ps1`. The script finds the checkout from its location, runs `npm.cmd ci` using the root workspace lockfile, and prompts for a masked database password when creating a new root `.env`. It preserves an existing file. It then runs read-only diagnostics. If a local policy blocks the script, follow the manual commands below under the organization's PowerShell policy.
4. Obtain the dedicated application account and either the local instance's trusted RSA public key or a verified TLS CA. See the provisioning steps below.
5. Run `npm.cmd run doctor`, then `npm.cmd run dev`. Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/) with the default ports.

For manual setup, run `npm.cmd ci` at the repository root. Copy `.env.example` to `.env` only when `.env` is absent, then edit it privately. Typical dotenv passwords containing `#` need quotes. OS-provided process settings take precedence and are useful for secrets containing characters that are difficult to quote. Save the file as UTF-8. Preserve the existing lockfile and use registry access approved for your organization.

### Environment contract

The backend locates the root `.env` from its module. Working from the backend folder with `npm.cmd run check`, from the frontend folder with `npm.cmd run dev`, or invoking a script by path from another drive uses the same project root. Environment paths can be absolute or relative to that root, including Windows paths containing spaces. One relative path per machine-specific key or certificate is usually enough.

| Setting | Use |
| --- | --- |
| `DB_ENV` | `development` by default, `integration` for explicitly isolated legacy test tooling, or `production`. With `NODE_ENV=production`, use `production`. |
| `DB_HOST`, `DB_PORT` | Database endpoint. Local defaults are `127.0.0.1` and `3306`. For verified TLS use the server hostname on its certificate. |
| `DB_NAME` | The live application requires `javapro_inventory`. Isolated legacy tooling requires `javapro_inventory_test` or a name beginning with `javapro_inventory_test_`. |
| `DB_USER`, `DB_PASSWORD` | Dedicated MySQL application account and secret. The legacy test account must be `javapro_test` or start with `javapro_test_`. |
| `DB_SERVER_PUBLIC_KEY_FILE` | Trusted RSA public PEM file for loopback MySQL. `DB_SERVER_PUBLIC_KEY` is the older path alias. Set only one. |
| `DB_SERVER_PUBLIC_KEY_SHA256` | Optional trusted expected RSA fingerprint. Use 64 hexadecimal characters of SHA-256 over the SubjectPublicKeyInfo DER representation. |
| `DB_TLS_CA` | Absolute or project-relative path to a trusted PEM CA bundle. Required for remote and production databases. Clear both RSA path settings and the RSA fingerprint when using TLS. |
| `HOST`, `PORT` | Express bind address and port. Defaults are `127.0.0.1` and `3001`. Vite uses the corresponding address for its development API proxy. |
| `FRONTEND_PORT` | Vite listens on loopback, port `5173` by default. |
| `COOKIE_SECURE`, `TRUST_PROXY` | Use secure cookies for HTTPS. Only enable trust proxy for the controlled reverse proxy configuration this application expects. |

Keep `.env`, DB backups, keys, and certificates outside version control. The `.local` directory is ignored. Use a separate `.env` per checkout or inject settings for the target machine through the process environment.

## Trust the intended MySQL server

Use an administrative Workbench connection already trusted for the specific instance, a local server console, or an independently verified TLS connection. With the required access, ask the DBA to run these read-only commands. [MySQL caching SHA-2 authentication](https://dev.mysql.com/doc/refman/8.4/en/caching-sha2-pluggable-authentication.html)

```sql
SELECT @@datadir, @@caching_sha2_password_public_key_path;
SHOW STATUS LIKE 'Caching_sha2_password_rsa_public_key';
```

Export the full public PEM value as UTF-8 or have the DBA copy the configured **public** file from the server to a readable trusted location. If Windows protects the MySQL Data directory, have an authorized administrator copy the public file. Keep directory permissions and the server private key in place. Confirm the instance identity and public key fingerprint through a trusted channel. With OpenSSL on a trusted machine, calculate the fingerprint with:

```powershell
openssl pkey -pubin -in 'server-public.pem' -outform DER -out 'server-public.der'
(Get-FileHash -LiteralPath 'server-public.der' -Algorithm SHA256).Hash
```

In the repository, import the trusted file with the fingerprint obtained independently:

```powershell
npm.cmd run db:key:import -- 'path to server-public.pem' '<trusted SHA-256 hex>'
```

The importer validates the RSA format, matches the fingerprint, and writes `.local/mysql-public-key.pem` only if the destination is absent. Set `DB_SERVER_PUBLIC_KEY_FILE=.local/mysql-public-key.pem` and optionally set the expected fingerprint. An existing valid local key can be used directly. The diagnostic prints the key path and fingerprint. When authenticated MySQL publishes its caching SHA-2 public key, the database check compares it with the configured key as well. Never use an unverified network response to establish trust.

For a shared development database or future production environment, obtain the CA bundle from the organization or provider, set `DB_TLS_CA`, and connect over the approved private network or VPN. Certificate chain and hostname validation are enforced. Password exchange uses trusted TLS. Keep MySQL off the public internet.

## Provision a separate database with approval

- **Empty local schema**. An authorized DBA creates an empty `javapro_inventory` on the intended local instance. Use the reviewed [schema contract](../database/schema/javapro_inventory.sql) as reference for an approved dependency-ordered deployment or a reviewed schema-only export. Inspect the target, foreign-key order, collation, and the complete SQL before running it. Run `npm.cmd run db:check` afterward.
- **Approved backup**. Review the target, included tables, `USE` statements, DDL, and any replace/drop statements before a DBA restores into a new or isolated target. Export the authorized business data and preserve IDs and foreign-key relationships. Exclude `users`, `sessions`, and sensitive authentication data from cross-machine exports. If related tables reference users, review how the restore will preserve those relationships before importing anything. Keep source and destination independent until verified.
- **Dedicated application account and grants**. The DBA creates a host-specific MySQL account and supplies the secret privately. The approved read-only baseline is `SELECT` on the intended schema. Review the [authentication grants](../README.md#create-the-first-administrator) and the [catalogue permissions](stage-4-3-catalog-report.txt) for currently supported writes. Use maintenance credentials separately and grant only approved capabilities. The setup script does no account provisioning.
- **Historical migrations**. Keep them for an explicit isolated legacy environment. After reviewing both migration files and backing up the intended test target, a maintainer may run `npm.cmd run db:migrate` on loopback with `DB_ENV=integration`, a `javapro_inventory_test*` schema, and the matching dedicated `javapro_test*` account. The current live schema is verified by `db:check` and does not run these historical scripts.
- **Isolated integration tests**. Use a separate disposable legacy harness and an account granted access only to its test schema. The write suite requires `INVENTORY_LEGACY_TEST_URL`, `INVENTORY_LEGACY_TEST_PASSWORD`, and optionally `INVENTORY_LEGACY_TEST_USERNAME`. Before sending login or write requests, it requires the harness's `/api/health/test-database` to attest `environment`, `database`, and MySQL `account` from the verified test connection. The normal live server does not expose this endpoint. The general browser test URL cannot trigger the legacy write suite.
- **Application administrator**. After confirming the schema and reviewed permissions, use the [masked bootstrap](../README.md#create-the-first-administrator) for a new installation or the [masked recovery procedure](stage-4-2-authentication-report.txt) for an active administrator with an incompatible hash. Use an authorized existing account on a shared development instance.

Setup and diagnostics do not import or synchronize data, change credentials or grants, initialize stock, or run migrations.

## Start and diagnose

- From the root, `npm.cmd run dev` supervises Vite and Express and stops its own processes on Ctrl+C. `npm.cmd run dev:full` remains an alias. To run either separately, use `npm.cmd run dev:frontend` or `npm.cmd run dev:backend`. The frontend calls the same-origin `/api` path and receives no DB credentials.
- `npm.cmd run doctor` reports the detected checkout, Node/npm, dependencies, root dotenv, required setting presence, database endpoint, key or TLS state, DB authentication, schema compatibility, port availability, and running HTTP health. From a subdirectory, invoke the script using its path, such as `node ../scripts/doctor.mjs`. Occupied default ports can mean an existing healthy server. Use its URL, stop it in its own terminal, or set different ports.
- `/api/health/live` confirms Express is responding. `/api/health/database` checks authenticated connectivity and the schema contract. `/api/health/ready` also checks grants for supported writes, administrator and session prerequisites, Excel signing, and production cookie configuration. Deferred capabilities appear under `unsupported`. A failing required capability returns HTTP 503.
- After changing MySQL grants, refresh the backend connections before rechecking readiness. If a grant appears in MySQL yet readiness still returns HTTP 503, have the database administrator verify the effective permissions for the application account.

## Excel baseline signing

Run `node scripts/configure-excel-key.mjs` from the project root to provision a missing local key into the ignored root `.env` without printing it. New environments created through the setup helper already receive a random key. The command preserves an existing configured key.

For deployment, generate 32 random bytes with your approved secret manager or Node's `crypto.randomBytes(32)` and store the 64-character hexadecimal encoding as `INVENTORY_BASELINE_KEY`. Supply it directly through the deployment secret provider to every authorized instance. Never put the value in build arguments, shell history, reports, or Git. Keep production, test, and personal development keys separate. A missing or invalid key prevents production startup and makes signed Excel operations unavailable in development.

For rotation, pause synchronization, replace the key in the secret provider, and restart all participating instances together. Any workbook or staged proposal signed by the retired key requires a fresh signed export, preview, and approval. Reapply only intended changes against current stock. Previously committed batches and history remain available. Reports exported from the Reports page are unsigned.

| Diagnostic | Resolution |
| --- | --- |
| Missing or unreadable key | Check the resolved path in `doctor` and provision the correct server public PEM in a location the application can read. |
| Invalid PEM or fingerprint mismatch | Obtain a fresh copy and trusted fingerprint for this instance. A single trailing NUL after a Windows-exported PEM is accepted. Truncated PEM, other key types, embedded NULs and mismatched fingerprints fail. |
| Conflicting trust settings | Use one RSA path setting for loopback or `DB_TLS_CA` for verified TLS. Clear stale environment overrides. |
| MySQL not responding | Check the service and endpoint. Windows can show MySQL services with `Get-Service '*mysql*'`. On a shared instance, check the private-network connection and approved endpoint. |
| Account access denied | Confirm the dedicated MySQL account, host authorization, password, trusted key and schema grants with the DBA. The application website account is separate. |
| Unknown database or schema mismatch | Confirm the selected instance in Workbench and inspect the approved schema or backup. Compare with `db:check`; review changes before applying them. |
| TLS identity or chain error | Verify the certificate hostname and the trusted CA chain. Ask the DBA to correct expired or mismatched certificates. |
| Clean install fails | Use an approved npm registry and a writable npm cache. Keep the locked dependencies. |

For future cloud deployment, use a private MySQL network, verified TLS with the provider CA, independently managed secrets, a least-privilege account, and an HTTPS reverse proxy. Keep schema checks and operational readiness separate. Test restores on isolated instances before relying on backups.

## Verification on December 12, 2026 (Singapore)

The configured public key on this computer was a readable, valid RSA PEM with a NUL byte appended after its footer. The previous format check rejected the byte before MySQL authentication. The updated parser accepts that export, validates the key type and encoding, and can compare trust fingerprints. The existing root `.env` and public key file were preserved. A connection test using a different valid RSA public key failed the live server fingerprint check.

The host ran Node.js 26.14.0, npm 11.21.3, and the running MySQL 26.10.0 service. A clean `npm ci` installed 368 packages in a temporary checkout path containing spaces. The database check authenticated the existing account and verified all 21 schema definitions. A fresh Vite and Express run used alternate ports and a working directory containing spaces, served the browser sign-in page, returned HTTP 200 for liveness and database health, and returned the expected HTTP 503 for operational readiness. The occupied default ports were detected, and the existing servers were left running.

| Live inventory check | Actual |
| --- | ---: |
| Registered products / distinct SKUs | 366 / 366 |
| Categories / storage locations | 9 / 8 |
| Classified / Uncategorized products | 348 / 18 |
| Products assigned a default storage location | 348 |
| Remnant-enabled products | 1 |
| Recorded stock balances / movements | 0 / 0 |

All supplied catalogue counts matched. The production inventory reader matched all 366 IDs, exact SKUs, and names across pagination in a read-only MySQL check. Full-row fingerprints matched before and after for products, categories, locations, stock balances, stock movements and their lines, material returns, and remnants. No database writes, restores, grants, or migrations were performed.

The backend suite passed 29 tests, including Stage 4.4.1 transaction engine regressions and portability coverage. The legacy write integration suite was skipped. Twenty retained frontend unit tests and seven browser regressions passed. Eleven browser scenarios were skipped for viewport or private-credential requirements. The browser regression responses used isolated API mocks. The separate live browser smoke used the actual health endpoints and sign-in page. Lint, production build, and PowerShell syntax checks passed.

This historical setup verification covered one physical Windows computer. Node.js 24 execution, verified TLS to a shared MySQL server, and a full run on a second computer remained unverified. Each new computer needs its own authorized MySQL connection and trusted public key or CA.

### Files changed

- Environment and dependency contract: `.env.example`, `.gitignore`, `.dockerignore`, `.nvmrc`, `package.json`, `backend/package.json`, and `package-lock.json`. The lockfile's engine metadata changed. Dependency versions stayed pinned.
- Database configuration: `backend/src/env.js`, `backend/src/db-config.js`, `backend/src/db.js`, and `backend/src/setup.js`.
- Setup, diagnostics, and startup: `scripts/setup.ps1`, `scripts/create-local-env.mjs`, `scripts/import-mysql-key.mjs`, `scripts/doctor.mjs`, `scripts/node-version.mjs`, `scripts/dev.js`, `frontend/dev-network.js`, and `frontend/vite.config.js`.
- Build and verification: `frontend/src/catalogue.jsx` exports the existing formatter used by Main Inventory. `backend/test/db-config.test.js`, `backend/test/mysql.integration.test.js`, `frontend/test/live-data-transition.spec.js`, `frontend/test/workspace.spec.js`, and `scripts/verify-live-auth.js` cover the portability contract, protect live data, or reflect the existing unified inventory UI.
- Documentation: `README.md` and `docs/multi-device-development-setup.md`.
