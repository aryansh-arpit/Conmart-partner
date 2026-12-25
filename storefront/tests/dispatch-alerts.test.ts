import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-dispatch-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "dispatch-alert-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
delete process.env.ACCEPT_ORDERS;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const fleet = await import("../src/lib/fleet");
  const delivery = await import("../src/lib/delivery");
  const alerts = await import("../src/lib/order-alerts");
  const settings = await import("../src/lib/settings");
  const dispatch = await import("../src/lib/confirm-dispatch");
  const auto = await import("../src/lib/phase23-data");
  const hooter = await import("../src/lib/hooter-state");
  const { handleV1 } = await import("../src/lib/v1/router");
  return { db, fleet, delivery, alerts, settings, dispatch, auto, hooter, handleV1 };
})();

function insertCementOrder(
  sqlite: ReturnType<typeof import("../src/lib/db/index").getSqlite>,
  input: { number: string; cityId: number; storeId: number; bags: number; status?: string; gramsEach?: number },
) {
  const stamp = new Date().toISOString();
  const gramsEach = input.gramsEach ?? 50000;
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, load_grams, vehicle_class, is_test, created_at, updated_at)
         VALUES (?, ?, 'Site', '919800011122', ?, ?, 'Site 1', '226001', ?, 'cod', 'pending', 40000, 40000, ?, '', 0, ?, ?)`,
      )
      .run(input.number, `tok-${input.number}`, input.cityId, input.storeId, input.status || "placed", gramsEach * input.bags, stamp, stamp)
      .lastInsertRowid,
  );
  sqlite
    .prepare("INSERT INTO order_items (order_id, name, sku, qty, unit_paise, gst_rate_bps, weight_grams) VALUES (?, 'UltraTech Cement', 'CEM-50', ?, 40000, 1800, ?)")
    .run(id, input.bags, gramsEach);
  return id;
}

test("bike can carry 50 kg cement and rejects 51 kg or 2 bags", async () => {
  const { fleet, settings } = await ready;
  settings.setSetting("bike_max_load_kg", "50");
  settings.setSetting("bike_max_cement_bags", "1");
  assert.equal(fleet.canCarry("bike", 100, 50, { cementBags: 1 }), true);
  assert.equal(fleet.canCarry("bike", 100, 51, { cementBags: 0 }), false);
  assert.equal(fleet.canCarry("bike", 100, 100, { cementBags: 2 }), false);
  assert.equal(fleet.canCarry("bike", 40, 50, { cementBags: 1 }), false);
  assert.equal(fleet.vehicleForLoadKg(50, null, 1), "bike");
  assert.equal(fleet.vehicleForLoadKg(51, null, 0), "e_rickshaw");
  assert.equal(fleet.vehicleForLoadKg(100, null, 2), "e_rickshaw");
});

test("per-city bike carry settings override the global defaults", async () => {
  const { db, fleet, settings } = await ready;
  const sqlite = db.getSqlite();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  settings.setSetting("bike_max_load_kg", "50");
  settings.setSetting("bike_max_cement_bags", "1");
  settings.setSetting("city.lucknow.bike_max_load_kg", "30");
  settings.setSetting("city.lucknow.bike_max_cement_bags", "0");
  assert.equal(fleet.bikeCarryLimits(lucknow.id).maxLoadKg, 30);
  assert.equal(fleet.canCarry("bike", 100, 50, { cityId: lucknow.id, cementBags: 1 }), false);
  assert.equal(fleet.canCarry("bike", 100, 50, { cementBags: 1 }), true);
  settings.setSetting("city.lucknow.bike_max_load_kg", "50");
  settings.setSetting("city.lucknow.bike_max_cement_bags", "1");
});

test("desk alerts keep confirmed orders with no rider and mark unassigned", async () => {
  const { db, alerts } = await ready;
  const sqlite = db.getSqlite();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const placedId = insertCementOrder(sqlite, { number: "CM-ALERT-PLACED", cityId: lucknow.id, storeId: store.id, bags: 1 });
  const confirmedId = insertCementOrder(sqlite, { number: "CM-ALERT-CONF", cityId: lucknow.id, storeId: store.id, bags: 1, status: "confirmed" });
  const assignedId = insertCementOrder(sqlite, { number: "CM-ALERT-RIDER", cityId: lucknow.id, storeId: store.id, bags: 1, status: "confirmed" });
  sqlite.prepare("UPDATE orders SET delivery_rider_id = 1, delivery_status = 'ASSIGNED' WHERE id = ?").run(assignedId);
  const listed = alerts.listStaffAlerts(alerts.staffAlertScopeForStore(store.id, true), null);
  const placed = listed.alerts.find((row) => row.id === placedId);
  const confirmed = listed.alerts.find((row) => row.id === confirmedId);
  const assigned = listed.alerts.find((row) => row.id === assignedId);
  assert.equal(placed?.active, true);
  assert.equal(placed?.kind, "new_order");
  assert.equal(confirmed?.active, true);
  assert.equal(confirmed?.kind, "unassigned");
  assert.ok(["no_fitting_vehicle", "no_rider_online", "all_riders_busy", ""].includes(confirmed?.reason || ""));
  assert.equal(assigned?.active ?? false, false);
});

test("unassigned confirmed alerts keep ringing on a limited interval", async () => {
  const { hooter } = await ready;
  const now = Date.parse("2026-12-23T12:00:00.000Z");
  const recent = hooter.alertShouldRing(
    { id: 1, active: true, kind: "unassigned", createdAt: "2026-12-23T10:00:00.000Z", ringAt: "2026-12-23T11:55:00.000Z", ringEveryMinutes: 10 },
    { now, rider: false, silenced: new Set() },
  );
  assert.equal(recent, true);
  const quiet = hooter.alertShouldRing(
    { id: 2, active: true, kind: "unassigned", createdAt: "2026-12-23T10:00:00.000Z", ringAt: "2026-12-23T11:41:00.000Z", ringEveryMinutes: 10 },
    { now, rider: false, silenced: new Set() },
  );
  assert.equal(quiet, false);
  const pulse = hooter.alertShouldRing(
    { id: 3, active: true, kind: "unassigned", createdAt: "2026-12-23T10:00:00.000Z", ringAt: "2026-12-23T11:30:20.000Z", ringEveryMinutes: 10 },
    { now: Date.parse("2026-12-23T12:00:20.000Z"), rider: false, silenced: new Set() },
  );
  assert.equal(pulse, true);
});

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

test("assign 409 returns the envelope in English, Hindi, and Hinglish", async () => {
  const { db, handleV1 } = await ready;
  const sqlite = db.getSqlite();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const orderId = insertCementOrder(sqlite, { number: "CM-ASSIGN-2BAG", cityId: lucknow.id, storeId: store.id, bags: 2, status: "confirmed" });
  const riderId = Number(
    sqlite
      .prepare(
        `INSERT INTO riders (name, phone, pin_hash, city_id, vehicle_type, max_load_kg, online, active, demo, created_at, is_test)
         VALUES ('Bike 100', '919700011100', 'pin', ?, 'bike', 100, 1, 1, 0, ?, 0)`,
      )
      .run(lucknow.id, new Date().toISOString()).lastInsertRowid,
  );
  const token = await adminToken(handleV1);
  const expected: Record<string, string> = {
    en: "Needs an e-rickshaw; this rider has a bike.",
    hi: "इस ऑर्डर के लिए ई-रिक्शा चाहिए; इस राइडर के पास बाइक है।",
    hinglish: "Is order ke liye e-rickshaw chahiye; is rider ke paas bike hai.",
  };
  for (const lang of ["en", "hi", "hinglish"] as const) {
    const response = await handleV1(
      new Request(`http://127.0.0.1/api/v1/admin/orders/${orderId}/assign`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-conmart-lang": lang },
        body: JSON.stringify({ riderId }),
      }),
      ["admin", "orders", String(orderId), "assign"],
    );
    assert.equal(response.status, 409);
    const json = (await response.json()) as {
      ok: boolean;
      error: { code: string; message: string; messages: { en: string; hi: string; hinglish: string }; details: { requiredVehicle: string; riderVehicle: string; loadKg: number } };
    };
    assert.equal(json.ok, false);
    assert.equal(json.error.code, "RIDER_CANNOT_CARRY");
    assert.equal(json.error.message, expected[lang]);
    assert.equal(json.error.messages.en, expected.en);
    assert.equal(json.error.messages.hi, expected.hi);
    assert.equal(json.error.messages.hinglish, expected.hinglish);
    assert.equal(json.error.details.riderVehicle, "bike");
    assert.equal(json.error.details.requiredVehicle, "e_rickshaw");
    assert.equal(json.error.details.loadKg, 100);
  }
});

