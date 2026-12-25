import { getSqlite } from "./db";

/**
 * sellable = physical on-hand minus active reservations, per store/warehouse.
 * Catalog qty and availability checks read this number so the website never shows
 * more stock than can still be sold.
 *
 * Unpaid Razorpay orders hold their reservation until payment or until
 * RAZORPAY_UNPAID_TTL_MS (30 minutes) elapses, then the expiry sweep cancels
 * the order and releases the reservation.
 *
 * There was no separate storefront payment timeout. Rider-offer expiry is a
 * different clock. 30 minutes matches a typical unpaid checkout window.
 */

export const RAZORPAY_UNPAID_TTL_MS = 30 * 60 * 1000;

const RESERVED_SQL = `COALESCE((
  SELECT SUM(r.qty_delta) FROM ops_reservations r
  JOIN ops_warehouses w ON w.id = r.warehouse_id
  WHERE w.store_id = inv.store_id AND r.variant_id = inv.variant_id
), 0)`;

const QUARANTINE_SQL = `COALESCE(inv.quarantine_qty, 0)`;

/** City sellable qty. variantExpr and cityExpr are SQL fragments already bound by the caller. */
export function sellableCitySql(variantExpr: string, cityExpr: string): string {
  return `(SELECT COALESCE(SUM(CASE WHEN inv.qty - ${RESERVED_SQL} - ${QUARANTINE_SQL} > 0 THEN inv.qty - ${RESERVED_SQL} - ${QUARANTINE_SQL} ELSE 0 END), 0)
    FROM inventory inv JOIN stores s ON s.id = inv.store_id
    WHERE inv.variant_id = ${variantExpr} AND s.city_id = ${cityExpr} AND s.enabled = 1 AND inv.in_stock = 1)`;
}

/** City reserved qty still held by open orders. */
export function reservedCitySql(variantExpr: string, cityExpr: string): string {
  return `(SELECT COALESCE(SUM(CASE WHEN ${RESERVED_SQL} > 0 THEN ${RESERVED_SQL} ELSE 0 END), 0)
    FROM inventory inv JOIN stores s ON s.id = inv.store_id
    WHERE inv.variant_id = ${variantExpr} AND s.city_id = ${cityExpr} AND s.enabled = 1)`;
}

export function reservedForStore(storeId: number, variantId: number): number {
  try {
    const row = getSqlite()
      .prepare(
        `SELECT COALESCE(SUM(r.qty_delta), 0) as qty
         FROM ops_reservations r
         JOIN ops_warehouses w ON w.id = r.warehouse_id
         WHERE w.store_id = ? AND r.variant_id = ?`,
      )
      .get(storeId, variantId) as { qty: number };
    return Math.max(0, row?.qty ?? 0);
  } catch {
    return 0;
  }
}

export function onHandForStore(storeId: number, variantId: number): number {
  const row = getSqlite().prepare(`SELECT qty, in_stock as inStock FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as
    | { qty: number; inStock: number }
    | undefined;
  if (!row || !row.inStock) return 0;
  return Math.max(0, Number(row.qty || 0));
}

export function quarantineForStore(storeId: number, variantId: number): number {
  try {
    const row = getSqlite()
      .prepare(`SELECT COALESCE(quarantine_qty, 0) as qty FROM inventory WHERE variant_id = ? AND store_id = ?`)
      .get(variantId, storeId) as { qty: number } | undefined;
    return Math.max(0, Number(row?.qty || 0));
  } catch {
    return 0;
  }
}

/** sellable = on-hand minus active reservations minus quarantine. */
export function sellableForStore(storeId: number, variantId: number): number {
  return Math.max(0, onHandForStore(storeId, variantId) - reservedForStore(storeId, variantId) - quarantineForStore(storeId, variantId));
}

export function sellableForCity(cityId: number, variantId: number): number {
  const stores = getSqlite().prepare(`SELECT id FROM stores WHERE city_id = ? AND enabled = 1`).all(cityId) as { id: number }[];
  return stores.reduce((sum, store) => sum + sellableForStore(store.id, variantId), 0);
}

export function reservedForCity(cityId: number, variantId: number): number {
  const stores = getSqlite().prepare(`SELECT id FROM stores WHERE city_id = ? AND enabled = 1`).all(cityId) as { id: number }[];
  return stores.reduce((sum, store) => sum + reservedForStore(store.id, variantId), 0);
}
