# JAVAPRO prototype inventory management

## Navigation

| Group | Pages |
|---|---|
| Overview | Dashboard |
| Catalogue | Product Master, Categories, Locations |
| Inventory | Main Inventory, Stock In, Stock Out, Material Returns, Remnant Inventory, Product Search, Movements |
| Operations | Excel Import, Reports |
| Administration | Users, Settings |

Main Inventory is at `/inventory`. The former `/stock` address redirects there and keeps the query string. `/opening-stock` opens Stock In with **Initial Inventory** selected. Legacy Opening Stock entries remain visible in Movements and the Stock Movement report with their original references and quantities. The prototype sidebar uses a package with a return arrow for Remnant Inventory.

## Stock In

| Receipt type | Use | Validation |
|---|---|---|
| Initial Inventory | Record the first physical count at a product and location | Each pair must have no earlier ledger entries, even if its current balance is zero |
| New Delivery | Receive a delivery | Default choice, adds whole stock units at the selected location |
| Other Receipt | Record another approved receipt | Requires remarks explaining its source |

Create one line per product and location. The form shows current and projected quantities. Review the whole posting before confirming. Any invalid line rejects the transaction. Record previously issued material using **Material Returns** so the receipt can be validated against the source piece.

In **Product Master → Add product**, select a searchable **Unit** and enter an optional starting **Quantity**. A positive quantity posts Initial Inventory at the selected location. For **Boxes**, enter **Quantity per box** as well. For example, 3 boxes × 100 pieces produces 3 boxes in stock and shows 300 pieces in product details. Once a movement exists, the product’s unit and box size are fixed and later quantity changes go through Stock In or Stock Out.

The **Stock In** and **Stock Out** product dropdowns search by SKU or product name. Stock In puts the newest active products first. Selecting a product fills in its active default storage location and shows its unit, reorder level, specifications, and stock balance. Enter the quantity actually being received or issued. In both Stock Out modes, **External reference** suggests customers from the 2026 Javapro Machinery Works company profile’s **List of Major Customers** on printed pages 7–10. The field also accepts a custom reference.

### Drafts

Prototype forms and filters retain their edits during navigation and reload in the same browser tab. Full-sized Stock In, full-sized Stock Out, and remnant Stock Out each keep a separate draft. Use **Discard draft** to clear a stock form. A successful posting clears its draft automatically. After reloading a draft, review it again before confirming. Excel Import remembers the filename and the simulated preview. Drafts are scoped to the browser tab and site origin.

```mermaid
flowchart TD
  C[Product Master and Locations] --> IN["Stock In: Initial Inventory, New Delivery, Other Receipt"]
  IN --> F[Full-sized inventory]
  F --> OUT[Stock Out]
  OUT --> W[Fabrication or unused release]
  W --> RET[Material Returns]
  RET -->|Unused full piece| F
  RET -->|Reusable offcut| R[Available remnant]
  RET -->|Scrap or consumed| D[Disposition and allowance history]
  R -->|Release| OUT
  RET -->|Unchanged remnant| R
```

## Main Inventory and Remnant Inventory

Main Inventory derives one row per full-sized product and location and one row per available remnant. Open **All Inventory**, **Full-sized Materials**, or **Reusable Remnants** and refine by code, name, category, grade, form, location, dimensions or availability. Thickness and diameter are exact filters. Length and width are minimum values on the displayed dimensions. Use Product Search for allowances, rotation and verified irregular fits.

Full-sized quantities come from posted stock movements. Active full-sized product balances at active locations inform the full-sized total and reorder indicators. An active product with zero stock can still be monitored, and an inactive storage location can appear as Unavailable. A remnant counts as available when its lifecycle status is Available and its product and storage location are active. Its single record also appears on Remnant Inventory. Released, replaced, consumed and scrapped records remain accessible there and in history.

Use row actions to view details, open movement or remnant history, find the original product, or open Stock Out with the corresponding selection. Full-sized and remnant Stock Out each affect their own quantity or status. Product Search considers remnant candidates first when they fit, with manual inspection indicated for irregular shapes lacking a verified fit.

```mermaid
flowchart LR
  L[Full-sized movement ledger] --> B[Product and location balances]
  B --> M[Main Inventory]
  B --> O[Full-sized reorder totals]
  R[Individual remnant records] --> A[Availability selector]
  A --> M
  A --> S[Product Search and dashboard]
  R --> T[Remnant Inventory and lifecycle history]
  T -->|Release, scrap, metadata| R
```

## Reports

Stock In reports label receipt types. Stock Movement retains the historic Opening Stock label. Full-sized inventory summaries and reorder reports use full-sized pieces. Remnant reports cover current availability, returns, usage, measured scrap and traceability. The Available Remnant Inventory report can limit current available pieces by creation date. Historical remnant events live in the movement and traceability reports.

See [Material Returns and Remnant Inventory](remnant-inventory.md) for geometry, source allowances and lifecycle examples. See [Reference numbering](reference-numbering.md) for sequencing, compatibility and persistence.
