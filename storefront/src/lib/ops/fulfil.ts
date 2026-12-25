import { getSqlite, nowIso } from "../db";
import { runAutoDispatch } from "../phase23-data";
import { scheduleStaffHooterStopIfPlaced } from "../fcm-hooter";
import { syncFromCommerce } from "../order-status-sync";
import { opsAudit } from "./audit";
import { lookupBarcode } from "./catalog";
import { OpsError } from "./errors";
import type { Actor } from "./grn";
import { closePickListIfDone, committedAt, consumeForOrder, reserveForOrder, restoreUnpickedToStorefront, warehouseLink } from "./reservations";
import { deductStockOnce } from "../handover";
import { accessDecision, type OpsPerm } from "./roles";
import { onHandAt, postMovementBatch, type MovementInput } from "./stock";
import { openException } from "./exceptions";

type Fail = { ok: false; error: string };
type Ok<T extends object> = { ok: true } & T;

export const SHORT_REASONS = [
  { code: "not_found", label: "Bin mein nahi mila" },
  { code: "damaged", label: "Maal kharab / toota" },
  { code: "less_qty", label: "Kam maal hai" },
  { code: "other", label: "Kuch aur" },
] as const;

const SHORT_CODES = new Set<string>(SHORT_REASONS.map((reason) => reason.code));

function deny(actor: Actor, perm: OpsPerm): string | null {
  return accessDecision({ role: actor.role, perm, warehouseId: actor.warehouseId, assignedWarehouseIds: actor.assignedWarehouseIds });
}

function failFrom(error: unknown): Fail {
  if (error instanceof OpsError) return { ok: false, error: error.code };
  console.error("ops fulfilment failed", error);
  return { ok: false, error: "failed" };
}

function tx<T>(fn: () => T): T {
  return getSqlite().transaction(fn).immediate();
}

function staffLabel(staffId: number): string {
  const row = getSqlite().prepare(`SELECT code FROM ops_staff WHERE id = ?`).get(staffId) as { code: string } | undefined;
  return `ops:${row?.code || staffId}`;
}

type OrderHead = {
  id: number;
  number: string;
  storeId: number | null;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
};

function orderHead(orderId: number): OrderHead | undefined {
  return getSqlite()
    .prepare(
      `SELECT id, number, store_id as storeId, status, payment_method as paymentMethod, payment_status as paymentStatus FROM orders WHERE id = ?`,
    )
    .get(orderId) as OrderHead | undefined;
}

export function paymentClear(order: { paymentMethod: string; paymentStatus: string }): boolean {
  return order.paymentMethod !== "razorpay" || order.paymentStatus === "paid";
}

