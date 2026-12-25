import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-order-display-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";

test("order cards lead with the product summary and keep the order id off the title fields", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { itemsSummary, loadOrderCard, shortTiming } = await import("../src/lib/order-display");
  const { listCustomerOrders } = await import("../src/lib/api-orders");
  const { openApiDocument } = await import("../src/lib/openapi");
  const sqlite = getSqlite();

  assert.equal(itemsSummary(["UltraTech Cement", "Sand", "Bricks"]), "UltraTech Cement + 2 more");
  assert.equal(itemsSummary(["Maha PPC cement (50 kg bag) · 50 kg"]), "Maha PPC cement (50 kg bag)");
  assert.equal(shortTiming("45 minutes"), "45 min");

  const customer = sqlite.prepare("SELECT id FROM customers ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const variant = sqlite.prepare("SELECT id, name FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number; name: string };
  const customerId = customer?.id || Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919800000001', 'Order Buyer', datetime('now'))").run().lastInsertRowid);
  const now = new Date().toISOString();
  const orderId = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, area, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
         VALUES ('CM19901', 'tok-order-display', ?, 'Order Buyer', '919800000001', ?, '12 Hazratganj Market Road', 'Hazratganj', '226001', 'placed', 'cod', 'pending', 10000, 10000, ?, ?)`,
      )
      .run(customerId, city.id, now, now).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise) VALUES (?, ?, ?, 2, 5000)").run(orderId, variant.id, variant.name);
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise) VALUES (?, ?, 'River sand', 1, 2000)").run(orderId, variant.id);

  const card = loadOrderCard(orderId, { absoluteImages: true });
  assert.match(card.itemsSummary, /\+ 1 more$/);
  assert.equal(card.items.length, 2);
  assert.equal(card.items[0]?.qty, 2);
  assert.equal(card.items[0]?.price, card.items[0]?.unitPaise);
  assert.ok(card.etaText.startsWith("Arriving in "));
  assert.equal(card.etaText.includes("CM19901"), false);

  const listed = listCustomerOrders(customerId).find((order) => order.number === "CM19901");
  assert.ok(listed);
  assert.equal(listed?.itemsSummary, card.itemsSummary);
  assert.match(listed?.etaText || "", /Arriving in /);
  assert.equal(listed?.statusLabel, "Placed");
  assert.equal(listed?.isLate, false);
  assert.equal(listed?.items[0]?.name, card.items[0]?.name);
  assert.equal(listed?.number, "CM19901");
  assert.equal(listed?.firstItemName, card.items[0]?.name.split(" · ")[0]);
  assert.equal(listed?.moreCount, 1);
  assert.equal(listed?.firstItemImage, card.items[0]?.imageUrl || null);

  const doc = openApiDocument();
  const orders = doc.paths["/orders"] as { get: { summary: string }; post: { summary: string } };
  assert.match(orders.get.summary, /itemsSummary/);
  assert.match(orders.post.summary, /etaText/);
  const track = doc.paths["/orders/{id}/track"] as { get: { summary: string } };
  assert.match(track.get.summary, /items\[\]/);
});
