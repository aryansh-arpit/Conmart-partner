import { getSqlite, nowIso } from "../db";
import { opsAudit } from "./audit";
import { OpsError } from "./errors";
import type { Actor } from "./grn";
import { accessDecision } from "./roles";
import { postMovement } from "./stock";

type Fail = { ok: false; error: string };
type Ok<T extends object> = { ok: true } & T;

function deny(actor: Actor, perm: "lookup" | "approve"): string | null {
  return accessDecision({
    role: actor.role,
    perm,
    warehouseId: actor.warehouseId,
    assignedWarehouseIds: actor.assignedWarehouseIds,
  });
}

export function startCycleCount(actor: Actor): Ok<{ id: number }> | Fail {
  const denied = deny(actor, "lookup");
  if (denied) return { ok: false, error: denied };
  const sqlite = getSqlite();
  const startedAt = nowIso();
  const watermark = (sqlite.prepare(`SELECT COALESCE(MAX(id), 0) as id FROM ops_stock_movements WHERE warehouse_id = ?`).get(actor.warehouseId) as { id: number }).id;
  const inserted = sqlite
    .prepare(
      `INSERT INTO ops_cycle_counts (number, warehouse_id, status, started_by, started_at, movement_watermark)
       VALUES (?, ?, 'open', ?, ?, ?)`,
    )
    .run(`TMP-CC-${actor.staffId}-${Date.now()}`, actor.warehouseId, actor.staffId, startedAt, watermark);
  const id = Number(inserted.lastInsertRowid);
  sqlite.prepare(`UPDATE ops_cycle_counts SET number = ? WHERE id = ?`).run(`CC-${id}`, id);
  const bins = sqlite
    .prepare(
      `SELECT s.location_id as locationId, s.variant_id as variantId, s.on_hand as onHand
       FROM ops_stock s JOIN ops_locations l ON l.id = s.location_id
       WHERE l.warehouse_id = ? AND l.active = 1 AND s.on_hand > 0`,
    )
    .all(actor.warehouseId) as { locationId: number; variantId: number; onHand: number }[];
  const insertLine = sqlite.prepare(
    `INSERT INTO ops_cycle_count_lines (count_id, location_id, variant_id, system_qty, counted_qty, variance) VALUES (?, ?, ?, ?, NULL, NULL)`,
  );
  for (const bin of bins) insertLine.run(id, bin.locationId, bin.variantId, bin.onHand);
  opsAudit(actor.staffId, actor.warehouseId, "cycle.start", "cycle_count", String(id), `CC-${id} lines ${bins.length}`);
  return { ok: true, id };
}

