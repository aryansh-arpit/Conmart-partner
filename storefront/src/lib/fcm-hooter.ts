import { getSqlite, nowIso } from "./db";
import { fcmSendReady, sendFcmData } from "./fcm";
import { forgetFcmToken, riderHasFcmHooter } from "./fcm-tokens";
import { intSetting } from "./settings";

export type RiderStopReason = "accepted" | "rejected" | "expired" | "reassigned" | "cancelled";
export type StaffStopReason = "accepted" | "confirmed" | "cancelled" | "handled";

type OrderHooterRow = {
  id: number;
  number: string;
  status: string;
  cityId: number;
  storeId: number | null;
  cityName: string;
  citySlug: string;
  riderId: number | null;
  assignmentMode: string;
  assignmentAttempt: number;
  offeredAt: string | null;
  updatedAt: string;
  createdAt: string;
  offerExpiresAt: string | null;
  deliveryStatus: string;
};

type DeviceRow = { token: string; staffId: number | null; riderId: number | null; storeId: number; cityId: number };

let chain: Promise<void> = Promise.resolve();
const lastStaffHooterAt = new Map<number, number>();

function enqueue(task: () => Promise<void>): void {
  chain = chain
    .catch(() => undefined)
    .then(task)
    .catch((error) => {
      console.error(`[fcm] ${error instanceof Error ? error.message.slice(0, 180) : "send failed"}`);
    });
}

export function flushHooterPushes(): Promise<void> {
  return chain.catch(() => undefined);
}

function loadOrder(orderId: number): OrderHooterRow | undefined {
  return getSqlite()
    .prepare(
      `SELECT o.id, o.number, o.status, o.city_id as cityId, o.store_id as storeId, c.name as cityName, c.slug as citySlug,
              o.delivery_rider_id as riderId, o.assignment_mode as assignmentMode, o.assignment_attempt as assignmentAttempt,
              o.offered_at as offeredAt, o.updated_at as updatedAt, o.created_at as createdAt,
              o.offer_expires_at as offerExpiresAt, o.delivery_status as deliveryStatus
       FROM orders o JOIN cities c ON c.id = o.city_id WHERE o.id = ?`,
    )
    .get(orderId) as OrderHooterRow | undefined;
}

function assignedAtOf(order: OrderHooterRow): string {
  return order.offeredAt || order.updatedAt || order.createdAt;
}

/** Desk/admin staff alerts stay open for placed orders and confirmed/packing orders with no rider. */
export function staffHooterStillOpen(order: { status: string; riderId: number | null }): boolean {
  if (order.status === "placed") return true;
  if ((order.status === "confirmed" || order.status === "packing" || order.status === "packed") && !(order.riderId && order.riderId > 0)) return true;
  return false;
}

function unassignedRingMs(): number {
  const minutes = intSetting("unassigned_alert_ring_minutes", 10);
  return (minutes > 0 && minutes <= 180 ? minutes : 10) * 60 * 1000;
}

export function riderAlertId(orderId: number, attempt: number): string {
  return `rider-${orderId}-${attempt}`;
}

export function staffAlertId(orderId: number): string {
  return `staff-${orderId}`;
}

function remainingOfferSec(expiresAt: string | null): number | null {
  if (!expiresAt) return 60;
  const ms = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.max(1, Math.ceil(ms / 1000));
}

function stringifyData(data: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) out[key] = String(value);
  return out;
}

export function buildRiderStartPayload(order: OrderHooterRow, serverTime: string): { data: Record<string, string>; ttlSec: number } | null {
  const ttlSec = remainingOfferSec(order.assignmentMode === "auto" ? order.offerExpiresAt : null);
  if (ttlSec == null) return null;
  if (order.assignmentMode === "auto" && order.offerExpiresAt && order.offerExpiresAt <= serverTime) return null;
  return {
    ttlSec: order.assignmentMode === "auto" ? ttlSec : 60,
    data: stringifyData({
      schemaVersion: "2",
      type: "rider_hooter_start",
      alertId: riderAlertId(order.id, order.assignmentAttempt || 1),
      orderId: String(order.id),
      orderNumber: order.number,
      citySlug: order.citySlug,
      channelId: "rider_hooter",
      sound: "hooter_rider",
      assignedAt: assignedAtOf(order),
      offerExpiresAt: order.offerExpiresAt || "",
      serverTime,
      maxRingSec: "90",
      title: `New delivery order ${order.number}`,
      body: `${order.cityName} · Tap to accept or reject`,
    }),
  };
}

export function buildRiderStopPayload(order: OrderHooterRow, attempt: number, reason: RiderStopReason, serverTime: string): { data: Record<string, string>; ttlSec: number } {
  return {
    ttlSec: 120,
    data: stringifyData({
      schemaVersion: "2",
      type: "rider_hooter_stop",
      alertId: riderAlertId(order.id, attempt),
      orderId: String(order.id),
      citySlug: order.citySlug,
      reason,
      serverTime,
    }),
  };
}

