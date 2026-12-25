import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const ready = (async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-legacy-res-"));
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

test("legacy deducted orders close leftover reservations so sellable equals qty", async () => {
  const { getSqlite, nowIso } = await ready;
  const sqlite = getSqlite();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const variant = sqlite.prepare("SELECT id FROM variants ORDER BY id LIMIT 1").get() as { id: number };
  sqlite.prepare("UPDATE inventory SET qty = 9, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(variant.id, store.id);

  let warehouse = sqlite.prepare("SELECT id FROM ops_warehouses WHERE store_id = ?").get(store.id) as { id: number } | undefined;
  if (!warehouse) {
    sqlite.prepare("INSERT INTO ops_warehouses (city_id, code, name, address, active, store_id, stock_sync) VALUES (?, 'LEG-WH', 'Legacy WH', '', 1, ?, 1)").run(lucknow.id, store.id);
    warehouse = sqlite.prepare("SELECT id FROM ops_warehouses WHERE store_id = ?").get(store.id) as { id: number };
  }

  const inserted = sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, stock_deducted)
       VALUES ('CM10002', 'legacy-cm10002', ?, ?, 'Site', '226010', 'delivered', 'cod', 'paid', 1000, 1000, ?, ?, 1)`,
    )
    .run(lucknow.id, store.id, nowIso(), nowIso());
  const orderId = Number(inserted.lastInsertRowid);
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise) VALUES (?, ?, 'Cement', 1, 1000)").run(orderId, variant.id);
  sqlite
    .prepare(
      `INSERT INTO ops_reservations (warehouse_id, order_id, variant_id, kind, qty_delta, staff_id, note, created_at)
       VALUES (?, ?, ?, 'reserve', 1, NULL, 'order', ?)`,
    )
    .run(warehouse.id, orderId, variant.id, nowIso());

  const { sellableForStore, reservedForStore, onHandForStore } = await import("../src/lib/sellable");
  assert.equal(onHandForStore(store.id, variant.id), 9);
  assert.equal(reservedForStore(store.id, variant.id), 1);
  assert.equal(sellableForStore(store.id, variant.id), 8);

  const beforeOrder = sqlite.prepare("SELECT status, payment_status as pay, stock_deducted as deducted, total_paise as total FROM orders WHERE id = ?").get(orderId) as {
    status: string;
    pay: string;
    deducted: number;
    total: number;
  };

  sqlite.prepare("DELETE FROM settings WHERE key = 'legacy_reservation_close_v1'").run();
  const { closeLegacyDeductedReservations } = await import("../src/lib/ops/reservations");
  assert.equal(closeLegacyDeductedReservations(sqlite), 1);
  assert.equal(onHandForStore(store.id, variant.id), 9);
  assert.equal(reservedForStore(store.id, variant.id), 0);
  assert.equal(sellableForStore(store.id, variant.id), 9);

  const afterOrder = sqlite.prepare("SELECT status, payment_status as pay, stock_deducted as deducted, total_paise as total FROM orders WHERE id = ?").get(orderId) as {
    status: string;
    pay: string;
    deducted: number;
    total: number;
  };
  assert.deepEqual(afterOrder, beforeOrder);
  const note = sqlite.prepare("SELECT note, kind, qty_delta as qty FROM ops_reservations WHERE order_id = ? AND kind = 'consume'").get(orderId) as { note: string; kind: string; qty: number };
  assert.equal(note.note, "legacy-backfill");
  assert.equal(note.qty, -1);

  assert.equal(closeLegacyDeductedReservations(sqlite), 0);
  const consumeCount = sqlite.prepare("SELECT COUNT(*) as n FROM ops_reservations WHERE order_id = ? AND kind = 'consume'").get(orderId) as { n: number };
  assert.equal(consumeCount.n, 1);
});

test("legacy deducted orders are not deducted again at handover", async () => {
  const { getSqlite, nowIso } = await ready;
  const sqlite = getSqlite();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const variant = sqlite.prepare("SELECT id FROM variants ORDER BY id LIMIT 1").get() as { id: number };
  sqlite.prepare("UPDATE inventory SET qty = 9, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(variant.id, store.id);
  const inserted = sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_rider_id, delivery_status, stock_deducted)
       VALUES ('CM10005', 'legacy-cm10005', ?, ?, 'Site', '226010', 'confirmed', 'cod', 'pending', 1000, 1000, ?, ?, ?, 'AT_WAREHOUSE', 1)`,
    )
    .run(lucknow.id, store.id, nowIso(), nowIso(), rider.id);
  const orderId = Number(inserted.lastInsertRowid);
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise) VALUES (?, ?, 'Cement', 1, 1000)").run(orderId, variant.id);
  const { handoverOrder, deductStockOnce } = await import("../src/lib/handover");
  const stock = deductStockOnce(orderId);
  assert.equal(stock.ok, true);
  if (!stock.ok) return;
  assert.equal(stock.deducted, false);
  const handed = handoverOrder({ orderId, riderId: rider.id, actor: "warehouse" });
  assert.equal(handed.ok, true);
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty, 9);
});

test("a new order still reserves and handover deducts stock once", async () => {
  const { getSqlite } = await ready;
  const sqlite = getSqlite();
  sqlite.prepare("UPDATE settings SET value = 'true' WHERE key = 'accept_orders'").run();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const variant = sqlite
    .prepare(
      `SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id
       LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
       WHERE p.listing != 'custom' AND v.enabled = 1 AND p.enabled = 1
       ORDER BY COALESCE(cp.price_paise, v.price_paise) DESC LIMIT 1`,
    )
    .get(lucknow.id) as { id: number };
  sqlite.prepare("UPDATE inventory SET qty = 8, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(variant.id, store.id);
  const { createApiOrder } = await import("../src/lib/api-orders");
  const placed = await createApiOrder({
    name: "New Flow Buyer",
    phone: "9876503001",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    lines: [{ variantId: variant.id, qty: 1 }],
  });
  assert.equal(placed.ok, true, placed.ok ? "" : placed.error);
  if (!placed.ok) return;
  const { reservedForStore, sellableForStore } = await import("../src/lib/sellable");
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty, 8);
  assert.equal(reservedForStore(store.id, variant.id) >= 1, true);
  assert.equal(sellableForStore(store.id, variant.id) <= 7, true);
  const { handoverOrder } = await import("../src/lib/handover");
  const first = handoverOrder({ orderId: placed.orderId, riderId: rider.id, actor: "warehouse" });
  assert.equal(first.ok, true);
  const mid = (sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty;
  assert.equal(mid, 7);
  const second = handoverOrder({ orderId: placed.orderId, riderId: rider.id, actor: "warehouse" });
  assert.equal(second.ok, true);
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty, 7);
});
