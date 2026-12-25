import { getSqlite, nowIso } from "../db";
import { sellableForStore } from "../sellable";
import { adjustStoreInventory } from "./stock";

/**
 * One stock number: storefront inventory (variant_id, store_id).
 *
 * A warehouse serves one store (ops_warehouses.store_id, same city). That inventory row is what
 * the website sells and what /ops/lookup shows as the total. Bin rows in ops_stock are only a
 * location breakdown, updated through the ledger in stock.ts together with inventory.
 *
 * Order placement reserves sellable stock and does not deduct physical inventory. The website
 * shows sellable = on-hand minus active reservations. Handover converts the reservation into a
 * physical deduction exactly once. Dispatch reduces the bin and writes the ledger, and puts
 * short (unpicked) units back when stock was already deducted. Cancel releases the reservation,
 * and returns physical stock only when handover already deducted it.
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
       WHERE l.warehouse_id = ? AND l.active = 1 AND COALESCE(l.quarantine, 0) = 0 AND s.variant_id = ?`,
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

/** Sellable quantity: on-hand minus active reservations for this warehouse's store. */
export function availableInWarehouse(warehouseId: number, variantId: number): number {
  const link = warehouseLink(warehouseId);
  if (!link) return 0;
  return sellableForStore(link.storeId, variantId);
}

