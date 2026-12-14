import { randomInt, timingSafeEqual } from "node:crypto";
import { otpDevMode } from "./auth";
import { getSqlite, nowIso } from "./db";
import { canCarry, etaMinutes, isVehicle, pickRider, saveOrderPlan } from "./fleet";
import { storeMedia } from "./media";
import { scheduleOrderStatusPush, scheduleRiderAssignmentPush } from "./push";
import { loadRider } from "./rider-auth";

export const DELIVERY_FLOW = ["ASSIGNED", "ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"] as const;
export type DeliveryStatus = (typeof DELIVERY_FLOW)[number];

const RIDER_NEXT: Record<string, DeliveryStatus[]> = {
  ASSIGNED: ["ACCEPTED", "FAILED"],
  ACCEPTED: ["PICKED_UP", "FAILED"],
  PICKED_UP: ["OUT_FOR_DELIVERY", "FAILED"],
  OUT_FOR_DELIVERY: ["FAILED"],
};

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

function mirrorCommerce(orderId: number, deliveryStatus: DeliveryStatus) {
  const sqlite = getSqlite();
  const now = nowIso();
  if (deliveryStatus === "OUT_FOR_DELIVERY") {
    const updated = sqlite
      .prepare("UPDATE orders SET status = 'out_for_delivery', updated_at = ? WHERE id = ? AND status IN ('placed', 'confirmed', 'quote')")
      .run(now, orderId);
    if (updated.changes > 0) scheduleOrderStatusPush(orderId, "out_for_delivery");
  }
  if (deliveryStatus === "DELIVERED") {
    const updated = sqlite
      .prepare(
        `UPDATE orders SET status = 'delivered',
         payment_status = CASE WHEN payment_method = 'cod' THEN 'paid' ELSE payment_status END,
         updated_at = ? WHERE id = ? AND status != 'cancelled'`,
      )
      .run(now, orderId);
    if (updated.changes > 0) scheduleOrderStatusPush(orderId, "delivered");
  }
}

type OrderRow = {
  id: number;
  number: string;
  cityId: number;
  status: string;
  deliveryStatus: string;
  riderId: number | null;
  warehouseId: number | null;
  loadGrams: number;
  vehicleClass: string;
  podOtp: string;
  failureReason: string;
};

