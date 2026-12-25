import { getSqlite, nowIso } from "../db";
import { adjustStoreInventory } from "./stock";

/**
 * One-time comparison of ops bin totals against storefront inventory.
 * Dry-run is the only automatic behaviour: planReconciliation never writes.
 * applyReconciliation is called only by scripts/reconcile-single-stock.ts --apply.
 * Nothing in server startup imports this module.
 */

export type ReconcileAction = "raise" | "keep" | "unlinked" | "match";

export type ReconcileLine = {
  warehouseId: number;
  warehouseCode: string;
  storeId: number | null;
  variantId: number;
  sku: string;
  binQty: number;
  reserved: number;
  opsSellable: number;
  websiteQty: number;
  action: ReconcileAction;
};

type WarehouseRow = { id: number; code: string; storeId: number | null };
type QtyRow = { variantId: number; sku: string; qty: number };

export function planReconciliation(): ReconcileLine[] {
  const sqlite = getSqlite();
  const warehouses = sqlite.prepare(`SELECT id, code, store_id as storeId FROM ops_warehouses ORDER BY code`).all() as WarehouseRow[];
  const lines: ReconcileLine[] = [];
  for (const warehouse of warehouses) {
    const bins = sqlite
      .prepare(
        `SELECT s.variant_id as variantId, v.sku as sku, SUM(s.on_hand) as qty
         FROM ops_stock s
         JOIN ops_locations l ON l.id = s.location_id AND l.active = 1
         JOIN variants v ON v.id = s.variant_id
         WHERE l.warehouse_id = ?
         GROUP BY s.variant_id`,
      )
      .all(warehouse.id) as QtyRow[];
    const reservedRows = sqlite
      .prepare(
        `SELECT r.variant_id as variantId, v.sku as sku, SUM(r.qty_delta) as qty
         FROM ops_reservations r JOIN variants v ON v.id = r.variant_id
         WHERE r.warehouse_id = ?
         GROUP BY r.variant_id`,
      )
      .all(warehouse.id) as QtyRow[];
    const byVariant = new Map<number, { sku: string; binQty: number; reserved: number }>();
    for (const row of bins) byVariant.set(row.variantId, { sku: row.sku, binQty: row.qty, reserved: 0 });
    for (const row of reservedRows) {
      const current = byVariant.get(row.variantId) || { sku: row.sku, binQty: 0, reserved: 0 };
      current.reserved = row.qty;
      current.sku = current.sku || row.sku;
      byVariant.set(row.variantId, current);
    }
    for (const [variantId, row] of byVariant) {
      if (row.binQty === 0 && row.reserved === 0) continue;
      const opsSellable = row.binQty - row.reserved;
      let websiteQty = 0;
      if (warehouse.storeId) {
        const inventory = sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, warehouse.storeId) as { qty: number } | undefined;
        websiteQty = inventory?.qty ?? 0;
      }
      let action: ReconcileAction = "match";
      if (!warehouse.storeId) action = "unlinked";
      else if (opsSellable > websiteQty) action = "raise";
      else if (opsSellable < websiteQty) action = "keep";
      lines.push({
        warehouseId: warehouse.id,
        warehouseCode: warehouse.code,
        storeId: warehouse.storeId,
        variantId,
        sku: row.sku,
        binQty: row.binQty,
        reserved: row.reserved,
        opsSellable,
        websiteQty,
        action,
      });
    }
  }
  return lines;
}

export function formatReconciliation(lines: ReconcileLine[]): string {
  const counts = { raise: 0, keep: 0, unlinked: 0, match: 0 };
  for (const line of lines) counts[line.action] += 1;
  const header = `ops rows ${lines.length}; raise ${counts.raise}; keep ${counts.keep}; unlinked ${counts.unlinked}; match ${counts.match}`;
  const detail = lines
    .filter((line) => line.action !== "match")
    .map(
      (line) =>
        `${line.action}\t${line.warehouseCode}\tstore ${line.storeId ?? "-"}\t${line.sku || line.variantId}\tbins ${line.binQty}\treserved ${line.reserved}\tops ${line.opsSellable}\twebsite ${line.websiteQty}`,
    );
  return [header, ...detail].join("\n");
}

/**
 * Raise storefront inventory up to ops sellable (bins minus reservations) for linked warehouses.
 * Never lowers website qty. Never deletes ops_stock. Skips warehouses with no store link.
 * Pass the lines just printed by the dry-run so an apply does not touch other warehouses.
 */
export function applyReconciliation(lines: ReconcileLine[] = planReconciliation()): { raised: number; kept: number; unlinked: number; matched: number } {
  const sqlite = getSqlite();
  return sqlite.transaction(() => {
    let raised = 0;
    let kept = 0;
    let unlinked = 0;
    let matched = 0;
    for (const line of lines) {
      if (line.action === "keep") kept += 1;
      else if (line.action === "unlinked") unlinked += 1;
      else if (line.action === "match") matched += 1;
      else if (line.action === "raise" && line.storeId) {
        const current = sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(line.variantId, line.storeId) as { qty: number } | undefined;
        const websiteQty = current?.qty ?? 0;
        const delta = line.opsSellable - websiteQty;
        if (delta > 0) {
          adjustStoreInventory(line.storeId, line.variantId, delta);
          raised += 1;
        }
      }
    }
    sqlite
      .prepare(`INSERT INTO ops_stock_reconcile_runs (mode, summary, created_at) VALUES ('apply', ?, ?)`)
      .run(`raised ${raised}; kept ${kept}; unlinked ${unlinked}; matched ${matched}`, nowIso());
    return { raised, kept, unlinked, matched };
  }).immediate();
}
