import { getSqlite, nowIso } from "../db";
import { returnStock } from "../checkout";
import { warehouseForStore, warehouseLink } from "./reservations";
import { postMovement } from "./stock";
import { receiveToQuarantine } from "./quarantine";
import { resolveExceptions } from "./exceptions";
import { opsAudit } from "./audit";

export const RETURN_MESSAGES = {
  RETURN_NOT_READY: {
    en: "This order is not ready for a warehouse return.",
    hi: "यह ऑर्डर वेयरहाउस रिटर्न के लिए तैयार नहीं है।",
    hinglish: "Yeh order warehouse return ke liye ready nahi hai.",
  },
  RETURN_QC_QTY: {
    en: "QC quantities must add up to the received quantity.",
    hi: "QC मात्रा प्राप्त मात्रा के बराबर होनी चाहिए।",
    hinglish: "QC quantity received quantity ke barabar honi chahiye.",
  },
};

function defaultBin(warehouseId: number): number | null {
  const row = getSqlite()
    .prepare(`SELECT id FROM ops_locations WHERE warehouse_id = ? AND active = 1 AND kind = 'bin' ORDER BY sort_key, id LIMIT 1`)
    .get(warehouseId) as { id: number } | undefined;
  return row?.id ?? null;
}

export function startWarehouseReturn(orderId: number, kind: "failed" | "late_cancel" | "exchange" = "failed"): { ok: true; id: number } | { ok: false; error: string; code: string } {
  const sqlite = getSqlite();
  const order = sqlite.prepare(`SELECT id, store_id as storeId, delivery_status as deliveryStatus, status FROM orders WHERE id = ?`).get(orderId) as
    | { id: number; storeId: number | null; deliveryStatus: string; status: string }
    | undefined;
  if (!order) return { ok: false, error: "Order not found.", code: "not_found" };
  if (kind === "failed" && order.deliveryStatus !== "FAILED") return { ok: false, error: RETURN_MESSAGES.RETURN_NOT_READY.en, code: "RETURN_NOT_READY" };
  if (kind !== "failed" && order.status !== "cancelled" && kind !== "exchange") return { ok: false, error: RETURN_MESSAGES.RETURN_NOT_READY.en, code: "RETURN_NOT_READY" };
  const existing = sqlite.prepare(`SELECT id FROM ops_returns WHERE order_id = ?`).get(orderId) as { id: number } | undefined;
  if (existing) return { ok: true, id: existing.id };
  const warehouse = warehouseForStore(order.storeId);
  if (!warehouse) return { ok: false, error: RETURN_MESSAGES.RETURN_NOT_READY.en, code: "RETURN_NOT_READY" };
  const inserted = sqlite
    .prepare(`INSERT INTO ops_returns (order_id, warehouse_id, status, created_at) VALUES (?, ?, 'pending', ?)`)
    .run(orderId, warehouse.id, nowIso());
  const id = Number(inserted.lastInsertRowid);
  const items = sqlite.prepare(`SELECT variant_id as variantId, SUM(qty) as qty FROM order_items WHERE order_id = ? AND variant_id IS NOT NULL GROUP BY variant_id`).all(orderId) as {
    variantId: number;
    qty: number;
  }[];
  const insertLine = sqlite.prepare(`INSERT INTO ops_return_lines (return_id, variant_id, qty, qc_sellable, qc_quarantine) VALUES (?, ?, ?, 0, 0)`);
  for (const item of items) insertLine.run(id, item.variantId, item.qty);
  return { ok: true, id };
}

export function startReturnForFailedDelivery(orderId: number): { ok: true; id: number } | { ok: false; error: string; code: string } {
  return startWarehouseReturn(orderId, "failed");
}

export function receiveReturn(orderId: number, staffId: number | null, note = ""): { ok: true; id: number; replayed: boolean } | { ok: false; error: string; code: string; messages: { en: string; hi: string; hinglish: string } } {
  const existing = getSqlite().prepare(`SELECT id FROM ops_returns WHERE order_id = ?`).get(orderId) as { id: number } | undefined;
  const started = existing ? { ok: true as const, id: existing.id } : startReturnForFailedDelivery(orderId);
  if (!started.ok) return { ...started, messages: RETURN_MESSAGES.RETURN_NOT_READY };
  const sqlite = getSqlite();
  const row = sqlite.prepare(`SELECT id, status FROM ops_returns WHERE id = ?`).get(started.id) as { id: number; status: string };
  if (row.status === "received" || row.status === "qc_done") return { ok: true, id: row.id, replayed: true };
  sqlite.prepare(`UPDATE ops_returns SET status = 'received', received_by = ?, received_at = ?, note = ? WHERE id = ?`).run(staffId, nowIso(), note.slice(0, 300), row.id);
  opsAudit(staffId, null, "return.receive", "order", String(orderId), note.slice(0, 200));
  try {
    const order = sqlite.prepare(`SELECT status, COALESCE(return_to_warehouse, 0) as back, store_id as storeId FROM orders WHERE id = ?`).get(orderId) as
      | { status: string; back: number; storeId: number | null }
      | undefined;
    if (order?.status === "cancelled" && order.back && order.storeId) {
      const items = sqlite.prepare(`SELECT variant_id as variantId, qty FROM order_items WHERE order_id = ?`).all(orderId) as { variantId: number | null; qty: number }[];
      returnStock(order.storeId, items);
      sqlite.prepare(`UPDATE orders SET return_to_warehouse_status = 'received', updated_at = ? WHERE id = ?`).run(nowIso(), orderId);
    }
  } catch (error) {
    console.error("restock on return receipt", error instanceof Error ? error.message : "error");
  }
  return { ok: true, id: row.id, replayed: false };
}

