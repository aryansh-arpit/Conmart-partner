/**
 * Local-only demo rows for status-sync screenshots and repair dry-run.
 * Does not touch staging or production databases.
 */
import { bootstrap } from "../src/lib/bootstrap";
import { getSqlite, nowIso } from "../src/lib/db";
import { assignRider, transitionDelivery } from "../src/lib/delivery";
import { applyStaffOrderStatus } from "../src/lib/admin-order-status";

bootstrap();

const sqlite = getSqlite();
const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
const rider = sqlite.prepare("SELECT id, name FROM riders WHERE phone = '919000000001'").get() as { id: number; name: string };
sqlite.prepare("UPDATE riders SET name = 'Ramchandra', online = 1, active = 1 WHERE id = ?").run(rider.id);
const owner = sqlite.prepare("SELECT id, email, role, store_id as storeId FROM staff WHERE email = 'owner@conmart.in'").get() as {
  id: number;
  email: string;
  role: "owner";
  storeId: number | null;
};
const variant = sqlite.prepare("SELECT id, name FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number; name: string };

let customer = sqlite.prepare("SELECT id FROM customers WHERE phone = '919811122233'").get() as { id: number } | undefined;
if (!customer) {
  const id = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811122233', 'Demo Buyer', ?)").run(nowIso()).lastInsertRowid);
  customer = { id };
}
if (!customer?.id) throw new Error("Demo customer was not created.");
const demoCustomerId = customer.id;

function place(number: string, status: string, createdAt: string, customerId: number | null) {
  const existing = sqlite.prepare("SELECT id FROM orders WHERE number = ?").get(number) as { id: number } | undefined;
  if (existing) return existing.id;
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, store_id, address_line, area, landmark, pincode, status, payment_method, payment_status, subtotal_paise, delivery_paise, total_paise, created_at, updated_at)
         VALUES (?, ?, ?, 'Demo Buyer', '919811122233', ?, ?, '12 Hazratganj Market Road', 'Hazratganj', 'Near park', '226001', ?, 'cod', 'pending', 25000, 4900, 29900, ?, ?)`,
      )
      .run(number, `tok-${number}`, customerId, lucknow.id, store.id, status, createdAt, createdAt).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise, weight_grams) VALUES (?, ?, ?, 2, 12500, 400)").run(id, variant.id, variant.name);
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'placed', 'cod', 'Demo Buyer', ?)").run(id, createdAt);
  if (status !== "placed") {
    sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'confirmed', '', 'desk', ?)").run(id, createdAt);
  }
  return id;
}

const yesterday = new Date(Date.now() - 26 * 60 * 60_000).toISOString();
const now = nowIso();

const acceptedId = place("CM10007", "confirmed", now, demoCustomerId);
assignRider(acceptedId, rider.id, "demo", "manual");
transitionDelivery(acceptedId, rider.id, "ACCEPTED", { actor: "rider:demo" });

const ofdId = place("CM10008", "confirmed", now, demoCustomerId);
assignRider(ofdId, rider.id, "demo", "manual");
transitionDelivery(ofdId, rider.id, "ACCEPTED", { actor: "rider:demo" });
transitionDelivery(ofdId, rider.id, "AT_WAREHOUSE", { actor: "rider:demo" });
transitionDelivery(ofdId, rider.id, "PICKED_UP", { actor: "rider:demo" });
transitionDelivery(ofdId, rider.id, "OUT_FOR_DELIVERY", { actor: "rider:demo" });

const deliveredId = place("CM10009", "confirmed", now, demoCustomerId);
assignRider(deliveredId, rider.id, "demo", "manual");
transitionDelivery(deliveredId, rider.id, "ACCEPTED", { actor: "rider:demo" });
transitionDelivery(deliveredId, rider.id, "AT_WAREHOUSE", { actor: "rider:demo" });
transitionDelivery(deliveredId, rider.id, "PICKED_UP", { actor: "rider:demo" });
transitionDelivery(deliveredId, rider.id, "OUT_FOR_DELIVERY", { actor: "rider:demo" });

const lateId = place("CM10004", "confirmed", yesterday, demoCustomerId);
sqlite.prepare("UPDATE orders SET promised_eta_at = ? WHERE id = ?").run(new Date(Date.now() - 20 * 60 * 60_000).toISOString(), lateId);

async function markDelivered() {
  await applyStaffOrderStatus({
    orderId: deliveredId,
    status: "delivered",
    note: "Admin marked delivered",
    actor: owner.email,
    staffId: owner.id,
    role: owner.role,
    storeId: owner.storeId,
  });
}

function stale(number: string, status: string, deliveryStatus: string, riderId: number | null) {
  const existing = sqlite.prepare("SELECT id FROM orders WHERE number = ?").get(number) as { id: number } | undefined;
  if (existing) return existing.id;
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status, delivery_rider_id)
         VALUES (?, ?, 'Stale', '919800011122', ?, ?, 'Site 1', '226001', ?, 'cod', 'pending', 40000, 40000, ?, ?, ?, ?)`,
      )
      .run(number, `tok-${number}`, lucknow.id, store.id, status, yesterday, yesterday, deliveryStatus, riderId).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES (?, 'Cement', 1, 40000)").run(id);
  return id;
}

async function main() {
  await markDelivered();
  if (process.argv.includes("--stale")) {
    stale("CM10006", "delivered", "OUT_FOR_DELIVERY", rider.id);
    stale("CM-STALE-07", "confirmed", "ACCEPTED", rider.id);
    stale("CM10002", "delivered", "FAILED", rider.id);
    stale("CM10005", "delivered", "", null);
  }
  const rows = sqlite
    .prepare("SELECT number, status, delivery_status as deliveryStatus FROM orders WHERE number LIKE 'CM%' ORDER BY number")
    .all();
  console.log(JSON.stringify({ customerId: demoCustomerId, riderId: rider.id, acceptedId, ofdId, deliveredId, lateId, rows }, null, 2));
}

void main();
