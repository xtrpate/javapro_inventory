# JAVAPRO prototype reference numbering

| Prefix | First generated reference | Scope |
|---|---|---|
| IN | IN-000001 | Initial Inventory, New Delivery and Other Receipt |
| OUT | OUT-000001 | Full-sized and remnant Stock Out |
| RET | RET-000001 | Material Returns of any outcome |
| REM | REM-000001 | Each new reusable remnant |
| SCR | SCR-000001 | Standalone remnant scrap |
| META | META-000001 | Remnant metadata changes |
| IMP | IMP-000001 | Simulated import batch |

Each prefix has an independent integer counter. The prototype displays the proposed next value in a copyable read-only field. Review shows the proposed reference, and the posting notification shows the assigned reference. Use the separate optional External Reference field for supplier, delivery or other external paperwork.

```mermaid
flowchart TD
  L[Load ledger, remnant IDs and saved counters] --> R[Reconcile highest numeric sequence per prefix]
  R --> P[Show the next proposed reference]
  P -->|Cancel| X[Leave sequence unchanged]
  P -->|Review and confirm| V[Refresh saved data and validate complete transaction]
  V -->|Validation fails| E[Keep draft and committed counters]
  V -->|Valid| A[Assign final reference and remnant IDs]
  A --> C[Commit ledger, inventory and counters together]
  C --> N[Show final reference and next proposal]
```

## Sequences and stored data

The service loads `javapro.inventory.prototype.v1` and reconciles `referenceCounters` against recognized references on the stored transactions and events, remnant codes and the prior `remnantSequence`. The sequence uses the greatest numeric value. For example, `IN-001`, `IN-000002` and `in-000005` lead to `IN-000006`. Earlier references retain their exact formatting. The six-digit sequences stop at 999999 instead of wrapping. The module expects recognizable numeric suffixes and retains arbitrary legacy refs as historical text.

Opening or cancelling a form changes no counters. Preview validation runs without committing. At confirmation the service rechecks the latest saved state, applies all changes using one serialized state update, and rejects a previously committed request ID. A new RET creating three pieces allocates three consecutive REM codes. An unchanged remnant return restores its existing ID. Event rows can share one transaction reference when they describe the same posting.

If stored data is incompatible, the original browser value is preserved and the prototype shows temporary fixtures with a notice. When browser storage is unavailable, the prototype can record actions temporarily in the current tab. Settings offers an explicit, confirmed reset to the fictional fixtures and their starting counters.

## Future shared inventory

The prototype uses browser-local, origin-scoped storage. Separate forms can show the same proposed number. A stale form submitted after another completed write is revalidated and receives the next valid reference. Simultaneous writes can race because localStorage has no atomic compare-and-set across tabs.

Production integration needs server-generated references, database uniqueness for transaction references and remnant codes, transactional sequence allocation, idempotency keys, concurrency controls for stock and source allowances, server-side validation and permission enforcement, and authenticated audit logging.
