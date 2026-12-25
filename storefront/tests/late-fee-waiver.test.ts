import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-late-fee-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "late-fee-secret";
process.env.OTP_DEV_MODE = "true";

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  setSetting("wallet_enabled", "true");
  setSetting("late_fee_waiver_enabled", "true");
  setSetting("late_fee_waiver_grace_min", "0");
  return { sqlite: db.getSqlite() };
})();

function customer(sqlite: import("better-sqlite3").Database, phone: string) {
  const now = new Date().toISOString();
  sqlite.prepare("INSERT INTO customers (phone, email, name, gstin, created_at) VALUES (?, '', 'Late Buyer', '', ?)").run(phone, now);
  return (sqlite.prepare("SELECT id FROM customers WHERE phone = ?").get(phone) as { id: number }).id;
}

function place(
  sqlite: import("better-sqlite3").Database,
  input: {
    number: string;
    customerId: number | null;
    paymentMethod: string;
    paymentStatus: string;
    deliveryPaise: number;
    totalPaise: number;
    walletPaidPaise?: number;
    promisedEtaAt: string | null;
    isTest?: number;
    finalFee?: number | null;
    status?: string;
    deliveredAt?: string | null;
  },
) {
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const now = new Date().toISOString();
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status,
          subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, wallet_paid_paise, is_test, promised_eta_at, delivery_fee_final_paise, delivered_at, created_at, updated_at)
         VALUES (?, ?, ?, 'Late Buyer', '919800011122', ?, 'Site', '226001', ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.number,
        `${input.number}-tok`,
        input.customerId,
        city.id,
        input.status || "confirmed",
        input.paymentMethod,
        input.paymentStatus,
        input.totalPaise - input.deliveryPaise,
        input.deliveryPaise,
        input.totalPaise,
        input.walletPaidPaise || 0,
        input.isTest || 0,
        input.promisedEtaAt,
        input.finalFee ?? null,
        input.deliveredAt ?? null,
        now,
        now,
      ).lastInsertRowid,
  );
  return id;
}

test("late detection respects grace, waives once, and skips test orders", async () => {
  const { sqlite } = await ready;
  const waiver = await import("../src/lib/late-fee-waiver");
  const { setSetting } = await import("../src/lib/settings");
  const buyer = customer(sqlite, "919800011101");
  const due = new Date(Date.now() - 5 * 60_000).toISOString();
  const cod = place(sqlite, {
    number: "CMLATE1",
    customerId: buyer,
    paymentMethod: "cod",
    paymentStatus: "pending",
    deliveryPaise: 4900,
    totalPaise: 14900,
    promisedEtaAt: due,
  });
  setSetting("late_fee_waiver_grace_min", "10");
  assert.equal(waiver.orderIsLateForWaiver(cod), false);
  waiver.maybeEvaluateLateFee(cod);
  assert.equal((sqlite.prepare("SELECT delivery_fee_waived_paise as w, total_paise as total FROM orders WHERE id = ?").get(cod) as { w: number; total: number }).w, 0);

  setSetting("late_fee_waiver_grace_min", "0");
  assert.equal(waiver.orderIsLateForWaiver(cod), true);
  waiver.maybeEvaluateLateFee(cod);
  const after = sqlite.prepare("SELECT delivery_fee_waived_paise as w, delivery_fee_waiver_reason as reason, delivery_paise as fee, delivery_fee_original_paise as original, total_paise as total FROM orders WHERE id = ?").get(cod) as {
    w: number;
    reason: string;
    fee: number;
    original: number;
    total: number;
  };
  assert.equal(after.w, 4900);
  assert.equal(after.reason, "late");
  assert.equal(after.fee, 4900);
  assert.equal(after.original, 4900);
  assert.equal(after.total, 10000);
  waiver.maybeEvaluateLateFee(cod);
  const again = sqlite.prepare("SELECT total_paise as total, delivery_fee_waived_paise as w FROM orders WHERE id = ?").get(cod) as { total: number; w: number };
  assert.equal(again.total, 10000);
  assert.equal(again.w, 4900);
  assert.equal(waiver.listFeeAdjustments(cod).filter((row) => row.kind === "waive").length, 1);

  const testOrder = place(sqlite, {
    number: "CMLATE-TEST",
    customerId: buyer,
    paymentMethod: "cod",
    paymentStatus: "pending",
    deliveryPaise: 4900,
    totalPaise: 14900,
    promisedEtaAt: due,
    isTest: 1,
  });
  waiver.maybeEvaluateLateFee(testOrder);
  const skipped = sqlite.prepare("SELECT delivery_fee_waived_paise as w, total_paise as total FROM orders WHERE id = ?").get(testOrder) as { w: number; total: number };
  assert.equal(skipped.w, 0);
  assert.equal(skipped.total, 14900);
});