function orderEvent(orderId: number, status: string, note: string, actor: string, stamp: string) {
  getSqlite()
    .prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)`)
    .run(orderId, status, note.slice(0, 300), actor, stamp);
}

/** placed -> confirmed, the same move /desk makes, but without a customer message. */
function confirmIfPlaced(order: OrderHead, note: string, actor: string, stamp: string): void {
  if (order.status !== "placed") return;
  getSqlite().prepare(`UPDATE orders SET status = 'confirmed', updated_at = ? WHERE id = ? AND status = 'placed'`).run(stamp, order.id);
  orderEvent(order.id, "confirmed", note, actor, stamp);
  order.status = "confirmed";
  syncFromCommerce(order.id, { actor, note, source: "commerce" });
  scheduleStaffHooterStopIfPlaced(order.id, "placed", "confirmed");
  try {
    runAutoDispatch(order.id, actor);
  } catch (error) {
    console.error("auto-dispatch", error instanceof Error ? error.message : "error");
  }
}

// ---------- Order queue and pick lists ----------

export type OrderQueueRow = {
  id: number;
  number: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  name: string;
  area: string;
  pincode: string;
  createdAt: string;
  totalPaise: number;
  itemCount: number;
  qty: number;
  payable: boolean;
  isTest: number;
};

export function listOrdersToPick(warehouseId: number): OrderQueueRow[] {
  const link = warehouseLink(warehouseId);
  if (!link) return [];
  const rows = getSqlite()
    .prepare(
      `SELECT o.id, o.number, o.status, o.payment_method as paymentMethod, o.payment_status as paymentStatus,
        o.guest_name as name, o.area, o.pincode, o.created_at as createdAt, o.total_paise as totalPaise, o.is_test as isTest,
        (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id AND i.variant_id IS NOT NULL) as itemCount,
        (SELECT COALESCE(SUM(i.qty), 0) FROM order_items i WHERE i.order_id = o.id AND i.variant_id IS NOT NULL) as qty
       FROM orders o
       WHERE o.store_id = ? AND o.status IN ('placed', 'confirmed')
         AND NOT EXISTS (SELECT 1 FROM ops_fulfilments f WHERE f.order_id = o.id)
         AND EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.variant_id IS NOT NULL)
       ORDER BY o.id
       LIMIT 100`,
    )
    .all(link.storeId) as Omit<OrderQueueRow, "payable">[];
  return rows.map((row) => ({ ...row, payable: paymentClear(row) }));
}

export function createPickList(actor: Actor, input: { orderIds: number[] }): Ok<{ id: number }> | Fail {
  const denied = deny(actor, "picklist");
  if (denied) return { ok: false, error: denied };
  const orderIds = [...new Set(input.orderIds.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 20);
  if (!orderIds.length) return { ok: false, error: "no_orders" };
  try {
    const id = tx(() => {
      const sqlite = getSqlite();
      const link = warehouseLink(actor.warehouseId);
      if (!link) throw new OpsError("no_store");
      const stamp = nowIso();
      const actorLabel = staffLabel(actor.staffId);
      const inserted = sqlite
        .prepare(`INSERT INTO ops_pick_lists (number, warehouse_id, status, created_by, assigned_to, created_at) VALUES (?, ?, 'open', ?, ?, ?)`)
        .run(`TMP-PL-${actor.staffId}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, actor.warehouseId, actor.staffId, actor.role === "picker" ? actor.staffId : null, stamp);
      const pickListId = Number(inserted.lastInsertRowid);
      const number = `PL-${pickListId}`;
      sqlite.prepare(`UPDATE ops_pick_lists SET number = ? WHERE id = ?`).run(number, pickListId);
      const binsFor = sqlite.prepare(
        `SELECT s.location_id as locationId, s.on_hand as onHand
         FROM ops_stock s JOIN ops_locations l ON l.id = s.location_id
         WHERE l.warehouse_id = ? AND l.active = 1 AND COALESCE(l.quarantine, 0) = 0 AND s.variant_id = ? AND s.on_hand > 0
         ORDER BY l.sort_key, l.code`,
      );
      for (const orderId of orderIds) {
        const order = orderHead(orderId);
        if (!order || order.storeId !== link.storeId) throw new OpsError("warehouse");
        if (order.status !== "placed" && order.status !== "confirmed") throw new OpsError("order_status");
        if (!paymentClear(order)) throw new OpsError("unpaid");
        if (sqlite.prepare(`SELECT 1 FROM ops_fulfilments WHERE order_id = ?`).get(order.id)) throw new OpsError("order_status");
        reserveForOrder(order.id, { staffId: actor.staffId });
        const fulfilment = sqlite
          .prepare(
            `INSERT INTO ops_fulfilments (order_id, warehouse_id, status, pick_list_id, photo_url, packages, created_at, updated_at)
             VALUES (?, ?, 'picking', ?, '', 1, ?, ?)`,
          )
          .run(order.id, actor.warehouseId, pickListId, stamp, stamp);
        const fulfilmentId = Number(fulfilment.lastInsertRowid);
        confirmIfPlaced(order, `Warehouse ${link.code} ne order liya (${number})`, actorLabel, stamp);
        const items = sqlite
          .prepare(
            `SELECT variant_id as variantId, SUM(qty) as qty,
                    COALESCE(shade_code, '') as shadeCode, COALESCE(shade_name, '') as shadeName, COALESCE(shade_hex, '') as shadeHex
             FROM order_items
             WHERE order_id = ? AND variant_id IS NOT NULL
             GROUP BY variant_id, shade_code, shade_name, shade_hex
             ORDER BY variant_id, shade_code`,
          )
          .all(order.id) as { variantId: number; qty: number; shadeCode: string; shadeName: string; shadeHex: string }[];
        if (!items.length) throw new OpsError("empty");
        const insertShaded = sqlite.prepare(
          `INSERT INTO ops_pick_lines (pick_list_id, fulfilment_id, order_id, variant_id, location_id, qty_required, qty_picked, status, shade_code, shade_name, shade_hex)
           VALUES (?, ?, ?, ?, ?, ?, 0, 'open', ?, ?, ?)`,
        );
        for (const item of items) {
          let remaining = item.qty;
          for (const bin of binsFor.all(actor.warehouseId, item.variantId) as { locationId: number; onHand: number }[]) {
            if (remaining <= 0) break;
            const free = bin.onHand - committedAt(bin.locationId, item.variantId);
            const take = Math.min(remaining, free);
            if (take <= 0) continue;
            insertShaded.run(pickListId, fulfilmentId, order.id, item.variantId, bin.locationId, take, item.shadeCode, item.shadeName, item.shadeHex);
            remaining -= take;
          }
          if (remaining > 0) insertShaded.run(pickListId, fulfilmentId, order.id, item.variantId, null, remaining, item.shadeCode, item.shadeName, item.shadeHex);
        }
      }
      opsAudit(actor.staffId, actor.warehouseId, "picklist.create", "pick_list", String(pickListId), `${number} orders ${orderIds.join(",")}`);
      return pickListId;
    });
    return { ok: true, id };
  } catch (error) {
    return failFrom(error);
  }
}

export type PickListRow = { id: number; number: string; status: string; createdAt: string; orderCount: number; open: number; total: number; assignedName: string };

