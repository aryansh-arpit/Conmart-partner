import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";

test("phase 2 fleet, delivery, sync, media, search and openapi", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-p2-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  process.env.UPLOAD_DIR = path.join(dir, "uploads");
  delete process.env.ACCEPT_ORDERS;
  delete process.env.S3_BUCKET;
  delete process.env.AWS_ACCESS_KEY_ID;
  delete process.env.AWS_SECRET_ACCESS_KEY;
  delete process.env.PARTNER_API_BASE_URL;
  delete process.env.PARTNER_SYNC_SECRET;
  delete process.env.CUSTOMER_OTP_DISPATCH;

  const { ensurePhase2 } = await import("../src/lib/phase2-migrate");
  const memory = new Database(":memory:");
  memory.exec(`CREATE TABLE cities (id integer primary key);
    CREATE TABLE products (id integer primary key, name text);
    INSERT INTO products (name) VALUES ('Keep cement');
    CREATE TABLE orders (id integer primary key, number text);
    INSERT INTO orders (number) VALUES ('KEEP-ME');`);
  ensurePhase2(memory);
  ensurePhase2(memory);
  const kept = memory.prepare("SELECT number, delivery_status as deliveryStatus FROM orders").get() as { number: string; deliveryStatus: string };
  assert.equal(kept.number, "KEEP-ME");
  assert.equal(kept.deliveryStatus, "");
  assert.equal((memory.prepare("SELECT name FROM products").get() as { name: string }).name, "Keep cement");

  const fleet = await import("../src/lib/fleet");
  assert.equal(fleet.vehicleForLoadKg(30), "bike");
  assert.equal(fleet.vehicleForLoadKg(50), "bike");
  assert.equal(fleet.vehicleForLoadKg(50.1), "e_rickshaw");
  assert.equal(fleet.vehicleForLoadKg(250), "e_rickshaw");
  assert.equal(fleet.vehicleForLoadKg(251), "loader");
  assert.equal(fleet.vehicleForLoadKg(1000), "loader");
  assert.equal(fleet.vehicleForLoadKg(1001), "tempo");
  assert.equal(fleet.vehicleForLoadKg(3000), "tempo");
  assert.equal(fleet.vehicleForLoadKg(3001), "tractor");
  assert.equal(fleet.lineKilograms({ name: "Ultratech Cement bag", qty: 10, weightGrams: 0 }), 500);
  assert.equal(fleet.lineKilograms({ name: "Paint bucket 20l", qty: 2, weightGrams: 0 }), 40);
  assert.equal(fleet.lineKilograms({ name: "Door hinge", qty: 4, weightGrams: 0 }), 4);
  assert.equal(fleet.canCarry("bike", 30, 30), true);
  assert.equal(fleet.canCarry("bike", 30, 31), false);
  assert.equal(fleet.canCarry("bike", 100, 50), true);
  assert.equal(fleet.canCarry("bike", 100, 51), false);
  assert.equal(fleet.canCarry("loader", 1000, 500), true);

  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db/index");
  const sqlite = getSqlite();
  const counts = () => ({
    products: (sqlite.prepare("SELECT COUNT(*) as n FROM products").get() as { n: number }).n,
    categories: (sqlite.prepare("SELECT COUNT(*) as n FROM categories").get() as { n: number }).n,
    customers: (sqlite.prepare("SELECT COUNT(*) as n FROM customers").get() as { n: number }).n,
  });
  const before = counts();
  assert.ok(before.products > 600);
  ensurePhase2(sqlite);
  ensurePhase2(sqlite);
  assert.deepEqual(counts(), before);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM warehouses").get() as { n: number }).n, 3);

  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const product = sqlite.prepare("SELECT id FROM products WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };
  sqlite.prepare("DELETE FROM warehouse_inventory WHERE product_id = ?").run(product.id);
  const alam = sqlite.prepare("SELECT id FROM warehouses WHERE code = 'LKO-ALAM'").get() as { id: number };
  const gomti = sqlite.prepare("SELECT id FROM warehouses WHERE code = 'LKO-GOMTI'").get() as { id: number };
  const now = new Date().toISOString();
  sqlite.prepare("INSERT INTO warehouse_inventory (warehouse_id, product_id, stock_qty, low_stock_threshold, updated_at) VALUES (?, ?, 0, 5, ?)").run(gomti.id, product.id, now);
  sqlite.prepare("INSERT INTO warehouse_inventory (warehouse_id, product_id, stock_qty, low_stock_threshold, updated_at) VALUES (?, ?, 20, 5, ?)").run(alam.id, product.id, now);
  const routed = fleet.routeWarehouse({ cityId: lucknow.id, pincode: "226030", lines: [{ productId: product.id, qty: 2 }] });
  assert.equal(routed?.code, "LKO-ALAM");
  sqlite.prepare("UPDATE warehouse_inventory SET stock_qty = 20 WHERE warehouse_id = ? AND product_id = ?").run(gomti.id, product.id);
  const covered = fleet.routeWarehouse({ cityId: lucknow.id, pincode: "226010", lines: [{ productId: product.id, qty: 1 }] });
  assert.equal(covered?.code, "LKO-GOMTI");

  const kanpur = sqlite.prepare("SELECT id FROM cities WHERE slug = 'kanpur'").get() as { id: number };
  const knp = fleet.routeWarehouse({ cityId: kanpur.id, pincode: "208001", lines: [] });
  assert.equal(knp?.code, "KNP-CIVIL");

  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone IN ('919000000001', '919000000002', '919000000003', '919000000004')").run();
  const { getDb, nowIso } = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const db = getDb();
  const inserted = db.insert(schema.orders).values({
    number: "CM-P2-LOAD",
    publicToken: "track-token",
    cityId: lucknow.id,
    addressLine: "Site 12 Gomti Nagar",
    pincode: "226030",
    paymentMethod: "cod",
    subtotalPaise: 100000,
    totalPaise: 100000,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }).run();
  const orderId = Number(inserted.lastInsertRowid);
  db.insert(schema.orderItems).values({ orderId, name: "Ultratech Cement bag", qty: 10, unitPaise: 10000, weightGrams: 0 }).run();
  const { autoAssignRider, transitionDelivery, completePod } = await import("../src/lib/delivery");
  const sharp = (await import("sharp")).default;
  const podJpeg = await sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 30, g: 90, b: 40 } } }).jpeg().toBuffer();
  const assigned = autoAssignRider(orderId, "test");
  assert.equal(assigned.ok, true);
  if (!assigned.ok) return;
  const loader = sqlite.prepare("SELECT id, name FROM riders WHERE phone = '919000000002'").get() as { id: number; name: string };
  assert.equal(assigned.riderId, loader.id);
  assert.equal(transitionDelivery(orderId, loader.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(transitionDelivery(orderId, loader.id, "AT_WAREHOUSE", { actor: "test" }).ok, true);
  const { handoverForPickup } = await import("./handover-helper");
  await handoverForPickup(orderId, loader.id);
  assert.equal(transitionDelivery(orderId, loader.id, "PICKED_UP", { actor: "test" }).ok, true);
  assert.equal(transitionDelivery(orderId, loader.id, "OUT_FOR_DELIVERY", { actor: "test" }).ok, true);
  const { revealPodOtp } = await import("../src/lib/pod-security");
  const otp = revealPodOtp(orderId);
  assert.equal(otp.length, 4);
  const bad = await completePod({
    orderId,
    riderId: loader.id,
    otp: "0000",
    recipient: "Ramesh",
    note: "",
    photo: { bytes: Buffer.from("photo"), contentType: "image/jpeg", filename: "pod.jpg" },
    actor: "test",
  });
  assert.equal(bad.ok, false);
  const good = await completePod({
    orderId,
    riderId: loader.id,
    otp,
    recipient: "Ramesh",
    note: "Left at the gate",
    photo: { bytes: podJpeg, contentType: "image/jpeg", filename: "pod.jpg" },
    actor: "test",
  });
  assert.equal(good.ok, true);
  const done = sqlite.prepare("SELECT delivery_status as status, status as commerce FROM orders WHERE id = ?").get(orderId) as { status: string; commerce: string };
  assert.equal(done.status, "DELIVERED");
  assert.equal(done.commerce, "delivered");
  const events = sqlite.prepare("SELECT status FROM delivery_events WHERE order_id = ? ORDER BY id").all(orderId) as { status: string }[];
  assert.deepEqual(events.map((event) => event.status), ["ASSIGNED", "ACCEPTED", "AT_WAREHOUSE", "PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"]);

  const failedOrder = db.insert(schema.orders).values({
    number: "CM-P2-FAIL",
    publicToken: "fail-token",
    cityId: lucknow.id,
    addressLine: "Site 4 Alambagh",
    pincode: "226005",
    paymentMethod: "cod",
    subtotalPaise: 80000,
    totalPaise: 80000,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }).run();
  const failId = Number(failedOrder.lastInsertRowid);
  db.insert(schema.orderItems).values({ orderId: failId, name: "Door hinge", qty: 2, unitPaise: 40000, weightGrams: 0 }).run();
  const bike = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const { assignRider } = await import("../src/lib/delivery");
  assert.equal(assignRider(failId, bike.id, "test", "manual").ok, true);
  assert.equal(transitionDelivery(failId, bike.id, "FAILED", { actor: "test" }).ok, false);
  assert.equal(transitionDelivery(failId, bike.id, "FAILED", { actor: "test", reason: "Customer unavailable" }).ok, true);

  const { ordersAccepted } = await import("../src/lib/accept-orders");
  const { setSetting } = await import("../src/lib/settings");
  const { createApiOrder } = await import("../src/lib/api-orders");
  setSetting("accept_orders", "false");
  assert.equal(ordersAccepted(), false);
  const orderCount = (sqlite.prepare("SELECT COUNT(*) as n FROM orders").get() as { n: number }).n;
  const blocked = await createApiOrder({ name: "Site", phone: "9876543210", address: "12 Residency Road", pincode: "226010", lines: [{ variantId: 1, qty: 1 }] });
  assert.equal(blocked.ok, false);
  if (blocked.ok) return;
  assert.equal(blocked.code, "orders_closed");
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM orders").get() as { n: number }).n, orderCount);
  setSetting("accept_orders", "true");
  assert.equal(ordersAccepted(), true);
  process.env.ACCEPT_ORDERS = "false";
  assert.equal(ordersAccepted(), false);
  delete process.env.ACCEPT_ORDERS;

  const sync = await import("../src/lib/partner-sync");
  const body = JSON.stringify({ items: [{ sku: "missing-sku", name: "Should not be created" }] });
  process.env.PARTNER_SYNC_SECRET = "phase2-test-secret";
  const signature = sync.signPartnerBody(body, "phase2-test-secret");
  assert.equal(sync.verifyPartnerSignature(body, signature, "phase2-test-secret"), true);
  assert.equal(sync.verifyPartnerSignature(body, "deadbeef", "phase2-test-secret"), false);
  const accepted = sync.acceptPartnerSync("catalog", body, signature);
  assert.equal(accepted.status, 200);
  const rejected = sync.acceptPartnerSync("catalog", body, "00");
  assert.equal(rejected.status, 401);
  delete process.env.PARTNER_API_BASE_URL;
  delete process.env.PARTNER_SYNC_SECRET;
  const skipped = await sync.outboundSync("stock", { ping: true });
  assert.equal(skipped.skipped, true);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM products").get() as { n: number }).n, before.products);

  const media = await import("../src/lib/media");
  assert.equal(media.mediaBackend(), "local");
  const stored = await media.storeMedia({ bytes: Buffer.from("jpeg-bytes"), contentType: "image/jpeg", folder: "pod", filename: "a.jpg" });
  assert.equal(stored.storage, "local");
  assert.match(stored.url, /^\/uploads\/pod\//);
  assert.equal(fs.readFileSync(path.join(process.env.UPLOAD_DIR, stored.key)).toString(), "jpeg-bytes");
  process.env.S3_BUCKET = "conmart-media-mumbai-980338";
  process.env.AWS_ACCESS_KEY_ID = "AKIAIOSFODNN7EXAMPLE";
  process.env.AWS_SECRET_ACCESS_KEY = "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY";
  process.env.AWS_REGION = "ap-south-1";
  assert.equal(media.mediaBackend(), "s3");
  const signed = media.presignPut({ key: "pod/example.jpg", contentType: "image/jpeg", now: new Date("2026-01-01T00:00:00Z") });
  assert.ok(signed?.includes("X-Amz-Algorithm=AWS4-HMAC-SHA256"));
  assert.ok(signed?.includes("conmart-media-mumbai-980338"));
  delete process.env.S3_BUCKET;
  delete process.env.AWS_ACCESS_KEY_ID;
  delete process.env.AWS_SECRET_ACCESS_KEY;

  const { suggestCatalog } = await import("../src/lib/search-suggest");
  const tmt = suggestCatalog("tmt", "lucknow");
  assert.equal(tmt.products.some((product) => /ptmt/i.test(product.title)), false);
  const sariya = suggestCatalog("sariya", "lucknow");
  assert.equal(sariya.products.some((product) => /stainless|sink|lock|tape/i.test(product.title)), false);

  const { dispatchV1 } = await import("../src/lib/v1/router");
  const response = await dispatchV1(new Request("http://127.0.0.1/api/v1/openapi.json"), ["openapi.json"]);
  assert.equal(response.status, 200);
  const spec = await response.json() as { openapi: string; paths: Record<string, unknown> };
  assert.equal(spec.openapi, "3.1.0");
  for (const route of ["/cities", "/pincode/check", "/config", "/catalog", "/categories", "/search", "/auth/otp", "/cart", "/checkout/quote", "/orders", "/orders/{id}/track", "/custom/quote", "/devices/push-token", "/rider/auth", "/rider/me", "/rider/location", "/rider/orders/{id}/pod", "/partner/sync/catalog"]) {
    assert.ok(spec.paths[route], route);
  }
});
