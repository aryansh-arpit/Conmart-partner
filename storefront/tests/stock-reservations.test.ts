import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const ready = (async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-reserve-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  process.env.UPLOAD_DIR = path.join(dir, "uploads");
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  return import("../src/lib/db/index");
})();

async function fixture() {
  const { getSqlite, nowIso } = await ready;
  const sqlite = getSqlite();
  sqlite.prepare("UPDATE settings SET value = 'true' WHERE key = 'accept_orders'").run();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const variant = sqlite
    .prepare(
      `SELECT v.id, COALESCE(cp.price_paise, v.price_paise) as pricePaise FROM variants v
       JOIN products p ON p.id = v.product_id
       LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
       WHERE p.listing != 'custom' AND v.enabled = 1 AND p.enabled = 1
       ORDER BY COALESCE(cp.price_paise, v.price_paise) DESC LIMIT 1`,
    )
    .get(lucknow.id) as { id: number; pricePaise: number };
  sqlite.prepare("UPDATE inventory SET qty = 8, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(variant.id, store.id);
  return { sqlite, nowIso, lucknow, store, variant };
}

test("order placement reserves sellable stock and cancel releases it", async () => {
  const { sqlite, store, variant } = await fixture();
  const { sellableForStore, reservedForStore } = await import("../src/lib/sellable");
  const { createApiOrder } = await import("../src/lib/api-orders");
  const before = sellableForStore(store.id, variant.id);
  const placed = await createApiOrder({
    name: "Reserve Buyer",
    phone: "9876502001",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    idempotencyKey: "reserve-1",
    lines: [{ variantId: variant.id, qty: 2 }],
  });
  assert.equal(placed.ok, true, placed.ok ? "" : placed.error);
  if (!placed.ok) return;
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty, 8);
  assert.equal(reservedForStore(store.id, variant.id), 2);
  assert.equal(sellableForStore(store.id, variant.id), before - 2);
  const replay = await createApiOrder({
    name: "Reserve Buyer",
    phone: "9876502001",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    idempotencyKey: "reserve-1",
    lines: [{ variantId: variant.id, qty: 2 }],
  });
  assert.equal(replay.ok && replay.orderId === placed.orderId, true);
  assert.equal(reservedForStore(store.id, variant.id), 2);
  const { cancelOrderRecord } = await import("../src/lib/admin-phase1");
  assert.equal(cancelOrderRecord(placed.orderId, "owner@conmart.in", "changed mind").ok, true);
  assert.equal(reservedForStore(store.id, variant.id), 0);
  assert.equal(sellableForStore(store.id, variant.id), before);
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty, 8);
});

test("handover converts the reservation into a physical deduction exactly once", async () => {
  const { sqlite, store, variant, nowIso } = await fixture();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const { createApiOrder } = await import("../src/lib/api-orders");
  const placed = await createApiOrder({
    name: "Handover Buyer",
    phone: "9876502002",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    lines: [{ variantId: variant.id, qty: 1 }],
  });
  assert.equal(placed.ok, true, placed.ok ? "" : placed.error);
  if (!placed.ok) return;
  const { reservedForStore, sellableForStore } = await import("../src/lib/sellable");
  assert.equal(reservedForStore(store.id, variant.id), 1);
  const { handoverOrder } = await import("../src/lib/handover");
  const first = handoverOrder({ orderId: placed.orderId, riderId: rider.id, actor: "warehouse", staffId: 1, staffName: "Asha", staffKind: "ops" });
  assert.equal(first.ok, true);
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty, 7);
  assert.equal(reservedForStore(store.id, variant.id), 0);
  assert.equal(sellableForStore(store.id, variant.id), 7);
  const second = handoverOrder({ orderId: placed.orderId, riderId: rider.id, actor: "warehouse" });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.replayed, true);
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty, 7);
  const staff = sqlite.prepare("SELECT handed_over_staff_name as name, handed_over_staff_kind as kind FROM orders WHERE id = ?").get(placed.orderId) as { name: string; kind: string };
  assert.equal(staff.name, "Asha");
  assert.equal(staff.kind, "ops");
  void nowIso;
});