export function listPickLists(warehouseId: number, statuses: string[] = ["open"]): PickListRow[] {
  const safe = statuses.filter((status) => ["open", "done", "cancelled"].includes(status));
  if (!safe.length) return [];
  return getSqlite()
    .prepare(
      `SELECT p.id, p.number, p.status, p.created_at as createdAt,
        (SELECT COUNT(DISTINCT order_id) FROM ops_pick_lines pl WHERE pl.pick_list_id = p.id) as orderCount,
        (SELECT COUNT(*) FROM ops_pick_lines pl WHERE pl.pick_list_id = p.id AND pl.status = 'open') as open,
        (SELECT COUNT(*) FROM ops_pick_lines pl WHERE pl.pick_list_id = p.id AND pl.status <> 'cancelled') as total,
        COALESCE(s.name, '') as assignedName
       FROM ops_pick_lists p LEFT JOIN ops_staff s ON s.id = p.assigned_to
       WHERE p.warehouse_id = ? AND p.status IN (${safe.map(() => "?").join(", ")})
       ORDER BY p.id DESC LIMIT 40`,
    )
    .all(warehouseId, ...safe) as PickListRow[];
}

export type PickLineView = {
  id: number;
  orderId: number;
  orderNumber: string;
  fulfilmentId: number;
  variantId: number;
  productName: string;
  variantName: string;
  sku: string;
  shadeCode: string;
  shadeName: string;
  shadeHex: string;
  unit: string;
  locationId: number | null;
  locationCode: string;
  locationName: string;
  sortKey: number | null;
  qtyRequired: number;
  qtyPicked: number;
  status: string;
  shortReason: string;
  manual: boolean;
  isTest: number;
};

export type PickListView = { id: number; number: string; warehouseId: number; status: string; createdAt: string; createdByName: string; lines: PickLineView[] };

export function getPickList(id: number): PickListView | null {
  const sqlite = getSqlite();
  const head = sqlite
    .prepare(
      `SELECT p.id, p.number, p.warehouse_id as warehouseId, p.status, p.created_at as createdAt, s.name as createdByName
       FROM ops_pick_lists p JOIN ops_staff s ON s.id = p.created_by WHERE p.id = ?`,
    )
    .get(id) as Omit<PickListView, "lines"> | undefined;
  if (!head) return null;
  const lines = (
    sqlite
      .prepare(
        `SELECT pl.id, pl.order_id as orderId, o.number as orderNumber, pl.fulfilment_id as fulfilmentId, pl.variant_id as variantId,
          p.name as productName, v.name as variantName, CASE WHEN v.sku <> '' THEN v.sku ELSE p.sku END as sku, p.unit as unit,
          COALESCE(pl.shade_code, '') as shadeCode, COALESCE(pl.shade_name, '') as shadeName, COALESCE(pl.shade_hex, '') as shadeHex,
          pl.location_id as locationId, COALESCE(l.code, '') as locationCode, COALESCE(l.name, '') as locationName, l.sort_key as sortKey,
          pl.qty_required as qtyRequired, pl.qty_picked as qtyPicked, pl.status, pl.short_reason as shortReason, pl.manual as manual,
          o.is_test as isTest
         FROM ops_pick_lines pl
         JOIN orders o ON o.id = pl.order_id
         JOIN variants v ON v.id = pl.variant_id
         JOIN products p ON p.id = v.product_id
         LEFT JOIN ops_locations l ON l.id = pl.location_id
         WHERE pl.pick_list_id = ?
         ORDER BY CASE WHEN pl.location_id IS NULL THEN 1 ELSE 0 END, l.sort_key, l.code, pl.order_id, pl.id`,
      )
      .all(id) as (Omit<PickLineView, "manual"> & { manual: number })[]
  ).map((line) => ({ ...line, manual: line.manual === 1 }));
  return { ...head, lines };
}

