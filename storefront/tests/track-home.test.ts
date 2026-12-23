import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-track-home-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "track-home-secret";
process.env.OTP_DEV_MODE = "true";

test("timeline clocks stay in step order when a later status was saved first", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { buildTimelineSteps, timelineStepTime, TIMELINE_TIME_RULE } = await import("../src/lib/order-tracking");
  assert.match(TIMELINE_TIME_RULE, /never shows an earlier time/);
  assert.equal(timelineStepTime(["2026-12-23T12:16:00.000Z"], "2026-12-23T12:40:00.000Z"), "2026-12-23T12:40:00.000Z");
  assert.equal(timelineStepTime(["2026-12-23T12:16:00.000Z", "2026-12-23T12:50:00.000Z"], "2026-12-23T12:40:00.000Z"), "2026-12-23T12:50:00.000Z");

  const placedAt = "2026-12-23T11:00:00.000Z";
  const steps = buildTimelineSteps("out_for_delivery", "OUT_FOR_DELIVERY", [
    { status: "placed", at: placedAt },
    { status: "confirmed", at: "2026-12-23T11:20:00.000Z" },
    { status: "out_for_delivery", at: "2026-12-23T12:16:00.000Z" },
    { status: "packing", at: "2026-12-23T12:40:00.000Z" },
  ], placedAt, "en");
  const times = steps.map((step) => step.at);
  assert.equal(steps[2]?.key, "packed");
  assert.equal(steps[2]?.at, "2026-12-23T12:40:00.000Z");
  assert.equal(steps[3]?.key, "out_for_delivery");
  assert.equal(steps[3]?.at, "2026-12-23T12:40:00.000Z");
  for (let i = 1; i < times.length; i += 1) {
    if (times[i] && times[i - 1]) assert.ok((times[i] || "") >= (times[i - 1] || ""), `${steps[i]?.key} is earlier than ${steps[i - 1]?.key}`);
  }
});

test("track home plans guest, redirect, live list, and empty states", async () => {
  const { trackHomePlan } = await import("../src/lib/order-tracking");
  assert.equal(trackHomePlan(false, 0), "guest");
  assert.equal(trackHomePlan(false, 3), "guest");
  assert.equal(trackHomePlan(true, 1), "redirect");
  assert.equal(trackHomePlan(true, 2), "live");
  assert.equal(trackHomePlan(true, 0), "empty");
});

