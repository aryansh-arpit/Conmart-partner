import { randomInt, timingSafeEqual } from "node:crypto";
import { otpDevMode } from "./auth";
import { getSqlite, nowIso } from "./db";
import { fillOrderDrop } from "./drop-point";
import { assignFailure, type AssignFailure } from "./assign-errors";
import { riderRequiredBlock, riderRequiredMessage } from "./rider-required";
import { canCarry, haversineKm, isVehicle, nearestFreeRider, orderCementBags, pickupCoords, requiredVehicleForLoad, saveOrderPlan } from "./fleet";
import { rankAutoAssign } from "./phase23";
import { cityEtaProfile, travelMinutes } from "./travel-eta";
import { storeMedia } from "./media";
import { isPodPhotoError, podPhotoMessage, preparePodPhoto } from "./pod-photo";
import { scheduleRiderAssignmentPush } from "./push";
import { currentRiderAttempt, scheduleRiderHooterStart, scheduleRiderHooterStop, scheduleStaffHooterStopIfAssigned } from "./fcm-hooter";
import { loadRider } from "./rider-auth";
import { guardOrderPickup } from "./phase23-hooks";
import { loadOrderCard } from "./order-display";
import { facingStatusForOrderId } from "./order-tracking";
import { ACTIVE_DELIVERY_SQL, syncFromDelivery } from "./order-status-sync";
import { assignmentPoint } from "./gps";
import { intSetting } from "./settings";

export const DELIVERY_FLOW = ["ASSIGNED", "ACCEPTED", "AT_WAREHOUSE", "PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"] as const;
export type DeliveryStatus = (typeof DELIVERY_FLOW)[number];

const RIDER_NEXT: Record<string, DeliveryStatus[]> = {
  ASSIGNED: ["ACCEPTED", "FAILED"],
  ACCEPTED: ["AT_WAREHOUSE", "FAILED"],
  AT_WAREHOUSE: ["PICKED_UP", "FAILED"],
  PICKED_UP: ["OUT_FOR_DELIVERY", "FAILED"],
  OUT_FOR_DELIVERY: ["FAILED"],
};

const OFFER_MS = 45_000;

export function isDeliveryStatus(value: string): value is DeliveryStatus {
  return (DELIVERY_FLOW as readonly string[]).includes(value);
}

function codesMatch(given: string, expected: string): boolean {
  const left = Buffer.from(given.padEnd(8, "\0"));
  const right = Buffer.from(expected.padEnd(8, "\0"));
  return left.length === right.length && timingSafeEqual(left, right) && given === expected && expected.length === 4;
}

function addEvent(orderId: number, status: string, note: string, actor: string, riderId: number | null) {
  getSqlite()
    .prepare("INSERT INTO delivery_events (order_id, rider_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(orderId, riderId, status, note.slice(0, 300), actor.slice(0, 120), nowIso());
  getSqlite()
    .prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(orderId, status, note.slice(0, 300), actor.slice(0, 120), nowIso());
}

function mirrorCommerce(orderId: number, actor: string) {
  syncFromDelivery(orderId, { actor, source: "delivery" });
}

type OrderRow = {
  id: number;
  number: string;
  cityId: number;
  status: string;
  deliveryStatus: string;
  riderId: number | null;
  warehouseId: number | null;
  storeId: number | null;
  loadGrams: number;
  vehicleClass: string;
  podOtp: string;
  failureReason: string;
  isTest: number;
  assignmentMode: string;
  offerExpiresAt: string | null;
  paymentMethod: string;
  totalPaise: number;
  walletPaidPaise: number;
};

function readOrder(orderId: number): OrderRow | undefined {
  return getSqlite()
    .prepare(
      `SELECT id, number, city_id as cityId, status, delivery_status as deliveryStatus, delivery_rider_id as riderId,
              warehouse_id as warehouseId, store_id as storeId, load_grams as loadGrams, vehicle_class as vehicleClass,
              pod_otp as podOtp, failure_reason as failureReason, is_test as isTest,
              assignment_mode as assignmentMode, offer_expires_at as offerExpiresAt,
              payment_method as paymentMethod, total_paise as totalPaise, COALESCE(wallet_paid_paise, 0) as walletPaidPaise
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as OrderRow | undefined;
}

function inWriteTx<T>(fn: () => T): T {
  const sqlite = getSqlite();
  if (sqlite.inTransaction) return fn();
  return sqlite.transaction(fn).immediate();
}

const CANCELLED_ORDER_ERROR = "This order was cancelled.";

function cancelledOrder(): { ok: false; error: string } {
  return { ok: false, error: CANCELLED_ORDER_ERROR };
}

/** Close any still-open rider offer when commerce cancels the order. Leaves delivery_status as-is. */
export function closePendingRiderOffers(orderId: number, now = nowIso()): void {
  getSqlite()
    .prepare(
      `UPDATE rider_offers SET outcome = 'cancelled', reason = 'order cancelled', resolved_at = ?
       WHERE order_id = ? AND outcome = 'pending'`,
    )
    .run(now, orderId);
}

type DispatchRule = {
  enabled: number;
  maxRadiusKm: number;
  maxActiveOrders: number;
  matchVehicle: number;
  assignmentMode: string;
  requestTimeoutSec: number;
};

/** Same city/store scope as `ruleFor` in phase23-data: store-specific row, else store 0. */
function dispatchRuleFor(cityId: number, storeId: number): DispatchRule | null {
  try {
    const row = getSqlite()
      .prepare(
        `SELECT enabled, max_radius_km as maxRadiusKm, max_active_orders as maxActiveOrders,
                match_vehicle as matchVehicle, assignment_mode as assignmentMode, request_timeout_sec as requestTimeoutSec
         FROM auto_dispatch_rules WHERE city_id = ? AND store_id IN (?, 0) ORDER BY store_id DESC LIMIT 1`,
      )
      .get(cityId, storeId || 0) as DispatchRule | undefined;
    return row || null;
  } catch {
    return null;
  }
}

function riderActiveCount(riderId: number): number {
  const sqlite = getSqlite();
  const orders = (
    sqlite
      .prepare(
        `SELECT COUNT(*) as n FROM orders WHERE delivery_rider_id = ? AND status NOT IN ('cancelled', 'delivered') AND delivery_status IN ${ACTIVE_DELIVERY_SQL}`,
      )
      .get(riderId) as { n: number }
  ).n;
  let tasks = 0;
  try {
    tasks = (sqlite.prepare("SELECT COUNT(*) as n FROM delivery_tasks WHERE rider_id = ? AND status IN ('assigned', 'picked_up')").get(riderId) as { n: number }).n;
  } catch {
    tasks = 0;
  }
  return orders + tasks;
}

export function assignRider(
  orderId: number,
  riderId: number,
  actor: string,
  mode: "manual" | "auto",
  extra?: { distanceKm?: number | null; offerMs?: number; onlyIfOpen?: boolean },
): { ok: true; riderName: string } | AssignFailure {
  const plan = saveOrderPlan(orderId);
  if (!plan) return assignFailure("ORDER_NOT_FOUND");
  const order = readOrder(orderId);
  if (!order) return assignFailure("ORDER_NOT_FOUND");
  if (order.status === "cancelled" || order.status === "delivered" || order.deliveryStatus === "DELIVERED") {
    return assignFailure("ORDER_FINISHED");
  }
  if (order.deliveryStatus && !["", "ASSIGNED", "ACCEPTED", "FAILED"].includes(order.deliveryStatus)) {
    return assignFailure("ASSIGN_FAILED", undefined, "Unassign is only available before pickup. Mark the delivery failed first.");
  }
  const rider = loadRider(riderId);
  if (!rider || !rider.active) return assignFailure("RIDER_INACTIVE");
  if (rider.cityId !== plan.cityId) return assignFailure("RIDER_WRONG_CITY");
  const cementBags = orderCementBags(orderId);
  const carry = { cityId: plan.cityId, cementBags };
  if (!canCarry(rider.vehicleType, rider.maxLoadKg, plan.kg, carry)) {
    const requiredVehicle = requiredVehicleForLoad(plan.kg, carry);
    return assignFailure(
      "RIDER_CANNOT_CARRY",
      { requiredVehicle, riderVehicle: rider.vehicleType, loadKg: plan.kg },
      `This load needs a ${requiredVehicle} (${formatLoad(plan.kg)}). That rider cannot carry it.`,
    );
  }
  if (mode === "auto" && !rider.online) return assignFailure("RIDER_OFFLINE", undefined, "Auto-assign only uses riders who are online.");
  if (Boolean(order.isTest) !== rider.test) {
    return assignFailure(
      "RIDER_TEST_MISMATCH",
      undefined,
      order.isTest ? "Test orders can only be assigned to a test rider." : "Live orders cannot be assigned to a test rider.",
    );
  }
  const sqlite = getSqlite();
  const now = nowIso();
  const offerMs = extra?.offerMs && extra.offerMs > 0 ? extra.offerMs : OFFER_MS;
  const previousRiderId = order.riderId;
  const previousAttempt = previousRiderId ? currentRiderAttempt(orderId, previousRiderId) : 0;
  const assigned = inWriteTx(() => {
    const current = readOrder(orderId);
    if (!current) return assignFailure("ORDER_NOT_FOUND");
    if (current.status === "cancelled") return assignFailure("ORDER_FINISHED");
    if (extra?.onlyIfOpen && current.deliveryStatus && !["", "FAILED"].includes(current.deliveryStatus)) {
      return assignFailure("ORDER_ALREADY_ASSIGNED");
    }
    const attemptRow = sqlite.prepare("SELECT COALESCE(MAX(attempt), 0) as n FROM rider_offers WHERE order_id = ?").get(orderId) as { n: number };
    const attempt = attemptRow.n + 1;
    const distanceKm = extra?.distanceKm ?? distanceForRider(riderId, plan.warehouseId);
    const expires = mode === "auto" ? new Date(Date.now() + offerMs).toISOString() : null;
    sqlite
      .prepare("UPDATE rider_offers SET outcome = 'reassigned', resolved_at = ? WHERE order_id = ? AND outcome = 'pending'")
      .run(now, orderId);
    const updated = extra?.onlyIfOpen
      ? sqlite
          .prepare(
            `UPDATE orders SET delivery_rider_id = ?, delivery_status = 'ASSIGNED', failure_reason = '', warehouse_id = ?,
             assignment_mode = ?, assignment_attempt = ?, assignment_distance_km = ?, offered_at = ?, offer_expires_at = ?,
             accepted_at = NULL, updated_at = ? WHERE id = ? AND status != 'cancelled' AND (delivery_status = '' OR delivery_status = 'FAILED' OR delivery_status IS NULL)`,
          )
          .run(riderId, plan.warehouseId, mode, attempt, distanceKm, now, expires, now, orderId)
      : sqlite
          .prepare(
            `UPDATE orders SET delivery_rider_id = ?, delivery_status = 'ASSIGNED', failure_reason = '', warehouse_id = ?,
             assignment_mode = ?, assignment_attempt = ?, assignment_distance_km = ?, offered_at = ?, offer_expires_at = ?,
             accepted_at = NULL, updated_at = ? WHERE id = ? AND status != 'cancelled'`,
          )
          .run(riderId, plan.warehouseId, mode, attempt, distanceKm, now, expires, now, orderId);
    if (updated.changes !== 1) return assignFailure("ORDER_ALREADY_ASSIGNED");
    sqlite
      .prepare(
        `INSERT INTO rider_offers (order_id, rider_id, attempt, distance_km, mode, offered_at, expires_at, outcome, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', '')`,
      )
      .run(orderId, riderId, attempt, distanceKm, mode, now, expires);
    const note = mode === "auto" ? `Auto-assigned ${rider.name}` : `Assigned ${rider.name}${rider.online ? "" : " (offline)"}`;
    addEvent(orderId, "ASSIGNED", note, actor, riderId);
    syncFromDelivery(orderId, { actor, source: "delivery", note });
    return { ok: true as const, riderName: rider.name };
  });
  if (!assigned.ok) return assigned;
  if (previousRiderId && previousRiderId !== riderId) {
    scheduleRiderHooterStop(orderId, previousRiderId, "reassigned", previousAttempt || undefined);
  } else if (previousRiderId && previousRiderId === riderId && previousAttempt) {
    scheduleRiderHooterStop(orderId, previousRiderId, "reassigned", previousAttempt);
  }
  scheduleRiderAssignmentPush(orderId, riderId);
  scheduleRiderHooterStart(orderId, riderId);
  scheduleStaffHooterStopIfAssigned(orderId);
  return assigned;
}

