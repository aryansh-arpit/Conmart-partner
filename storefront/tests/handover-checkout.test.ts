import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const ready = (async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-handover-"));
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

test("rider cannot pick up before warehouse handover, and stock deducts once", async () => {
  const { getDb, getSqlite, nowIso } = await ready;
  const sqlite = getSqlite();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const variant = sqlite.prepare("SELECT id FROM variants ORDER BY id LIMIT 1").get() as { id: number };
  sqlite.prepare("UPDATE inventory SET qty = 10, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(variant.id, store.id);
  const schema = await import("../src/lib/db/schema");
  const inserted = getDb().insert(schema.orders).values({
    number: "CM-HAND-1",
    publicToken: "hand-1",
    cityId: lucknow.id,
    storeId: store.id,
    addressLine: "12 Site Road",
    pincode: "226010",
    paymentMethod: "cod",
    subtotalPaise: 20000,
    totalPaise: 20000,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }).run();
  const orderId = Number(inserted.lastInsertRowid);
  getDb().insert(schema.orderItems).values({ orderId, variantId: variant.id, name: "Cement", qty: 2, unitPaise: 10000, weightGrams: 1000 }).run();
  sqlite.prepare("UPDATE orders SET stock_deducted = 0 WHERE id = ?").run(orderId);
  const delivery = await import("../src/lib/delivery");
  assert.equal(delivery.assignRider(orderId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "AT_WAREHOUSE", { actor: "test" }).ok, true);
  const blocked = delivery.transitionDelivery(orderId, rider.id, "PICKED_UP", { actor: "test" });
  assert.equal(blocked.ok, false);
  if (blocked.ok) return;
  assert.equal(blocked.code, "HANDOVER_REQUIRED");
  assert.ok(blocked.messages?.hi);
  const before = (sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty;
  const { handoverOrder } = await import("../src/lib/handover");
  const first = handoverOrder({ orderId, riderId: rider.id, actor: "warehouse" });
  assert.equal(first.ok, true);
  const mid = (sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty;
  assert.equal(mid, before - 2);
  const second = handoverOrder({ orderId, riderId: rider.id, actor: "warehouse" });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.replayed, true);
  const after = (sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number }).qty;
  assert.equal(after, mid);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "PICKED_UP", { actor: "test" }).ok, true);
});

test("existing orders including a CM10008-style row are marked stock deducted and handed over", async () => {
  const { getSqlite } = await ready;
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO orders (number, public_token, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status, stock_deducted)
     VALUES ('CM10008', 'cm-live', ?, 'Site', '226010', 'out_for_delivery', 'cod', 'pending', 1000, 1000, ?, ?, 'OUT_FOR_DELIVERY', 0)`,
  ).run(city.id, now, now);
  sqlite.prepare("DELETE FROM settings WHERE key = 'handover_stock_backfill_v1'").run();
  const { backfillHandoverAndStock } = await import("../src/lib/handover");
  backfillHandoverAndStock(sqlite);
  const row = sqlite.prepare("SELECT stock_deducted as deducted, handed_over_at as handed, payment_status as pay FROM orders WHERE number = 'CM10008'").get() as { deducted: number; handed: string | null; pay: string };
  assert.equal(row.deducted, 1);
  assert.ok(row.handed);
  assert.equal(row.pay, "pending");
});

test("duplicate checkout with the same idempotency key returns the first order", async () => {
  const { getSqlite } = await ready;
  const sqlite = getSqlite();
  sqlite.prepare("UPDATE settings SET value = 'true' WHERE key = 'accept_orders'").run();
  const variant = sqlite.prepare("SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.listing != 'custom' AND v.enabled = 1 LIMIT 1").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };
  sqlite.prepare("UPDATE inventory SET qty = 50, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(variant.id, store.id);
  const { createApiOrder } = await import("../src/lib/api-orders");
  const input = {
    name: "Site Lead",
    phone: "9876501234",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    idempotencyKey: "dup-key-1",
    lines: [{ variantId: variant.id, qty: 20 }],
  };
  const first = await createApiOrder(input);
  const second = await createApiOrder(input);
  assert.equal(first.ok, true, first.ok ? "" : first.error);
  assert.equal(second.ok, true);
  if (!first.ok || !second.ok) return;
  assert.equal(second.orderId, first.orderId);
  const count = (sqlite.prepare("SELECT COUNT(*) as n FROM orders WHERE guest_phone = '919876501234' OR guest_phone = '9876501234'").get() as { n: number }).n;
  assert.equal(count, 1);
  const razor = await createApiOrder({ ...input, payment: "cod", idempotencyKey: "dup-key-2", phone: "9876501235" });
  const razorAgain = await createApiOrder({ ...input, payment: "cod", idempotencyKey: "dup-key-2", phone: "9876501235" });
  assert.equal(razor.ok && razorAgain.ok && razor.orderId === razorAgain.orderId, true);
});
