import { getSqlite, nowIso } from "./db";

/** Claim the purchase analytics event for an accepted order. Returns true only the first time. */
export function claimPurchaseEvent(orderId: number): boolean {
  const sqlite = getSqlite();
  return sqlite.transaction(() => {
    const row = sqlite.prepare("SELECT id, status, purchase_event_at as at FROM orders WHERE id = ?").get(orderId) as
      | { id: number; status: string; at: string | null }
      | undefined;
    if (!row) return false;
    if (row.status === "cancelled" || row.status === "quote") return false;
    if (row.at) return false;
    const claimed = sqlite.prepare("UPDATE orders SET purchase_event_at = ? WHERE id = ? AND (purchase_event_at IS NULL OR purchase_event_at = '')").run(nowIso(), orderId);
    return claimed.changes === 1;
  }).immediate();
}

export function purchaseEventClaimed(orderId: number): boolean {
  const row = getSqlite().prepare("SELECT purchase_event_at as at FROM orders WHERE id = ?").get(orderId) as { at: string | null } | undefined;
  return Boolean(row?.at);
}
