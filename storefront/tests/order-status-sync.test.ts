import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-status-sync-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "status-sync-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
delete process.env.ACCEPT_ORDERS;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const sync = await import("../src/lib/order-status-sync");
  const delivery = await import("../src/lib/delivery");
  const status = await import("../src/lib/admin-order-status");
  const { handleV1 } = await import("../src/lib/v1/router");
  const tracking = await import("../src/lib/order-tracking");
  return { db, sync, delivery, status, handleV1, tracking };
})();

function insertOrder(
  sqlite: ReturnType<typeof import("../src/lib/db/index").getSqlite>,
  input: { number: string; status: string; deliveryStatus?: string; riderId?: number | null; customerId?: number | null },
) {
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const stamp = new Date().toISOString();
  return Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status, delivery_rider_id)
         VALUES (?, ?, ?, 'Site', '919800011122', ?, ?, 'Site 1', '226001', ?, 'cod', 'pending', 40000, 40000, ?, ?, ?, ?)`,
      )
      .run(
        input.number,
        `tok-${input.number}`,
        input.customerId ?? null,
        lucknow.id,
        store.id,
        input.status,
        stamp,
        stamp,
        input.deliveryStatus ?? "",
        input.riderId ?? null,
      ).lastInsertRowid,
  );
}

function riderId(sqlite: ReturnType<typeof import("../src/lib/db/index").getSqlite>, phone: string) {
  return (sqlite.prepare("SELECT id FROM riders WHERE phone = ?").get(phone) as { id: number }).id;
}

function read(sqlite: ReturnType<typeof import("../src/lib/db/index").getSqlite>, orderId: number) {
  return sqlite.prepare("SELECT status, delivery_status as deliveryStatus, delivered_at as deliveredAt, delivery_rider_id as riderId FROM orders WHERE id = ?").get(orderId) as {
    status: string;
    deliveryStatus: string;
    deliveredAt: string | null;
    riderId: number | null;
  };
}

async function adminToken(handleV1: typeof import("../src/lib/v1/router").handleV1) {
  const login = await handleV1(
    new Request("http://127.0.0.1/api/v1/admin/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ identifier: "owner@conmart.in", password: "test-admin-password" }),
    }),
    ["admin", "auth", "login"],
  );
  const body = (await login.json()) as { data: { token: string } };
  return body.data.token;
}

test("mapping tables are explicit for every delivery and commerce hop", async () => {
  const { sync } = await ready;
  assert.equal(sync.DELIVERY_TO_COMMERCE.ACCEPTED, "dispatched");
  assert.equal(sync.ACCEPTED_COMMERCE_STATUS, "dispatched");
  assert.equal(sync.DELIVERY_TO_COMMERCE.PICKED_UP, "picked_up");
  assert.equal(sync.DELIVERY_TO_COMMERCE.OUT_FOR_DELIVERY, "out_for_delivery");
  assert.equal(sync.DELIVERY_TO_COMMERCE.DELIVERED, "delivered");
  assert.equal(sync.COMMERCE_TO_DELIVERY.delivered, "DELIVERED");
  assert.equal(sync.COMMERCE_TO_DELIVERY.cancelled, "CANCELLED");
  assert.equal(sync.COMMERCE_TO_DELIVERY.out_for_delivery, "OUT_FOR_DELIVERY");
  assert.equal(sync.commerceTargetForDelivery("ACCEPTED"), "dispatched");
  assert.equal(sync.deliveryTargetForCommerce("delivered", false), "DELIVERED");
});

test("rider ACCEPTED moves confirmed to dispatched and does not regress a later status", async () => {
  const { db, delivery } = await ready;
  const sqlite = db.getSqlite();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const bike = riderId(sqlite, "919000000001");
  const orderId = insertOrder(sqlite, { number: "CM-SYNC-ACC", status: "confirmed" });
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise, weight_grams) VALUES (?, 'Hinge', 1, 40000, 200)").run(orderId);
  assert.equal(delivery.assignRider(orderId, bike, "test", "manual").ok, true);
  assert.equal(read(sqlite, orderId).status, "confirmed");
  assert.equal(delivery.transitionDelivery(orderId, bike, "ACCEPTED", { actor: "rider" }).ok, true);
  const accepted = read(sqlite, orderId);
  assert.equal(accepted.deliveryStatus, "ACCEPTED");
  assert.equal(accepted.status, "dispatched");

  sqlite.prepare("UPDATE orders SET status = 'out_for_delivery' WHERE id = ?").run(orderId);
  const { syncFromDelivery } = await import("../src/lib/order-status-sync");
  syncFromDelivery(orderId, { actor: "test" });
  assert.equal(read(sqlite, orderId).status, "out_for_delivery");
});

test("PICKED_UP, OUT_FOR_DELIVERY, and DELIVERED advance commerce and set delivered_at", async () => {
  const { db, delivery } = await ready;
  const sqlite = db.getSqlite();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const bike = riderId(sqlite, "919000000001");
  const orderId = insertOrder(sqlite, { number: "CM-SYNC-FLOW", status: "confirmed" });
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise, weight_grams) VALUES (?, 'Hinge', 1, 40000, 200)").run(orderId);
  assert.equal(delivery.assignRider(orderId, bike, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(orderId, bike, "ACCEPTED", { actor: "rider" }).ok, true);
  assert.equal(delivery.transitionDelivery(orderId, bike, "AT_WAREHOUSE", { actor: "rider" }).ok, true);
  assert.equal(read(sqlite, orderId).status, "dispatched");
  const { handoverForPickup } = await import("./handover-helper");
  await handoverForPickup(orderId, bike);
  assert.equal(delivery.transitionDelivery(orderId, bike, "PICKED_UP", { actor: "rider" }).ok, true);
  assert.equal(read(sqlite, orderId).status, "picked_up");
  assert.equal(delivery.transitionDelivery(orderId, bike, "OUT_FOR_DELIVERY", { actor: "rider" }).ok, true);
  assert.equal(read(sqlite, orderId).status, "out_for_delivery");
  const { revealPodOtp } = await import("../src/lib/pod-security");
  const otp = revealPodOtp(orderId);
  const sharp = (await import("sharp")).default;
  const podJpeg = await sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 30, g: 90, b: 40 } } }).jpeg().toBuffer();
  const done = await delivery.completePod({
    orderId,
    riderId: bike,
    otp,
    recipient: "Ramesh",
    note: "",
    photo: { bytes: podJpeg, contentType: "image/jpeg", filename: "pod.jpg" },
    actor: "rider",
  });
  assert.equal(done.ok, true);
  const delivered = read(sqlite, orderId);
  assert.equal(delivered.status, "delivered");
  assert.equal(delivered.deliveryStatus, "DELIVERED");
  assert.ok(delivered.deliveredAt);
});

test("admin delivered, cancelled, and out_for_delivery sync the delivery side", async () => {
  const { db, status, delivery } = await ready;
  const sqlite = db.getSqlite();
  const owner = sqlite.prepare("SELECT id, email, role, store_id as storeId FROM staff WHERE email = 'owner@conmart.in'").get() as {
    id: number;
    email: string;
    role: "owner";
    storeId: number | null;
  };
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const bike = riderId(sqlite, "919000000001");

  const deliveredId = insertOrder(sqlite, { number: "CM-SYNC-ADM-DEL", status: "confirmed" });
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise, weight_grams) VALUES (?, 'Hinge', 1, 40000, 200)").run(deliveredId);
  assert.equal(delivery.assignRider(deliveredId, bike, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(deliveredId, bike, "ACCEPTED", { actor: "rider" }).ok, true);
  assert.equal(delivery.transitionDelivery(deliveredId, bike, "AT_WAREHOUSE", { actor: "rider" }).ok, true);
  const { handoverForPickup: handoverAdmin } = await import("./handover-helper");
  await handoverAdmin(deliveredId, bike);
  assert.equal(delivery.transitionDelivery(deliveredId, bike, "PICKED_UP", { actor: "rider" }).ok, true);
  assert.equal(delivery.transitionDelivery(deliveredId, bike, "OUT_FOR_DELIVERY", { actor: "rider" }).ok, true);
  const marked = await status.applyStaffOrderStatus({
    orderId: deliveredId,
    status: "delivered",
    note: "handed over",
    actor: owner.email,
    staffId: owner.id,
    role: owner.role,
    storeId: owner.storeId,
  });
  assert.equal(marked.ok, true, marked.ok ? "" : marked.error);
  assert.equal(read(sqlite, deliveredId).status, "delivered");
  assert.equal(read(sqlite, deliveredId).deliveryStatus, "DELIVERED");
  assert.ok(read(sqlite, deliveredId).deliveredAt);

  const ofdId = insertOrder(sqlite, { number: "CM-SYNC-ADM-OFD", status: "confirmed" });
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise, weight_grams) VALUES (?, 'Hinge', 1, 40000, 200)").run(ofdId);
  assert.equal(delivery.assignRider(ofdId, bike, "test", "manual").ok, true);
  const ofd = await status.applyStaffOrderStatus({
    orderId: ofdId,
    status: "out_for_delivery",
    note: "left store",
    actor: owner.email,
    staffId: owner.id,
    role: owner.role,
    storeId: owner.storeId,
  });
  assert.equal(ofd.ok, true, ofd.ok ? "" : ofd.error);
  assert.equal(read(sqlite, ofdId).deliveryStatus, "OUT_FOR_DELIVERY");

  const cancelId = insertOrder(sqlite, { number: "CM-SYNC-ADM-CAN", status: "confirmed" });
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise, weight_grams) VALUES (?, 'Hinge', 1, 40000, 200)").run(cancelId);
  assert.equal(delivery.assignRider(cancelId, bike, "test", "manual").ok, true);
  const cancelled = await status.applyStaffOrderStatus({
    orderId: cancelId,
    status: "cancelled",
    note: "customer asked",
    actor: owner.email,
    staffId: owner.id,
    role: owner.role,
    storeId: owner.storeId,
  });
  assert.equal(cancelled.ok, true, cancelled.ok ? "" : cancelled.error);
  assert.equal(read(sqlite, cancelId).status, "cancelled");
  assert.equal(read(sqlite, cancelId).deliveryStatus, "CANCELLED");
  const busy = sqlite
    .prepare(
      `SELECT COUNT(*) as n FROM orders WHERE id = ? AND delivery_rider_id = ? AND status NOT IN ('cancelled', 'delivered') AND delivery_status IN ('ASSIGNED','ACCEPTED','AT_WAREHOUSE','PICKED_UP','OUT_FOR_DELIVERY')`,
    )
    .get(cancelId, bike) as { n: number };
  assert.equal(busy.n, 0);
});

test("admin PATCH delivered closes a stale OUT_FOR_DELIVERY row", async () => {
  const { db, handleV1, delivery } = await ready;
  const sqlite = db.getSqlite();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const bike = riderId(sqlite, "919000000001");
  const orderId = insertOrder(sqlite, { number: "CM10006", status: "out_for_delivery", deliveryStatus: "OUT_FOR_DELIVERY" });
  sqlite.prepare("UPDATE orders SET delivery_rider_id = ? WHERE id = ?").run(bike, orderId);
  const token = await adminToken(handleV1);
  const response = await handleV1(
    new Request(`http://127.0.0.1/api/v1/admin/orders/${orderId}/status`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ status: "delivered" }),
    }),
    ["admin", "orders", String(orderId), "status"],
  );
  assert.equal(response.status, 200);
  assert.equal(read(sqlite, orderId).status, "delivered");
  assert.equal(read(sqlite, orderId).deliveryStatus, "DELIVERED");
  void delivery;
});