function holdOrderForShort(orderId: number, fulfilmentId: number, reason: string, stamp: string): void {
  const sqlite = getSqlite();
  sqlite.prepare(`UPDATE orders SET status = 'on_hold', hold_reason = ?, held_at = ?, updated_at = ? WHERE id = ? AND status NOT IN ('cancelled', 'delivered')`).run(reason.slice(0, 200), stamp, stamp, orderId);
  sqlite.prepare(`UPDATE ops_fulfilments SET updated_at = ? WHERE id = ?`).run(stamp, fulfilmentId);
  sqlite.prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'on_hold', ?, 'ops', ?)`).run(orderId, `Short pick: ${reason}`.slice(0, 300), stamp);
  openException(orderId, "short_pick", reason || "Short pick");
}

function afterLineChange(fulfilmentId: number, pickListId: number, stamp: string): void {
  const sqlite = getSqlite();
  const open = sqlite.prepare(`SELECT COUNT(*) as n FROM ops_pick_lines WHERE fulfilment_id = ? AND status = 'open'`).get(fulfilmentId) as { n: number };
  if (open.n === 0) {
    sqlite.prepare(`UPDATE ops_fulfilments SET status = 'picked', updated_at = ? WHERE id = ? AND status = 'picking'`).run(stamp, fulfilmentId);
  }
  closePickListIfDone(pickListId);
}

type LineCtx = {
  id: number;
  pickListId: number;
  fulfilmentId: number;
  orderId: number;
  variantId: number;
  productId: number;
  locationId: number | null;
  qtyRequired: number;
  status: string;
  warehouseId: number;
  fulfilmentStatus: string;
  orderStatus: string;
};

function loadLine(actor: Actor, lineId: number): LineCtx {
  const line = getSqlite()
    .prepare(
      `SELECT pl.id, pl.pick_list_id as pickListId, pl.fulfilment_id as fulfilmentId, pl.order_id as orderId, pl.variant_id as variantId,
        v.product_id as productId, pl.location_id as locationId, pl.qty_required as qtyRequired, pl.status,
        f.warehouse_id as warehouseId, f.status as fulfilmentStatus, o.status as orderStatus
       FROM ops_pick_lines pl
       JOIN ops_fulfilments f ON f.id = pl.fulfilment_id
       JOIN orders o ON o.id = pl.order_id
       JOIN variants v ON v.id = pl.variant_id
       WHERE pl.id = ?`,
    )
    .get(lineId) as LineCtx | undefined;
  if (!line || line.warehouseId !== actor.warehouseId) throw new OpsError("missing");
  if (line.status !== "open" || line.fulfilmentStatus !== "picking") throw new OpsError("status");
  if (line.orderStatus === "cancelled" || line.orderStatus === "delivered") throw new OpsError("order_status");
  return line;
}

function binByCode(warehouseId: number, raw: string): { id: number; code: string } | null {
  const code = raw.trim().slice(0, 32);
  if (!code) return null;
  const row = getSqlite()
    .prepare(`SELECT id, code FROM ops_locations WHERE warehouse_id = ? AND active = 1 AND upper(code) = upper(?)`)
    .get(warehouseId, code) as { id: number; code: string } | undefined;
  return row || null;
}

export function scanMatchesVariant(scan: string, variantId: number, productId: number): boolean {
  const hit = lookupBarcode(scan);
  if (!hit.ok) return false;
  if (hit.variantId === variantId) return true;
  return hit.variantId === null && hit.productId === productId;
}

/**
 * Picker confirms a line: scanned bin + scanned product (or manual tick), qty.
 * qty below the requirement needs a short reason and closes the line as short.
 */
export function confirmPick(
  actor: Actor,
  input: { lineId: number; binCode: string; scanCode: string; manual: boolean; qty: number; shortReason?: string },
): { ok: true; pickListId: number } | Fail {
  const denied = deny(actor, "pick");
  if (denied) return { ok: false, error: denied };
  try {
    const pickListId = tx(() => {
      const line = loadLine(actor, input.lineId);
      const qty = input.qty;
      if (!Number.isInteger(qty) || qty < 0 || qty > line.qtyRequired) throw new OpsError("qty");
      const shortReason = (input.shortReason || "").trim();
      if (qty < line.qtyRequired && !SHORT_CODES.has(shortReason)) throw new OpsError("short_reason");
      let locationId = line.locationId;
      if (input.binCode.trim()) {
        const bin = binByCode(actor.warehouseId, input.binCode);
        if (!bin) throw new OpsError("bin");
        locationId = bin.id;
      } else if (!input.manual || !locationId) {
        if (qty > 0) throw new OpsError("scan_needed");
      }
      if (qty > 0) {
        if (input.scanCode.trim()) {
          if (!scanMatchesVariant(input.scanCode, line.variantId, line.productId)) throw new OpsError("product_mismatch");
        } else if (!input.manual) {
          throw new OpsError("scan_needed");
        }
        if (!locationId) throw new OpsError("scan_needed");
        const free = onHandAt(line.variantId, locationId) - committedAt(locationId, line.variantId, line.id);
        if (free < qty) throw new OpsError("bin_stock");
      }
      const stamp = nowIso();
      getSqlite()
        .prepare(
          `UPDATE ops_pick_lines SET location_id = ?, qty_picked = ?, status = ?, short_reason = ?, manual = ?, picked_by = ?, picked_at = ? WHERE id = ? AND status = 'open'`,
        )
        .run(
          qty > 0 ? locationId : line.locationId,
          qty,
          qty === line.qtyRequired ? "picked" : "short",
          qty === line.qtyRequired ? "" : shortReason,
          input.manual && !input.scanCode.trim() ? 1 : 0,
          actor.staffId,
          stamp,
          line.id,
        );
      if (qty < line.qtyRequired) {
        opsAudit(actor.staffId, actor.warehouseId, "pick.short", "pick_line", String(line.id), `order ${line.orderId} variant ${line.variantId} ${qty}/${line.qtyRequired} ${shortReason}`);
        holdOrderForShort(line.orderId, line.fulfilmentId, shortReason, stamp);
      }
      afterLineChange(line.fulfilmentId, line.pickListId, stamp);
      return line.pickListId;
    });
    return { ok: true, pickListId };
  } catch (error) {
    return failFrom(error);
  }
}

/** Nothing could be picked for this line. */
export function shortPick(actor: Actor, input: { lineId: number; reason: string }): { ok: true; pickListId: number } | Fail {
  return confirmPick(actor, { lineId: input.lineId, binCode: "", scanCode: "", manual: true, qty: 0, shortReason: input.reason });
}

// ---------- Pack ----------

export type FulfilmentRow = {
  id: number;
  orderId: number;
  orderNumber: string;
  status: string;
  name: string;
  area: string;
  pincode: string;
  paymentMethod: string;
  totalPaise: number;
  picked: number;
  shorts: number;
  updatedAt: string;
  isTest: number;
};

export function listFulfilments(warehouseId: number, status: "picking" | "picked" | "packed" | "dispatched"): FulfilmentRow[] {
  return getSqlite()
    .prepare(
      `SELECT f.id, f.order_id as orderId, o.number as orderNumber, f.status, o.guest_name as name, o.area, o.pincode,
        o.payment_method as paymentMethod, o.total_paise as totalPaise, o.is_test as isTest,
        (SELECT COALESCE(SUM(qty_picked), 0) FROM ops_pick_lines pl WHERE pl.fulfilment_id = f.id AND pl.status <> 'cancelled') as picked,
        (SELECT COUNT(*) FROM ops_pick_lines pl WHERE pl.fulfilment_id = f.id AND pl.status = 'short') as shorts,
        f.updated_at as updatedAt
       FROM ops_fulfilments f JOIN orders o ON o.id = f.order_id
       WHERE f.warehouse_id = ? AND f.status = ?
       ORDER BY f.id ${status === "dispatched" ? "DESC" : "ASC"}
       LIMIT 60`,
    )
    .all(warehouseId, status) as FulfilmentRow[];
}

export type FulfilmentLine = {
  variantId: number;
  name: string;
  sku: string;
  unit: string;
  qtyOrdered: number;
  qtyPicked: number;
  open: number;
  unitPaise: number;
  shortReasons: string;
  bins: string;
};

export type FulfilmentView = {
  id: number;
  status: string;
  warehouseId: number;
  warehouseCode: string;
  warehouseName: string;
  warehouseAddress: string;
  cityName: string;
  pickListId: number | null;
  pickListNumber: string;
  packedAt: string | null;
  packedByName: string;
  weightGrams: number | null;
  photoUrl: string;
  packages: number;
  dispatchId: number | null;
  dispatchNumber: string;
  driverName: string;
  driverPhone: string;
  vehicleNo: string;
  dispatchedAt: string | null;
  order: {
    id: number;
    number: string;
    status: string;
    name: string;
    phone: string;
    address: string;
    area: string;
    landmark: string;
    pincode: string;
    gstin: string;
    paymentMethod: string;
    paymentStatus: string;
    totalPaise: number;
    createdAt: string;
    note: string;
  };
  lines: FulfilmentLine[];
};

export function getFulfilment(id: number): FulfilmentView | null {
  const sqlite = getSqlite();
  const row = sqlite
    .prepare(
      `SELECT f.id, f.status, f.warehouse_id as warehouseId, w.code as warehouseCode, w.name as warehouseName, w.address as warehouseAddress,
        c.name as cityName, f.pick_list_id as pickListId, COALESCE(p.number, '') as pickListNumber, f.packed_at as packedAt,
        COALESCE(ps.name, '') as packedByName, f.weight_grams as weightGrams, f.photo_url as photoUrl, f.packages,
        f.dispatch_id as dispatchId, COALESCE(d.number, '') as dispatchNumber, COALESCE(d.driver_name, '') as driverName,
        COALESCE(d.driver_phone, '') as driverPhone, COALESCE(d.vehicle_no, '') as vehicleNo, d.created_at as dispatchedAt,
        o.id as oId, o.number as oNumber, o.status as oStatus, o.guest_name as oName, o.guest_phone as oPhone, o.address_line as oAddress,
        o.area as oArea, o.landmark as oLandmark, o.pincode as oPincode, o.gstin as oGstin, o.payment_method as oPaymentMethod,
        o.payment_status as oPaymentStatus, o.total_paise as oTotal, o.created_at as oCreatedAt, o.note as oNote
       FROM ops_fulfilments f
       JOIN ops_warehouses w ON w.id = f.warehouse_id
       JOIN cities c ON c.id = w.city_id
       JOIN orders o ON o.id = f.order_id
       LEFT JOIN ops_pick_lists p ON p.id = f.pick_list_id
       LEFT JOIN ops_staff ps ON ps.id = f.packed_by
       LEFT JOIN ops_dispatches d ON d.id = f.dispatch_id
       WHERE f.id = ?`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const lines = sqlite
    .prepare(
      `SELECT i.variant_id as variantId, i.name as name, CASE WHEN v.sku <> '' THEN v.sku ELSE COALESCE(p.sku, '') END as sku,
        COALESCE(p.unit, '') as unit, SUM(i.qty) as qtyOrdered, MAX(i.unit_paise) as unitPaise,
        (SELECT COALESCE(SUM(pl.qty_picked), 0) FROM ops_pick_lines pl WHERE pl.fulfilment_id = ? AND pl.variant_id = i.variant_id AND pl.status <> 'cancelled') as qtyPicked,
        (SELECT COUNT(*) FROM ops_pick_lines pl WHERE pl.fulfilment_id = ? AND pl.variant_id = i.variant_id AND pl.status = 'open') as open,
        (SELECT COALESCE(GROUP_CONCAT(pl.short_reason, ', '), '') FROM ops_pick_lines pl WHERE pl.fulfilment_id = ? AND pl.variant_id = i.variant_id AND pl.status = 'short') as shortReasons,
        (SELECT COALESCE(GROUP_CONCAT(l.code, ', '), '') FROM ops_pick_lines pl JOIN ops_locations l ON l.id = pl.location_id WHERE pl.fulfilment_id = ? AND pl.variant_id = i.variant_id AND pl.qty_picked > 0) as bins
       FROM order_items i
       LEFT JOIN variants v ON v.id = i.variant_id
       LEFT JOIN products p ON p.id = v.product_id
       WHERE i.order_id = ? AND i.variant_id IS NOT NULL
       GROUP BY i.variant_id
       ORDER BY MIN(i.id)`,
    )
    .all(id, id, id, id, row.oId) as FulfilmentLine[];
  return {
    id: row.id as number,
    status: row.status as string,
    warehouseId: row.warehouseId as number,
    warehouseCode: row.warehouseCode as string,
    warehouseName: row.warehouseName as string,
    warehouseAddress: row.warehouseAddress as string,
    cityName: row.cityName as string,
    pickListId: (row.pickListId as number | null) ?? null,
    pickListNumber: row.pickListNumber as string,
    packedAt: (row.packedAt as string | null) ?? null,
    packedByName: row.packedByName as string,
    weightGrams: (row.weightGrams as number | null) ?? null,
    photoUrl: row.photoUrl as string,
    packages: row.packages as number,
    dispatchId: (row.dispatchId as number | null) ?? null,
    dispatchNumber: row.dispatchNumber as string,
    driverName: row.driverName as string,
    driverPhone: row.driverPhone as string,
    vehicleNo: row.vehicleNo as string,
    dispatchedAt: (row.dispatchedAt as string | null) ?? null,
    order: {
      id: row.oId as number,
      number: row.oNumber as string,
      status: row.oStatus as string,
      name: row.oName as string,
      phone: row.oPhone as string,
      address: row.oAddress as string,
      area: row.oArea as string,
      landmark: row.oLandmark as string,
      pincode: row.oPincode as string,
      gstin: row.oGstin as string,
      paymentMethod: row.oPaymentMethod as string,
      paymentStatus: row.oPaymentStatus as string,
      totalPaise: row.oTotal as number,
      createdAt: row.oCreatedAt as string,
      note: row.oNote as string,
    },
    lines,
  };
}

export function parseWeightKg(raw: string): number | null | "bad" {
  const value = raw.trim();
  if (!value) return null;
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(value)) return "bad";
  const grams = Math.round(Number(value) * 1000);
  if (!Number.isFinite(grams) || grams <= 0 || grams > 100_000_000) return "bad";
  return grams;
}

export function packOrder(
  actor: Actor,
  input: { fulfilmentId: number; weightKg: string; photoUrl: string; packages: number; shortAck?: boolean },
): { ok: true } | Fail {
  const denied = deny(actor, "pack");
  if (denied) return { ok: false, error: denied };
  const weight = parseWeightKg(input.weightKg);
  if (weight === "bad") return { ok: false, error: "weight" };
  const packages = Number.isInteger(input.packages) && input.packages >= 1 && input.packages <= 99 ? input.packages : null;
  if (!packages) return { ok: false, error: "qty" };
  try {
    tx(() => {
      const sqlite = getSqlite();
      const f = sqlite
        .prepare(`SELECT f.id, f.warehouse_id as warehouseId, f.status, f.order_id as orderId, o.status as orderStatus FROM ops_fulfilments f JOIN orders o ON o.id = f.order_id WHERE f.id = ?`)
        .get(input.fulfilmentId) as { id: number; warehouseId: number; status: string; orderId: number; orderStatus: string } | undefined;
      if (!f || f.warehouseId !== actor.warehouseId) throw new OpsError("missing");
      if (f.orderStatus === "cancelled" || f.orderStatus === "delivered") throw new OpsError("order_status");
      if (f.orderStatus === "on_hold") throw new OpsError("SHORT_PICK_HOLD");
      if (f.status === "picking") throw new OpsError("not_picked");
      if (f.status !== "picked") throw new OpsError("status");
      const sums = sqlite
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END), 0) as open,
            COALESCE(SUM(CASE WHEN status = 'short' THEN 1 ELSE 0 END), 0) as shorts,
            COALESCE(SUM(CASE WHEN status IN ('picked', 'short') THEN qty_picked ELSE 0 END), 0) as picked
           FROM ops_pick_lines WHERE fulfilment_id = ?`,
        )
        .get(f.id) as { open: number; shorts: number; picked: number };
      if (sums.open > 0) throw new OpsError("not_picked");
      if (sums.picked <= 0) throw new OpsError("nothing_picked");
      if (sums.shorts > 0) throw new OpsError("SHORT_PICK_HOLD");
      const stamp = nowIso();
      sqlite
        .prepare(
          `UPDATE ops_fulfilments SET status = 'packed', packed_by = ?, packed_at = ?, weight_grams = ?, photo_url = ?, packages = ?, updated_at = ? WHERE id = ? AND status = 'picked'`,
        )
        .run(actor.staffId, stamp, weight, input.photoUrl, packages, stamp, f.id);
      opsAudit(actor.staffId, actor.warehouseId, "fulfilment.pack", "order", String(f.orderId), `packages ${packages}${weight ? ` weight ${weight}g` : ""}${sums.shorts ? ` shorts ${sums.shorts}` : ""}`);
    });
    try {
      const packed = getSqlite().prepare("SELECT order_id as orderId FROM ops_fulfilments WHERE id = ?").get(input.fulfilmentId) as { orderId: number } | undefined;
      if (packed) runAutoDispatch(packed.orderId, "ops");
    } catch (error) {
      console.error("auto-dispatch", error instanceof Error ? error.message : "error");
    }
    return { ok: true };
  } catch (error) {
    return failFrom(error);
  }
}