function distanceForRider(riderId: number, warehouseId: number | null): number | null {
  const sqlite = getSqlite();
  const rider = sqlite
    .prepare(
      `SELECT r.last_lat as lat, r.last_lon as lon, r.last_ping_at as ping, w.lat as baseLat, w.lon as baseLon
       FROM riders r LEFT JOIN warehouses w ON w.id = r.warehouse_id WHERE r.id = ?`,
    )
    .get(riderId) as { lat: number | null; lon: number | null; ping: string | null; baseLat: number | null; baseLon: number | null } | undefined;
  const riderCity = sqlite.prepare("SELECT city_id as cityId FROM riders WHERE id = ?").get(riderId) as { cityId: number } | undefined;
  const warehouse = pickupCoords(warehouseId, riderCity?.cityId || 0);
  const pointNow = assignmentPoint(rider?.lat, rider?.lon, rider?.ping, rider?.baseLat, rider?.baseLon);
  const lat = pointNow?.lat ?? null;
  const lon = pointNow?.lon ?? null;
  if (lat == null || lon == null || warehouse?.lat == null || warehouse.lon == null) return null;
  return Math.round(haversineKm(lat, lon, warehouse.lat, warehouse.lon) * 1000) / 1000;
}

function excludedRiders(orderId: number): Set<number> {
  const rows = getSqlite()
    .prepare("SELECT rider_id as riderId FROM rider_offers WHERE order_id = ? AND outcome IN ('rejected', 'timeout')")
    .all(orderId) as { riderId: number }[];
  return new Set(rows.map((row) => row.riderId));
}

export type UnassignedReason = {
  code: "no_fitting_vehicle" | "no_rider_online" | "all_riders_busy";
  note: string;
};

export function diagnoseUnassigned(orderId: number): UnassignedReason {
  const order = readOrder(orderId);
  if (!order) return { code: "no_rider_online", note: "no_rider_online: No online free rider with a fitting vehicle." };
  const plan = order.loadGrams > 0 ? { cityId: order.cityId, kg: order.loadGrams / 1000 } : saveOrderPlan(orderId);
  if (!plan) return { code: "no_rider_online", note: "no_rider_online: No online free rider with a fitting vehicle." };
  const sqlite = getSqlite();
  const cementBags = orderCementBags(orderId);
  const riders = sqlite
    .prepare(
      `SELECT id, vehicle_type as vehicleType, max_load_kg as maxLoadKg, online, active, is_test as isTest
       FROM riders WHERE city_id = ? AND active = 1`,
    )
    .all(plan.cityId) as { id: number; vehicleType: string; maxLoadKg: number; online: number; active: number; isTest: number }[];
  const pool = riders.filter((rider) => Boolean(rider.isTest) === Boolean(order.isTest));
  const online = pool.filter((rider) => rider.online === 1);
  if (!online.length) {
    return { code: "no_rider_online", note: "no_rider_online: No online rider in this city." };
  }
  const fitting = online.filter(
    (rider) => isVehicle(rider.vehicleType) && canCarry(rider.vehicleType, rider.maxLoadKg, plan.kg, { cityId: plan.cityId, cementBags }),
  );
  if (!fitting.length) {
    return { code: "no_fitting_vehicle", note: "no_fitting_vehicle: No online rider has a vehicle that can carry this load." };
  }
  const free = fitting.filter((rider) => riderActiveCount(rider.id) === 0);
  if (!free.length) {
    return { code: "all_riders_busy", note: "all_riders_busy: Every fitting online rider is already on a delivery." };
  }
  return { code: "no_fitting_vehicle", note: "no_fitting_vehicle: No online free rider matched the radius, load, and capacity rules." };
}

