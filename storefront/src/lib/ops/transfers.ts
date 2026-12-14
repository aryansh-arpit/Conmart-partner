import { getSqlite, nowIso } from "../db";
import { opsAudit } from "./audit";
import { OpsError } from "./errors";
import type { Actor } from "./grn";
import { availableInWarehouse, committedAt, isTracked, syncWarehouseStock, warehouseLink } from "./reservations";
import { accessDecision, type OpsPerm } from "./roles";
import { onHandAt, postMovementBatch, type MovementInput } from "./stock";

type Fail = { ok: false; error: string };
type Ok<T extends object> = { ok: true } & T;

function deny(actor: Actor, perm: OpsPerm): string | null {
  return accessDecision({ role: actor.role, perm, warehouseId: actor.warehouseId, assignedWarehouseIds: actor.assignedWarehouseIds });
}

function failFrom(error: unknown): Fail {
  if (error instanceof OpsError) return { ok: false, error: error.code };
  console.error("ops transfer failed", error);
  return { ok: false, error: "failed" };
}

function tx<T>(fn: () => T): T {
  return getSqlite().transaction(fn).immediate();
}

type TransferHead = {
  id: number;
  number: string;
  fromWarehouseId: number;
  toWarehouseId: number;
  status: string;
};

function head(id: number): TransferHead | undefined {
  return getSqlite()
    .prepare(`SELECT id, number, from_warehouse_id as fromWarehouseId, to_warehouse_id as toWarehouseId, status FROM ops_transfers WHERE id = ?`)
    .get(id) as TransferHead | undefined;
}

export function transferDestinations(fromWarehouseId: number): { id: number; code: string; name: string; cityName: string }[] {
  return getSqlite()
    .prepare(
      `SELECT w.id, w.code, w.name, c.name as cityName FROM ops_warehouses w JOIN cities c ON c.id = w.city_id
       WHERE w.active = 1 AND w.id <> ? ORDER BY c.name, w.code`,
    )
    .all(fromWarehouseId) as { id: number; code: string; name: string; cityName: string }[];
}

