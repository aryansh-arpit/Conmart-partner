# Single stock deploy notes

Ops (`/ops`) and the website now share one quantity: the storefront `inventory` row (`variant_id`, `store_id`). Bin and rack rows in `ops_stock` are only a location breakdown. Every GRN, transfer, and adjustment still writes `ops_stock_movements`.

This deploy does not change existing inventory numbers. It does not run reconciliation. It does not require a new environment variable.

## What changed

- **Lookup** (`/ops/lookup` and the stock report it uses) reads `inventory.qty` for the warehouse's linked store. That is the same row the website sums for the customer's city. The headline number is that qty. Bin lines still show where units sit.
- **GRN approval** adds the good qty to that inventory row and to the putaway bin in the same database transaction. There is no sync flag, no background job, and no dry run. If the warehouse has no store linked, approval fails and nothing is posted. The floor message is: "Is warehouse se koi store linked nahi hai. Manager admin mein store link kare."
- **Orders** still deduct `inventory` once, in `takeStock`, when the order is placed. Ops only records a reservation so the warehouse can pick. It does not deduct again.
- **Dispatch** reduces the bin and writes an `order_dispatch` movement. It does not deduct `inventory` again. Units that were reserved but not picked (a short) are put back on the same store.
- **Cancel** still returns stock once through `returnStock`. The ops cancel hook only releases the reservation and stops an open pick. It does not add the qty a second time.
- **Transfers** move `inventory` from the source store to the destination store (received qty only) and move the bins. Both warehouses must be linked or the transfer is refused.
- **Adjustments** posted through the ops ledger change `inventory` by the same delta.
- **Linking a warehouse** (ops admin → warehouse → Store) only sets `ops_warehouses.store_id`. It does not rewrite stock. The store must be in the warehouse's city, and one store can belong to only one warehouse. Changing the warehouse's city while a store is linked is refused when that store is in the old city.
- The old `stock_sync` checkbox and "Abhi sync karo" button are gone. The `stock_sync` column is still in the database and is ignored. Do not turn it on by hand; nothing reads it for stock anymore.

## Migration

`0010_single_stock` in `storefront/drizzle/`.

- Journal `when`: `1795025000000` (after live `0009_sandbox` at `1795024000000`).
- Additive only. It creates an empty table `ops_stock_reconcile_runs` so a manual reconciliation can record that it ran.
- It does not `UPDATE`, `DELETE`, or read `inventory` or `ops_stock`.
- Live figures stay as they are (products 1685, inventory sum 169946, orders 0) until someone receives stock or runs the reconciliation script with `--apply`.

Drizzle applies it on the next storefront boot, the same way earlier migrations apply. No new env var.

## What the owner must do

1. Deploy this storefront build to the Lightsail host that serves www.conmart.in. Do not deploy the partner panel, and do not touch `main` (that auto-deploys partner.conmart.in).
2. Open `/ops` as a manager and link **LKO-WH1** to the Lucknow store (the store whose `inventory` rows the Lucknow website already sells). Path: `/ops/admin/warehouses/<LKO-WH1 id>` → Store → Store link save.
3. Until that link exists, GRN approval for LKO-WH1 fails on purpose. Website stock is unchanged.
4. For any later city, create or pick that city's store, create the warehouse in that city, and link them before the first GRN. A Kanpur GRN cannot change Lucknow inventory.
5. Optional, and only after reading the dry-run: reconcile old ops bin rows. See below. Skip this if the dry-run shows ops bins that are a second count of the same physical stock. Live ops stock was never synced onto the website (`stock_sync` is off, LKO-WH1 has no store), so bins may be empty or a partial GRN history. The website number is the one customers see and must not be lowered.

## Reconciliation

Script: `storefront/scripts/reconcile-single-stock.ts`.

It is not imported by server startup, `bootstrap`, or the migration.

From `storefront/`, with `DATABASE_URL` pointed at the database you mean to read:

```bash
npm run ops:reconcile
```

That is a dry run. It prints one line per ops bin or reservation that does not already match website qty:

- `raise` — ops sellable (bin on hand minus reservations) is higher than website qty
- `keep` — website qty is higher; it will be left alone
- `unlinked` — the warehouse has ops qty but no store; nothing can be written until you link it
- matching rows are counted, not printed

To apply, after you have read that output:

```bash
npm run ops:reconcile -- --apply
```

`--apply` raises website qty up to ops sellable for linked warehouses only. It never lowers website qty. It never deletes `ops_stock` rows. It skips unlinked warehouses. It inserts one row into `ops_stock_reconcile_runs`. Run it once, on purpose. Do not run it on a timer.

If you are unsure, do not pass `--apply`. The website number stays the source of truth either way.

## Env vars

None new. `DATABASE_URL` is unchanged. `STOCK_SYNC_DRY_RUN` belongs to the partner panel and is not read by this app. Leave that process exactly as it is.

## Rollback

1. Redeploy the previous storefront build (the commit that was on `staging/storefront-mvp` before this PR).
2. Leave migration `0010` in place. The new table is unused by the old build. Do not drop it on a live database that may already have later writes.
3. Inventory rows changed only by GRNs, transfers, adjustments, or an explicit `--apply` after this deploy. A code rollback does not reverse those. If you need to undo a specific GRN, do it with a stock adjustment through the ledger, not by editing SQLite by hand (`ops_stock` rejects writes that skip the ledger).
4. Unlink is not required for rollback. If you linked LKO-WH1, leave the link; the previous build treats a missing sync flag as "do not overwrite inventory".

## Risks

- Until LKO-WH1 is linked, warehouse staff cannot approve a GRN. That is intentional.
- Between order placement and dispatch, website qty is already lower and the bin still holds the units. Lookup shows the website number as the total and the bins separately. They match again after dispatch (and after a short is returned).
- Historical bins can disagree with website qty until you reconcile. Lookup does not invent a second total; it shows the website row.
- A city with more than one enabled store shows the sum of those stores on the website. Link the warehouse to the store that should own that city's sellable stock.
- `--apply` can raise website qty. If ops bins duplicate stock that is already in `inventory`, that raise would oversell. Read the dry-run first.
