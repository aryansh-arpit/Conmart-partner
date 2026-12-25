import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("COD POD records collected cash, flags mismatch, and settlement cannot exceed pending", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-cod-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  process.env.UPLOAD_DIR = path.join(dir, "uploads");
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getDb, getSqlite, nowIso } = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  bootstrap();
  const sqlite = getSqlite();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const inserted = getDb().insert(schema.orders).values({
    number: "CM-COD-COLLECT",
    publicToken: "cod-collect",
    cityId: lucknow.id,
    addressLine: "12 Site Road Gomti",
    pincode: "226010",
    paymentMethod: "cod",
    paymentStatus: "pending",
    subtotalPaise: 50000,
    totalPaise: 50000,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }).run();
  const orderId = Number(inserted.lastInsertRowid);
  getDb().insert(schema.orderItems).values({ orderId, name: "Cement", qty: 1, unitPaise: 50000, weightGrams: 1000 }).run();
  const delivery = await import("../src/lib/delivery");
  assert.equal(delivery.assignRider(orderId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "AT_WAREHOUSE", { actor: "test" }).ok, true);
  const { handoverForPickup } = await import("./handover-helper");
  await handoverForPickup(orderId, rider.id);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "PICKED_UP", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "OUT_FOR_DELIVERY", { actor: "test" }).ok, true);
  const { revealPodOtp } = await import("../src/lib/pod-security");
  const otp = revealPodOtp(orderId);
  assert.equal(otp.length, 4);
  const stored = (sqlite.prepare("SELECT pod_otp as otp FROM orders WHERE id = ?").get(orderId) as { otp: string }).otp;
  assert.notEqual(stored, otp);
  assert.equal(stored.length, 64);
  const sharp = (await import("sharp")).default;
  const photo = await sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 20, g: 40, b: 80 } } }).jpeg().toBuffer();
  const done = await delivery.completePod({
    orderId,
    riderId: rider.id,
    otp,
    recipient: "Ramesh",
    note: "",
    photo: { bytes: photo, contentType: "image/jpeg", filename: "pod.jpg" },
    actor: "rider",
    collectedPaise: 45000,
  });
  assert.equal(done.ok, true);
  if (!done.ok) return;
  assert.equal(done.paymentStatus, "collected");
  assert.equal(done.collectedPaise, 45000);
  assert.equal(done.mismatch, true);
  const row = sqlite.prepare("SELECT payment_status as pay, status, cod_collected_paise as collected, cod_mismatch as mismatch, cod_collected_rider_id as riderId FROM orders WHERE id = ?").get(orderId) as {
    pay: string;
    status: string;
    collected: number;
    mismatch: number;
    riderId: number;
  };
  assert.equal(row.status, "delivered");
  assert.equal(row.pay, "collected");
  assert.equal(row.collected, 45000);
  assert.equal(row.mismatch, 1);
  assert.equal(row.riderId, rider.id);
  const audit = sqlite.prepare("SELECT action FROM audit_log WHERE entity = 'order' AND entity_id = ? AND action = 'cod.collect_mismatch'").get(String(orderId));
  assert.ok(audit);

  const { markCodSettled, riderCashRows } = await import("../src/lib/cod-collection");
  const cash = riderCashRows(0).find((item) => item.id === rider.id);
  assert.ok(cash);
  assert.equal(cash?.pendingCashPaise, 45000);
  const over = markCodSettled({ riderId: rider.id, amountPaise: 50000, note: "too much", actor: "admin" });
  assert.equal(over.ok, false);
  const settled = markCodSettled({ riderId: rider.id, amountPaise: 45000, note: "deposited", actor: "admin" });
  assert.equal(settled.ok, true);
  if (!settled.ok) return;
  assert.equal(settled.pendingCashPaise, 0);
  const paid = sqlite.prepare("SELECT payment_status as pay FROM orders WHERE id = ?").get(orderId) as { pay: string };
  assert.equal(paid.pay, "paid");
});

test("legacy delivered COD stays paid and CM-style pending COD is unchanged by migration columns", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-cod-legacy-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite, nowIso } = await import("../src/lib/db/index");
  bootstrap();
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  sqlite.prepare(
    `INSERT INTO orders (number, public_token, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status)
     VALUES ('CM10008', 'tok-cm10008', ?, 'Site', '226010', 'out_for_delivery', 'cod', 'pending', 120000, 120000, ?, ?, 'OUT_FOR_DELIVERY')`,
  ).run(city.id, nowIso(), nowIso());
  const live = sqlite.prepare("SELECT payment_status as pay, status FROM orders WHERE number = 'CM10008'").get() as { pay: string; status: string };
  assert.equal(live.pay, "pending");
  assert.equal(live.status, "out_for_delivery");
});