test("COD collect drops by the waived fee and prepaid credits the wallet once", async () => {
  const { sqlite } = await ready;
  const waiver = await import("../src/lib/late-fee-waiver");
  const { walletBalancePaise } = await import("../src/lib/wallet");
  const { codDuePaise } = await import("../src/lib/cod-collection");
  const buyer = customer(sqlite, "919800011102");
  const due = new Date(Date.now() - 60_000).toISOString();
  const cod = place(sqlite, {
    number: "CMLATE-COD",
    customerId: buyer,
    paymentMethod: "cod",
    paymentStatus: "pending",
    deliveryPaise: 4900,
    totalPaise: 20000,
    promisedEtaAt: due,
  });
  waiver.maybeEvaluateLateFee(cod);
  const codRow = sqlite.prepare("SELECT total_paise as totalPaise, wallet_paid_paise as walletPaidPaise, payment_method as paymentMethod FROM orders WHERE id = ?").get(cod) as {
    totalPaise: number;
    walletPaidPaise: number;
    paymentMethod: string;
  };
  assert.equal(codDuePaise(codRow), 15100);
  assert.equal(walletBalancePaise(buyer), 0);

  const prepaidBuyer = customer(sqlite, "919800011103");
  const prepaid = place(sqlite, {
    number: "CMLATE-PRE",
    customerId: prepaidBuyer,
    paymentMethod: "razorpay",
    paymentStatus: "paid",
    deliveryPaise: 4900,
    totalPaise: 20000,
    promisedEtaAt: due,
  });
  waiver.maybeEvaluateLateFee(prepaid);
  waiver.maybeEvaluateLateFee(prepaid);
  assert.equal(walletBalancePaise(prepaidBuyer), 4900);
  const ledger = sqlite.prepare("SELECT reason, amount_paise as amount FROM wallet_ledger WHERE customer_id = ? AND reason = 'late_delivery_fee_refund'").all(prepaidBuyer) as { reason: string; amount: number }[];
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0]?.amount, 4900);
  const prepaidRow = sqlite.prepare("SELECT total_paise as total, delivery_paise as fee FROM orders WHERE id = ?").get(prepaid) as { total: number; fee: number };
  assert.equal(prepaidRow.total, 15100);
  assert.equal(prepaidRow.fee, 4900);
});

