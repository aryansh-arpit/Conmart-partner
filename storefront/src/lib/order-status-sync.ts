import { randomInt } from "node:crypto";
import { getSqlite, nowIso } from "./db";
import { scheduleOrderStatusPush } from "./push";
import { recordDeliveredSideEffects } from "./phase23-hooks";

/**
 * Rider ACCEPTED moves commerce status to `dispatched`.
 * The admin Dispatched filter lists `dispatched` and `picked_up`, so a rider
 * who has accepted (CM10007) shows there. Keeping `confirmed` left that filter empty.
 */
export const ACCEPTED_COMMERCE_STATUS = "dispatched" as const;

export const COMMERCE_RANK: Record<string, number> = {
  quote: 0,
  placed: 1,
  confirmed: 2,
  packing: 3,
  packed: 4,
  dispatched: 5,
  picked_up: 6,
  out_for_delivery: 7,
  delivered: 8,
  cancelled: 100,
};

export const DELIVERY_RANK: Record<string, number> = {
  "": 0,
  ASSIGNED: 1,
  ACCEPTED: 2,
  AT_WAREHOUSE: 3,
  PICKED_UP: 4,
  OUT_FOR_DELIVERY: 5,
  DELIVERED: 6,
  FAILED: 50,
  CANCELLED: 100,
};

/** Delivery status → commerce status. Empty string means leave commerce unchanged. */
export const DELIVERY_TO_COMMERCE: Record<string, string> = {
  ASSIGNED: "confirmed",
  ACCEPTED: ACCEPTED_COMMERCE_STATUS,
  AT_WAREHOUSE: ACCEPTED_COMMERCE_STATUS,
  PICKED_UP: "picked_up",
  OUT_FOR_DELIVERY: "out_for_delivery",
  DELIVERED: "delivered",
  FAILED: "",
  CANCELLED: "cancelled",
};

/** Commerce status → delivery status. Empty string means leave delivery unchanged. */
export const COMMERCE_TO_DELIVERY: Record<string, string> = {
  quote: "",
  placed: "",
  confirmed: "",
  packing: "AT_WAREHOUSE",
  packed: "AT_WAREHOUSE",
  dispatched: "ACCEPTED",
  picked_up: "PICKED_UP",
  out_for_delivery: "OUT_FOR_DELIVERY",
  delivered: "DELIVERED",
  cancelled: "CANCELLED",
};

export const OPEN_COMMERCE_STATUSES = [
  "placed",
  "confirmed",
  "packing",
  "packed",
  "dispatched",
  "picked_up",
  "out_for_delivery",
] as const;

export const ACTIVE_DELIVERY_SQL =
  "('ASSIGNED','ACCEPTED','AT_WAREHOUSE','PICKED_UP','OUT_FOR_DELIVERY')";

export type SyncSource = "delivery" | "commerce" | "repair";

export type SyncResult = {
  orderId: number;
  previousStatus: string;
  previousDelivery: string;
  status: string;
  deliveryStatus: string;
  changed: boolean;
  skipped?: string;
};

type OrderSyncRow = {
  id: number;
  status: string;
  deliveryStatus: string;
  riderId: number | null;
  paymentMethod: string;
  paymentStatus: string;
  podOtp: string;
  deliveredAt: string | null;
};

function commerceRank(status: string): number {
  return COMMERCE_RANK[status.trim().toLowerCase()] ?? -1;
}

function deliveryRank(status: string): number {
  const key = status.trim().toUpperCase();
  if (!key) return 0;
  return DELIVERY_RANK[key] ?? -1;
}

export function commerceTargetForDelivery(deliveryStatus: string): string {
  return DELIVERY_TO_COMMERCE[deliveryStatus.trim().toUpperCase()] || "";
}

export function deliveryTargetForCommerce(status: string, hasRider: boolean): string {
  const key = status.trim().toLowerCase();
  if (key === "out_for_delivery" && !hasRider) return "";
  if ((key === "packing" || key === "packed" || key === "dispatched" || key === "picked_up") && !hasRider) return "";
  return COMMERCE_TO_DELIVERY[key] || "";
}

