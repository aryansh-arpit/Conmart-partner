import { getSqlite, nowIso } from "./db";
import { takeStock } from "./checkout";
import { consumeOpenForOrder, warehouseForStore, warehouseLink } from "./ops/reservations";
import { audit } from "./notify";
import type { LangMessages } from "./api-errors";

export const HANDOVER_REQUIRED: LangMessages = {
  en: "The warehouse has not handed this order to you yet. Wait for handover before pickup.",
  hi: "वेयरहाउस ने यह ऑर्डर अभी आपको नहीं सौंपा है। पिकअप से पहले हैंडओवर का इंतज़ार करें।",
  hinglish: "Warehouse ne yeh order abhi aapko nahi diya hai. Pickup se pehle handover ka wait karein.",
};

export const HANDOVER_WRONG_RIDER: LangMessages = {
  en: "This order was handed over to a different rider.",
  hi: "यह ऑर्डर किसी और राइडर को सौंपा गया है।",
  hinglish: "Yeh order kisi aur rider ko handover hua hai.",
};

function cols(): Set<string> {
  return new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
}

export function orderHandedOver(orderId: number, riderId: number): { ok: true } | { ok: false; code: "HANDOVER_REQUIRED" | "HANDOVER_WRONG_RIDER"; messages: LangMessages } {
  if (!cols().has("handed_over_at")) return { ok: true };
  const row = getSqlite()
    .prepare("SELECT handed_over_at as at, handed_over_rider_id as riderId, delivery_status as deliveryStatus FROM orders WHERE id = ?")
    .get(orderId) as { at: string | null; riderId: number | null; deliveryStatus: string } | undefined;
  if (!row) return { ok: false, code: "HANDOVER_REQUIRED", messages: HANDOVER_REQUIRED };
  if (["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"].includes(row.deliveryStatus)) return { ok: true };
  if (!row.at) return { ok: false, code: "HANDOVER_REQUIRED", messages: HANDOVER_REQUIRED };
  if (row.riderId && row.riderId !== riderId) return { ok: false, code: "HANDOVER_WRONG_RIDER", messages: HANDOVER_WRONG_RIDER };
  return { ok: true };
}

function storeForOrder(order: { storeId: number | null; warehouseId: number | null }): number | null {
  if (order.warehouseId) {
    const link = warehouseLink(order.warehouseId);
    if (link?.storeId) return link.storeId;
  }
  if (order.storeId) {
    const link = warehouseForStore(order.storeId);
    return link?.storeId || order.storeId;
  }
  return null;
}

export function deductStockOnce(orderId: number): { ok: true; deducted: boolean } | { ok: false; error: string } {
  const sqlite = getSqlite();
  if (!cols().has("stock_deducted")) return { ok: true, deducted: false };
  const order = sqlite
    .prepare("SELECT id, store_id as storeId, warehouse_id as warehouseId, COALESCE(stock_deducted, 0) as deducted FROM orders WHERE id = ?")
    .get(orderId) as { id: number; storeId: number | null; warehouseId: number | null; deducted: number } | undefined;
  if (!order) return { ok: false, error: "Order not found." };
  if (order.deducted) return { ok: true, deducted: false };
  const storeId = storeForOrder(order);
  const lines = sqlite.prepare("SELECT variant_id as variantId, qty FROM order_items WHERE order_id = ? AND variant_id IS NOT NULL").all(orderId) as { variantId: number; qty: number }[];
  try {
    if (storeId && lines.length) takeStock(storeId, lines);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Stock could not be deducted." };
  }
  const marked = sqlite.prepare("UPDATE orders SET stock_deducted = 1, updated_at = ? WHERE id = ? AND COALESCE(stock_deducted, 0) = 0").run(nowIso(), orderId);
  if (marked.changes !== 1) return { ok: true, deducted: false };
  consumeOpenForOrder(orderId, null, "handover");
  return { ok: true, deducted: Boolean(storeId && lines.length) };
}

