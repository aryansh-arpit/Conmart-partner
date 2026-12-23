import { getSqlite } from "./db";
import { offerNextRider } from "./delivery";
import { ruleFor, runAutoDispatch } from "./phase23-data";

export type ConfirmDispatchResult = { ok: boolean; detail: string };

/**
 * Same post-confirm dispatch as the store desk: auto-dispatch rule when enabled
 * (trigger, radius, max active, match_vehicle, direct_assign, timeout), otherwise
 * offer the nearest free rider.
 */
export function dispatchAfterConfirm(orderId: number, actor: string): ConfirmDispatchResult {
  const order = getSqlite()
    .prepare("SELECT id, city_id as cityId, store_id as storeId FROM orders WHERE id = ?")
    .get(orderId) as { id: number; cityId: number; storeId: number | null } | undefined;
  if (!order) return { ok: false, detail: "Order not found." };
  try {
    if (ruleFor(order.cityId, order.storeId || 0)?.enabled) {
      const ruled = runAutoDispatch(orderId, actor);
      return { ok: ruled.ok, detail: ruled.detail };
    }
    const offered = offerNextRider(orderId, actor);
    return offered.ok ? { ok: true, detail: offered.riderName } : { ok: false, detail: offered.error };
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    console.error("auto-assign failed", message);
    return { ok: false, detail: message };
  }
}