test("RIDER_REQUIRED still blocks out_for_delivery and dispatched without a rider", async () => {
  const { db, handleV1, status } = await ready;
  const sqlite = db.getSqlite();
  const orderId = insertOrder(sqlite, { number: "CM-SYNC-NORIDER", status: "confirmed" });
  const token = await adminToken(handleV1);
  for (const next of ["out_for_delivery", "dispatched"] as const) {
    const response = await handleV1(
      new Request(`http://127.0.0.1/api/v1/admin/orders/${orderId}/status`, {
        method: "PATCH",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ status: next }),
      }),
      ["admin", "orders", String(orderId), "status"],
    );
    assert.equal(response.status, 409);
    const json = (await response.json()) as { error: { code: string } };
    assert.equal(json.error.code, "RIDER_REQUIRED");
  }
  const owner = sqlite.prepare("SELECT id, email, role, store_id as storeId FROM staff WHERE email = 'owner@conmart.in'").get() as {
    id: number;
    email: string;
    role: "owner";
    storeId: number | null;
  };
  const blocked = await status.applyStaffOrderStatus({
    orderId,
    status: "out_for_delivery",
    note: "",
    actor: owner.email,
    staffId: owner.id,
    role: owner.role,
    storeId: owner.storeId,
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.code, "RIDER_REQUIRED");
  assert.equal(read(sqlite, orderId).status, "confirmed");
});