test("wallet-paid overage is credited, reversal restores the bill, delivered-late and fee engine waive final fee", async () => {
  const { sqlite } = await ready;
  const waiver = await import("../src/lib/late-fee-waiver");
  const { walletBalancePaise, postWalletEntry } = await import("../src/lib/wallet");
  const buyer = customer(sqlite, "919800011104");
  postWalletEntry({ customerId: buyer, type: "credit", amountPaise: 5000, reason: "admin_adjust", note: "seed", idempotencyKey: "seed-late-wallet" });
  const due = new Date(Date.now() - 60_000).toISOString();
  const mixed = place(sqlite, {
    number: "CMLATE-WAL",
    customerId: buyer,
    paymentMethod: "cod",
    paymentStatus: "pending",
    deliveryPaise: 4900,
    totalPaise: 6000,
    walletPaidPaise: 5000,
    promisedEtaAt: due,
  });
  sqlite.prepare("UPDATE wallet_accounts SET balance_paise = 0 WHERE customer_id = ?").run(buyer);
  sqlite.prepare("INSERT INTO wallet_ledger (customer_id, type, amount_paise, reason, order_id, note, idempotency_key, created_at, balance_after) VALUES (?, 'debit', 5000, 'order_payment', ?, 'pay', ?, ?, 0)").run(buyer, mixed, `order-payment-${mixed}`, new Date().toISOString());
  waiver.maybeEvaluateLateFee(mixed);
  const mixedRow = sqlite.prepare("SELECT total_paise as total, wallet_paid_paise as wallet FROM orders WHERE id = ?").get(mixed) as { total: number; wallet: number };
  assert.equal(mixedRow.total, 1100);
  assert.equal(mixedRow.wallet, 1100);
  assert.equal(walletBalancePaise(buyer), 3900);

  const staff = sqlite.prepare("SELECT id FROM staff ORDER BY id LIMIT 1").get() as { id: number };
  const reversed = waiver.reverseDeliveryFeeWaiver({ orderId: mixed, reason: "Customer asked to keep the fee", staffId: staff.id });
  assert.equal(reversed.ok, true);
  const restored = sqlite.prepare("SELECT total_paise as total, wallet_paid_paise as wallet, delivery_fee_waived_paise as w FROM orders WHERE id = ?").get(mixed) as { total: number; wallet: number; w: number };
  assert.equal(restored.total, 6000);
  assert.equal(restored.wallet, 5000);
  assert.equal(restored.w, 0);
  assert.equal(walletBalancePaise(buyer), 0);
  waiver.maybeEvaluateLateFee(mixed);
  assert.equal((sqlite.prepare("SELECT delivery_fee_waived_paise as w FROM orders WHERE id = ?").get(mixed) as { w: number }).w, 0);

  const deliveredBuyer = customer(sqlite, "919800011105");
  const deliveredAt = new Date(Date.now() - 60_000).toISOString();
  const promised = new Date(Date.now() - 10 * 60_000).toISOString();
  const delivered = place(sqlite, {
    number: "CMLATE-DEL",
    customerId: deliveredBuyer,
    paymentMethod: "cod",
    paymentStatus: "collected",
    deliveryPaise: 4900,
    totalPaise: 14900,
    promisedEtaAt: promised,
    status: "delivered",
    deliveredAt,
  });
  sqlite.prepare("UPDATE orders SET delivery_status = 'DELIVERED', cod_collected_paise = 14900 WHERE id = ?").run(delivered);
  assert.equal(waiver.orderIsLateForWaiver(delivered), true);
  waiver.maybeEvaluateLateFee(delivered);
  assert.equal(walletBalancePaise(deliveredBuyer), 4900);
  assert.equal((sqlite.prepare("SELECT total_paise as total FROM orders WHERE id = ?").get(delivered) as { total: number }).total, 10000);

  const engineBuyer = customer(sqlite, "919800011106");
  const engine = place(sqlite, {
    number: "CMLATE-ENG",
    customerId: engineBuyer,
    paymentMethod: "razorpay",
    paymentStatus: "paid",
    deliveryPaise: 8400,
    totalPaise: 28400,
    promisedEtaAt: due,
    finalFee: 6200,
  });
  sqlite.prepare("UPDATE orders SET delivery_paise = 6200, total_paise = 26200, delivery_fee_quoted_paise = 8400 WHERE id = ?").run(engine);
  waiver.maybeEvaluateLateFee(engine);
  const engineRow = sqlite.prepare("SELECT delivery_fee_waived_paise as w, delivery_fee_original_paise as original, delivery_paise as fee, total_paise as total FROM orders WHERE id = ?").get(engine) as {
    w: number;
    original: number;
    fee: number;
    total: number;
  };
  assert.equal(engineRow.w, 6200);
  assert.equal(engineRow.original, 6200);
  assert.equal(engineRow.fee, 6200);
  assert.equal(engineRow.total, 20000);
  assert.equal(walletBalancePaise(engineBuyer), 6200);

  const manual = waiver.waiveDeliveryFeeManual({ orderId: mixed, reason: "Goodwill", staffId: staff.id });
  assert.equal(manual.ok, true);
  if (manual.ok) assert.equal(manual.view.deliveryFeeWaiverReason, "Goodwill");
});