export function recordUnassigned(orderId: number, actor: string): UnassignedReason {
  const reason = diagnoseUnassigned(orderId);
  addEvent(orderId, "UNASSIGNED", reason.note, actor, null);
  return reason;
}

export function offerNextRider(orderId: number, actor: string): { ok: true; riderId: number; riderName: string } | { ok: false; error: string } {
  const plan = saveOrderPlan(orderId);
  if (!plan) return { ok: false, error: "Order not found." };
  const order = readOrder(orderId);
  if (!order) return { ok: false, error: "Order not found." };
  if (order.status === "cancelled" || order.status === "delivered" || order.deliveryStatus === "DELIVERED") {
    return { ok: false, error: "This order is already finished." };
  }
  if (order.deliveryStatus && !["", "FAILED"].includes(order.deliveryStatus)) {
    return { ok: false, error: "This order already has a rider offer." };
  }
  const rider = nearestFreeRider({
    cityId: plan.cityId,
    loadKg: plan.kg,
    warehouseId: plan.warehouseId,
    orderId,
    exclude: excludedRiders(orderId),
    testOnly: order.isTest === 1,
  });
  if (!rider) {
    const reason = diagnoseUnassigned(orderId);
    addEvent(orderId, "UNASSIGNED", reason.note, actor, null);
    return { ok: false, error: reason.note };
  }
  const assigned = assignRider(orderId, rider.id, actor, "auto", { distanceKm: rider.distanceKm, onlyIfOpen: true });
  if (!assigned.ok) return assigned;
  return { ok: true, riderId: rider.id, riderName: assigned.riderName };
}

function offerNextByRule(orderId: number, actor: string, rule: DispatchRule): { ok: true; riderId: number; riderName: string } | { ok: false; error: string } {
  const plan = saveOrderPlan(orderId);
  if (!plan) return { ok: false, error: "Order not found." };
  const order = readOrder(orderId);
  if (!order) return { ok: false, error: "Order not found." };
  if (order.status === "cancelled" || order.status === "delivered" || order.deliveryStatus === "DELIVERED") {
    return { ok: false, error: "This order is already finished." };
  }
  if (order.deliveryStatus && !["", "FAILED"].includes(order.deliveryStatus)) {
    return { ok: false, error: "This order already has a rider offer." };
  }
  const sqlite = getSqlite();
  const pickup = pickupCoords(plan.warehouseId, plan.cityId);

  const exclude = excludedRiders(orderId);
  const riders = sqlite
    .prepare(
      `SELECT id, vehicle_type as vehicleType, max_load_kg as maxLoadKg, online, active, last_lat as lat, last_lon as lon, last_ping_at as ping, is_test as isTest
       FROM riders WHERE city_id = ? AND active = 1`,
    )
    .all(order.cityId) as { id: number; vehicleType: string; maxLoadKg: number; online: number; active: number; lat: number | null; lon: number | null; ping: string | null; isTest: number }[];
  const choice = rankAutoAssign({
    loadKg: plan.kg,
    pickup: pickup?.lat != null && pickup.lon != null ? { lat: pickup.lat, lon: pickup.lon } : null,
    maxRadiusKm: rule.maxRadiusKm,
    maxActiveOrders: rule.maxActiveOrders,
    matchVehicle: Boolean(rule.matchVehicle),
    cityId: plan.cityId,
    cementBags: orderCementBags(orderId),
    riders: riders
      .filter((rider) => Boolean(rider.isTest) === Boolean(order.isTest) && !exclude.has(rider.id))
      .map((rider) => ({
        id: rider.id,
        online: Boolean(rider.online),
        active: Boolean(rider.active),
        vehicleType: rider.vehicleType,
        maxLoadKg: rider.maxLoadKg,
        lat: assignmentPoint(rider.lat, rider.lon, rider.ping, null, null)?.lat ?? null,
        lon: assignmentPoint(rider.lat, rider.lon, rider.ping, null, null)?.lon ?? null,
        activeOrders: riderActiveCount(rider.id),
      })),
  });
  if (!choice) {
    const reason = diagnoseUnassigned(orderId);
    addEvent(orderId, "UNASSIGNED", reason.note, actor, null);
    return { ok: false, error: reason.note };
  }
  const mode = rule.assignmentMode === "send_request" ? "auto" : "manual";
  const offerMs = Math.max(15, rule.requestTimeoutSec || 45) * 1000;
  const assigned = assignRider(orderId, choice.id, actor, mode, { distanceKm: choice.distanceKm, offerMs, onlyIfOpen: true });
  if (!assigned.ok) return assigned;
  return { ok: true, riderId: choice.id, riderName: assigned.riderName };
}

function reofferAfterClose(orderId: number, actor: string) {
  const order = readOrder(orderId);
  if (!order) return;
  const rule = dispatchRuleFor(order.cityId, order.storeId || 0);
  if (rule?.enabled) offerNextByRule(orderId, actor, rule);
  else offerNextRider(orderId, actor);
}

function closeOffer(
  orderId: number,
  riderId: number | null,
  reason: "rejected" | "timeout",
  actor: string,
  now = nowIso(),
): boolean {
  const attempt = riderId ? currentRiderAttempt(orderId, riderId) : 0;
  const closed = inWriteTx(() => {
    const sqlite = getSqlite();
    const updated =
      reason === "timeout"
        ? sqlite
            .prepare(
              `UPDATE orders SET delivery_rider_id = NULL, delivery_status = '', offer_expires_at = NULL, updated_at = ?
               WHERE id = ? AND status != 'cancelled' AND delivery_status = 'ASSIGNED' AND assignment_mode = 'auto'
                 AND offer_expires_at IS NOT NULL AND offer_expires_at <= ?
                 AND (? IS NULL OR delivery_rider_id = ?)`,
            )
            .run(now, orderId, now, riderId, riderId)
        : sqlite
            .prepare(
              `UPDATE orders SET delivery_rider_id = NULL, delivery_status = '', offer_expires_at = NULL, updated_at = ?
               WHERE id = ? AND status != 'cancelled' AND delivery_status = 'ASSIGNED' AND (? IS NULL OR delivery_rider_id = ?)`,
            )
            .run(now, orderId, riderId, riderId);
    if (updated.changes !== 1) return false;
    if (riderId) {
      sqlite
        .prepare("UPDATE rider_offers SET outcome = ?, reason = ?, resolved_at = ? WHERE order_id = ? AND rider_id = ? AND outcome = 'pending'")
        .run(reason, reason, now, orderId, riderId);
    }
    addEvent(orderId, reason === "timeout" ? "OFFER_TIMEOUT" : "OFFER_REJECTED", reason, actor, riderId);
    return true;
  });
  if (!closed) return false;
  if (riderId) scheduleRiderHooterStop(orderId, riderId, reason === "timeout" ? "expired" : "rejected", attempt || undefined);
  reofferAfterClose(orderId, actor);
  return true;
}

export function sweepExpiredOffers(now = nowIso()): void {
  const due = getSqlite()
    .prepare(
      `SELECT id, delivery_rider_id as riderId FROM orders
       WHERE delivery_status = 'ASSIGNED' AND assignment_mode = 'auto'
         AND status != 'cancelled'
         AND offer_expires_at IS NOT NULL AND offer_expires_at <= ?`,
    )
    .all(now) as { id: number; riderId: number | null }[];
  for (const row of due) closeOffer(row.id, row.riderId, "timeout", "system", now);
}

