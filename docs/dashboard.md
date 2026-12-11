# JAVAPRO prototype dashboard

## Architecture

The dashboard subscribes to the existing prototype store through `useDemo()`. `dashboardData.js` derives the current inventory snapshot and the selected period’s activity. React memoizes the snapshot by inventory state, and memoizes the activity by state and date range. `dashboard.jsx` renders the selectors’ results and uses existing routes for inventory operations. The production frontend build still selects the integrated interface through its existing mode configuration.

```mermaid
flowchart LR
    A["Product Master, Stock In, Stock Out, Material Returns and Remnant Inventory"] --> B["Validate and commit via prototype service"]
    B --> C["Centralized inventory state"]
    C --> D["Browser LocalStorage"]
    D -->|"Restore on reload"| C
    C --> E["Current snapshot selectors"]
    C --> F["Activity selectors"]
    G["Activity date range"] --> F
    E --> H["KPIs, stock health, category charts, alerts and storage"]
    F --> I["Grouped movement bars, disposition counts and recent records"]
```

## KPI definitions

| KPI | Calculation |
|---|---|
| Registered products | Product Master record count, including active and inactive products |
| Available full-sized units | Sum of balances in each active product’s inventory unit at active locations. Historical Opening Stock and unused full-sized returns add stock units. Stock Out subtracts stock units. Negative location balances in malformed legacy data contribute zero to the availability view. |
| Low-stock products | Active products with positive full-sized availability at or below the product’s reorder level across active locations |
| Out-of-stock products | Active products with zero available full-sized units |
| Available remnant pieces | One per remnant with Available status, an active original product, and an active storage location |
| Reusable sheet area | For a rectangle, length × width in millimetres divided by 1,000,000. Irregular pieces use their recorded usable area in mm², bounded by their recorded dimensions, divided by 1,000,000. |
| Reusable linear length | Sum of available tracked bar, pipe, tube and angle lengths in millimetres divided by 1,000. This is a combined physical length. |
| Material returns logged | Count of recorded Material Return transactions across all dates |

Stock health separates active products into healthy, low and out of stock. Available remnants use their original product’s current category for the dashboard distribution. History keeps the category snapshot at the time of posting. Category charts show the group count and percentage of the corresponding population. The storage summary shows full-sized pieces, available remnant pieces and distinct products with positive full-sized stock at each active location.

## Measurement validation

The old metric component ran all values through `Intl.NumberFormat`, including already formatted measurements such as `0 m²`. Those strings produced `NaN`, even on a clean dataset. Legacy dimensions posed a second problem: permissive numeric conversion could turn empty values into zero or introduce non-finite values into a subtotal.

Measurement selectors validate positive finite decimal dimensions and use the same precision and dimension limits as material geometry. They accept valid legacy numeric strings. Unusable dimensions and unknown forms are excluded from measured subtotals and their remnant IDs are exposed in a dashboard warning. Known forms outside planar or linear measurement, such as Other, are counted as pieces when available. Missing valid measurements return `0 m²` or `0 m` for the affected subtotal. The shared metric component preserves formatted unit strings.

## Activity and navigation

The default is the last seven calendar days, including today. Today, Last 30 days, This month, All time and Custom date range are also available. The date range is inclusive and uses the transaction’s effective calendar date. Current inventory, health, alerts, storage and all-time return KPIs remain live as the filter changes.

The movement chart aggregates valid posted full-sized Stock In and Stock Out quantities in each product’s stock unit. It uses daily buckets through 31 days, seven-day buckets through 120 days, and calendar months beyond that. Very long ranges combine calendar months into up to 48 buckets so the chart remains usable. Quiet buckets are zero. Each bucket’s hover and keyboard focus readout includes initial inventory and other receipts within Stock In. Opening Stock and unused returns affect the live balance and remain visible through the appropriate history records.

Recent activity shows up to eight transaction headers. It combines full-sized movements, remnant issues, returns and standalone scrap. A return with several offcuts or related disposition events appears once. Entries sort by effective date, then reference and record ID within the same date. Existing prototype records provide effective dates, so the ordering within a day is deterministic rather than chronological across transaction types. Recent Material Returns shows up to five transactions and totals the usable measurements from unused-return and remnant-return events. Consumption, scrap and cutting loss have separate disposition records.

The stock health chart, KPI links and Stock Alerts open filtered lists. Alert receipt links preselect the product and its active default location when available. Receive Stock, Issue Stock, Record Material Return, View Inventory, and View Remnant Inventory use the normal frontend routes.

## Verification and future integration

Run `npm.cmd run test:prototype`, `node --test frontend/test/dashboard-data.test.js frontend/test/material-service.test.js`, `npm.cmd run lint` and `npm.cmd run build:prototype` from the repository root. For a manual walkthrough, use an isolated browser profile, post 10 pieces of a new tracked sheet, issue one, and return a 1220 × 1220 mm remnant. Check the movement chart, the 1.4884 m² area increase and the unchanged full-size quantity during the reusable return. Change the activity period and refresh to test historical filtering and restored inventory.

LocalStorage is scoped to a browser and origin. The prototype persists source records and recalculates the dashboard after reload. The existing confirmation protects Reset Demo Data. Existing mock import and report export features continue to use their prototype placeholders.

Production integration requires authoritative server-calculated balances, atomic postings, authenticated role-based access, audit timestamps and personnel, consistent multi-user refresh, safe input validation, and efficient database aggregation. The dashboard’s selectors and presentation boundaries provide a place to substitute server summaries when that integration resumes.