test("promised ETA is stored at placement and the minute sweep uses the DB lock", async () => {
  const { sqlite } = await ready;
  const waiver = await import("../src/lib/late-fee-waiver");
  const sweep = await import("../src/lib/late-fee-sweep");
  const buyer = customer(sqlite, "919800011107");
  const id = place(sqlite, {
    number: "CMLATE-ETA",
    customerId: buyer,
    paymentMethod: "cod",
    paymentStatus: "pending",
    deliveryPaise: 4900,
    totalPaise: 14900,
    promisedEtaAt: null,
  });
  sqlite.prepare("UPDATE orders SET promised_eta_at = NULL, created_at = ? WHERE id = ?").run(new Date(Date.now() - 3 * 60 * 60_000).toISOString(), id);
  waiver.capturePromisedEta(id);
  const promised = sqlite.prepare("SELECT promised_eta_at as promised FROM orders WHERE id = ?").get(id) as { promised: string | null };
  assert.ok(promised.promised);
  const first = sweep.runLateFeeWaiverTick();
  assert.ok(first >= 1);
  sqlite.prepare("INSERT INTO settings (key, value) VALUES ('late_fee_waiver_lock', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(Date.now() + 60_000));
  const blocked = sweep.runLateFeeWaiverTick();
  assert.equal(blocked, 0);
  sqlite.prepare("DELETE FROM settings WHERE key = 'late_fee_waiver_lock'").run();
});

test("orders with null promised_eta_at are skipped by the scheduler and on delivery", async () => {
  const { sqlite } = await ready;
  const waiver = await import("../src/lib/late-fee-waiver");
  const sweep = await import("../src/lib/late-fee-sweep");
  const { syncFromCommerce } = await import("../src/lib/order-status-sync");
  const buyer = customer(sqlite, "919800011108");
  const placed = new Date(Date.now() - 4 * 60 * 60_000).toISOString();
  const live = place(sqlite, {
    number: "CMLATE-OLD",
    customerId: buyer,
    paymentMethod: "cod",
    paymentStatus: "pending",
    deliveryPaise: 4900,
    totalPaise: 14900,
    promisedEtaAt: null,
    status: "out_for_delivery",
  });
  sqlite.prepare("UPDATE orders SET promised_eta_at = NULL, created_at = ?, delivery_status = 'OUT_FOR_DELIVERY' WHERE id = ?").run(placed, live);
  assert.equal(waiver.orderIsLateForWaiver(live), false);
  sweep.runLateFeeWaiverTick();
  waiver.maybeEvaluateLateFee(live);
  const liveRow = sqlite.prepare("SELECT total_paise as total, delivery_fee_waived_paise as waived, delivery_paise as fee FROM orders WHERE id = ?").get(live) as {
    total: number;
    waived: number;
    fee: number;
  };
  assert.equal(liveRow.waived, 0);
  assert.equal(liveRow.total, 14900);
  assert.equal(liveRow.fee, 4900);

  const delivered = place(sqlite, {
    number: "CMLATE-OLD-DEL",
    customerId: buyer,
    paymentMethod: "cod",
    paymentStatus: "pending",
    deliveryPaise: 4900,
    totalPaise: 14900,
    promisedEtaAt: null,
    status: "out_for_delivery",
  });
  sqlite.prepare("UPDATE orders SET promised_eta_at = NULL, created_at = ?, delivery_status = 'OUT_FOR_DELIVERY' WHERE id = ?").run(placed, delivered);
  sqlite.prepare("UPDATE orders SET status = 'delivered', delivery_status = 'DELIVERED', delivered_at = ?, payment_status = 'collected' WHERE id = ?").run(new Date().toISOString(), delivered);
  syncFromCommerce(delivered, { actor: "test", note: "delivered late without promised eta", source: "commerce" });
  waiver.maybeEvaluateLateFee(delivered);
  const deliveredRow = sqlite.prepare("SELECT total_paise as total, delivery_fee_waived_paise as waived FROM orders WHERE id = ?").get(delivered) as { total: number; waived: number };
  assert.equal(deliveredRow.waived, 0);
  assert.equal(deliveredRow.total, 14900);

  const staff = sqlite.prepare("SELECT id FROM staff ORDER BY id LIMIT 1").get() as { id: number };
  const manual = waiver.waiveDeliveryFeeManual({ orderId: live, reason: "Goodwill on an older order", staffId: staff.id });
  assert.equal(manual.ok, true);
  assert.equal((sqlite.prepare("SELECT delivery_fee_waived_paise as waived, total_paise as total FROM orders WHERE id = ?").get(live) as { waived: number; total: number }).waived, 4900);
});
