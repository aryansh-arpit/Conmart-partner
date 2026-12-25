import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const ready = (async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-podsec-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  process.env.UPLOAD_DIR = path.join(dir, "uploads");
  process.env.POD_DIR = path.join(dir, "private-pod");
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  return { ...db, dir };
})();

async function openDrop() {
  const { getDb, getSqlite, nowIso } = await ready;
  const sqlite = getSqlite();
  sqlite.prepare("UPDATE riders SET online = 1 WHERE phone = '919000000001'").run();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const schema = await import("../src/lib/db/schema");
  const inserted = getDb().insert(schema.orders).values({
    number: `CM-PODSEC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    publicToken: `podsec-${Date.now()}-${Math.random()}`,
    cityId: lucknow.id,
    addressLine: "12 Gomti Nagar site road",
    pincode: "226010",
    paymentMethod: "cod",
    subtotalPaise: 20000,
    totalPaise: 20000,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }).run();
  const orderId = Number(inserted.lastInsertRowid);
  getDb().insert(schema.orderItems).values({ orderId, name: "Hinge", qty: 1, unitPaise: 20000, weightGrams: 100 }).run();
  const delivery = await import("../src/lib/delivery");
  assert.equal(delivery.assignRider(orderId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "AT_WAREHOUSE", { actor: "test" }).ok, true);
  const { handoverForPickup } = await import("./handover-helper");
  await handoverForPickup(orderId, rider.id);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "PICKED_UP", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "OUT_FOR_DELIVERY", { actor: "test" }).ok, true);
  const { revealPodOtp } = await import("../src/lib/pod-security");
  return { orderId, riderId: rider.id, otp: revealPodOtp(orderId), delivery };
}

test("five wrong delivery OTP attempts lock POD with a 3-language error", async () => {
  const drop = await openDrop();
  const sharp = (await import("sharp")).default;
  const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 1, g: 2, b: 3 } } }).jpeg().toBuffer();
  for (let i = 0; i < 4; i += 1) {
    const bad = await drop.delivery.completePod({
      orderId: drop.orderId,
      riderId: drop.riderId,
      otp: "0000",
      recipient: "Ramesh",
      note: "",
      photo: { bytes: photo, contentType: "image/jpeg", filename: "pod.jpg" },
      actor: "rider",
    });
    assert.equal(bad.ok, false);
    if (bad.ok) return;
    assert.equal(bad.code, "POD_OTP_MISMATCH");
  }
  const locked = await drop.delivery.completePod({
    orderId: drop.orderId,
    riderId: drop.riderId,
    otp: "0000",
    recipient: "Ramesh",
    note: "",
    photo: { bytes: photo, contentType: "image/jpeg", filename: "pod.jpg" },
    actor: "rider",
  });
  assert.equal(locked.ok, false);
  if (locked.ok) return;
  assert.equal(locked.code, "POD_OTP_LOCKED");
  assert.ok(locked.messages?.hi);
  assert.ok(locked.messages?.hinglish);
  const still = await drop.delivery.completePod({
    orderId: drop.orderId,
    riderId: drop.riderId,
    otp: drop.otp,
    recipient: "Ramesh",
    note: "",
    photo: { bytes: photo, contentType: "image/jpeg", filename: "pod.jpg" },
    actor: "rider",
  });
  assert.equal(still.ok, false);
  if (still.ok) return;
  assert.equal(still.code, "POD_OTP_LOCKED");
  const { getSqlite } = await ready;
  const logs = getSqlite().prepare("SELECT COUNT(*) as n FROM pod_otp_attempt_log WHERE order_id = ?").get(drop.orderId) as { n: number };
  assert.ok(logs.n >= 5);
});

test("plaintext OTP is hashed on migrate and public POD files move behind the auth path", async () => {
  const { getSqlite, dir } = await ready;
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO orders (number, public_token, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status, pod_otp, pod_photo_url)
     VALUES ('CM10008', 'live-cm10008', ?, 'Site', '226010', 'out_for_delivery', 'cod', 'pending', 90000, 90000, ?, ?, 'OUT_FOR_DELIVERY', '4321', '/uploads/pod/old.jpg')`,
  ).run(city.id, now, now);
  const orderId = (sqlite.prepare("SELECT id FROM orders WHERE number = 'CM10008'").get() as { id: number }).id;
  const uploadPod = path.join(process.env.UPLOAD_DIR || "", "pod");
  fs.mkdirSync(uploadPod, { recursive: true });
  fs.writeFileSync(path.join(uploadPod, "old.jpg"), Buffer.from("old-pod"));
  const { hashExistingPodOtps, migratePublicPodFiles, revealPodOtp } = await import("../src/lib/pod-security");
  hashExistingPodOtps(sqlite);
  migratePublicPodFiles(sqlite);
  const row = sqlite.prepare("SELECT pod_otp as otp, payment_status as pay, pod_photo_url as photo FROM orders WHERE id = ?").get(orderId) as { otp: string; pay: string; photo: string };
  assert.equal(row.otp.length, 64);
  assert.equal(revealPodOtp(orderId), "4321");
  assert.equal(row.pay, "pending");
  assert.match(row.photo, /^pod-private:/);
  assert.equal(fs.existsSync(path.join(uploadPod, "old.jpg")), false);
  void dir;
});

test("POD photo route refuses anonymous access and public uploads path", async () => {
  const drop = await openDrop();
  const sharp = (await import("sharp")).default;
  const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 9, g: 8, b: 7 } } }).jpeg().toBuffer();
  const done = await drop.delivery.completePod({
    orderId: drop.orderId,
    riderId: drop.riderId,
    otp: drop.otp,
    recipient: "Ramesh",
    note: "",
    photo: { bytes: photo, contentType: "image/jpeg", filename: "pod.jpg" },
    actor: "rider",
  });
  assert.equal(done.ok, true);
  const { handleV1 } = await import("../src/lib/v1/router");
  const anon = await handleV1(new Request(`http://127.0.0.1/api/v1/pod/${drop.orderId}`), ["pod", String(drop.orderId)]);
  assert.equal(anon.status, 401);
  const { GET } = await import("../src/app/media-files/[...path]/route");
  const blocked = await GET(new Request("http://127.0.0.1/uploads/pod/old.jpg"), { params: Promise.resolve({ path: ["pod", "old.jpg"] }) });
  assert.equal(blocked.status, 404);
});
