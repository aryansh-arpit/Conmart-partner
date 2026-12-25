import { getSqlite, nowIso } from "./db";
import { commissionPaise, pickupAllowed } from "./phase23";

function tableExists(name: string): boolean {
  const row = getSqlite().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) as { name: string } | undefined;
  return Boolean(row);
}

type RuleBits = { proofPickup: number; proofDelivery: number; restrict: number };

function ruleForCity(cityId: number, storeId: number | null): RuleBits | undefined {
  if (!tableExists("auto_dispatch_rules")) return undefined;
  const sqlite = getSqlite();
  const specific = storeId
    ? (sqlite
        .prepare(
          `SELECT proof_pickup as proofPickup, proof_delivery as proofDelivery, restrict_pickup_before_ready as restrict
           FROM auto_dispatch_rules WHERE city_id = ? AND store_id = ?`,
        )
        .get(cityId, storeId) as RuleBits | undefined)
    : undefined;
  if (specific) return specific;
  return sqlite
    .prepare(
      `SELECT proof_pickup as proofPickup, proof_delivery as proofDelivery, restrict_pickup_before_ready as restrict
       FROM auto_dispatch_rules WHERE city_id = ? AND store_id = 0`,
    )
    .get(cityId) as RuleBits | undefined;
}

export function guardOrderPickup(orderId: number, next: string, photo?: string): { ok: true } | { ok: false; error: string } {
  try {
    if (next !== "PICKED_UP") return { ok: true };
    const sqlite = getSqlite();
    const order = sqlite
      .prepare("SELECT city_id as cityId, store_id as storeId, status FROM orders WHERE id = ?")
      .get(orderId) as { cityId: number; storeId: number | null; status: string } | undefined;
    if (!order) return { ok: true };
    const rule = ruleForCity(order.cityId, order.storeId);
    if (!rule || (!rule.proofPickup && !rule.restrict)) return { ok: true };
    let fulfil = "";
    if (tableExists("ops_fulfilments")) {
      const row = sqlite.prepare("SELECT status FROM ops_fulfilments WHERE order_id = ?").get(orderId) as { status: string } | undefined;
      fulfil = row?.status || "";
    }
    return pickupAllowed({
      orderStatus: order.status,
      fulfilStatus: fulfil,
      restrict: Boolean(rule.restrict),
      proofRequired: Boolean(rule.proofPickup),
      hasProof: Boolean(photo && photo.trim()),
      next,
    });
  } catch {
    return { ok: true };
  }
}

export function recordDeliveredSideEffects(orderId: number): void {
  try {
    if (!tableExists("rider_cod_entries") || !tableExists("kaarigar_partners")) return;
    const sqlite = getSqlite();
    const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
    const collectedSql = cols.some((col) => col.name === "cod_collected_paise") ? "COALESCE(cod_collected_paise, total_paise)" : "total_paise";
    const order = sqlite
      .prepare(
        `SELECT id, delivery_rider_id as riderId, payment_method as method, total_paise as total, subtotal_paise as subtotal,
                discount_paise as discount, coupon_code as coupon, status,
                ${collectedSql} as collected
         FROM orders WHERE id = ?`,
      )
      .get(orderId) as
      | { id: number; riderId: number | null; method: string; total: number; subtotal: number; discount: number; coupon: string | null; status: string; collected: number }
      | undefined;
    if (!order || order.status !== "delivered") return;
    const now = nowIso();
    const collected = Number.isFinite(order.collected) ? order.collected : order.total;
    if (order.method === "cod" && order.riderId && collected > 0) {
      sqlite
        .prepare(
          `INSERT OR IGNORE INTO rider_cod_entries (rider_id, order_id, task_id, kind, amount_paise, note, actor, created_at)
           VALUES (?, ?, NULL, 'collected', ?, 'COD on delivery', 'delivery', ?)`,
        )
        .run(order.riderId, order.id, collected, now);
    }
    const code = (order.coupon || "").trim().toUpperCase();
    if (!code || !tableExists("kaarigar_ledger")) return;
    const partner = sqlite
      .prepare("SELECT id, commission_bps as bps, active FROM kaarigar_partners WHERE code = ? COLLATE NOCASE")
      .get(code) as { id: number; bps: number; active: number } | undefined;
    if (!partner || !partner.active) return;
    const amount = commissionPaise(order.subtotal - order.discount, partner.bps);
    if (amount <= 0) return;
    sqlite
      .prepare(
        `INSERT OR IGNORE INTO kaarigar_ledger (partner_id, order_id, kind, amount_paise, note, actor, created_at)
         VALUES (?, ?, 'commission', ?, 'Delivered order', 'delivery', ?)`,
      )
      .run(partner.id, order.id, amount, now);
  } catch (error) {
    console.error("delivery side effects", error instanceof Error ? error.message : "error");
  }
}