export function handoverOrder(input: {
  orderId: number;
  riderId: number;
  actor: string;
  staffId?: number | null;
  staffName?: string;
  staffKind?: "admin" | "ops";
}): { ok: true; replayed: boolean; stockDeducted: boolean } | { ok: false; error: string; code: string } {
  const sqlite = getSqlite();
  const order = sqlite
    .prepare(
      `SELECT id, status, delivery_status as deliveryStatus, delivery_rider_id as riderId, store_id as storeId,
              warehouse_id as warehouseId, handed_over_at as handedOverAt, handed_over_rider_id as handedRider
       FROM orders WHERE id = ?`,
    )
    .get(input.orderId) as
    | { id: number; status: string; deliveryStatus: string; riderId: number | null; storeId: number | null; warehouseId: number | null; handedOverAt: string | null; handedRider: number | null }
    | undefined;
  if (!order) return { ok: false, error: "Order not found.", code: "not_found" };
  if (order.status === "cancelled" || order.status === "delivered") return { ok: false, error: "This order is already finished.", code: "conflict" };
  if (!input.riderId) return { ok: false, error: "Choose the rider who is taking the order.", code: "invalid" };
  if (order.riderId && order.riderId !== input.riderId) return { ok: false, error: "Hand the order to the assigned rider.", code: "HANDOVER_WRONG_RIDER" };
  if (order.handedOverAt && order.handedRider === input.riderId) {
    const stock = deductStockOnce(input.orderId);
    if (!stock.ok) return { ok: false, error: stock.error, code: "stock" };
    return { ok: true, replayed: true, stockDeducted: stock.deducted };
  }
  const stock = deductStockOnce(input.orderId);
  if (!stock.ok) return { ok: false, error: stock.error, code: "stock" };
  const now = nowIso();
  const staffName = (input.staffName || input.actor).slice(0, 120);
  const staffKind = input.staffKind || "admin";
  const have = cols();
  if (have.has("handed_over_staff_id")) {
    sqlite
      .prepare(
        "UPDATE orders SET handed_over_at = ?, handed_over_rider_id = ?, delivery_rider_id = COALESCE(delivery_rider_id, ?), handed_over_staff_id = ?, handed_over_staff_name = ?, handed_over_staff_kind = ?, updated_at = ? WHERE id = ?",
      )
      .run(now, input.riderId, input.riderId, input.staffId ?? null, staffName, staffKind, now, input.orderId);
  } else {
    sqlite
      .prepare("UPDATE orders SET handed_over_at = ?, handed_over_rider_id = ?, delivery_rider_id = COALESCE(delivery_rider_id, ?), updated_at = ? WHERE id = ?")
      .run(now, input.riderId, input.riderId, now, input.orderId);
  }
  sqlite
    .prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'handed_over', ?, ?, ?)")
    .run(input.orderId, `Handed to rider ${input.riderId} by ${staffName}`, input.actor.slice(0, 120), now);
  audit(input.staffKind === "ops" ? null : input.staffId ?? null, "order.handover", "order", String(input.orderId), `rider ${input.riderId} staff ${input.staffId ?? ""} ${staffName}`);
  return { ok: true, replayed: false, stockDeducted: stock.deducted };
}

export function backfillHandoverAndStock(sqlite = getSqlite()): void {
  const have = new Set((sqlite.pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  if (!have.has("stock_deducted") || !have.has("handed_over_at")) return;
  const marker = sqlite.prepare("SELECT value FROM settings WHERE key = ?").get("handover_stock_backfill_v1") as { value: string } | undefined;
  if (marker?.value === "done") return;
  sqlite.prepare("UPDATE orders SET stock_deducted = 1 WHERE COALESCE(stock_deducted, 0) = 0").run();
  sqlite
    .prepare(
      `UPDATE orders SET handed_over_at = COALESCE(handed_over_at, updated_at), handed_over_rider_id = COALESCE(handed_over_rider_id, delivery_rider_id)
       WHERE delivery_status IN ('PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED')`,
    )
    .run();
  sqlite.prepare("INSERT INTO settings (key, value) VALUES ('handover_stock_backfill_v1', 'done') ON CONFLICT(key) DO UPDATE SET value = 'done'").run();
}