function readOrder(orderId: number): OrderRow | undefined {
  return getSqlite()
    .prepare(
      `SELECT id, number, city_id as cityId, status, delivery_status as deliveryStatus, delivery_rider_id as riderId,
              warehouse_id as warehouseId, load_grams as loadGrams, vehicle_class as vehicleClass,
              pod_otp as podOtp, failure_reason as failureReason
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as OrderRow | undefined;
}

export function assignRider(orderId: number, riderId: number, actor: string, mode: "manual" | "auto"): { ok: true; riderName: string } | { ok: false; error: string } {
  const plan = saveOrderPlan(orderId);
  if (!plan) return { ok: false, error: "Order not found." };
  const order = readOrder(orderId);
  if (!order) return { ok: false, error: "Order not found." };
  if (order.status === "cancelled" || order.status === "delivered" || order.deliveryStatus === "DELIVERED") {
    return { ok: false, error: "This order is already finished." };
  }
  if (order.deliveryStatus && !["", "ASSIGNED", "ACCEPTED", "FAILED"].includes(order.deliveryStatus)) {
    return { ok: false, error: "Unassign is only available before pickup. Mark the delivery failed first." };
  }
  const rider = loadRider(riderId);
  if (!rider || !rider.active) return { ok: false, error: "That rider is not active." };
  if (rider.cityId !== plan.cityId) return { ok: false, error: "Rider must be assigned in the same city as the order." };
  if (!canCarry(rider.vehicleType, rider.maxLoadKg, plan.kg)) {
    return { ok: false, error: `This load needs a ${plan.vehicle} (${formatLoad(plan.kg)}). That rider cannot carry it.` };
  }
  if (mode === "auto" && !rider.online) return { ok: false, error: "Auto-assign only uses riders who are online." };
  const sqlite = getSqlite();
  sqlite
    .prepare(
      `UPDATE orders SET delivery_rider_id = ?, delivery_status = 'ASSIGNED', failure_reason = '', warehouse_id = ?, updated_at = ? WHERE id = ?`,
    )
    .run(riderId, plan.warehouseId, nowIso(), orderId);
  const note = mode === "auto" ? `Auto-assigned ${rider.name}` : `Assigned ${rider.name}${rider.online ? "" : " (offline)"}`;
  addEvent(orderId, "ASSIGNED", note, actor, riderId);
  scheduleRiderAssignmentPush(orderId, riderId);
  return { ok: true, riderName: rider.name };
}

function formatLoad(kg: number): string {
  return kg >= 10 ? `${Math.round(kg)} kg` : `${kg.toFixed(1)} kg`;
}

export function autoAssignRider(orderId: number, actor: string): { ok: true; riderId: number; riderName: string } | { ok: false; error: string } {
  const plan = saveOrderPlan(orderId);
  if (!plan) return { ok: false, error: "Order not found." };
  const rider = pickRider({ cityId: plan.cityId, loadKg: plan.kg, warehouseId: plan.warehouseId, onlineOnly: true });
  if (!rider) return { ok: false, error: "No online rider in this city has enough load capacity." };
  const assigned = assignRider(orderId, rider.id, actor, "auto");
  if (!assigned.ok) return assigned;
  return { ok: true, riderId: rider.id, riderName: assigned.riderName };
}

export function transitionDelivery(
  orderId: number,
  riderId: number,
  next: DeliveryStatus,
  input: { reason?: string; actor: string },
): { ok: true } | { ok: false; error: string } {
  if (next === "DELIVERED") return { ok: false, error: "Delivered orders need a photo and the delivery OTP." };
  if (next === "ASSIGNED") return { ok: false, error: "Assignment is done from dispatch." };
  const order = readOrder(orderId);
  if (!order) return { ok: false, error: "Order not found." };
  if (order.riderId !== riderId) return { ok: false, error: "This order is not assigned to you." };
  const allowed = RIDER_NEXT[order.deliveryStatus] || [];
  if (!allowed.includes(next)) return { ok: false, error: "That status change is not available." };
  const reason = (input.reason || "").trim().slice(0, 300);
  if (next === "FAILED" && reason.length < 3) return { ok: false, error: "Add a failure reason." };
  const sqlite = getSqlite();
  const now = nowIso();
  if (next === "OUT_FOR_DELIVERY") {
    const otp = String(randomInt(1000, 10000));
    sqlite
      .prepare("UPDATE orders SET delivery_status = ?, pod_otp = ?, failure_reason = '', updated_at = ? WHERE id = ?")
      .run(next, otp, now, orderId);
  } else if (next === "FAILED") {
    sqlite.prepare("UPDATE orders SET delivery_status = ?, failure_reason = ?, updated_at = ? WHERE id = ?").run(next, reason, now, orderId);
  } else {
    sqlite.prepare("UPDATE orders SET delivery_status = ?, updated_at = ? WHERE id = ?").run(next, now, orderId);
  }
  addEvent(orderId, next, next === "FAILED" ? reason : "", input.actor, riderId);
  mirrorCommerce(orderId, next);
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
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const order = readOrder(input.orderId);
  if (!order) return { ok: false, error: "Order not found." };
  if (order.riderId !== input.riderId) return { ok: false, error: "This order is not assigned to you." };
  if (order.deliveryStatus !== "OUT_FOR_DELIVERY") return { ok: false, error: "Start the drop before collecting proof of delivery." };
  const recipient = input.recipient.trim().slice(0, 80);
  if (recipient.length < 2) return { ok: false, error: "Add the recipient's name." };
  const otp = input.otp.replace(/\D/g, "");
  if (!codesMatch(otp, order.podOtp)) return { ok: false, error: "That delivery OTP does not match." };
  let photoUrl = "";
  try {
    const stored = await storeMedia({ bytes: input.photo.bytes, contentType: input.photo.contentType, folder: "pod", filename: input.photo.filename });
    photoUrl = stored.url;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not store the photo." };
  }
  const now = nowIso();
  getSqlite()
    .prepare(
      `UPDATE orders SET delivery_status = 'DELIVERED', pod_photo_url = ?, pod_recipient = ?, pod_note = ?,
       pod_verified_at = ?, failure_reason = '', updated_at = ? WHERE id = ?`,
    )
    .run(photoUrl, recipient, input.note.trim().slice(0, 300), now, now, input.orderId);
  addEvent(input.orderId, "DELIVERED", `POD ${recipient}`, input.actor, input.riderId);
  mirrorCommerce(input.orderId, "DELIVERED");
  return { ok: true };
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

function refreshEtaForRider(riderId: number): number | null {
  const sqlite = getSqlite();
  const rider = sqlite.prepare("SELECT last_lat as lat, last_lon as lon FROM riders WHERE id = ?").get(riderId) as { lat: number | null; lon: number | null } | undefined;
  const jobs = sqlite
    .prepare(
      `SELECT o.id, o.delivery_status as deliveryStatus, w.lat, w.lon
       FROM orders o LEFT JOIN warehouses w ON w.id = o.warehouse_id
       WHERE o.delivery_rider_id = ? AND o.delivery_status IN ('ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'OUT_FOR_DELIVERY')`,
    )
    .all(riderId) as { id: number; deliveryStatus: string; lat: number | null; lon: number | null }[];
  const from = rider?.lat != null && rider.lon != null ? { lat: rider.lat, lon: rider.lon } : null;
  let last: number | null = null;
  for (const job of jobs) {
    const to = job.lat != null && job.lon != null ? { lat: job.lat, lon: job.lon } : null;
    const minutes = etaMinutes(from, to, job.deliveryStatus === "OUT_FOR_DELIVERY" ? "drop" : "pickup");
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
}): { ok: true } | { ok: false; error: string } {
  const rider = loadRider(input.riderId);
  if (!rider) return { ok: false, error: "Rider not found." };
  const vehicle = input.vehicleType ?? rider.vehicleType;
  if (!isVehicle(vehicle)) return { ok: false, error: "Choose a vehicle type." };
  const maxLoadKg = input.maxLoadKg ?? rider.maxLoadKg;
  if (!Number.isFinite(maxLoadKg) || maxLoadKg < 1 || maxLoadKg > 20000) return { ok: false, error: "Max load must be between 1 and 20000 kg." };
  const cityId = input.cityId === undefined ? rider.cityId : input.cityId;
  const warehouseId = input.warehouseId === undefined ? rider.warehouseId : input.warehouseId;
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
  return { ok: true };
}

export type RiderJob = {
  id: number;
  number: string;
  deliveryStatus: string;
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
};

export function listRiderJobs(riderId: number): RiderJob[] {
  const rider = loadRider(riderId);
  if (!rider) return [];
  const sqlite = getSqlite();
  const orders = sqlite
    .prepare(
      `SELECT o.id, o.number, o.delivery_status as deliveryStatus, o.guest_name as customerName, o.guest_phone as phone,
              o.address_line as address, o.area, o.pincode, o.landmark, o.load_grams as loadGrams, o.vehicle_class as vehicleClass,
              o.eta_minutes as etaMinutes, o.failure_reason as failureReason,
              COALESCE(w.name, '') as pickupName, COALESCE(w.address, '') as pickupAddress
       FROM orders o LEFT JOIN warehouses w ON w.id = o.warehouse_id
       WHERE o.delivery_rider_id = ? AND o.delivery_status IN ('ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'FAILED', 'DELIVERED')
       ORDER BY CASE o.delivery_status WHEN 'OUT_FOR_DELIVERY' THEN 0 WHEN 'PICKED_UP' THEN 1 WHEN 'ACCEPTED' THEN 2 WHEN 'ASSIGNED' THEN 3 ELSE 4 END, o.id DESC
       LIMIT 40`,
    )
    .all(riderId) as {
      id: number;
      number: string;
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
    }[];
  return orders.map((order) => {
    const items = sqlite.prepare("SELECT name, qty FROM order_items WHERE order_id = ?").all(order.id) as { name: string; qty: number }[];
    const vehicle = isVehicle(order.vehicleClass) ? order.vehicleClass : rider.vehicleType;
    return {
      id: order.id,
      number: order.number,
      deliveryStatus: order.deliveryStatus,
      customerName: order.customerName,
      phone: order.phone,
      dropAddress: [order.address, order.area, order.landmark, order.pincode].filter(Boolean).join(", "),
      pincode: order.pincode,
      pickupName: order.pickupName,
      pickupAddress: order.pickupAddress,
      items,
      loadGrams: order.loadGrams,
      vehicleClass: vehicle,
      fits: canCarry(rider.vehicleType, rider.maxLoadKg, order.loadGrams / 1000),
      etaMinutes: order.etaMinutes,
      failureReason: order.failureReason,
    };
  });
}

export type TrackPayload = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  cityName: string;
  placedAt: string;
  etaMinutes: number | null;
  vehicleClass: string;
  riderName: string;
  vehicleType: string;
  location: { lat: number; lon: number; updatedAt: string } | null;
  timeline: { status: string; note: string; at: string }[];
  pod: { recipient: string; note: string; photoUrl: string; verifiedAt: string } | null;
  failureReason: string;
};

