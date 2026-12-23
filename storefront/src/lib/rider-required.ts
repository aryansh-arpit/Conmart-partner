import type { CheckoutLang } from "./checkout-copy";
import { getSqlite } from "./db";

/** Commerce, delivery, and ops statuses that mean the order has left the store. */
export const RIDER_REQUIRED_STATUSES = [
  "out_for_delivery",
  "delivered",
  "dispatched",
  "picked_up",
  "OUT_FOR_DELIVERY",
  "PICKED_UP",
  "DELIVERED",
] as const;

export const RIDER_REQUIRED_MESSAGES = {
  en: "Assign a rider first.",
  hi: "पहले राइडर असाइन करें।",
  hinglish: "Pehle rider assign karein.",
} as const;

export function statusRequiresRider(status: string): boolean {
  const value = status.trim();
  return (RIDER_REQUIRED_STATUSES as readonly string[]).includes(value) || (RIDER_REQUIRED_STATUSES as readonly string[]).includes(value.toLowerCase());
}

export function orderHasAssignedRider(orderId: number): boolean {
  const row = getSqlite()
    .prepare("SELECT delivery_rider_id as deliveryRiderId, rider_id as riderId FROM orders WHERE id = ?")
    .get(orderId) as { deliveryRiderId: number | null; riderId: number | null } | undefined;
  return Boolean(row && ((row.deliveryRiderId && row.deliveryRiderId > 0) || (row.riderId && row.riderId > 0)));
}

export function riderRequiredMessage(lang: CheckoutLang = "en"): string {
  return RIDER_REQUIRED_MESSAGES[lang] || RIDER_REQUIRED_MESSAGES.en;
}

export function riderRequiredBlock(orderId: number, nextStatus: string): { ok: true } | { ok: false; code: "RIDER_REQUIRED"; messages: typeof RIDER_REQUIRED_MESSAGES } {
  if (!statusRequiresRider(nextStatus)) return { ok: true };
  if (orderHasAssignedRider(orderId)) return { ok: true };
  return { ok: false, code: "RIDER_REQUIRED", messages: RIDER_REQUIRED_MESSAGES };
}

export function filterStatusesRequiringRider(orderId: number, statuses: string[]): string[] {
  if (orderHasAssignedRider(orderId)) return statuses;
  return statuses.filter((status) => !statusRequiresRider(status));
}
