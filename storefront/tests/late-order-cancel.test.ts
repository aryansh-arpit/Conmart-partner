import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-late-cancel-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "late-cancel-secret";
process.env.OTP_DEV_MODE = "true";

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  setSetting("wallet_enabled", "true");
  setSetting("late_fee_waiver_enabled", "true");
  setSetting("customer_cancel_before_handover", "true");
  return { sqlite: db.getSqlite() };
})();

function customer(sqlite: import("better-sqlite3").Database, phone: string) {
  sqlite.prepare("INSERT INTO customers (phone, email, name, gstin, created_at) VALUES (?, '', 'Cancel Buyer', '', ?)").run(phone, new Date().toISOString());
  return (sqlite.prepare("SELECT id FROM customers WHERE phone = ?").get(phone) as { id: number }).id;
}

function place(
  sqlite: import("better-sqlite3").Database,
  input: { number: string; customerId: number; promisedEtaAt: string | null; handedOver?: boolean; deliveryStatus?: string; status?: string; riderId?: number | null },
) {
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const now = new Date().toISOString();
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status,
          subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, promised_eta_at, handed_over_at, delivery_status, delivery_rider_id, created_at, updated_at)
         VALUES (?, ?, ?, 'Cancel Buyer', '919800022233', ?, 'Site Road', '226001', ?, 'cod', 'pending', 10000, 0, 4900, 0, 14900, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.number,
        `${input.number}-tok`,
        input.customerId,
        city.id,
        input.status || "out_for_delivery",
        input.promisedEtaAt,
        input.handedOver ? now : null,
        input.deliveryStatus ?? "OUT_FOR_DELIVERY",
        input.riderId ?? null,
        now,
        now,
      ).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES (?, 'Cement', 1, 10000)").run(id);
  return id;
}

test("cancel without a reason is rejected", async () => {
  const { sqlite } = await ready;
  const { customerCancelOrder } = await import("../src/lib/customer-cancel");
  const customerId = customer(sqlite, "919800022201");
  const orderId = place(sqlite, { number: "CM-LC-1", customerId, promisedEtaAt: new Date(Date.now() + 3600_000).toISOString(), handedOver: false, status: "confirmed", deliveryStatus: "" });
  const missing = customerCancelOrder(orderId, "customer:1", {});
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.code, "CANCEL_REASON_REQUIRED");
});

test("late cancel after handover sets COD collect to 0 and alerts return to warehouse", async () => {
  const { sqlite } = await ready;
  const { customerCancelOrder } = await import("../src/lib/customer-cancel");
  const customerId = customer(sqlite, "919800022202");
  const riderId = Number(sqlite.prepare("INSERT INTO riders (name, phone, pin_hash, vehicle_type, max_load_kg, online, created_at) VALUES ('Rider Late', '919800022299', 'x', 'bike', 40, 1, ?)").run(new Date().toISOString()).lastInsertRowid);
  const orderId = place(sqlite, {
    number: "CM-LC-2",
    customerId,
    promisedEtaAt: new Date(Date.now() - 3600_000).toISOString(),
    handedOver: true,
    riderId,
  });
  const cancelled = customerCancelOrder(orderId, `customer:${customerId}`, { reasonCode: "late" });
  assert.equal(cancelled.ok, true);
  if (cancelled.ok) {
    assert.equal(cancelled.cancelled, true);
    assert.equal(cancelled.codCollectPaise, 0);
  }
  const row = sqlite.prepare("SELECT status, cancel_reason_code as code, return_to_warehouse as back FROM orders WHERE id = ?").get(orderId) as { status: string; code: string; back: number };
  assert.equal(row.status, "cancelled");
  assert.equal(row.code, "late");
  assert.equal(row.back, 1);
  const { listRiderJobs } = await import("../src/lib/delivery");
  const jobs = listRiderJobs(riderId);
  const job = jobs.find((item) => item.id === orderId);
  assert.ok(job);
  assert.equal(job?.collectDuePaise, 0);
  assert.equal(job?.cancelled, true);
});

