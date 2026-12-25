import { eq } from "drizzle-orm";
import { buildInvoice, isIntraState } from "./admin-phase1";
import { getDb, getSqlite, nowIso } from "./db";
import { seedPincodeCentres } from "./drop-point";
import { assignRider, recordUnassigned } from "./delivery";
import { saveOrderPlan, haversineKm, orderCementBags, pickupCoords } from "./fleet";
import { audit } from "./notify";
import { markCodSettled } from "./cod-collection";
import { parseCsv } from "./tabular";
import { coupons } from "./db/schema";
import { intSetting } from "./settings";
import { assignmentPoint } from "./gps";
import { sendCampaignMessages } from "./push";
import {
  canAdvanceTask,
  cashInHand,
  incentiveForDeliveries,
  parsePincodeImport,
  payoutDue,
  rankAutoAssign,
  sellerLegal,
  summarizeGst,
  triggerMatches,
  type GstLine,
  type IncentiveRule,
  type PincodeRow,
} from "./phase23";

const ACTIVE_DELIVERY = "('ASSIGNED','ACCEPTED','AT_WAREHOUSE','PICKED_UP','OUT_FOR_DELIVERY')";

export function listCustomers(input: { q: string; cityId: number; page: number; pageSize?: number }) {
  const pageSize = input.pageSize || 25;
  const page = Math.max(1, input.page || 1);
  const q = `%${input.q.trim()}%`;
  const where = `WHERE (c.phone LIKE @q OR c.name LIKE @q OR c.email LIKE @q OR c.gstin LIKE @q)
    AND (@city = 0 OR c.city_id = @city OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.city_id = @city))`;
  const sqlite = getSqlite();
  const total = (sqlite.prepare(`SELECT COUNT(*) as n FROM customers c ${where}`).get({ q, city: input.cityId }) as { n: number }).n;
  const rows = sqlite
    .prepare(
      `SELECT c.id, c.name, c.phone, c.email, c.gstin, c.blocked,
        (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id AND o.status != 'cancelled' AND COALESCE(o.is_test,0)=0) as orders,
        (SELECT COALESCE(SUM(o.total_paise),0) FROM orders o WHERE o.customer_id = c.id AND o.status != 'cancelled' AND COALESCE(o.is_test,0)=0) as ltv,
        (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id AND o.status != 'cancelled') as lastOrder,
        COALESCE(ci.name, '') as city
       FROM customers c
       LEFT JOIN cities ci ON ci.id = COALESCE(c.city_id, (SELECT city_id FROM orders WHERE customer_id = c.id ORDER BY id DESC LIMIT 1))
       ${where}
       ORDER BY c.id DESC LIMIT @limit OFFSET @offset`,
    )
    .all({ q, city: input.cityId, limit: pageSize, offset: (page - 1) * pageSize }) as {
    id: number;
    name: string;
    phone: string;
    email: string;
    gstin: string;
    blocked: number;
    orders: number;
    ltv: number;
    lastOrder: string | null;
    city: string;
  }[];
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export function customerBundle(id: number) {
  const sqlite = getSqlite();
  const customer = sqlite.prepare("SELECT * FROM customers WHERE id = ?").get(id) as Record<string, string | number | null> | undefined;
  if (!customer) return null;
  const orders = sqlite
    .prepare(
      `SELECT id, number, status, total_paise as total, created_at as createdAt, address_line as address, area, pincode, landmark, city_id as cityId
       FROM orders WHERE customer_id = ? ORDER BY id DESC`,
    )
    .all(id) as { id: number; number: string; status: string; total: number; createdAt: string; address: string; area: string; pincode: string; landmark: string; cityId: number }[];
  const addresses = sqlite
    .prepare("SELECT id, label, line, area, pincode, landmark FROM customer_addresses WHERE customer_id = ? ORDER BY id DESC")
    .all(id) as { id: number; label: string; line: string; area: string; pincode: string; landmark: string }[];
  const khata = sqlite
    .prepare("SELECT amount_paise as amount, note, created_at as createdAt FROM khata_entries WHERE customer_id = ? ORDER BY id DESC")
    .all(id) as { amount: number; note: string; createdAt: string }[];
  const ltv = orders.filter((order) => order.status !== "cancelled").reduce((sum, order) => sum + order.total, 0);
  return { customer, orders, addresses, khata, ltv };
}

export function setCustomerBlocked(id: number, blocked: boolean, actor: string) {
  getSqlite().prepare("UPDATE customers SET blocked = ? WHERE id = ?").run(blocked ? 1 : 0, id);
  audit(null, blocked ? "customer.block" : "customer.unblock", "customer", String(id), actor);
}

export function saveCustomerNotes(id: number, notes: string) {
  getSqlite().prepare("UPDATE customers SET notes = ? WHERE id = ?").run(notes.slice(0, 2000), id);
}

export function addCustomerAddress(input: { customerId: number; label: string; line: string; area: string; pincode: string; landmark: string; cityId: number | null }) {
  if (input.line.trim().length < 4) return { ok: false as const, error: "Address is too short." };
  const sqlite = getSqlite();
  const now = nowIso();
  const count = (sqlite.prepare("SELECT COUNT(*) as n FROM customer_addresses WHERE customer_id = ?").get(input.customerId) as { n: number }).n;
  const cols = new Set((sqlite.pragma("table_info(customer_addresses)") as { name: string }[]).map((row) => row.name));
  if (cols.has("is_default")) {
    sqlite
      .prepare(
        `INSERT INTO customer_addresses (customer_id, label, line, area, pincode, landmark, city_id, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.customerId, input.label.slice(0, 40), input.line.slice(0, 240), input.area.slice(0, 80), input.pincode.replace(/\D/g, "").slice(0, 6), input.landmark.slice(0, 80), input.cityId, count === 0 ? 1 : 0, now, now);
  } else {
    sqlite
      .prepare(
        `INSERT INTO customer_addresses (customer_id, label, line, area, pincode, landmark, city_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.customerId, input.label.slice(0, 40), input.line.slice(0, 240), input.area.slice(0, 80), input.pincode.replace(/\D/g, "").slice(0, 6), input.landmark.slice(0, 80), input.cityId, now);
  }
  return { ok: true as const };
}

export function deleteCustomerAddress(id: number, customerId: number) {
  getSqlite().prepare("DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?").run(id, customerId);
}

export function listAbandonedCarts(page: number) {
  const pageSize = 25;
  const safe = Math.max(1, page || 1);
  const sqlite = getSqlite();
  const total = (
    sqlite
      .prepare(
        `SELECT COUNT(*) as n FROM (
           SELECT carts.id FROM carts JOIN cart_items ci ON ci.cart_id = carts.id AND ci.qty > 0 GROUP BY carts.id
         )`,
      )
      .get() as { n: number }
  ).n;
  const rows = sqlite
    .prepare(
      `SELECT carts.id, carts.updated_at as updatedAt, carts.customer_id as customerId,
              COALESCE(cu.name, '') as name, COALESCE(cu.phone, '') as phone,
              COUNT(ci.id) as items,
              COALESCE(SUM(ci.qty * COALESCE(cp.price_paise, v.price_paise, 0)), 0) as value,
              COALESCE(city.name, '') as city
       FROM carts
       JOIN cart_items ci ON ci.cart_id = carts.id AND ci.qty > 0
       LEFT JOIN customers cu ON cu.id = carts.customer_id
       LEFT JOIN variants v ON v.id = ci.variant_id
       LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = cu.city_id
       LEFT JOIN cities city ON city.id = COALESCE(cu.city_id, (SELECT city_id FROM orders WHERE customer_id = cu.id ORDER BY id DESC LIMIT 1))
       GROUP BY carts.id
       ORDER BY carts.updated_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(pageSize, (safe - 1) * pageSize) as {
    id: string;
    updatedAt: string;
    customerId: number | null;
    name: string;
    phone: string;
    items: number;
    value: number;
    city: string;
  }[];
  const withLines = rows.map((row) => ({
    ...row,
    lines: sqlite
      .prepare(
        `SELECT ci.qty, COALESCE(p.name, 'Item') as name FROM cart_items ci
         LEFT JOIN variants v ON v.id = ci.variant_id LEFT JOIN products p ON p.id = v.product_id
         WHERE ci.cart_id = ? AND ci.qty > 0`,
      )
      .all(row.id) as { qty: number; name: string }[],
  }));
  return { rows: withLines, total, page: safe, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export function upsertPincode(cityId: number, row: PincodeRow): { ok: true } | { ok: false; error: string } {
  const sqlite = getSqlite();
  const existing = sqlite.prepare("SELECT city_id as cityId FROM pincodes WHERE code = ?").get(row.code) as { cityId: number } | undefined;
  if (existing && existing.cityId !== cityId) return { ok: false, error: `${row.code} belongs to another city.` };
  sqlite
    .prepare(
      `INSERT INTO pincodes (city_id, code, enabled, distance_km, eta_minutes) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET city_id = excluded.city_id, enabled = excluded.enabled, distance_km = excluded.distance_km, eta_minutes = excluded.eta_minutes`,
    )
    .run(cityId, row.code, row.enabled ? 1 : 0, row.distanceKm, row.etaMinutes);
  seedPincodeCentres(sqlite);
  return { ok: true };
}

export function togglePincode(cityId: number, code: string, enabled: boolean) {
  getSqlite().prepare("UPDATE pincodes SET enabled = ? WHERE city_id = ? AND code = ?").run(enabled ? 1 : 0, cityId, code);
}

export function importCityPincodes(cityId: number, csv: string): { imported: number; errors: string[] } {
  const parsed = parsePincodeImport(parseCsv(csv));
  let imported = 0;
  const errors = [...parsed.errors];
  for (const row of parsed.ok) {
    const saved = upsertPincode(cityId, row);
    if (!saved.ok) errors.push(saved.error);
    else imported += 1;
  }
  return { imported, errors };
}

export function saveFeeSlab(input: { id?: number; cityId: number; basis: string; minValue: number; maxValue: number | null; feePaise: number; enabled: boolean }) {
  const basis = input.basis === "weight" || input.basis === "distance" ? input.basis : "order_value";
  const sqlite = getSqlite();
  if (input.id) {
    sqlite
      .prepare("UPDATE delivery_fee_slabs SET basis = ?, min_value = ?, max_value = ?, fee_paise = ?, enabled = ? WHERE id = ? AND city_id = ?")
      .run(basis, input.minValue, input.maxValue, input.feePaise, input.enabled ? 1 : 0, input.id, input.cityId);
  } else {
    sqlite
      .prepare("INSERT INTO delivery_fee_slabs (city_id, basis, min_value, max_value, fee_paise, enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?, 0)")
      .run(input.cityId, basis, input.minValue, input.maxValue, input.feePaise, input.enabled ? 1 : 0);
  }
}

export function deleteFeeSlab(id: number, cityId: number) {
  getSqlite().prepare("DELETE FROM delivery_fee_slabs WHERE id = ? AND city_id = ?").run(id, cityId);
}

export function saveDeliverySlot(input: { id?: number; cityId: number; name: string; start: string; end: string; feePaise: number; enabled: boolean }) {
  if (!input.name.trim()) return;
  const sqlite = getSqlite();
  if (input.id) {
    sqlite
      .prepare("UPDATE delivery_slots SET name = ?, start_time = ?, end_time = ?, fee_paise = ?, enabled = ? WHERE id = ? AND city_id = ?")
      .run(input.name.slice(0, 40), input.start, input.end, input.feePaise, input.enabled ? 1 : 0, input.id, input.cityId);
  } else {
    sqlite
      .prepare("INSERT INTO delivery_slots (city_id, name, start_time, end_time, fee_paise, enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?, 0)")
      .run(input.cityId, input.name.slice(0, 40), input.start, input.end, input.feePaise, input.enabled ? 1 : 0);
  }
}

export function deleteDeliverySlot(id: number, cityId: number) {
  getSqlite().prepare("DELETE FROM delivery_slots WHERE id = ? AND city_id = ?").run(id, cityId);
}

type RuleRow = {
  id: number;
  cityId: number;
  storeId: number;
  enabled: number;
  triggerStatus: string;
  maxRadiusKm: number;
  maxActiveOrders: number;
  matchVehicle: number;
  assignmentMode: string;
  proofPickup: number;
  proofDelivery: number;
  restrictPickup: number;
  requestTimeoutSec: number;
};

function mapRule(row: Record<string, unknown> | undefined): RuleRow | null {
  if (!row) return null;
  return {
    id: Number(row.id),
    cityId: Number(row.city_id),
    storeId: Number(row.store_id),
    enabled: Number(row.enabled),
    triggerStatus: String(row.trigger_status),
    maxRadiusKm: Number(row.max_radius_km),
    maxActiveOrders: Number(row.max_active_orders),
    matchVehicle: Number(row.match_vehicle),
    assignmentMode: String(row.assignment_mode),
    proofPickup: Number(row.proof_pickup),
    proofDelivery: Number(row.proof_delivery),
    restrictPickup: Number(row.restrict_pickup_before_ready),
    requestTimeoutSec: Number(row.request_timeout_sec),
  };
}

export function ruleFor(cityId: number, storeId: number): RuleRow | null {
  const sqlite = getSqlite();
  const row = sqlite
    .prepare("SELECT * FROM auto_dispatch_rules WHERE city_id = ? AND store_id IN (?, 0) ORDER BY store_id DESC LIMIT 1")
    .get(cityId, storeId || 0) as Record<string, unknown> | undefined;
  return mapRule(row);
}

export function saveAutoRule(input: {
  cityId: number;
  storeId: number;
  enabled: boolean;
  triggerStatus: string;
  maxRadiusKm: number;
  maxActiveOrders: number;
  matchVehicle: boolean;
  assignmentMode: string;
  proofPickup: boolean;
  proofDelivery: boolean;
  restrictPickup: boolean;
  requestTimeoutSec: number;
}) {
  const trigger = ["placed", "confirmed", "packed"].includes(input.triggerStatus) ? input.triggerStatus : "confirmed";
  const mode = input.assignmentMode === "send_request" ? "send_request" : "direct_assign";
  getSqlite()
    .prepare(
      `INSERT INTO auto_dispatch_rules (city_id, store_id, enabled, trigger_status, max_radius_km, max_active_orders, match_vehicle, assignment_mode, proof_pickup, proof_delivery, restrict_pickup_before_ready, request_timeout_sec, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(city_id, store_id) DO UPDATE SET
         enabled = excluded.enabled, trigger_status = excluded.trigger_status, max_radius_km = excluded.max_radius_km,
         max_active_orders = excluded.max_active_orders, match_vehicle = excluded.match_vehicle, assignment_mode = excluded.assignment_mode,
         proof_pickup = excluded.proof_pickup, proof_delivery = excluded.proof_delivery, restrict_pickup_before_ready = excluded.restrict_pickup_before_ready,
         request_timeout_sec = excluded.request_timeout_sec, updated_at = excluded.updated_at`,
    )
    .run(
      input.cityId,
      input.storeId || 0,
      input.enabled ? 1 : 0,
      trigger,
      Math.max(0, input.maxRadiusKm),
      Math.max(1, input.maxActiveOrders),
      input.matchVehicle ? 1 : 0,
      mode,
      input.proofPickup ? 1 : 0,
      input.proofDelivery ? 1 : 0,
      input.restrictPickup ? 1 : 0,
      Math.max(15, input.requestTimeoutSec || 45),
      nowIso(),
    );
}

function activeCount(riderId: number): number {
  const sqlite = getSqlite();
  const orders = (sqlite.prepare(`SELECT COUNT(*) as n FROM orders WHERE delivery_rider_id = ? AND status NOT IN ('cancelled', 'delivered') AND delivery_status IN ${ACTIVE_DELIVERY}`).get(riderId) as { n: number }).n;
  const tasks = (sqlite.prepare("SELECT COUNT(*) as n FROM delivery_tasks WHERE rider_id = ? AND status IN ('assigned', 'picked_up')").get(riderId) as { n: number }).n;
  return orders + tasks;
}

export function runAutoDispatch(orderId: number, actor: string): { ok: boolean; detail: string } {
  const sqlite = getSqlite();
  const order = sqlite
    .prepare(
      `SELECT id, city_id as cityId, store_id as storeId, status, is_test as isTest, delivery_status as deliveryStatus, warehouse_id as warehouseId
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as
    | { id: number; cityId: number; storeId: number | null; status: string; isTest: number; deliveryStatus: string; warehouseId: number | null }
    | undefined;
  if (!order) return { ok: false, detail: "Order not found." };
  if (order.status === "cancelled" || order.status === "delivered") return { ok: false, detail: "This order is finished." };
  if (order.deliveryStatus && !["", "FAILED"].includes(order.deliveryStatus)) return { ok: false, detail: "This order already has a rider." };
  const rule = ruleFor(order.cityId, order.storeId || 0);
  if (!rule || !rule.enabled) return { ok: false, detail: "Auto-assign is off for this city." };
  let fulfil = "";
  const fulfilRow = sqlite.prepare("SELECT status FROM ops_fulfilments WHERE order_id = ?").get(orderId) as { status: string } | undefined;
  fulfil = fulfilRow?.status || "";
  if (!triggerMatches(order.status, fulfil, rule.triggerStatus)) return { ok: false, detail: `Waiting until the order is ${rule.triggerStatus}.` };
  const plan = saveOrderPlan(orderId);
  if (!plan) return { ok: false, detail: "Order not found." };
  const pickup = pickupCoords(plan.warehouseId, order.cityId);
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
      .filter((rider) => Boolean(rider.isTest) === Boolean(order.isTest))
      .map((rider) => ({
        id: rider.id,
        online: Boolean(rider.online),
        active: Boolean(rider.active),
        vehicleType: rider.vehicleType,
        maxLoadKg: rider.maxLoadKg,
        lat: assignmentPoint(rider.lat, rider.lon, rider.ping, null, null)?.lat ?? null,
        lon: assignmentPoint(rider.lat, rider.lon, rider.ping, null, null)?.lon ?? null,
        activeOrders: activeCount(rider.id),
      })),
  });
  if (!choice) {
    const reason = recordUnassigned(orderId, actor);
    return { ok: false, detail: reason.note };
  }
  const mode = rule.assignmentMode === "send_request" ? "auto" : "manual";
  const assigned = assignRider(orderId, choice.id, actor, mode, { distanceKm: choice.distanceKm });
  if (!assigned.ok) return { ok: false, detail: assigned.error };
  if (mode === "auto") {
    const expires = new Date(Date.now() + Math.max(15, rule.requestTimeoutSec) * 1000).toISOString();
    sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(expires, orderId);
  }
  return { ok: true, detail: assigned.riderName };
}

export function sweepTaskOffers() {
  getSqlite()
    .prepare(
      `UPDATE delivery_tasks SET status = 'created', rider_id = NULL, assignment_mode = '', offer_expires_at = NULL, updated_at = ?
       WHERE status = 'assigned' AND assignment_mode = 'send_request' AND offer_expires_at IS NOT NULL AND offer_expires_at < ?`,
    )
    .run(nowIso(), nowIso());
}

export function createDeliveryTask(input: {
  cityId: number;
  storeId: number | null;
  warehouseId: number | null;
  pickupAddress: string;
  pickupContact: string;
  pickupPhone: string;
  dropAddress: string;
  dropContact: string;
  dropPhone: string;
  items: string;
  qty: number;
  valuePaise: number;
  instructions: string;
  loadKg: number;
}) {
  if (input.pickupAddress.trim().length < 4 || input.dropAddress.trim().length < 4) return { ok: false as const, error: "Pickup and drop-off need an address." };
  const now = nowIso();
  const inserted = getSqlite()
    .prepare(
      `INSERT INTO delivery_tasks (city_id, store_id, warehouse_id, rider_id, status, pickup_address, pickup_contact, pickup_phone, drop_address, drop_contact, drop_phone, items, qty, value_paise, instructions, load_kg, pickup_proof, delivery_proof, assignment_mode, created_at, updated_at)
       VALUES (?, ?, ?, NULL, 'created', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', ?, ?)`,
    )
    .run(
      input.cityId,
      input.storeId,
      input.warehouseId,
      input.pickupAddress.slice(0, 240),
      input.pickupContact.slice(0, 80),
      input.pickupPhone.slice(0, 20),
      input.dropAddress.slice(0, 240),
      input.dropContact.slice(0, 80),
      input.dropPhone.slice(0, 20),
      input.items.slice(0, 400),
      Math.max(1, input.qty),
      Math.max(0, input.valuePaise),
      input.instructions.slice(0, 400),
      Math.max(0, input.loadKg),
      now,
      now,
    );
  return { ok: true as const, id: Number(inserted.lastInsertRowid) };
}

export function setTaskStatus(id: number, to: string, proof: { pickup?: string; delivery?: string }): { ok: true } | { ok: false; error: string } {
  const sqlite = getSqlite();
  const task = sqlite.prepare("SELECT * FROM delivery_tasks WHERE id = ?").get(id) as Record<string, string | number | null> | undefined;
  if (!task) return { ok: false, error: "Task not found." };
  const rule = ruleFor(Number(task.city_id), Number(task.store_id || 0));
  const pickup = proof.pickup ?? String(task.pickup_proof || "");
  const delivery = proof.delivery ?? String(task.delivery_proof || "");
  const check = canAdvanceTask(String(task.status), to, { proofPickup: Boolean(rule?.proofPickup), proofDelivery: Boolean(rule?.proofDelivery) }, { pickup, delivery });
  if (!check.ok) return check;
  sqlite
    .prepare("UPDATE delivery_tasks SET status = ?, pickup_proof = ?, delivery_proof = ?, updated_at = ? WHERE id = ?")
    .run(to, pickup.slice(0, 400), delivery.slice(0, 400), nowIso(), id);
  return { ok: true };
}

export function assignTask(id: number, riderId: number, mode: "direct_assign" | "send_request"): { ok: true } | { ok: false; error: string } {
  const sqlite = getSqlite();
  const task = sqlite.prepare("SELECT id, city_id as cityId, status, load_kg as loadKg FROM delivery_tasks WHERE id = ?").get(id) as
    | { id: number; cityId: number; status: string; loadKg: number }
    | undefined;
  if (!task) return { ok: false, error: "Task not found." };
  if (!["created", "assigned"].includes(task.status)) return { ok: false, error: "This task cannot be assigned now." };
  const rider = sqlite.prepare("SELECT id, city_id as cityId, active FROM riders WHERE id = ?").get(riderId) as { id: number; cityId: number; active: number } | undefined;
  if (!rider || !rider.active || rider.cityId !== task.cityId) return { ok: false, error: "Pick an active rider in the same city." };
  const rule = ruleFor(task.cityId, 0);
  const timeout = Math.max(15, rule?.requestTimeoutSec || 45);
  const expires = mode === "send_request" ? new Date(Date.now() + timeout * 1000).toISOString() : null;
  sqlite
    .prepare("UPDATE delivery_tasks SET rider_id = ?, status = 'assigned', assignment_mode = ?, offer_expires_at = ?, updated_at = ? WHERE id = ?")
    .run(riderId, mode, expires, nowIso(), id);
  return { ok: true };
}

export function autoAssignTask(id: number): { ok: true; detail: string } | { ok: false; error: string } {
  const sqlite = getSqlite();
  const task = sqlite
    .prepare("SELECT id, city_id as cityId, warehouse_id as warehouseId, status, load_kg as loadKg FROM delivery_tasks WHERE id = ?")
    .get(id) as { id: number; cityId: number; warehouseId: number | null; status: string; loadKg: number } | undefined;
  if (!task) return { ok: false, error: "Task not found." };
  if (task.status !== "created" && task.status !== "assigned") return { ok: false, error: "This task cannot be auto-assigned." };
  const rule = ruleFor(task.cityId, 0);
  if (!rule) return { ok: false, error: "Save an auto-dispatch rule for this city first." };
  const pickup = task.warehouseId
    ? (sqlite.prepare("SELECT lat, lon FROM warehouses WHERE id = ?").get(task.warehouseId) as { lat: number | null; lon: number | null } | undefined)
    : undefined;
  const riders = sqlite
    .prepare("SELECT id, vehicle_type as vehicleType, max_load_kg as maxLoadKg, online, active, last_lat as lat, last_lon as lon, last_ping_at as ping FROM riders WHERE city_id = ? AND active = 1 AND COALESCE(is_test,0)=0")
    .all(task.cityId) as { id: number; vehicleType: string; maxLoadKg: number; online: number; active: number; lat: number | null; lon: number | null; ping: string | null }[];
  const choice = rankAutoAssign({
    loadKg: task.loadKg,
    pickup: pickup?.lat != null && pickup.lon != null ? { lat: pickup.lat, lon: pickup.lon } : null,
    maxRadiusKm: rule.maxRadiusKm,
    maxActiveOrders: rule.maxActiveOrders,
    matchVehicle: Boolean(rule.matchVehicle),
    cityId: task.cityId,
    riders: riders.map((rider) => ({
      ...rider,
      online: Boolean(rider.online),
      active: Boolean(rider.active),
      lat: assignmentPoint(rider.lat, rider.lon, rider.ping, null, null)?.lat ?? null,
      lon: assignmentPoint(rider.lat, rider.lon, rider.ping, null, null)?.lon ?? null,
      activeOrders: activeCount(rider.id),
    })),
  });
  if (!choice) return { ok: false, error: "No rider matched." };
  const mode = rule.assignmentMode === "send_request" ? "send_request" : "direct_assign";
  const assigned = assignTask(id, choice.id, mode);
  if (!assigned.ok) return assigned;
  return { ok: true, detail: `Rider ${choice.id}` };
}

export function fleetRows(cityId: number) {
  sweepTaskOffers();
  const sqlite = getSqlite();
  const riders = sqlite
    .prepare(
      `SELECT r.id, r.name, r.phone, r.vehicle_type as vehicleType, r.max_load_kg as maxLoadKg, r.online, r.active, r.city_id as cityId,
              r.last_lat as lastLat, r.last_lon as lastLon, r.last_ping_at as lastPing, r.is_test as isTest, c.name as city,
              w.lat as whLat, w.lon as whLon
       FROM riders r LEFT JOIN cities c ON c.id = r.city_id LEFT JOIN warehouses w ON w.id = r.warehouse_id
       WHERE r.active = 1 AND (? = 0 OR r.city_id = ?) ORDER BY c.name, r.name`,
    )
    .all(cityId, cityId) as {
    id: number;
    name: string;
    phone: string;
    vehicleType: string;
    maxLoadKg: number;
    online: number;
    active: number;
    cityId: number;
    lastLat: number | null;
    lastLon: number | null;
    lastPing: string | null;
    isTest: number;
    city: string;
    whLat: number | null;
    whLon: number | null;
  }[];
  return riders.map((rider) => {
    const gps = sqlite
      .prepare("SELECT lat, lon, recorded_at as at FROM rider_locations WHERE rider_id = ? ORDER BY recorded_at DESC LIMIT 1")
      .get(rider.id) as { lat: number; lon: number; at: string } | undefined;
    const lat = gps?.lat ?? rider.lastLat;
    const lon = gps?.lon ?? rider.lastLon;
    const distanceKm = lat != null && lon != null && rider.whLat != null && rider.whLon != null ? Math.round(haversineKm(lat, lon, rider.whLat, rider.whLon) * 1000) / 1000 : null;
    const busy = activeCount(rider.id);
    const state = !rider.online ? "offline" : busy > 0 ? "busy" : "online";
    return { ...rider, lat, lon, gpsAt: gps?.at || rider.lastPing, distanceKm, activeTasks: busy, state };
  });
}

export function openDispatchWork(cityId: number) {
  const sqlite = getSqlite();
  const orders = sqlite
    .prepare(
      `SELECT o.id, o.number, o.status, o.delivery_status as deliveryStatus, o.city_id as cityId, o.guest_name as name, o.total_paise as total, o.load_grams as grams, c.name as city
       FROM orders o JOIN cities c ON c.id = o.city_id
       WHERE o.status NOT IN ('cancelled', 'delivered') AND (? = 0 OR o.city_id = ?)
       ORDER BY o.id DESC LIMIT 40`,
    )
    .all(cityId, cityId) as { id: number; number: string; status: string; deliveryStatus: string; cityId: number; name: string; total: number; grams: number; city: string }[];
  const tasks = sqlite
    .prepare(
      `SELECT t.*, c.name as city FROM delivery_tasks t JOIN cities c ON c.id = t.city_id
       WHERE t.status NOT IN ('delivered', 'cancelled') AND (? = 0 OR t.city_id = ?) ORDER BY t.id DESC`,
    )
    .all(cityId, cityId) as Record<string, string | number | null>[];
  return { orders, tasks };
}

export function syncCodAndCommissions() {
  const sqlite = getSqlite();
  const now = nowIso();
  sqlite
    .prepare(
      `INSERT INTO rider_cod_entries (rider_id, order_id, task_id, kind, amount_paise, note, actor, created_at)
       SELECT o.delivery_rider_id, o.id, NULL, 'collected', o.total_paise, 'COD on delivery', 'sync', ?
       FROM orders o
       WHERE o.status = 'delivered' AND o.payment_method = 'cod' AND o.delivery_rider_id IS NOT NULL AND COALESCE(o.is_test, 0) = 0 AND o.total_paise > 0
         AND NOT EXISTS (SELECT 1 FROM rider_cod_entries e WHERE e.order_id = o.id AND e.kind = 'collected')`,
    )
    .run(now);
  const orderCols = new Set((sqlite.pragma("table_info(orders)") as { name: string }[]).map((col) => col.name));
  const attrSql = orderCols.has("kaarigar_code")
    ? `(COALESCE(o.kaarigar_code, '') != '' AND NOT EXISTS (SELECT 1 FROM kaarigar_ledger l WHERE l.order_id = o.id AND l.kind = 'commission' AND COALESCE(l.status, 'approved') = 'approved')) OR `
    : "";
  const pending = sqlite
    .prepare(
      `SELECT o.id
       FROM orders o
       WHERE o.status = 'delivered' AND COALESCE(o.is_test,0)=0
         AND (
           ${attrSql}(o.coupon_code IS NOT NULL AND EXISTS (SELECT 1 FROM kaarigar_partners p WHERE p.code = o.coupon_code COLLATE NOCASE AND p.active = 1)
               AND NOT EXISTS (SELECT 1 FROM kaarigar_ledger l WHERE l.order_id = o.id AND l.kind = 'commission' AND COALESCE(l.status, 'approved') IN ('approved', 'reversed')))
         )`,
    )
    .all() as { id: number }[];
  const { approveCommissionOnDelivery } = require("./kaarigar") as typeof import("./kaarigar");
  for (const row of pending) approveCommissionOnDelivery(row.id);
}

export function settlementRows(cityId: number) {
  syncCodAndCommissions();
  const sqlite = getSqlite();
  const riders = sqlite
    .prepare(
      `SELECT r.id, r.name, r.phone, r.city_id as cityId, r.base_rate_paise as baseRate, c.name as city
       FROM riders r LEFT JOIN cities c ON c.id = r.city_id
       WHERE r.active = 1 AND (? = 0 OR r.city_id = ?) ORDER BY c.name, r.name`,
    )
    .all(cityId, cityId) as { id: number; name: string; phone: string; cityId: number; baseRate: number; city: string }[];
  return riders.map((rider) => {
    const entries = sqlite.prepare("SELECT kind, amount_paise as amountPaise FROM rider_cod_entries WHERE rider_id = ?").all(rider.id) as { kind: string; amountPaise: number }[];
    const paid = (sqlite.prepare("SELECT COALESCE(SUM(amount_paise),0) as n FROM partner_payouts WHERE rider_id = ?").get(rider.id) as { n: number }).n;
    const deliveries = sqlite
      .prepare(
        `SELECT COALESCE(o.assignment_distance_km, 0) as km,
                COALESCE((SELECT MAX(created_at) FROM order_events WHERE order_id = o.id AND status IN ('DELIVERED','delivered')), o.updated_at) as at
         FROM orders o WHERE o.delivery_rider_id = ? AND o.status = 'delivered' AND COALESCE(o.is_test,0)=0`,
      )
      .all(rider.id) as { km: number; at: string }[];
    const rules = sqlite
      .prepare("SELECT kind, enabled, threshold, amount_paise as amountPaise, per_unit as perUnit, peak_start as peakStart, peak_end as peakEnd FROM rider_incentive_rules WHERE city_id = ?")
      .all(rider.cityId) as IncentiveRule[];
    const earned = incentiveForDeliveries({
      basePaise: rider.baseRate,
      deliveries,
      rules: rules.map((rule) => ({ ...rule, enabled: Boolean(rule.enabled), perUnit: Boolean(rule.perUnit) })),
    });
    const collected = entries.filter((entry) => entry.kind === "collected").reduce((sum, entry) => sum + entry.amountPaise, 0);
    const handed = entries.filter((entry) => entry.kind === "handover").reduce((sum, entry) => sum + entry.amountPaise, 0);
    return { ...rider, collected, handed, pendingCash: cashInHand(entries), earned: earned.total, earnedParts: earned, paid, due: payoutDue(earned.total, paid), deliveries: deliveries.length };
  });
}

export function recordHandover(riderId: number, amountPaise: number, note: string, actor: string): { ok: true } | { ok: false; error: string } {
  const settled = markCodSettled({ riderId, amountPaise, note, actor });
  if (!settled.ok) return { ok: false, error: settled.error };
  return { ok: true };
}

export function recordPartnerPayout(riderId: number, amountPaise: number, note: string, actor: string, idempotencyKey = ""): { ok: true } | { ok: false; error: string } {
  const { recordRiderPayout } = require("./rider-ledger") as typeof import("./rider-ledger");
  const key = idempotencyKey.trim() || `admin:${riderId}:${amountPaise}:${Date.now()}`;
  const saved = recordRiderPayout({ riderId, amountPaise, note, actor, idempotencyKey: key });
  if (!saved.ok) return { ok: false, error: saved.messages.en };
  audit(null, "rider.payout", "rider", String(riderId), `${amountPaise} ${note}`);
  return { ok: true };
}

export function setRiderBaseRate(riderId: number, amountPaise: number) {
  getSqlite().prepare("UPDATE riders SET base_rate_paise = ? WHERE id = ?").run(Math.max(0, amountPaise), riderId);
}

export function saveIncentive(input: { id?: number; cityId: number; kind: string; label: string; enabled: boolean; threshold: number; amountPaise: number; perUnit: boolean; peakStart: string; peakEnd: string }) {
  const kind = input.kind === "time" || input.kind === "tier" ? input.kind : "distance";
  const sqlite = getSqlite();
  if (input.id) {
    sqlite
      .prepare("UPDATE rider_incentive_rules SET kind = ?, label = ?, enabled = ?, threshold = ?, amount_paise = ?, per_unit = ?, peak_start = ?, peak_end = ? WHERE id = ? AND city_id = ?")
      .run(kind, input.label.slice(0, 80), input.enabled ? 1 : 0, input.threshold, input.amountPaise, input.perUnit ? 1 : 0, input.peakStart, input.peakEnd, input.id, input.cityId);
  } else {
    sqlite
      .prepare("INSERT INTO rider_incentive_rules (city_id, kind, label, enabled, threshold, amount_paise, per_unit, peak_start, peak_end, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(input.cityId, kind, input.label.slice(0, 80), input.enabled ? 1 : 0, input.threshold, input.amountPaise, input.perUnit ? 1 : 0, input.peakStart, input.peakEnd, nowIso());
  }
}

export function deleteIncentive(id: number, cityId: number) {
  getSqlite().prepare("DELETE FROM rider_incentive_rules WHERE id = ? AND city_id = ?").run(id, cityId);
}

export function deviceCount(citySlug: string): number {
  const slug = citySlug.trim().toLowerCase();
  const row = getSqlite()
    .prepare("SELECT COUNT(*) as n FROM push_tokens WHERE app = 'customer' AND (? = '' OR city_slug = ?)")
    .get(slug, slug) as { n: number };
  return row.n;
}

export async function logPushCampaign(input: { title: string; body: string; citySlug: string; targetKind: string; targetValue: string; dryRun: boolean; testToken: string }): Promise<{ status: string; note: string; devices: number }> {
  const citySlug = input.citySlug.trim().toLowerCase();
  const devices = deviceCount(citySlug);
  const kind = ["url", "category", "product"].includes(input.targetKind) ? input.targetKind : "url";
  const value = input.targetValue.trim();
  const deepLink = kind === "category" ? `/c/${value}` : kind === "product" ? `/p/${value}` : value || "/";
  let status = "skipped";
  let note = "";
  let sent = 0;
  if (!input.title.trim() || !input.body.trim()) {
    note = "Title and body are required.";
  } else if (input.dryRun) {
    status = "dry_run";
    note = input.testToken.trim() ? "Dry run logged for a test device. Nothing was sent." : `Dry run. ${devices} customer device${devices === 1 ? "" : "s"} would be targeted.`;
    sent = 0;
  } else if (devices === 0 && !input.testToken.trim()) {
    note = "No customer push tokens for this city. Campaign logged and nothing was sent.";
  } else {
    const tokens = input.testToken.trim()
      ? [input.testToken.trim()]
      : (getSqlite().prepare("SELECT token FROM push_tokens WHERE app = 'customer' AND (? = '' OR city_slug = ?)").all(citySlug, citySlug) as { token: string }[]).map((row) => row.token);
    const result = await sendCampaignMessages(
      tokens.map((token) => ({
        to: token,
        title: input.title.slice(0, 80),
        body: input.body.slice(0, 180),
        sound: "default" as const,
        data: { type: "campaign", url: deepLink, citySlug },
      })),
    );
    if (result === "disabled") {
      note = "Expo push is not enabled (PUSH_ENABLED). Campaign logged and nothing was sent.";
    } else if (result === "empty") {
      note = "No valid devices. Nothing was sent.";
    } else {
      status = "sent";
      sent = tokens.length;
      note = `Sent to ${sent} device${sent === 1 ? "" : "s"}.`;
    }
  }
  getSqlite()
    .prepare(
      `INSERT INTO push_campaigns (title, body, city_slug, deep_link, target_kind, target_value, device_count, sent_count, status, dry_run, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(input.title.slice(0, 80), input.body.slice(0, 180), citySlug, deepLink, kind, value, devices, sent, status, input.dryRun ? 1 : 0, note, nowIso());
  return { status, note, devices };
}

export function listCampaigns() {
  return getSqlite().prepare("SELECT * FROM push_campaigns ORDER BY id DESC LIMIT 50").all() as Record<string, string | number>[];
}

export function saveKaarigar(input: { id?: number; name: string; phone: string; cityId: number | null; code: string; discountBps: number; commissionBps: number; active: boolean }) {
  const code = input.code.trim().toUpperCase();
  if (!input.name.trim() || !/^[A-Z0-9_-]{3,20}$/.test(code)) return { ok: false as const, error: "Name and a 3-20 character code are required." };
  const sqlite = getSqlite();
  const discount = input.discountBps > 0 ? input.discountBps : 150;
  const commission = input.commissionBps > 0 ? input.commissionBps : 100;
  if (input.id) {
    sqlite
      .prepare("UPDATE kaarigar_partners SET name = ?, phone = ?, city_id = ?, code = ?, discount_bps = ?, commission_bps = ?, active = ? WHERE id = ?")
      .run(input.name.slice(0, 80), input.phone.slice(0, 20), input.cityId, code, discount, commission, input.active ? 1 : 0, input.id);
  } else {
    sqlite
      .prepare("INSERT INTO kaarigar_partners (name, phone, city_id, code, discount_bps, commission_bps, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(input.name.slice(0, 80), input.phone.slice(0, 20), input.cityId, code, discount, commission, input.active ? 1 : 0, nowIso());
  }
  const db = getDb();
  const existing = db.select().from(coupons).where(eq(coupons.code, code)).get();
  const couponValues = { type: "percent" as const, value: discount, active: input.active, cityId: input.cityId };
  if (existing) db.update(coupons).set(couponValues).where(eq(coupons.id, existing.id)).run();
  else db.insert(coupons).values({ code, ...couponValues, minOrderPaise: 0, usedCount: 0 }).run();
  return { ok: true as const };
}

export type KaarigarRow = {
  id: number;
  name: string;
  phone: string;
  city_id: number | null;
  code: string;
  discount_bps: number;
  commission_bps: number;
  active: number;
  city: string;
  earned: number;
  paid: number;
  pending: number;
};

export function kaarigarRows(): KaarigarRow[] {
  syncCodAndCommissions();
  const sqlite = getSqlite();
  const partners = sqlite
    .prepare(
      `SELECT p.id, p.name, p.phone, p.city_id, p.code, p.discount_bps, p.commission_bps, p.active, COALESCE(c.name, '') as city,
        (SELECT COALESCE(SUM(amount_paise),0) FROM kaarigar_ledger WHERE partner_id = p.id AND kind = 'commission' AND COALESCE(status, 'approved') = 'approved') as earned,
        (SELECT COALESCE(SUM(amount_paise),0) FROM kaarigar_ledger WHERE partner_id = p.id AND kind = 'payout') as paid
       FROM kaarigar_partners p LEFT JOIN cities c ON c.id = p.city_id ORDER BY p.name`,
    )
    .all() as Omit<KaarigarRow, "pending">[];
  return partners.map((partner) => ({ ...partner, pending: Number(partner.earned || 0) - Number(partner.paid || 0) }));
}

export function recordKaarigarPayout(partnerId: number, amountPaise: number, note: string, actor: string): { ok: true } | { ok: false; error: string } {
  if (amountPaise <= 0) return { ok: false, error: "Enter the payout amount." };
  getSqlite()
    .prepare("INSERT INTO kaarigar_ledger (partner_id, order_id, kind, amount_paise, note, actor, created_at, status) VALUES (?, NULL, 'payout', ?, ?, ?, ?, 'paid')")
    .run(partnerId, amountPaise, note.slice(0, 240), actor.slice(0, 80), nowIso());
  audit(null, "kaarigar.payout", "kaarigar", String(partnerId), note);
  return { ok: true };
}

function bounds(from: string, to: string): { start: string; end: string } {
  const startDay = /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : new Date().toISOString().slice(0, 10);
  const endDay = /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : startDay;
  return { start: new Date(`${startDay}T00:00:00+05:30`).toISOString(), end: new Date(`${endDay}T23:59:59.999+05:30`).toISOString() };
}

export function salesReport(input: { from: string; to: string; cityId: number; storeId: number; payment: string }) {
  const { start, end } = bounds(input.from, input.to);
  const rows = getSqlite()
    .prepare(
      `SELECT o.number, o.created_at as createdAt, c.name as city, COALESCE(s.name, '') as store, o.payment_method as payment, o.status, o.total_paise as total
       FROM orders o JOIN cities c ON c.id = o.city_id LEFT JOIN stores s ON s.id = o.store_id
       WHERE COALESCE(o.is_test,0)=0 AND o.status != 'cancelled' AND o.created_at >= ? AND o.created_at <= ?
         AND (? = 0 OR o.city_id = ?) AND (? = 0 OR o.store_id = ?) AND (? = '' OR o.payment_method = ?)
       ORDER BY o.created_at`,
    )
    .all(start, end, input.cityId, input.cityId, input.storeId, input.storeId, input.payment, input.payment) as {
    number: string;
    createdAt: string;
    city: string;
    store: string;
    payment: string;
    status: string;
    total: number;
  }[];
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return { rows, total, from: input.from, to: input.to };
}

export function gstReport(input: { from: string; to: string; cityId: number; storeId: number }) {
  const { start, end } = bounds(input.from, input.to);
  const sqlite = getSqlite();
  const orders = sqlite
    .prepare(
      `SELECT o.id, o.discount_paise as discount, o.subtotal_paise as subtotal, MAX(0, COALESCE(o.delivery_fee_original_paise, o.delivery_paise) - COALESCE(o.delivery_fee_waived_paise, 0)) as delivery, o.gstin, o.city_id as cityId, o.store_id as storeId,
              c.legal_name as cityLegal, c.gstin as cityGstin, c.legal_address as cityAddress, c.state_code as cityState,
              s.legal_name as storeLegal, s.gstin as storeGstin, s.legal_address as storeAddress, s.state_code as storeState
       FROM orders o JOIN cities c ON c.id = o.city_id LEFT JOIN stores s ON s.id = o.store_id
       WHERE COALESCE(o.is_test,0)=0 AND o.status != 'cancelled' AND o.created_at >= ? AND o.created_at <= ?
         AND (? = 0 OR o.city_id = ?) AND (? = 0 OR o.store_id = ?)`,
    )
    .all(start, end, input.cityId, input.cityId, input.storeId, input.storeId) as Record<string, string | number | null>[];
  const settings = {
    legalName: sqlite.prepare("SELECT value FROM settings WHERE key = 'legal_name'").get() as { value: string } | undefined,
    gstin: sqlite.prepare("SELECT value FROM settings WHERE key = 'gstin'").get() as { value: string } | undefined,
    address: sqlite.prepare("SELECT value FROM settings WHERE key = 'address'").get() as { value: string } | undefined,
    state: sqlite.prepare("SELECT value FROM settings WHERE key = 'state_code'").get() as { value: string } | undefined,
  };
  const deliveryGst = intSetting("delivery_gst_bps", 1800);
  const lines: GstLine[] = [];
  for (const order of orders) {
    const items = sqlite
      .prepare(
        `SELECT oi.qty, oi.unit_paise as unitPaise, oi.gst_rate_bps as gstRateBps, COALESCE(p.hsn, '') as hsn, oi.name, oi.sku
         FROM order_items oi LEFT JOIN variants v ON v.id = oi.variant_id LEFT JOIN products p ON p.id = v.product_id WHERE oi.order_id = ?`,
      )
      .all(order.id) as { qty: number; unitPaise: number; gstRateBps: number; hsn: string; name: string; sku: string }[];
    const legal = sellerLegal({
      store: { legalName: String(order.storeLegal || ""), gstin: String(order.storeGstin || ""), address: String(order.storeAddress || ""), stateCode: String(order.storeState || "") },
      city: { legalName: String(order.cityLegal || ""), gstin: String(order.cityGstin || ""), address: String(order.cityAddress || ""), stateCode: String(order.cityState || "") },
      global: { legalName: settings.legalName?.value || "", gstin: settings.gstin?.value || "", address: settings.address?.value || "", stateCode: settings.state?.value || "" },
    });
    const invoice = buildInvoice({
      items: items.map((item) => ({ name: item.name, sku: item.sku, hsn: item.hsn, qty: item.qty, unitPaise: item.unitPaise, gstRateBps: item.gstRateBps })),
      discountPaise: Number(order.discount || 0),
      deliveryPaise: Number(order.delivery || 0),
      deliveryGstBps: deliveryGst,
      intraState: isIntraState(legal.stateCode, String(order.gstin || "").slice(0, 2)),
    });
    for (const line of invoice.lines) {
      lines.push({ hsn: line.hsn || (line.name === "Delivery" ? "DELIVERY" : "NA"), rateBps: line.gstRateBps, taxablePaise: line.taxablePaise, cgstPaise: line.cgstPaise, sgstPaise: line.sgstPaise, igstPaise: line.igstPaise });
    }
  }
  return summarizeGst(lines);
}

export function saveStaffAreas(staffId: number, areas: string[]) {
  const sqlite = getSqlite();
  const row = sqlite.prepare("SELECT role FROM staff WHERE id = ?").get(staffId) as { role: string } | undefined;
  if (!row || row.role === "owner") return { ok: false as const, error: "Owner access stays full." };
  const clean = [...new Set(areas.map((area) => area.trim()).filter(Boolean))];
  sqlite.prepare("DELETE FROM staff_permissions WHERE staff_id = ?").run(staffId);
  const insert = sqlite.prepare("INSERT INTO staff_permissions (staff_id, perm) VALUES (?, ?)");
  for (const area of clean) insert.run(staffId, area);
  return { ok: true as const };
}

export function saveRoleAreas(role: string, areas: string[]) {
  if (role === "owner" || !["store_manager", "support", "rider"].includes(role)) return { ok: false as const, error: "That role cannot be narrowed here." };
  const sqlite = getSqlite();
  const clean = [...new Set(areas.map((area) => area.trim()).filter(Boolean))];
  sqlite.prepare("DELETE FROM role_permissions WHERE role = ?").run(role);
  const insert = sqlite.prepare("INSERT INTO role_permissions (role, perm) VALUES (?, ?)");
  for (const area of clean) insert.run(role, area);
  return { ok: true as const };
}

export function saveCmsPage(input: { slug: string; title: string; body: string; seoTitle: string; metaDescription: string }) {
  getSqlite()
    .prepare(
      `INSERT INTO cms_pages (slug, title, body, seo_title, meta_description, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET title = excluded.title, body = excluded.body, seo_title = excluded.seo_title, meta_description = excluded.meta_description, updated_at = excluded.updated_at`,
    )
    .run(input.slug, input.title.slice(0, 120), input.body.slice(0, 20000), input.seoTitle.slice(0, 160), input.metaDescription.slice(0, 300), nowIso());
}

export function savePaymentToggle(cityId: number, cod: boolean, online: boolean) {
  getSqlite()
    .prepare(
      `INSERT INTO payment_toggles (city_id, cod_enabled, online_enabled) VALUES (?, ?, ?)
       ON CONFLICT(city_id) DO UPDATE SET cod_enabled = excluded.cod_enabled, online_enabled = excluded.online_enabled`,
    )
    .run(cityId, cod ? 1 : 0, online ? 1 : 0);
}

export function listPaymentToggles() {
  return getSqlite().prepare("SELECT city_id as cityId, cod_enabled as cod, online_enabled as online FROM payment_toggles ORDER BY city_id").all() as { cityId: number; cod: number; online: number }[];
}

export function saveCityLegal(cityId: number, input: { legalName: string; gstin: string; legalAddress: string; stateCode: string }) {
  getSqlite()
    .prepare("UPDATE cities SET legal_name = ?, gstin = ?, legal_address = ?, state_code = ? WHERE id = ?")
    .run(input.legalName.slice(0, 160), input.gstin.slice(0, 20).toUpperCase(), input.legalAddress.slice(0, 300), input.stateCode.replace(/\D/g, "").slice(-2), cityId);
}

export function codLedger(riderId: number) {
  return getSqlite()
    .prepare("SELECT kind, amount_paise as amount, note, actor, created_at as createdAt FROM rider_cod_entries WHERE rider_id = ? ORDER BY id DESC LIMIT 30")
    .all(riderId) as { kind: string; amount: number; note: string; actor: string; createdAt: string }[];
}
