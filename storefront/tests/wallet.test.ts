import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-wallet-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.SANDBOX_ORDERS = "true";
process.env.TEST_PHONE_NUMBERS = "9810000809";
process.env.TEST_OTP_CODE = "424242";
delete process.env.ACCEPT_ORDERS;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  setSetting("wallet_enabled", "true");
  return { sqlite: db.getSqlite() };
})();

function customer(sqlite: import("better-sqlite3").Database, phone: string) {
  const now = new Date().toISOString();
  sqlite.prepare("INSERT INTO customers (phone, email, name, gstin, created_at) VALUES (?, '', 'Wallet Buyer', '', ?)").run(phone, now);
  return (sqlite.prepare("SELECT id FROM customers WHERE phone = ?").get(phone) as { id: number }).id;
}

function catalog(sqlite: import("better-sqlite3").Database) {
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const variant = sqlite
    .prepare(
      `SELECT v.id as id, COALESCE(cp.price_paise, v.price_paise) as pricePaise
       FROM variants v JOIN products p ON p.id = v.product_id
       LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
       WHERE p.listing != 'custom' AND v.enabled = 1 AND p.enabled = 1 AND p.deleted_at IS NULL
         AND COALESCE(cp.price_paise, v.price_paise) >= 50000
       ORDER BY v.id LIMIT 1`,
    )
    .get(lucknow.id) as { id: number; pricePaise: number };
  sqlite.prepare("UPDATE inventory SET qty = 40, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(variant.id, store.id);
  return { store, variant };
}

function paidOrder(sqlite: import("better-sqlite3").Database, number: string, customerId: number, total: number, method = "razorpay", pay = "paid") {
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, customer_id, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, refund_paise, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'Site address line', '226010', 'delivered', ?, ?, ?, ?, 0, ?, ?)`,
    )
    .run(number, number, customerId, city.id, method, pay, total, total, now, now);
  return (sqlite.prepare("SELECT id FROM orders WHERE number = ?").get(number) as { id: number }).id;
}

test("wallet ledger stays consistent with the account balance", async () => {
  const { sqlite } = await ready;
  const customerId = customer(sqlite, "9810000801");
  const { adminAdjustWallet, ledgerBalancePaise, walletBalancePaise } = await import("../src/lib/wallet");
  const credit = adminAdjustWallet({ customerId, type: "credit", amountPaise: 50000, reason: "Opening goodwill", staffId: 1, idempotencyKey: "adj-1" });
  assert.equal(credit.ok, true);
  const debit = adminAdjustWallet({ customerId, type: "debit", amountPaise: 12000, reason: "Correct extra credit", staffId: 1, idempotencyKey: "adj-2" });
  assert.equal(debit.ok, true);
  assert.equal(walletBalancePaise(customerId), 38000);
  assert.equal(ledgerBalancePaise(customerId), 38000);
  const last = sqlite.prepare("SELECT balance_after as after FROM wallet_ledger WHERE customer_id = ? ORDER BY id DESC LIMIT 1").get(customerId) as { after: number };
  assert.equal(last.after, 38000);
});

test("refund credits the wallet once and stays inside the paid cap", async () => {
  const { sqlite } = await ready;
  const customerId = customer(sqlite, "9810000802");
  const orderId = paidOrder(sqlite, "CM-WAL-REF", customerId, 100000);
  const { recordRefund } = await import("../src/lib/refunds");
  const { walletBalancePaise } = await import("../src/lib/wallet");
  const first = await recordRefund({ orderId, amountPaise: 40000, reason: "short", actor: "admin", staffId: 1, idempotencyKey: "wal-ref-1" });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.match(first.messages.en, /added to your Conmart Wallet/);
  const replay = await recordRefund({ orderId, amountPaise: 40000, reason: "short", actor: "admin", staffId: 1, idempotencyKey: "wal-ref-1" });
  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.equal(replay.replayed, true);
  assert.equal(walletBalancePaise(customerId), 40000);
  const over = await recordRefund({ orderId, amountPaise: 70000, reason: "too much", actor: "admin", idempotencyKey: "wal-ref-2" });
  assert.equal(over.ok, false);
  if (over.ok) return;
  assert.equal(over.code, "REFUND_OVER_PAID");
  const rest = await recordRefund({ orderId, amountPaise: 60000, reason: "rest", actor: "admin", idempotencyKey: "wal-ref-3" });
  assert.equal(rest.ok, true);
  assert.equal(walletBalancePaise(customerId), 100000);
  const refunds = sqlite.prepare("SELECT detail FROM order_refunds WHERE order_id = ?").all(orderId) as { detail: string }[];
  assert.ok(refunds.every((row) => row.detail === "wallet"));
});

test("unpaid COD refund credits nothing", async () => {
  const { sqlite } = await ready;
  const customerId = customer(sqlite, "9810000803");
  const orderId = paidOrder(sqlite, "CM-WAL-COD", customerId, 80000, "cod", "pending");
  const { recordRefund } = await import("../src/lib/refunds");
  const blocked = await recordRefund({ orderId, amountPaise: 1000, reason: "early", actor: "admin", idempotencyKey: "cod-none" });
  assert.equal(blocked.ok, false);
  const { walletBalancePaise } = await import("../src/lib/wallet");
  assert.equal(walletBalancePaise(customerId), 0);
});

test("checkout can pay in part or in full from the wallet and still charges delivery", async () => {
  const { sqlite } = await ready;
  const { variant } = catalog(sqlite);
  const customerId = customer(sqlite, "9810000804");
  const { adminAdjustWallet, walletBalancePaise } = await import("../src/lib/wallet");
  adminAdjustWallet({ customerId, type: "credit", amountPaise: 200000, reason: "Seed wallet", staffId: 1, idempotencyKey: "seed-partial" });
  const { createApiOrder } = await import("../src/lib/api-orders");
  const partial = await createApiOrder({
    customerId,
    name: "Wallet Buyer",
    phone: "9810000804",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    useWallet: true,
    walletAmountPaise: 10000,
    idempotencyKey: "wal-partial",
    lines: [{ variantId: variant.id, qty: 1 }],
  });
  assert.equal(partial.ok, true, partial.ok ? "" : partial.error);
  if (!partial.ok) return;
  assert.equal(partial.walletPaidPaise, 10000);
  assert.equal(partial.duePaise, partial.totalPaise - 10000);
  assert.ok(partial.totalPaise > partial.duePaise);
  const order = sqlite.prepare("SELECT wallet_paid_paise as wallet, delivery_paise as delivery, payment_status as pay FROM orders WHERE id = ?").get(partial.orderId) as { wallet: number; delivery: number; pay: string };
  assert.equal(order.wallet, 10000);
  assert.ok(order.delivery > 0);
  assert.equal(order.pay, "pending");
  assert.equal(walletBalancePaise(customerId), 190000);

  const fullCustomer = customer(sqlite, "9810000805");
  adminAdjustWallet({ customerId: fullCustomer, type: "credit", amountPaise: 500000, reason: "Seed full", staffId: 1, idempotencyKey: "seed-full" });
  const full = await createApiOrder({
    customerId: fullCustomer,
    name: "Wallet Full",
    phone: "9810000805",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    useWallet: true,
    idempotencyKey: "wal-full",
    lines: [{ variantId: variant.id, qty: 1 }],
  });
  assert.equal(full.ok, true, full.ok ? "" : full.error);
  if (!full.ok) return;
  assert.equal(full.walletPaidPaise, full.totalPaise);
  assert.equal(full.duePaise, 0);
  assert.equal(full.paymentStatus, "paid");
  const fullRow = sqlite.prepare("SELECT delivery_paise as delivery, payment_status as pay FROM orders WHERE id = ?").get(full.orderId) as { delivery: number; pay: string };
  assert.ok(fullRow.delivery > 0);
  assert.equal(fullRow.pay, "paid");
});

test("cancelling before handover reverses the wallet debit", async () => {
  const { sqlite } = await ready;
  const { variant } = catalog(sqlite);
  const customerId = customer(sqlite, "9810000806");
  const { adminAdjustWallet, walletBalancePaise } = await import("../src/lib/wallet");
  adminAdjustWallet({ customerId, type: "credit", amountPaise: 300000, reason: "Seed cancel", staffId: 1, idempotencyKey: "seed-cancel" });
  const { createApiOrder } = await import("../src/lib/api-orders");
  const placed = await createApiOrder({
    customerId,
    name: "Wallet Cancel",
    phone: "9810000806",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    useWallet: true,
    idempotencyKey: "wal-cancel",
    lines: [{ variantId: variant.id, qty: 1 }],
  });
  assert.equal(placed.ok, true, placed.ok ? "" : placed.error);
  if (!placed.ok) return;
  const afterPay = walletBalancePaise(customerId);
  assert.ok(afterPay < 300000);
  const { cancelOrderRecord } = await import("../src/lib/admin-phase1");
  const cancelled = cancelOrderRecord(placed.orderId, "admin", "Customer asked to cancel");
  assert.equal(cancelled.ok, true);
  assert.equal(walletBalancePaise(customerId), 300000);
  const replay = cancelOrderRecord(placed.orderId, "admin", "Customer asked to cancel");
  assert.equal(replay.ok, false);
  assert.equal(walletBalancePaise(customerId), 300000);
});

test("admin wallet adjust requires a reason and records staff id", async () => {
  const { sqlite } = await ready;
  const customerId = customer(sqlite, "9810000807");
  const { adminAdjustWallet } = await import("../src/lib/wallet");
  const missing = adminAdjustWallet({ customerId, type: "credit", amountPaise: 1000, reason: "  ", staffId: 9, idempotencyKey: "no-reason" });
  assert.equal(missing.ok, false);
  const saved = adminAdjustWallet({ customerId, type: "credit", amountPaise: 2500, reason: "Goodwill after delay", staffId: 9, idempotencyKey: "reason-ok" });
  assert.equal(saved.ok, true);
  const row = sqlite.prepare("SELECT created_by as staff, note, reason FROM wallet_ledger WHERE idempotency_key = ?").get("reason-ok") as { staff: number; note: string; reason: string };
  assert.equal(row.staff, 9);
  assert.equal(row.reason, "admin_adjust");
  assert.equal(row.note, "Goodwill after delay");
});

test("GET /api/v1/me/wallet returns balance and ledger for the signed-in customer", async () => {
  const { sqlite } = await ready;
  const customerId = customer(sqlite, "9810000808");
  const { adminAdjustWallet } = await import("../src/lib/wallet");
  adminAdjustWallet({ customerId, type: "credit", amountPaise: 15000, reason: "API seed", staffId: 1, idempotencyKey: "api-seed" });
  const { issueCustomerToken } = await import("../src/lib/customer-api");
  const token = issueCustomerToken(customerId);
  const { handleV1 } = await import("../src/lib/v1/router");
  const denied = await handleV1(new Request("http://127.0.0.1/api/v1/me/wallet"), ["me", "wallet"]);
  assert.equal(denied.status, 401);
  const response = await handleV1(new Request("http://127.0.0.1/api/v1/me/wallet?page=1&pageSize=10", { headers: { authorization: `Bearer ${token}` } }), ["me", "wallet"]);
  assert.equal(response.status, 200);
  const body = (await response.json()) as { ok: boolean; data: { balancePaise: number; ledger: { amountPaise: number; reason: string }[]; page: number; pageSize: number } };
  assert.equal(body.ok, true);
  assert.equal(body.data.balancePaise, 15000);
  assert.equal(body.data.page, 1);
  assert.equal(body.data.pageSize, 10);
  assert.equal(body.data.ledger[0]?.amountPaise, 15000);
  assert.equal(body.data.ledger[0]?.reason, "admin_adjust");
});

test("test orders do not change a real wallet", async () => {
  const { sqlite } = await ready;
  const customerId = customer(sqlite, "9810000809");
  const { adminAdjustWallet, walletBalancePaise } = await import("../src/lib/wallet");
  adminAdjustWallet({ customerId, type: "credit", amountPaise: 90000, reason: "Real balance", staffId: 1, idempotencyKey: "real-seed" });
  const { variant } = catalog(sqlite);
  const { createApiOrder } = await import("../src/lib/api-orders");
  const placed = await createApiOrder({
    customerId,
    name: "Test Buyer",
    phone: "9810000809",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    useWallet: true,
    idempotencyKey: "wal-test",
    lines: [{ variantId: variant.id, qty: 1 }],
  });
  assert.equal(placed.ok, true, placed.ok ? "" : placed.error);
  if (!placed.ok) return;
  const row = sqlite.prepare("SELECT is_test as isTest, wallet_paid_paise as wallet FROM orders WHERE id = ?").get(placed.orderId) as { isTest: number; wallet: number };
  assert.equal(row.isTest, 1);
  assert.equal(row.wallet, 0);
  assert.equal(walletBalancePaise(customerId), 90000);
});

test("Ask Conmart explains wallet refunds, can read a logged-in balance, and does not share a phone number", async () => {
  const { sqlite } = await ready;
  const customerId = customer(sqlite, "9810000810");
  const { adminAdjustWallet } = await import("../src/lib/wallet");
  adminAdjustWallet({ customerId, type: "credit", amountPaise: 12300, reason: "Chat seed", staffId: 1, idempotencyKey: "chat-seed" });
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const guest = answerChatQuestion("How do refunds work?", { lang: "en" });
  assert.match(guest.reply, /Conmart Wallet/);
  assert.match(guest.reply, /Need help/);
  assert.equal(/\+91|8417900834/.test(guest.reply), false);
  const logged = answerChatQuestion("What is my wallet balance?", { lang: "en", customerId });
  assert.match(logged.reply, /123/);
  assert.equal(/\+91|8417900834/.test(logged.reply), false);
});
