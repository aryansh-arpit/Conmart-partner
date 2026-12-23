import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-order-tracking-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";

test("customer timeline maps commerce and delivery events onto the five steps", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const {
    buildTimelineSteps,
    customerStepKey,
    guestTrackLookup,
    isActiveCustomerOrder,
    listActiveOrders,
    trackDetailForCustomer,
  } = await import("../src/lib/order-tracking");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { openApiDocument } = await import("../src/lib/openapi");
  const sqlite = getSqlite();

  assert.equal(customerStepKey("placed"), "placed");
  assert.equal(customerStepKey("confirmed"), "confirmed");
  assert.equal(customerStepKey("packing"), "packed");
  assert.equal(customerStepKey("out_for_delivery"), "out_for_delivery");
  assert.equal(customerStepKey("confirmed", "OUT_FOR_DELIVERY"), "out_for_delivery");
  assert.equal(customerStepKey("delivered"), "delivered");
  assert.equal(customerStepKey("cancelled"), "cancelled");
  assert.equal(isActiveCustomerOrder("placed"), true);
  assert.equal(isActiveCustomerOrder("delivered"), false);
  assert.equal(isActiveCustomerOrder("cancelled"), false);

  const placedAt = "2026-12-23T06:00:00.000Z";
  const steps = buildTimelineSteps("packing", "", [
    { status: "placed", at: placedAt },
    { status: "confirmed", at: "2026-12-23T06:10:00.000Z" },
    { status: "packing", at: "2026-12-23T06:20:00.000Z" },
  ], placedAt, "en");
  assert.deepEqual(steps.map((step) => step.key), ["placed", "confirmed", "packed", "out_for_delivery", "delivered"]);
  assert.equal(steps[2]?.current, true);
  assert.equal(steps[2]?.at, "2026-12-23T06:20:00.000Z");
  assert.equal(steps[3]?.done, false);
  assert.equal(steps[3]?.at, null);

  const cancelled = buildTimelineSteps("cancelled", "", [
    { status: "placed", at: placedAt },
    { status: "cancelled", at: "2026-12-23T07:00:00.000Z" },
  ], placedAt, "hi");
  assert.equal(cancelled.at(-1)?.key, "cancelled");
  assert.equal(cancelled.at(-1)?.current, true);
  assert.match(cancelled.at(-1)?.label || "", /रद्द/);

  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811122233', 'Track Buyer', datetime('now'))").run().lastInsertRowid);
  const otherId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811122244', 'Other Buyer', datetime('now'))").run().lastInsertRowid);
  const riderId = Number(sqlite.prepare("INSERT INTO riders (name, phone, pin_hash, city_id, created_at) VALUES ('Asha Rider', '919000009999', 'x', ?, datetime('now'))").run(city.id).lastInsertRowid);
  const now = new Date().toISOString();
  const orderId = Number(
    sqlite.prepare(
      `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, area, landmark, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status, delivery_rider_id, eta_minutes)
       VALUES ('CMTRACK1', 'tok-track-1', ?, 'Track Buyer', '919811122233', ?, '12 Hazratganj Market Road', 'Hazratganj', 'Near park', '226001', 'out_for_delivery', 'cod', 'pending', 25000, 25000, ?, ?, 'OUT_FOR_DELIVERY', ?, 40)`,
    ).run(customerId, city.id, now, now, riderId).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES (?, 'UltraTech Cement', 2, 12500)").run(orderId);
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'placed', 'cod', 'Track Buyer', ?)").run(orderId, placedAt);
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'confirmed', '', 'desk', ?)").run(orderId, "2026-12-23T06:10:00.000Z");
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'packing', '', 'desk', ?)").run(orderId, "2026-12-23T06:20:00.000Z");
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'out_for_delivery', '', 'rider', ?)").run(orderId, "2026-12-23T06:40:00.000Z");

  const live = listActiveOrders(customerId, "en");
  assert.equal(live.length, 1);
  assert.equal(live[0]?.number, "CMTRACK1");
  assert.equal(live[0]?.itemCount, 2);
  assert.equal(live[0]?.firstItemName, "UltraTech Cement");
  assert.equal(live[0]?.moreCount, 0);
  assert.equal(live[0]?.rider?.name, "Asha Rider");
  assert.equal(live[0]?.rider?.call, true);
  assert.equal(typeof live[0]?.etaState, "string");
  assert.ok(live[0]?.etaState === "on_time" || live[0]?.etaState === "overdue" || live[0]?.etaState === "none");
  if (live[0]?.etaState === "on_time") {
    assert.ok((live[0]?.etaMinutes || 0) > 0);
    assert.match(live[0]?.etaText || "", /Arriving in/);
  } else {
    assert.equal(live[0]?.etaMinutes, null);
  }
  const liveHi = listActiveOrders(customerId, "hi");
  if (liveHi[0]?.etaState === "on_time") assert.match(liveHi[0]?.etaText || "", /मिनट|पहुँच/);
  else if (liveHi[0]?.etaState === "overdue") assert.match(liveHi[0]?.etaText || "", /देरी/);

  const owned = trackDetailForCustomer(orderId, customerId, "en");
  assert.ok(owned);
  assert.equal(owned?.rider?.name, "Asha Rider");
  assert.equal(owned?.rider?.call, true);
  assert.equal(owned?.rider?.phone, "919000009999");
  assert.match(owned?.address || "", /Hazratganj Market Road/);
  assert.equal(owned?.paymentMethod, "cod");
  assert.equal(trackDetailForCustomer(orderId, otherId, "en"), null);

  sqlite.prepare("UPDATE orders SET status = 'packing', delivery_status = 'ASSIGNED' WHERE id = ?").run(orderId);
  const packed = trackDetailForCustomer(orderId, customerId, "en");
  assert.equal(packed?.rider, null);

  sqlite.prepare("UPDATE orders SET status = 'out_for_delivery', delivery_status = 'OUT_FOR_DELIVERY' WHERE id = ?").run(orderId);

  const guest = guestTrackLookup("cmtrack1", "9811122233", "en");
  assert.ok(guest);
  assert.equal(guest?.addressMasked, true);
  assert.equal((guest?.address || "").includes("Market Road"), false);
  assert.equal(guestTrackLookup("CMTRACK1", "9811122244", "en"), null);

  const otp = await handleV1(new Request("http://127.0.0.1/api/v1/auth/otp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9811122233" }) }), ["auth", "otp"]);
  const otpBody = await otp.json() as { data: { devCode: string } };
  const verified = await handleV1(new Request("http://127.0.0.1/api/v1/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9811122233", code: otpBody.data.devCode }) }), ["auth", "verify"]);
  const session = await verified.json() as { data: { token: string } };

  const active = await handleV1(new Request("http://127.0.0.1/api/v1/me/orders/active", { headers: { authorization: `Bearer ${session.data.token}` } }), ["me", "orders", "active"]);
  const activeBody = await active.json() as { ok: boolean; data: { orders: { number: string; firstItemName: string; moreCount: number; firstItemImage: string | null; rider: { name: string } | null }[]; recentDelivered: unknown[]; pollSeconds: number } };
  assert.equal(active.status, 200);
  assert.equal(activeBody.data.orders[0]?.number, "CMTRACK1");
  assert.equal(activeBody.data.orders[0]?.firstItemName, "UltraTech Cement");
  assert.equal(activeBody.data.orders[0]?.moreCount, 0);
  assert.equal(activeBody.data.orders[0]?.rider?.name, "Asha Rider");
  assert.equal(Array.isArray(activeBody.data.recentDelivered), true);
  assert.equal(activeBody.data.pollSeconds, 25);
  assert.equal((activeBody.data as { liveCount?: number }).liveCount, 1);
  assert.equal((activeBody.data as { mostUrgent?: { number: string } }).mostUrgent?.number, "CMTRACK1");

  const detail = await handleV1(new Request(`http://127.0.0.1/api/v1/me/orders/${orderId}`, { headers: { authorization: `Bearer ${session.data.token}` } }), ["me", "orders", String(orderId)]);
  const detailBody = await detail.json() as { data: { rider: { call: boolean; phone: string }; steps: { key: string }[] } };
  assert.equal(detailBody.data.rider.call, true);
  assert.equal(detailBody.data.steps.length, 5);

  const stolen = await handleV1(new Request(`http://127.0.0.1/api/v1/me/orders/${orderId}`), ["me", "orders", String(orderId)]);
  assert.equal(stolen.status, 401);

  const guestApi = await handleV1(new Request("http://127.0.0.1/api/v1/track", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ number: "CMTRACK1", phone: "9811122233" }) }), ["track"]);
  const guestBody = await guestApi.json() as { ok: boolean; data: { addressMasked: boolean; rider: { name: string } } };
  assert.equal(guestApi.status, 200);
  assert.equal(guestBody.data.addressMasked, true);
  assert.equal(guestBody.data.rider.name, "Asha Rider");

  const badGuest = await handleV1(new Request("http://127.0.0.1/api/v1/track", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ number: "CMTRACK1", phone: "9811122244" }) }), ["track"]);
  assert.equal(badGuest.status, 404);

  const doc = openApiDocument();
  const paths = doc.paths as Record<string, unknown>;
  for (const route of ["/me/orders", "/me/orders/active", "/me/orders/{id}", "/orders/{id}/status", "/track"]) {
    assert.ok(paths[route], route);
  }

  const chrome = fs.readFileSync(path.join(process.cwd(), "src/components/shop-chrome.tsx"), "utf8");
  assert.match(chrome, /function TrackOrderIcon/);
  assert.match(chrome, /data-track-entry="header-mobile"><TrackOrderIcon \/>/);
  assert.match(chrome, /data-track-entry="header-desktop"><TrackOrderIcon \/>/);
  assert.equal(chrome.includes("📦"), false);
});