export function rejectRiderOffer(
  orderId: number,
  riderId: number,
  reason: string,
): { ok: true } | { ok: false; error: string } {
  if (reason !== "rejected" && reason !== "timeout") return { ok: false, error: "Reason must be rejected or timeout." };
  sweepExpiredOffers();
  const order = readOrder(orderId);
  if (order?.status === "cancelled") return cancelledOrder();
  if (!order || order.riderId !== riderId || order.deliveryStatus !== "ASSIGNED") {
    return { ok: false, error: "This offer is no longer yours." };
  }
  if (!closeOffer(orderId, riderId, reason, `rider:${riderId}`)) {
    return { ok: false, error: "This offer is no longer yours." };
  }
  return { ok: true };
}

function formatLoad(kg: number): string {
  return kg >= 10 ? `${Math.round(kg)} kg` : `${kg.toFixed(1)} kg`;
}

export function autoAssignRider(orderId: number, actor: string): { ok: true; riderId: number; riderName: string } | { ok: false; error: string } {
  return offerNextRider(orderId, actor);
}

export function transitionDelivery(
  orderId: number,
  riderId: number,
  next: DeliveryStatus,
  input: { reason?: string; actor: string; pickupPhotoUrl?: string },
): { ok: true } | { ok: false; error: string; code?: string; messages?: { en: string; hi: string; hinglish: string } } {
  if (next === "DELIVERED") return { ok: false, error: "Delivered orders need a photo and the delivery OTP." };
  if (next === "ASSIGNED") return { ok: false, error: "Assignment is done from dispatch." };
  const order = readOrder(orderId);
  if (!order) return { ok: false, error: "Order not found." };
  if (order.status === "cancelled") return cancelledOrder();
  if (order.riderId !== riderId) return { ok: false, error: "This order is not assigned to you." };
  const riderGate = riderRequiredBlock(orderId, next);
  if (!riderGate.ok) return { ok: false, error: riderRequiredMessage("en") };
  const allowed = RIDER_NEXT[order.deliveryStatus] || [];
  if (!allowed.includes(next)) return { ok: false, error: "That status change is not available." };
  const reason = (input.reason || "").trim().slice(0, 300);
  if (next === "FAILED" && reason.length < 3) return { ok: false, error: "Add a failure reason." };
  const pickupGuard = guardOrderPickup(orderId, next, input.pickupPhotoUrl);
  if (!pickupGuard.ok) return pickupGuard;
  if (next === "PICKED_UP") {
    const { orderHandedOver } = require("./handover") as typeof import("./handover");
    const handed = orderHandedOver(orderId, riderId);
    if (!handed.ok) return { ok: false, error: handed.messages.en, code: handed.code, messages: handed.messages };
  }
  const sqlite = getSqlite();
  const now = nowIso();
  if (next === "OUT_FOR_DELIVERY") {
    const otp = String(randomInt(1000, 10000));
    const moved = sqlite
      .prepare("UPDATE orders SET delivery_status = ?, failure_reason = '', updated_at = ? WHERE id = ? AND status != 'cancelled' AND delivery_rider_id = ?")
      .run(next, now, orderId, riderId);
    if (moved.changes === 1) {
      const { issuePodOtp } = require("./pod-security") as typeof import("./pod-security");
      issuePodOtp(orderId, otp);
    }
    if (moved.changes !== 1) return readOrder(orderId)?.status === "cancelled" ? cancelledOrder() : { ok: false, error: "That status change is not available." };
  } else if (next === "FAILED") {
    const moved = sqlite
      .prepare("UPDATE orders SET delivery_status = ?, failure_reason = ?, updated_at = ? WHERE id = ? AND status != 'cancelled' AND delivery_rider_id = ?")
      .run(next, reason, now, orderId, riderId);
    if (moved.changes !== 1) return readOrder(orderId)?.status === "cancelled" ? cancelledOrder() : { ok: false, error: "That status change is not available." };
  } else if (next === "ACCEPTED") {
    if (order.assignmentMode === "auto" && order.offerExpiresAt && order.offerExpiresAt <= now) {
      sweepExpiredOffers(now);
      return { ok: false, error: "This offer has expired." };
    }
    const accepted = inWriteTx(() => {
      const moved = sqlite
        .prepare(
          `UPDATE orders SET delivery_status = ?, accepted_at = ?, offer_expires_at = NULL, updated_at = ?
           WHERE id = ? AND delivery_rider_id = ? AND delivery_status = 'ASSIGNED' AND status != 'cancelled'
             AND (assignment_mode != 'auto' OR offer_expires_at IS NULL OR offer_expires_at > ?)`,
        )
        .run(next, now, now, orderId, riderId, now);
      if (moved.changes !== 1) return false;
      sqlite
        .prepare("UPDATE rider_offers SET outcome = 'accepted', resolved_at = ? WHERE order_id = ? AND rider_id = ? AND outcome = 'pending'")
        .run(now, orderId, riderId);
      return true;
    });
    if (accepted) scheduleRiderHooterStop(orderId, riderId, "accepted");
    if (!accepted) {
      const latest = readOrder(orderId);
      if (latest?.status === "cancelled") return cancelledOrder();
      if (latest?.assignmentMode === "auto" && latest.offerExpiresAt && latest.offerExpiresAt <= nowIso()) {
        sweepExpiredOffers();
        return { ok: false, error: "This offer has expired." };
      }
      return { ok: false, error: "That status change is not available." };
    }
  } else if (next === "PICKED_UP" && input.pickupPhotoUrl) {
    const moved = sqlite
      .prepare("UPDATE orders SET delivery_status = ?, pickup_photo_url = ?, updated_at = ? WHERE id = ? AND status != 'cancelled' AND delivery_rider_id = ?")
      .run(next, input.pickupPhotoUrl, now, orderId, riderId);
    if (moved.changes !== 1) return readOrder(orderId)?.status === "cancelled" ? cancelledOrder() : { ok: false, error: "That status change is not available." };
  } else {
    const moved = sqlite
      .prepare("UPDATE orders SET delivery_status = ?, updated_at = ? WHERE id = ? AND status != 'cancelled' AND delivery_rider_id = ? AND delivery_status = ?")
      .run(next, now, orderId, riderId, order.deliveryStatus);
    if (moved.changes !== 1) return readOrder(orderId)?.status === "cancelled" ? cancelledOrder() : { ok: false, error: "That status change is not available." };
  }
  addEvent(orderId, next, next === "FAILED" ? reason : "", input.actor, riderId);
  if (next === "FAILED" && order.deliveryStatus === "ASSIGNED") scheduleRiderHooterStop(orderId, riderId, "rejected");
  if (next === "FAILED") {
    stampTrackingExpiry(orderId);
    try {
      const { openException } = require("./ops/exceptions") as typeof import("./ops/exceptions");
      const { startReturnForFailedDelivery } = require("./ops/returns") as typeof import("./ops/returns");
      openException(orderId, "failed_delivery", reason);
      startReturnForFailedDelivery(orderId);
    } catch (error) {
      console.error("failed delivery exception", error instanceof Error ? error.message : "error");
    }
  }
  mirrorCommerce(orderId, input.actor);
  refreshEtaForRider(riderId);
  return { ok: true };
}

export async function completePod(input: {
  orderId: number;
  riderId: number;
  otp: string;
  recipient: string;
  note: string;
  photo: { bytes: Buffer; contentType: string; filename: string };
  actor: string;
  collectedPaise?: number | null;
  collectedAmount?: number | null;
}): Promise<
  | { ok: true; paymentStatus: string; collectedPaise: number; mismatch: boolean }
  | { ok: false; error: string; code?: string; messages?: { en: string; hi: string; hinglish: string } }
