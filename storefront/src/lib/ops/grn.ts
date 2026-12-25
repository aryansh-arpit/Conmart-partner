import { and, eq } from "drizzle-orm";
import { getDb, getSqlite, nowIso } from "../db";
import {
  opsGrnLines,
  opsGrns,
  opsLocations,
  opsPurchaseOrderLines,
  opsPurchaseOrders,
  opsSuppliers,
  products,
  variants,
} from "../db/schema";
import { opsAudit } from "./audit";
import { OpsError } from "./errors";
import { accessDecision, type OpsRole } from "./roles";
import { warehouseLink } from "./reservations";
import { postMovementBatch, type MovementInput } from "./stock";
import { getSetting } from "../settings";
import { poReceiptRoom } from "./procurement";
import { receiveToQuarantine } from "./quarantine";

export type Actor = {
  staffId: number;
  role: OpsRole;
  warehouseId: number;
  assignedWarehouseIds: number[];
};

type Fail = { ok: false; error: string };
type Ok<T extends object> = { ok: true } & T;

function deny(actor: Actor, perm: "receive" | "approve"): string | null {
  return accessDecision({
    role: actor.role,
    perm,
    warehouseId: actor.warehouseId,
    assignedWarehouseIds: actor.assignedWarehouseIds,
  });
}

function parseQty(value: number): number | null {
  if (!Number.isInteger(value) || value < 0 || value > 100000) return null;
  return value;
}

function existingQtyOnGrn(grnId: number, variantId: number): number {
  const row = getSqlite()
    .prepare(`SELECT COALESCE(SUM(qty_received + qty_damaged), 0) as qty FROM ops_grn_lines WHERE grn_id = ? AND variant_id = ?`)
    .get(grnId, variantId) as { qty: number };
  return row.qty;
}

function assertPoReceipt(poId: number, variantId: number, extra: number): void {
  const room = poReceiptRoom(poId, variantId);
  if (!room) throw new OpsError("GRN_SKU_NOT_ON_PO");
  if (room.received + extra > room.ordered) throw new OpsError("GRN_OVER_RECEIPT");
}