test("active orders ignore delivered or cancelled even when delivery_status is stale", async () => {
  const { db, tracking } = await ready;
  const sqlite = db.getSqlite();
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100001', 'Live Buyer', datetime('now'))").run().lastInsertRowid);
  insertOrder(sqlite, { number: "CM-STALE-DEL", status: "delivered", deliveryStatus: "OUT_FOR_DELIVERY", customerId });
  insertOrder(sqlite, { number: "CM-STALE-CAN", status: "cancelled", deliveryStatus: "ACCEPTED", customerId });
  insertOrder(sqlite, { number: "CM-LIVE-OK", status: "dispatched", deliveryStatus: "ACCEPTED", customerId });
  const live = tracking.listActiveOrders(customerId, "en");
  assert.deepEqual(live.map((row) => row.number), ["CM-LIVE-OK"]);
  assert.equal(tracking.isActiveCustomerOrder("delivered", "OUT_FOR_DELIVERY"), false);
  assert.equal(tracking.isActiveCustomerOrder("cancelled", "ACCEPTED"), false);
  assert.equal(tracking.customerStepKey("dispatched", "ACCEPTED"), "packed");
  assert.equal(tracking.customerStepKey("delivered", "OUT_FOR_DELIVERY"), "delivered");
});

test("repair dry-run plans CM10006/CM10007 and flags delivered+FAILED", async () => {
  const { db, sync } = await ready;
  const sqlite = db.getSqlite();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const bike = riderId(sqlite, "919000000001");
  insertOrder(sqlite, { number: "CM-R-10006", status: "delivered", deliveryStatus: "OUT_FOR_DELIVERY", riderId: bike });
  insertOrder(sqlite, { number: "CM-R-10007", status: "confirmed", deliveryStatus: "ACCEPTED", riderId: bike });
  insertOrder(sqlite, { number: "CM-R-10002", status: "delivered", deliveryStatus: "FAILED", riderId: bike });
  insertOrder(sqlite, { number: "CM-R-10005", status: "delivered", deliveryStatus: "", riderId: null });
  const plan = sync.planStatusRepair();
  const byNumber = Object.fromEntries(plan.map((row) => [row.number, row]));
  assert.equal(byNumber["CM-R-10006"]?.action, "fix");
  assert.equal(byNumber["CM-R-10006"]?.nextDelivery, "DELIVERED");
  assert.equal(byNumber["CM-R-10007"]?.action, "fix");
  assert.equal(byNumber["CM-R-10007"]?.nextStatus, "dispatched");
  assert.equal(byNumber["CM-R-10002"]?.action, "review");
  assert.equal(byNumber["CM-R-10005"]?.action, "fix");
  assert.equal(byNumber["CM-R-10005"]?.nextDelivery, "DELIVERED");
  const text = sync.formatRepairPlan(plan, false);
  assert.match(text, /DRY-RUN/);
  assert.match(text, /CM-R-10002/);
  assert.match(text, /human decision/);
  const before = read(sqlite, byNumber["CM-R-10007"]!.orderId);
  assert.equal(before.status, "confirmed");
});

test("status never moves backwards when delivery is earlier than commerce", async () => {
  const { db, sync } = await ready;
  const sqlite = db.getSqlite();
  const orderId = insertOrder(sqlite, { number: "CM-SYNC-BACK", status: "out_for_delivery", deliveryStatus: "ACCEPTED" });
  sync.syncFromDelivery(orderId, { actor: "test" });
  assert.equal(read(sqlite, orderId).status, "out_for_delivery");
  sqlite.prepare("UPDATE orders SET status = 'confirmed', delivery_status = 'OUT_FOR_DELIVERY' WHERE id = ?").run(orderId);
  sync.syncFromCommerce(orderId, { actor: "test" });
  assert.equal(read(sqlite, orderId).deliveryStatus, "OUT_FOR_DELIVERY");
});
