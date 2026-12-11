# JAVAPRO Inventory — Material Returns & Remnant Inventory Management

## 1. Purpose of Remnant Management

Javapro Machinery Works processes industrial stock including stainless steel sheets, mild steel plates, round bars, flat bars, square bars, round pipes, square tubes, rectangular tubes, and angle bars. When a full-sized piece is issued through **Stock Out**, fabrication often consumes only part of the material.

Remnant inventory management captures usable leftover pieces (offcuts) as individually identifiable, dimensionally tracked records linked to their original product and issuing transaction. This prevents misleading fractional piece counts (such as `0.5` sheets), maintains separate reorder thresholds for full-sized stock, preserves complete parent-child traceability, and surfaces compatible remnants before releasing new full-sized stock.

> [!NOTE]
> The current implementation operates exclusively in **frontend prototype mode** using centralized in-memory state and browser `localStorage` persistence. Express API routes, authentication, and MySQL database integration remain paused and preserved for a future phase.

---

## 2. Complete Material Lifecycle

A tracked material follows a closed-loop lifecycle across Product Master, Stock In, Stock Out, Material Returns, Remnant Inventory, and Product Search:

1. Register a full-sized material in **Product Master** with its **Material form** and **Remnant tracking supported** enabled.
2. Record whole pieces in **Stock In**. Use **Initial Inventory** for the first receipt at a product and location, and **New Delivery** for ordinary receipts.
3. Release full-sized pieces through **Stock Out** (`Full-sized inventory`).
4. Consume part of the issued material in fabrication.
5. Inspect what remains and record the outcome in **Material Returns**:
   - **Fully unused material** restores the full-sized balance (or restores an unchanged remnant to `Available`).
   - **Partially used — reusable remnant** creates one or more uniquely identified remnant records (`REM-000001`, `REM-000002`, ...) at valid storage locations without modifying the original Product Master dimensions or full-sized stock balance.
   - **Unusable — scrap** records a scrap disposition and reason without increasing usable stock.
   - **Fully consumed** closes and reconciles the issued piece's allowance.
6. Search available remnants in **Product Search** using required cut dimensions (`Length`, `Width`, `Thickness`, `Diameter`, `Cutting allowance`, `Rotation`) with reuse-first ranking.
7. Release an available remnant through **Stock Out** (`Remnant inventory`).
8. If the released remnant is partially used again, return a smaller child remnant in **Material Returns**; the parent transitions to `Replaced by Child Remnants` while the child becomes `Available`.

```mermaid
flowchart TD
    A["Product Master (Full-sized specs & tracking flag)"] --> B["Stock In (Initial Inventory or delivery)"]
    B --> C["Stock Out — Full-sized Material"]
    C --> D["Fabrication / Cutting"]
    D --> E["Material Returns"]
    E -->|Unused| F["Restore Original Stock Balance"]
    E -->|Reusable Offcut| G["Create Remnant REM-000001 (Available)"]
    E -->|Unusable| H["Scrap Disposition (No usable stock gain)"]
    E -->|No Leftover| I["Material Consumed (Allowance closed)"]
    G --> J["Product Search (Reuse-first match)"]
    J --> K["Stock Out — Remnant Inventory (Status: Released)"]
    K --> L["Second Fabrication"]
    L --> M["Material Returns on Released Remnant"]
    M -->|Smaller Reusable Cut| N["Create Child REM-000002 & Mark Parent Replaced"]
    M -->|Unchanged| G
```

---

## 3. Quantity & Measurement Model

- **Primary stock unit**: All full-sized inventory and remnants are counted in whole **Pieces**.
- **No fractional pieces**: A half-sheet is never stored as `0.5` pieces of the original SKU. Instead, 9 full sheets and 1 reusable offcut remain `9` full pieces + `1` individually identified remnant piece.
- **Separate reorder evaluation** uses full-sized pieces in **Main Inventory**, **Dashboard** and **Reports**. Available remnants have their own count and measurements.
- **No mixed units**: Planar sheet/plate area (`m²`) and linear bar/pipe/tube length (`m`) are aggregated and displayed separately, never summed together.

---

## 4. Material-Specific Dimensions

