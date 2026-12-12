# Stage 4.4 product-centered inventory

## Implementation

**Edit Product** now includes **Inventory Management** below the metadata form. It shows the available total, reorder level, stock status, recorded quantities by location, and paginated history filtered to the product. Stock In, Stock Out, Transfer Location, and Adjust Stock open product-scoped dialogs. These transactions are independent of the metadata form and preserve unsaved metadata. Changing a default location saves metadata without moving inventory.

Transfers validate distinct active locations, positive whole-number quantity and a reason. The preview shows both location balances before and after. One transaction records a transfer header, a debit and credit, and the audit entry. Adjustments accept a signed change or a physical count, with a reason category and explanation. The balance, delta and resulting quantity appear in the preview. A stale reviewed balance must be reviewed again. A successful transaction displays its reference and refreshes product balances and history. Main Inventory, Dashboard, and global Movements read the committed records when opened.

The dedicated Stock In and Stock Out screens accept multiple product lines. Opening Stock is a mode under Stock In. The old `/opening-stock` URL redirects with its query and navigation state, and the existing first-posting rule remains in the engine. There are no standalone transfer, adjustment, or disposal pages. Material Returns and Remnant Inventory remain at their existing routes.

## Ledger and database

The administrator-only endpoints are `POST /api/movements` and `POST /api/products/:id/movements`. They call the shared transaction engine for reference allocation, locked balance updates, movement lines, and audit before/after values. Product-scoped requests cannot select a different product. Request IDs prevent replaying the write. Transfer and adjustment previews are checked again against locked balances, and any failure rolls back the entire movement.

The live account already has the required privileges. Read-only `EXPLAIN` checks passed for movement remarks, movement lines, balance changes and actor locks. No grants, schema, migration or import changes were required. Checksums across 16 live tables matched, including the original Opening Stock movement, its 348 lines and the 348 balances. All write tests used a disposable MySQL instance.

Warehouse disposal records an adjustment to full-sized stock. It is distinct from remnant disposition. Stock Out for remnant-tracked products remains blocked pending individual issue tracking. Material returns, remnant operations, reversals and other unfinished integrations retain their gates. Full operational readiness remains gated. Private live credentials were unavailable for an authenticated browser run.

## Validation

| Check | Result |
| --- | --- |
| `npm.cmd test` | 31 backend tests passed. Two opt-in MySQL suites skipped by the default command. |
| `node scripts/test-product-stock-mysql.mjs` with `JAVAPRO_MYSQLD` set to the installed MySQL 26.10 executable | Passed. Verified transfer conservation, inactive and identical location rejection, insufficient stock, replay, rollback on destination overflow, concurrent adjustment conflicts, opening guards, multi-product posting, audit and ledger reconciliation. |
| `npm.cmd run test:e2e -- --workers=2` with `INVENTORY_ACCOUNT_TEST_URL=http://127.0.0.1:3001` | 20 frontend unit tests and 14 browser tests passed. 13 browser cases skipped for private credentials or viewport scope. The transfer modal was exercised at desktop, tablet and mobile widths with isolated API responses. |
| `npm.cmd run lint`, `npm.cmd run build`, `git diff --check` | Passed. |
| `npm.cmd run db:check` | Passed all 21 live schema checks. Live inventory and dashboard reads also reconciled. |

## Modified files

- `backend/src/inventory-write.js`, `backend/src/server.js`, `backend/src/movements.js`
- `backend/src/inventory-read.js`, `backend/src/unified-inventory.js`
- `frontend/src/ProductTransactions.jsx`, `frontend/src/catalogue.jsx`, `frontend/src/overview.jsx`
- `frontend/src/posting.jsx`, `frontend/src/App.jsx`, `frontend/src/Workspace.jsx`
- `backend/test/product-stock.mysql.test.js`, `scripts/test-product-stock-mysql.mjs`
- `frontend/test/product-transactions.spec.js`, `frontend/test/catalogue.spec.js`, `frontend/test/navigation.spec.js`, `frontend/test/live-data-transition.spec.js`, `frontend/test/workspace.spec.js`
- `scripts/verify-live-auth.js`, `docs/stage-4-4-product-centered-report.md`

No files were deleted. No SQL requires approval for the implemented scope.
