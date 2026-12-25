import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-eta-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "eta-secret";
process.env.OTP_DEV_MODE = "true";

test("ETA remaining uses confirmed_at and overdue copy never refreshes the full aim", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const tracking = await import("../src/lib/order-tracking");
  const { openApiDocument } = await import("../src/lib/openapi");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100099', 'Eta Buyer', datetime('now'))").run().lastInsertRowid);
  const placed = new Date(Date.now() - 10 * 60_000).toISOString();
  const confirmed = new Date(Date.now() - 5 * 60_000).toISOString();
  const orderId = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
         VALUES ('CMETA1', 'tok-eta', ?, 'Eta Buyer', '919811100099', ?, 'Site', '226001', 'confirmed', 'cod', 'pending', 10000, 10000, ?, ?)`,
      )
      .run(customerId, city.id, placed, placed).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'placed', '', 'buyer', ?)").run(orderId, placed);
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'confirmed', '', 'desk', ?)").run(orderId, confirmed);

  const onTime = tracking.computeEtaState({
    status: "confirmed",
    deliveryStatus: "",
    createdAt: placed,
    confirmedAt: confirmed,
    pincode: "226001",
    cityId: city.id,
  });
  assert.equal(onTime.etaState, "on_time");
  assert.ok((onTime.etaMinutes || 0) > 0);
  assert.ok((onTime.etaMinutes || 0) < 45);

  const overdue = tracking.computeEtaState(
    {
      status: "confirmed",
      deliveryStatus: "",
      createdAt: placed,
      confirmedAt: confirmed,
      pincode: "226001",
      cityId: city.id,
    },
    Date.parse(confirmed) + 3 * 60 * 60_000,
  );
  assert.equal(overdue.etaState, "overdue");
  assert.equal(overdue.etaMinutes, null);

  const live = tracking.listActiveOrders(customerId, "hinglish");
  assert.equal(live[0]?.number, "CMETA1");
  if (live[0]?.etaState === "on_time") assert.match(live[0].etaText, /mein aa raha hai/);

  sqlite.prepare("UPDATE orders SET created_at = ?, updated_at = ? WHERE id = ?").run(new Date(Date.now() - 26 * 60 * 60_000).toISOString(), new Date().toISOString(), orderId);
  sqlite.prepare("UPDATE order_events SET created_at = ? WHERE order_id = ? AND status = 'confirmed'").run(new Date(Date.now() - 26 * 60 * 60_000).toISOString(), orderId);
  const late = tracking.listActiveOrders(customerId, "en")[0];
  assert.equal(late?.statusLabel, "Confirmed");
  assert.equal(late?.etaState, "none");
  assert.equal(late?.etaMinutes, null);
  assert.equal(late?.etaText, "");
  assert.equal(late?.isLate, false);
  sqlite.prepare("UPDATE orders SET status = 'out_for_delivery', delivery_status = 'OUT_FOR_DELIVERY' WHERE id = ?").run(orderId);
  const ofdLate = tracking.listActiveOrders(customerId, "en")[0];
  assert.equal(ofdLate?.etaState, "overdue");
  assert.equal(ofdLate?.isLate, true);
  assert.equal(ofdLate?.etaText, "Running late — arriving soon");
  const lateHi = tracking.listActiveOrders(customerId, "hi")[0];
  assert.equal(lateHi?.etaText, "थोड़ी देरी — जल्द पहुँच रहा है");
  const lateHinglish = tracking.listActiveOrders(customerId, "hinglish")[0];
  assert.equal(lateHinglish?.etaText, "Thodi der — jaldi pahunch raha hai");

  sqlite.prepare("UPDATE orders SET status = 'delivered' WHERE id = ?").run(orderId);
  const delivered = tracking.computeEtaState({
    status: "delivered",
    deliveryStatus: "OUT_FOR_DELIVERY",
    createdAt: placed,
    confirmedAt: confirmed,
    pincode: "226001",
    cityId: city.id,
  });
  assert.equal(delivered.etaState, "none");
  assert.equal(tracking.listActiveOrders(customerId, "en").length, 0);

  const doc = openApiDocument();
  const active = doc.paths["/me/orders/active"] as { get: { summary: string } };
  assert.match(active.get.summary, /firstItemImage/);
  assert.match(active.get.summary, /moreCount/);
  const detail = doc.paths["/me/orders/{id}"] as { get: { summary: string } };
  assert.match(active.get.summary, /etaState/);
  assert.match(detail.get.summary, /etaState/);
});
