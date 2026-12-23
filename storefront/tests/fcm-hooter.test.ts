import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-fcm-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "fcm-hooter-test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
delete process.env.PUSH_ENABLED;
delete process.env.HOOTER_PUSH_ENABLED;
delete process.env.PUSH_ALLOWLIST;
delete process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
delete process.env.ACCEPT_ORDERS;

const DEVICE_A = "11111111-1111-4111-8111-111111111111";
const DEVICE_B = "22222222-2222-4222-8222-222222222222";
const DEVICE_C = "33333333-3333-4333-8333-333333333333";
const RIDER_TOKEN = "fcmRiderTokenValue0123456789abcdefAAAA";
const RIDER_TOKEN_2 = "fcmRiderTokenValue0123456789abcdefBBBB";
const ADMIN_TOKEN = "fcmAdminTokenValue0123456789abcdefAAAA";
const ADMIN_TOKEN_KNP = "fcmAdminTokenValue0123456789abcdefKNP1";
const ROTATED = "fcmRiderTokenValue0123456789abcdefCCCC";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const saFile = path.join(dir, "firebase-sa.json");
fs.writeFileSync(
  saFile,
  JSON.stringify({
    type: "service_account",
    project_id: "conmart-fcm-test",
    client_email: "fcm-test@conmart-fcm-test.iam.gserviceaccount.com",
    private_key: pem,
  }),
);

type Call = { url: string; body: unknown; authorization: string };
const calls: Call[] = [];
const logs: string[] = [];
let fcmMode: "ok" | "unregistered" | "invalid" | "retry" | "throw" = "ok";
let retryLeft = 0;

function jsonBody(init?: RequestInit): unknown {
  if (!init?.body) return null;
  const raw = String(init.body);
  if (raw.startsWith("grant_type=")) return Object.fromEntries(new URLSearchParams(raw));
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { issueAdminToken } = await import("../src/lib/admin-api-auth");
  const { hashPassword } = await import("../src/lib/passwords");
  const delivery = await import("../src/lib/delivery");
  const push = await import("../src/lib/push");
  const hooter = await import("../src/lib/fcm-hooter");
  const fcm = await import("../src/lib/fcm");
  const alerts = await import("../src/lib/order-alerts");
  const phase = await import("../src/lib/admin-phase1");
  return { db, handleV1, issueAdminToken, hashPassword, delivery, push, hooter, fcm, alerts, phase };
})();

function riderBody(token: string, deviceId: string, extra: Record<string, unknown> = {}) {
  return {
    token,
    transport: "fcm",
    platform: "android",
    app: "rider",
    deviceId,
    hooterCapable: true,
    channels: ["rider_hooter"],
    appVersion: "1.0.0",
    ...extra,
  };
}

function adminBody(token: string, deviceId: string, extra: Record<string, unknown> = {}) {
  return {
    token,
    transport: "fcm",
    platform: "android",
    app: "admin",
    deviceId,
    hooterCapable: true,
    channels: ["staff_hooter"],
    appVersion: "1.0.0",
    ...extra,
  };
}

async function api(handleV1: (request: Request, parts: string[]) => Promise<Response>, method: string, pathName: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": "198.51.100.40" };
  if (token) headers.authorization = `Bearer ${token}`;
  const parts = pathName.split("/").filter(Boolean);
  const response = await handleV1(new Request(`http://127.0.0.1/api/v1/${pathName}`, { method, headers, body: JSON.stringify(body) }), parts);
  return { status: response.status, json: (await response.json()) as { ok: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } } };
}

function installFetch(fcm: { resetFcmClientForTests: (next?: typeof fetch) => void }) {
  const originalFetch = globalThis.fetch;
  const originalInfo = console.info;
  const originalWarn = console.warn;
  const originalError = console.error;
  console.info = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  console.warn = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  const mocked = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = jsonBody(init);
    const authorization = new Headers(init?.headers).get("authorization") || "";
    calls.push({ url, body, authorization });
    if (url === "https://oauth2.googleapis.com/token") {
      return Response.json({ access_token: "ya29.test-access-token", expires_in: 3600, token_type: "Bearer" });
    }
    if (url.includes("fcm.googleapis.com")) {
      if (fcmMode === "throw") throw new Error("network down");
      if (fcmMode === "retry" && retryLeft > 0) {
        retryLeft -= 1;
        return Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 });
      }
      if (fcmMode === "unregistered") {
        return Response.json({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 });
      }
      if (fcmMode === "invalid") {
        return Response.json({ error: { status: "INVALID_ARGUMENT", details: [{ errorCode: "INVALID_ARGUMENT" }] } }, { status: 400 });
      }
      return Response.json({ name: "projects/conmart-fcm-test/messages/1" });
    }
    if (url.includes("exp.host")) {
      const messages = Array.isArray(body) ? body : [];
      return Response.json({ data: messages.map((_, index) => ({ status: "ok", id: `ticket-${index}` })) });
    }
    return originalFetch(input, init);
  }) as typeof fetch;
  globalThis.fetch = mocked;
  fcm.resetFcmClientForTests(mocked);
  return () => {
    globalThis.fetch = originalFetch;
    console.info = originalInfo;
    console.warn = originalWarn;
    console.error = originalError;
    fcm.resetFcmClientForTests();
  };
}

function fcmSends() {
  return calls.filter((call) => call.url.includes("fcm.googleapis.com"));
}

function expoSends() {
  return calls.filter((call) => call.url.includes("exp.host") && call.url.endsWith("/push/send"));
}

function messageOf(call: Call) {
  return (call.body as { message: { token: string; data: Record<string, string>; android: { priority: string; ttl: string }; notification?: unknown } }).message;
}

