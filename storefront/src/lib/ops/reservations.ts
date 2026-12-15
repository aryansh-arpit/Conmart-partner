import { getSqlite, nowIso } from "../db";
import { OpsError } from "./errors";

/**
 * Phase 2 stock availability, order reservations and storefront sync.
 *
 * - on hand comes from ops_stock (changed only through the stock ledger in stock.ts).
 * - reserved comes from the append-only ops_reservations ledger (reserve +, release -, consume -).
 * - available = on hand (active locations) - reserved.
 * - A warehouse serves one storefront store (ops_warehouses.store_id). When stock_sync is on,
 *   storefront inventory.qty for that store is overwritten with "available" for every variant the
 *   warehouse tracks (has at least one stock movement). Untracked variants keep their manual qty.
 */

export type WarehouseLink = { id: number; code: string; storeId: number; stockSync: boolean };

type LinkRow = { id: number; code: string; storeId: number | null; stockSync: number };

function asLink(row: LinkRow | undefined): WarehouseLink | null {
  if (!row || !row.storeId) return null;
  return { id: row.id, code: row.code, storeId: row.storeId, stockSync: row.stockSync === 1 };
}

export function warehouseForStore(storeId: number | null | undefined): WarehouseLink | null {
  if (!storeId) return null;
  const row = getSqlite()
    .prepare(`SELECT id, code, store_id as storeId, stock_sync as stockSync FROM ops_warehouses WHERE store_id = ? AND active = 1`)
    .get(storeId) as LinkRow | undefined;
  return asLink(row);
}

export function warehouseLink(warehouseId: number): WarehouseLink | null {
  const row = getSqlite()
    .prepare(`SELECT id, code, store_id as storeId, stock_sync as stockSync FROM ops_warehouses WHERE id = ?`)
    .get(warehouseId) as LinkRow | undefined;
  return asLink(row);
}

export function onHandInWarehouse(warehouseId: number, variantId: number): number {
  const row = getSqlite()
    .prepare(
      `SELECT COALESCE(SUM(s.on_hand), 0) as qty
       FROM ops_stock s JOIN ops_locations l ON l.id = s.location_id
       WHERE l.warehouse_id = ? AND l.active = 1 AND s.variant_id = ?`,
    )
    .get(warehouseId, variantId) as { qty: number };
  return row.qty;
}

export function reservedInWarehouse(warehouseId: number, variantId: number): number {
  const row = getSqlite()
    .prepare(`SELECT COALESCE(SUM(qty_delta), 0) as qty FROM ops_reservations WHERE warehouse_id = ? AND variant_id = ?`)
    .get(warehouseId, variantId) as { qty: number };
  return row.qty;
}

export function availableInWarehouse(warehouseId: number, variantId: number): number {
  return onHandInWarehouse(warehouseId, variantId) - reservedInWarehouse(warehouseId, variantId);
}

export function isTracked(warehouseId: number, variantId: number): boolean {
  const row = getSqlite()
    .prepare(`SELECT 1 as hit FROM ops_stock_movements WHERE warehouse_id = ? AND variant_id = ? LIMIT 1`)
    .get(warehouseId, variantId) as { hit: number } | undefined;
  return Boolean(row);
}

/**
 * Units at a location already promised to a pick that has not left the building.
 * Open lines count their full requirement; picked/short lines count what was picked.
 */
export function committedAt(locationId: number, variantId: number, excludeLineId = 0): number {
  const row = getSqlite()
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN pl.status = 'open' THEN pl.qty_required ELSE pl.qty_picked END), 0) as qty
       FROM ops_pick_lines pl JOIN ops_fulfilments f ON f.id = pl.fulfilment_id
       WHERE pl.location_id = ? AND pl.variant_id = ? AND pl.id <> ?
         AND pl.status IN ('open', 'picked', 'short') AND f.status IN ('picking', 'picked', 'packed')`,
    )
    .get(locationId, variantId, excludeLineId) as { qty: number };
  return row.qty;
}

export function inTx<T>(fn: () => T): T {
  const sqlite = getSqlite();
  if (sqlite.inTransaction) return fn();
  return sqlite.transaction(fn).immediate();
}

function orderVariantQty(orderId: number): { variantId: number; qty: number }[] {
  return getSqlite()
    .prepare(
      `SELECT variant_id as variantId, SUM(qty) as qty FROM order_items
       WHERE order_id = ? AND variant_id IS NOT NULL GROUP BY variant_id ORDER BY variant_id`,
    )
    .all(orderId) as { variantId: number; qty: number }[];
}

function insertReservation(input: { warehouseId: number; orderId: number; variantId: number; kind: "reserve" | "release" | "consume"; qtyDelta: number; staffId: number | null; note: string }) {
  getSqlite()
    .prepare(
      `INSERT INTO ops_reservations (warehouse_id, order_id, variant_id, kind, qty_delta, staff_id, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(input.warehouseId, input.orderId, input.variantId, input.kind, input.qtyDelta, input.staffId, input.note.slice(0, 200), nowIso());
}

