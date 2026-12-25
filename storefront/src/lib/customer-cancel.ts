import { getSqlite } from "./db";
import { cancelOrderRecord } from "./admin-phase1";
import { getSetting } from "./settings";
import type { LangMessages } from "./api-errors";

export const CANCEL_NOT_ALLOWED: LangMessages = {
  en: "This order can no longer be cancelled.",
  hi: "यह ऑर्डर अब रद्द नहीं किया जा सकता।",
  hinglish: "Yeh order ab cancel nahi ho sakta.",
};

export const CANCEL_DISABLED: LangMessages = {
  en: "Customer cancel is switched off.",
  hi: "ग्राहक द्वारा रद्द करना बंद है।",
  hinglish: "Customer cancel band hai.",
};

function handedOver(orderId: number): boolean {
  const cols = new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  if (!cols.has("handed_over_at")) return false;
  const row = getSqlite().prepare(`SELECT handed_over_at as at, delivery_status as deliveryStatus FROM orders WHERE id = ?`).get(orderId) as
    | { at: string | null; deliveryStatus: string }
    | undefined;
  if (!row) return false;
  if (row.at) return true;
  return ["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"].includes(row.deliveryStatus);
}

export function customerCanCancel(orderId: number): boolean {
  if (getSetting("customer_cancel_before_handover") !== "true") return false;
  const order = getSqlite().prepare(`SELECT status FROM orders WHERE id = ?`).get(orderId) as { status: string } | undefined;
  if (!order || order.status === "cancelled" || order.status === "delivered") return false;
  const delivery = getSqlite().prepare(`SELECT COALESCE(delivery_status, '') as deliveryStatus FROM orders WHERE id = ?`).get(orderId) as { deliveryStatus: string } | undefined;
  if (delivery && ["DELIVERED", "CANCELLED", "FAILED"].includes(delivery.deliveryStatus.toUpperCase())) return false;
  return !handedOver(orderId);
}

export function customerCancelOrder(
  orderId: number,
  actor: string,
  reason = "Customer cancelled from Track",
): { ok: true; replayed: boolean } | { ok: false; code: string; messages: LangMessages; status: number } {
  if (getSetting("customer_cancel_before_handover") !== "true") {
    return { ok: false, code: "CANCEL_NOT_ALLOWED", messages: CANCEL_DISABLED, status: 409 };
  }
  const order = getSqlite().prepare(`SELECT id, status FROM orders WHERE id = ?`).get(orderId) as { id: number; status: string } | undefined;
  if (!order) return { ok: false, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404 };
  if (order.status === "cancelled") return { ok: true, replayed: true };
  if (handedOver(orderId) || order.status === "delivered") {
    return { ok: false, code: "CANCEL_NOT_ALLOWED", messages: CANCEL_NOT_ALLOWED, status: 409 };
  }
  const cancelled = cancelOrderRecord(orderId, actor, reason);
  if (!cancelled.ok) {
    if (/no longer|changed/i.test(cancelled.error)) return { ok: false, code: "CANCEL_NOT_ALLOWED", messages: CANCEL_NOT_ALLOWED, status: 409 };
    return { ok: false, code: "invalid", messages: { en: cancelled.error, hi: cancelled.error, hinglish: cancelled.error }, status: 400 };
  }
  return { ok: true, replayed: false };
}