Product Master and Material Returns dynamically render dimensions based on the selected **Material form**:

| Material Form | Dimensional Fields | Measurement Unit |
|---|---|---|
| **Sheet / Plate** | Length, Width, Thickness, Grade, Shape (`rectangle` or `irregular`) | Rectangular Area: $\text{Length (mm)} \times \text{Width (mm)} \div 1{,}000{,}000\ (\text{m}^2)$ |
| **Round Bar** | Length, Diameter, Grade | Linear Length ($\text{m}$) |
| **Flat Bar** | Length, Width, Thickness, Grade | Linear Length ($\text{m}$) |
| **Square Bar** | Length, Width, Height (equal to Width), Grade | Linear Length ($\text{m}$) |
| **Round Pipe** | Length, Outer Diameter, Wall Thickness, Grade | Linear Length ($\text{m}$) |
| **Square / Rectangular Tube** | Length, Cross-section Width, Cross-section Height, Wall Thickness, Grade | Linear Length ($\text{m}$) |
| **Angle Bar** | Length, First Leg, Second Leg, Thickness, Grade | Linear Length ($\text{m}$) |
| **Other** | Legacy optional dimensions (`tracking: false` unless a measurable form is chosen) | Piece (`1 pc`) |

### Irregularly Shaped Remnants

For irregular sheets/plates, the system captures:
- Maximum overall bounding dimensions (`length_mm`, `width_mm`).
- Estimated or measured usable area (`usable_area_mm2`).
- Optional verified usable rectangular dimensions (`usable_length_mm`, `usable_width_mm`).
- Required shape description (`shape_notes`) and optional photo placeholder flag.

During **Product Search**, irregular remnants without verified usable rectangular dimensions that fit the bounding box are flagged **Manual inspection required** rather than guaranteeing a fit.

---

## 5. Material Returns Workflow

The **Material Returns** page (`frontend/src/prototype/materialReturns.jsx`) handles all post-issue outcomes against specific Stock Out transaction lines and piece numbers (`[issueId, lineId, piece]`):

```mermaid
flowchart TD
    A["Select Stock Out Reference, Line & Piece #"] --> B["Load Inherited Specs & Remaining Allowance"]
    B --> C{"Select Return Condition"}
    C -->|Fully Unused| D{"Already Partially Accounted?"}
    D -->|Yes| ERR1["Reject: Cannot return unused"]
    D -->|No| E["Restore Full Product Balance or Available Remnant"]
    C -->|Reusable Remnant| F["Add 1-24 Remnant Rows with Measured Dimensions"]
    F --> G{"Additional Consumed / Scrap / Loss?"}
    G -->|Yes| H["Add Extra Disposition Reason & Amount"]
    G -->|No| I["Validate Combined Allowance & Geometry"]
    H --> I
    I -->|Exceeds or Invalid| ERR2["Reject Entire Return (No state change)"]
    I -->|Valid| J["Mint REM-XXXXXX Codes & Append Events"]
    C -->|Scrap or Consumed| K["Enter Disposition Amount or Reconcile Balance + Reason"]
    K --> L["Record Disposition & Close/Update Allowance"]
```

- **Multiple remnants per piece**: Employees can click **Add Remnant** (up to 24 rows) to split one issued sheet or bar into multiple individually identified remnants with independent dimensions, locations, and conditions.
- **Review and confirmation** shows the proposed RET reference, affected Stock Out, accounted and remaining measurements, and proposed child IDs. The success notice provides the final transaction reference.
- **Combined disposition support**: A reusable remnant return can optionally include an additional disposition (`Material Consumed`, `Unusable — Scrap`, or `Cutting Loss`) in the same atomic transaction, or leave the remainder open for subsequent returns until reconciled to zero.

---

## 6. Remnant Inventory & Stock Out Workflows

### Remnant Inventory (`frontend/src/prototype/remnantViews.jsx`)

