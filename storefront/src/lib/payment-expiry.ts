import { cancelOrderRecord } from "./admin-phase1";
import { getSqlite } from "./db";
import { RAZORPAY_UNPAID_TTL_MS } from "./sellable";

/**
 * Unpaid Razorpay orders expire after RAZORPAY_UNPAID_TTL_MS (30 minutes).
 * There was no separate payment timeout in the storefront; rider-offer expiry
 * is a different clock. This sweep cancels the order and releases its reservation.
 */
export function sweepExpiredRazorpayOrders(now = Date.now()): number {
  const cutoff = new Date(now - RAZORPAY_UNPAID_TTL_MS).toISOString();
  let rows: { id: number }[] = [];
  try {
    rows = getSqlite()
      .prepare(
        `SELECT id FROM orders
         WHERE payment_method = 'razorpay' AND payment_status = 'pending'
           AND status NOT IN ('cancelled', 'delivered')
           AND created_at <= ?`,
      )
      .all(cutoff) as { id: number }[];
  } catch {
    return 0;
  }
  let cancelled = 0;
  for (const row of rows) {
    const result = cancelOrderRecord(row.id, "system", "Online payment expired");
    if (result.ok) cancelled += 1;
  }
  return cancelled;
}

export function razorpayUnpaidTtlMinutes(): number {
  return Math.round(RAZORPAY_UNPAID_TTL_MS / 60000);
}