export function statusesDisagree(status: string, deliveryStatus: string): boolean {
  const commerce = status.trim().toLowerCase();
  const delivery = deliveryStatus.trim().toUpperCase();
  if (commerce === "cancelled") return delivery !== "CANCELLED" && delivery !== "";
  if (commerce === "delivered") return delivery !== "DELIVERED";
  if (delivery === "DELIVERED") return commerce !== "delivered";
  if (delivery === "CANCELLED") return commerce !== "cancelled";
  if (delivery === "FAILED") return commerce === "delivered" || commerce === "cancelled";
  const expectedCommerce = commerceTargetForDelivery(delivery);
  if (expectedCommerce && commerceRank(commerce) < commerceRank(expectedCommerce)) return true;
  const expectedDelivery = deliveryTargetForCommerce(commerce, true);
  if (expectedDelivery && delivery && deliveryRank(delivery) < deliveryRank(expectedDelivery) && delivery !== "FAILED") return true;
  return false;
}

function readOrder(orderId: number): OrderSyncRow | undefined {
  return getSqlite()
    .prepare(
      `SELECT id, status, COALESCE(delivery_status, '') as deliveryStatus, delivery_rider_id as riderId,
              payment_method as paymentMethod, payment_status as paymentStatus, COALESCE(pod_otp, '') as podOtp,
              delivered_at as deliveredAt
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as OrderSyncRow | undefined;
}

function hasRider(row: OrderSyncRow): boolean {
  return Boolean(row.riderId && row.riderId > 0);
}

function addCommerceEvent(orderId: number, status: string, note: string, actor: string, stamp: string) {
  getSqlite()
    .prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(orderId, status, note.slice(0, 300), actor.slice(0, 120), stamp);
}

function addDeliveryEvent(orderId: number, status: string, note: string, actor: string, riderId: number | null, stamp: string) {
  getSqlite()
    .prepare("INSERT INTO delivery_events (order_id, rider_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(orderId, riderId, status, note.slice(0, 300), actor.slice(0, 120), stamp);
}

function writeAudit(staffId: number | null | undefined, orderId: number, detail: string, stamp: string) {
  getSqlite()
    .prepare("INSERT INTO audit_log (staff_id, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(staffId ?? null, "order.status_sync", "order", String(orderId), detail.slice(0, 500), stamp);
}

function ensurePodOtp(orderId: number, current: string): string {
  const { revealPodOtp, issuePodOtp } = require("./pod-security") as typeof import("./pod-security");
  const existing = revealPodOtp(orderId);
  if (existing) return existing;
  if (current && current.length > 4) return current;
  const otp = String(randomInt(1000, 10000));
  issuePodOtp(orderId, otp);
  return otp;
}

function applyCommerce(
  row: OrderSyncRow,
  next: string,
  actor: string,
  note: string,
  stamp: string,
  writeEvent: boolean,
): boolean {
  if (!next || next === row.status) return false;
  if (row.status === "cancelled" || row.status === "delivered") return false;
  if (commerceRank(next) < commerceRank(row.status) && next !== "cancelled") return false;
  const sqlite = getSqlite();
  const payment = next === "delivered" && row.paymentMethod === "cod" && row.paymentStatus !== "paid" ? "collected" : row.paymentStatus;
  const deliveredAt = next === "delivered" ? stamp : row.deliveredAt;
  sqlite
    .prepare(
      `UPDATE orders SET status = ?, payment_status = ?, delivered_at = COALESCE(?, delivered_at), updated_at = ?
       WHERE id = ? AND status = ?`,
    )
    .run(next, payment, deliveredAt, stamp, row.id, row.status);
  if (writeEvent) addCommerceEvent(row.id, next, note, actor, stamp);
  if (next === "delivered") recordDeliveredSideEffects(row.id);
  scheduleOrderStatusPush(row.id, next);
  row.status = next;
  row.paymentStatus = payment;
  row.deliveredAt = deliveredAt;
  return true;
}

function applyDelivery(
  row: OrderSyncRow,
  next: string,
  actor: string,
  note: string,
  stamp: string,
  writeEvent: boolean,
): boolean {
  const target = next.trim().toUpperCase();
  if (!target || target === row.deliveryStatus) return false;
  if (row.deliveryStatus === "DELIVERED" || row.deliveryStatus === "CANCELLED") return false;
  if (target !== "CANCELLED" && target !== "FAILED" && deliveryRank(target) < deliveryRank(row.deliveryStatus) && row.deliveryStatus !== "FAILED") {
    return false;
  }
  if (target === "OUT_FOR_DELIVERY") ensurePodOtp(row.id, row.podOtp);
  getSqlite()
    .prepare("UPDATE orders SET delivery_status = ?, updated_at = ? WHERE id = ?")
    .run(target, stamp, row.id);
  if (writeEvent) addDeliveryEvent(row.id, target, note, actor, row.riderId, stamp);
  row.deliveryStatus = target;
  return true;
}

/**
 * After a delivery_status write, bring orders.status forward. Never regresses.
 * ASSIGNED only lifts placed/quote up to confirmed.
 */
export function syncFromDelivery(
  orderId: number,
  input: { actor: string; staffId?: number | null; note?: string; source?: SyncSource } = { actor: "system" },
): SyncResult {
  const row = readOrder(orderId);
  if (!row) {
    return { orderId, previousStatus: "", previousDelivery: "", status: "", deliveryStatus: "", changed: false, skipped: "missing" };
  }
  const previousStatus = row.status;
  const previousDelivery = row.deliveryStatus;
  const stamp = nowIso();
  const actor = input.actor || "system";
  const note = input.note || `Synced from delivery ${row.deliveryStatus || "(none)"}`;
  let changed = false;

  if (row.status === "cancelled" && row.deliveryStatus !== "CANCELLED") {
    changed = applyDelivery(row, "CANCELLED", actor, note, stamp, true) || changed;
  } else if (row.deliveryStatus === "CANCELLED" && row.status !== "cancelled") {
    changed = applyCommerce(row, "cancelled", actor, note, stamp, true) || changed;
  } else {
    const target = commerceTargetForDelivery(row.deliveryStatus);
    if (row.deliveryStatus === "ASSIGNED") {
      /* Assignment alone does not move commerce status. ACCEPTED is the first rider hop that does. */
    } else if (target) {
      changed = applyCommerce(row, target, actor, note, stamp, true) || changed;
    }
  }

  if (changed) writeAudit(input.staffId, orderId, `${previousStatus}/${previousDelivery} -> ${row.status}/${row.deliveryStatus} (${input.source || "delivery"})`, stamp);
  try {
    const { maybeEvaluateLateFee } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
    maybeEvaluateLateFee(orderId);
  } catch {
    /* late fee waiver must not block status sync */
  }
  return {
    orderId,
    previousStatus,
    previousDelivery,
    status: row.status,
    deliveryStatus: row.deliveryStatus,
    changed,
  };
}

/**
 * After an orders.status write, bring delivery_status forward. Never regresses.
 * Admin delivered closes delivery as DELIVERED. Admin cancelled sets CANCELLED.
 * Admin out_for_delivery with a rider sets OUT_FOR_DELIVERY.
 */
export function syncFromCommerce(
  orderId: number,
  input: {
    actor: string;
    staffId?: number | null;
    note?: string;
    source?: SyncSource;
    allowOwnVehicle?: boolean;
  } = { actor: "system" },
): SyncResult {
  const row = readOrder(orderId);
  if (!row) {
    return { orderId, previousStatus: "", previousDelivery: "", status: "", deliveryStatus: "", changed: false, skipped: "missing" };
  }
  const previousStatus = row.status;
  const previousDelivery = row.deliveryStatus;
  const stamp = nowIso();
  const actor = input.actor || "system";
  const note = input.note || `Synced from status ${row.status}`;
  let changed = false;
  const rider = hasRider(row);

  if (row.status === "cancelled") {
    if (row.deliveryStatus !== "CANCELLED") {
      changed = applyDelivery(row, "CANCELLED", actor, note, stamp, true) || changed;
    }
  } else if (row.status === "delivered") {
    if (row.deliveryStatus !== "DELIVERED") {
      changed = applyDelivery(row, "DELIVERED", actor, note, stamp, true) || changed;
    }
    if (!row.deliveredAt) {
      getSqlite().prepare("UPDATE orders SET delivered_at = COALESCE(delivered_at, ?), payment_status = CASE WHEN payment_method = 'cod' AND payment_status NOT IN ('paid', 'collected') THEN 'collected' ELSE payment_status END, updated_at = ? WHERE id = ?").run(stamp, stamp, orderId);
      row.deliveredAt = stamp;
      changed = true;
    }
    recordDeliveredSideEffects(orderId);
  } else {
    const target = deliveryTargetForCommerce(row.status, rider || Boolean(input.allowOwnVehicle));
    if (row.status === "out_for_delivery" && !rider && !input.allowOwnVehicle) {
      /* RIDER_REQUIRED is enforced by the caller; do not invent a delivery hop. */
    } else if (target) {
      changed = applyDelivery(row, target, actor, note, stamp, true) || changed;
    }
  }

  if (changed) writeAudit(input.staffId, orderId, `${previousStatus}/${previousDelivery} -> ${row.status}/${row.deliveryStatus} (${input.source || "commerce"})`, stamp);
  try {
    const { maybeEvaluateLateFee } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
    maybeEvaluateLateFee(orderId);
  } catch {
    /* late fee waiver must not block status sync */
  }
  return {
    orderId,
    previousStatus,
    previousDelivery,
    status: row.status,
    deliveryStatus: row.deliveryStatus,
    changed,
  };
}

/** Reconcile both directions, preferring the further-ahead terminal state. */
export function syncOrderStatuses(
  orderId: number,
  input: { actor: string; staffId?: number | null; note?: string; source?: SyncSource; allowOwnVehicle?: boolean } = { actor: "system" },
): SyncResult {
  const row = readOrder(orderId);
  if (!row) {
    return { orderId, previousStatus: "", previousDelivery: "", status: "", deliveryStatus: "", changed: false, skipped: "missing" };
  }
  if (row.status === "delivered" || row.deliveryStatus === "DELIVERED") {
    if (row.status !== "delivered" && row.deliveryStatus === "DELIVERED") return syncFromDelivery(orderId, input);
    return syncFromCommerce(orderId, input);
  }
  if (row.status === "cancelled" || row.deliveryStatus === "CANCELLED") {
    if (row.status !== "cancelled" && row.deliveryStatus === "CANCELLED") return syncFromDelivery(orderId, input);
    return syncFromCommerce(orderId, input);
  }
  const fromDelivery = commerceTargetForDelivery(row.deliveryStatus);
  const deliveryAhead = fromDelivery && commerceRank(fromDelivery) > commerceRank(row.status);
  if (deliveryAhead) {
    const first = syncFromDelivery(orderId, input);
    const second = syncFromCommerce(orderId, input);
    return { ...second, previousStatus: first.previousStatus, previousDelivery: first.previousDelivery, changed: first.changed || second.changed };
  }
  const first = syncFromCommerce(orderId, input);
  const second = syncFromDelivery(orderId, input);
  return { ...second, previousStatus: first.previousStatus, previousDelivery: first.previousDelivery, changed: first.changed || second.changed };
}

export type RepairPlanRow = {
  orderId: number;
  number: string;
  status: string;
  deliveryStatus: string;
  riderId: number | null;
  action: "fix" | "review";
  nextStatus: string;
  nextDelivery: string;
  reason: string;
};

export function planStatusRepair(): RepairPlanRow[] {
  const rows = getSqlite()
    .prepare(
      `SELECT id, number, status, COALESCE(delivery_status, '') as deliveryStatus, delivery_rider_id as riderId
       FROM orders ORDER BY id`,
    )
    .all() as { id: number; number: string; status: string; deliveryStatus: string; riderId: number | null }[];
  const plan: RepairPlanRow[] = [];
  for (const row of rows) {
    if (!statusesDisagree(row.status, row.deliveryStatus) && !(row.status === "delivered" && !row.deliveryStatus)) continue;
    if (row.status === "delivered" && row.deliveryStatus === "FAILED") {
      plan.push({
        orderId: row.id,
        number: row.number,
        status: row.status,
        deliveryStatus: row.deliveryStatus,
        riderId: row.riderId,
        action: "review",
        nextStatus: row.status,
        nextDelivery: row.deliveryStatus,
        reason: "delivered + FAILED needs a human decision; not auto-fixed.",
      });
      continue;
    }
    let nextStatus = row.status;
    let nextDelivery = row.deliveryStatus;
    let reason = "";
    if (row.status === "delivered" && row.deliveryStatus !== "DELIVERED") {
      nextDelivery = "DELIVERED";
      reason = "Commerce is delivered; close delivery_status as DELIVERED.";
    } else if (row.deliveryStatus === "DELIVERED" && row.status !== "delivered" && row.status !== "cancelled") {
      nextStatus = "delivered";
      reason = "Delivery is DELIVERED; move commerce status to delivered.";
    } else if (row.status === "cancelled" && row.deliveryStatus !== "CANCELLED") {
      nextDelivery = "CANCELLED";
      reason = "Commerce is cancelled; close delivery_status as CANCELLED and free the rider.";
    } else if (row.deliveryStatus === "CANCELLED" && row.status !== "cancelled") {
      nextStatus = "cancelled";
      reason = "Delivery is CANCELLED; move commerce status to cancelled.";
    } else {
      const target = commerceTargetForDelivery(row.deliveryStatus);
      if (target && commerceRank(target) > commerceRank(row.status) && row.status !== "cancelled" && row.status !== "delivered") {
        nextStatus = target;
        reason = `Delivery ${row.deliveryStatus} maps to commerce ${target}.`;
      } else {
        const reverse = deliveryTargetForCommerce(row.status, Boolean(row.riderId && row.riderId > 0));
        if (reverse && deliveryRank(reverse) > deliveryRank(row.deliveryStatus) && row.deliveryStatus !== "FAILED") {
          nextDelivery = reverse;
          reason = `Commerce ${row.status} maps to delivery ${reverse}.`;
        }
      }
    }
    if (nextStatus === row.status && nextDelivery === row.deliveryStatus) continue;
    plan.push({
      orderId: row.id,
      number: row.number,
      status: row.status,
      deliveryStatus: row.deliveryStatus,
      riderId: row.riderId,
      action: "fix",
      nextStatus,
      nextDelivery,
      reason,
    });
  }
  return plan;
}

export function formatRepairPlan(plan: RepairPlanRow[], apply: boolean): string {
  const lines = [
    apply ? "APPLY repair-status-sync" : "DRY-RUN repair-status-sync (no writes)",
    `Mismatched orders: ${plan.length}`,
  ];
  if (!plan.length) {
    lines.push("No orders have disagreeing status and delivery_status.");
    return lines.join("\n");
  }
  for (const row of plan) {
    lines.push(
      [
        `${row.number} (#${row.orderId})`,
        `status=${row.status}`,
        `delivery_status=${row.deliveryStatus || "(empty)"}`,
        `rider=${row.riderId ?? "none"}`,
        `action=${row.action}`,
        row.action === "fix" ? `would set status=${row.nextStatus} delivery_status=${row.nextDelivery || "(empty)"}` : "no automatic change",
        row.reason,
      ].join(" | "),
    );
  }
  return lines.join("\n");
}