export function buildStaffStartPayload(order: OrderHooterRow, serverTime: string): { data: Record<string, string>; ttlSec: number } {
  return {
    ttlSec: 300,
    data: stringifyData({
      schemaVersion: "2",
      type: "staff_hooter_start",
      alertId: staffAlertId(order.id),
      orderId: String(order.id),
      orderNumber: order.number,
      citySlug: order.citySlug,
      channelId: "staff_hooter",
      sound: "hooter_order",
      serverTime,
      maxRingSec: "180",
      title: `New order ${order.number}`,
      body: `${order.cityName} · Tap Stop to silence or open to handle`,
    }),
  };
}

export function buildStaffStopPayload(order: OrderHooterRow, reason: StaffStopReason, serverTime: string): { data: Record<string, string>; ttlSec: number } {
  return {
    ttlSec: 300,
    data: stringifyData({
      schemaVersion: "2",
      type: "staff_hooter_stop",
      alertId: staffAlertId(order.id),
      orderId: String(order.id),
      citySlug: order.citySlug,
      reason,
      serverTime,
    }),
  };
}

function staffSessionLive(staffId: number): boolean {
  const staff = getSqlite().prepare("SELECT active FROM staff WHERE id = ?").get(staffId) as { active: number } | undefined;
  if (!staff || staff.active !== 1) return false;
  const session = getSqlite()
    .prepare("SELECT 1 as n FROM staff_sessions WHERE staff_id = ? AND expires_at > ? LIMIT 1")
    .get(staffId, nowIso()) as { n: number } | undefined;
  return Boolean(session);
}

function riderSessionLive(riderId: number): boolean {
  const rider = getSqlite().prepare("SELECT active FROM riders WHERE id = ?").get(riderId) as { active: number } | undefined;
  if (!rider || rider.active !== 1) return false;
  const session = getSqlite()
    .prepare("SELECT 1 as n FROM rider_sessions WHERE rider_id = ? AND expires_at > ? LIMIT 1")
    .get(riderId, nowIso()) as { n: number } | undefined;
  return Boolean(session);
}

function riderDevices(riderId: number): DeviceRow[] {
  if (!riderSessionLive(riderId)) return [];
  return getSqlite()
    .prepare(
      `SELECT token, staff_id as staffId, rider_id as riderId, store_id as storeId, city_id as cityId
       FROM fcm_push_tokens WHERE app = 'rider' AND rider_id = ? AND hooter_capable = 1 ORDER BY id`,
    )
    .all(riderId) as DeviceRow[];
}

function staffDevicesFor(order: OrderHooterRow): DeviceRow[] {
  const rows = getSqlite()
    .prepare(
      `SELECT token, staff_id as staffId, rider_id as riderId, store_id as storeId, city_id as cityId
       FROM fcm_push_tokens WHERE app = 'admin' AND hooter_capable = 1 ORDER BY id`,
    )
    .all() as DeviceRow[];
  return rows.filter((row) => {
    if (row.staffId == null || !staffSessionLive(row.staffId)) return false;
    if (row.storeId > 0) return order.storeId === row.storeId;
    if (row.cityId > 0) return order.cityId === row.cityId;
    return true;
  });
}

async function sendTo(devices: DeviceRow[], payload: { data: Record<string, string>; ttlSec: number }): Promise<void> {
  if (!fcmSendReady()) return;
  for (const device of devices) {
    const result = await sendFcmData({ token: device.token, data: payload.data, ttlSec: payload.ttlSec });
    if (result.unregistered) forgetFcmToken(device.token);
  }
}

function lastAttemptFor(orderId: number, riderId: number): number {
  const row = getSqlite()
    .prepare("SELECT attempt FROM rider_offers WHERE order_id = ? AND rider_id = ? ORDER BY id DESC LIMIT 1")
    .get(orderId, riderId) as { attempt: number } | undefined;
  return row?.attempt || 1;
}

export async function deliverRiderHooterStart(orderId: number, riderId: number): Promise<Record<string, string> | null> {
  if (!fcmSendReady()) return null;
  const order = loadOrder(orderId);
  if (!order || order.riderId !== riderId || order.deliveryStatus !== "ASSIGNED" || order.status === "cancelled") return null;
  const payload = buildRiderStartPayload(order, nowIso());
  if (!payload) return null;
  await sendTo(riderDevices(riderId), payload);
  return payload.data;
}

export async function deliverRiderHooterStop(orderId: number, riderId: number, reason: RiderStopReason, attempt?: number): Promise<Record<string, string> | null> {
  if (!fcmSendReady()) return null;
  const order = loadOrder(orderId);
  if (!order || !riderId) return null;
  const payload = buildRiderStopPayload(order, attempt || lastAttemptFor(orderId, riderId), reason, nowIso());
  await sendTo(riderDevices(riderId), payload);
  return payload.data;
}

