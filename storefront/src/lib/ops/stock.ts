import { and, eq } from "drizzle-orm";
import { getDb, getSqlite, nowIso } from "../db";
import { opsLocations, opsStock, opsStockMovements, variants } from "../db/schema";
import { OpsError } from "./errors";

export type MovementInput = {
  warehouseId: number;
  locationId: number;
  variantId: number;
  staffId: number | null;
  reason: string;
  referenceType: string;
  referenceId: string;
  qtyDelta: number;
  note?: string;
  now?: string;
  /**
   * When true (the default), the same delta is applied to storefront inventory for the
   * warehouse's linked store, inside this ledger transaction. Dispatch passes false:
   * the website already deducted that stock when the order was placed.
   */
  affectsStorefront?: boolean;
};

export type MovementResult = { movementId: number; beforeQty: number; afterQty: number };

function storeIdForWarehouse(warehouseId: number): number {
  const row = getSqlite().prepare(`SELECT store_id as storeId FROM ops_warehouses WHERE id = ?`).get(warehouseId) as { storeId: number | null } | undefined;
  if (!row?.storeId) throw new OpsError("no_store");
  return row.storeId;
}

/**
 * Apply a delta to the storefront inventory row the website sells from.
 * Inserts the row when the variant has never been stocked at that store.
 */
export function adjustStoreInventory(storeId: number, variantId: number, delta: number): { beforeQty: number; afterQty: number } {
  if (!Number.isInteger(storeId) || storeId <= 0) throw new OpsError("no_store");
  if (!Number.isInteger(delta) || delta === 0) throw new OpsError("qty");
  const sqlite = getSqlite();
  const row = sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number } | undefined;
  const beforeQty = row?.qty ?? 0;
  const afterQty = beforeQty + delta;
  if (afterQty < 0) throw new OpsError("negative");
  let quarantineQty = 0;
  try {
    quarantineQty = (sqlite.prepare(`SELECT COALESCE(quarantine_qty, 0) as qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number } | undefined)?.qty ?? 0;
  } catch {
    quarantineQty = 0;
  }
  const inStock = afterQty - quarantineQty > 0 ? 1 : 0;
  if (!row) {
    sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock, quarantine_qty) VALUES (?, ?, ?, ?, 0)`).run(variantId, storeId, afterQty, inStock);
  } else {
    const updated = sqlite
      .prepare(`UPDATE inventory SET qty = ?, in_stock = ? WHERE variant_id = ? AND store_id = ? AND qty = ?`)
      .run(afterQty, inStock, variantId, storeId, beforeQty);
    if (updated.changes !== 1) throw new OpsError("negative");
  }
  return { beforeQty, afterQty };
}

function writeMovementUnlocked(input: MovementInput): MovementResult {
  if (!Number.isInteger(input.qtyDelta) || input.qtyDelta === 0) throw new OpsError("qty");
  const db = getDb();
  const location = db.select().from(opsLocations).where(eq(opsLocations.id, input.locationId)).get();
  if (!location || !location.active || location.warehouseId !== input.warehouseId) throw new OpsError("location");
  if (location.quarantine && input.affectsStorefront !== false) {
    input = { ...input, affectsStorefront: false };
  }
  const variant = db.select().from(variants).where(eq(variants.id, input.variantId)).get();
  if (!variant) throw new OpsError("missing");
  const existing = db
    .select()
    .from(opsStock)
    .where(and(eq(opsStock.variantId, input.variantId), eq(opsStock.locationId, input.locationId)))
    .get();
  const before = existing?.onHand ?? 0;
  const reserved = existing?.reserved ?? 0;
  const after = before + input.qtyDelta;
  if (after < 0 || reserved < 0) throw new OpsError("negative");
  if (input.affectsStorefront !== false) adjustStoreInventory(storeIdForWarehouse(input.warehouseId), input.variantId, input.qtyDelta);
  db.insert(opsStock)
    .values({ variantId: input.variantId, locationId: input.locationId, onHand: after, reserved })
    .onConflictDoUpdate({
      target: [opsStock.variantId, opsStock.locationId],
      set: { onHand: after },
    })
    .run();
  const createdAt = input.now || nowIso();
  const inserted = db
    .insert(opsStockMovements)
    .values({
      warehouseId: input.warehouseId,
      locationId: input.locationId,
      variantId: input.variantId,
      staffId: input.staffId,
      reason: input.reason,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      qtyDelta: input.qtyDelta,
      beforeQty: before,
      afterQty: after,
      note: (input.note || "").slice(0, 300),
      createdAt,
    })
    .run();
  return { movementId: Number(inserted.lastInsertRowid), beforeQty: before, afterQty: after };
}

function withLedger<T>(fn: () => T): T {
  const sqlite = getSqlite();
  const work = () => {
    const opened = sqlite.prepare("UPDATE ops_stock_guard SET open = 1 WHERE id = 1").run();
    if (opened.changes !== 1) throw new OpsError("guard");
    try {
      return fn();
    } finally {
      sqlite.prepare("UPDATE ops_stock_guard SET open = 0 WHERE id = 1").run();
    }
  };
  if (sqlite.inTransaction) return work();
  return sqlite.transaction(work).immediate();
}

export function postMovement(input: MovementInput): MovementResult {
  return withLedger(() => writeMovementUnlocked(input));
}

export function postMovementBatch(inputs: MovementInput[]): MovementResult[] {
  return withLedger(() => inputs.map((input) => writeMovementUnlocked(input)));
}

export type IncomingQty = { po: number; transit: number; total: number };

export function incomingForVariant(variantId: number, warehouseId: number): IncomingQty {
  const sqlite = getSqlite();
  const po = sqlite
    .prepare(
      `SELECT COALESCE(SUM(l.qty_ordered - l.qty_received), 0) as qty
       FROM ops_purchase_order_lines l
       JOIN ops_purchase_orders po ON po.id = l.po_id
       WHERE l.variant_id = ? AND po.warehouse_id = ? AND po.status IN ('open', 'partial') AND l.qty_ordered > l.qty_received`,
    )
    .get(variantId, warehouseId) as { qty: number };
  const transit = sqlite
    .prepare(
      `SELECT COALESCE(SUM(l.qty), 0) as qty
       FROM ops_transfer_lines l
       JOIN ops_transfers t ON t.id = l.transfer_id
       WHERE l.variant_id = ? AND t.to_warehouse_id = ? AND t.status = 'in_transit'`,
    )
    .get(variantId, warehouseId) as { qty: number };
  return { po: po.qty, transit: transit.qty, total: po.qty + transit.qty };
}

export function onHandAt(variantId: number, locationId: number): number {
  const row = getDb()
    .select()
    .from(opsStock)
    .where(and(eq(opsStock.variantId, variantId), eq(opsStock.locationId, locationId)))
    .get();
  return row?.onHand ?? 0;
}