/**
 * Reserve an order's lines in the warehouse that serves its store. Idempotent per order and variant.
 * With enforce=true and stock sync on, a tracked variant without enough available stock throws OpsError("available").
 */
export function reserveForOrder(orderId: number, options: { staffId?: number | null; enforce?: boolean } = {}): { warehouseId: number; created: number; variantIds: number[] } | null {
  return inTx(() => {
    const order = getSqlite().prepare(`SELECT id, store_id as storeId, status FROM orders WHERE id = ?`).get(orderId) as
      | { id: number; storeId: number | null; status: string }
      | undefined;
    if (!order || !order.storeId) return null;
    if (!["placed", "confirmed"].includes(order.status)) return null;
    const link = warehouseForStore(order.storeId);
    if (!link) return null;
    const enforce = options.enforce !== false && link.stockSync;
    let created = 0;
    const lines = orderVariantQty(orderId);
    for (const line of lines) {
      const exists = getSqlite()
        .prepare(`SELECT 1 as hit FROM ops_reservations WHERE order_id = ? AND variant_id = ? AND kind = 'reserve'`)
        .get(orderId, line.variantId);
      if (exists) continue;
      if (enforce && isTracked(link.id, line.variantId) && availableInWarehouse(link.id, line.variantId) < line.qty) {
        throw new OpsError("available");
      }
      insertReservation({ warehouseId: link.id, orderId, variantId: line.variantId, kind: "reserve", qtyDelta: line.qty, staffId: options.staffId ?? null, note: "order" });
      created += 1;
    }
    return { warehouseId: link.id, created, variantIds: lines.map((line) => line.variantId) };
  });
}

function openReservations(orderId: number): { warehouseId: number; variantId: number; net: number }[] {
  return getSqlite()
    .prepare(
      `SELECT warehouse_id as warehouseId, variant_id as variantId, SUM(qty_delta) as net
       FROM ops_reservations WHERE order_id = ? GROUP BY warehouse_id, variant_id HAVING SUM(qty_delta) > 0`,
    )
    .all(orderId) as { warehouseId: number; variantId: number; net: number }[];
}

function hasKind(orderId: number, variantId: number, kind: string): boolean {
  return Boolean(
    getSqlite().prepare(`SELECT 1 as hit FROM ops_reservations WHERE order_id = ? AND variant_id = ? AND kind = ?`).get(orderId, variantId, kind),
  );
}

/** Release whatever is still reserved for an order (cancel). Idempotent. */
export function releaseForOrder(orderId: number, staffId: number | null = null, note = "cancel"): { warehouseIds: number[]; released: number } {
  return inTx(() => {
    const warehouseIds = new Set<number>();
    let released = 0;
    for (const row of openReservations(orderId)) {
      if (hasKind(orderId, row.variantId, "release")) continue;
      insertReservation({ warehouseId: row.warehouseId, orderId, variantId: row.variantId, kind: "release", qtyDelta: -row.net, staffId, note });
      warehouseIds.add(row.warehouseId);
      released += row.net;
    }
    return { warehouseIds: [...warehouseIds], released };
  });
}

/** At dispatch: consume what was picked, release the short remainder. */
export function consumeForOrder(orderId: number, picked: Map<number, number>, staffId: number | null, note: string): void {
  inTx(() => {
    for (const row of openReservations(orderId)) {
      const take = Math.min(row.net, Math.max(0, picked.get(row.variantId) || 0));
      if (take > 0 && !hasKind(orderId, row.variantId, "consume")) {
        insertReservation({ warehouseId: row.warehouseId, orderId, variantId: row.variantId, kind: "consume", qtyDelta: -take, staffId, note });
      }
      const rest = row.net - take;
      if (rest > 0 && !hasKind(orderId, row.variantId, "release")) {
        insertReservation({ warehouseId: row.warehouseId, orderId, variantId: row.variantId, kind: "release", qtyDelta: -rest, staffId, note: `${note} short` });
      }
    }
  });
}

