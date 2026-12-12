# Stage 4.4 final transaction integrity inspection

## Implementation and findings

| Stage | Verified status |
| --- | --- |
| 4.4.1 Stock Transaction Foundation | Dedicated Stock In and Stock Out, both product-scoped actions, transfers, and adjustments all use `postMovement` and `writeMovement`. Automatic Stock In uses the same writer within the product-registration transaction. |
| 4.4.3 Stock In | Dedicated, product-scoped, and automatic receipts retain the shared ledger and database-backed Stock In History. Opening Stock remains a distinct movement with its existing first-posting guard. |
| 4.4.4 Stock Out | Dedicated and product-scoped issues use the same locks and stock checks. Applicable issues now create linked material issue units and snapshot specifications atomically. Stock Out History reads posted outbound lines. |
| 4.4.5 Storage Transfer | One transfer header contains two balancing lines. A missing destination balance is initialized under the existing unique key. Invalid locations, insufficient stock, stale balances and duplicate writes are rejected or replayed as appropriate. |
| 4.4.6 Stock Adjustments | Physical counts are converted to deltas on the server. Reasons determine the permitted direction. Zero changes and negative results are rejected. Confirmed balances are rechecked by version under lock. |

The previous modal compared only the reviewed quantity. A receipt followed by an issue could restore that quantity while leaving the review stale. Transfer and adjustment requests now include the balance version captured by the inventory form. Transfers carry both versions. The engine rejects a stale review before changing the balance, even when the quantity matches. The physical count input is submitted as the actual count and the server calculates its difference from the reviewed quantity.

The previous Stock Out route blocked remnant-enabled products. Stock Out now writes one `material_issue_units` row per tracked unit, linked to its committed issue line and carrying a snapshot of the product's material specifications. Issue units share the stock transaction, so a failure rolls back the header, line, balance and audit. Stock In, transfers, and adjustments create no returnable issue units. Tracked issues are limited to 10,000 units per movement to bound the per-unit writes. Material Returns, Remnant Inventory creation and reversals remain gated.

Stock Out History now uses the authenticated movement filter and refreshes after posting on its dedicated page. Product transactions refresh the stock summary and product history independently of the metadata editor. Closing a cancelled dialog leaves those values and the form unchanged. Inventory, Dashboard and global Movements read the committed records on navigation. The audit verified that changing the default location remains a metadata operation. No Dashboard, navigation, or confirmation design changes were made. All eight Dashboard KPI cards and four inventory statuses are retained.

## Database reconciliation

The live MySQL connection and all 21 schema definitions passed verification. Full-row checksums matched across 17 live tables. The original Opening Stock movement and its 348 lines remain intact. The 348 balances reconcile to the movement ledger, with 12,632 pieces and zero discrepancies. The Dashboard and active Main Inventory counts agree at 236 In Stock, 78 Low Stock, 34 Out of Stock and 18 Not Initialized. Stock Health remains 67.8% using initialized stock.

The live application account passed a read-only `EXPLAIN` for the exact issue-unit insert. No changes to grants, schema, inventory, migration history or timestamps were required. There is no SQL awaiting approval for the implemented scope. The live material issue table was empty during the inspection. All writes were isolated in the disposable MySQL instance.

## Verification

| Command | Result |
| --- | --- |
| `npm.cmd test` | 31 backend tests passed. Two opt-in suites were skipped by the default command. |
| `node scripts/test-product-stock-mysql.mjs` with `JAVAPRO_MYSQLD` set to the MySQL 26.10 executable | Passed. Covered a missing destination, atomic transfers, insufficient and inactive stock, concurrent requests, duplicate replays, adjustment direction, zero change, physical counts, stale versions with unchanged quantity, issue unit rollback, preserved material snapshots and movement reconciliation. |
| `npm.cmd run test:e2e -- --workers=2` with `INVENTORY_ACCOUNT_TEST_URL=http://127.0.0.1:3001` | 20 frontend unit tests and 14 browser tests passed. Thirteen private-credential or viewport cases were skipped. Browser tests used isolated API responses and checked transfer and count previews, cancellation and preservation of unsaved metadata on desktop, tablet and mobile. |
| `npm.cmd run lint`, `npm.cmd run build`, `npm.cmd run db:check`, `git diff --check` | Passed. |

Authenticated browser verification against the live database was skipped because the test process had no private administrator credentials. The real MySQL write and API checks ran against an isolated server. The remaining operational readiness gate and unfinished workflow restrictions were preserved.

## Modified files and exact changes

- `backend/src/movements.js` — version checks, server-side physical counts and atomic issue-unit records.
- `backend/src/unified-inventory.js` — lossless string balance versions for product reviews.
- `backend/src/inventory-read.js` — authenticated outbound history filter.
- `frontend/src/ProductTransactions.jsx` — version-bound reviews, count input and tracked Stock Out.
- `frontend/src/App.jsx`, `frontend/src/overview.jsx` — Stock Out History and refresh.
- `backend/test/product-stock.mysql.test.js`, `scripts/test-product-stock-mysql.mjs` — real MySQL regressions and isolated failure fixture.
- `frontend/test/product-transactions.spec.js` — browser confirmation, cancellation and count flow.
- `docs/stage-4-4-transaction-integrity-report.md`, `docs/stage-4-4-transaction-integrity-code-changes.md` — results and exact source comparisons.

The [code appendix](stage-4-4-transaction-integrity-code-changes.md) lists the original and replacement blocks. No source files were deleted.