> {
  const order = readOrder(input.orderId);
  if (!order) return { ok: false, error: "Order not found." };
  if (order.status === "cancelled") return cancelledOrder();
  if (order.riderId !== input.riderId) return { ok: false, error: "This order is not assigned to you." };
  if (order.deliveryStatus !== "OUT_FOR_DELIVERY") return { ok: false, error: "Start the drop before collecting proof of delivery." };
  const recipient = input.recipient.trim().slice(0, 80);
  if (recipient.length < 2) return { ok: false, error: "Add the recipient's name." };
  const { verifyPodOtp } = await import("./pod-security");
  const otpCheck = verifyPodOtp(input.orderId, input.otp, input.actor);
  if (!otpCheck.ok) return { ok: false, error: otpCheck.messages.en, code: otpCheck.code, messages: otpCheck.messages };
  try {
    const { maybeEvaluateLateFee } = await import("./late-fee-waiver");
    maybeEvaluateLateFee(input.orderId);
    const refreshed = readOrder(input.orderId);
    if (refreshed) {
      order.totalPaise = refreshed.totalPaise;
      order.walletPaidPaise = refreshed.walletPaidPaise;
    }
  } catch {
    /* collect the current bill if the waiver check fails */
  }
  const { parseCollectedPaise, recordCodCollection } = await import("./cod-collection");
  const cash = parseCollectedPaise(Math.max(0, order.totalPaise - (order.walletPaidPaise || 0)), order.paymentMethod, {
    collectedPaise: input.collectedPaise,
    collectedAmount: input.collectedAmount,
  });
  if (!cash.ok) return { ok: false, error: cash.messages.en, code: cash.code, messages: cash.messages };
  let photoUrl = "";
  try {
    const prepared = await preparePodPhoto(input.photo.bytes, input.photo.contentType);
    const { storePrivatePod } = await import("./pod-security");
    photoUrl = storePrivatePod(prepared.bytes, prepared.contentType).url;
  } catch (error) {
    if (isPodPhotoError(error)) return { ok: false, error: podPhotoMessage(error.code, "en"), code: error.code };
    return { ok: false, error: error instanceof Error ? error.message : "Could not store the photo." };
  }
  const now = nowIso();
  const delivered = getSqlite()
    .prepare(
      `UPDATE orders SET delivery_status = 'DELIVERED', pod_photo_url = ?, pod_recipient = ?, pod_note = ?,
       pod_verified_at = ?, failure_reason = '', updated_at = ? WHERE id = ? AND status != 'cancelled'
         AND delivery_rider_id = ? AND delivery_status = 'OUT_FOR_DELIVERY'`,
    )
    .run(photoUrl, recipient, input.note.trim().slice(0, 300), now, now, input.orderId, input.riderId);
  if (delivered.changes !== 1) {
    return readOrder(input.orderId)?.status === "cancelled" ? cancelledOrder() : { ok: false, error: "That status change is not available." };
  }
  addEvent(input.orderId, "DELIVERED", `POD ${recipient}`, input.actor, input.riderId);
  if (order.paymentMethod === "cod") {
    recordCodCollection({
      orderId: input.orderId,
      riderId: input.riderId,
      collectedPaise: cash.collectedPaise,
      expectedPaise: cash.expectedPaise,
      actor: input.actor,
    });
  }
  mirrorCommerce(input.orderId, input.actor);
  try {
    const { snapshotIncentiveOnDelivery } = require("./rider-ledger") as typeof import("./rider-ledger");
    snapshotIncentiveOnDelivery(input.orderId, input.riderId);
  } catch (error) {
    console.error("incentive snapshot", error instanceof Error ? error.message : "error");
  }
  stampTrackingExpiry(input.orderId);
  const paid = getSqlite().prepare("SELECT payment_status as paymentStatus FROM orders WHERE id = ?").get(input.orderId) as { paymentStatus: string } | undefined;
  return { ok: true, paymentStatus: paid?.paymentStatus || (order.paymentMethod === "cod" ? "collected" : "paid"), collectedPaise: cash.collectedPaise, mismatch: cash.mismatch };
}