test("late confirmed and packed orders without promised_eta_at can keep, and cancelled orders reject keep and cancel", async () => {
  const { sqlite } = await ready;
  const { keepLateOrder, orderIsLate, customerCancelOrder } = await import("../src/lib/customer-cancel");
  const customerId = customer(sqlite, "919800022207");
  const confirmed = place(sqlite, { number: "CM-LC-8", customerId, promisedEtaAt: null, handedOver: false, status: "confirmed", deliveryStatus: "" });
  sqlite.prepare("UPDATE orders SET created_at = ?, promised_eta_at = NULL WHERE id = ?").run(new Date(Date.now() - 6 * 60 * 60_000).toISOString(), confirmed);
  sqlite.prepare("UPDATE order_events SET created_at = ? WHERE order_id = ?").run(new Date(Date.now() - 6 * 60 * 60_000).toISOString(), confirmed);
  assert.equal(orderIsLate(confirmed), true);
  const kept = keepLateOrder(confirmed);
  assert.equal(kept.ok, true);
  if (kept.ok) assert.equal(kept.waivedPaise, 4900);

  const packed = place(sqlite, { number: "CM-LC-9", customerId, promisedEtaAt: null, handedOver: false, status: "packed", deliveryStatus: "AT_WAREHOUSE" });
  sqlite.prepare("UPDATE orders SET created_at = ?, promised_eta_at = NULL WHERE id = ?").run(new Date(Date.now() - 6 * 60 * 60_000).toISOString(), packed);
  assert.equal(orderIsLate(packed), true);

  const cancelled = customerCancelOrder(packed, `customer:${customerId}`, { reasonCode: "late" });
  assert.equal(cancelled.ok, true);
  const keepClosed = keepLateOrder(packed);
  assert.equal(keepClosed.ok, false);
  if (!keepClosed.ok) assert.equal(keepClosed.status, 409);
  const cancelClosed = customerCancelOrder(packed, `customer:${customerId}`, { reasonCode: "plan_change" });
  assert.equal(cancelClosed.ok, false);
  if (!cancelClosed.ok) assert.equal(cancelClosed.status, 409);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(packed) as { status: string }).status, "cancelled");
});

test("late waiver option is idempotent", async () => {
  const { sqlite } = await ready;
  const { keepLateOrder } = await import("../src/lib/customer-cancel");
  const customerId = customer(sqlite, "919800022203");
  const orderId = place(sqlite, { number: "CM-LC-3", customerId, promisedEtaAt: new Date(Date.now() - 3600_000).toISOString(), handedOver: false, status: "confirmed", deliveryStatus: "" });
  const first = keepLateOrder(orderId);
  assert.equal(first.ok, true);
  const second = keepLateOrder(orderId);
  assert.equal(second.ok, true);
  if (second.ok) assert.equal(second.replayed, true);
  const row = sqlite.prepare("SELECT delivery_fee_waived_paise as waived, total_paise as total FROM orders WHERE id = ?").get(orderId) as { waived: number; total: number };
  assert.equal(row.waived, 4900);
  assert.equal(row.total, 10000);
});

test("reason is stored and appears in the cancellation report", async () => {
  const { sqlite } = await ready;
  const { customerCancelOrder } = await import("../src/lib/customer-cancel");
  const { cancellationReport } = await import("../src/lib/order-cancel-flow");
  const customerId = customer(sqlite, "919800022204");
  const orderId = place(sqlite, { number: "CM-LC-4", customerId, promisedEtaAt: new Date(Date.now() + 3600_000).toISOString(), handedOver: false, status: "placed", deliveryStatus: "" });
  const cancelled = customerCancelOrder(orderId, `customer:${customerId}`, { reasonCode: "other", reasonText: "Site band hai" });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.ok && cancelled.cancelled, true);
  const stored = sqlite.prepare("SELECT status, cancel_reason_code as code, cancel_reason_text as text, updated_at as at FROM orders WHERE id = ?").get(orderId) as { status: string; code: string; text: string; at: string };
  assert.equal(stored.status, "cancelled");
  assert.equal(stored.code, "other");
  assert.equal(stored.text, "Site band hai");
  const today = stored.at.slice(0, 10);
  const report = cancellationReport({ from: today, to: today, reasonCode: "other" });
  assert.ok(report.orders.some((row) => row.id === orderId && row.reasonText === "Site band hai"));
});

