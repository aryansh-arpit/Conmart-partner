import { getSqlite, nowIso } from "../db";
import { warehouseLink } from "./reservations";
import { postMovement } from "./stock";

export function ensureQuarantineLocation(warehouseId: number): number {
  const sqlite = getSqlite();
  const existing = sqlite
    .prepare(`SELECT id FROM ops_locations WHERE warehouse_id = ? AND quarantine = 1 AND active = 1 ORDER BY id LIMIT 1`)
    .get(warehouseId) as { id: number } | undefined;
  if (existing) return existing.id;
  const rack = sqlite.prepare(`SELECT id FROM ops_locations WHERE warehouse_id = ? AND kind = 'rack' ORDER BY id LIMIT 1`).get(warehouseId) as { id: number } | undefined;
  let parentId = rack?.id;
  if (!parentId) {
    parentId = Number(
      sqlite.prepare(`INSERT INTO ops_locations (warehouse_id, parent_id, kind, code, name, sort_key, active, quarantine) VALUES (?, NULL, 'rack', 'QRACK', 'Quarantine rack', 9998, 1, 0)`).run(warehouseId)
        .lastInsertRowid,
    );
  }
  const inserted = sqlite
    .prepare(
      `INSERT INTO ops_locations (warehouse_id, parent_id, kind, code, name, sort_key, active, quarantine)
       VALUES (?, ?, 'bin', 'QUAR', 'Quarantine', 9999, 1, 1)`,
    )
    .run(warehouseId, parentId);
  return Number(inserted.lastInsertRowid);
}

export function quarantineQtyForStore(storeId: number, variantId: number): number {
  try {
    const row = getSqlite()
      .prepare(`SELECT COALESCE(quarantine_qty, 0) as qty FROM inventory WHERE store_id = ? AND variant_id = ?`)
      .get(storeId, variantId) as { qty: number } | undefined;
    if (row) return Math.max(0, Number(row.qty || 0));
  } catch {
    /* column arrives with 0027 */
  }
  const warehouse = getSqlite().prepare(`SELECT id FROM ops_warehouses WHERE store_id = ? AND active = 1`).get(storeId) as { id: number } | undefined;
  if (!warehouse) return 0;
  const bins = getSqlite()
    .prepare(
      `SELECT COALESCE(SUM(s.on_hand), 0) as qty
       FROM ops_stock s JOIN ops_locations l ON l.id = s.location_id
       WHERE l.warehouse_id = ? AND l.quarantine = 1 AND s.variant_id = ?`,
    )
    .get(warehouse.id, variantId) as { qty: number };
  return Math.max(0, bins.qty);
}

export function addQuarantineQty(storeId: number, variantId: number, delta: number, opts: { bumpOnHand?: boolean } = {}): void {
  if (!Number.isInteger(delta) || delta === 0) return;
  const sqlite = getSqlite();
  const row = sqlite.prepare(`SELECT qty, COALESCE(quarantine_qty, 0) as quarantineQty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as
    | { qty: number; quarantineQty: number }
    | undefined;
  const nextQuarantine = Math.max(0, (row?.quarantineQty ?? 0) + delta);
  const nextQty = opts.bumpOnHand ? Math.max(0, (row?.qty ?? 0) + delta) : (row?.qty ?? 0);
  const sellablePhysical = Math.max(0, nextQty - nextQuarantine);
  const inStock = sellablePhysical > 0 ? 1 : 0;
  if (!row) {
    sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock, quarantine_qty) VALUES (?, ?, ?, ?, ?)`).run(variantId, storeId, nextQty, inStock, nextQuarantine);
    return;
  }
  sqlite.prepare(`UPDATE inventory SET qty = ?, quarantine_qty = ?, in_stock = ? WHERE variant_id = ? AND store_id = ?`).run(nextQty, nextQuarantine, inStock, variantId, storeId);
}

/** Put damaged or QC-failed units into the warehouse quarantine bin. Not sellable. */
export function receiveToQuarantine(input: {
  warehouseId: number;
  variantId: number;
  qty: number;
  staffId: number | null;
  reason: string;
  referenceType: string;
  referenceId: string;
  note?: string;
}): void {
  if (!Number.isInteger(input.qty) || input.qty <= 0) return;
  const link = warehouseLink(input.warehouseId);
  if (!link) return;
  const locationId = ensureQuarantineLocation(input.warehouseId);
  postMovement({
    warehouseId: input.warehouseId,
    locationId,
    variantId: input.variantId,
    staffId: input.staffId,
    reason: input.reason,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    qtyDelta: input.qty,
    note: input.note,
    now: nowIso(),
    affectsStorefront: false,
  });
  addQuarantineQty(link.storeId, input.variantId, input.qty, { bumpOnHand: true });
}

export function releaseFromQuarantine(input: {
  warehouseId: number;
  variantId: number;
  qty: number;
  toLocationId: number;
  staffId: number | null;
  referenceType: string;
  referenceId: string;
}): void {
  if (!Number.isInteger(input.qty) || input.qty <= 0) return;
  const link = warehouseLink(input.warehouseId);
  if (!link) return;
  const locationId = ensureQuarantineLocation(input.warehouseId);
  postMovement({
    warehouseId: input.warehouseId,
    locationId,
    variantId: input.variantId,
    staffId: input.staffId,
    reason: "quarantine_release",
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    qtyDelta: -input.qty,
    affectsStorefront: false,
  });
  postMovement({
    warehouseId: input.warehouseId,
    locationId: input.toLocationId,
    variantId: input.variantId,
    staffId: input.staffId,
    reason: "quarantine_release",
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    qtyDelta: input.qty,
    affectsStorefront: false,
  });
  addQuarantineQty(link.storeId, input.variantId, -input.qty);
}