test("logged-in and logged-out track views render the right cards and copy", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { listActiveOrders, listRecentDeliveredOrders } = await import("../src/lib/order-tracking");
  const { LoggedInTrackBoard } = await import("../src/components/logged-in-track-board");
  const { GuestTrackForm } = await import("../src/components/guest-track-form");
  const { t } = await import("../src/lib/i18n");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811133344', 'Home Buyer', datetime('now'))").run().lastInsertRowid);
  const emptyId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811133355', 'Empty Buyer', datetime('now'))").run().lastInsertRowid);
  const existingRider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number } | undefined;
  const riderId = existingRider?.id || Number(sqlite.prepare("INSERT INTO riders (name, phone, pin_hash, city_id, created_at) VALUES ('Ramchandra', '919000000099', 'x', ?, datetime('now'))").run(city.id).lastInsertRowid);
  sqlite.prepare("UPDATE riders SET name = 'Ramchandra' WHERE id = ?").run(riderId);
  const now = new Date().toISOString();

  function insert(number: string, customer: number, status: string, delivery: string, rider: number | null) {
    const id = Number(
      sqlite.prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, area, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status, delivery_rider_id)
         VALUES (?, ?, ?, 'Home Buyer', '919811133344', ?, 'Site', 'Hazratganj', '226001', ?, 'cod', 'pending', 25000, 25000, ?, ?, ?, ?)`,
      ).run(number, `tok-${number}`, customer, city.id, status, now, now, delivery, rider).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES (?, 'UltraTech Cement', 2, 12500)").run(id);
    sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES (?, 'River sand', 1, 2000)").run(id);
    return id;
  }

  insert("CMLIVE1", customerId, "packing", "ACCEPTED", riderId);
  insert("CMLIVE2", customerId, "out_for_delivery", "OUT_FOR_DELIVERY", riderId);
  insert("CMDEL1", emptyId, "delivered", "DELIVERED", riderId);
  insert("CMDEL2", emptyId, "delivered", "DELIVERED", riderId);
  insert("CMDEL3", emptyId, "delivered", "DELIVERED", riderId);
  insert("CMDEL4", emptyId, "delivered", "DELIVERED", riderId);

  const live = listActiveOrders(customerId, "en");
  assert.equal(live.length, 2);
  assert.equal(live.find((order) => order.number === "CMLIVE2")?.rider?.name, "Ramchandra");
  assert.equal(live.find((order) => order.number === "CMLIVE1")?.rider, null);
  assert.equal(live[0]?.moreCount, 1);
  assert.equal(live[0]?.firstItemName, "UltraTech Cement");

  const liveHtml = renderToStaticMarkup(createElement(LoggedInTrackBoard, {
    lang: "en",
    initialLive: live,
    initialDelivered: [],
    pollSeconds: 25,
  }));
  assert.match(liveHtml, /data-track-home="live"/);
  assert.match(liveHtml, /CMLIVE1/);
  assert.match(liveHtml, /CMLIVE2/);
  assert.match(liveHtml, /UltraTech Cement \+1 more/);
  assert.match(liveHtml, /Order ID: CMLIVE1/);
  assert.equal(liveHtml.includes(">CMLIVE1<"), false);
  assert.match(liveHtml, /data-track-steps="5"/);
  assert.match(liveHtml, /Ramchandra/);
  assert.match(liveHtml, /Call rider/);
  assert.equal(liveHtml.includes("data-guest-track"), false);
  assert.equal(liveHtml.includes("Order number"), false);

  const delivered = listRecentDeliveredOrders(emptyId, "en", 3);
  assert.equal(delivered.length, 3);
  assert.equal(listActiveOrders(emptyId, "en").length, 0);
  for (const lang of ["en", "hi", "hinglish"] as const) {
    const emptyHtml = renderToStaticMarkup(createElement(LoggedInTrackBoard, {
      lang,
      initialLive: [],
      initialDelivered: listRecentDeliveredOrders(emptyId, lang, 3),
      pollSeconds: 25,
    }));
    assert.match(emptyHtml, /data-track-home="empty"/);
    assert.match(emptyHtml, new RegExp(t(lang, "no_live_orders")));
    assert.equal((emptyHtml.match(/data-track-card=/g) || []).length, 3);
  }

  const guestHtml = renderToStaticMarkup(createElement(GuestTrackForm, { lang: "en", secondary: true }));
  assert.match(guestHtml, /data-guest-track="1"/);
  assert.match(guestHtml, /Or track with the order number and mobile/);
  assert.equal(t("en", "track_login_otp"), "Login with OTP to see your orders");
  assert.equal(t("hi", "track_login_otp"), "अपने ऑर्डर देखने के लिए OTP से लॉगिन करें");
  assert.equal(t("hinglish", "track_login_otp"), "Apne orders dekhne ke liye OTP se login karein");
  assert.equal(t("en", "no_live_orders"), "No live orders");
  assert.equal(t("hi", "no_live_orders"), "कोई लाइव ऑर्डर नहीं");
  assert.equal(t("hinglish", "no_live_orders"), "Koi live order nahi");

  const page = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/track/page.tsx"), "utf8");
  assert.match(page, /trackHomePlan/);
  assert.match(page, /redirect\(live\[0\]\.trackPath\)/);
  assert.match(page, /TrackLoginCta/);
  assert.match(page, /LoggedInTrackBoard/);
  assert.equal(page.includes("shop.customer ? <LiveOrdersStrip"), false);
  const login = fs.readFileSync(path.join(process.cwd(), "src/components/track-login-cta.tsx"), "utf8");
  assert.match(login, /openLogin\("\/track"\)/);
});