- Summary cards track **Available remnants**, **Released remnants**, **Total tracked remnants**, **Consumed or closed remnants**, and separated reusable sheet area (`m²`) vs. linear lengths (`m`).
- Lifecycle statuses: `Available`, `Released`, `Consumed`, `Replaced by Child Remnants`, and `Scrapped`.
- Permitted actions on `Available` remnants:
  - **View details** / **View history** (full lineage and events).
  - **Release** (navigates to **Stock Out** with `?remnant=<id>` pre-selected).
  - **Edit metadata** (updates condition, storage location, and notes with a dated audit event; dimensions and quantities cannot be silently altered).
  - **Mark as scrap** (requires a disposition reason and confirmation dialog).
- Historical remnants cannot be deleted.

### Stock Out (`frontend/src/prototype/movements.jsx`)

**Stock Out** supports switching between:
- **Full-sized inventory**: Existing multi-line full-piece release workflow (plus non-blocking reuse-first hints when compatible remnants exist for a selected SKU).
- **Remnant inventory**: Searchable table of `Available` remnants at active locations for active products. Releasing a remnant sets its status to `Released`, appends a `Stock Out — Remnant` movement, and leaves the original full-sized SKU balance untouched.

```mermaid
flowchart LR
    U["Operator needs 600 x 400 x 3 mm SS 304"] --> S["Product Search (Reuse-First)"]
    S --> R{"Compatible Available Remnant?"}
    R -->|Yes - Candidate| SO1["Stock Out: Select Remnant Inventory"]
    R -->|Irregular| INSP["Manual Inspection Required"]
    R -->|No| SO2["Stock Out: Select Full-sized Inventory"]
    INSP --> SO1
    SO1 --> REL["Remnant Marked Released"]
    REL --> CUT["Fabricate Cut"]
    CUT --> RET["Material Returns: Create Child or Reconcile"]
```

---

## 7. Material Traceability & Parent-Child Relationships

Every remnant stores:
- Internal UUID `id` and monotonic human-readable `code` (`REM-000001`, `REM-000002`, ...).
- `material` snapshot (original `product_id`, `sku`, `name`, grade, form, dimensions, shape).
- `issueId`, `lineId`, `sourceReference`, `returnId`, `returnReference`.
- `parentId` (null for remnants cut directly from a full-sized sheet/bar; set to parent remnant ID when re-cut).
- `rootId` (`[fullIssueId, lineId, piece]` carried forward across all generations).

```mermaid
flowchart LR
    P["Product: SS-304-3 (2440 x 1220 x 3 mm)"] --> I1["Stock Out: OUT-000001 (Piece 1)"]
    I1 --> R1["Return: RET-000001"]
    R1 --> REM1["REM-000001 (1220 x 1220 x 3 mm) -> Replaced by Child Remnants"]
    REM1 --> I2["Stock Out: OUT-000002"]
    I2 --> R2["Return: RET-000002"]
    R2 --> REM2["REM-000002 (600 x 400 x 3 mm) -> Available"]
```

Parent and child remnants can never be simultaneously `Available`. Once any child remnant is created from a released parent remnant, the parent transitions to `Replaced by Child Remnants`.

---

## 8. Material Conservation & Validation Rules

### Conservation Equations

Internal calculations convert dimensions to exact integer microns ($\mu\text{m}$) for linear lengths and square microns ($\mu\text{m}^2$) for areas to avoid IEEE-754 floating-point drift:

- **Sheets & plates**:
  $$\text{Issued Area} = \text{Returned Reusable Area} + \text{Unused Returned Area} + \text{Consumed Area} + \text{Scrap Area} + \text{Cutting Loss} + \text{Unaccounted Area}$$
- **Linear bars, pipes, tubes & angles**:
  $$\text{Issued Length} = \text{Returned Reusable Length} + \text{Unused Returned Length} + \text{Consumed Length} + \text{Scrap Length} + \text{Cutting Loss} + \text{Unaccounted Length}$$

The form requires physical verification for multiple remnants, irregular shapes, and reusable sheet or plate returns against previously accounted source pieces. The operator verifies layout and usable shape with the piece in hand.

### Input & Button Validation Coverage

