import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const ready = (async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-refund-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  return import("../src/lib/db/index");
})();

function insertCustomer(sqlite: import("better-sqlite3").Database, phone: string) {
  const now = new Date().toISOString();
  sqlite.prepare("INSERT INTO customers (phone, email, name, gstin, created_at) VALUES (?, '', 'Refund Customer', '', ?)").run(phone, now);
  return (sqlite.prepare("SELECT id FROM customers WHERE phone = ?").get(phone) as { id: number }).id;
}

function insertOrder(sqlite: import("better-sqlite3").Database, number: string, method: string, pay: string, total: number, customerId?: number) {
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO orders (number, public_token, customer_id, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, refund_paise, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'Site', '226010', 'delivered', ?, ?, ?, ?, 0, ?, ?)`,
  ).run(number, number, customerId ?? null, city.id, method, pay, total, total, now, now);
  return (sqlite.prepare("SELECT id FROM orders WHERE number = ?").get(number) as { id: number }).id;
}

test("refunds cannot exceed paid amount minus earlier refunds", async () => {
  const { getSqlite } = await ready;
  const sqlite = getSqlite();
  const customerId = insertCustomer(sqlite, "9810000701");
  const orderId = insertOrder(sqlite, "CM-REF-1", "razorpay", "paid", 100000, customerId);
  const { recordRefund } = await import("../src/lib/refunds");
  const first = await recordRefund({ orderId, amountPaise: 40000, reason: "short", actor: "admin", idempotencyKey: "k1" });
  assert.equal(first.ok, true);
  const over = await recordRefund({ orderId, amountPaise: 70000, reason: "too much", actor: "admin", idempotencyKey: "k2" });
  assert.equal(over.ok, false);
  if (over.ok) return;
  assert.equal(over.code, "REFUND_OVER_PAID");
  assert.ok(over.messages.hi);
  assert.ok(over.messages.hinglish);
  const rest = await recordRefund({ orderId, amountPaise: 60000, reason: "rest", actor: "admin", idempotencyKey: "k3" });
  assert.equal(rest.ok, true);
  const row = sqlite.prepare("SELECT refund_paise as refund, payment_status as pay FROM orders WHERE id = ?").get(orderId) as { refund: number; pay: string };
  assert.equal(row.refund, 100000);
  assert.equal(row.pay, "refunded");
  const wallet = sqlite.prepare("SELECT balance_paise as balance FROM wallet_accounts WHERE customer_id = ?").get(customerId) as { balance: number };
  assert.equal(wallet.balance, 100000);
});

test("refund idempotency key does not refund twice", async () => {
  const { getSqlite } = await ready;
  const sqlite = getSqlite();
  const customerId = insertCustomer(sqlite, "9810000702");
  const orderId = insertOrder(sqlite, "CM-REF-2", "razorpay", "paid", 80000, customerId);
  const { recordRefund, listRefunds } = await import("../src/lib/refunds");
  const first = await recordRefund({ orderId, amountPaise: 20000, reason: "damage", actor: "owner", staffId: 1, idempotencyKey: "same-key" });
  const second = await recordRefund({ orderId, amountPaise: 20000, reason: "damage", actor: "owner", staffId: 1, idempotencyKey: "same-key" });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (!first.ok || !second.ok) return;
  assert.equal(second.replayed, true);
  assert.equal(second.refundId, first.refundId);
  const row = sqlite.prepare("SELECT refund_paise as refund FROM orders WHERE id = ?").get(orderId) as { refund: number };
  assert.equal(row.refund, 20000);
  const history = listRefunds(orderId);
  assert.equal(history.length, 1);
  assert.equal(history[0].actor, "owner");
  assert.equal(history[0].amountPaise, 20000);
  assert.equal(history[0].reason, "damage");
  assert.equal(history[0].status, "recorded");
  assert.equal(history[0].detail, "wallet");
  const wallet = sqlite.prepare("SELECT balance_paise as balance FROM wallet_accounts WHERE customer_id = ?").get(customerId) as { balance: number };
  assert.equal(wallet.balance, 20000);
});

test("pending COD cannot be refunded above paid amount zero", async () => {
  const { getSqlite } = await ready;
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO orders (number, public_token, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
     VALUES ('CM10008', 'cm10008', ?, 'Site', '226010', 'out_for_delivery', 'cod', 'pending', 120000, 120000, ?, ?)`,
  ).run(city.id, now, now);
  const orderId = (sqlite.prepare("SELECT id FROM orders WHERE number = 'CM10008'").get() as { id: number }).id;
  const { recordRefund } = await import("../src/lib/refunds");
  const blocked = await recordRefund({ orderId, amountPaise: 1000, reason: "early", actor: "admin", idempotencyKey: "cod-pending" });
  assert.equal(blocked.ok, false);
  if (blocked.ok) return;
  assert.equal(blocked.code, "REFUND_OVER_PAID");
});