export function recordCycleCount(actor: Actor, input: { countId: number; lineId: number; countedQty: number }): { ok: true } | Fail {
  const denied = deny(actor, "lookup");
  if (denied) return { ok: false, error: denied };
  if (!Number.isInteger(input.countedQty) || input.countedQty < 0 || input.countedQty > 100000) return { ok: false, error: "qty" };
  const sqlite = getSqlite();
  const count = sqlite.prepare(`SELECT id, warehouse_id as warehouseId, status FROM ops_cycle_counts WHERE id = ?`).get(input.countId) as
    | { id: number; warehouseId: number; status: string }
    | undefined;
  if (!count || count.warehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (count.status !== "open") return { ok: false, error: "status" };
  const line = sqlite.prepare(`SELECT id, system_qty as systemQty FROM ops_cycle_count_lines WHERE id = ? AND count_id = ?`).get(input.lineId, count.id) as
    | { id: number; systemQty: number }
    | undefined;
  if (!line) return { ok: false, error: "missing" };
  sqlite.prepare(`UPDATE ops_cycle_count_lines SET counted_qty = ?, variance = ? WHERE id = ?`).run(input.countedQty, input.countedQty - line.systemQty, line.id);
  return { ok: true };
}

export function submitCycleCount(actor: Actor, countId: number): { ok: true } | Fail {
  const denied = deny(actor, "lookup");
  if (denied) return { ok: false, error: denied };
  const sqlite = getSqlite();
  const count = sqlite.prepare(`SELECT id, warehouse_id as warehouseId, status FROM ops_cycle_counts WHERE id = ?`).get(countId) as
    | { id: number; warehouseId: number; status: string }
    | undefined;
  if (!count || count.warehouseId !== actor.warehouseId) return { ok: false, error: "missing" };
  if (count.status !== "open") return { ok: false, error: "status" };
  const open = sqlite.prepare(`SELECT COUNT(*) as n FROM ops_cycle_count_lines WHERE count_id = ? AND counted_qty IS NULL`).get(count.id) as { n: number };
  if (open.n > 0) return { ok: false, error: "empty" };
  sqlite.prepare(`UPDATE ops_cycle_counts SET status = 'submitted', submitted_at = ? WHERE id = ?`).run(nowIso(), count.id);
  opsAudit(actor.staffId, actor.warehouseId, "cycle.submit", "cycle_count", String(count.id), "");
  return { ok: true };
}

export function approveCycleCount(actor: Actor, countId: number): { ok: true } | Fail {
  const denied = deny(actor, "approve");
  if (denied) return { ok: false, error: denied };
  const sqlite = getSqlite();
  try {
    sqlite.transaction(() => {
      const count = sqlite
        .prepare(`SELECT id, warehouse_id as warehouseId, status, started_at as startedAt, movement_watermark as watermark FROM ops_cycle_counts WHERE id = ?`)
        .get(countId) as { id: number; warehouseId: number; status: string; startedAt: string; watermark: number } | undefined;
      if (!count || count.warehouseId !== actor.warehouseId) throw new OpsError("missing");
      if (count.status !== "submitted") throw new OpsError("status");
      const moved = sqlite
        .prepare(`SELECT 1 as hit FROM ops_stock_movements WHERE warehouse_id = ? AND id > ? LIMIT 1`)
        .get(count.warehouseId, count.watermark) as { hit: number } | undefined;
      if (moved) throw new OpsError("CYCLE_COUNT_STALE");
      const lines = sqlite
        .prepare(`SELECT id, location_id as locationId, variant_id as variantId, system_qty as systemQty, counted_qty as countedQty, variance FROM ops_cycle_count_lines WHERE count_id = ?`)
        .all(count.id) as { id: number; locationId: number; variantId: number; systemQty: number; countedQty: number; variance: number }[];
      const stamp = nowIso();
      for (const line of lines) {
        if (!line.variance) continue;
        postMovement({
          warehouseId: count.warehouseId,
          locationId: line.locationId,
          variantId: line.variantId,
          staffId: actor.staffId,
          reason: "cycle_count",
          referenceType: "cycle_count",
          referenceId: String(count.id),
          qtyDelta: line.variance,
          note: `system ${line.systemQty} counted ${line.countedQty}`,
          now: stamp,
        });
        opsAudit(actor.staffId, actor.warehouseId, "cycle.adjust", "cycle_count", String(count.id), `variant ${line.variantId} ${line.variance}`);
      }
      sqlite.prepare(`UPDATE ops_cycle_counts SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?`).run(actor.staffId, stamp, count.id);
      opsAudit(actor.staffId, actor.warehouseId, "cycle.approve", "cycle_count", String(count.id), `${lines.length} lines`);
    }).immediate();
  } catch (error) {
    return { ok: false, error: error instanceof OpsError ? error.code : "failed" };
  }
  return { ok: true };
}

export type CycleCountView = {
  id: number;
  number: string;
  status: string;
  startedAt: string;
  lines: { id: number; locationCode: string; sku: string; name: string; systemQty: number; countedQty: number | null; variance: number | null }[];
};

export function getCycleCount(id: number): CycleCountView | null {
  const sqlite = getSqlite();
  const head = sqlite.prepare(`SELECT id, number, status, started_at as startedAt FROM ops_cycle_counts WHERE id = ?`).get(id) as Omit<CycleCountView, "lines"> | undefined;
  if (!head) return null;
  const lines = sqlite
    .prepare(
      `SELECT l.id, loc.code as locationCode, CASE WHEN v.sku <> '' THEN v.sku ELSE p.sku END as sku, p.name as name,
        l.system_qty as systemQty, l.counted_qty as countedQty, l.variance as variance
       FROM ops_cycle_count_lines l
       JOIN ops_locations loc ON loc.id = l.location_id
       JOIN variants v ON v.id = l.variant_id
       JOIN products p ON p.id = v.product_id
       WHERE l.count_id = ? ORDER BY loc.sort_key, l.id`,
    )
    .all(id) as CycleCountView["lines"];
  return { ...head, lines };
}

export function listCycleCounts(warehouseId: number): { id: number; number: string; status: string; startedAt: string }[] {
  return getSqlite()
    .prepare(`SELECT id, number, status, started_at as startedAt FROM ops_cycle_counts WHERE warehouse_id = ? ORDER BY id DESC LIMIT 40`)
    .all(warehouseId) as { id: number; number: string; status: string; startedAt: string }[];
}
