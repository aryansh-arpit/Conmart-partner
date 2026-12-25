import type Database from "better-sqlite3";
import { getSqlite, nowIso } from "./db";

export type AdminStockReason = "admin_adjust" | "admin_import";

export type SetStoreStockInput = {
  storeId: number;
  variantId: number;
  qty: number;
  inStock?: boolean;
  reason: AdminStockReason;
  referenceType: string;
  referenceId: string;
  note?: string;
};

export type SetStoreStockResult = { beforeQty: number; afterQty: number; movementId: number | null };

type LocationRow = { id: number; onHand: number };

/**
 * Set the shared storefront inventory row for a store.
 * When that store is linked to an ops warehouse, the same transaction writes an
 * ops_stock_movements row and moves the bin breakdown by the same delta.
 * Lookup in /ops reads this inventory row, so the new quantity shows up there immediately.
 */
export function setStoreInventory(input: SetStoreStockInput): SetStoreStockResult {
  if (!Number.isInteger(input.storeId) || input.storeId <= 0) throw new Error("Choose a store.");
  if (!Number.isInteger(input.variantId) || input.variantId <= 0) throw new Error("Choose a variant.");
  if (!Number.isInteger(input.qty) || input.qty < 0) throw new Error("Quantity must be zero or more.");
  const sqlite = getSqlite();
  const run = () => writeStoreInventory(sqlite, input);
  if (sqlite.inTransaction) return run();
  return sqlite.transaction(run).immediate();
}

function writeStoreInventory(sqlite: Database.Database, input: SetStoreStockInput): SetStoreStockResult {
  const current = sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(input.variantId, input.storeId) as
    | { qty: number }
    | undefined;
  const beforeQty = current?.qty ?? 0;
  const afterQty = input.qty;
  const inStock = input.inStock != null ? (input.inStock && afterQty > 0 ? 1 : 0) : afterQty > 0 ? 1 : 0;
  if (!current) {
    sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, ?, ?)`).run(input.variantId, input.storeId, afterQty, inStock);
  } else {
    sqlite.prepare(`UPDATE inventory SET qty = ?, in_stock = ? WHERE variant_id = ? AND store_id = ?`).run(afterQty, inStock, input.variantId, input.storeId);
  }
  const delta = afterQty - beforeQty;
  if (delta === 0) return { beforeQty, afterQty, movementId: null };
  const warehouse = sqlite
    .prepare(`SELECT id FROM ops_warehouses WHERE store_id = ? AND active = 1 ORDER BY id LIMIT 1`)
    .get(input.storeId) as { id: number } | undefined;
  if (!warehouse) return { beforeQty, afterQty, movementId: null };
  const location = sqlite
    .prepare(`SELECT id FROM ops_locations WHERE warehouse_id = ? AND active = 1 AND kind = 'bin' ORDER BY sort_key, id LIMIT 1`)
    .get(warehouse.id) as { id: number } | undefined;
  if (!location) return { beforeQty, afterQty, movementId: null };
  moveBins(sqlite, warehouse.id, input.variantId, delta);
  const inserted = sqlite
    .prepare(
      `INSERT INTO ops_stock_movements
        (warehouse_id, location_id, variant_id, staff_id, reason, reference_type, reference_id, qty_delta, before_qty, after_qty, note, created_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      warehouse.id,
      location.id,
      input.variantId,
      input.reason,
      input.referenceType.slice(0, 40),
      input.referenceId.slice(0, 80),
      delta,
      beforeQty,
      afterQty,
      (input.note || "").slice(0, 300),
      nowIso(),
    );
  return { beforeQty, afterQty, movementId: Number(inserted.lastInsertRowid) };
}

function moveBins(sqlite: Database.Database, warehouseId: number, variantId: number, delta: number): void {
  const opened = sqlite.prepare(`UPDATE ops_stock_guard SET open = 1 WHERE id = 1 AND open = 0`).run();
  if (opened.changes !== 1) throw new Error("Stock ledger is busy.");
  try {
    const bins = sqlite
      .prepare(
        `SELECT l.id as id, COALESCE(s.on_hand, 0) as onHand
         FROM ops_locations l
         LEFT JOIN ops_stock s ON s.location_id = l.id AND s.variant_id = ?
         WHERE l.warehouse_id = ? AND l.active = 1 AND l.kind = 'bin'
         ORDER BY l.sort_key, l.id`,
      )
      .all(variantId, warehouseId) as LocationRow[];
    if (!bins.length) return;
    if (delta > 0) {
      setBin(sqlite, variantId, bins[0].id, bins[0].onHand + delta);
      return;
    }
    let left = -delta;
    for (const bin of bins) {
      if (left <= 0) break;
      const take = Math.min(bin.onHand, left);
      setBin(sqlite, variantId, bin.id, bin.onHand - take);
      left -= take;
    }
  } finally {
    sqlite.prepare(`UPDATE ops_stock_guard SET open = 0 WHERE id = 1`).run();
  }
}

function setBin(sqlite: Database.Database, variantId: number, locationId: number, onHand: number): void {
  const existing = sqlite.prepare(`SELECT on_hand as onHand FROM ops_stock WHERE variant_id = ? AND location_id = ?`).get(variantId, locationId) as
    | { onHand: number }
    | undefined;
  if (!existing) {
    sqlite.prepare(`INSERT INTO ops_stock (variant_id, location_id, on_hand, reserved) VALUES (?, ?, ?, 0)`).run(variantId, locationId, onHand);
    return;
  }
  if (existing.onHand === onHand) return;
  sqlite.prepare(`UPDATE ops_stock SET on_hand = ? WHERE variant_id = ? AND location_id = ?`).run(onHand, variantId, locationId);
}