export function recordRiderLocation(
  riderId: number,
  input: { lat: number; lon: number; accuracy?: number | null; source: "gps" | "manual" | "simulated" },
): { ok: true; etaMinutes: number | null } | { ok: false; error: string } {
  if (input.source === "simulated" && !otpDevMode()) {
    return { ok: false, error: "Simulated GPS is only available in dev mode." };
  }
  if (!Number.isFinite(input.lat) || !Number.isFinite(input.lon) || input.lat < -90 || input.lat > 90 || input.lon < -180 || input.lon > 180) {
    return { ok: false, error: "That location is not valid." };
  }
  const rider = loadRider(riderId);
  if (!rider) return { ok: false, error: "Rider not found." };
  const now = nowIso();
  const sqlite = getSqlite();
  sqlite
    .prepare("INSERT INTO rider_locations (rider_id, lat, lon, accuracy_m, source, recorded_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(riderId, input.lat, input.lon, input.accuracy ?? null, input.source, now);
  sqlite.prepare("UPDATE riders SET last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(input.lat, input.lon, now, riderId);
  const eta = refreshEtaForRider(riderId);
  return { ok: true, etaMinutes: eta };
}

function point(lat: number | null, lon: number | null): { lat: number; lon: number } | null {
  if (lat == null || lon == null) return null;
  return { lat, lon };
}

export function legMinutes(input: {
  from: { lat: number; lon: number } | null;
  to: { lat: number; lon: number } | null;
  vehicle: string;
  cityId: number;
}): number | null {
  if (!input.from || !input.to) return null;
  const km = haversineKm(input.from.lat, input.from.lon, input.to.lat, input.to.lon);
  return travelMinutes(km, input.vehicle, cityEtaProfile(input.cityId));
}

function refreshEtaForRider(riderId: number): number | null {
  const sqlite = getSqlite();
  const rider = sqlite
    .prepare("SELECT last_lat as lat, last_lon as lon, vehicle_type as vehicleType FROM riders WHERE id = ?")
    .get(riderId) as { lat: number | null; lon: number | null; vehicleType: string } | undefined;
  const jobs = sqlite
    .prepare(
      `SELECT o.id, o.city_id as cityId, o.delivery_status as deliveryStatus, o.vehicle_class as vehicleClass,
              o.drop_lat as dropLat, o.drop_lon as dropLon, w.lat, w.lon
       FROM orders o LEFT JOIN warehouses w ON w.id = o.warehouse_id
       WHERE o.delivery_rider_id = ? AND o.status NOT IN ('cancelled', 'delivered') AND o.delivery_status IN ('ASSIGNED', 'ACCEPTED', 'AT_WAREHOUSE', 'PICKED_UP', 'OUT_FOR_DELIVERY')`,
    )
    .all(riderId) as {
      id: number;
      cityId: number;
      deliveryStatus: string;
      vehicleClass: string;
      dropLat: number | null;
      dropLon: number | null;
      lat: number | null;
      lon: number | null;
    }[];
  const from = point(rider?.lat ?? null, rider?.lon ?? null);
  let last: number | null = null;
  for (const job of jobs) {
    const toDrop = job.deliveryStatus === "PICKED_UP" || job.deliveryStatus === "OUT_FOR_DELIVERY";
    const to = toDrop ? point(job.dropLat, job.dropLon) : point(job.lat, job.lon);
    const minutes = legMinutes({ from, to, vehicle: job.vehicleClass || rider?.vehicleType || "bike", cityId: job.cityId });
    sqlite.prepare("UPDATE orders SET eta_minutes = ? WHERE id = ?").run(minutes, job.id);
    last = minutes;
  }
  return last;
}

export function setRiderShift(input: {
  riderId: number;
  online?: boolean;
  vehicleType?: string;
  maxLoadKg?: number;
  cityId?: number | null;
  warehouseId?: number | null;
  actor?: "rider" | "admin";
  staffId?: number | null;
}): { ok: true } | { ok: false; error: string } {
  const rider = loadRider(input.riderId);
  if (!rider) return { ok: false, error: "Rider not found." };
  const admin = input.actor === "admin";
  const vehicle = admin ? (input.vehicleType ?? rider.vehicleType) : rider.vehicleType;
  if (!isVehicle(vehicle)) return { ok: false, error: "Choose a vehicle type." };
  const maxLoadKg = admin ? (input.maxLoadKg ?? rider.maxLoadKg) : rider.maxLoadKg;
  if (!Number.isFinite(maxLoadKg) || maxLoadKg < 1 || maxLoadKg > 20000) return { ok: false, error: "Max load must be between 1 and 20000 kg." };
  const cityId = admin ? (input.cityId === undefined ? rider.cityId : input.cityId) : rider.cityId;
  const warehouseId = admin ? (input.warehouseId === undefined ? rider.warehouseId : input.warehouseId) : rider.warehouseId;
  const sqlite = getSqlite();
  if (cityId) {
    const city = sqlite.prepare("SELECT id FROM cities WHERE id = ?").get(cityId);
    if (!city) return { ok: false, error: "That city is not in the directory." };
  }
  if (warehouseId) {
    const warehouse = sqlite.prepare("SELECT city_id as cityId FROM warehouses WHERE id = ?").get(warehouseId) as { cityId: number } | undefined;
    if (!warehouse) return { ok: false, error: "That warehouse was not found." };
    if (cityId && warehouse.cityId !== cityId) return { ok: false, error: "The warehouse is in a different city." };
  }
  sqlite
    .prepare("UPDATE riders SET online = ?, vehicle_type = ?, max_load_kg = ?, city_id = ?, warehouse_id = ? WHERE id = ?")
    .run(input.online === undefined ? (rider.online ? 1 : 0) : input.online ? 1 : 0, vehicle, Math.round(maxLoadKg), cityId, warehouseId, input.riderId);
  if (admin && (input.vehicleType || input.maxLoadKg != null || input.cityId !== undefined)) {
    const { audit } = require("./notify") as typeof import("./notify");
    audit(input.staffId ?? null, "rider.shift", "rider", String(input.riderId), `vehicle ${vehicle} city ${cityId ?? ""} load ${Math.round(maxLoadKg)}`);
  }
  return { ok: true };
}

export type RiderJob = {
  id: number;
  number: string;
  deliveryStatus: string;
  cancelled: boolean;
  customerName: string;
  phone: string;
  dropAddress: string;
  pincode: string;
  pickupName: string;
  pickupAddress: string;
  items: { name: string; qty: number }[];
  loadGrams: number;
  vehicleClass: string;
  fits: boolean;
  etaMinutes: number | null;
  failureReason: string;
  offerExpiresAt: string | null;
  pickup: { lat: number | null; lon: number | null };
  drop: { lat: number | null; lon: number | null };
  paymentMethod: string;
  paymentStatus: string;
  totalPaise: number;
  collectDuePaise: number;
  deliveryFeeWaivedPaise: number;
  deliveryFeeWaiverReason: string | null;
  deliveryFeeWaivedAt: string | null;
  deliveryFeeNote: string;
  onHold: boolean;
  holdReason: string;
  pickupItem: { orderNumber: string; name: string; qty: number; note: string } | null;
};

function mapRiderJob(
  rider: NonNullable<ReturnType<typeof loadRider>>,
  order: {
    id: number;
    number: string;
    deliveryStatus: string;
    status: string;
    customerName: string;
    phone: string;
    address: string;
    area: string;
    landmark: string;
    pincode: string;
    loadGrams: number;
    vehicleClass: string;
    etaMinutes: number | null;
    failureReason: string;
    pickupName: string;
    pickupAddress: string;
    offerExpiresAt: string | null;
    pickupLat: number | null;
    pickupLon: number | null;
    dropLat: number | null;
    dropLon: number | null;
    acceptedAt?: string | null;
    paymentMethod?: string;
    paymentStatus?: string;
    totalPaise?: number;
    walletPaidPaise?: number;
    onHold?: number;
    holdReason?: string;
  },
): RiderJob {
  const sqlite = getSqlite();
  try {
    const { maybeEvaluateLateFee } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
    maybeEvaluateLateFee(order.id);
    const fresh = sqlite.prepare("SELECT total_paise as totalPaise, COALESCE(wallet_paid_paise, 0) as walletPaidPaise FROM orders WHERE id = ?").get(order.id) as { totalPaise: number; walletPaidPaise: number } | undefined;
    if (fresh) {
      order.totalPaise = fresh.totalPaise;
      order.walletPaidPaise = fresh.walletPaidPaise;
    }
  } catch {
    /* rider job still lists if the waiver check fails */
  }
  const items = sqlite.prepare("SELECT name, qty FROM order_items WHERE order_id = ?").all(order.id) as { name: string; qty: number }[];
  const vehicle = isVehicle(order.vehicleClass) ? order.vehicleClass : rider.vehicleType;
  return {
    id: order.id,
    number: order.number,
    deliveryStatus: order.deliveryStatus,
    cancelled: order.status === "cancelled",
    customerName: order.customerName,
    phone: order.phone,
    dropAddress: [order.address, order.area, order.landmark, order.pincode].filter(Boolean).join(", "),
    pincode: order.pincode,
    pickupName: order.pickupName,
    pickupAddress: order.pickupAddress,
    items,
    loadGrams: order.loadGrams,
    vehicleClass: vehicle,
    fits: canCarry(rider.vehicleType, rider.maxLoadKg, order.loadGrams / 1000, { cityId: rider.cityId, cementBags: orderCementBags(order.id) }),
    etaMinutes: order.etaMinutes,
    failureReason: order.failureReason,
    offerExpiresAt: order.offerExpiresAt,
    pickup: { lat: order.pickupLat, lon: order.pickupLon },
    drop: { lat: order.dropLat, lon: order.dropLon },
    paymentMethod: order.paymentMethod || "",
    paymentStatus: order.paymentStatus || "",
    totalPaise: order.totalPaise || 0,
    collectDuePaise: order.status === "cancelled" ? 0 : order.paymentMethod === "cod" ? Math.max(0, (order.totalPaise || 0) - (order.walletPaidPaise || 0)) : 0,
    ...riderWaiverFields(order.id),
    onHold: Boolean(order.onHold),
    holdReason: order.holdReason || "",
    pickupItem: riderPickupSafe(order.id),
  };
}

function riderPickupSafe(orderId: number) {
  try {
    const { riderPickupForOrder } = require("./guided-return") as typeof import("./guided-return");
    return riderPickupForOrder(orderId);
  } catch {
    return null;
  }
}

function riderWaiverFields(orderId: number): { deliveryFeeWaivedPaise: number; deliveryFeeWaiverReason: string | null; deliveryFeeWaivedAt: string | null; deliveryFeeNote: string } {
  try {
    const { maybeEvaluateLateFee, waiverView } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
    maybeEvaluateLateFee(orderId);
    const view = waiverView(orderId);
    const late = view.deliveryFeeWaivedPaise > 0 && view.deliveryFeeWaiverReason === "late";
    return {
      deliveryFeeWaivedPaise: view.deliveryFeeWaivedPaise,
      deliveryFeeWaiverReason: view.deliveryFeeWaiverReason,
      deliveryFeeWaivedAt: view.deliveryFeeWaivedAt,
      deliveryFeeNote: late ? "Delivery fee waived (late)" : view.deliveryFeeWaivedPaise > 0 ? "Delivery fee waived" : "",
    };
  } catch {
    return { deliveryFeeWaivedPaise: 0, deliveryFeeWaiverReason: null, deliveryFeeWaivedAt: null, deliveryFeeNote: "" };
  }
}

const RIDER_JOB_SQL = `SELECT o.id, o.number, o.status, o.delivery_status as deliveryStatus, o.guest_name as customerName, o.guest_phone as phone,
              o.address_line as address, o.area, o.pincode, o.landmark, o.load_grams as loadGrams, o.vehicle_class as vehicleClass,
              o.eta_minutes as etaMinutes, o.failure_reason as failureReason, o.offer_expires_at as offerExpiresAt,
              o.drop_lat as dropLat, o.drop_lon as dropLon, o.accepted_at as acceptedAt,
              o.payment_method as paymentMethod, o.payment_status as paymentStatus, o.total_paise as totalPaise, COALESCE(o.wallet_paid_paise, 0) as walletPaidPaise,
              COALESCE(ow.name, w.name, '') as pickupName, COALESCE(ow.address, w.address, '') as pickupAddress,
              COALESCE(w.lat, (SELECT lat FROM warehouses WHERE city_id = o.city_id AND lat IS NOT NULL ORDER BY id LIMIT 1)) as pickupLat,
              COALESCE(w.lon, (SELECT lon FROM warehouses WHERE city_id = o.city_id AND lon IS NOT NULL ORDER BY id LIMIT 1)) as pickupLon,
              CASE WHEN o.status = 'on_hold' THEN 1 ELSE 0 END as onHold, COALESCE(o.hold_reason, '') as holdReason
       FROM orders o
       LEFT JOIN ops_warehouses ow ON ow.id = o.warehouse_id
       LEFT JOIN warehouses w ON w.id = o.warehouse_id`;

export function listRiderJobs(riderId: number): RiderJob[] {
  sweepExpiredOffers();
  const rider = loadRider(riderId);
  if (!rider) return [];
  const sqlite = getSqlite();
  const orders = sqlite
    .prepare(
      `${RIDER_JOB_SQL}
       WHERE o.delivery_rider_id = ? AND o.status != 'delivered'
         AND (
           o.delivery_status IN ('ASSIGNED', 'ACCEPTED', 'AT_WAREHOUSE', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'FAILED')
           OR (o.status = 'cancelled' AND o.delivery_status IN ('CANCELLED', 'ACCEPTED', 'AT_WAREHOUSE', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'FAILED'))
         )
         AND NOT (o.status = 'cancelled' AND COALESCE(o.return_to_warehouse, 0) = 0 AND (o.delivery_status IN ('ASSIGNED', '') OR o.accepted_at IS NULL OR o.accepted_at = ''))
       ORDER BY CASE o.delivery_status WHEN 'OUT_FOR_DELIVERY' THEN 0 WHEN 'PICKED_UP' THEN 1 WHEN 'AT_WAREHOUSE' THEN 2 WHEN 'ACCEPTED' THEN 3 WHEN 'ASSIGNED' THEN 4 ELSE 5 END, o.id DESC
       LIMIT 40`,
    )
    .all(riderId) as {
      id: number;
      number: string;
      status: string;
      deliveryStatus: string;
      customerName: string;
      phone: string;
      address: string;
      area: string;
      landmark: string;
      pincode: string;
      loadGrams: number;
      vehicleClass: string;
      etaMinutes: number | null;
      failureReason: string;
      pickupName: string;
      pickupAddress: string;
      offerExpiresAt: string | null;
      pickupLat: number | null;
      pickupLon: number | null;
      dropLat: number | null;
      dropLon: number | null;
      acceptedAt: string | null;
      paymentMethod: string;
      paymentStatus: string;
      totalPaise: number;
      walletPaidPaise: number;
      onHold: number;
      holdReason: string;
    }[];
  return orders.map((order) => mapRiderJob(rider, order));
}

export function riderJob(riderId: number, orderId: number): RiderJob | null {
  sweepExpiredOffers();
  const rider = loadRider(riderId);
  if (!rider) return null;
  const order = getSqlite()
    .prepare(
      `${RIDER_JOB_SQL}
       WHERE o.id = ? AND o.delivery_rider_id = ?`,
    )
    .get(orderId, riderId) as Parameters<typeof mapRiderJob>[1] | undefined;
  if (!order) return null;
  if (order.status === "cancelled" && (order.deliveryStatus === "ASSIGNED" || order.deliveryStatus === "" || !order.acceptedAt)) return null;
  if (order.status === "delivered" || order.deliveryStatus === "DELIVERED") return null;
  return mapRiderJob(rider, order);
}

export type TrackPayload = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  cityName: string;
  citySlug: string;
  placedAt: string;
  etaMinutes: number | null;
  etaToWarehouseMinutes?: number | null;
  etaToDropMinutes?: number | null;
  vehicleClass: string;
  riderName: string;
  vehicleType: string;
  location: { lat: number; lon: number; updatedAt: string } | null;
  riderLocation: { lat: number; lon: number; at: string } | null;
  warehouse: { id: number; code: string; name: string; address: string; lat: number | null; lon: number | null } | null;
  drop: { lat: number | null; lon: number | null; address: string; approximate: boolean };
  rider: { id: number; name: string; phone: string | null; vehicleType: string } | null;
  locationVisible: boolean;
  assignment: { mode: string; attempt: number; distanceKm: number | null; offeredAt: string | null; acceptedAt: string | null } | null;
  timeline: { status: string; note: string; at: string }[];
  pod: { recipient: string; note: string; photoUrl: string; verifiedAt: string } | null;
  failureReason: string;
  deliveryOtp?: string;
  itemsSummary: string;
  etaText: string;
  isLate: boolean;
  items: { name: string; imageUrl: string | null; qty: number; price: number }[];
};

export function trackingPayload(orderId: number, auth: { token?: string; customerId?: number | null; staff?: boolean }): { ok: true; data: TrackPayload } | { ok: false; code: string; error: string } {
  sweepExpiredOffers();
  const sqlite = getSqlite();
  const order = sqlite
    .prepare(
      `SELECT o.id, o.number, o.status, o.delivery_status as deliveryStatus, o.public_token as publicToken, o.customer_id as customerId,
              o.created_at as placedAt, o.eta_minutes as etaMinutes, o.vehicle_class as vehicleClass, o.failure_reason as failureReason,
              o.pod_recipient as podRecipient, o.pod_note as podNote, o.pod_photo_url as podPhoto, o.pod_verified_at as podVerifiedAt,
              o.pod_otp as podOtp, o.delivery_rider_id as riderId, o.city_id as cityId,
              o.address_line as address, o.area, o.landmark, o.pincode,
              o.drop_lat as dropLat, o.drop_lon as dropLon, o.drop_approximate as dropApproximate,
              o.public_token_expires_at as tokenExpiresAt, o.delivered_at as deliveredAt, o.updated_at as updatedAt,
              o.assignment_mode as assignmentMode, o.assignment_attempt as assignmentAttempt,
              o.assignment_distance_km as distanceKm, o.offered_at as offeredAt, o.accepted_at as acceptedAt,
              c.name as cityName, c.slug as citySlug,
              COALESCE(ow.id, w.id, (SELECT id FROM warehouses WHERE city_id = o.city_id AND active = 1 ORDER BY id LIMIT 1)) as warehouseId,
              COALESCE(ow.code, w.code, (SELECT code FROM warehouses WHERE city_id = o.city_id AND active = 1 ORDER BY id LIMIT 1)) as warehouseCode,
              COALESCE(ow.name, w.name, (SELECT name FROM warehouses WHERE city_id = o.city_id AND active = 1 ORDER BY id LIMIT 1)) as warehouseName,
              COALESCE(ow.address, w.address, (SELECT address FROM warehouses WHERE city_id = o.city_id AND active = 1 ORDER BY id LIMIT 1)) as warehouseAddress,
              COALESCE(w.lat, (SELECT lat FROM warehouses WHERE city_id = o.city_id AND lat IS NOT NULL ORDER BY id LIMIT 1)) as warehouseLat,
              COALESCE(w.lon, (SELECT lon FROM warehouses WHERE city_id = o.city_id AND lon IS NOT NULL ORDER BY id LIMIT 1)) as warehouseLon
       FROM orders o JOIN cities c ON c.id = o.city_id
       LEFT JOIN ops_warehouses ow ON ow.active = 1 AND (ow.store_id = o.store_id OR ow.id = o.warehouse_id)
       LEFT JOIN warehouses w ON w.id = o.warehouse_id
       WHERE o.id = ?`,
    )
    .get(orderId) as
    | {
        id: number;
        number: string;
        status: string;
        deliveryStatus: string;
        publicToken: string;
        customerId: number | null;
        placedAt: string;
        etaMinutes: number | null;
        vehicleClass: string;
        failureReason: string;
        podRecipient: string;
        podNote: string;
        podPhoto: string;
        podVerifiedAt: string | null;
        podOtp: string;
        riderId: number | null;
        cityId: number;
        address: string;
        area: string;
        landmark: string;
        pincode: string;
        dropLat: number | null;
        dropLon: number | null;
        dropApproximate: number;
        tokenExpiresAt: string | null;
        deliveredAt: string | null;
        updatedAt: string;
        assignmentMode: string;
        assignmentAttempt: number;
        distanceKm: number | null;
        offeredAt: string | null;
        acceptedAt: string | null;
        cityName: string;
        citySlug: string;
        warehouseId: number | null;
        warehouseCode: string | null;
        warehouseName: string | null;
        warehouseAddress: string | null;
        warehouseLat: number | null;
        warehouseLon: number | null;
      }
    | undefined;
  if (!order) return { ok: false, code: "not_found", error: "We could not find that delivery." };
  const closed =
    order.status === "delivered" ||
    order.status === "cancelled" ||
    order.deliveryStatus === "DELIVERED" ||
    order.deliveryStatus === "CANCELLED" ||
    order.deliveryStatus === "FAILED";
  if (closed) stampTrackingExpiry(order.id, order.tokenExpiresAt, order.deliveredAt || order.updatedAt);
  const tokenOk = Boolean(auth.token && auth.token === order.publicToken && !guestTokenExpired(order.id, closed, order.tokenExpiresAt, order.deliveredAt || order.updatedAt));
  const allowed = Boolean(auth.staff) || tokenOk || (auth.customerId && order.customerId === auth.customerId);
  if (!allowed) return { ok: false, code: "not_found", error: "We could not find that delivery." };
  const rider = order.riderId
    ? (sqlite
        .prepare("SELECT id, name, phone, vehicle_type as vehicleType, last_lat as lat, last_lon as lon, last_ping_at as ping FROM riders WHERE id = ?")
        .get(order.riderId) as { id: number; name: string; phone: string; vehicleType: string; lat: number | null; lon: number | null; ping: string | null } | undefined)
    : undefined;
  const deliveryEvents = sqlite
    .prepare("SELECT status, note, created_at as at FROM delivery_events WHERE order_id = ? ORDER BY id")
    .all(orderId) as { status: string; note: string; at: string }[];
  const commerceEvents = sqlite
    .prepare("SELECT status, note, created_at as at FROM order_events WHERE order_id = ? ORDER BY id")
    .all(orderId) as { status: string; note: string; at: string }[];
  const timeline = [...commerceEvents, ...deliveryEvents].sort((a, b) => a.at.localeCompare(b.at) || 0);
  const from = point(rider?.lat ?? null, rider?.lon ?? null);
  const toWarehouse = ["ASSIGNED", "ACCEPTED", "AT_WAREHOUSE"].includes(order.deliveryStatus);
  const toDrop = order.deliveryStatus === "PICKED_UP" || order.deliveryStatus === "OUT_FOR_DELIVERY";
  const minutes = legMinutes({
    from,
    to: toDrop ? point(order.dropLat, order.dropLon) : point(order.warehouseLat, order.warehouseLon),
    vehicle: order.vehicleClass || rider?.vehicleType || "bike",
    cityId: order.cityId,
  });
  const locationVisible = !closed;
  const riderLocation = locationVisible && rider?.lat != null && rider.lon != null && rider.ping ? { lat: rider.lat, lon: rider.lon, at: rider.ping } : null;
  const customerOwns = Boolean(auth.customerId && order.customerId && auth.customerId === order.customerId);
  const card = loadOrderCard(order.id, { absoluteImages: true });
  const facing = facingStatusForOrderId(order.id, "en");
  const data: TrackPayload = {
    id: order.id,
    number: order.number,
    itemsSummary: card.itemsSummary,
    etaText: facing?.etaText || "",
    isLate: Boolean(facing?.isLate),
    items: card.items.map((item) => ({ name: item.name, imageUrl: item.imageUrl, qty: item.qty, price: item.price })),
    status:
      order.status === "cancelled" || order.deliveryStatus === "CANCELLED"
        ? "cancelled"
        : order.status === "delivered" || order.deliveryStatus === "DELIVERED"
          ? "delivered"
          : order.status,
    deliveryStatus: order.deliveryStatus,
    cityName: order.cityName,
    citySlug: order.citySlug,
    placedAt: order.placedAt,
    etaMinutes: minutes ?? order.etaMinutes,
    vehicleClass: order.vehicleClass,
    riderName: rider?.name || "",
    vehicleType: rider?.vehicleType || "",
    location: riderLocation ? { lat: riderLocation.lat, lon: riderLocation.lon, updatedAt: riderLocation.at } : null,
    riderLocation,
    locationVisible,
    warehouse: order.warehouseId
      ? {
          id: order.warehouseId,
          code: order.warehouseCode || "",
          name: order.warehouseName || "",
          address: order.warehouseAddress || "",
          lat: order.warehouseLat,
          lon: order.warehouseLon,
        }
      : null,
    drop: {
      lat: order.dropLat,
      lon: order.dropLon,
      address: [order.address, order.area, order.landmark, order.pincode].filter(Boolean).join(", "),
      approximate: order.dropApproximate !== 0,
    },
    rider: rider ? { id: rider.id, name: rider.name, phone: locationVisible ? rider.phone : null, vehicleType: rider.vehicleType } : null,
    assignment: order.assignmentMode
      ? {
          mode: order.assignmentMode,
          attempt: order.assignmentAttempt,
          distanceKm: order.distanceKm,
          offeredAt: order.offeredAt,
          acceptedAt: order.acceptedAt,
        }
      : null,
    timeline,
    pod: order.podVerifiedAt ? { recipient: order.podRecipient, note: order.podNote, photoUrl: order.podPhoto ? `/api/v1/pod/${order.id}` : "", verifiedAt: order.podVerifiedAt } : null,
    failureReason: order.deliveryStatus === "FAILED" ? order.failureReason : "",
  };
  if (toWarehouse) data.etaToWarehouseMinutes = minutes;
  if (toDrop) data.etaToDropMinutes = minutes;
  if (customerOwns && order.deliveryStatus === "OUT_FOR_DELIVERY") {
    const { revealPodOtp } = require("./pod-security") as typeof import("./pod-security");
    const otp = revealPodOtp(order.id);
    if (otp) data.deliveryOtp = otp;
  }
  return { ok: true, data };
}

export function trackingTokenDays(): number {
  const value = intSetting("tracking_token_days_after_close", 7);
  return value > 0 ? value : 7;
}

export function stampTrackingExpiry(orderId: number, existing?: string | null, closedAt?: string | null): void {
  const cols = new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  if (!cols.has("public_token_expires_at")) return;
  if (existing) return;
  const start = closedAt && Number.isFinite(Date.parse(closedAt)) ? Date.parse(closedAt) : Date.now();
  const expires = new Date(start + trackingTokenDays() * 24 * 60 * 60 * 1000).toISOString();
  getSqlite().prepare("UPDATE orders SET public_token_expires_at = ? WHERE id = ? AND (public_token_expires_at IS NULL OR public_token_expires_at = '')").run(expires, orderId);
}

function guestTokenExpired(orderId: number, closed: boolean, expiresAt: string | null, closedAt: string | null): boolean {
  if (!closed) return false;
  stampTrackingExpiry(orderId, expiresAt, closedAt);
  const row = getSqlite().prepare("SELECT public_token_expires_at as expiresAt FROM orders WHERE id = ?").get(orderId) as { expiresAt: string | null } | undefined;
  return Boolean(row?.expiresAt && row.expiresAt <= nowIso());
}

export function deliveryTimeline(orderId: number): { status: string; note: string; actor: string; at: string }[] {
  return getSqlite()
    .prepare("SELECT status, note, actor, created_at as at FROM delivery_events WHERE order_id = ? ORDER BY id")
    .all(orderId) as { status: string; note: string; actor: string; at: string }[];
}
