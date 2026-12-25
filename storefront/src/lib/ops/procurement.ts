import { and, eq } from "drizzle-orm";
import { getDb, getSqlite, nowIso } from "../db";
import { opsPurchaseOrderLines, opsPurchaseOrders, opsSuppliers, variants } from "../db/schema";
import { opsAudit } from "./audit";
import type { AdminActor } from "./admin";
import { opsCan } from "./roles";

type Fail = { ok: false; error: string };
type Ok<T extends object> = { ok: true } & T;

function managerOnly(actor: AdminActor): string | null {
  if (!opsCan(actor.role, "admin") && !opsCan(actor.role, "approve")) return "not_allowed";
  return null;
}

function cleanName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) return null;
  return name;
}

export type SupplierAdminRow = {
  id: number;
  name: string;
  phone: string;
  gstin: string;
  cityId: number | null;
  active: boolean;
};

export function listAdminSuppliers(): SupplierAdminRow[] {
  return getDb()
    .select()
    .from(opsSuppliers)
    .all()
    .map((row) => ({ id: row.id, name: row.name, phone: row.phone, gstin: row.gstin, cityId: row.cityId, active: row.active }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function saveSupplier(
  actor: AdminActor,
  input: { id?: number; name: string; phone: string; gstin: string; cityId: number | null; active: boolean },
): Ok<{ id: number }> | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const name = cleanName(input.name);
  if (!name) return { ok: false, error: "name" };
  const phone = input.phone.replace(/\D/g, "").slice(0, 15);
  const gstin = input.gstin.trim().toUpperCase().slice(0, 15);
  const db = getDb();
  if (input.id) {
    const row = db.select().from(opsSuppliers).where(eq(opsSuppliers.id, input.id)).get();
    if (!row) return { ok: false, error: "missing" };
    db.update(opsSuppliers).set({ name, phone, gstin, cityId: input.cityId, active: input.active }).where(eq(opsSuppliers.id, row.id)).run();
    opsAudit(actor.staffId, actor.warehouseId, "supplier.update", "supplier", String(row.id), name);
    return { ok: true, id: row.id };
  }
  const inserted = db.insert(opsSuppliers).values({ name, phone, gstin, cityId: input.cityId, active: input.active }).run();
  const id = Number(inserted.lastInsertRowid);
  opsAudit(actor.staffId, actor.warehouseId, "supplier.create", "supplier", String(id), name);
  return { ok: true, id };
}

export type PoLineInput = { variantId: number; qtyOrdered: number };
export type PoAdminRow = {
  id: number;
  number: string;
  warehouseId: number;
  supplierId: number;
  supplierName: string;
  status: string;
  note: string;
  createdAt: string;
  lineCount: number;
  qtyOrdered: number;
  qtyReceived: number;
};

export function listAdminPos(warehouseId: number): PoAdminRow[] {
  return getSqlite()
    .prepare(
      `SELECT po.id, po.number, po.warehouse_id as warehouseId, po.supplier_id as supplierId, s.name as supplierName,
        po.status, po.note, po.created_at as createdAt,
        (SELECT COUNT(*) FROM ops_purchase_order_lines l WHERE l.po_id = po.id) as lineCount,
        (SELECT COALESCE(SUM(qty_ordered), 0) FROM ops_purchase_order_lines l WHERE l.po_id = po.id) as qtyOrdered,
        (SELECT COALESCE(SUM(qty_received), 0) FROM ops_purchase_order_lines l WHERE l.po_id = po.id) as qtyReceived
       FROM ops_purchase_orders po JOIN ops_suppliers s ON s.id = po.supplier_id
       WHERE po.warehouse_id = ?
       ORDER BY po.id DESC LIMIT 80`,
    )
    .all(warehouseId) as PoAdminRow[];
}

export function getAdminPo(id: number): (PoAdminRow & { lines: { id: number; variantId: number; sku: string; name: string; qtyOrdered: number; qtyReceived: number }[] }) | null {
  const head = getSqlite()
    .prepare(
      `SELECT po.id, po.number, po.warehouse_id as warehouseId, po.supplier_id as supplierId, s.name as supplierName,
        po.status, po.note, po.created_at as createdAt,
        (SELECT COUNT(*) FROM ops_purchase_order_lines l WHERE l.po_id = po.id) as lineCount,
        (SELECT COALESCE(SUM(qty_ordered), 0) FROM ops_purchase_order_lines l WHERE l.po_id = po.id) as qtyOrdered,
        (SELECT COALESCE(SUM(qty_received), 0) FROM ops_purchase_order_lines l WHERE l.po_id = po.id) as qtyReceived
       FROM ops_purchase_orders po JOIN ops_suppliers s ON s.id = po.supplier_id WHERE po.id = ?`,
    )
    .get(id) as PoAdminRow | undefined;
  if (!head) return null;
  const lines = getSqlite()
    .prepare(
      `SELECT l.id, l.variant_id as variantId, CASE WHEN v.sku <> '' THEN v.sku ELSE p.sku END as sku, p.name as name,
        l.qty_ordered as qtyOrdered, l.qty_received as qtyReceived
       FROM ops_purchase_order_lines l JOIN variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id
       WHERE l.po_id = ? ORDER BY l.id`,
    )
    .all(id) as { id: number; variantId: number; sku: string; name: string; qtyOrdered: number; qtyReceived: number }[];
  return { ...head, lines };
}

export function createPurchaseOrder(
  actor: AdminActor,
  input: { warehouseId: number; supplierId: number; note: string; lines: PoLineInput[] },
): Ok<{ id: number }> | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  if (input.warehouseId !== actor.warehouseId) return { ok: false, error: "warehouse" };
  const db = getDb();
  const supplier = db.select().from(opsSuppliers).where(eq(opsSuppliers.id, input.supplierId)).get();
  if (!supplier || !supplier.active) return { ok: false, error: "supplier" };
  const lines = input.lines.filter((line) => Number.isInteger(line.variantId) && Number.isInteger(line.qtyOrdered) && line.qtyOrdered > 0 && line.qtyOrdered <= 100000);
  if (!lines.length) return { ok: false, error: "empty" };
  for (const line of lines) {
    const variant = db.select().from(variants).where(eq(variants.id, line.variantId)).get();
    if (!variant || !variant.enabled) return { ok: false, error: "missing" };
  }
  const createdAt = nowIso();
  const inserted = db
    .insert(opsPurchaseOrders)
    .values({
      number: `TMP-PO-${actor.staffId}-${Date.now()}`,
      warehouseId: input.warehouseId,
      supplierId: supplier.id,
      status: "draft",
      note: input.note.trim().slice(0, 300),
      createdAt,
      createdBy: actor.staffId,
    })
    .run();
  const id = Number(inserted.lastInsertRowid);
  db.update(opsPurchaseOrders).set({ number: `PO-${id}` }).where(eq(opsPurchaseOrders.id, id)).run();
  for (const line of lines) {
    db.insert(opsPurchaseOrderLines).values({ poId: id, variantId: line.variantId, qtyOrdered: line.qtyOrdered, qtyReceived: 0 }).run();
  }
  opsAudit(actor.staffId, actor.warehouseId, "po.create", "purchase_order", String(id), `PO-${id} ${lines.length} lines`);
  return { ok: true, id };
}

export function approvePurchaseOrder(actor: AdminActor, poId: number): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const db = getDb();
  const po = db.select().from(opsPurchaseOrders).where(eq(opsPurchaseOrders.id, poId)).get();
  if (!po || po.warehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (po.status !== "draft") return { ok: false, error: "status" };
  const lines = db.select().from(opsPurchaseOrderLines).where(eq(opsPurchaseOrderLines.poId, po.id)).all();
  if (!lines.length) return { ok: false, error: "empty" };
  db.update(opsPurchaseOrders).set({ status: "open", approvedBy: actor.staffId, approvedAt: nowIso() }).where(eq(opsPurchaseOrders.id, po.id)).run();
  opsAudit(actor.staffId, actor.warehouseId, "po.approve", "purchase_order", String(po.id), po.number);
  return { ok: true };
}

export function closePurchaseOrder(actor: AdminActor, poId: number): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const db = getDb();
  const po = db.select().from(opsPurchaseOrders).where(eq(opsPurchaseOrders.id, poId)).get();
  if (!po || po.warehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (!["draft", "open", "partial"].includes(po.status)) return { ok: false, error: "status" };
  db.update(opsPurchaseOrders).set({ status: "cancelled", closedAt: nowIso() }).where(eq(opsPurchaseOrders.id, po.id)).run();
  opsAudit(actor.staffId, actor.warehouseId, "po.close", "purchase_order", String(po.id), po.number);
  return { ok: true };
}

function parseCsv(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, "")));
}