test("two checkouts cannot both take the last sellable unit", async () => {
  const { sqlite, store, variant } = await fixture();
  sqlite.prepare("UPDATE inventory SET qty = 0 WHERE variant_id = ?").run(variant.id);
  sqlite.prepare("UPDATE inventory SET qty = 1, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(variant.id, store.id);
  const { createApiOrder } = await import("../src/lib/api-orders");
  const first = await createApiOrder({
    name: "Last Unit A",
    phone: "9876502003",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    lines: [{ variantId: variant.id, qty: 1 }],
  });
  const second = await createApiOrder({
    name: "Last Unit B",
    phone: "9876502004",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    lines: [{ variantId: variant.id, qty: 1 }],
  });
  assert.equal(first.ok, true, first.ok ? "" : first.error);
  assert.equal(second.ok, false);
  const { sellableForStore } = await import("../src/lib/sellable");
  assert.equal(sellableForStore(store.id, variant.id), 0);
});

test("out of stock products stay listed after in-stock items", async () => {
  const { sqlite, lucknow, store } = await fixture();
  const inserted = sqlite
    .prepare(
      `INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing)
       VALUES ('reserve-oos-item', 'RSV-OOS', 'Reserve OOS Cement', 'oos', '', 'Test', 'bag', 1, 0, 1800, 0, 'reserve oos cement', '', 'priced')`,
    )
    .run();
  const productId = Number(inserted.lastInsertRowid);
  const variant = sqlite.prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, 'RSV-OOS', 'Standard', 'Test', '', '', 10000, 1)`).run(productId);
  sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 0, 1)`).run(Number(variant.lastInsertRowid), store.id);
  const { productCards, listingItems, productBySlug } = await import("../src/lib/read");
  const cards = productCards({ cityId: lucknow.id, limit: 100000 });
  assert.ok(cards.some((card) => card.id === productId && card.qty <= 0));
  const listed = listingItems({ cityId: lucknow.id });
  assert.ok(listed.some((item) => item.id === productId && item.qty <= 0));
  const pdp = productBySlug("reserve-oos-item", lucknow.id);
  assert.ok(pdp);
  assert.equal(pdp!.variants[0]?.qty, 0);
  const lastInStock = listed.map((item) => item.qty > 0).lastIndexOf(true);
  const oosIndex = listed.findIndex((item) => item.id === productId);
  if (lastInStock >= 0 && oosIndex >= 0) assert.ok(oosIndex > lastInStock);
});

