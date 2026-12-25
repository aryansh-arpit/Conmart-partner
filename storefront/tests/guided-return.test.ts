import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-guided-return-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.SECRET_KEY = "guided-return-secret";
process.env.ADMIN_PASSWORD = "test-admin-password";

test("damage window, change-of-mind exchange, and outside-window attempt log", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { openGuidedReturn, createExchangeOrder, listDeliveredReturnItems } = await import("../src/lib/guided-return");
  const { returnWindowCopy, returnWindowHours } = await import("../src/lib/return-policy");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100266', 'Return Buyer', datetime('now'))").run().lastInsertRowid);
  const variant = sqlite.prepare("SELECT id, price_paise as price FROM variants WHERE price_paise > 0 LIMIT 1").get() as { id: number; price: number };
  const now = new Date().toISOString();
  function place(number: string, deliveredAt: string) {
    const id = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, delivery_paise, total_paise, delivered_at, delivery_status, created_at, updated_at)
           VALUES (?, ?, ?, 'Buyer', '919811100266', ?, 'Site', '226001', 'delivered', 'cod', 'collected', 10000, 4900, 14900, ?, 'DELIVERED', ?, ?)`,
        )
        .run(number, `${number}-tok`, customerId, city.id, deliveredAt, now, now).lastInsertRowid,
    );
    const itemId = Number(sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise) VALUES (?, ?, 'Cement bag', 1, 10000)").run(id, variant.id).lastInsertRowid);
    return { id, itemId };
  }
  const fresh = place("CM50001", new Date(Date.now() - 2 * 60 * 60_000).toISOString());
  const old = place("CM50002", new Date(Date.now() - 30 * 60 * 60_000).toISOString());
  const mind = place("CM50003", new Date(Date.now() - 48 * 60 * 60_000).toISOString());
  const mindLate = place("CM50004", new Date(Date.now() - 80 * 60 * 60_000).toISOString());
  const damageLate = place("CM50005", new Date(Date.now() - 13 * 60 * 60_000).toISOString());

  assert.equal(returnWindowHours("damage"), 12);
  assert.equal(returnWindowHours("change_of_mind"), 72);
  assert.equal(returnWindowCopy("hinglish"), "3 din ke andar exchange; damage 12 ghante ke andar report karein.");
  assert.match(returnWindowCopy("en"), /Exchange within 3 days/);
  assert.match(returnWindowCopy("hi"), /3 दिन के अंदर एक्सचेंज/);
  assert.ok(listDeliveredReturnItems(customerId).some((row) => row.orderNumber === "CM50001"));

  const damaged = openGuidedReturn({ orderId: fresh.id, customerId, itemId: fresh.itemId, qty: 1, reason: "damaged", reasonText: "bag torn" });
  assert.equal(damaged.ok, true);
  if (damaged.ok) assert.equal(damaged.kind, "refund");

  const late = openGuidedReturn({ orderId: old.id, customerId, itemId: old.itemId, qty: 1, reason: "damaged" });
  assert.equal(late.ok, false);
  if (!late.ok) assert.equal(late.code, "RETURN_WINDOW_CLOSED");
  const damageAfter12 = openGuidedReturn({ orderId: damageLate.id, customerId, itemId: damageLate.itemId, qty: 1, reason: "damaged" });
  assert.equal(damageAfter12.ok, false);
  if (!damageAfter12.ok) assert.equal(damageAfter12.code, "RETURN_WINDOW_CLOSED");
  const mindAfter72 = openGuidedReturn({ orderId: mindLate.id, customerId, itemId: mindLate.itemId, qty: 1, reason: "change_of_mind" });
  assert.equal(mindAfter72.ok, false);
  if (!mindAfter72.ok) assert.equal(mindAfter72.code, "RETURN_WINDOW_CLOSED");
  const attempts = sqlite.prepare("SELECT COUNT(*) as n FROM return_attempts WHERE order_id = ?").get(old.id) as { n: number };
  assert.equal(attempts.n, 1);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM return_cases WHERE order_id = ?").get(old.id) as { n: number }).n, 0);

  const exchange = openGuidedReturn({ orderId: mind.id, customerId, itemId: mind.itemId, qty: 1, reason: "change_of_mind" });
  assert.equal(exchange.ok, true);
  if (!exchange.ok) return;
  assert.equal(exchange.kind, "exchange");
  assert.equal(exchange.riderFeePaise, 4900);
  const created = createExchangeOrder({ returnCaseId: exchange.returnCaseId, customerId, replacementVariantId: variant.id, qty: 1 });
  assert.equal(created.ok, true);
  if (created.ok) {
    const row = sqlite.prepare("SELECT exchange_of_order_id as original, exchange_of_item_id as item FROM orders WHERE id = ?").get(created.orderId) as { original: number; item: number };
    assert.equal(row.original, mind.id);
    assert.equal(row.item, mind.itemId);
  }
});
