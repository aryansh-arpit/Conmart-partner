import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const CUSTOMER_TOKEN = "ExponentPushToken[custmain0123456789abcd]";
const SECOND_TOKEN = "ExponentPushToken[custsecond0123456789a]";
const RIDER_TOKEN = "ExponentPushToken[ridermain0123456789ab]";
const LOGOUT_TOKEN = "ExponentPushToken[logouttoken0123456789]";
const OFF_TOKEN = "ExponentPushToken[abcdefghijklmnopqrstuv]";
const TICKET_DEAD_TOKEN = "ExponentPushToken[ticketdead0123456789ab]";
const RECEIPT_DEAD_TOKEN = "ExponentPushToken[receiptdead012345678ab]";
const RATE_TOKEN = "ExponentPushToken[ratelimit0123456789abcd]";

test("expo push tokens, status payloads, and device cleanup", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-push-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  process.env.UPLOAD_DIR = path.join(dir, "uploads");
  delete process.env.ACCEPT_ORDERS;
  delete process.env.PUSH_ENABLED;
  delete process.env.PUSH_ALLOWLIST;
  delete process.env.EXPO_ACCESS_TOKEN;
  delete process.env.S3_BUCKET;
  delete process.env.AWS_ACCESS_KEY_ID;
  delete process.env.AWS_SECRET_ACCESS_KEY;
  delete process.env.PARTNER_API_BASE_URL;
  delete process.env.PARTNER_SYNC_SECRET;
  delete process.env.CUSTOMER_OTP_DISPATCH;

  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite, nowIso } = await import("../src/lib/db/index");
  const { dispatchV1 } = await import("../src/lib/v1/router");
  const push = await import("../src/lib/push");
  const delivery = await import("../src/lib/delivery");
  const sqlite = getSqlite();
  const table = sqlite.prepare("SELECT sql FROM sqlite_master WHERE name = 'push_tokens'").get() as { sql: string };
  assert.match(table.sql, /city_slug/);
  assert.ok(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'push_tokens_token'").get());

  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const customerId = Number(
    sqlite.prepare("INSERT INTO customers (phone, email, name, gstin, created_at) VALUES ('919811122233', '', 'Asha', '', ?)").run(nowIso()).lastInsertRowid,
  );
  const otherId = Number(
    sqlite.prepare("INSERT INTO customers (phone, email, name, gstin, created_at) VALUES ('919822233344', '', 'Other', '', ?)").run(nowIso()).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO customer_sessions (id, customer_id, expires_at) VALUES ('cust-session-token', ?, ?)").run(customerId, expires);
  sqlite.prepare("INSERT INTO customer_sessions (id, customer_id, expires_at) VALUES ('other-session-token', ?, ?)").run(otherId, expires);
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000003'").get() as { id: number };
  sqlite.prepare("INSERT INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-session-token', ?, ?, ?)").run(rider.id, expires, nowIso());
  const kanpur = sqlite.prepare("SELECT id, slug FROM cities WHERE slug = 'kanpur'").get() as { id: number; slug: string };
  assert.equal(kanpur.slug, "kanpur");

  async function api(method: string, body: unknown, token?: string, extraHeaders?: Record<string, string>) {
    const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": "198.51.100.10", ...extraHeaders };
    if (token) headers.authorization = `Bearer ${token}`;
    const response = await dispatchV1(
      new Request("http://127.0.0.1/api/v1/devices/push-token", { method, headers, body: JSON.stringify(body) }),
      ["devices", "push-token"],
    );
    return { status: response.status, json: (await response.json()) as { ok: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } } };
  }

  const tokenCount = () => (sqlite.prepare("SELECT COUNT(*) as n FROM push_tokens").get() as { n: number }).n;
  const before = tokenCount();
  const anonymous = await api("POST", {
    token: CUSTOMER_TOKEN,
    platform: "android",
    app: "customer",
    citySlug: "lucknow",
    userId: customerId,
  });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.json.ok, false);
  assert.equal(tokenCount(), before);

  const badToken = await api("POST", { token: "not-a-token", platform: "ios", app: "customer", citySlug: "lucknow" }, "cust-session-token");
  assert.equal(badToken.status, 400);
  assert.equal(badToken.json.error?.code, "invalid");

  const mismatch = await api(
    "POST",
    { token: CUSTOMER_TOKEN, platform: "ios", app: "customer", citySlug: "lucknow", userId: otherId },
    "cust-session-token",
  );
  assert.equal(mismatch.status, 403);
  assert.equal(mismatch.json.error?.code, "forbidden");
  assert.equal(tokenCount(), before);

  const unknownCity = await api(
    "POST",
    { token: CUSTOMER_TOKEN, platform: "ios", app: "customer", citySlug: "noida" },
    "cust-session-token",
  );
  assert.equal(unknownCity.status, 404);
  assert.equal(unknownCity.json.error?.code, "city");

  const created = await api(
    "POST",
    { token: CUSTOMER_TOKEN, platform: "ios", app: "customer", citySlug: "lucknow", userId: String(customerId) },
    "cust-session-token",
  );
  assert.equal(created.status, 200);
  assert.deepEqual(created.json.data, { app: "customer", platform: "ios", citySlug: "lucknow", customerId, riderId: null });

  sqlite.prepare("UPDATE push_tokens SET created_at = '2000-01-01T00:00:00.000Z' WHERE token = ?").run(CUSTOMER_TOKEN);
  const updated = await api(
    "POST",
    { token: CUSTOMER_TOKEN, platform: "Android", app: "Customer", citySlug: "Kanpur" },
    "cust-session-token",
  );
  assert.equal(updated.status, 200);
  assert.equal(updated.json.data?.citySlug, "kanpur");
  assert.equal(updated.json.data?.platform, "android");
  const row = sqlite.prepare("SELECT app, platform, city_slug as citySlug, customer_id as customerId, rider_id as riderId, created_at as createdAt, updated_at as updatedAt FROM push_tokens WHERE token = ?").get(CUSTOMER_TOKEN) as {
    app: string;
    platform: string;
    citySlug: string;
    customerId: number;
    riderId: number | null;
    createdAt: string;
    updatedAt: string;
  };
  assert.equal(row.app, "customer");
  assert.equal(row.platform, "android");
  assert.equal(row.citySlug, "kanpur");
  assert.equal(row.customerId, customerId);
  assert.equal(row.riderId, null);
  assert.equal(row.createdAt, "2000-01-01T00:00:00.000Z");
  assert.notEqual(row.updatedAt, row.createdAt);
  assert.equal(tokenCount(), before + 1);

  const second = await api("POST", { token: SECOND_TOKEN, platform: "ios", app: "customer", citySlug: "lucknow" }, "cust-session-token");
  assert.equal(second.status, 200);
  const riderSaved = await api(
    "POST",
    { token: RIDER_TOKEN, platform: "android", app: "rider", citySlug: "kanpur", riderId: rider.id },
    "rider-session-token",
  );
  assert.equal(riderSaved.status, 200);
  assert.deepEqual(riderSaved.json.data, { app: "rider", platform: "android", citySlug: "kanpur", customerId: null, riderId: rider.id });
  const riderMismatch = await api(
    "POST",
    { token: "ExponentPushToken[ridermismatch012345678]", platform: "ios", app: "rider", citySlug: "kanpur", riderId: rider.id + 99 },
    "rider-session-token",
  );
  assert.equal(riderMismatch.status, 403);

  const stolen = await api("DELETE", { token: CUSTOMER_TOKEN }, "other-session-token");
  assert.equal(stolen.status, 200);
  assert.equal(stolen.json.data?.removed, false);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM push_tokens WHERE token = ?").get(CUSTOMER_TOKEN) as { n: number }).n, 1);

  const logout = await api("POST", { token: LOGOUT_TOKEN, platform: "ios", app: "customer", citySlug: "gurgaon" }, "cust-session-token");
  assert.equal(logout.status, 200);
  assert.equal(logout.json.data?.citySlug, "gurgaon");
  const removed = await api("DELETE", { token: LOGOUT_TOKEN }, "cust-session-token");
  assert.equal(removed.status, 200);
  assert.equal(removed.json.data?.removed, true);
  const removedAgain = await api("DELETE", { token: LOGOUT_TOKEN }, "cust-session-token");
  assert.equal(removedAgain.json.data?.removed, false);
  const signedOut = await api("DELETE", { token: LOGOUT_TOKEN });
  assert.equal(signedOut.status, 401);

  function insertOrder(number: string, cityId: number, ownerId: number | null) {
    const id = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, customer_id, city_id, address_line, pincode, payment_method, subtotal_paise, total_paise, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'Civil Lines site', '208001', 'cod', 10000, 10000, ?, ?)`,
        )
        .run(number, `${number}-token`, ownerId, cityId, nowIso(), nowIso()).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise, weight_grams) VALUES (?, 'Door hinge', 1, 10000, 200)").run(id);
    return id;
  }

  function insertCustomer(phone: string) {
    return Number(sqlite.prepare("INSERT INTO customers (phone, email, name, gstin, created_at) VALUES (?, '', 'Push', '', ?)").run(phone, nowIso()).lastInsertRowid);
  }

  function insertToken(token: string, app: "customer" | "rider", ownerId: number, citySlug = "kanpur") {
    const now = nowIso();
    sqlite
      .prepare(
        `INSERT INTO push_tokens (token, app, platform, city_slug, customer_id, rider_id, created_at, updated_at)
         VALUES (?, ?, 'android', ?, ?, ?, ?, ?)`,
      )
      .run(token, app, citySlug, app === "customer" ? ownerId : null, app === "rider" ? ownerId : null, now, now);
  }

  type Sent = { to: string; title: string; body: string; sound: string; data: Record<string, string | number> };
  type Call = { url: string; body: unknown; authorization: string };
  const calls: Call[] = [];
  const logs: string[] = [];
  const originalFetch = globalThis.fetch;
  const originalInfo = console.info;
  const originalError = console.error;
  let mode: "ok" | "ticket-dead" | "receipt-dead" | "rate" | "throw" = "ok";
  console.info = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (mode === "throw") throw new Error("network down");
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : null;
    const authorization = new Headers(init?.headers).get("authorization") || "";
    calls.push({ url, body, authorization });
    if (url.endsWith("/push/send") && Array.isArray(body)) {
      const messages = body as { to: string }[];
      if (mode === "ticket-dead") {
        return Response.json({
          data: messages.map((message) => ({
            status: "error",
            message: `"${message.to}" is not a registered push notification recipient`,
            details: { error: "DeviceNotRegistered" },
          })),
        });
      }
      if (mode === "rate") {
        return Response.json({ data: messages.map(() => ({ status: "error", message: "slow down", details: { error: "MessageRateExceeded" } })) });
      }
      return Response.json({ data: messages.map((_, index) => ({ status: "ok", id: `ticket-${calls.length}-${index}` })) });
    }
    if (url.endsWith("/push/getReceipts") && mode === "receipt-dead") {
      const ids = (body as { ids: string[] }).ids;
      const lastSend = [...calls].reverse().find((call) => String(call.url).endsWith("/push/send"));
      const messages = (lastSend?.body || []) as { to: string }[];
      const data: Record<string, unknown> = {};
      ids.forEach((id, index) => {
        const token = messages[index]?.to || "";
        data[id] = {
          status: "error",
          message: `"${token}" is not a registered push notification recipient`,
          details: { error: "DeviceNotRegistered" },
        };
      });
      return Response.json({ data });
    }
    return Response.json({ data: {} });
  }) as typeof fetch;

  try {
    process.env.PUSH_ENABLED = "true";
    process.env.EXPO_ACCESS_TOKEN = "expo-secret-token-value";
    const orderId = insertOrder("CM-PUSH-KNP", kanpur.id, customerId);
    calls.length = 0;
    const assigned = delivery.assignRider(orderId, rider.id, "test", "manual");
    assert.equal(assigned.ok, true);
    await push.flushPushes();
    const riderSends = calls.filter((call) => call.url === "https://exp.host/--/api/v2/push/send");
    assert.equal(riderSends.length, 1);
    const riderMessages = riderSends[0].body as Sent[];
    assert.equal(riderMessages.length, 1);
    assert.equal(riderMessages[0].to, RIDER_TOKEN);
    assert.equal(riderMessages[0].title, "Naya order aaya");
    assert.equal(riderMessages[0].body, "Aapko order CM-PUSH-KNP assign hua hai.");
    assert.equal(riderMessages[0].sound, "default");
    assert.deepEqual(riderMessages[0].data, { type: "rider_assignment", orderId, citySlug: "kanpur" });
    assert.equal(riderSends[0].authorization, "Bearer expo-secret-token-value");
    assert.equal(calls.some((call) => call.url === "https://exp.host/--/api/v2/push/getReceipts"), true);

    calls.length = 0;
    assert.equal(delivery.transitionDelivery(orderId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
    await push.flushPushes();
    const acceptedSends = calls.filter((call) => call.url.endsWith("/push/send"));
    assert.equal(acceptedSends.length, 1);
    const acceptedMessages = acceptedSends[0].body as Sent[];
    assert.equal(acceptedMessages[0].data.status, "dispatched");
    assert.equal(delivery.transitionDelivery(orderId, rider.id, "AT_WAREHOUSE", { actor: "test" }).ok, true);
    const { handoverForPickup } = await import("./handover-helper");
    await handoverForPickup(orderId, rider.id);
    assert.equal(delivery.transitionDelivery(orderId, rider.id, "PICKED_UP", { actor: "test" }).ok, true);
    await push.flushPushes();
    calls.length = 0;
    assert.equal(delivery.transitionDelivery(orderId, rider.id, "OUT_FOR_DELIVERY", { actor: "test" }).ok, true);
    await push.flushPushes();
    const outSends = calls.filter((call) => call.url.endsWith("/push/send"));
    assert.equal(outSends.length, 1);
    const outMessages = outSends[0].body as Sent[];
    assert.deepEqual(outMessages.map((message) => message.to).sort(), [CUSTOMER_TOKEN, SECOND_TOKEN].sort());
    assert.equal(outMessages.every((message) => message.data.citySlug === "kanpur"), true);
    assert.equal(outMessages[0].title, "Order nikal gaya");
    assert.equal(outMessages[0].body, "Aapka order CM-PUSH-KNP delivery ke liye nikal gaya hai.");
    assert.deepEqual(outMessages[0].data, { type: "order_status", orderId, citySlug: "kanpur", status: "out_for_delivery" });

    const { revealPodOtp } = await import("../src/lib/pod-security");
    const otp = revealPodOtp(orderId);
    calls.length = 0;
    const sharp = (await import("sharp")).default;
    const podJpeg = await sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 30, g: 90, b: 40 } } }).jpeg().toBuffer();
    const pod = await delivery.completePod({
      orderId,
      riderId: rider.id,
      otp,
      recipient: "Asha",
      note: "",
      photo: { bytes: podJpeg, contentType: "image/jpeg", filename: "pod.jpg" },
      actor: "test",
    });
    assert.equal(pod.ok, true);
    await push.flushPushes();
    const delivered = (calls.find((call) => call.url.endsWith("/push/send"))?.body as Sent[])[0];
    assert.equal(delivered.title, "Order pahunch gaya");
    assert.equal(delivered.body, "Aapka order CM-PUSH-KNP deliver ho gaya hai.");
    assert.equal(delivered.data.status, "delivered");
    assert.equal(delivered.data.type, "order_status");

    const statusId = insertOrder("CM-PUSH-STATUS", kanpur.id, customerId);
    const copies: Record<string, { title: string; body: string }> = {
      confirmed: { title: "Order confirm ho gaya", body: "Aapka order CM-PUSH-STATUS confirm ho gaya hai." },
      dispatched: { title: "Order dispatch ho gaya", body: "Aapka order CM-PUSH-STATUS dispatch ho gaya hai." },
      cancelled: { title: "Order cancel ho gaya", body: "Aapka order CM-PUSH-STATUS cancel ho gaya hai." },
    };
    for (const status of ["confirmed", "dispatched", "cancelled"] as const) {
      sqlite.prepare("UPDATE orders SET status = ? WHERE id = ?").run(status, statusId);
      calls.length = 0;
      push.scheduleOrderStatusPush(statusId, status);
      await push.flushPushes();
      const messages = calls.find((call) => call.url.endsWith("/push/send"))?.body as Sent[];
      assert.equal(messages.length, 2);
      assert.equal(messages[0].title, copies[status].title);
      assert.equal(messages[0].body, copies[status].body);
      assert.deepEqual(messages[0].data, { type: "order_status", orderId: statusId, citySlug: "kanpur", status });
      assert.equal(messages.every((message) => message.to === CUSTOMER_TOKEN || message.to === SECOND_TOKEN), true);
    }

    sqlite.prepare("UPDATE orders SET status = 'placed' WHERE id = ?").run(statusId);
    calls.length = 0;
    push.scheduleOrderStatusPush(statusId, "placed");
    await push.flushPushes();
    assert.equal(calls.length, 0);

    const guestId = insertOrder("CM-PUSH-GUEST", kanpur.id, null);
    sqlite.prepare("UPDATE orders SET status = 'confirmed' WHERE id = ?").run(guestId);
    calls.length = 0;
    await push.deliverOrderStatusPush(guestId, "confirmed");
    assert.equal(calls.length, 0);

    const ticketCustomer = insertCustomer("919833344455");
    insertToken(TICKET_DEAD_TOKEN, "customer", ticketCustomer);
    const ticketOrder = insertOrder("CM-PUSH-TICKET", kanpur.id, ticketCustomer);
    sqlite.prepare("UPDATE orders SET status = 'confirmed' WHERE id = ?").run(ticketOrder);
    mode = "ticket-dead";
    const ticketCalls = calls.length;
    await push.deliverOrderStatusPush(ticketOrder, "confirmed");
    const ticketNew = calls.slice(ticketCalls);
    assert.equal(ticketNew.some((call) => call.url.endsWith("/push/getReceipts")), false);
    assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM push_tokens WHERE token = ?").get(TICKET_DEAD_TOKEN) as { n: number }).n, 0);
    assert.equal(logs.some((line) => line.includes(TICKET_DEAD_TOKEN)), false);
    assert.equal(logs.some((line) => line.includes("removed unregistered device ExponentPushToken[tick...89ab]")), true);

    const receiptCustomer = insertCustomer("919844455566");
    insertToken(RECEIPT_DEAD_TOKEN, "customer", receiptCustomer);
    const receiptOrder = insertOrder("CM-PUSH-RECEIPT", kanpur.id, receiptCustomer);
    sqlite.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").run(receiptOrder);
    mode = "receipt-dead";
    await push.deliverOrderStatusPush(receiptOrder, "cancelled");
    assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM push_tokens WHERE token = ?").get(RECEIPT_DEAD_TOKEN) as { n: number }).n, 0);
    assert.equal(logs.some((line) => line.includes(RECEIPT_DEAD_TOKEN)), false);

    const rateCustomer = insertCustomer("919855566677");
    insertToken(RATE_TOKEN, "customer", rateCustomer);
    const rateOrder = insertOrder("CM-PUSH-RATE", kanpur.id, rateCustomer);
    sqlite.prepare("UPDATE orders SET status = 'confirmed' WHERE id = ?").run(rateOrder);
    mode = "rate";
    await push.deliverOrderStatusPush(rateOrder, "confirmed");
    assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM push_tokens WHERE token = ?").get(RATE_TOKEN) as { n: number }).n, 1);

    const offCustomer = insertCustomer("919866677788");
    insertToken(OFF_TOKEN, "customer", offCustomer);
    const offOrder = insertOrder("CM-PUSH-OFF", kanpur.id, offCustomer);
    sqlite.prepare("UPDATE orders SET status = 'confirmed' WHERE id = ?").run(offOrder);
    delete process.env.PUSH_ENABLED;
    mode = "ok";
    calls.length = 0;
    const offLogs = logs.length;
    const offMessages = await push.deliverOrderStatusPush(offOrder, "confirmed");
    assert.equal(calls.length, 0);
    assert.equal(offMessages[0].to, OFF_TOKEN);
    assert.equal(offMessages[0].data.status, "confirmed");
    const offLog = logs.slice(offLogs).join("\n");
    assert.match(offLog, /PUSH_ENABLED is off/);
    assert.match(offLog, /Order confirm ho gaya/);
    assert.match(offLog, /ExponentPushToken\[abcd\.\.\.stuv\]/);
    assert.equal(offLog.includes(OFF_TOKEN), false);
    assert.equal(offLog.includes("abcdefghijklmnopqrstuv"), false);

    process.env.PUSH_ALLOWLIST = "999999";
    process.env.PUSH_ENABLED = "true";
    calls.length = 0;
    const skippedLogs = logs.length;
    const skipped = await push.deliverOrderStatusPush(offOrder, "confirmed");
    assert.equal(skipped.length, 0);
    assert.equal(calls.length, 0);
    assert.match(logs.slice(skippedLogs).join("\n"), /allowlist skipped customer/);
    assert.equal(logs.slice(skippedLogs).join("\n").includes(OFF_TOKEN), false);

    process.env.PUSH_ALLOWLIST = `${offCustomer},${rider.id}`;
    delete process.env.PUSH_ENABLED;
    calls.length = 0;
    const allowedLogs = logs.length;
    await push.deliverOrderStatusPush(offOrder, "confirmed");
    assert.equal(calls.length, 0);
    assert.match(logs.slice(allowedLogs).join("\n"), /PUSH_ENABLED is off/);
    assert.match(logs.slice(allowedLogs).join("\n"), /ExponentPushToken\[abcd\.\.\.stuv\]/);

    delete process.env.PUSH_ALLOWLIST;
    process.env.PUSH_ENABLED = "true";
    const batchCustomer = insertCustomer("919877788899");
    for (let index = 0; index < 101; index += 1) {
      insertToken(`ExponentPushToken[batch${String(index).padStart(18, "0")}]`, "customer", batchCustomer);
    }
    const batchOrder = insertOrder("CM-PUSH-BATCH", kanpur.id, batchCustomer);
    sqlite.prepare("UPDATE orders SET status = 'dispatched' WHERE id = ?").run(batchOrder);
    mode = "ok";
    calls.length = 0;
    await push.deliverOrderStatusPush(batchOrder, "dispatched");
    const batchSends = calls.filter((call) => call.url.endsWith("/push/send"));
    const batchReceipts = calls.filter((call) => call.url.endsWith("/push/getReceipts"));
    assert.equal(batchSends.length, 2);
    assert.equal((batchSends[0].body as Sent[]).length, 100);
    assert.equal((batchSends[1].body as Sent[]).length, 1);
    assert.equal(batchReceipts.length, 2);
    assert.equal((batchReceipts[0].body as { ids: string[] }).ids.length, 100);
    assert.equal(batchSends[0].authorization, "Bearer expo-secret-token-value");
    assert.deepEqual((batchSends[0].body as Sent[])[0].data, { type: "order_status", orderId: batchOrder, citySlug: "kanpur", status: "dispatched" });
    assert.equal(logs.some((line) => line.includes("ExponentPushToken[batch000000000000000000]")), false);

    mode = "throw";
    calls.length = 0;
    const throwOrder = insertOrder("CM-PUSH-THROW", kanpur.id, customerId);
    const thrown = delivery.assignRider(throwOrder, rider.id, "test", "manual");
    assert.equal(thrown.ok, true);
    await push.flushPushes();
    const thrownStatus = sqlite.prepare("SELECT delivery_status as status FROM orders WHERE id = ?").get(throwOrder) as { status: string };
    assert.equal(thrownStatus.status, "ASSIGNED");
    assert.equal(logs.some((line) => line.includes(RIDER_TOKEN)), false);
    assert.equal(logs.some((line) => line.includes("expo-secret-token-value")), false);
  } finally {
    globalThis.fetch = originalFetch;
    console.info = originalInfo;
    console.error = originalError;
    delete process.env.PUSH_ENABLED;
    delete process.env.PUSH_ALLOWLIST;
    delete process.env.EXPO_ACCESS_TOKEN;
  }

  let limited = 0;
  for (let attempt = 0; attempt < 31; attempt += 1) {
    const response = await api("POST", {}, undefined, { "x-forwarded-for": "203.0.113.77" });
    limited = response.status;
  }
  assert.equal(limited, 429);
});