/** Create a warehouse link when a store has none, so every order can reserve per warehouse. */
export function ensureWarehouseForStore(storeId: number): WarehouseLink | null {
  const existing = warehouseForStore(storeId);
  if (existing) return existing;
  const store = getSqlite().prepare(`SELECT id, city_id as cityId, name, slug FROM stores WHERE id = ?`).get(storeId) as
    | { id: number; cityId: number; name: string; slug: string }
    | undefined;
  if (!store) return null;
  const code = `S${store.id}`.slice(0, 16);
  try {
    getSqlite()
      .prepare(`INSERT INTO ops_warehouses (city_id, code, name, address, active, store_id, stock_sync) VALUES (?, ?, ?, '', 1, ?, 1)`)
      .run(store.cityId, code, store.name || `Store ${store.id}`, store.id);
  } catch {
    const raced = warehouseForStore(storeId);
    if (raced) return raced;
    getSqlite()
      .prepare(`INSERT INTO ops_warehouses (city_id, code, name, address, active, store_id, stock_sync) VALUES (?, ?, ?, '', 1, ?, 1)`)
      .run(store.cityId, `${code}-${Date.now()}`.slice(0, 16), store.name || `Store ${store.id}`, store.id);
  }
  return warehouseForStore(storeId);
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
 * Does not change physical inventory. sellable drops by the reserved qty. Throws when sellable
 * cannot cover a line that is not already reserved, so checkout can roll back.
 */
export function reserveForOrder(orderId: number, options: { staffId?: number | null; requireStock?: boolean } = {}): { warehouseId: number; created: number; variantIds: number[] } | null {
  return inTx(() => {
    const order = getSqlite()
      .prepare(`SELECT id, store_id as storeId, status, COALESCE(stock_deducted, 0) as stockDeducted FROM orders WHERE id = ?`)
      .get(orderId) as { id: number; storeId: number | null; status: string; stockDeducted: number } | undefined;
    if (!order || !order.storeId) return null;
    if (!["placed", "confirmed"].includes(order.status)) return null;
    if (order.stockDeducted && !options.staffId) {
      const already = getSqlite().prepare(`SELECT 1 as hit FROM ops_reservations WHERE order_id = ? AND kind = 'reserve'`).get(orderId);
      if (!already) return { warehouseId: warehouseForStore(order.storeId)?.id || 0, created: 0, variantIds: [] };
    }
    const link = ensureWarehouseForStore(order.storeId);
    if (!link) return null;
    let created = 0;
    const lines = orderVariantQty(orderId);
    for (const line of lines) {
      const exists = getSqlite()
        .prepare(`SELECT 1 as hit FROM ops_reservations WHERE order_id = ? AND variant_id = ? AND kind = 'reserve'`)
        .get(orderId, line.variantId);
      if (exists) continue;
      if (!order.stockDeducted && sellableForStore(order.storeId, line.variantId) < line.qty) {
        throw new Error("Stock changed while placing the order. Please try again.");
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

/**
 * Units reserved at order time but not picked go back to the same store takeStock deducted.
 * Picked units stay deducted. Call this before consumeForOrder, while the reservation is still open.
 */
export function restoreUnpickedToStorefront(orderId: number, picked: Map<number, number>): void {
  const order = getSqlite().prepare(`SELECT store_id as storeId, COALESCE(stock_deducted, 1) as stockDeducted FROM orders WHERE id = ?`).get(orderId) as { storeId: number | null; stockDeducted: number } | undefined;
  if (!order?.storeId || !order.stockDeducted) return;
  for (const line of orderVariantQty(orderId)) {
    const take = Math.min(line.qty, Math.max(0, picked.get(line.variantId) || 0));
    const rest = line.qty - take;
    if (rest > 0) adjustStoreInventory(order.storeId, line.variantId, rest);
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

/** Convert every open reservation on the order into a consume row. Idempotent. */
export function consumeOpenForOrder(orderId: number, staffId: number | null, note: string): void {
  inTx(() => {
    for (const row of openReservations(orderId)) {
      if (hasKind(orderId, row.variantId, "consume")) continue;
      insertReservation({ warehouseId: row.warehouseId, orderId, variantId: row.variantId, kind: "consume", qtyDelta: -row.net, staffId, note });
    }
  });
}

/**
 * Storefront hook, called inside the placeOrder transaction after order_items are written.
 * Records the reservation. Physical inventory stays until handover.
 */
export function opsAfterOrderPlaced(orderId: number): void {
  const reserved = reserveForOrder(orderId);
  if (!reserved) throw new Error("Stock changed while placing the order. Please try again.");
}

/**
 * Legacy checkout deducted inventory at placement and left the reserve row open.
 * After those orders are marked stock_deducted=1, close the leftover reservation so
 * sellable equals the already-decremented qty. Does not change inventory or order columns.
 * Runs once. Safe if 0023/0024 already ran or not: waits until stock_deducted exists.
 */
export function closeLegacyDeductedReservations(sqlite = getSqlite()): number {
  const haveOrders = new Set((sqlite.pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  if (!haveOrders.has("stock_deducted")) return 0;
  const table = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ops_reservations'").get() as { name: string } | undefined;
  if (!table) return 0;
  const marker = sqlite.prepare("SELECT value FROM settings WHERE key = ?").get("legacy_reservation_close_v1") as { value: string } | undefined;
  if (marker?.value === "done") return 0;
  const open = sqlite
    .prepare(
      `SELECT r.warehouse_id as warehouseId, r.order_id as orderId, r.variant_id as variantId, SUM(r.qty_delta) as net
       FROM ops_reservations r
       JOIN orders o ON o.id = r.order_id
       WHERE COALESCE(o.stock_deducted, 0) = 1
       GROUP BY r.warehouse_id, r.order_id, r.variant_id
       HAVING SUM(r.qty_delta) > 0`,
    )
    .all() as { warehouseId: number; orderId: number; variantId: number; net: number }[];
  let closed = 0;
  const stamp = nowIso();
  const insert = sqlite.prepare(
    `INSERT INTO ops_reservations (warehouse_id, order_id, variant_id, kind, qty_delta, staff_id, note, created_at)
     VALUES (?, ?, ?, 'consume', ?, NULL, 'legacy-backfill', ?)`,
  );
  for (const row of open) {
    const consumed = sqlite.prepare(`SELECT 1 as hit FROM ops_reservations WHERE order_id = ? AND variant_id = ? AND kind = 'consume'`).get(row.orderId, row.variantId);
    if (consumed) continue;
    insert.run(row.warehouseId, row.orderId, row.variantId, -row.net, stamp);
    closed += 1;
  }
  sqlite.prepare("INSERT INTO settings (key, value) VALUES ('legacy_reservation_close_v1', 'done') ON CONFLICT(key) DO UPDATE SET value = 'done'").run();
  return closed;
}

/** Backfill open orders that were never deducted. Orders with stock_deducted=1 get no reservation. */
export function backfillOpenReservations(): number {
  const sqlite = getSqlite();
  const marker = sqlite.prepare("SELECT value FROM settings WHERE key = ?").get("stock_reservation_backfill_v1") as { value: string } | undefined;
  if (marker?.value === "done") return 0;
  let created = 0;
  try {
    const rows = sqlite
      .prepare(
        `SELECT id FROM orders
         WHERE COALESCE(stock_deducted, 0) = 0
           AND status NOT IN ('cancelled', 'delivered')
           AND store_id IS NOT NULL`,
      )
      .all() as { id: number }[];
    for (const row of rows) {
      const reserved = reserveForOrder(row.id);
      if (reserved?.created) created += reserved.created;
    }
  } catch (error) {
    console.error("reservation backfill", error instanceof Error ? error.message : "error");
  }
  sqlite.prepare("INSERT INTO settings (key, value) VALUES ('stock_reservation_backfill_v1', 'done') ON CONFLICT(key) DO UPDATE SET value = 'done'").run();
  return created;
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
