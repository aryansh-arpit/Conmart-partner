import { getSqlite, nowIso } from "../db";
import { adjustStoreInventory } from "./stock";

/**
 * One stock number: storefront inventory (variant_id, store_id).
 *
 * A warehouse serves one store (ops_warehouses.store_id, same city). That inventory row is what
 * the website sells and what /ops/lookup shows as the total. Bin rows in ops_stock are only a
 * location breakdown, updated through the ledger in stock.ts together with inventory.
 *
 * Order placement already deducts inventory (takeStock). Reservations record the promise for
 * picking. They do not deduct inventory again. Dispatch reduces the bin and writes the ledger,
 * and puts short (unpicked) units back. Cancel returns stock through returnStock, then this
 * module only releases the reservation.
 */

export type WarehouseLink = { id: number; code: string; storeId: number };

type LinkRow = { id: number; code: string; storeId: number | null };

function asLink(row: LinkRow | undefined): WarehouseLink | null {
  if (!row || !row.storeId) return null;
  return { id: row.id, code: row.code, storeId: row.storeId };
}

export function warehouseForStore(storeId: number | null | undefined): WarehouseLink | null {
  if (!storeId) return null;
  const row = getSqlite()
    .prepare(`SELECT id, code, store_id as storeId FROM ops_warehouses WHERE store_id = ? AND active = 1`)
    .get(storeId) as LinkRow | undefined;
  return asLink(row);
}

export function warehouseLink(warehouseId: number): WarehouseLink | null {
  const row = getSqlite()
    .prepare(`SELECT id, code, store_id as storeId FROM ops_warehouses WHERE id = ?`)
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

/** Sellable quantity: the storefront inventory row for this warehouse's store. Already net of orders. */
export function availableInWarehouse(warehouseId: number, variantId: number): number {
  return storefrontQty(warehouseId, variantId).qty;
}

export function storefrontQty(warehouseId: number, variantId: number): { linked: boolean; qty: number } {
  const link = warehouseLink(warehouseId);
  if (!link) return { linked: false, qty: 0 };
  const row = getSqlite().prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, link.storeId) as { qty: number } | undefined;
  return { linked: true, qty: row?.qty ?? 0 };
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
 * Does not change inventory. The website order flow already deducted it via takeStock, which is the
 * only oversell check. A second check here would block real website stock that has not been binned yet.
 */
export function reserveForOrder(orderId: number, options: { staffId?: number | null } = {}): { warehouseId: number; created: number; variantIds: number[] } | null {
  return inTx(() => {
    const order = getSqlite().prepare(`SELECT id, store_id as storeId, status FROM orders WHERE id = ?`).get(orderId) as
      | { id: number; storeId: number | null; status: string }
      | undefined;
    if (!order || !order.storeId) return null;
    if (!["placed", "confirmed"].includes(order.status)) return null;
    const link = warehouseForStore(order.storeId);
    if (!link) return null;
    let created = 0;
    const lines = orderVariantQty(orderId);
    for (const line of lines) {
      const exists = getSqlite()
        .prepare(`SELECT 1 as hit FROM ops_reservations WHERE order_id = ? AND variant_id = ? AND kind = 'reserve'`)
        .get(orderId, line.variantId);
      if (exists) continue;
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

/**
 * Units reserved at order time but not picked go back to the same store takeStock deducted.
 * Picked units stay deducted. Call this before consumeForOrder, while the reservation is still open.
 */
export function restoreUnpickedToStorefront(orderId: number, picked: Map<number, number>): void {
  const order = getSqlite().prepare(`SELECT store_id as storeId, COALESCE(stock_deducted, 1) as stockDeducted FROM orders WHERE id = ?`).get(orderId) as { storeId: number | null; stockDeducted: number } | undefined;
  if (!order?.storeId || !order.stockDeducted) return;
  for (const row of openReservations(orderId)) {
    const take = Math.min(row.net, Math.max(0, picked.get(row.variantId) || 0));
    const rest = row.net - take;
    if (rest > 0) adjustStoreInventory(order.storeId, row.variantId, rest);
  }
}

/** At dispatch: consume what was picked, release the short remainder. Does not change inventory. */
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

/**
 * Storefront hook, called inside the placeOrder transaction after order_items are written
 * and takeStock has already deducted inventory. Records the reservation only.
 */
export function opsAfterOrderPlaced(orderId: number): void {
  reserveForOrder(orderId);
}

/**
 * Storefront hook for a cancelled order: release reservations and stop open warehouse work.
 * Inventory is returned by returnStock before this hook. A dispatched fulfilment is left alone
 * (goods already left; returns are a manual step). Does not change inventory.
 */
export function opsAfterOrderCancelled(orderId: number, actorLabel: string): void {
  inTx(() => {
    releaseForOrder(orderId, null, `cancel ${actorLabel}`.slice(0, 120));
    const sqlite = getSqlite();
    const fulfilment = sqlite.prepare(`SELECT id, warehouse_id as warehouseId, status, pick_list_id as pickListId FROM ops_fulfilments WHERE order_id = ?`).get(orderId) as
      | { id: number; warehouseId: number; status: string; pickListId: number | null }
      | undefined;
    if (fulfilment && fulfilment.status !== "dispatched" && fulfilment.status !== "cancelled") {
      const stamp = nowIso();
      sqlite.prepare(`UPDATE ops_fulfilments SET status = 'cancelled', updated_at = ? WHERE id = ?`).run(stamp, fulfilment.id);
      sqlite.prepare(`UPDATE ops_pick_lines SET status = 'cancelled' WHERE fulfilment_id = ? AND status = 'open'`).run(fulfilment.id);
      if (fulfilment.pickListId) closePickListIfDone(fulfilment.pickListId);
      sqlite
        .prepare(`INSERT INTO ops_audit_log (staff_id, warehouse_id, action, entity, entity_id, detail, created_at) VALUES (NULL, ?, 'fulfilment.cancel', 'order', ?, ?, ?)`)
        .run(fulfilment.warehouseId, String(orderId), actorLabel.slice(0, 200), stamp);
    }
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