test("API confirm uses the shared desk dispatch path", async () => {
  const { db, handleV1, auto } = await ready;
  const sqlite = db.getSqlite();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  sqlite.prepare("UPDATE riders SET online = 0 WHERE city_id = ?").run(lucknow.id);
  const warehouse = sqlite.prepare("SELECT id, lat, lon FROM warehouses WHERE city_id = ? AND lat IS NOT NULL ORDER BY id LIMIT 1").get(lucknow.id) as
    | { id: number; lat: number; lon: number }
    | undefined;
  const riderId = Number(
    sqlite
      .prepare(
        `INSERT INTO riders (name, phone, pin_hash, city_id, warehouse_id, vehicle_type, max_load_kg, online, active, demo, created_at, is_test, last_lat, last_lon, last_ping_at)
         VALUES ('Far bike', '919700011101', 'pin', ?, ?, 'bike', 100, 1, 1, 0, ?, 0, ?, ?, ?)`,
      )
      .run(lucknow.id, warehouse?.id || null, new Date().toISOString(), (warehouse?.lat || 26.85) + 1, (warehouse?.lon || 80.95) + 1, new Date().toISOString()).lastInsertRowid,
  );
  auto.saveAutoRule({
    cityId: lucknow.id,
    storeId: 0,
    enabled: true,
    triggerStatus: "confirmed",
    maxRadiusKm: 1,
    maxActiveOrders: 3,
    matchVehicle: true,
    assignmentMode: "direct_assign",
    proofPickup: false,
    proofDelivery: false,
    restrictPickup: false,
    requestTimeoutSec: 45,
  });
  const orderId = insertCementOrder(sqlite, { number: "CM-CONFIRM-RULE", cityId: lucknow.id, storeId: store.id, bags: 1 });
  if (warehouse) sqlite.prepare("UPDATE orders SET warehouse_id = ? WHERE id = ?").run(warehouse.id, orderId);
  const token = await adminToken(handleV1);
  const confirmed = await handleV1(
    new Request(`http://127.0.0.1/api/v1/admin/orders/${orderId}/status`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ status: "confirmed" }),
    }),
    ["admin", "orders", String(orderId), "status"],
  );
  assert.equal(confirmed.status, 200);
  const row = sqlite.prepare("SELECT status, delivery_rider_id as riderId FROM orders WHERE id = ?").get(orderId) as { status: string; riderId: number | null };
  assert.equal(row.status, "confirmed");
  assert.equal(row.riderId, null, "auto-dispatch radius must apply on API confirm, unlike nearest-rider offer");
  const event = sqlite.prepare("SELECT note FROM order_events WHERE order_id = ? AND status = 'UNASSIGNED' ORDER BY id DESC LIMIT 1").get(orderId) as { note: string } | undefined;
  assert.ok(event?.note);
  auto.saveAutoRule({
    cityId: lucknow.id,
    storeId: 0,
    enabled: false,
    triggerStatus: "confirmed",
    maxRadiusKm: 15,
    maxActiveOrders: 3,
    matchVehicle: true,
    assignmentMode: "direct_assign",
    proofPickup: false,
    proofDelivery: false,
    restrictPickup: false,
    requestTimeoutSec: 45,
  });
  void riderId;
});

test("a bike rider with 100 kg capacity is assigned a 50 kg cement order", async () => {
  const { db, delivery } = await ready;
  const sqlite = db.getSqlite();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const orderId = insertCementOrder(sqlite, { number: "CM-BIKE-50", cityId: lucknow.id, storeId: store.id, bags: 1, status: "confirmed" });
  const riderId = Number(
    sqlite
      .prepare(
        `INSERT INTO riders (name, phone, pin_hash, city_id, vehicle_type, max_load_kg, online, active, demo, created_at, is_test)
         VALUES ('Live bike', '919700011102', 'pin', ?, 'bike', 100, 1, 1, 0, ?, 0)`,
      )
      .run(lucknow.id, new Date().toISOString()).lastInsertRowid,
  );
  const assigned = delivery.assignRider(orderId, riderId, "test", "manual");
  assert.equal(assigned.ok, true, assigned.ok ? "" : assigned.error);
});