export function trackingPayload(orderId: number, auth: { token?: string; customerId?: number | null; staff?: boolean }): { ok: true; data: TrackPayload } | { ok: false; code: string; error: string } {
  const sqlite = getSqlite();
  const order = sqlite
    .prepare(
      `SELECT o.id, o.number, o.status, o.delivery_status as deliveryStatus, o.public_token as publicToken, o.customer_id as customerId,
              o.created_at as placedAt, o.eta_minutes as etaMinutes, o.vehicle_class as vehicleClass, o.failure_reason as failureReason,
              o.pod_recipient as podRecipient, o.pod_note as podNote, o.pod_photo_url as podPhoto, o.pod_verified_at as podVerifiedAt,
              o.delivery_rider_id as riderId, c.name as cityName
       FROM orders o JOIN cities c ON c.id = o.city_id WHERE o.id = ?`,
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
        riderId: number | null;
        cityName: string;
      }
    | undefined;
  if (!order) return { ok: false, code: "not_found", error: "We could not find that delivery." };
  const allowed = Boolean(auth.staff) || (auth.token && auth.token === order.publicToken) || (auth.customerId && order.customerId === auth.customerId);
  if (!allowed) return { ok: false, code: "not_found", error: "We could not find that delivery." };
  const rider = order.riderId
    ? (sqlite.prepare("SELECT name, vehicle_type as vehicleType, last_lat as lat, last_lon as lon, last_ping_at as ping FROM riders WHERE id = ?").get(order.riderId) as
        | { name: string; vehicleType: string; lat: number | null; lon: number | null; ping: string | null }
        | undefined)
    : undefined;
  const events = sqlite
    .prepare("SELECT status, note, created_at as at FROM delivery_events WHERE order_id = ? ORDER BY id")
    .all(orderId) as { status: string; note: string; at: string }[];
  const timeline = events.length
    ? events
    : (sqlite.prepare("SELECT status, note, created_at as at FROM order_events WHERE order_id = ? ORDER BY id").all(orderId) as { status: string; note: string; at: string }[]);
  return {
    ok: true,
    data: {
      id: order.id,
      number: order.number,
      status: order.status,
      deliveryStatus: order.deliveryStatus,
      cityName: order.cityName,
      placedAt: order.placedAt,
      etaMinutes: order.etaMinutes,
      vehicleClass: order.vehicleClass,
      riderName: rider?.name || "",
      vehicleType: rider?.vehicleType || "",
      location: rider?.lat != null && rider.lon != null && rider.ping ? { lat: rider.lat, lon: rider.lon, updatedAt: rider.ping } : null,
      timeline,
      pod: order.podVerifiedAt
        ? { recipient: order.podRecipient, note: order.podNote, photoUrl: order.podPhoto, verifiedAt: order.podVerifiedAt }
        : null,
      failureReason: order.deliveryStatus === "FAILED" ? order.failureReason : "",
    },
  };
}

export function deliveryTimeline(orderId: number): { status: string; note: string; actor: string; at: string }[] {
  return getSqlite()
    .prepare("SELECT status, note, actor, created_at as at FROM delivery_events WHERE order_id = ? ORDER BY id")
    .all(orderId) as { status: string; note: string; actor: string; at: string }[];
}