export function qcReturn(
  orderId: number,
  staffId: number | null,
  lines: { variantId: number; sellable: number; quarantine: number }[],
  locationId?: number,
): { ok: true } | { ok: false; error: string; code: string; messages: { en: string; hi: string; hinglish: string } } {
  const sqlite = getSqlite();
  const ret = sqlite.prepare(`SELECT id, warehouse_id as warehouseId, status FROM ops_returns WHERE order_id = ?`).get(orderId) as
    | { id: number; warehouseId: number; status: string }
    | undefined;
  if (!ret || (ret.status !== "received" && ret.status !== "qc_done")) {
    return { ok: false, error: RETURN_MESSAGES.RETURN_NOT_READY.en, code: "RETURN_NOT_READY", messages: RETURN_MESSAGES.RETURN_NOT_READY };
  }
  if (ret.status === "qc_done") return { ok: true };
  const stored = sqlite.prepare(`SELECT variant_id as variantId, qty FROM ops_return_lines WHERE return_id = ?`).all(ret.id) as { variantId: number; qty: number }[];
  const bin = locationId || defaultBin(ret.warehouseId);
  if (!bin) return { ok: false, error: RETURN_MESSAGES.RETURN_NOT_READY.en, code: "RETURN_NOT_READY", messages: RETURN_MESSAGES.RETURN_NOT_READY };
  const link = warehouseLink(ret.warehouseId);
  try {
    sqlite.transaction(() => {
      for (const line of stored) {
        const qc = lines.find((row) => row.variantId === line.variantId) || { variantId: line.variantId, sellable: line.qty, quarantine: 0 };
        if (qc.sellable + qc.quarantine !== line.qty || qc.sellable < 0 || qc.quarantine < 0) {
          throw Object.assign(new Error("qc"), { code: "RETURN_QC_QTY" });
        }
        if (qc.sellable > 0) {
          postMovement({
            warehouseId: ret.warehouseId,
            locationId: bin,
            variantId: line.variantId,
            staffId,
            reason: "return_qc_sellable",
            referenceType: "return",
            referenceId: String(ret.id),
            qtyDelta: qc.sellable,
          });
        }
        if (qc.quarantine > 0) {
          receiveToQuarantine({
            warehouseId: ret.warehouseId,
            variantId: line.variantId,
            qty: qc.quarantine,
            staffId,
            reason: "return_qc_quarantine",
            referenceType: "return",
            referenceId: String(ret.id),
          });
        }
        sqlite.prepare(`UPDATE ops_return_lines SET qc_sellable = ?, qc_quarantine = ? WHERE return_id = ? AND variant_id = ?`).run(qc.sellable, qc.quarantine, ret.id, line.variantId);
      }
      sqlite.prepare(`UPDATE ops_returns SET status = 'qc_done', qc_by = ?, qc_at = ?, qc_result = ? WHERE id = ?`).run(staffId, nowIso(), "done", ret.id);
      try {
        const { reverseCommission } = require("../kaarigar") as typeof import("../kaarigar");
        reverseCommission(orderId, "Returned");
      } catch {
        /* kaarigar ledger is additive */
      }
    }).immediate();
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code: string }).code) : "failed";
    if (code === "RETURN_QC_QTY") return { ok: false, error: RETURN_MESSAGES.RETURN_QC_QTY.en, code, messages: RETURN_MESSAGES.RETURN_QC_QTY };
    return { ok: false, error: "Could not finish QC.", code: "failed", messages: RETURN_MESSAGES.RETURN_NOT_READY };
  }
  resolveExceptions(orderId, "failed_delivery");
  try {
    const { settleGuidedReturnsAfterQc } = require("../guided-return") as typeof import("../guided-return");
    settleGuidedReturnsAfterQc(orderId);
  } catch {
    /* guided return tables may be missing on older databases */
  }
  void link;
  return { ok: true };
}

export function reattemptFailedDelivery(orderId: number): { ok: true } | { ok: false; error: string; code: string } {
  const sqlite = getSqlite();
  const order = sqlite.prepare(`SELECT id, delivery_status as deliveryStatus, status FROM orders WHERE id = ?`).get(orderId) as
    | { id: number; deliveryStatus: string; status: string }
    | undefined;
  if (!order || order.deliveryStatus !== "FAILED" || order.status === "cancelled") return { ok: false, error: "This delivery cannot be reattempted.", code: "RETURN_NOT_READY" };
  sqlite.prepare(`UPDATE orders SET delivery_status = '', failure_reason = '', delivery_rider_id = NULL, updated_at = ? WHERE id = ?`).run(nowIso(), orderId);
  resolveExceptions(orderId, "failed_delivery");
  return { ok: true };
}