export async function deliverStaffHooterStart(orderId: number): Promise<Record<string, string> | null> {
  if (!fcmSendReady()) return null;
  const order = loadOrder(orderId);
  if (!order || !staffHooterStillOpen(order)) return null;
  const payload = buildStaffStartPayload(order, nowIso());
  await sendTo(staffDevicesFor(order), payload);
  lastStaffHooterAt.set(orderId, Date.now());
  return payload.data;
}

export async function deliverStaffHooterStop(orderId: number, reason: StaffStopReason): Promise<Record<string, string> | null> {
  if (!fcmSendReady()) return null;
  const order = loadOrder(orderId);
  if (!order) return null;
  if (staffHooterStillOpen(order) && reason !== "cancelled") return null;
  const payload = buildStaffStopPayload(order, reason, nowIso());
  await sendTo(staffDevicesFor(order), payload);
  lastStaffHooterAt.delete(orderId);
  return payload.data;
}

export function scheduleRiderHooterStart(orderId: number, riderId: number): void {
  try {
    enqueue(() => deliverRiderHooterStart(orderId, riderId).then(() => undefined));
  } catch (error) {
    console.error(`[fcm] ${error instanceof Error ? error.message.slice(0, 180) : "schedule failed"}`);
  }
}

export function scheduleRiderHooterStop(orderId: number, riderId: number, reason: RiderStopReason, attempt?: number): void {
  try {
    enqueue(() => deliverRiderHooterStop(orderId, riderId, reason, attempt).then(() => undefined));
  } catch (error) {
    console.error(`[fcm] ${error instanceof Error ? error.message.slice(0, 180) : "schedule failed"}`);
  }
}

export function scheduleStaffHooterStart(orderId: number): void {
  try {
    enqueue(() => deliverStaffHooterStart(orderId).then(() => undefined));
  } catch (error) {
    console.error(`[fcm] ${error instanceof Error ? error.message.slice(0, 180) : "schedule failed"}`);
  }
}

export function scheduleStaffHooterStop(orderId: number, reason: StaffStopReason): void {
  try {
    enqueue(() => deliverStaffHooterStop(orderId, reason).then(() => undefined));
  } catch (error) {
    console.error(`[fcm] ${error instanceof Error ? error.message.slice(0, 180) : "schedule failed"}`);
  }
}

export function scheduleStaffHooterStopIfPlaced(orderId: number, previousStatus: string, nextStatus: string, deskAccept = false): void {
  if (nextStatus === "cancelled") {
    scheduleStaffHooterStop(orderId, "cancelled");
    return;
  }
  if (nextStatus === "delivered") {
    scheduleStaffHooterStop(orderId, "handled");
    return;
  }
  if (previousStatus !== "placed") return;
  if (nextStatus === "placed") return;
  const order = loadOrder(orderId);
  if (order && staffHooterStillOpen(order)) return;
  if (nextStatus === "confirmed") {
    scheduleStaffHooterStop(orderId, deskAccept ? "accepted" : "confirmed");
    return;
  }
  scheduleStaffHooterStop(orderId, "handled");
}

export function scheduleStaffHooterStopIfAssigned(orderId: number): void {
  const order = loadOrder(orderId);
  if (!order || staffHooterStillOpen(order)) return;
  scheduleStaffHooterStop(orderId, "handled");
}

export function scheduleStaffHooterStartIfUnassigned(orderId: number): void {
  const order = loadOrder(orderId);
  if (!order || !staffHooterStillOpen(order)) return;
  scheduleStaffHooterStart(orderId);
}

/** Re-send staff hooter starts for unassigned confirmed/packing orders on the ringEveryMinutes cadence. */
export function sweepUnassignedStaffHooters(now = Date.now()): void {
  if (!fcmSendReady()) return;
  const rows = getSqlite()
    .prepare(
      `SELECT id FROM orders
       WHERE status IN ('confirmed', 'packing', 'packed')
         AND (delivery_rider_id IS NULL OR delivery_rider_id = 0)
         AND status NOT IN ('cancelled', 'delivered')`,
    )
    .all() as { id: number }[];
  const every = unassignedRingMs();
  for (const row of rows) {
    const last = lastStaffHooterAt.get(row.id) || 0;
    if (now - last < every) continue;
    scheduleStaffHooterStart(row.id);
  }
}

export function riderUsesFcmHooter(riderId: number): boolean {
  return fcmSendReady() && riderHasFcmHooter(riderId);
}

export function currentRiderAttempt(orderId: number, riderId: number): number {
  return lastAttemptFor(orderId, riderId);
}
