import { getSqlite } from "./db";

export type FinanceRange = { from: string; to: string; cityId?: number; storeId?: number };

function bounds(range: FinanceRange) {
  return {
    from: `${range.from}T00:00:00.000Z`,
    to: `${range.to}T23:59:59.999Z`,
    cityId: range.cityId || 0,
    storeId: range.storeId || 0,
  };
}

/** Read-only finance totals. This function never writes. */
export function financeReport(range: FinanceRange) {
  const sqlite = getSqlite();
  const { from, to, cityId, storeId } = bounds(range);
  const filter = `COALESCE(o.is_test, 0) = 0 AND o.created_at >= ? AND o.created_at <= ? AND (? = 0 OR o.city_id = ?) AND (? = 0 OR o.store_id = ?)`;
  const params = [from, to, cityId, cityId, storeId, storeId];
  const ordered = sqlite
    .prepare(`SELECT COALESCE(SUM(o.total_paise), 0) as gmv, COUNT(*) as orders FROM orders o WHERE ${filter} AND o.status != 'cancelled'`)
    .get(...params) as { gmv: number; orders: number };
  const delivered = sqlite
    .prepare(`SELECT COALESCE(SUM(o.total_paise), 0) as gmv, COUNT(*) as orders FROM orders o WHERE ${filter} AND o.status = 'delivered'`)
    .get(...params) as { gmv: number; orders: number };
  const collected = sqlite
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(o.cod_collected_paise, o.total_paise)), 0) as paise, COUNT(*) as orders
       FROM orders o WHERE ${filter} AND o.payment_method = 'cod' AND o.payment_status IN ('collected', 'paid')`,
    )
    .get(...params) as { paise: number; orders: number };
  const deposited = sqlite
    .prepare(
      `SELECT COALESCE(SUM(e.amount_paise), 0) as paise
       FROM rider_cod_entries e
       JOIN orders o ON o.id = e.order_id
       WHERE e.kind IN ('handover', 'settled') AND ${filter}`,
    )
    .get(...params) as { paise: number };
  const pending = sqlite
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(o.cod_collected_paise, o.total_paise)), 0) as paise, COUNT(*) as orders
       FROM orders o WHERE ${filter} AND o.payment_method = 'cod' AND o.payment_status = 'collected'`,
    )
    .get(...params) as { paise: number; orders: number };
  const mismatches = sqlite
    .prepare(`SELECT COUNT(*) as n FROM orders o WHERE ${filter} AND o.cod_mismatch = 1`)
    .get(...params) as { n: number };
  const refunds = sqlite
    .prepare(
      `SELECT COALESCE(SUM(r.amount_paise), 0) as paise, COUNT(*) as n
       FROM order_refunds r JOIN orders o ON o.id = r.order_id
       WHERE ${filter}`,
    )
    .get(...params) as { paise: number; n: number };
  return {
    orderedGmvPaise: ordered.gmv,
    orderedCount: ordered.orders,
    deliveredPaise: delivered.gmv,
    deliveredCount: delivered.orders,
    codCollectedPaise: collected.paise,
    codCollectedCount: collected.orders,
    codDepositedPaise: deposited.paise,
    codPendingPaise: pending.paise,
    codPendingCount: pending.orders,
    mismatchCount: mismatches.n,
    refundPaise: refunds.paise,
    refundCount: refunds.n,
    ...waivedFees(range),
  };
}

function waivedFees(range: FinanceRange) {
  try {
    const { waivedFeeReport } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
    return waivedFeeReport(range);
  } catch {
    return { waivedPaise: 0, waivedCount: 0, originalDeliveryPaise: 0 };
  }
}

export function dailyReconciliation(day: string, cityId = 0, storeId = 0) {
  return { day, ...financeReport({ from: day, to: day, cityId, storeId }) };
}

export function missingImageReport() {
  return getSqlite()
    .prepare(
      `SELECT p.id, p.sku, p.name, p.slug
       FROM products p
       WHERE p.enabled = 1 AND p.deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM product_images i
           WHERE i.product_id = p.id AND TRIM(COALESCE(i.url, '')) != ''
         )
       ORDER BY p.id`,
    )
    .all() as { id: number; sku: string; name: string; slug: string }[];
}