- **Transaction fields** include an automatic transaction reference, calendar date on or before today and consistent with the source history, active operator and active storage location. Related events share their transaction reference.
- **Numeric dimensions**: Strictly positive up to `50,000 mm` with at most 3 decimal places (`^\d{1,10}(?:\.\d{1,3})?$`); rejects `0`, negatives, `NaN`, `Infinity`, scientific notation, and fractional piece quantities.
- **Compatibility**: Remnants cannot alter inherited grade, material form, thickness, diameter, wall thickness, or cross-sectional width/height.
- **Allowance & anti-duplication**: Rejects oversized pieces, combined returns exceeding remaining allowance, returning an already reconciled piece, returning `unused` after partial accounting, selecting the same remnant twice in one Stock Out, or releasing non-`Available` remnants.
- **Atomic state updates**: `previewMaterialReturn` / `prepareRemnantIssue` / `prepareMovement` validate all lines and rows before `commit()` writes to state and `localStorage`; failed validations preserve form inputs and leave inventory untouched.
- **Interactive controls**: Submit/confirm buttons disable while processing (`busy`), `Add Remnant` caps at 24 rows, `Remove Remnant` removes only unsaved rows, `Mark as scrap` requires a reason and confirmation modal, and closing a dirty Material Return modal prompts for unsaved-changes confirmation.

---

## 9. Centralized Mock Data & LocalStorage Persistence

All prototype screens subscribe to one centralized store (`frontend/src/prototype/components.jsx` + `service.js` + `materialLedger.js` + `materialGeometry.js`) persisted under key `javapro.inventory.prototype.v1`:

- `products`, `categories`, `locations`, `users`, `imports`, `settings`
- `movements` (full-sized `opening`, `in`, `out`, `return-unused-full`)
- `remnants` (individual remnant records with lifecycle status and lineage)
- `returns` (Material Return headers with allowance accounting)
- `remnantIssues` (Remnant Stock Out headers and lines)
- `materialEvents` (immutable prototype ledger of all remnant/return/scrap/metadata events)
- `referenceCounters` (independent sequences for transactions and remnants). A saved legacy `remnantSequence` contributes to the `REM` starting point.

`materialState()` hydrates older snapshots and retains their stock, references, and identifiers. If saved data is incompatible, the browser retains its raw value and the prototype starts a temporary session with an on-screen notice. **Settings → Reset demo data** restores fixtures after confirmation. See the [numbering guide](reference-numbering.md).

> [!WARNING]
> Browser storage is client-controlled and scoped to the browser and site origin. The prototype checks for newer saved records before posting. Concurrent browser tabs can still race because their reads and writes have no shared transactional lock.

---

## 10. Security Considerations & Future Backend / Database Requirements

### Prototype Protections vs. Authoritative Controls

- All user-entered strings render as React text nodes (no raw HTML injection).
- Business rules are isolated in `materialGeometry.js`, `materialLedger.js`, and `service.js`, separate from React UI components.
- Frontend-only validations (date bounds, allowance caps, status checks, role visibility, local uniqueness) can be bypassed in a browser devtools environment and must be enforced authoritatively on the server when integrated mode resumes.
- If spreadsheet exports are enabled in a future phase, leading formula characters (`=`, `+`, `-`, `@`) must be neutralized to prevent CSV/Excel formula injection.

### Future Backend Requirements

- Server-side validation of all dimensions, material compatibility, calendar dates, and conservation limits.
- Role-based authorization (distinguishing staff vs. administrator permissions for metadata corrections, scrap approvals, and reversals).
- Atomic SQL transactions with row-level locking (`SELECT ... FOR UPDATE`) to prevent concurrent Stock Out double-release of the same remnant or negative full-sized stock.
- Idempotency / duplicate-request tokens on Stock Out and Material Return submissions.
- Append-only, immutable movement and event audit logs with user identity and timestamps.
- Secure server-side image validation/storage if remnant photo uploads are implemented.

### Future Database Requirements

- Foreign key constraints linking `remnants` to `products`, `locations`, `stock_movements`, `material_returns`, and self-referencing `parent_remnant_id`.
- `UNIQUE` constraint on `remnant_code` (`REM-XXXXXX`) and sequence/auto-increment generation on the server.
- Database `CHECK` constraints for positive dimensions and non-negative balances / remaining allowances.
- Least-privilege MySQL application credentials (no schema DDL grants for the runtime API user).