test("backfill skips orders that already deducted stock", async () => {
  const { sqlite, store, variant, nowIso } = await fixture();
  const inserted = sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, stock_deducted)
       VALUES ('CM-DED-1', 'ded-1', ?, ?, 'Site', '226010', 'placed', 'cod', 'pending', 1000, 1000, ?, ?, 1)`,
    )
    .run((sqlite.prepare("SELECT city_id as id FROM stores WHERE id = ?").get(store.id) as { id: number }).id, store.id, nowIso(), nowIso());
  const orderId = Number(inserted.lastInsertRowid);
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise) VALUES (?, ?, 'Cement', 1, 1000)").run(orderId, variant.id);
  sqlite.prepare("DELETE FROM settings WHERE key = 'stock_reservation_backfill_v1'").run();
  const { backfillOpenReservations } = await import("../src/lib/ops/reservations");
  backfillOpenReservations();
  const reserved = sqlite.prepare("SELECT COUNT(*) as n FROM ops_reservations WHERE order_id = ?").get(orderId) as { n: number };
  assert.equal(reserved.n, 0);
});

test("unpaid razorpay orders expire after 30 minutes and release the reservation", async () => {
  const { sqlite, store, variant, lucknow } = await fixture();
  sqlite.prepare("UPDATE payment_toggles SET online_enabled = 1 WHERE city_id = ? OR city_id IS NULL").run(lucknow.id);
  process.env.RAZORPAY_KEY_ID = "rzp_test_key";
  process.env.RAZORPAY_KEY_SECRET = "rzp_test_secret";
  const { createApiOrder } = await import("../src/lib/api-orders");
  const placed = await createApiOrder({
    name: "Pay Later",
    phone: "9876502005",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "razorpay",
    lines: [{ variantId: variant.id, qty: 1 }],
  });
  assert.equal(placed.ok, true, placed.ok ? "" : placed.error);
  if (!placed.ok) return;
  const { reservedForStore, RAZORPAY_UNPAID_TTL_MS } = await import("../src/lib/sellable");
  const reservedAfterPlace = reservedForStore(store.id, variant.id);
  assert.equal(reservedAfterPlace >= 1, true);
  sqlite.prepare("UPDATE orders SET created_at = ? WHERE id = ?").run(new Date(Date.now() - RAZORPAY_UNPAID_TTL_MS - 1000).toISOString(), placed.orderId);
  const { sweepExpiredRazorpayOrders } = await import("../src/lib/payment-expiry");
  assert.equal(sweepExpiredRazorpayOrders() >= 1, true);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(placed.orderId) as { status: string }).status, "cancelled");
  assert.equal(reservedForStore(store.id, variant.id), reservedAfterPlace - 1);
});

test("admin can unlock a locked delivery OTP and the unlock is audited", async () => {
  const { getSqlite, nowIso } = await ready;
  const sqlite = getSqlite();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const inserted = sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, pod_otp, pod_otp_attempts, pod_otp_locked_until)
       VALUES ('CM-OTP-LOCK', 'otp-lock', ?, 'Site', '226010', 'out_for_delivery', 'cod', 'pending', 1000, 1000, ?, ?, '1234', 5, ?)`,
    )
    .run(lucknow.id, nowIso(), nowIso(), new Date(Date.now() + 15 * 60 * 1000).toISOString());
  const orderId = Number(inserted.lastInsertRowid);
  const { unlockPodOtp, verifyPodOtp } = await import("../src/lib/pod-security");
  const locked = verifyPodOtp(orderId, "0000", "rider");
  assert.equal(locked.ok, false);
  const unlocked = unlockPodOtp(orderId, { id: 1, name: "Owner", email: "owner@conmart.in" });
  assert.equal(unlocked.ok, true);
  const row = sqlite.prepare("SELECT pod_otp_attempts as attempts, pod_otp_locked_until as locked FROM orders WHERE id = ?").get(orderId) as { attempts: number; locked: string | null };
  assert.equal(row.attempts, 0);
  assert.equal(row.locked, null);
  const audit = sqlite.prepare("SELECT detail FROM audit_log WHERE action = 'order.pod_otp_unlock' AND entity_id = ?").get(String(orderId)) as { detail: string } | undefined;
  assert.ok(audit?.detail.includes("Owner"));
});

