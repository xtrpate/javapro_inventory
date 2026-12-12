# JAVAPRO dashboard analytics

## A. Implementation

The dashboard now opens with eight icon-free KPI cards, followed by category valuation bars and a filled stock-status pie chart. Recent Movement History occupies the full width below both panels. The cards use four columns on desktop and two on tablet and mobile. Chart panels stack when the dashboard's available width is too narrow. The existing sidebar, account menu and transaction routes were preserved.

The category bars are proportional to the largest recorded estimate and remain empty when all known values are zero. The pie uses active product counts, accessible segment labels, native tooltips, and a count-and-percentage legend. The view distinguishes loading, zero results, incomplete valuation, and API errors with Retry. It fetches on mount, reload, and navigation back after catalogue or stock changes. There is no polling or browser-side business data.

## B. Database inspection

- `products.id`, `active`, `category_id`, `stock_unit`, `unit_cost`, and `reorder_level` identify active products and their valuation inputs. The category foreign key joins `categories.id` to its stored name.
- `stock_balances` keys balances by `product_id, location_id`. The existing dashboard rule counts balances only where the joined `locations.active` is true. Historical balance records at inactive locations remain in Inventory.
- `remnants.product_id` links to the original product. Its status enum includes `available`, `issued`, `consumed`, `disposed`, and `replaced_by_children`. Geometry records and their dimensions are separate.
- `material_returns.posting_movement_id` references the posted header. Each `material_return_lines` row references either a stock-out line or a remnant issue event. `stock_movement_lines.product_id` resolves the first source, and `material_events.remnant_id` → `remnants.product_id` resolves the second. The return tables have no separate draft or cancellation enum. The query requires a return movement and excludes reversals joined by `stock_movements.reversal_of`.
- History uses `stock_movements.kind`, its generated or external reference, `created_at`, and the username joined through `user_id`. Existing opening, issue, receipt, return, transfer, adjustment, disposal and other persisted types remain readable. No previous posting route was reopened.
- `stock_alerts` and `stock_alert_reads` remain notification data. Dashboard low stock is calculated from current stock rather than unread alerts.

## C. KPI rules

| KPI | Calculation | Live result |
| --- | --- | --- |
| Total Products | Count active product IDs once. | 366 |
| Low Stock Alerts | Positive aggregate available stock at or below reorder level. | 78 |
| Out of Stock | Aggregate stock zero, including no balance records. | 52 |
| Total Value | Sum available quantity times current Product Master unit cost. This is an estimate. | No priced stock. 314 stocked products have missing costs. |
| Avg Stock Level | For each unit, divide aggregate quantity by all active products in that unit, including products with zero balances. Rounded to two decimals. | 34.51 pieces |
| Stock Health | Positive available stock above reorder level divided by total active products. Missing reorder levels act as zero. | 236 healthy, 64.5% |
| Available Remnants | Count remnant rows whose current status is available. | 0 |
| Returned Products | Distinct source product IDs across posted, unreversed return lines. | 0 |

The derived available quantity totals 12,632 pieces across nine categories. Exact known category subtotals reconcile with the known total of ₱0.00. Since no stocked product has a price, the Total Value card shows a dash and identifies the estimate as incomplete. No positive values or costs were inferred.

## D. API

`GET /api/dashboard` retains session authentication. MySQL aggregates location balances once by product, then groups active products by category and unit. Decimal values are carried at four decimal places and combined exactly before PHP formatting. Product counts drive both the cards and the pie. The endpoint retrieves remnant and return counts, the latest ten posted movements ordered by `created_at DESC, id DESC`, and a successful retrieval timestamp. The response also retains `stock` and `activity` for existing consumers. The four batched reads share one read-only repeatable-read snapshot.

The response fields are `products`, `distribution`, `stockHealth`, `totalValue`, `missingCosts`, `pricedStock`, `averages`, `categories`, `availableRemnants`, `returnedProducts`, `recentMovements`, `retrievedAt`, `stock`, and `activity`. The existing request error handler supplies user-safe messages. No index or schema changes were required.

## E–F. Files and exact changes

| Repository path | Purpose |
| --- | --- |
| `backend/src/dashboard.js` | New read-only dashboard aggregation and snapshot. |
| `backend/src/inventory-read.js` | Delegates the authenticated route to the dashboard service. |
| `frontend/src/Dashboard.jsx`, `frontend/src/dashboard.css` | New dashboard cards, valuation bars, filled pie, legend, history, and layout. |
| `frontend/src/overview.jsx` | Keeps the existing dashboard export and delegates rendering to the redesigned page. |
| `backend/test/dashboard.test.js`, `backend/test/inventory-read.test.js` | Aggregation assertions and unauthenticated route coverage. |
| `backend/test/product-stock.mysql.test.js`, `scripts/test-product-stock-mysql.mjs` | Isolated MySQL fixtures for multi-location stock, units, values, returns, remnants and posting-order verification. |
| `frontend/test/live-data-transition.spec.js`, `frontend/test/account.spec.js`, `frontend/test/workspace.spec.js` | Dashboard layout, pie, loading outcomes, retry, and existing workflow compatibility. |
| `scripts/verify-live-auth.js` | Aligns the authenticated verifier with active counts and current dashboard selectors. |
| `docs/dashboard-analytics-report.md`, `docs/dashboard-analytics-code-changes.md` | Report and source appendix. |

The [source appendix](dashboard-analytics-code-changes.md) contains the exact original and replacement blocks and complete new source files. No files were deleted.

## G. Verification

- `npm.cmd test` passed 31 backend tests. The default run skipped both opt-in MySQL suites.
- `node scripts/test-product-stock-mysql.mjs` passed against a separate MySQL 26.10 instance with the existing schema. Authenticated API assertions covered multi-location aggregation, a missing balance, threshold equality, prices, units, a valid versus reversed return, a disposed versus available remnant, and historic movement ordering.
- `npm.cmd run lint` and `npm.cmd run build` passed. The repository has no configured standalone type check.
- With `INVENTORY_ACCOUNT_TEST_URL=http://127.0.0.1:3001`, `npm.cmd run test:e2e -- --workers=2` passed 20 frontend unit tests and 11 browser tests. Thirteen browser cases were skipped for unavailable credentials or repeated viewport coverage. Dashboard browser tests used isolated responses and verified desktop, tablet and mobile grid placement, the filled pie, error retry, empty results and icon-free cards.
- `npm.cmd run db:check` verified 21 live schema definitions. Independent live queries recomputed product status, quantities, valuation, category groups, averages, availability, and history order and matched the exact dashboard service output. There was one historical Opening Stock movement. An authenticated browser run against live MySQL was skipped because private website credentials were unavailable. The same authenticated route was exercised on isolated MySQL.

## H. Database impact

All live analytics queries were read-only. Before-and-after row counts and full-row checksums matched across 16 inspected tables, including catalogue, balances, audit, historical movements, remnant and return tables. No data, schema, grants, or migrations changed.

## I. Limitations

Valuation remains incomplete until real unit costs are recorded. The live database has no remnant or return records, so nonempty cases were verified on isolated MySQL. Recent history uses the existing UTC-to-Philippine-time display convention for stored posting timestamps. Manual transaction gates remain in place.