export function createGrn(actor: Actor, input: { supplierId: number; poId: number | null }): Ok<{ id: number }> | Fail {
  const denied = deny(actor, "receive");
  if (denied) return { ok: false, error: denied };
  const db = getDb();
  const supplier = db.select().from(opsSuppliers).where(eq(opsSuppliers.id, input.supplierId)).get();
  if (!supplier || !supplier.active) return { ok: false, error: "supplier" };
  let poId: number | null = null;
  if (input.poId) {
    const po = db.select().from(opsPurchaseOrders).where(eq(opsPurchaseOrders.id, input.poId)).get();
    if (!po || po.warehouseId !== actor.warehouseId) return { ok: false, error: "warehouse" };
    if (po.supplierId !== supplier.id) return { ok: false, error: "supplier" };
    if (po.status !== "open" && po.status !== "partial") return { ok: false, error: "status" };
    poId = po.id;
  } else if (getSetting("grn_without_po") !== "true") {
    return { ok: false, error: "GRN_PO_REQUIRED" };
  }
  const createdAt = nowIso();
  const inserted = db
    .insert(opsGrns)
    .values({
      number: `TMP-${actor.staffId}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      warehouseId: actor.warehouseId,
      supplierId: supplier.id,
      poId,
      status: "draft",
      createdBy: actor.staffId,
      rejectReason: "",
      createdAt,
    })
    .run();
  const id = Number(inserted.lastInsertRowid);
  const number = `GRN-${id}`;
  db.update(opsGrns).set({ number }).where(eq(opsGrns.id, id)).run();
  opsAudit(actor.staffId, actor.warehouseId, "grn.create", "grn", String(id), poId ? number : `${number} without PO`);
  return { ok: true, id };
}

export function addGrnLine(
  actor: Actor,
  input: { grnId: number; variantId: number; qtyReceived: number; qtyDamaged: number; qtyShort: number; photoUrl: string },
): Ok<{ lineId: number }> | Fail {
  const denied = deny(actor, "receive");
  if (denied) return { ok: false, error: denied };
  const qtyReceived = parseQty(input.qtyReceived);
  const qtyDamaged = parseQty(input.qtyDamaged);
  const qtyShort = parseQty(input.qtyShort);
  if (qtyReceived === null || qtyDamaged === null || qtyShort === null) return { ok: false, error: "qty" };
  if (qtyReceived + qtyDamaged + qtyShort <= 0) return { ok: false, error: "qty" };
  const db = getDb();
  const grn = db.select().from(opsGrns).where(eq(opsGrns.id, input.grnId)).get();
  if (!grn || grn.warehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (grn.status !== "draft") return { ok: false, error: "status" };
  const variant = db.select().from(variants).where(eq(variants.id, input.variantId)).get();
  const product = variant ? db.select().from(products).where(eq(products.id, variant.productId)).get() : undefined;
  if (!variant || !variant.enabled || !product || !product.enabled) return { ok: false, error: "missing" };
  let poLineId: number | null = null;
  if (grn.poId) {
    const poLine = db
      .select()
      .from(opsPurchaseOrderLines)
      .where(and(eq(opsPurchaseOrderLines.poId, grn.poId), eq(opsPurchaseOrderLines.variantId, variant.id)))
      .get();
    if (!poLine) return { ok: false, error: "GRN_SKU_NOT_ON_PO" };
    poLineId = poLine.id;
    const incoming = qtyReceived + qtyDamaged;
    const room = poReceiptRoom(grn.poId, variant.id);
    const alreadyOnThisGrn = existingQtyOnGrn(grn.id, variant.id);
    if (!room || room.received + alreadyOnThisGrn + incoming > room.ordered) return { ok: false, error: "GRN_OVER_RECEIPT" };
  }
  const existing = db
    .select()
    .from(opsGrnLines)
    .where(and(eq(opsGrnLines.grnId, grn.id), eq(opsGrnLines.variantId, variant.id)))
    .get();
  if (existing) {
    const nextReceived = existing.qtyReceived + qtyReceived;
    const nextDamaged = existing.qtyDamaged + qtyDamaged;
    const nextShort = existing.qtyShort + qtyShort;
    if (nextReceived > 100000 || nextDamaged > 100000 || nextShort > 100000) return { ok: false, error: "qty" };
    db.update(opsGrnLines)
      .set({
        qtyReceived: nextReceived,
        qtyDamaged: nextDamaged,
        qtyShort: nextShort,
        photoUrl: input.photoUrl || existing.photoUrl,
        poLineId: existing.poLineId || poLineId,
      })
      .where(eq(opsGrnLines.id, existing.id))
      .run();
    return { ok: true, lineId: existing.id };
  }
  const inserted = db
    .insert(opsGrnLines)
    .values({
      grnId: grn.id,
      variantId: variant.id,
      poLineId,
      qtyReceived,
      qtyDamaged,
      qtyShort,
      photoUrl: input.photoUrl,
    })
    .run();
  return { ok: true, lineId: Number(inserted.lastInsertRowid) };
}

export function removeGrnLine(actor: Actor, input: { grnId: number; lineId: number }): { ok: true } | Fail {
  const denied = deny(actor, "receive");
  if (denied) return { ok: false, error: denied };
  const db = getDb();
  const grn = db.select().from(opsGrns).where(eq(opsGrns.id, input.grnId)).get();
  if (!grn || grn.warehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (grn.status !== "draft") return { ok: false, error: "status" };
  const line = db.select().from(opsGrnLines).where(eq(opsGrnLines.id, input.lineId)).get();
  if (!line || line.grnId !== grn.id) return { ok: false, error: "missing" };
  db.delete(opsGrnLines).where(eq(opsGrnLines.id, line.id)).run();
  return { ok: true };
}

export function submitGrn(actor: Actor, grnId: number): { ok: true } | Fail {
  const denied = deny(actor, "receive");
  if (denied) return { ok: false, error: denied };
  const db = getDb();
  const grn = db.select().from(opsGrns).where(eq(opsGrns.id, grnId)).get();
  if (!grn || grn.warehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (grn.status !== "draft") return { ok: false, error: "status" };
  const lines = db.select().from(opsGrnLines).where(eq(opsGrnLines.grnId, grn.id)).all();
  if (!lines.length) return { ok: false, error: "empty" };
  const submittedAt = nowIso();
  db.update(opsGrns).set({ status: "submitted", submittedAt }).where(eq(opsGrns.id, grn.id)).run();
  opsAudit(actor.staffId, actor.warehouseId, "grn.submit", "grn", String(grn.id), `${lines.length} lines`);
  return { ok: true };
}

export function approveGrn(actor: Actor, input: { grnId: number; locationId: number }): { ok: true } | Fail {
  const denied = deny(actor, "approve");
  if (denied) return { ok: false, error: denied };
  const sqlite = getSqlite();
  try {
    const run = sqlite.transaction(() => {
      const db = getDb();
      const grn = db.select().from(opsGrns).where(eq(opsGrns.id, input.grnId)).get();
      if (!grn || grn.warehouseId !== actor.warehouseId) throw new OpsError("missing");
      if (grn.status !== "submitted") throw new OpsError("status");
      if (getSetting("grn_approver_must_differ") === "true" && grn.createdBy === actor.staffId) throw new OpsError("GRN_APPROVER_IS_RECEIVER");
      if (!grn.poId && getSetting("grn_without_po") !== "true") throw new OpsError("GRN_PO_REQUIRED");
      if (!warehouseLink(grn.warehouseId)) throw new OpsError("no_store");
      const location = db.select().from(opsLocations).where(eq(opsLocations.id, input.locationId)).get();
      if (!location || !location.active || location.warehouseId !== grn.warehouseId) throw new OpsError("location");
      const lines = db.select().from(opsGrnLines).where(eq(opsGrnLines.grnId, grn.id)).all();
      if (!lines.length) throw new OpsError("empty");
      if (grn.poId) {
        for (const line of lines) {
          if (!line.poLineId) throw new OpsError("GRN_SKU_NOT_ON_PO");
          assertPoReceipt(grn.poId, line.variantId, line.qtyReceived + line.qtyDamaged);
        }
      }
      const approvedAt = nowIso();
      const moves: MovementInput[] = lines
        .filter((line) => line.qtyReceived > 0)
        .map((line) => ({
          warehouseId: grn.warehouseId,
          locationId: location.id,
          variantId: line.variantId,
          staffId: actor.staffId,
          reason: "grn_receive",
          referenceType: "grn",
          referenceId: String(grn.id),
          qtyDelta: line.qtyReceived,
          note: `good ${line.qtyReceived}, damaged ${line.qtyDamaged}, short ${line.qtyShort}`,
          now: approvedAt,
        }));
      if (moves.length) postMovementBatch(moves);
      for (const line of lines) {
        if (line.qtyDamaged > 0) {
          receiveToQuarantine({
            warehouseId: grn.warehouseId,
            variantId: line.variantId,
            qty: line.qtyDamaged,
            staffId: actor.staffId,
            reason: "grn_quarantine",
            referenceType: "grn",
            referenceId: String(grn.id),
            note: `damaged ${line.qtyDamaged}`,
          });
        }
        if (line.poLineId && line.qtyReceived + line.qtyDamaged > 0) {
          sqlite.prepare("UPDATE ops_purchase_order_lines SET qty_received = qty_received + ? WHERE id = ?").run(line.qtyReceived + line.qtyDamaged, line.poLineId);
        }
      }
      if (grn.poId) {
        sqlite
          .prepare(
            `UPDATE ops_purchase_orders SET status = CASE
              WHEN NOT EXISTS (SELECT 1 FROM ops_purchase_order_lines WHERE po_id = ? AND qty_received < qty_ordered) THEN 'received'
              WHEN EXISTS (SELECT 1 FROM ops_purchase_order_lines WHERE po_id = ? AND qty_received > 0) THEN 'partial'
              ELSE 'open'
            END WHERE id = ?`,
          )
          .run(grn.poId, grn.poId, grn.poId);
      }
      db.update(opsGrns)
        .set({
          status: "approved",
          approvedBy: actor.staffId,
          approvedAt,
          putawayLocationId: location.id,
        })
        .where(eq(opsGrns.id, grn.id))
        .run();
      opsAudit(
        actor.staffId,
        actor.warehouseId,
        "grn.approve",
        "grn",
        String(grn.id),
        `location ${location.code}; lines ${lines.map((line) => `${line.variantId}:${line.qtyReceived}+q${line.qtyDamaged}`).join(",")}${grn.poId ? "" : "; without PO"}`,
      );
    });
    run.immediate();
  } catch (error) {
    return { ok: false, error: error instanceof OpsError ? error.code : "failed" };
  }
  return { ok: true };
}

export function rejectGrn(actor: Actor, input: { grnId: number; reason: string }): { ok: true } | Fail {
  const denied = deny(actor, "approve");
  if (denied) return { ok: false, error: denied };
  const reason = input.reason.trim().slice(0, 300);
  if (reason.length < 2) return { ok: false, error: "reason" };
  const db = getDb();
  const grn = db.select().from(opsGrns).where(eq(opsGrns.id, input.grnId)).get();
  if (!grn || grn.warehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (grn.status !== "submitted") return { ok: false, error: "status" };
  const rejectedAt = nowIso();
  db.update(opsGrns)
    .set({ status: "rejected", rejectedBy: actor.staffId, rejectedAt, rejectReason: reason })
    .where(eq(opsGrns.id, grn.id))
    .run();
  opsAudit(actor.staffId, actor.warehouseId, "grn.reject", "grn", String(grn.id), reason);
  return { ok: true };
}

export type GrnLineView = {
  id: number;
  variantId: number;
  productId: number;
  productName: string;
  variantName: string;
  sku: string;
  unit: string;
  qtyReceived: number;
  qtyDamaged: number;
  qtyShort: number;
  photoUrl: string;
};

export type GrnView = {
  id: number;
  number: string;
  warehouseId: number;
  supplierId: number;
  supplierName: string;
  poId: number | null;
  poNumber: string;
  status: string;
  createdBy: number;
  createdByName: string;
  submittedAt: string | null;
  approvedAt: string | null;
  rejectReason: string;
  putawayLocationId: number | null;
  putawayCode: string;
  createdAt: string;
  lines: GrnLineView[];
};

export function getGrn(id: number): GrnView | null {
  const sqlite = getSqlite();
  const header = sqlite
    .prepare(
      `SELECT g.id, g.number, g.warehouse_id as warehouseId, g.supplier_id as supplierId, s.name as supplierName,
        g.po_id as poId, COALESCE(po.number, '') as poNumber, g.status, g.created_by as createdBy,
        st.name as createdByName, g.submitted_at as submittedAt, g.approved_at as approvedAt,
        g.reject_reason as rejectReason, g.putaway_location_id as putawayLocationId,
        COALESCE(loc.code, '') as putawayCode, g.created_at as createdAt
       FROM ops_grns g
       JOIN ops_suppliers s ON s.id = g.supplier_id
       JOIN ops_staff st ON st.id = g.created_by
       LEFT JOIN ops_purchase_orders po ON po.id = g.po_id
       LEFT JOIN ops_locations loc ON loc.id = g.putaway_location_id
       WHERE g.id = ?`,
    )
    .get(id) as Omit<GrnView, "lines"> | undefined;
  if (!header) return null;
  const lines = sqlite
    .prepare(
      `SELECT l.id, l.variant_id as variantId, p.id as productId, p.name as productName, v.name as variantName,
        v.sku as sku, p.unit as unit, l.qty_received as qtyReceived, l.qty_damaged as qtyDamaged,
        l.qty_short as qtyShort, l.photo_url as photoUrl
       FROM ops_grn_lines l
       JOIN variants v ON v.id = l.variant_id
       JOIN products p ON p.id = v.product_id
       WHERE l.grn_id = ?
       ORDER BY l.id`,
    )
    .all(id) as GrnLineView[];
  return { ...header, lines };
}

export type GrnListRow = {
  id: number;
  number: string;
  status: string;
  supplierName: string;
  createdByName: string;
  createdAt: string;
  lineCount: number;
  qty: number;
};

const GRN_STATUSES = new Set(["draft", "submitted", "approved", "rejected"]);

export function listGrns(warehouseId: number, statuses: string[]): GrnListRow[] {
  const safe = statuses.filter((status) => GRN_STATUSES.has(status));
  if (!safe.length) return [];
  const placeholders = safe.map(() => "?").join(", ");
  return getSqlite()
    .prepare(
      `SELECT g.id, g.number, g.status, s.name as supplierName, st.name as createdByName, g.created_at as createdAt,
        (SELECT COUNT(*) FROM ops_grn_lines l WHERE l.grn_id = g.id) as lineCount,
        (SELECT COALESCE(SUM(l.qty_received), 0) FROM ops_grn_lines l WHERE l.grn_id = g.id) as qty
       FROM ops_grns g
       JOIN ops_suppliers s ON s.id = g.supplier_id
       JOIN ops_staff st ON st.id = g.created_by
       WHERE g.warehouse_id = ? AND g.status IN (${placeholders})
       ORDER BY g.id DESC
       LIMIT 40`,
    )
    .all(warehouseId, ...safe) as GrnListRow[];
}