export function importSuppliersCsv(actor: AdminActor, csv: string): Ok<{ created: number }> | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const rows = parseCsv(csv);
  if (!rows.length) return { ok: false, error: "empty" };
  const start = /name/i.test(rows[0][0] || "") ? 1 : 0;
  let created = 0;
  for (const row of rows.slice(start)) {
    const saved = saveSupplier(actor, { name: row[0] || "", phone: row[1] || "", gstin: row[2] || "", cityId: null, active: true });
    if (saved.ok) created += 1;
  }
  opsAudit(actor.staffId, actor.warehouseId, "supplier.import", "supplier", "", `${created} rows`);
  return { ok: true, created };
}

export function importPurchaseOrdersCsv(actor: AdminActor, csv: string): Ok<{ created: number }> | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const rows = parseCsv(csv);
  if (!rows.length) return { ok: false, error: "empty" };
  const start = /supplier|sku/i.test(rows[0].join(",")) ? 1 : 0;
  const grouped = new Map<string, PoLineInput[]>();
  const sqlite = getSqlite();
  for (const row of rows.slice(start)) {
    const supplierName = row[0] || "";
    const sku = row[1] || "";
    const qty = Number(row[2] || 0);
    if (!supplierName || !sku || !Number.isInteger(qty) || qty <= 0) continue;
    const variant = sqlite.prepare(`SELECT id FROM variants WHERE sku = ? OR id IN (SELECT id FROM variants WHERE sku = ?) LIMIT 1`).get(sku, sku) as { id: number } | undefined;
    const byProduct = variant || (sqlite.prepare(`SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.sku = ? OR v.sku = ? LIMIT 1`).get(sku, sku) as { id: number } | undefined);
    if (!byProduct) continue;
    const list = grouped.get(supplierName) || [];
    list.push({ variantId: byProduct.id, qtyOrdered: qty });
    grouped.set(supplierName, list);
  }
  let created = 0;
  for (const [supplierName, lines] of grouped) {
    let supplier = getDb().select().from(opsSuppliers).where(eq(opsSuppliers.name, supplierName)).get();
    if (!supplier) {
      const saved = saveSupplier(actor, { name: supplierName, phone: "", gstin: "", cityId: null, active: true });
      if (!saved.ok) continue;
      supplier = getDb().select().from(opsSuppliers).where(eq(opsSuppliers.id, saved.id)).get();
    }
    if (!supplier) continue;
    const po = createPurchaseOrder(actor, { warehouseId: actor.warehouseId, supplierId: supplier.id, note: "csv", lines });
    if (po.ok) created += 1;
  }
  opsAudit(actor.staffId, actor.warehouseId, "po.import", "purchase_order", "", `${created} POs`);
  return { ok: true, created };
}

export function poReceiptRoom(poId: number, variantId: number): { ordered: number; received: number; remaining: number; lineId: number } | null {
  const line = getDb()
    .select()
    .from(opsPurchaseOrderLines)
    .where(and(eq(opsPurchaseOrderLines.poId, poId), eq(opsPurchaseOrderLines.variantId, variantId)))
    .get();
  if (!line) return null;
  return { ordered: line.qtyOrdered, received: line.qtyReceived, remaining: line.qtyOrdered - line.qtyReceived, lineId: line.id };
}