test("ops handover endpoint requires dispatch permission and logs the staff name", async () => {
  const { sqlite, store, variant, nowIso } = await fixture();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const cityId = (sqlite.prepare("SELECT city_id as id FROM stores WHERE id = ?").get(store.id) as { id: number }).id;
  let warehouse = sqlite.prepare("SELECT id FROM ops_warehouses WHERE store_id = ?").get(store.id) as { id: number } | undefined;
  if (!warehouse) {
    sqlite.prepare("INSERT INTO ops_warehouses (city_id, code, name, address, active, store_id, stock_sync) VALUES (?, 'RSV-WH', 'Reserve WH', '', 1, ?, 1)").run(cityId, store.id);
    warehouse = sqlite.prepare("SELECT id FROM ops_warehouses WHERE store_id = ?").get(store.id) as { id: number };
  }
  const { hashPassword } = await import("../src/lib/passwords");
  const pickerId = Number(
    sqlite
      .prepare(`INSERT INTO ops_staff (code, name, role, pin_hash, active, failed_attempts, created_at) VALUES ('RSV-PCK', 'Picker', 'picker', ?, 1, 0, ?)`)
      .run(hashPassword("1111"), nowIso()).lastInsertRowid,
  );
  const dispatcherId = Number(
    sqlite
      .prepare(`INSERT INTO ops_staff (code, name, role, pin_hash, active, failed_attempts, created_at) VALUES ('RSV-DSP', 'Dispatcher Asha', 'dispatcher', ?, 1, 0, ?)`)
      .run(hashPassword("1111"), nowIso()).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO ops_staff_warehouses (staff_id, warehouse_id) VALUES (?, ?)").run(pickerId, warehouse.id);
  sqlite.prepare("INSERT INTO ops_staff_warehouses (staff_id, warehouse_id) VALUES (?, ?)").run(dispatcherId, warehouse.id);
  const { issueOpsSession } = await import("../src/lib/ops/session");
  const pickerToken = issueOpsSession(pickerId, warehouse.id);
  const dispatcherToken = issueOpsSession(dispatcherId, warehouse.id);
  const orderInsert = sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_rider_id, delivery_status, stock_deducted)
       VALUES ('CM-OPS-HAND', 'ops-hand', ?, ?, 'Site', '226010', 'confirmed', 'cod', 'pending', 1000, 1000, ?, ?, ?, 'AT_WAREHOUSE', 0)`,
    )
    .run(cityId, store.id, nowIso(), nowIso(), rider.id);
  const orderId = Number(orderInsert.lastInsertRowid);
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise) VALUES (?, ?, 'Cement', 1, 1000)").run(orderId, variant.id);
  const { reserveForOrder } = await import("../src/lib/ops/reservations");
  reserveForOrder(orderId);
  const { handleV1 } = await import("../src/lib/v1/router");
  const denied = await handleV1(
    new Request(`http://127.0.0.1/api/v1/ops/orders/${orderId}/handover`, {
      method: "POST",
      headers: { authorization: `Bearer ${pickerToken}`, "content-type": "application/json" },
      body: JSON.stringify({ riderId: rider.id }),
    }),
    ["ops", "orders", String(orderId), "handover"],
  );
  assert.equal(denied.status, 403);
  const allowed = await handleV1(
    new Request(`http://127.0.0.1/api/v1/ops/orders/${orderId}/handover`, {
      method: "POST",
      headers: { authorization: `Bearer ${dispatcherToken}`, "content-type": "application/json" },
      body: JSON.stringify({ riderId: rider.id }),
    }),
    ["ops", "orders", String(orderId), "handover"],
  );
  const body = (await allowed.json()) as { ok: boolean; data?: { staffName: string; staffId: number } };
  assert.equal(allowed.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  assert.equal(body.data?.staffName, "Dispatcher Asha");
  assert.equal(body.data?.staffId, dispatcherId);
});

test("COD mismatch rows include expected, collected, difference, rider, and time", async () => {
  const { getSqlite, nowIso } = await ready;
  const sqlite = getSqlite();
  const rider = sqlite.prepare("SELECT id, name FROM riders WHERE phone = '919000000001'").get() as { id: number; name: string };
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_rider_id, cod_collected_paise, cod_collected_at, cod_mismatch)
       VALUES ('CM-COD-MIS', 'cod-mis', ?, 'Site', '226010', 'delivered', 'cod', 'collected', 50000, 50000, ?, ?, ?, 45000, ?, 1)`,
    )
    .run(lucknow.id, nowIso(), nowIso(), rider.id, nowIso());
  const { riderCashRows } = await import("../src/lib/cod-collection");
  const row = riderCashRows(0).find((item) => item.id === rider.id);
  const mismatch = row?.mismatches.find((item) => item.number === "CM-COD-MIS");
  assert.ok(mismatch);
  assert.equal(mismatch!.expectedPaise, 50000);
  assert.equal(mismatch!.collectedPaise, 45000);
  assert.equal(mismatch!.differencePaise, -5000);
  assert.equal(mismatch!.riderName, rider.name);
  assert.ok(mismatch!.collectedAt);
});