// ---------- Dispatch ----------

const VEHICLE_RE = /^[A-Z0-9 -]{4,15}$/;

export function cleanIndianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const ten = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? ten : null;
}

export function dispatchOrders(
  actor: Actor,
  input: { fulfilmentIds: number[]; driverName: string; driverPhone: string; vehicleNo: string },
): Ok<{ id: number }> | Fail {
  const denied = deny(actor, "dispatch");
  if (denied) return { ok: false, error: denied };
  const ids = [...new Set(input.fulfilmentIds.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 30);
  if (!ids.length) return { ok: false, error: "no_orders" };
  const driverName = input.driverName.trim().replace(/\s+/g, " ");
  if (driverName.length < 2 || driverName.length > 60) return { ok: false, error: "driver" };
  const driverPhone = cleanIndianPhone(input.driverPhone);
  if (!driverPhone) return { ok: false, error: "phone" };
  const vehicleNo = input.vehicleNo.trim().toUpperCase();
  if (vehicleNo && !VEHICLE_RE.test(vehicleNo)) return { ok: false, error: "vehicle" };
  try {
    const id = tx(() => {
      const sqlite = getSqlite();
      const stamp = nowIso();
      const actorLabel = staffLabel(actor.staffId);
      const inserted = sqlite
        .prepare(`INSERT INTO ops_dispatches (number, warehouse_id, driver_name, driver_phone, vehicle_no, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(`TMP-DP-${actor.staffId}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, actor.warehouseId, driverName, driverPhone, vehicleNo, actor.staffId, stamp);
      const dispatchId = Number(inserted.lastInsertRowid);
      const number = `DP-${dispatchId}`;
      sqlite.prepare(`UPDATE ops_dispatches SET number = ? WHERE id = ?`).run(number, dispatchId);
      const moves: MovementInput[] = [];
      for (const fid of ids) {
        const f = sqlite
          .prepare(`SELECT id, order_id as orderId, warehouse_id as warehouseId, status FROM ops_fulfilments WHERE id = ?`)
          .get(fid) as { id: number; orderId: number; warehouseId: number; status: string } | undefined;
        if (!f || f.warehouseId !== actor.warehouseId) throw new OpsError("missing");
        if (f.status !== "packed") throw new OpsError("status");
        const order = orderHead(f.orderId);
        if (!order || order.status === "cancelled" || order.status === "delivered" || order.status === "quote") throw new OpsError("order_status");
        if (order.status === "on_hold") throw new OpsError("SHORT_PICK_HOLD");
        const shorts = sqlite.prepare(`SELECT COUNT(*) as n FROM ops_pick_lines WHERE fulfilment_id = ? AND status = 'short'`).get(f.id) as { n: number };
        if (shorts.n > 0) throw new OpsError("SHORT_PICK_HOLD");
        const lines = sqlite
          .prepare(
            `SELECT variant_id as variantId, location_id as locationId, qty_picked as qty FROM ops_pick_lines
             WHERE fulfilment_id = ? AND status IN ('picked', 'short') AND qty_picked > 0`,
          )
          .all(f.id) as { variantId: number; locationId: number | null; qty: number }[];
        const picked = new Map<number, number>();
        for (const line of lines) {
          if (!line.locationId) throw new OpsError("location");
          picked.set(line.variantId, (picked.get(line.variantId) || 0) + line.qty);
          moves.push({
            warehouseId: actor.warehouseId,
            locationId: line.locationId,
            variantId: line.variantId,
            staffId: actor.staffId,
            reason: "order_dispatch",
            referenceType: "order",
            referenceId: String(order.id),
            qtyDelta: -line.qty,
            note: `${number} ${order.number}`,
            now: stamp,
            affectsStorefront: false,
          });
        }
        const converted = deductStockOnce(order.id);
        if (!converted.ok) throw new OpsError("bin_stock");
        restoreUnpickedToStorefront(order.id, picked);
        consumeForOrder(order.id, picked, actor.staffId, number);
        sqlite.prepare(`UPDATE ops_fulfilments SET status = 'dispatched', dispatch_id = ?, updated_at = ? WHERE id = ?`).run(dispatchId, stamp, f.id);
        confirmIfPlaced(order, `Warehouse ne order liya (${number})`, actorLabel, stamp);
        // Warehouse dispatch is own-vehicle fulfilment: driver name, phone, and optional vehicle
        // are recorded on ops_dispatches. That named driver is the assigned carrier, so this
        // path may move the order to out_for_delivery without a Conmart delivery_rider_id.
        if (order.status === "confirmed" || order.status === "packing" || order.status === "packed" || order.status === "dispatched" || order.status === "picked_up") {
          sqlite.prepare(`UPDATE orders SET status = 'out_for_delivery', updated_at = ? WHERE id = ? AND status IN ('confirmed', 'packing', 'packed', 'dispatched', 'picked_up')`).run(stamp, order.id);
          orderEvent(order.id, "out_for_delivery", `Dispatch ${number}: ${driverName}${vehicleNo ? ` · ${vehicleNo}` : ""}`, actorLabel, stamp);
          syncFromCommerce(order.id, { actor: actorLabel, note: `Dispatch ${number}`, source: "commerce", allowOwnVehicle: true });
        }
      }
      if (moves.length) postMovementBatch(moves);
      opsAudit(actor.staffId, actor.warehouseId, "dispatch.create", "dispatch", String(dispatchId), `${number} fulfilments ${ids.join(",")} vehicle ${vehicleNo || "-"}`);
      return dispatchId;
    });
    return { ok: true, id };
  } catch (error) {
    return failFrom(error);
  }
}

export type DispatchView = {
  id: number;
  number: string;
  warehouseId: number;
  warehouseName: string;
  driverName: string;
  driverPhone: string;
  vehicleNo: string;
  createdAt: string;
  createdByName: string;
  orders: { fulfilmentId: number; orderNumber: string; name: string; area: string; pincode: string; packages: number; paymentMethod: string; totalPaise: number; status: string; isTest: number }[];
};

export function getDispatch(id: number): DispatchView | null {
  const sqlite = getSqlite();
  const head = sqlite
    .prepare(
      `SELECT d.id, d.number, d.warehouse_id as warehouseId, w.name as warehouseName, d.driver_name as driverName, d.driver_phone as driverPhone,
        d.vehicle_no as vehicleNo, d.created_at as createdAt, s.name as createdByName
       FROM ops_dispatches d JOIN ops_warehouses w ON w.id = d.warehouse_id JOIN ops_staff s ON s.id = d.created_by WHERE d.id = ?`,
    )
    .get(id) as Omit<DispatchView, "orders"> | undefined;
  if (!head) return null;
  const orders = sqlite
    .prepare(
      `SELECT f.id as fulfilmentId, o.number as orderNumber, o.guest_name as name, o.area, o.pincode, f.packages,
        o.payment_method as paymentMethod, o.total_paise as totalPaise, o.status, o.is_test as isTest
       FROM ops_fulfilments f JOIN orders o ON o.id = f.order_id WHERE f.dispatch_id = ? ORDER BY f.id`,
    )
    .all(id) as DispatchView["orders"];
  return { ...head, orders };
}

export function listDispatches(warehouseId: number): { id: number; number: string; driverName: string; vehicleNo: string; createdAt: string; orderCount: number }[] {
  return getSqlite()
    .prepare(
      `SELECT d.id, d.number, d.driver_name as driverName, d.vehicle_no as vehicleNo, d.created_at as createdAt,
        (SELECT COUNT(*) FROM ops_fulfilments f WHERE f.dispatch_id = d.id) as orderCount
       FROM ops_dispatches d WHERE d.warehouse_id = ? ORDER BY d.id DESC LIMIT 20`,
    )
    .all(warehouseId) as { id: number; number: string; driverName: string; vehicleNo: string; createdAt: string; orderCount: number }[];
}

// ---------- Dashboard ----------

export type OpsCounts = {
  linked: boolean;
  toPick: number;
  picking: number;
  openPickLists: number;
  toPack: number;
  toDispatch: number;
  transfersIn: number;
  transfersOut: number;
  transferDrafts: number;
};

export function opsCounts(warehouseId: number): OpsCounts {
  const sqlite = getSqlite();
  const link = warehouseLink(warehouseId);
  const count = (query: string, ...args: (number | string)[]) => (sqlite.prepare(query).get(...args) as { n: number }).n;
  return {
    linked: Boolean(link),
    toPick: link ? listOrdersToPick(warehouseId).length : 0,
    picking: count(`SELECT COUNT(*) as n FROM ops_fulfilments WHERE warehouse_id = ? AND status = 'picking'`, warehouseId),
    openPickLists: count(`SELECT COUNT(*) as n FROM ops_pick_lists WHERE warehouse_id = ? AND status = 'open'`, warehouseId),
    toPack: count(`SELECT COUNT(*) as n FROM ops_fulfilments WHERE warehouse_id = ? AND status = 'picked'`, warehouseId),
    toDispatch: count(`SELECT COUNT(*) as n FROM ops_fulfilments WHERE warehouse_id = ? AND status = 'packed'`, warehouseId),
    transfersIn: count(`SELECT COUNT(*) as n FROM ops_transfers WHERE to_warehouse_id = ? AND status = 'in_transit'`, warehouseId),
    transfersOut: count(`SELECT COUNT(*) as n FROM ops_transfers WHERE from_warehouse_id = ? AND status = 'in_transit'`, warehouseId),
    transferDrafts: count(`SELECT COUNT(*) as n FROM ops_transfers WHERE from_warehouse_id = ? AND status = 'draft'`, warehouseId),
  };
}
