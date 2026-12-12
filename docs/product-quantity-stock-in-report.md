# Product Quantity and Automatic Stock In

## Implementation

**Add Product** now shows **Quantity** to the right of **Unit**. It defaults to zero. The administrator still selects **Save product** and uses the existing confirmation dialog. Positive quantities require an active default storage location. The confirmation shows the receipt quantity, unit, and location. Cancelling preserves the form. An edit never accepts Quantity, and the backend rejects attempts to overwrite a balance through the product API.

The current stock schema uses signed integer movement deltas and unsigned integer balances. Pieces, lengths, sheets, and plates count whole inventory items. Both the browser and backend reject negative values, fractions, and values above 2,147,483,647. Decimal physical dimensions on product specifications continue to use their existing precision.

### Transaction

1. The administrator-only product endpoint validates the metadata and quantity. For a receipt it rechecks the active administrator and the selected active category and location inside the transaction.
2. The catalogue service registers the product on the same MySQL connection it passes to the existing movement writer. The writer uses the existing reference sequence and posts movement kind `in`.
3. The writer creates the movement header and line, locks and updates the balance, and writes the stock audit with the authenticated actor and the before/after quantity. The audit records the unit cost at posting time when supplied. The existing MySQL column default sets the header creation time in the connection's UTC session.
4. MySQL commits the complete operation before the response includes the Stock In reference. The confirmation prevents parallel submissions from a browser. The backend binds the receipt's request ID to the actor and normalized product and quantity, replays identical committed requests, and rejects conflicting requests or duplicate SKUs. A stock-write error rolls everything back, including the reference allocation.

Zero quantity registers the product without a balance, movement or receipt. Inventory shows zero available with the existing **Not Initialized** status. Product Search and details read available quantity from `stock_balances`.

**Stock In History** reads the same movement and lines as **Movements**, filtered to kind `in`. It displays the reference, timestamp, SKU, product, quantity, unit, storage location, historical unit cost where recorded, username, and posting status. General Movements displays the same product, unit, location, quantity and recorded balances. The integrated dashboard and inventory read the committed records when opened. Manual Stock In, Opening Stock, Stock Out, returns, remnants and reversals retain their existing posting gates.

## Files

| Repository path | Change |
| --- | --- |
| `backend/src/catalogue.js` | Validates the new registration input, combines product and receipt in one transaction, handles duplicate requests, and exposes available quantity in product reads. |
| `backend/src/movements.js` | Reuses the quantity and request ID validation, supports the existing count-based receipt units, records cost in stock audit, and uses balance and timestamp SQL compatible with the live grants. |
| `backend/src/inventory-read.js` | Retrieves Stock In history through the movement API and includes product, unit and recorded unit cost. |
| `frontend/src/catalogue.jsx` | Adds the creation-only Quantity control, includes the receipt in confirmation, keeps the request ID on retry, and displays balances and the confirmed receipt reference. |
| `frontend/src/Inventory.jsx` | Displays zero available for records without a balance while retaining their uninitialized status. |
| `frontend/src/App.jsx` | Mounts Stock In History below the pending manual form. |
| `frontend/src/PendingWorkflow.jsx` | Renders the history beneath the disabled workflow panel. |
| `frontend/src/overview.jsx` | Renders the Stock In History table and shows product and unit in general movement details. |
| `backend/test/catalogue.test.js` | Covers invalid quantity, zero, location and edit validation. |
| `backend/test/product-stock.mysql.test.js` | New isolated MySQL end-to-end transaction, authorization, replay, history and rollback assertions. |
| `scripts/test-product-stock-mysql.mjs` | New disposable loopback MySQL runner with scoped test grants and controlled rollback fixture. |
| `frontend/test/catalogue.spec.js` | Covers field validation, cancellation, duplicate submission blocking, receipt display and history views. |
| `README.md` | Documents automatic Stock In and the remaining manual posting gates. |
| `docs/product-quantity-stock-in-report.md` | Implementation and verification record. |
| `docs/product-quantity-stock-in-code-changes.md` | Original and updated source blocks, including new test and runner contents. |

No files were deleted. See the [Replace this / With this source appendix](product-quantity-stock-in-code-changes.md) for the exact task changes, compared with the workspace at the start of this task.

## Database impact

The positive receipt path writes `products`, `reference_sequences`, `stock_movements`, `stock_movement_lines`, `stock_balances`, and `audit_events`. The application reads `users`, `sessions`, `categories`, and `locations` for authorization and references. No columns, tables, schema definitions, or migrations changed. Quantity is stored in the stock ledger and current balance. The original unit cost is retained in the existing stock audit.

The live application account passed 12 read-only `EXPLAIN` checks covering product creation, stock and sequence writes, actor and location locks, and audit insertion. An initial plan check identified that explicit movement `created_at` lacked an INSERT grant. The writer now uses the existing timestamp default, and all final checks passed under the current grants. Neither the live account nor its grants changed.

## Verification

| Command or check | Result |
| --- | --- |
| `npm.cmd test` | 30 passed. The two optional MySQL cases were skipped by the default invocation. |
| `node scripts/test-product-stock-mysql.mjs` with `JAVAPRO_MYSQLD` set to the installed MySQL 26.10 server executable | Passed on a disposable loopback MySQL instance initialized from the repository schema. Real product, receipt, balance and audit writes succeeded. Concurrent duplicate requests yielded one committed receipt. A forced movement-line write failure rolled back the product, balance, movement and reference allocation. |
| `INVENTORY_ACCOUNT_TEST_URL=http://127.0.0.1:3001` with `npm.cmd run test:e2e -- --workers=2` | 20 frontend unit cases and 11 Playwright cases passed. 13 browser cases were skipped for viewport scope or lack of private administrator credentials. The browser CRUD and history cases used isolated responses. |
| `npm.cmd run lint` and `npm.cmd run build` | Passed. |
| `node --check scripts/test-product-stock-mysql.mjs` and `git diff --check` | Passed. |
| `npm.cmd run db:check` | Verified all 21 live schema definitions. The migration records remained unchanged. |
| Fresh Express process using the live database | Database health passed. Unauthenticated product writes and history reads returned 401. Manual movement, return and remnant posting and operational readiness remained gated. |
| Read-only live preservation and reconciliation | Full-row checksums matched across 14 business tables. All 366 products were visible through the inventory reader. The 348 initialized balances totaled 12,632 units and reconciled to their movement lines. MySQL had one existing Opening Stock movement and zero Stock In movements. |

The isolated MySQL suite also checked zero quantity, staff and anonymous rejection, inactive and unknown locations, duplicate SKU, mismatched request-ID replay, movement identity across both histories, search and dashboard balances, and read-only quantity on edit. It verified that changing the product cost does not change the historical receipt cost.

### Remaining limits

No test product or transaction was posted to the live database. Live verification covered connectivity, permissions, existing data and endpoint gates. The first actual receipt in the live history will be generated when an authorized administrator saves a real new product with positive Quantity. The separate legacy write harness remains outside this task. Manual transaction posting and fractional stock quantities remain outside the current supported scope.
