import { eq } from "drizzle-orm";
import { cancelOrderRecord } from "./admin-phase1";
import { dispatchAfterConfirm } from "./confirm-dispatch";
import { getDb, nowIso } from "./db";
import { orderEvents, orders } from "./db/schema";
import { audit, notifyOrder } from "./notify";
import { allowedTargets, type OrderStatus } from "./permissions";
import { scheduleOrderStatusPush } from "./push";
import { scheduleStaffHooterStopIfPlaced } from "./fcm-hooter";
import { riderRequiredBlock, riderRequiredMessage } from "./rider-required";
import { syncFromCommerce } from "./order-status-sync";
import type { CheckoutLang } from "./checkout-copy";
import type { Role } from "./permissions";

export async function applyStaffOrderStatus(input: {
  orderId: number;
  status: OrderStatus;
  note: string;
  actor: string;
  staffId: number;
  role: Role;
  storeId: number | null;
  lang?: CheckoutLang;
}): Promise<{ ok: true; status: string } | { ok: false; error: string; code?: string }> {
  const order = getDb().select().from(orders).where(eq(orders.id, input.orderId)).get();
  if (!order) return { ok: false, error: "missing" };
  if (input.role === "store_manager" && input.storeId && order.storeId !== input.storeId) return { ok: false, error: "not-allowed" };
  if (!allowedTargets(order.status as OrderStatus, input.role).includes(input.status)) return { ok: false, error: "status" };
  const riderGate = riderRequiredBlock(input.orderId, input.status);
  if (!riderGate.ok) return { ok: false, error: riderRequiredMessage(input.lang || "en"), code: "RIDER_REQUIRED" };
  if (input.status === "cancelled") {
    if (!input.note.trim()) return { ok: false, error: "Add a cancel reason." };
    const cancelled = cancelOrderRecord(input.orderId, input.actor, input.note);
    if (!cancelled.ok) return { ok: false, error: cancelled.error };
    audit(input.staffId, "order.status", "order", String(input.orderId), `${order.status} -> cancelled`);
    scheduleOrderStatusPush(input.orderId, "cancelled");
    await notifyOrder(input.orderId);
    return { ok: true, status: "cancelled" };
  }
  getDb()
    .update(orders)
    .set({
      status: input.status,
      cancelReason: order.cancelReason,
      paymentStatus: input.status === "delivered" && order.paymentMethod === "cod" ? "paid" : order.paymentStatus,
      updatedAt: nowIso(),
    })
    .where(eq(orders.id, input.orderId))
    .run();
  getDb().insert(orderEvents).values({ orderId: input.orderId, status: input.status, note: input.note, actor: input.actor, createdAt: nowIso() }).run();
  audit(input.staffId, "order.status", "order", String(input.orderId), `${order.status} -> ${input.status}`);
  syncFromCommerce(input.orderId, { actor: input.actor, staffId: input.staffId, note: input.note, source: "commerce" });
  scheduleOrderStatusPush(input.orderId, input.status);
  scheduleStaffHooterStopIfPlaced(input.orderId, order.status, input.status);
  if (input.status === "confirmed") dispatchAfterConfirm(input.orderId, input.actor);
  await notifyOrder(input.orderId);
  return { ok: true, status: input.status };
}
