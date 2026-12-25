import { getSqlite, nowIso } from "../db";
import { audit } from "../notify";
import { publicBaseUrl } from "../site-url";
import { fcmSendReady, sendFcmData } from "../fcm";
import { forgetFcmToken } from "../fcm-tokens";
import {
  SLA_RULE_COPY,
  SLA_RULE_KEYS,
  ackPauseMinutes,
  digestCap,
  ensureSlaDefaults,
  resolveSlaRule,
  ruleFromKind,
  slaKind,
  travelBufferMinutes,
  type SlaRuleKey,
} from "./rules";
import { planRecipients } from "./recipients";
import { sampleAlertHtml, sendSlaMail, type SlaMailResult } from "./mailer";

export type LiveOrder = {
  id: number;
  number: string;
  status: string;
  isTest: number;
  cityId: number;
  storeId: number | null;
  warehouseId: number | null;
  cityName: string;
  warehouseName: string;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  packingStartedAt: string | null;
  packedAt: string | null;
  riderId: number | null;
  riderName: string;
  assignedAt: string | null;
  handedOverAt: string | null;
  deliveryStatus: string;
  etaMinutes: number | null;
  handoverStaff: string;
};

export type SlaAlertView = {
  id: number;
  orderId: number;
  orderNumber: string;
  rule: SlaRuleKey;
  kind: string;
  status: string;
  reason: string;
  stage: string;
  openedAt: string;
  lastNotifiedAt: string | null;
  notifyCount: number;
  acknowledgedUntil: string | null;
  acknowledgedBy: number | null;
  resolvedAt: string | null;
  minutesStuck: number;
  city: string;
  warehouse: string;
  responsible: string;
  escalated: boolean;
};

export type SlaTickResult = {
  ran: boolean;
  skippedLock: boolean;
  opened: number;
  resolved: number;
  notified: number;
  dryRun: number;
  mails: SlaMailResult[];
};

type Clock = { now?: Date; holder?: string };

function ms(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : null;
}

function minutesBetween(fromIso: string | null | undefined, now: Date): number {
  const from = ms(fromIso);
  if (from == null) return 0;
  return Math.max(0, Math.floor((now.getTime() - from) / 60000));
}