test("non-late after-handover cancel is refused politely and stores the reason", async () => {
  const { sqlite } = await ready;
  const { customerCancelOrder } = await import("../src/lib/customer-cancel");
  const customerId = customer(sqlite, "919800022205");
  const orderId = place(sqlite, { number: "CM-LC-5", customerId, promisedEtaAt: new Date(Date.now() + 3600_000).toISOString(), handedOver: true });
  const result = customerCancelOrder(orderId, `customer:${customerId}`, { reasonCode: "plan_change" });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.cancelled, false);
    assert.match(result.guidance?.hinglish || "", /cancel nahi|Need help/i);
  }
  const row = sqlite.prepare("SELECT status, cancel_reason_code as code FROM orders WHERE id = ?").get(orderId) as { status: string; code: string };
  assert.notEqual(row.status, "cancelled");
  assert.equal(row.code, "plan_change");
});

test("wrong material and address change on a dispatched on-time order", async () => {
  const { sqlite } = await ready;
  const { customerCancelOrder } = await import("../src/lib/customer-cancel");
  const customerId = customer(sqlite, "919800022206");
  const materialId = place(sqlite, { number: "CM-LC-6", customerId, promisedEtaAt: new Date(Date.now() + 3600_000).toISOString(), handedOver: true });
  const { cancelReasonChips } = await import("../src/lib/order-cancel-flow");
  assert.deepEqual(cancelReasonChips("hinglish").map((row) => row.code), ["late", "wrong_item", "plan_change", "cheaper", "wrong_address", "other"]);
  assert.equal(cancelReasonChips("hinglish").find((row) => row.code === "wrong_item")?.label, "Galat material/quantity");
  const preview = customerCancelOrder(materialId, `customer:${customerId}`, { reasonCode: "wrong_material" });
  assert.equal(preview.ok, true);
  if (preview.ok) assert.equal(preview.outcome, "exchange_preview");
  const confirmed = customerCancelOrder(materialId, `customer:${customerId}`, { reasonCode: "wrong_material", confirmExchange: true });
  assert.equal(confirmed.ok, true);
  if (confirmed.ok) assert.equal(confirmed.outcome, "exchange");
  const exchange = sqlite.prepare("SELECT rider_fee_paise as fee FROM order_exchanges WHERE order_id = ?").get(materialId) as { fee: number };
  assert.equal(exchange.fee, 4900);

  const addressId = place(sqlite, { number: "CM-LC-7", customerId, promisedEtaAt: new Date(Date.now() + 3600_000).toISOString(), handedOver: true });
  const changed = customerCancelOrder(addressId, `customer:${customerId}`, {
    reasonCode: "wrong_location",
    confirmAddress: true,
    addressLine: "12 Hazratganj Market Road",
    pincode: "226001",
  });
  assert.equal(changed.ok, true);
  const row = sqlite.prepare("SELECT status, address_line as address, extra_rider_fee_paise as fee, total_paise as total FROM orders WHERE id = ?").get(addressId) as {
    status: string;
    address: string;
    fee: number;
    total: number;
  };
  assert.notEqual(row.status, "cancelled");
  assert.equal(row.address, "12 Hazratganj Market Road");
  assert.equal(row.fee, 4900);
  assert.equal(row.total, 19800);
});