export function createTransfer(actor: Actor, input: { toWarehouseId: number; note: string }): Ok<{ id: number }> | Fail {
  const denied = deny(actor, "transfer");
  if (denied) return { ok: false, error: denied };
  if (input.toWarehouseId === actor.warehouseId) return { ok: false, error: "same_warehouse" };
  const sqlite = getSqlite();
  const dest = sqlite.prepare(`SELECT id, active FROM ops_warehouses WHERE id = ?`).get(input.toWarehouseId) as { id: number; active: number } | undefined;
  if (!dest || dest.active !== 1) return { ok: false, error: "missing" };
  const stamp = nowIso();
  const inserted = sqlite
    .prepare(
      `INSERT INTO ops_transfers (number, from_warehouse_id, to_warehouse_id, status, created_at, created_by, note) VALUES (?, ?, ?, 'draft', ?, ?, ?)`,
    )
    .run(`TMP-TRF-${actor.staffId}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, actor.warehouseId, dest.id, stamp, actor.staffId, input.note.trim().slice(0, 200));
  const id = Number(inserted.lastInsertRowid);
  const number = `TRF-${id}`;
  sqlite.prepare(`UPDATE ops_transfers SET number = ? WHERE id = ?`).run(number, id);
  opsAudit(actor.staffId, actor.warehouseId, "transfer.create", "transfer", String(id), `${number} to ${dest.id}`);
  return { ok: true, id };
}

export function addTransferLine(actor: Actor, input: { transferId: number; variantId: number; qty: number; fromLocationId: number }): { ok: true } | Fail {
  const denied = deny(actor, "transfer");
  if (denied) return { ok: false, error: denied };
  if (!Number.isInteger(input.qty) || input.qty <= 0 || input.qty > 100000) return { ok: false, error: "qty" };
  const sqlite = getSqlite();
  const t = head(input.transferId);
  if (!t || t.fromWarehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (t.status !== "draft") return { ok: false, error: "status" };
  const location = sqlite.prepare(`SELECT id, warehouse_id as warehouseId, active FROM ops_locations WHERE id = ?`).get(input.fromLocationId) as
    | { id: number; warehouseId: number; active: number }
    | undefined;
  if (!location || location.warehouseId !== actor.warehouseId || location.active !== 1) return { ok: false, error: "location" };
  const variant = sqlite
    .prepare(`SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ? AND v.enabled = 1 AND p.enabled = 1`)
    .get(input.variantId) as { id: number } | undefined;
  if (!variant) return { ok: false, error: "missing" };
  const existing = sqlite
    .prepare(`SELECT id, qty FROM ops_transfer_lines WHERE transfer_id = ? AND variant_id = ? AND from_location_id = ?`)
    .get(t.id, variant.id, location.id) as { id: number; qty: number } | undefined;
  if (existing) {
    if (existing.qty + input.qty > 100000) return { ok: false, error: "qty" };
    sqlite.prepare(`UPDATE ops_transfer_lines SET qty = ? WHERE id = ?`).run(existing.qty + input.qty, existing.id);
  } else {
    sqlite.prepare(`INSERT INTO ops_transfer_lines (transfer_id, variant_id, qty, from_location_id) VALUES (?, ?, ?, ?)`).run(t.id, variant.id, input.qty, location.id);
  }
  return { ok: true };
}

export function removeTransferLine(actor: Actor, input: { transferId: number; lineId: number }): { ok: true } | Fail {
  const denied = deny(actor, "transfer");
  if (denied) return { ok: false, error: denied };
  const t = head(input.transferId);
  if (!t || t.fromWarehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (t.status !== "draft") return { ok: false, error: "status" };
  const done = getSqlite().prepare(`DELETE FROM ops_transfer_lines WHERE id = ? AND transfer_id = ?`).run(input.lineId, t.id);
  if (done.changes !== 1) return { ok: false, error: "missing" };
  return { ok: true };
}

export function cancelTransfer(actor: Actor, transferId: number): { ok: true } | Fail {
  const denied = deny(actor, "transfer");
  if (denied) return { ok: false, error: denied };
  const t = head(transferId);
  if (!t || t.fromWarehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (t.status !== "draft") return { ok: false, error: "status" };
  getSqlite().prepare(`UPDATE ops_transfers SET status = 'cancelled' WHERE id = ? AND status = 'draft'`).run(t.id);
  opsAudit(actor.staffId, actor.warehouseId, "transfer.cancel", "transfer", String(t.id), t.number);
  return { ok: true };
}

/** Stock leaves the source warehouse through the ledger. */
export function dispatchTransfer(actor: Actor, input: { transferId: number; vehicleNo: string; driverName: string }): { ok: true } | Fail {
  const denied = deny(actor, "transfer");
  if (denied) return { ok: false, error: denied };
  const vehicleNo = input.vehicleNo.trim().toUpperCase().slice(0, 15);
  const driverName = input.driverName.trim().replace(/\s+/g, " ").slice(0, 60);
  if (vehicleNo && !/^[A-Z0-9 -]{4,15}$/.test(vehicleNo)) return { ok: false, error: "vehicle" };
  try {
    tx(() => {
      const sqlite = getSqlite();
      const t = head(input.transferId);
      if (!t || t.fromWarehouseId !== actor.warehouseId) throw new OpsError("missing");
      if (t.status !== "draft") throw new OpsError("status");
      const lines = sqlite
        .prepare(`SELECT id, variant_id as variantId, qty, from_location_id as locationId FROM ops_transfer_lines WHERE transfer_id = ? ORDER BY id`)
        .all(t.id) as { id: number; variantId: number; qty: number; locationId: number | null }[];
      if (!lines.length) throw new OpsError("empty");
      const link = warehouseLink(actor.warehouseId);
      const perVariant = new Map<number, number>();
      const perBin = new Map<string, number>();
      for (const line of lines) {
        if (!line.locationId) throw new OpsError("location");
        perVariant.set(line.variantId, (perVariant.get(line.variantId) || 0) + line.qty);
        const key = `${line.locationId}:${line.variantId}`;
        perBin.set(key, (perBin.get(key) || 0) + line.qty);
      }
      for (const [key, qty] of perBin) {
        const [locationId, variantId] = key.split(":").map(Number);
        if (onHandAt(variantId, locationId) - committedAt(locationId, variantId) < qty) throw new OpsError("bin_stock");
      }
      if (link?.stockSync) {
        for (const [variantId, qty] of perVariant) {
          if (isTracked(actor.warehouseId, variantId) && availableInWarehouse(actor.warehouseId, variantId) < qty) throw new OpsError("available");
        }
      }
      const stamp = nowIso();
      const moves: MovementInput[] = lines.map((line) => ({
        warehouseId: actor.warehouseId,
        locationId: line.locationId as number,
        variantId: line.variantId,
        staffId: actor.staffId,
        reason: "transfer_out",
        referenceType: "transfer",
        referenceId: String(t.id),
        qtyDelta: -line.qty,
        note: `${t.number} to warehouse ${t.toWarehouseId}`,
        now: stamp,
      }));
      postMovementBatch(moves);
      sqlite
        .prepare(
          `UPDATE ops_transfers SET status = 'in_transit', dispatched_by = ?, dispatched_at = ?, vehicle_no = ?, driver_name = ? WHERE id = ? AND status = 'draft'`,
        )
        .run(actor.staffId, stamp, vehicleNo, driverName, t.id);
      syncWarehouseStock(actor.warehouseId, [...perVariant.keys()]);
      opsAudit(actor.staffId, actor.warehouseId, "transfer.dispatch", "transfer", String(t.id), `${t.number} lines ${lines.map((l) => `${l.variantId}:${l.qty}`).join(",")}`);
    });
    return { ok: true };
  } catch (error) {
    return failFrom(error);
  }
}

/** Destination receives into one location. Received below sent needs a variance reason. */
export function receiveTransfer(
  actor: Actor,
  input: { transferId: number; locationId: number; received: Record<number, number>; reasons: Record<number, string> },
): Ok<{ variance: number }> | Fail {
  const denied = deny(actor, "transfer.receive");
  if (denied) return { ok: false, error: denied };
  try {
    const variance = tx(() => {
      const sqlite = getSqlite();
      const t = head(input.transferId);
      if (!t || t.toWarehouseId !== actor.warehouseId) throw new OpsError("missing");
      if (t.status !== "in_transit") throw new OpsError("status");
      const location = sqlite.prepare(`SELECT id, warehouse_id as warehouseId, active FROM ops_locations WHERE id = ?`).get(input.locationId) as
        | { id: number; warehouseId: number; active: number }
        | undefined;
      if (!location || location.warehouseId !== actor.warehouseId || location.active !== 1) throw new OpsError("location");
      const lines = sqlite.prepare(`SELECT id, variant_id as variantId, qty FROM ops_transfer_lines WHERE transfer_id = ? ORDER BY id`).all(t.id) as {
        id: number;
        variantId: number;
        qty: number;
      }[];
      const stamp = nowIso();
      const moves: MovementInput[] = [];
      let missing = 0;
      const notes: string[] = [];
      for (const line of lines) {
        const got = input.received[line.id];
        if (!Number.isInteger(got) || got < 0 || got > line.qty) throw new OpsError("qty");
        const reason = (input.reasons[line.id] || "").trim().slice(0, 200);
        if (got < line.qty && reason.length < 2) throw new OpsError("variance_reason");
        sqlite
          .prepare(`UPDATE ops_transfer_lines SET qty_received = ?, variance_reason = ?, to_location_id = ? WHERE id = ?`)
          .run(got, got < line.qty ? reason : "", location.id, line.id);
        if (got > 0) {
          moves.push({
            warehouseId: actor.warehouseId,
            locationId: location.id,
            variantId: line.variantId,
            staffId: actor.staffId,
            reason: "transfer_in",
            referenceType: "transfer",
            referenceId: String(t.id),
            qtyDelta: got,
            note: `${t.number} from warehouse ${t.fromWarehouseId}${got < line.qty ? `, short ${line.qty - got}` : ""}`,
            now: stamp,
          });
        }
        if (got < line.qty) {
          missing += line.qty - got;
          notes.push(`${line.variantId}:-${line.qty - got} ${reason}`);
        }
      }
      if (moves.length) postMovementBatch(moves);
      sqlite.prepare(`UPDATE ops_transfers SET status = 'received', received_by = ?, received_at = ? WHERE id = ? AND status = 'in_transit'`).run(actor.staffId, stamp, t.id);
      syncWarehouseStock(actor.warehouseId, lines.map((line) => line.variantId));
      opsAudit(actor.staffId, actor.warehouseId, "transfer.receive", "transfer", String(t.id), `${t.number} location ${location.id}${missing ? ` variance ${notes.join("; ")}` : ""}`);
      return missing;
    });
    return { ok: true, variance };
  } catch (error) {
    return failFrom(error);
  }
}

export type TransferRow = {
  id: number;
  number: string;
  status: string;
  direction: "out" | "in";
  otherCode: string;
  otherCity: string;
  lineCount: number;
  qty: number;
  createdAt: string;
};

export function listTransfers(warehouseId: number): TransferRow[] {
  return getSqlite()
    .prepare(
      `SELECT t.id, t.number, t.status, CASE WHEN t.from_warehouse_id = ? THEN 'out' ELSE 'in' END as direction,
        CASE WHEN t.from_warehouse_id = ? THEN tw.code ELSE fw.code END as otherCode,
        CASE WHEN t.from_warehouse_id = ? THEN tc.name ELSE fc.name END as otherCity,
        (SELECT COUNT(*) FROM ops_transfer_lines l WHERE l.transfer_id = t.id) as lineCount,
        (SELECT COALESCE(SUM(l.qty), 0) FROM ops_transfer_lines l WHERE l.transfer_id = t.id) as qty,
        t.created_at as createdAt
       FROM ops_transfers t
       JOIN ops_warehouses fw ON fw.id = t.from_warehouse_id JOIN cities fc ON fc.id = fw.city_id
       JOIN ops_warehouses tw ON tw.id = t.to_warehouse_id JOIN cities tc ON tc.id = tw.city_id
       WHERE (t.from_warehouse_id = ? OR (t.to_warehouse_id = ? AND t.status <> 'draft'))
       ORDER BY CASE t.status WHEN 'in_transit' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, t.id DESC
       LIMIT 60`,
    )
    .all(warehouseId, warehouseId, warehouseId, warehouseId, warehouseId) as TransferRow[];
}

export type TransferLineView = {
  id: number;
  variantId: number;
  productName: string;
  variantName: string;
  sku: string;
  unit: string;
  qty: number;
  qtyReceived: number | null;
  varianceReason: string;
  fromCode: string;
  toCode: string;
};

export type TransferView = {
  id: number;
  number: string;
  status: string;
  fromWarehouseId: number;
  toWarehouseId: number;
  fromLabel: string;
  toLabel: string;
  note: string;
  vehicleNo: string;
  driverName: string;
  createdAt: string;
  dispatchedAt: string | null;
  receivedAt: string | null;
  lines: TransferLineView[];
};

export function getTransfer(id: number): TransferView | null {
  const sqlite = getSqlite();
  const row = sqlite
    .prepare(
      `SELECT t.id, t.number, t.status, t.from_warehouse_id as fromWarehouseId, t.to_warehouse_id as toWarehouseId,
        fw.code || ' · ' || fc.name as fromLabel, tw.code || ' · ' || tc.name as toLabel, t.note, t.vehicle_no as vehicleNo,
        t.driver_name as driverName, t.created_at as createdAt, t.dispatched_at as dispatchedAt, t.received_at as receivedAt
       FROM ops_transfers t
       JOIN ops_warehouses fw ON fw.id = t.from_warehouse_id JOIN cities fc ON fc.id = fw.city_id
       JOIN ops_warehouses tw ON tw.id = t.to_warehouse_id JOIN cities tc ON tc.id = tw.city_id
       WHERE t.id = ?`,
    )
    .get(id) as Omit<TransferView, "lines"> | undefined;
  if (!row) return null;
  const lines = sqlite
    .prepare(
      `SELECT l.id, l.variant_id as variantId, p.name as productName, v.name as variantName,
        CASE WHEN v.sku <> '' THEN v.sku ELSE p.sku END as sku, p.unit as unit, l.qty, l.qty_received as qtyReceived,
        l.variance_reason as varianceReason, COALESCE(fl.code, '') as fromCode, COALESCE(tl.code, '') as toCode
       FROM ops_transfer_lines l
       JOIN variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id
       LEFT JOIN ops_locations fl ON fl.id = l.from_location_id
       LEFT JOIN ops_locations tl ON tl.id = l.to_location_id
       WHERE l.transfer_id = ? ORDER BY l.id`,
    )
    .all(id) as TransferLineView[];
  return { ...row, lines };
}

/** Bins in this warehouse holding a variant, with free (not promised to picks) qty. */
export function binsWithStock(warehouseId: number, variantId: number): { id: number; code: string; onHand: number; free: number }[] {
  const rows = getSqlite()
    .prepare(
      `SELECT l.id, l.code, s.on_hand as onHand FROM ops_stock s JOIN ops_locations l ON l.id = s.location_id
       WHERE l.warehouse_id = ? AND l.active = 1 AND s.variant_id = ? AND s.on_hand > 0 ORDER BY l.sort_key, l.code`,
    )
    .all(warehouseId, variantId) as { id: number; code: string; onHand: number }[];
  return rows.map((row) => ({ ...row, free: row.onHand - committedAt(row.id, variantId) }));
}
