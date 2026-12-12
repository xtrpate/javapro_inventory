# Stage 4.4 compatibility inspection

## Findings and corrections

The Dashboard previously grouped products without initialized stock under Out of Stock. It also used all active products as the denominator for both average stock and Stock Health. Main Inventory already had a separate uninitialized status, but treated the presence of any balance row as initialization and counted stock at inactive locations toward availability.

Dashboard and Main Inventory now share one classification rule. A product is initialized if any balance has `has_movement=TRUE`. Quantities at active locations contribute to available stock. A previously initialized balance at an inactive location preserves initialization and contributes zero available quantity. Eligible positive quantities at or below reorder level are Low Stock. Initialized zero is Out of Stock. Other positive initialized quantities are In Stock. Main Inventory retains separate product-status filters. Historical quantities remain readable in product details and the movement ledger.

The existing filled pie adds a gray **Not Initialized** segment, legend entry and summary count. All pie percentages use active registered products. Stock Health and average stock use initialized products, with the average calculated separately by unit. The completed eight cards, category bars, Recent Movement History, authentication, confirmation dialogs and approved navigation remain in place. Valuation, remnant and return calculations needed no change.

## Live MySQL results

| Metric | Checked value |
| --- | ---: |
| Active registered products | 366 |
| Initialized products | 348 |
| In Stock | 236 |
| Low Stock | 78 |
| Out of Stock | 34 |
| Not Initialized | 18 |
| Available stock | 12,632 pieces |
| Average per initialized product | 36.30 pieces |
| Stock Health | 67.8% |
| In Stock share of all active products | 64.5% |
| Stocked products missing unit cost | 314 |
| Available remnants / products with posted returns | 0 / 0 |

Independent live SQL and a separate reduction reproduced the dashboard result. All 366 eligible product classifications matched Main Inventory across pagination. Nine category subtotals reconciled. No stocked products have a recorded unit cost, so Total Value remains incomplete. Recent history still shows the original Opening Stock movement. Full-row checksums matched across 16 inspected tables, including stock balances, movements and all 348 opening movement lines. No live data or schema changed.

## Stage 4.4 implementation status

| Scope | Verified state |
| --- | --- |
| 4.4.1 Stock Transaction Foundation | The engine implements reference allocation, transactions, balance and movement writes, audit, validation, locking and request replay. Backend tests passed. The overall operational readiness gate remains. |
| 4.4.3 Stock In | Automatic Stock In when registering a product remains available. Its receipt appears in existing Stock In History and Movements. Real writes on disposable MySQL verified atomicity and fresh dashboard and movement reads. The manual posting screen remains gated. |
| 4.4.4 Stock Out | The engine's stock reduction and insufficient-stock checks passed in existing backend tests. Stock Out remains a pending screen. The manual posting API is still gated. |
| Main Inventory | Live classifications and balances reconcile with the dashboard when viewing active products. |
| Movement History | Authenticated read path remains integrated. Isolated tests verified the same automatic receipt in both histories and retained historical movement coverage. |
| Opening Stock | The existing imported movement and its 348 lines were verified read-only. The administrator's manual Opening Stock posting remains gated. |

## Regression and production verification

- `npm.cmd test` passed 31 backend tests. Two opt-in MySQL suites were skipped by that default command.
- `node scripts/test-product-stock-mysql.mjs` passed separately with `JAVAPRO_MYSQLD` set to the local MySQL 26.10 executable. The disposable instance verified committed automatic receipts, replay, rollback, averages and classification across locations, including inactive locations and placeholder balances. It also verified fresh dashboard reads following fixture changes.
- `npm.cmd run test:e2e -- --workers=2` with `INVENTORY_ACCOUNT_TEST_URL=http://127.0.0.1:3001` passed 20 retained frontend unit tests and 11 desktop, tablet and mobile browser tests. Thirteen browser cases were skipped for private credentials or viewport scope. The browser suite exercised the fourth pie segment, distinct percentage denominators, confirmation and navigation. Browser fixtures used isolated API responses.
- `npm.cmd run lint`, `npm.cmd run build`, `npm.cmd run db:check`, and `git diff --check` passed. The live schema check verified 21 table definitions.
- Fresh Express startup returned HTTP 200 for database readiness, HTTP 401 for anonymous Dashboard, Inventory and Movements requests, and HTTP 503 for full readiness and manual posting.

Live authenticated browser verification was skipped because private credentials were unavailable. The exact dashboard service ran against the live database and matched independent read-only SQL. The authenticated API and receipt writes ran against disposable MySQL.

The existing opening movement's stored `created_at` was later than the server's UTC clock during the check. This is consistent with a local-time import into a timezone-less column, but the source timezone could not be established from the row. The existing display convention and historical timestamp were preserved. The receipt estimate still depends on recorded product unit costs.

## Files and exact changes

| File | Change |
| --- | --- |
| `backend/src/stock-classification.js` | New shared initialization, available quantity, and classification SQL. |
| `backend/src/dashboard.js` | Counts all four states and uses initialized denominators. |
| `backend/src/unified-inventory.js` | Applies the shared status and availability rule. |
| `frontend/src/Dashboard.jsx`, `frontend/src/dashboard.css` | Gray pie category and summary, with the existing chart design preserved. |
| `backend/test/dashboard.test.js`, `backend/test/product-stock.mysql.test.js` | Denominator and real MySQL classification regressions. |
| `frontend/test/account.spec.js`, `frontend/test/live-data-transition.spec.js` | Updated fixture contract and responsive chart assertions. |
| `docs/stage-4-4-compatibility-report.md`, `docs/stage-4-4-compatibility-code-changes.md` | Findings and exact source comparisons. |

No files were deleted. The [code appendix](stage-4-4-compatibility-code-changes.md) includes original and updated code for each modified source file and the complete shared SQL module.