function laterIso(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

export function loadLiveOrders(): LiveOrder[] {
  return getSqlite()
    .prepare(
      `SELECT o.id, o.number, o.status, COALESCE(o.is_test, 0) as isTest, o.city_id as cityId, o.store_id as storeId,
              COALESCE(o.warehouse_id, ow.id) as warehouseId, c.name as cityName,
              COALESCE(ow.name, w.name, s.name, '') as warehouseName,
              o.created_at as createdAt, o.updated_at as updatedAt,
              (SELECT e.created_at FROM order_events e WHERE e.order_id = o.id AND e.status = 'confirmed' ORDER BY e.id LIMIT 1) as confirmedAt,
              COALESCE(f.created_at, (SELECT e.created_at FROM order_events e WHERE e.order_id = o.id AND e.status = 'packing' ORDER BY e.id LIMIT 1)) as packingStartedAt,
              COALESCE(f.packed_at, (SELECT e.created_at FROM order_events e WHERE e.order_id = o.id AND e.status = 'packed' ORDER BY e.id LIMIT 1)) as packedAt,
              o.delivery_rider_id as riderId, COALESCE(r.name, '') as riderName,
              COALESCE(o.offered_at, o.accepted_at) as assignedAt,
              o.handed_over_at as handedOverAt, COALESCE(o.delivery_status, '') as deliveryStatus,
              o.eta_minutes as etaMinutes, COALESCE(o.handed_over_staff_name, '') as handoverStaff
       FROM orders o
       JOIN cities c ON c.id = o.city_id
       LEFT JOIN stores s ON s.id = o.store_id
       LEFT JOIN ops_warehouses ow ON ow.active = 1 AND (ow.store_id = o.store_id OR ow.id = o.warehouse_id)
       LEFT JOIN warehouses w ON w.id = o.warehouse_id
       LEFT JOIN riders r ON r.id = o.delivery_rider_id
       LEFT JOIN ops_fulfilments f ON f.order_id = o.id
       WHERE o.status NOT IN ('cancelled', 'delivered', 'quote')
         AND COALESCE(o.is_test, 0) = 0`,
    )
    .all() as LiveOrder[];
}

function packingStarted(order: LiveOrder): boolean {
  return order.status === "packing" || order.status === "packed" || Boolean(order.packingStartedAt) || Boolean(order.packedAt);
}

function riderAssigned(order: LiveOrder): boolean {
  return Boolean(order.riderId && order.riderId > 0);
}

function handedOver(order: LiveOrder): boolean {
  if (order.handedOverAt) return true;
  return ["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"].includes(order.deliveryStatus) || ["picked_up", "out_for_delivery", "dispatched", "delivered"].includes(order.status);
}

function dispatched(order: LiveOrder): boolean {
  return handedOver(order) || ["dispatched", "picked_up", "out_for_delivery"].includes(order.status);
}

function etaStart(order: LiveOrder): string {
  return order.confirmedAt || order.createdAt;
}

function etaDeadlineMs(order: LiveOrder): number | null {
  if (order.etaMinutes == null || order.etaMinutes <= 0) return null;
  const start = ms(etaStart(order));
  if (start == null) return null;
  return start + order.etaMinutes * 60000;
}

export function ruleMatches(order: LiveOrder, rule: SlaRuleKey, now: Date): { match: boolean; stuckSince: string | null; stage: string } {
  if (order.isTest) return { match: false, stuckSince: null, stage: order.status };
  if (order.status === "cancelled" || order.status === "delivered" || order.status === "quote" || order.status === "on_hold") {
    return { match: false, stuckSince: null, stage: order.status };
  }
  const resolved = resolveSlaRule(rule, order.cityId, order.warehouseId || 0);
  if (!resolved.enabled) return { match: false, stuckSince: null, stage: order.status };
  const thresholdMs = resolved.thresholdMinutes * 60000;

  if (rule === "not_accepted") {
    if (order.status !== "placed") return { match: false, stuckSince: null, stage: order.status };
    const stuck = minutesBetween(order.createdAt, now) * 60000 >= thresholdMs;
    return { match: stuck, stuckSince: order.createdAt, stage: "Placed" };
  }
  if (rule === "pack_not_started") {
    if (order.status !== "confirmed" || packingStarted(order)) return { match: false, stuckSince: null, stage: order.status };
    const since = order.confirmedAt || order.updatedAt || order.createdAt;
    return { match: minutesBetween(since, now) * 60000 >= thresholdMs, stuckSince: since, stage: "Confirmed" };
  }
  if (rule === "packing_slow") {
    if (order.status !== "packing") return { match: false, stuckSince: null, stage: order.status };
    const since = order.packingStartedAt || order.updatedAt;
    return { match: minutesBetween(since, now) * 60000 >= thresholdMs, stuckSince: since, stage: "Packing" };
  }
  if (rule === "rider_not_assigned") {
    if (order.status !== "packed" || riderAssigned(order)) return { match: false, stuckSince: null, stage: order.status };
    const since = order.packedAt || order.updatedAt;
    return { match: minutesBetween(since, now) * 60000 >= thresholdMs, stuckSince: since, stage: "Packed" };
  }
  if (rule === "pickup_slow") {
    if (!riderAssigned(order) || handedOver(order) || dispatched(order)) return { match: false, stuckSince: null, stage: order.status };
    if (!["packed", "confirmed", "packing", "placed"].includes(order.status) && order.status !== "packed") {
      /* keep evaluating while still in warehouse */
    }
    if (["dispatched", "picked_up", "out_for_delivery"].includes(order.status)) return { match: false, stuckSince: null, stage: order.status };
    const since = laterIso(order.assignedAt, order.packedAt) || order.assignedAt || order.updatedAt;
    return { match: minutesBetween(since, now) * 60000 >= thresholdMs, stuckSince: since, stage: "Assigned" };
  }
  if (rule === "not_dispatched") {
    if (dispatched(order) || handedOver(order)) return { match: false, stuckSince: null, stage: order.status };
    if (!["placed", "confirmed", "packing", "packed"].includes(order.status)) return { match: false, stuckSince: null, stage: order.status };
    const deadline = etaDeadlineMs(order);
    if (deadline == null) return { match: false, stuckSince: null, stage: order.status };
    const triggerAt = deadline - travelBufferMinutes() * 60000;
    const since = order.packedAt || order.confirmedAt || order.createdAt;
    return { match: now.getTime() >= triggerAt, stuckSince: since, stage: order.status === "packed" ? "Packed" : order.status };
  }
  if (rule === "late") {
    if (order.status !== "out_for_delivery") return { match: false, stuckSince: null, stage: order.status };
    const deadline = etaDeadlineMs(order);
    if (deadline == null) return { match: false, stuckSince: null, stage: order.status };
    return { match: now.getTime() > deadline, stuckSince: new Date(deadline).toISOString(), stage: "Out for delivery" };
  }
  return { match: false, stuckSince: null, stage: order.status };
}

function itemsSummary(orderId: number): string {
  const rows = getSqlite()
    .prepare(`SELECT qty, name FROM order_items WHERE order_id = ? ORDER BY id LIMIT 8`)
    .all(orderId) as { qty: number; name: string }[];
  if (!rows.length) return "No items";
  return rows.map((row) => `${row.qty} × ${row.name}`).join(", ");
}

function openOrUpdateAlert(order: LiveOrder, rule: SlaRuleKey, stuckSince: string, stage: string, reason: string, nowIsoValue: string): number {
  const sqlite = getSqlite();
  const kind = slaKind(rule);
  const existing = sqlite.prepare(`SELECT id FROM ops_exceptions WHERE order_id = ? AND kind = ? AND status = 'open'`).get(order.id, kind) as { id: number } | undefined;
  if (existing) {
    sqlite
      .prepare(`UPDATE ops_exceptions SET reason = ?, stage = ?, stuck_since = ?, city_id = ?, warehouse_id = ? WHERE id = ?`)
      .run(reason.slice(0, 300), stage, stuckSince, order.cityId, order.warehouseId, existing.id);
    return existing.id;
  }
  const inserted = sqlite
    .prepare(
      `INSERT INTO ops_exceptions (order_id, kind, status, reason, due_at, created_at, notify_count, city_id, warehouse_id, stage, stuck_since)
       VALUES (?, ?, 'open', ?, ?, ?, 0, ?, ?, ?, ?)`,
    )
    .run(order.id, kind, reason.slice(0, 300), nowIsoValue, nowIsoValue, order.cityId, order.warehouseId, stage, stuckSince);
  return Number(inserted.lastInsertRowid);
}

function resolveAlert(orderId: number, rule: SlaRuleKey, nowIsoValue: string): number {
  const result = getSqlite()
    .prepare(`UPDATE ops_exceptions SET status = 'resolved', resolved_at = ? WHERE order_id = ? AND kind = ? AND status = 'open'`)
    .run(nowIsoValue, orderId, slaKind(rule));
  return result.changes;
}

export function slaAlertsForOrder(orderId: number, now = new Date()): { rule: SlaRuleKey; openedAt: string; minutesStuck: number; notifyCount: number }[] {
  ensureSlaDefaults();
  const rows = getSqlite()
    .prepare(
      `SELECT kind, created_at as openedAt, COALESCE(notify_count, 0) as notifyCount, stuck_since as stuckSince
       FROM ops_exceptions WHERE order_id = ? AND status = 'open' AND kind LIKE 'sla_%' ORDER BY id`,
    )
    .all(orderId) as { kind: string; openedAt: string; notifyCount: number; stuckSince: string | null }[];
  return rows
    .map((row) => {
      const rule = ruleFromKind(row.kind);
      if (!rule) return null;
      return {
        rule,
        openedAt: row.openedAt,
        minutesStuck: minutesBetween(row.stuckSince || row.openedAt, now),
        notifyCount: row.notifyCount,
      };
    })
    .filter((row): row is { rule: SlaRuleKey; openedAt: string; minutesStuck: number; notifyCount: number } => Boolean(row));
}

export function listSlaAlerts(filter?: { warehouseId?: number; riderId?: number; roles?: string[]; storeId?: number | null; now?: Date }): SlaAlertView[] {
  ensureSlaDefaults();
  const now = filter?.now || new Date();
  const rows = getSqlite()
    .prepare(
      `SELECT e.id, e.order_id as orderId, o.number as orderNumber, e.kind, e.status, e.reason,
              COALESCE(e.stage, o.status) as stage, e.created_at as openedAt, e.last_notified_at as lastNotifiedAt,
              COALESCE(e.notify_count, 0) as notifyCount, e.acknowledged_until as acknowledgedUntil,
              e.acknowledged_by as acknowledgedBy, e.resolved_at as resolvedAt, e.stuck_since as stuckSince,
              COALESCE(e.escalated, 0) as escalated, c.name as city, COALESCE(ow.name, w.name, s.name, '') as warehouse,
              o.city_id as cityId, COALESCE(e.warehouse_id, o.warehouse_id, ow.id) as warehouseId,
              o.store_id as storeId, o.delivery_rider_id as riderId
       FROM ops_exceptions e
       JOIN orders o ON o.id = e.order_id
       JOIN cities c ON c.id = o.city_id
       LEFT JOIN stores s ON s.id = o.store_id
       LEFT JOIN ops_warehouses ow ON ow.active = 1 AND (ow.store_id = o.store_id OR ow.id = o.warehouse_id)
       LEFT JOIN warehouses w ON w.id = o.warehouse_id
       WHERE e.status = 'open' AND e.kind LIKE 'sla_%'
       ORDER BY e.created_at, e.id`,
    )
    .all() as Array<{
    id: number;
    orderId: number;
    orderNumber: string;
    kind: string;
    status: string;
    reason: string;
    stage: string;
    openedAt: string;
    lastNotifiedAt: string | null;
    notifyCount: number;
    acknowledgedUntil: string | null;
    acknowledgedBy: number | null;
    resolvedAt: string | null;
    stuckSince: string | null;
    escalated: number;
    city: string;
    warehouse: string;
    cityId: number;
    warehouseId: number | null;
    storeId: number | null;
    riderId: number | null;
  }>;

  return rows
    .map((row) => {
      const rule = ruleFromKind(row.kind);
      if (!rule) return null;
      const config = resolveSlaRule(rule, row.cityId, row.warehouseId || 0);
      if (filter?.warehouseId && row.warehouseId !== filter.warehouseId) return null;
      if (filter?.storeId && row.storeId !== filter.storeId) return null;
      if (filter?.riderId && row.riderId !== filter.riderId) return null;
      if (filter?.roles?.length && !config.responsibleRoles.some((role) => filter.roles!.includes(role))) return null;
      return {
        id: row.id,
        orderId: row.orderId,
        orderNumber: row.orderNumber,
        rule,
        kind: row.kind,
        status: row.status,
        reason: row.reason,
        stage: row.stage,
        openedAt: row.openedAt,
        lastNotifiedAt: row.lastNotifiedAt,
        notifyCount: row.notifyCount,
        acknowledgedUntil: row.acknowledgedUntil,
        acknowledgedBy: row.acknowledgedBy,
        resolvedAt: row.resolvedAt,
        minutesStuck: minutesBetween(row.stuckSince || row.openedAt, now),
        city: row.city,
        warehouse: row.warehouse,
        responsible: config.responsibleRoles.join(", "),
        escalated: row.escalated === 1,
      } satisfies SlaAlertView;
    })
    .filter((row): row is SlaAlertView => Boolean(row));
}

export function slaOpenCount(): number {
  ensureSlaDefaults();
  return (getSqlite().prepare(`SELECT COUNT(*) as n FROM ops_exceptions WHERE status = 'open' AND kind LIKE 'sla_%'`).get() as { n: number }).n;
}

export function acknowledgeSlaAlert(id: number, staffId: number, minutes?: number): { ok: true; acknowledgedUntil: string } | { ok: false; error: string; code: string } {
  const sqlite = getSqlite();
  const row = sqlite.prepare(`SELECT id, status, kind FROM ops_exceptions WHERE id = ?`).get(id) as { id: number; status: string; kind: string } | undefined;
  if (!row || !ruleFromKind(row.kind)) return { ok: false, error: "Alert not found.", code: "not_found" };
  if (row.status !== "open") return { ok: false, error: "That alert is already closed.", code: "ALERT_CLOSED" };
  const pause = minutes && minutes > 0 ? minutes : ackPauseMinutes();
  const until = new Date(Date.now() + pause * 60000).toISOString();
  sqlite.prepare(`UPDATE ops_exceptions SET acknowledged_until = ?, acknowledged_by = ? WHERE id = ?`).run(until, staffId, id);
  audit(staffId, "sla.ack", "sla_alert", String(id), `pause ${pause} min`);
  return { ok: true, acknowledgedUntil: until };
}

export function resolveSlaAlert(id: number, staffId: number | null): { ok: true } | { ok: false; error: string; code: string } {
  const sqlite = getSqlite();
  const row = sqlite.prepare(`SELECT id, status, kind FROM ops_exceptions WHERE id = ?`).get(id) as { id: number; status: string; kind: string } | undefined;
  if (!row || !ruleFromKind(row.kind)) return { ok: false, error: "Alert not found.", code: "not_found" };
  if (row.status !== "open") return { ok: false, error: "That alert is already closed.", code: "ALERT_CLOSED" };
  sqlite.prepare(`UPDATE ops_exceptions SET status = 'resolved', resolved_at = ? WHERE id = ?`).run(nowIso(), id);
  audit(staffId, "sla.resolve", "sla_alert", String(id), "manual resolve");
  return { ok: true };
}

function dueForNotify(row: { lastNotifiedAt: string | null; acknowledgedUntil: string | null; repeatIntervalMinutes: number }, now: Date): boolean {
  if (row.acknowledgedUntil && row.acknowledgedUntil > now.toISOString()) return false;
  if (!row.lastNotifiedAt) return true;
  const last = ms(row.lastNotifiedAt);
  if (last == null) return true;
  return now.getTime() - last >= row.repeatIntervalMinutes * 60000;
}

async function pushSla(alert: SlaAlertView, order: LiveOrder): Promise<void> {
  if (!fcmSendReady()) return;
  const sqlite = getSqlite();
  const tokens: { token: string }[] = [];
  if (alert.responsible.includes("rider") && order.riderId) {
    tokens.push(
      ...(sqlite.prepare(`SELECT token FROM fcm_push_tokens WHERE app = 'rider' AND rider_id = ?`).all(order.riderId) as { token: string }[]),
    );
  }
  tokens.push(...(sqlite.prepare(`SELECT token FROM fcm_push_tokens WHERE app = 'admin'`).all() as { token: string }[]));
  const data = {
    schemaVersion: "2",
    type: "sla_alert",
    alertId: String(alert.id),
    orderId: String(order.id),
    orderNumber: order.number,
    rule: alert.rule,
    title: `[Conmart ALERT] ${order.number}`,
    body: alert.reason,
  };
  for (const device of tokens) {
    const result = await sendFcmData({ token: device.token, data, ttlSec: 300 });
    if (result.unregistered) forgetFcmToken(device.token);
  }
}

function mailBodies(alert: SlaAlertView, order: LiveOrder, to: string[] = [], cc: string[] = []): { subject: string; text: string; html: string } {
  const copy = SLA_RULE_COPY[alert.rule];
  const stuck = copy.stuckLabel(alert.stage, alert.minutesStuck);
  const subject = `[Conmart ALERT] ${order.number} — ${copy.title.toLowerCase()} (${stuck})`;
  const adminUrl = `${publicBaseUrl()}/admin/orders/${order.id}`;
  const items = itemsSummary(order.id);
  const text = [
    copy.mailLine(order.number),
    `To: ${to.join(", ") || "—"}`,
    `CC: ${cc.join(", ") || "—"}`,
    `Order: ${order.number}`,
    `City / warehouse: ${order.cityName} / ${order.warehouseName || "—"}`,
    `Stage: ${alert.stage}`,
    `Time stuck: ${alert.minutesStuck} min`,
    `Items: ${items}`,
    `Rider: ${order.riderName || "—"}`,
    `Staff: ${order.handoverStaff || "—"}`,
    `Responsible: ${alert.responsible}`,
    `Notify count: ${alert.notifyCount + 1}`,
    alert.notifyCount + 1 >= 3 ? "Escalated to HO." : "",
    `Admin: ${adminUrl}`,
    "Internal staff alert. Not sent to the customer.",
  ]
    .filter(Boolean)
    .join("\n");
  const html = sampleAlertHtml({
    orderNumber: order.number,
    city: order.cityName,
    warehouse: order.warehouseName || "—",
    stage: alert.stage,
    minutesStuck: alert.minutesStuck,
    items,
    rider: order.riderName,
    staff: order.handoverStaff,
    adminUrl,
    responsible: alert.responsible,
    line: copy.mailLine(order.number),
    to: to.join(", "),
    cc: cc.join(", "),
    subject,
  });
  return { subject, text, html };
}

export function acquireSlaLock(holder: string, now = new Date(), leaseMs = 90_000): boolean {
  ensureSlaDefaults();
  const until = new Date(now.getTime() + leaseMs).toISOString();
  const result = getSqlite()
    .prepare(`UPDATE sla_scheduler_lock SET holder = ?, locked_until = ? WHERE id = 1 AND (locked_until = '' OR locked_until <= ? OR holder = ?)`)
    .run(holder, until, now.toISOString(), holder);
  return result.changes === 1;
}

export function releaseSlaLock(holder: string, now = new Date()): void {
  void now;
  getSqlite()
    .prepare(`UPDATE sla_scheduler_lock SET holder = '', locked_until = '' WHERE id = 1 AND holder = ?`)
    .run(holder);
}

export async function runSlaTick(clock: Clock = {}): Promise<SlaTickResult> {
  ensureSlaDefaults();
  const now = clock.now || new Date();
  const nowValue = now.toISOString();
  const holder = clock.holder || `pid-${process.pid}`;
  if (!acquireSlaLock(holder, new Date())) {
    return { ran: false, skippedLock: true, opened: 0, resolved: 0, notified: 0, dryRun: 0, mails: [] };
  }
  let opened = 0;
  let resolved = 0;
  const due: { alert: SlaAlertView; order: LiveOrder }[] = [];
  try {
    const orders = loadLiveOrders();
    const liveIds = new Set(orders.map((order) => order.id));
    for (const order of orders) {
      for (const rule of SLA_RULE_KEYS) {
        const hit = ruleMatches(order, rule, now);
        if (hit.match && hit.stuckSince) {
          const copy = SLA_RULE_COPY[rule];
          const before = getSqlite()
            .prepare(`SELECT id FROM ops_exceptions WHERE order_id = ? AND kind = ? AND status = 'open'`)
            .get(order.id, slaKind(rule)) as { id: number } | undefined;
          openOrUpdateAlert(order, rule, hit.stuckSince, hit.stage, copy.mailLine(order.number), nowValue);
          if (!before) opened += 1;
        } else {
          resolved += resolveAlert(order.id, rule, nowValue);
        }
      }
    }
    const stale = getSqlite()
      .prepare(
        `SELECT e.id, e.order_id as orderId FROM ops_exceptions e
         JOIN orders o ON o.id = e.order_id
         WHERE e.status = 'open' AND e.kind LIKE 'sla_%'
           AND (o.status IN ('cancelled', 'delivered') OR COALESCE(o.is_test, 0) = 1)`,
      )
      .all() as { id: number; orderId: number }[];
    for (const row of stale) {
      getSqlite().prepare(`UPDATE ops_exceptions SET status = 'resolved', resolved_at = ? WHERE id = ?`).run(nowValue, row.id);
      resolved += 1;
    }
    void liveIds;

    const alerts = listSlaAlerts({ now });
    const orderById = new Map(orders.map((order) => [order.id, order]));
    for (const alert of alerts) {
      const order = orderById.get(alert.orderId);
      if (!order) continue;
      const config = resolveSlaRule(alert.rule, order.cityId, order.warehouseId || 0);
      if (
        dueForNotify(
          { lastNotifiedAt: alert.lastNotifiedAt, acknowledgedUntil: alert.acknowledgedUntil, repeatIntervalMinutes: config.repeatIntervalMinutes },
          now,
        )
      ) {
        due.push({ alert, order });
      }
    }

    const mails: SlaMailResult[] = [];
    if (due.length > digestCap()) {
      const to = new Set<string>();
      const cc = new Set<string>();
      const lines: string[] = [];
      for (const item of due) {
        const config = resolveSlaRule(item.alert.rule, item.order.cityId, item.order.warehouseId || 0);
        const escalate = item.alert.notifyCount + 1 >= config.escalateAfterRepeats;
        const plan = planRecipients({ roles: config.responsibleRoles, storeId: item.order.storeId, escalate });
        for (const email of plan.to) to.add(email);
        for (const email of plan.cc) cc.add(email);
        lines.push(`${item.order.number}: ${item.alert.reason} (${item.alert.minutesStuck} min)`);
      }
      const subject = `[Conmart ALERT] ${due.length} live orders need attention`;
      const text = `${lines.join("\n")}\n\nInternal staff digest. Not sent to customers.`;
      const html = `<p>${due.length} live orders need attention.</p><ul>${lines.map((line) => `<li>${line}</li>`).join("")}</ul>`;
      mails.push(await sendSlaMail({ to: [...to], cc: [...cc], subject, text, html }));
    } else {
      for (const item of due) {
        const config = resolveSlaRule(item.alert.rule, item.order.cityId, item.order.warehouseId || 0);
        const escalate = item.alert.notifyCount + 1 >= config.escalateAfterRepeats;
        const plan = planRecipients({ roles: config.responsibleRoles, storeId: item.order.storeId, escalate });
        const bodies = mailBodies(item.alert, item.order, plan.to, plan.cc);
        mails.push(await sendSlaMail({ to: plan.to, cc: plan.cc, ...bodies }));
      }
    }

    for (const item of due) {
      const config = resolveSlaRule(item.alert.rule, item.order.cityId, item.order.warehouseId || 0);
      const nextCount = item.alert.notifyCount + 1;
      const escalated = nextCount >= config.escalateAfterRepeats ? 1 : 0;
      getSqlite()
        .prepare(`UPDATE ops_exceptions SET last_notified_at = ?, notify_count = ?, escalated = CASE WHEN ? = 1 THEN 1 ELSE escalated END WHERE id = ?`)
        .run(nowValue, nextCount, escalated, item.alert.id);
      await pushSla(item.alert, item.order);
    }

    return {
      ran: true,
      skippedLock: false,
      opened,
      resolved,
      notified: due.length,
      dryRun: mails.filter((mail) => mail.mode !== "sent").length,
      mails,
    };
  } finally {
    releaseSlaLock(holder, new Date());
  }
}

export function renderSampleEmailHtml(orderId?: number): string {
  const alerts = listSlaAlerts();
  const alert =
    (orderId ? alerts.find((row) => row.orderId === orderId) : alerts.find((row) => row.rule === "not_dispatched") || alerts[0]) || null;
  if (!alert) {
    return sampleAlertHtml({
      orderNumber: "CM10012",
      city: "Lucknow",
      warehouse: "Gomti Nagar",
      stage: "Packed",
      minutesStuck: 32,
      items: "2 × UltraTech Cement",
      rider: "—",
      staff: "—",
      adminUrl: `${publicBaseUrl()}/admin/orders/0`,
      responsible: "dispatcher, warehouse",
      line: "Order CM10012 is not being dispatched from the warehouse",
    });
  }
  const order = loadLiveOrders().find((row) => row.id === alert.orderId);
  if (!order) {
    return sampleAlertHtml({
      orderNumber: alert.orderNumber,
      city: alert.city,
      warehouse: alert.warehouse,
      stage: alert.stage,
      minutesStuck: alert.minutesStuck,
      items: itemsSummary(alert.orderId),
      rider: "",
      staff: "",
      adminUrl: `${publicBaseUrl()}/admin/orders/${alert.orderId}`,
      responsible: alert.responsible,
      line: alert.reason,
    });
  }
  return mailBodies(alert, order).html;
}