export function trackedVariantIds(warehouseId: number): number[] {
  return (
    getSqlite().prepare(`SELECT DISTINCT variant_id as variantId FROM ops_stock_movements WHERE warehouse_id = ? ORDER BY variant_id`).all(warehouseId) as {
      variantId: number;
    }[]
  ).map((row) => row.variantId);
}

/**
 * Write available stock into storefront inventory for the warehouse's store. Absolute values, so it is
 * idempotent and safe to run any number of times. Does nothing unless the warehouse has a store and sync on.
 */
export function syncWarehouseStock(warehouseId: number, onlyVariantIds?: number[]): { updated: number; checked: number; off: boolean } {
  return inTx(() => {
    const link = warehouseLink(warehouseId);
    if (!link || !link.stockSync) return { updated: 0, checked: 0, off: true };
    const tracked = trackedVariantIds(warehouseId);
    const only = onlyVariantIds ? new Set(onlyVariantIds) : null;
    const targets = only ? tracked.filter((id) => only.has(id)) : tracked;
    const upsert = getSqlite().prepare(
      `INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, ?, 1)
       ON CONFLICT(variant_id, store_id) DO UPDATE SET qty = excluded.qty WHERE inventory.qty <> excluded.qty`,
    );
    let updated = 0;
    for (const variantId of targets) {
      const available = Math.max(0, availableInWarehouse(warehouseId, variantId));
      updated += upsert.run(variantId, link.storeId, available).changes;
    }
    return { updated, checked: targets.length, off: false };
  });
}

const STOCK_CHANGED = "Stock changed while placing the order. Please try again.";

/**
 * Storefront hook, called inside the placeOrder transaction after order_items are written.
 * No-op unless the order's store is linked to an ops warehouse.
 */
export function opsAfterOrderPlaced(orderId: number): void {
  try {
    const reserved = reserveForOrder(orderId, { enforce: true });
    if (reserved) syncWarehouseStock(reserved.warehouseId, reserved.variantIds);
  } catch (error) {
    if (error instanceof OpsError && error.code === "available") throw new Error(STOCK_CHANGED);
    throw error;
  }
}

/**
 * Storefront hook for a cancelled order: release reservations, stop open warehouse work, resync.
 * A dispatched fulfilment is left alone (goods already left; returns are a manual step).
 */
export function opsAfterOrderCancelled(orderId: number, actorLabel: string): void {
  inTx(() => {
    const released = releaseForOrder(orderId, null, `cancel ${actorLabel}`.slice(0, 120));
    const sqlite = getSqlite();
    const fulfilment = sqlite.prepare(`SELECT id, warehouse_id as warehouseId, status, pick_list_id as pickListId FROM ops_fulfilments WHERE order_id = ?`).get(orderId) as
      | { id: number; warehouseId: number; status: string; pickListId: number | null }
      | undefined;
    const warehouses = new Set(released.warehouseIds);
    if (fulfilment && fulfilment.status !== "dispatched" && fulfilment.status !== "cancelled") {
      const stamp = nowIso();
      sqlite.prepare(`UPDATE ops_fulfilments SET status = 'cancelled', updated_at = ? WHERE id = ?`).run(stamp, fulfilment.id);
      sqlite.prepare(`UPDATE ops_pick_lines SET status = 'cancelled' WHERE fulfilment_id = ? AND status = 'open'`).run(fulfilment.id);
      if (fulfilment.pickListId) closePickListIfDone(fulfilment.pickListId);
      sqlite
        .prepare(`INSERT INTO ops_audit_log (staff_id, warehouse_id, action, entity, entity_id, detail, created_at) VALUES (NULL, ?, 'fulfilment.cancel', 'order', ?, ?, ?)`)
        .run(fulfilment.warehouseId, String(orderId), actorLabel.slice(0, 200), stamp);
      warehouses.add(fulfilment.warehouseId);
    }
    for (const warehouseId of warehouses) syncWarehouseStock(warehouseId);
  });
}

export function closePickListIfDone(pickListId: number): void {
  const sqlite = getSqlite();
  const open = sqlite.prepare(`SELECT COUNT(*) as n FROM ops_pick_lines WHERE pick_list_id = ? AND status = 'open'`).get(pickListId) as { n: number };
  if (open.n > 0) return;
  const any = sqlite.prepare(`SELECT COUNT(*) as n FROM ops_pick_lines WHERE pick_list_id = ? AND status <> 'cancelled'`).get(pickListId) as { n: number };
  sqlite
    .prepare(`UPDATE ops_pick_lists SET status = ?, completed_at = ? WHERE id = ? AND status = 'open'`)
    .run(any.n > 0 ? "done" : "cancelled", nowIso(), pickListId);
}