test("fcm_push_tokens table is created by additive migrate", async () => {
  const { db } = await ready;
  const sqlite = db.getSqlite();
  const table = sqlite.prepare("SELECT sql FROM sqlite_master WHERE name = 'fcm_push_tokens'").get() as { sql: string };
  assert.match(table.sql, /device_id/);
  assert.equal(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'fcm_push_tokens_app_device'").get(), undefined);
  assert.ok(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'fcm_push_tokens_rider_account_device'").get());
  assert.ok(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'fcm_push_tokens_admin_account_device'").get());
  sqlite.exec("DROP INDEX IF EXISTS fcm_push_tokens_rider_account_device");
  sqlite.exec("DROP INDEX IF EXISTS fcm_push_tokens_admin_account_device");
  sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS fcm_push_tokens_app_device ON fcm_push_tokens (app, device_id)");
  const { ensureAdditive } = await import("../src/lib/additive-migrate");
  ensureAdditive(sqlite);
  assert.equal(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'fcm_push_tokens_app_device'").get(), undefined);
  assert.ok(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'fcm_push_tokens_rider_account_device'").get());
});

test("registration auth, upsert, rotation, account switch, delete, and store scope", async () => {
  const { db, handleV1, issueAdminToken, hashPassword } = await ready;
  const sqlite = db.getSqlite();
  const stamp = db.nowIso();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const kanpur = sqlite.prepare("SELECT id FROM cities WHERE slug = 'kanpur'").get() as { id: number };
  const lkoStore = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const knpStoreId = Number(sqlite.prepare("INSERT INTO stores (city_id, name, slug, enabled) VALUES (?, 'Kanpur FCM', 'knp-fcm', 1)").run(kanpur.id).lastInsertRowid);
  const lkoStaff = Number(
    sqlite
      .prepare(
        `INSERT INTO staff (name, email, phone, password_hash, role, store_id, active, commission_paise, created_at)
         VALUES ('LKO FCM', 'lko-fcm@conmart.test', '919800022200', ?, 'store_manager', ?, 1, 0, ?)`,
      )
      .run(hashPassword("store-pass-1"), lkoStore.id, stamp).lastInsertRowid,
  );
  const knpStaff = Number(
    sqlite
      .prepare(
        `INSERT INTO staff (name, email, phone, password_hash, role, store_id, active, commission_paise, created_at)
         VALUES ('KNP FCM', 'knp-fcm@conmart.test', '919800022201', ?, 'store_manager', ?, 1, 0, ?)`,
      )
      .run(hashPassword("store-pass-1"), knpStoreId, stamp).lastInsertRowid,
  );
  const lkoAdmin = issueAdminToken(lkoStaff);
  const knpAdmin = issueAdminToken(knpStaff);
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const otherRider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  sqlite.prepare("INSERT INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-fcm-session', ?, ?, ?)").run(rider.id, expires, stamp);
  sqlite.prepare("INSERT INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-fcm-other', ?, ?, ?)").run(otherRider.id, expires, stamp);

  const unauth = await api(handleV1, "POST", "rider/push-tokens", riderBody(RIDER_TOKEN, DEVICE_A));
  assert.equal(unauth.status, 401);
  const adminUnauth = await api(handleV1, "POST", "admin/push-tokens", adminBody(ADMIN_TOKEN, DEVICE_B));
  assert.equal(adminUnauth.status, 401);

  const expoRejected = await api(handleV1, "POST", "rider/push-tokens", riderBody("ExponentPushToken[ridermain0123456789ab]", DEVICE_A), "rider-fcm-session");
  assert.equal(expoRejected.status, 400);

  const saved = await api(handleV1, "POST", "rider/push-tokens", riderBody(RIDER_TOKEN, DEVICE_A), "rider-fcm-session");
  assert.equal(saved.status, 200);
  assert.equal(saved.json.data?.app, "rider");
  assert.equal(saved.json.data?.riderId, rider.id);
  assert.equal(JSON.stringify(saved.json).includes(RIDER_TOKEN), false);

  const rotated = await api(handleV1, "POST", "rider/push-tokens", riderBody(ROTATED, DEVICE_A, { previousToken: RIDER_TOKEN }), "rider-fcm-session");
  assert.equal(rotated.status, 200);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM fcm_push_tokens WHERE token = ?").get(RIDER_TOKEN) as { n: number }).n, 0);
  assert.equal((sqlite.prepare("SELECT token FROM fcm_push_tokens WHERE device_id = ? AND app = 'rider'").get(DEVICE_A) as { token: string }).token, ROTATED);

  const switched = await api(handleV1, "POST", "rider/push-tokens", riderBody(ROTATED, DEVICE_A), "rider-fcm-other");
  assert.equal(switched.status, 200);
  const moved = sqlite.prepare("SELECT rider_id as riderId FROM fcm_push_tokens WHERE device_id = ? AND app = 'rider'").get(DEVICE_A) as { riderId: number };
  assert.equal(moved.riderId, otherRider.id);

  const stolen = await api(handleV1, "DELETE", "rider/push-tokens", { token: ROTATED, deviceId: DEVICE_A }, "rider-fcm-session");
  assert.equal(stolen.status, 200);
  assert.equal(stolen.json.data?.removed, false);

  const removed = await api(handleV1, "DELETE", "rider/push-tokens", { token: ROTATED, deviceId: DEVICE_A }, "rider-fcm-other");
  assert.equal(removed.json.data?.removed, true);

  const adminSaved = await api(handleV1, "POST", "admin/push-tokens", adminBody(ADMIN_TOKEN, DEVICE_B, { storeId: knpStoreId, citySlug: "kanpur" }), lkoAdmin);
  assert.equal(adminSaved.status, 200);
  assert.equal(adminSaved.json.data?.storeId, lkoStore.id);
  const adminRow = sqlite.prepare("SELECT store_id as storeId, city_id as cityId, staff_id as staffId FROM fcm_push_tokens WHERE token = ?").get(ADMIN_TOKEN) as {
    storeId: number;
    cityId: number;
    staffId: number;
  };
  assert.equal(adminRow.storeId, lkoStore.id);
  assert.equal(adminRow.cityId, lucknow.id);
  assert.equal(adminRow.staffId, lkoStaff);

  const knpSaved = await api(handleV1, "POST", "admin/push-tokens", adminBody(ADMIN_TOKEN_KNP, DEVICE_C), knpAdmin);
  assert.equal(knpSaved.status, 200);
  assert.equal(knpSaved.json.data?.storeId, knpStoreId);

  const expoStill = await api(handleV1, "POST", "devices/push-token", { token: "ExponentPushToken[ridermain0123456789ab]", platform: "android", app: "rider", citySlug: "lucknow" }, "rider-fcm-session");
  assert.equal(expoStill.status, 200);
});

test("payloads, triggers, retries, UNREGISTERED, and flag off", async () => {
  const { db, handleV1, delivery, push, hooter, fcm, alerts, phase, issueAdminToken } = await ready;
  const sqlite = db.getSqlite();
  const stamp = db.nowIso();
  const restore = installFetch(fcm);
  const lucknow = sqlite.prepare("SELECT id, name FROM cities WHERE slug = 'lucknow'").get() as { id: number; name: string };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const other = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  sqlite.prepare("UPDATE riders SET online = 1, active = 1 WHERE id IN (?, ?)").run(rider.id, other.id);
  const variant = sqlite.prepare("SELECT id FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };
  const owner = sqlite.prepare("SELECT id FROM staff WHERE email = 'owner@conmart.in'").get() as { id: number };
  const ownerToken = issueAdminToken(owner.id);
  const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  sqlite.prepare("INSERT OR REPLACE INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-fcm-session', ?, ?, ?)").run(rider.id, expires, stamp);
  sqlite.prepare("INSERT OR REPLACE INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-fcm-other', ?, ?, ?)").run(other.id, expires, stamp);

  function place(number: string, status = "placed") {
    const id = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
           VALUES (?, ?, 'Asha', '919811100000', ?, ?, 'Site 12, Secret Road', '226001', ?, 'cod', 'pending', 10000, 10000, ?, ?)`,
        )
        .run(number, `tok-${number}`, lucknow.id, store.id, status, stamp, stamp).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, weight_grams) VALUES (?, ?, 'Tape', 'TAPE', 1, 10000, 400)").run(id, variant.id);
    return id;
  }

  try {
    calls.length = 0;
    const offOrder = place("CM-OFF-1");
    hooter.scheduleStaffHooterStart(offOrder);
    await hooter.flushHooterPushes();
    assert.equal(calls.length, 0);

    process.env.PUSH_ENABLED = "true";
    process.env.HOOTER_PUSH_ENABLED = "true";
    process.env.FIREBASE_SERVICE_ACCOUNT_FILE = saFile;
    fcm.resetFcmClientForTests(globalThis.fetch);

    await api(handleV1, "POST", "admin/push-tokens", adminBody(ADMIN_TOKEN, DEVICE_B), ownerToken);
    await api(handleV1, "POST", "rider/push-tokens", riderBody(RIDER_TOKEN_2, DEVICE_A), "rider-fcm-session");
    await api(handleV1, "POST", "rider/push-tokens", riderBody("fcmRiderTokenValue0123456789abcdefEEEE", "55555555-5555-4555-8555-555555555555"), "rider-fcm-other");
    sqlite
      .prepare(
        `INSERT OR IGNORE INTO push_tokens (token, app, platform, city_slug, customer_id, rider_id, created_at, updated_at)
         VALUES ('ExponentPushToken[ridermain0123456789ab]', 'rider', 'android', 'lucknow', NULL, ?, ?, ?)`,
      )
      .run(rider.id, stamp, stamp);

    calls.length = 0;
    const startOrder = place("CM10001");
    hooter.scheduleStaffHooterStart(startOrder);
    await push.flushPushes();
    const staffStart = fcmSends().map(messageOf).find((message) => message.data.type === "staff_hooter_start");
    assert.ok(staffStart);
    assert.equal(staffStart?.notification, undefined);
    assert.equal(staffStart?.android.priority, "HIGH");
    assert.equal(staffStart?.android.ttl, "300s");
    assert.equal(Object.values(staffStart!.data).every((value) => typeof value === "string"), true);
    assert.equal(staffStart?.data.schemaVersion, "2");
    assert.equal(staffStart?.data.alertId, `staff-${startOrder}`);
    assert.equal(staffStart?.data.channelId, "staff_hooter");
    assert.equal(staffStart?.data.sound, "hooter_order");
    assert.equal(staffStart?.data.maxRingSec, "180");
    assert.equal(staffStart?.data.title, "New order CM10001");
    assert.equal(staffStart?.data.body, `${lucknow.name} · Tap Stop to silence or open to handle`);
    assert.equal(JSON.stringify(staffStart).includes("919811100000"), false);
    assert.equal(JSON.stringify(staffStart).includes("Secret Road"), false);
    assert.equal(JSON.stringify(staffStart).includes("direct_boot_ok"), false);
    const oauth = calls.find((call) => call.url === "https://oauth2.googleapis.com/token");
    assert.ok(oauth);
    assert.equal(logs.some((line) => line.includes("ya29.test-access-token")), false);
    assert.equal(logs.some((line) => line.includes(pem.slice(40, 80))), false);
    assert.equal(logs.some((line) => line.includes(ADMIN_TOKEN)), false);

    sqlite.prepare("UPDATE orders SET status = 'confirmed', updated_at = ? WHERE id = ?").run(db.nowIso(), startOrder);
    calls.length = 0;
    hooter.scheduleStaffHooterStop(startOrder, "accepted");
    await hooter.flushHooterPushes();
    assert.equal(fcmSends().map(messageOf).some((message) => message.data.type === "staff_hooter_stop"), false);
    sqlite.prepare("UPDATE orders SET delivery_rider_id = ?, delivery_status = 'ASSIGNED', updated_at = ? WHERE id = ?").run(rider.id, db.nowIso(), startOrder);
    calls.length = 0;
    hooter.scheduleStaffHooterStop(startOrder, "accepted");
    await hooter.flushHooterPushes();
    const staffStop = fcmSends().map(messageOf).find((message) => message.data.type === "staff_hooter_stop");
    assert.equal(staffStop?.data.alertId, staffStart?.data.alertId);
    assert.equal(staffStop?.data.reason, "accepted");
    assert.equal(staffStop?.android.ttl, "300s");

    const unassignedId = place("CM-UNASSIGNED", "confirmed");
    calls.length = 0;
    hooter.scheduleStaffHooterStart(unassignedId);
    await hooter.flushHooterPushes();
    assert.equal(fcmSends().map(messageOf).some((message) => message.data.type === "staff_hooter_start" && message.data.orderId === String(unassignedId)), true);

    const manualId = place("CM10002", "confirmed");
    calls.length = 0;
    assert.equal(delivery.assignRider(manualId, rider.id, "test", "manual").ok, true);
    await push.flushPushes();
    assert.equal(expoSends().length, 0);
    const riderStart = fcmSends().map(messageOf).find((message) => message.data.type === "rider_hooter_start");
    assert.ok(riderStart);
    const live = alerts.listRiderAlerts(rider.id, null).alerts.find((row) => row.id === manualId);
    assert.equal(riderStart?.data.assignedAt, live?.assignedAt);
    assert.equal(riderStart?.data.offerExpiresAt, "");
    assert.equal(riderStart?.android.ttl, "60s");
    assert.equal(riderStart?.data.maxRingSec, "90");
    assert.equal(riderStart?.data.sound, "hooter_rider");
    assert.equal(riderStart?.data.channelId, "rider_hooter");
    assert.equal(riderStart?.data.title, "New delivery order CM10002");
    assert.equal(riderStart?.data.body, `${lucknow.name} · Tap to accept or reject`);
    assert.equal(riderStart?.data.alertId, `rider-${manualId}-1`);
    assert.equal(JSON.stringify(riderStart).includes("919811100000"), false);

    calls.length = 0;
    assert.equal(delivery.transitionDelivery(manualId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
    await push.flushPushes();
    const acceptedStop = fcmSends().map(messageOf).find((message) => message.data.type === "rider_hooter_stop");
    assert.equal(acceptedStop?.data.alertId, riderStart?.data.alertId);
    assert.equal(acceptedStop?.data.reason, "accepted");
    assert.equal(acceptedStop?.android.ttl, "120s");

    const autoId = place("CM10003", "confirmed");
    calls.length = 0;
    assert.equal(delivery.assignRider(autoId, rider.id, "test", "auto", { offerMs: 45_000 }).ok, true);
    await push.flushPushes();
    const autoStart = fcmSends().map(messageOf).find((message) => message.data.type === "rider_hooter_start" && message.data.orderId === String(autoId));
    assert.ok(autoStart);
    const ttl = Number(String(autoStart?.android.ttl || "").replace(/s$/, ""));
    assert.ok(ttl >= 1 && ttl <= 45);
    assert.equal(autoStart?.data.offerExpiresAt === "", false);

    calls.length = 0;
    assert.equal(delivery.rejectRiderOffer(autoId, rider.id, "rejected").ok, true);
    await push.flushPushes();
    const rejected = fcmSends().map(messageOf).find((message) => message.data.type === "rider_hooter_stop" && message.data.orderId === String(autoId));
    assert.equal(rejected?.data.alertId, autoStart?.data.alertId);
    assert.equal(rejected?.data.reason, "rejected");

    const expireId = place("CM10004", "confirmed");
    assert.equal(delivery.assignRider(expireId, rider.id, "test", "auto", { offerMs: 45_000 }).ok, true);
    await push.flushPushes();
    const expireStart = (await (async () => {
      calls.length = 0;
      sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), expireId);
      delivery.sweepExpiredOffers();
      await push.flushPushes();
      return fcmSends().map(messageOf);
    })());
    const expiredStop = expireStart.find((message) => message.data.type === "rider_hooter_stop" && message.data.orderId === String(expireId));
    assert.equal(expiredStop?.data.reason, "expired");

    const moveId = place("CM10005", "confirmed");
    assert.equal(delivery.assignRider(moveId, rider.id, "test", "manual").ok, true);
    await push.flushPushes();
    calls.length = 0;
    assert.equal(delivery.assignRider(moveId, other.id, "test", "manual").ok, true);
    await push.flushPushes();
    const moved = fcmSends().map(messageOf);
    const reassigned = moved.find((message) => message.data.type === "rider_hooter_stop" && message.data.reason === "reassigned");
    const nextStart = moved.find((message) => message.data.type === "rider_hooter_start" && message.data.orderId === String(moveId));
    assert.ok(reassigned);
    assert.ok(nextStart);
    assert.notEqual(reassigned?.data.alertId, nextStart?.data.alertId);

    const cancelId = place("CM10006", "confirmed");
    assert.equal(delivery.assignRider(cancelId, rider.id, "test", "manual").ok, true);
    await push.flushPushes();
    calls.length = 0;
    assert.equal(phase.cancelOrderRecord(cancelId, "owner@conmart.in", "Customer changed the site").ok, true);
    await push.flushPushes();
    const cancelled = fcmSends().map(messageOf);
    assert.equal(cancelled.some((message) => message.data.type === "rider_hooter_stop" && message.data.reason === "cancelled" && message.data.orderId === String(cancelId)), true);
    assert.equal(cancelled.some((message) => message.data.type === "staff_hooter_stop" && message.data.reason === "cancelled"), true);

    const dropId = place("CM10007", "confirmed");
    sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 5000).toISOString(), dropId);
    sqlite.prepare("UPDATE orders SET delivery_rider_id = ?, delivery_status = 'ASSIGNED', assignment_mode = 'auto', assignment_attempt = 1, offered_at = ? WHERE id = ?").run(rider.id, stamp, dropId);
    calls.length = 0;
    const dropped = await hooter.deliverRiderHooterStart(dropId, rider.id);
    assert.equal(dropped, null);
    assert.equal(fcmSends().length, 0);

    fcmMode = "retry";
    retryLeft = 1;
    calls.length = 0;
    const retryOrder = place("CM10008");
    sqlite.prepare("UPDATE orders SET status = 'placed' WHERE id = ?").run(retryOrder);
    hooter.scheduleStaffHooterStart(retryOrder);
    await hooter.flushHooterPushes();
    assert.ok(fcmSends().length >= 2);

    fcmMode = "invalid";
    calls.length = 0;
    await hooter.deliverStaffHooterStart(retryOrder);
    assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM fcm_push_tokens WHERE token = ?").get(ADMIN_TOKEN) as { n: number }).n, 1);

    fcmMode = "unregistered";
    await hooter.deliverStaffHooterStart(retryOrder);
    assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM fcm_push_tokens WHERE token = ?").get(ADMIN_TOKEN) as { n: number }).n, 0);

    fcmMode = "ok";
    delete process.env.PUSH_ENABLED;
    delete process.env.HOOTER_PUSH_ENABLED;
    fcm.resetFcmClientForTests(globalThis.fetch);
    calls.length = 0;
    const silent = place("CM10009", "confirmed");
    assert.equal(delivery.assignRider(silent, rider.id, "test", "manual").ok, true);
    await push.flushPushes();
    assert.equal(fcmSends().length, 0);
    assert.equal(calls.some((call) => call.url.includes("oauth2.googleapis.com")), false);
    assert.equal(expoSends().length, 0);
    assert.equal(calls.length, 0);
    const assignedRow = sqlite.prepare("SELECT delivery_status as status, delivery_rider_id as riderId FROM orders WHERE id = ?").get(silent) as { status: string; riderId: number };
    assert.equal(assignedRow.status, "ASSIGNED");
    assert.equal(assignedRow.riderId, rider.id);

    const missingWarns = logs.length;
    process.env.HOOTER_PUSH_ENABLED = "true";
    process.env.FIREBASE_SERVICE_ACCOUNT_FILE = path.join(dir, "missing.json");
    fcm.resetFcmClientForTests(globalThis.fetch);
    assert.equal(fcm.fcmSendReady(), false);
    assert.equal(fcm.fcmSendReady(), false);
    const warnLines = logs.slice(missingWarns).filter((line) => line.includes("FIREBASE_SERVICE_ACCOUNT_FILE"));
    assert.equal(warnLines.length, 1);
    assert.equal(warnLines[0].includes(pem.slice(0, 20)), false);
  } finally {
    restore();
    delete process.env.PUSH_ENABLED;
    delete process.env.HOOTER_PUSH_ENABLED;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
    fcmMode = "ok";
  }
});

test("store-scoped admin devices do not receive another store's staff hooter", async () => {
  const { db, hooter, fcm, handleV1, issueAdminToken, hashPassword } = await ready;
  const sqlite = db.getSqlite();
  const stamp = db.nowIso();
  const restore = installFetch(fcm);
  try {
    process.env.HOOTER_PUSH_ENABLED = "true";
    process.env.FIREBASE_SERVICE_ACCOUNT_FILE = saFile;
    fcm.resetFcmClientForTests(globalThis.fetch);
    const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
    const kanpur = sqlite.prepare("SELECT id FROM cities WHERE slug = 'kanpur'").get() as { id: number };
    const lkoStore = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
    let knpStore = sqlite.prepare("SELECT id FROM stores WHERE slug = 'knp-fcm'").get() as { id: number } | undefined;
    if (!knpStore) {
      knpStore = { id: Number(sqlite.prepare("INSERT INTO stores (city_id, name, slug, enabled) VALUES (?, 'Kanpur FCM', 'knp-fcm', 1)").run(kanpur.id).lastInsertRowid) };
    }
    const lkoStaff = sqlite.prepare("SELECT id FROM staff WHERE email = 'lko-fcm@conmart.test'").get() as { id: number } | undefined;
    const staffId =
      lkoStaff?.id ||
      Number(
        sqlite
          .prepare(
            `INSERT INTO staff (name, email, phone, password_hash, role, store_id, active, commission_paise, created_at)
             VALUES ('LKO FCM', 'lko-fcm@conmart.test', '919800022200', ?, 'store_manager', ?, 1, 0, ?)`,
          )
          .run(hashPassword("store-pass-1"), lkoStore.id, stamp).lastInsertRowid,
      );
    const token = issueAdminToken(staffId);
    await api(handleV1, "POST", "admin/push-tokens", adminBody("fcmAdminScopeToken0123456789abcdefDDDD", "44444444-4444-4444-8444-444444444444"), token);
    const variant = sqlite.prepare("SELECT id FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };
    const knpOrder = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
           VALUES ('CM-KNP-SCOPE', 'tok-knp-scope', 'Asha', '919811100000', ?, ?, 'Site', '208001', 'placed', 'cod', 'pending', 10000, 10000, ?, ?)`,
        )
        .run(kanpur.id, knpStore.id, stamp, stamp).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise) VALUES (?, ?, 'Cement', 'CEM', 1, 10000)").run(knpOrder, variant.id);
    calls.length = 0;
    await hooter.deliverStaffHooterStart(knpOrder);
    const tokens = fcmSends().map((call) => messageOf(call).token);
    assert.equal(tokens.includes("fcmAdminScopeToken0123456789abcdefDDDD"), false);
  } finally {
    restore();
    delete process.env.PUSH_ENABLED;
    delete process.env.HOOTER_PUSH_ENABLED;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
  }
});

async function rawApi(
  handleV1: (request: Request, parts: string[]) => Promise<Response>,
  method: string,
  pathName: string,
  body: string,
  token: string,
  ip = "198.51.100.40",
) {
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": ip, authorization: `Bearer ${token}` };
  const parts = pathName.split("/").filter(Boolean);
  const response = await handleV1(new Request(`http://127.0.0.1/api/v1/${pathName}`, { method, headers, body }), parts);
  return { status: response.status, json: (await response.json()) as { ok: boolean; error?: { code: string; message: string } } };
}

test("token ownership follows the FCM token, not deviceId", async () => {
  const { db, handleV1, issueAdminToken, hashPassword, hooter, fcm, push } = await ready;
  const sqlite = db.getSqlite();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const other = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  sqlite.prepare("INSERT OR REPLACE INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-fcm-session', ?, ?, ?)").run(rider.id, expires, db.nowIso());
  sqlite.prepare("INSERT OR REPLACE INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-fcm-other', ?, ?, ?)").run(other.id, expires, db.nowIso());
  const owner = sqlite.prepare("SELECT id FROM staff WHERE email = 'owner@conmart.in'").get() as { id: number };
  const admin = issueAdminToken(owner.id);
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const lkoStore = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const otherStaff = Number(
    sqlite
      .prepare(
        `INSERT INTO staff (name, email, phone, password_hash, role, store_id, active, commission_paise, created_at)
         VALUES ('Other FCM', 'other-fcm@conmart.test', '919800022299', ?, 'store_manager', ?, 1, 0, ?)`,
      )
      .run(hashPassword("store-pass-1"), lkoStore.id, db.nowIso()).lastInsertRowid,
  );
  const otherAdmin = issueAdminToken(otherStaff);

  const phoneToken = "fcmPhoneProofToken0123456789abcdef01";
  const oldDevice = "66666666-6666-4666-8666-666666666666";
  const newDevice = "77777777-7777-4777-8777-777777777777";
  const otherToken = "fcmOtherAccountToken0123456789abcd02";
  assert.equal((await api(handleV1, "POST", "rider/push-tokens", riderBody(phoneToken, oldDevice), "rider-fcm-session")).status, 200);

  const reinstallSame = await api(handleV1, "POST", "rider/push-tokens", riderBody(phoneToken, newDevice), "rider-fcm-session");
  assert.equal(reinstallSame.status, 200);
  assert.equal(JSON.stringify(reinstallSame.json).includes(phoneToken), false);
  const sameRow = sqlite.prepare("SELECT rider_id as riderId, device_id as deviceId FROM fcm_push_tokens WHERE token = ?").get(phoneToken) as { riderId: number; deviceId: string };
  assert.equal(sameRow.riderId, rider.id);
  assert.equal(sameRow.deviceId, newDevice);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM fcm_push_tokens WHERE token = ?").get(phoneToken) as { n: number }).n, 1);

  const reinstallOther = await api(handleV1, "POST", "rider/push-tokens", riderBody(phoneToken, "88888888-8888-4888-8888-888888888888"), "rider-fcm-other");
  assert.equal(reinstallOther.status, 200);
  assert.equal((sqlite.prepare("SELECT rider_id as riderId FROM fcm_push_tokens WHERE token = ?").get(phoneToken) as { riderId: number }).riderId, other.id);
  const previousDelete = await api(handleV1, "DELETE", "rider/push-tokens", { token: phoneToken, deviceId: oldDevice }, "rider-fcm-session");
  assert.equal(previousDelete.json.data?.removed, false);
  const logoutDelete = await api(handleV1, "DELETE", "rider/push-tokens", { token: phoneToken, deviceId: oldDevice }, "rider-fcm-other");
  assert.equal(logoutDelete.json.data?.removed, true);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM fcm_push_tokens WHERE token = ?").get(phoneToken) as { n: number }).n, 0);

  assert.equal((await api(handleV1, "POST", "rider/push-tokens", riderBody(phoneToken, oldDevice), "rider-fcm-session")).status, 200);
  assert.equal((await api(handleV1, "POST", "rider/push-tokens", riderBody(otherToken, oldDevice), "rider-fcm-other")).status, 200);
  assert.equal((sqlite.prepare("SELECT rider_id as riderId FROM fcm_push_tokens WHERE token = ?").get(phoneToken) as { riderId: number }).riderId, rider.id);
  assert.equal((sqlite.prepare("SELECT rider_id as riderId FROM fcm_push_tokens WHERE token = ?").get(otherToken) as { riderId: number }).riderId, other.id);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM fcm_push_tokens WHERE device_id = ? AND app = 'rider'").get(oldDevice) as { n: number }).n, 2);

  const rotated = "fcmRotatedProofToken0123456789abcdef03";
  assert.equal((await api(handleV1, "POST", "rider/push-tokens", riderBody(rotated, oldDevice, { previousToken: phoneToken }), "rider-fcm-session")).status, 200);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM fcm_push_tokens WHERE token = ?").get(phoneToken) as { n: number }).n, 0);
  assert.equal((sqlite.prepare("SELECT token FROM fcm_push_tokens WHERE rider_id = ? AND device_id = ?").get(rider.id, oldDevice) as { token: string }).token, rotated);
  assert.equal((sqlite.prepare("SELECT token FROM fcm_push_tokens WHERE rider_id = ? AND device_id = ?").get(other.id, oldDevice) as { token: string }).token, otherToken);

  const adminToken = "fcmAdminProofToken0123456789abcdef04";
  const adminDevice = "99999999-9999-4999-8999-999999999999";
  assert.equal((await api(handleV1, "POST", "admin/push-tokens", adminBody(adminToken, adminDevice), admin)).status, 200);
  const adminTakeover = await api(handleV1, "POST", "admin/push-tokens", adminBody("fcmAdminOtherToken0123456789abcdef05", adminDevice), otherAdmin);
  assert.equal(adminTakeover.status, 200);
  assert.equal((sqlite.prepare("SELECT staff_id as staffId FROM fcm_push_tokens WHERE token = ?").get(adminToken) as { staffId: number }).staffId, owner.id);
  assert.equal((sqlite.prepare("SELECT staff_id as staffId FROM fcm_push_tokens WHERE device_id = ? AND staff_id = ?").get(adminDevice, otherStaff) as { staffId: number }).staffId, otherStaff);

  const cross = await api(handleV1, "POST", "rider/push-tokens", riderBody(adminToken, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01"), "rider-fcm-session");
  assert.equal(cross.status, 200);
  const crossed = sqlite.prepare("SELECT app, rider_id as riderId, staff_id as staffId FROM fcm_push_tokens WHERE token = ?").get(adminToken) as { app: string; riderId: number; staffId: number | null };
  assert.equal(crossed.app, "rider");
  assert.equal(crossed.riderId, rider.id);
  assert.equal(crossed.staffId, null);

  const restore = installFetch(fcm);
  try {
    sqlite.prepare("DELETE FROM rider_sessions WHERE rider_id = ?").run(other.id);
    sqlite.prepare("UPDATE riders SET active = 0 WHERE id = ?").run(rider.id);
    assert.equal((sqlite.prepare("SELECT token FROM fcm_push_tokens WHERE rider_id = ? AND token = ?").get(other.id, otherToken) as { token: string }).token, otherToken);
    assert.ok((sqlite.prepare("SELECT COUNT(*) as n FROM fcm_push_tokens WHERE rider_id = ?").get(rider.id) as { n: number }).n >= 1);
    process.env.HOOTER_PUSH_ENABLED = "true";
    process.env.FIREBASE_SERVICE_ACCOUNT_FILE = saFile;
    fcm.resetFcmClientForTests(globalThis.fetch);
    const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
    const variant = sqlite.prepare("SELECT id FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };
    const orderId = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
           VALUES ('CM-TOKEN-OLD', 'tok-token-old', 'Asha', '919811100000', ?, ?, 'Site', '226001', 'confirmed', 'cod', 'pending', 10000, 10000, ?, ?)`,
        )
        .run(lucknow.id, store.id, db.nowIso(), db.nowIso()).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, weight_grams) VALUES (?, ?, 'Tape', 'TAPE', 1, 10000, 400)").run(orderId, variant.id);
    sqlite.prepare("UPDATE orders SET delivery_rider_id = ?, delivery_status = 'ASSIGNED', assignment_mode = 'manual', assignment_attempt = 1, offered_at = ? WHERE id = ?").run(other.id, db.nowIso(), orderId);
    calls.length = 0;
    await hooter.deliverRiderHooterStart(orderId, other.id);
    assert.equal(fcmSends().length, 0);
    sqlite.prepare("UPDATE orders SET delivery_rider_id = ? WHERE id = ?").run(rider.id, orderId);
    calls.length = 0;
    await hooter.deliverRiderHooterStart(orderId, rider.id);
    assert.equal(fcmSends().length, 0);
    assert.equal(logs.some((line) => line.includes(rotated) || line.includes(otherToken) || line.includes(adminToken)), false);
  } finally {
    restore();
    sqlite.prepare("UPDATE riders SET active = 1 WHERE id = ?").run(rider.id);
    sqlite.prepare("INSERT OR REPLACE INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-fcm-other', ?, ?, ?)").run(other.id, expires, db.nowIso());
    delete process.env.HOOTER_PUSH_ENABLED;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
    await push.flushPushes();
  }

  for (let index = 0; index < 11; index += 1) {
    const token = `fcmCapTokenValue0123456789abcdef${String(index).padStart(2, "0")}`;
    const device = `bbbbbbbb-bbbb-4bbb-8bbb-${String(index).padStart(12, "0")}`;
    assert.equal((await api(handleV1, "POST", "rider/push-tokens", riderBody(token, device), "rider-fcm-other")).status, 200);
  }
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM fcm_push_tokens WHERE app = 'rider' AND rider_id = ?").get(other.id) as { n: number }).n, 10);
});

test("malformed JSON on rider and admin push-tokens returns 400", async () => {
  const { db, handleV1, issueAdminToken } = await ready;
  const sqlite = db.getSqlite();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const expires = new Date(Date.now() + 86400000).toISOString();
  sqlite.prepare("INSERT OR REPLACE INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-fcm-session', ?, ?, ?)").run(rider.id, expires, db.nowIso());
  const owner = sqlite.prepare("SELECT id FROM staff WHERE email = 'owner@conmart.in'").get() as { id: number };
  const admin = issueAdminToken(owner.id);
  for (const pathName of ["rider/push-tokens", "admin/push-tokens"]) {
    const token = pathName.startsWith("rider") ? "rider-fcm-session" : admin;
    for (const method of ["POST", "DELETE"]) {
      const bad = await rawApi(handleV1, method, pathName, "{", token);
      assert.equal(bad.status, 400, `${method} ${pathName}`);
      assert.equal(bad.json.ok, false);
      assert.equal(bad.json.error?.code, "invalid_json");
    }
  }
});

test("rider and admin push-token rate limits are separate and per account", async () => {
  const { db, handleV1, issueAdminToken } = await ready;
  const sqlite = db.getSqlite();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const other = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  const expires = new Date(Date.now() + 86400000).toISOString();
  sqlite.prepare("INSERT OR REPLACE INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-rate-a', ?, ?, ?)").run(rider.id, expires, db.nowIso());
  sqlite.prepare("INSERT OR REPLACE INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-rate-b', ?, ?, ?)").run(other.id, expires, db.nowIso());
  const owner = sqlite.prepare("SELECT id FROM staff WHERE email = 'owner@conmart.in'").get() as { id: number };
  const admin = issueAdminToken(owner.id);
  const sharedIp = "203.0.113.90";

  let riderLimited = 0;
  for (let attempt = 0; attempt < 41; attempt += 1) {
    const response = await rawApi(handleV1, "POST", "rider/push-tokens", "{}", "rider-rate-a", sharedIp);
    riderLimited = response.status;
  }
  assert.equal(riderLimited, 429);

  const otherRider = await rawApi(
    handleV1,
    "POST",
    "rider/push-tokens",
    JSON.stringify(riderBody("fcmOtherRiderRateToken0123456789abcd", "99999999-9999-4999-8999-999999999999")),
    "rider-rate-b",
    sharedIp,
  );
  assert.equal(otherRider.status, 200);

  const adminFromSameIp = await rawApi(
    handleV1,
    "POST",
    "admin/push-tokens",
    JSON.stringify(adminBody("fcmAdminRateToken0123456789abcdef00", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")),
    admin,
    sharedIp,
  );
  assert.equal(adminFromSameIp.status, 200);

  let adminLimited = 0;
  for (let attempt = 0; attempt < 41; attempt += 1) {
    const response = await rawApi(handleV1, "POST", "admin/push-tokens", "{}", admin, "203.0.113.91");
    adminLimited = response.status;
  }
  assert.equal(adminLimited, 429);
});

test("flag combinations keep Expo and FCM independent and skip duplicate rider_assignment", async () => {
  const { db, delivery, push, hooter, fcm, handleV1 } = await ready;
  const sqlite = db.getSqlite();
  const restore = installFetch(fcm);
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  sqlite.prepare("UPDATE riders SET online = 1, active = 1 WHERE id = ?").run(rider.id);
  const variant = sqlite.prepare("SELECT id FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };
  const expires = new Date(Date.now() + 86400000).toISOString();
  sqlite.prepare("INSERT OR REPLACE INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-fcm-session', ?, ?, ?)").run(rider.id, expires, db.nowIso());
  await api(handleV1, "POST", "rider/push-tokens", riderBody("fcmFlagComboToken0123456789abcdefZZ", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"), "rider-fcm-session");
  sqlite.prepare("DELETE FROM push_tokens WHERE rider_id = ?").run(rider.id);
  sqlite
    .prepare(
      `INSERT INTO push_tokens (token, app, platform, city_slug, customer_id, rider_id, created_at, updated_at)
       VALUES ('ExponentPushToken[flagcombo0123456789ab]', 'rider', 'android', 'lucknow', NULL, ?, ?, ?)`,
    )
    .run(rider.id, db.nowIso(), db.nowIso());

  function place(number: string) {
    const id = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
           VALUES (?, ?, 'Asha', '919811100000', ?, ?, 'Site', '226001', 'confirmed', 'cod', 'pending', 10000, 10000, ?, ?)`,
        )
        .run(number, `tok-${number}`, lucknow.id, store.id, db.nowIso(), db.nowIso()).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, weight_grams) VALUES (?, ?, 'Tape', 'TAPE', 1, 10000, 400)").run(id, variant.id);
    return id;
  }

  async function assignAndFlush(number: string) {
    const orderId = place(number);
    calls.length = 0;
    assert.equal(delivery.assignRider(orderId, rider.id, "test", "manual").ok, true);
    await push.flushPushes();
    await hooter.flushHooterPushes();
    return {
      fcm: fcmSends().length,
      oauth: calls.filter((call) => call.url.includes("oauth2.googleapis.com")).length,
      expo: expoSends().length,
    };
  }

  try {
    process.env.FIREBASE_SERVICE_ACCOUNT_FILE = saFile;
    fcmMode = "ok";

    delete process.env.PUSH_ENABLED;
    delete process.env.HOOTER_PUSH_ENABLED;
    fcm.resetFcmClientForTests(globalThis.fetch);
    const bothOff = await assignAndFlush("CM-FLAG-OFF");
    assert.equal(bothOff.fcm, 0);
    assert.equal(bothOff.oauth, 0);
    assert.equal(bothOff.expo, 0);

    process.env.PUSH_ENABLED = "true";
    delete process.env.HOOTER_PUSH_ENABLED;
    fcm.resetFcmClientForTests(globalThis.fetch);
    const expoOnly = await assignAndFlush("CM-FLAG-EXPO");
    assert.equal(expoOnly.fcm, 0);
    assert.equal(expoOnly.oauth, 0);
    assert.equal(expoOnly.expo, 1);

    delete process.env.PUSH_ENABLED;
    process.env.HOOTER_PUSH_ENABLED = "true";
    fcm.resetFcmClientForTests(globalThis.fetch);
    const hooterOnly = await assignAndFlush("CM-FLAG-HOOT");
    assert.ok(hooterOnly.fcm >= 1);
    assert.equal(hooterOnly.expo, 0);

    process.env.PUSH_ENABLED = "true";
    process.env.HOOTER_PUSH_ENABLED = "true";
    process.env.PUSH_ALLOWLIST = "999999";
    fcm.resetFcmClientForTests(globalThis.fetch);
    const bothOn = await assignAndFlush("CM-FLAG-BOTH");
    assert.ok(bothOn.fcm >= 1);
    assert.equal(bothOn.expo, 0);
  } finally {
    restore();
    delete process.env.PUSH_ENABLED;
    delete process.env.HOOTER_PUSH_ENABLED;
    delete process.env.PUSH_ALLOWLIST;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
  }
});