export function applyStatusRepair(plan: RepairPlanRow[], actor = "repair-status-sync"): { applied: number; reviewed: number } {
  let applied = 0;
  let reviewed = 0;
  const stamp = nowIso();
  for (const row of plan) {
    if (row.action === "review") {
      reviewed += 1;
      writeAudit(null, row.orderId, `repair skipped ${row.number}: ${row.reason}`, stamp);
      continue;
    }
    const sqlite = getSqlite();
    sqlite.transaction(() => {
      if (row.nextStatus !== row.status) {
        sqlite
          .prepare(
            `UPDATE orders SET status = ?, payment_status = CASE WHEN ? = 'delivered' AND payment_method = 'cod' AND payment_status NOT IN ('paid', 'collected') THEN 'collected' ELSE payment_status END,
             delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, ?) ELSE delivered_at END, updated_at = ? WHERE id = ?`,
          )
          .run(row.nextStatus, row.nextStatus, row.nextStatus, stamp, stamp, row.orderId);
        addCommerceEvent(row.orderId, row.nextStatus, `Repair: ${row.reason}`, actor, stamp);
      }
      if (row.nextDelivery !== row.deliveryStatus) {
        sqlite.prepare("UPDATE orders SET delivery_status = ?, updated_at = ? WHERE id = ?").run(row.nextDelivery, stamp, row.orderId);
        addDeliveryEvent(row.orderId, row.nextDelivery, `Repair: ${row.reason}`, actor, row.riderId, stamp);
      }
      writeAudit(null, row.orderId, `repair ${row.status}/${row.deliveryStatus || "(empty)"} -> ${row.nextStatus}/${row.nextDelivery || "(empty)"}: ${row.reason}`, stamp);
    }).immediate();
    applied += 1;
  }
  return { applied, reviewed };
}
