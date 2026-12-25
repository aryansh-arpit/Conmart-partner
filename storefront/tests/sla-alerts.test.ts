import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-sla-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "sla-alert-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
process.env.APP_BASE_URL = "http://127.0.0.1:3000";
delete process.env.SMTP_HOST;
delete process.env.SMTP_USER;
delete process.env.SMTP_PASS;
delete process.env.ALERT_FROM_EMAIL;
delete process.env.ACCEPT_ORDERS;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const engine = await import("../src/lib/sla/engine");
  const rules = await import("../src/lib/sla/rules");
  const mailer = await import("../src/lib/sla/mailer");
  const settings = await import("../src/lib/settings");
  const { handleV1 } = await import("../src/lib/v1/router");
  rules.ensureSlaDefaults();
  settings.setSetting("alert_cc_support", "support@conmart.test");
  settings.setSetting("alert_cc_sales", "sales@conmart.test");
  settings.setSetting("alert_cc_ho", "ho@conmart.test");
  settings.setSetting("alert_email_store_manager", "manager@conmart.test");
  settings.setSetting("alert_email_warehouse", "warehouse@conmart.test");
  settings.setSetting("alert_email_dispatcher", "dispatch@conmart.test");
  settings.setSetting("alert_email_rider", "riderdesk@conmart.test");
  return { db, engine, rules, mailer, settings, handleV1 };
})();

function isoMinutesAgo(minutes: number, now = Date.now()): string {
  return new Date(now - minutes * 60_000).toISOString();
}

function insertOrder(
  sqlite: ReturnType<typeof import("../src/lib/db/index").getSqlite>,
  input: {
    number: string;
    status: string;
    createdAt: string;
    confirmedAt?: string;
    packingAt?: string;
    packedAt?: string;
    riderId?: number | null;
    offeredAt?: string;
    handedOverAt?: string;
    etaMinutes?: number;
    isTest?: number;
    deliveryStatus?: string;
  },
) {
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(city.id) as { id: number };
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, is_test, created_at, updated_at, eta_minutes, delivery_rider_id, offered_at, handed_over_at, delivery_status)
         VALUES (?, ?, 'Site', '919800011122', ?, ?, 'Site 1', '226001', ?, 'cod', 'pending', 40000, 40000, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.number,
        `tok-${input.number}`,
        city.id,
        store.id,
        input.status,
        input.isTest ?? 0,
        input.createdAt,
        input.createdAt,
        input.etaMinutes ?? 60,
        input.riderId ?? null,
        input.offeredAt ?? null,
        input.handedOverAt ?? null,
        input.deliveryStatus ?? "",
      ).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, name, sku, qty, unit_paise, gst_rate_bps, weight_grams) VALUES (?, 'UltraTech Cement', 'CEM-50', 2, 40000, 1800, 50000)").run(id);
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'placed', '', 'buyer', ?)").run(id, input.createdAt);
  if (input.confirmedAt) sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'confirmed', '', 'desk', ?)").run(id, input.confirmedAt);
  if (input.packingAt) sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'packing', '', 'ops', ?)").run(id, input.packingAt);
  if (input.packedAt) sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'packed', '', 'ops', ?)").run(id, input.packedAt);
  return id;
}

function openKinds(sqlite: ReturnType<typeof import("../src/lib/db/index").getSqlite>, orderId: number): string[] {
  return (sqlite.prepare(`SELECT kind FROM ops_exceptions WHERE order_id = ? AND status = 'open' AND kind LIKE 'sla_%' ORDER BY kind`).all(orderId) as { kind: string }[]).map(
    (row) => row.kind,
  );
}

test("each SLA rule triggers at its threshold", async () => {
  const { db, engine } = await ready;
  const sqlite = db.getSqlite();
  const now = new Date("2026-12-25T12:00:00.000Z");
  const placed = insertOrder(sqlite, { number: "CMSLA1", status: "placed", createdAt: isoMinutesAgo(5, now.getTime()) });
  const confirmed = insertOrder(sqlite, {
    number: "CMSLA2",
    status: "confirmed",
    createdAt: isoMinutesAgo(20, now.getTime()),
    confirmedAt: isoMinutesAgo(10, now.getTime()),
  });
  const packing = insertOrder(sqlite, {
    number: "CMSLA3",
    status: "packing",
    createdAt: isoMinutesAgo(40, now.getTime()),
    confirmedAt: isoMinutesAgo(30, now.getTime()),
    packingAt: isoMinutesAgo(15, now.getTime()),
  });
  const packed = insertOrder(sqlite, {
    number: "CMSLA4",
    status: "packed",
    createdAt: isoMinutesAgo(40, now.getTime()),
    confirmedAt: isoMinutesAgo(30, now.getTime()),
    packedAt: isoMinutesAgo(5, now.getTime()),
  });
  const riderId = Number(
    sqlite
      .prepare(
        `INSERT INTO riders (name, phone, pin_hash, city_id, vehicle_type, max_load_kg, online, active, demo, created_at, is_test)
         VALUES ('SLA Rider', '9000011122', 'pin', (SELECT id FROM cities WHERE slug = 'lucknow'), 'bike', 30, 1, 1, 0, ?, 0)`,
      )
      .run(now.toISOString()).lastInsertRowid,
  );
  const pickup = insertOrder(sqlite, {
    number: "CMSLA5",
    status: "packed",
    createdAt: isoMinutesAgo(40, now.getTime()),
    confirmedAt: isoMinutesAgo(30, now.getTime()),
    packedAt: isoMinutesAgo(12, now.getTime()),
    riderId,
    offeredAt: isoMinutesAgo(10, now.getTime()),
  });
  const dispatch = insertOrder(sqlite, {
    number: "CMSLA6",
    status: "packed",
    createdAt: isoMinutesAgo(50, now.getTime()),
    confirmedAt: isoMinutesAgo(50, now.getTime()),
    packedAt: isoMinutesAgo(20, now.getTime()),
    riderId,
    offeredAt: isoMinutesAgo(2, now.getTime()),
    handedOverAt: undefined,
    etaMinutes: 60,
  });
  sqlite.prepare("UPDATE orders SET handed_over_at = NULL WHERE id = ?").run(dispatch);
  const late = insertOrder(sqlite, {
    number: "CMSLA7",
    status: "out_for_delivery",
    createdAt: isoMinutesAgo(80, now.getTime()),
    confirmedAt: isoMinutesAgo(70, now.getTime()),
    packedAt: isoMinutesAgo(60, now.getTime()),
    riderId,
    offeredAt: isoMinutesAgo(55, now.getTime()),
    handedOverAt: isoMinutesAgo(50, now.getTime()),
    deliveryStatus: "OUT_FOR_DELIVERY",
    etaMinutes: 60,
  });

  const tick = await engine.runSlaTick({ now, holder: "test-rules" });
  assert.equal(tick.ran, true);
  assert.deepEqual(openKinds(sqlite, placed), ["sla_not_accepted"]);
  assert.deepEqual(openKinds(sqlite, confirmed), ["sla_pack_not_started"]);
  assert.deepEqual(openKinds(sqlite, packing), ["sla_packing_slow"]);
  assert.equal(openKinds(sqlite, packed).includes("sla_rider_not_assigned"), true);
  assert.equal(openKinds(sqlite, pickup).includes("sla_pickup_slow"), true);
  assert.equal(openKinds(sqlite, dispatch).includes("sla_not_dispatched"), true);
  assert.deepEqual(openKinds(sqlite, late), ["sla_late"]);
});

test("repeat interval is respected and ack pauses repeats", async () => {
  const { db, engine } = await ready;
  const sqlite = db.getSqlite();
  const t0 = new Date("2026-12-25T13:00:00.000Z");
  const orderId = insertOrder(sqlite, { number: "CMSLA8", status: "placed", createdAt: isoMinutesAgo(6, t0.getTime()) });
  const first = await engine.runSlaTick({ now: t0, holder: "test-repeat" });
  assert.equal(first.notified >= 1, true);
  const row = sqlite.prepare(`SELECT notify_count as n, last_notified_at as at FROM ops_exceptions WHERE order_id = ? AND kind = 'sla_not_accepted'`).get(orderId) as {
    n: number;
    at: string;
  };
  assert.equal(row.n, 1);
  const second = await engine.runSlaTick({ now: new Date(t0.getTime() + 2 * 60_000), holder: "test-repeat" });
  const afterShort = sqlite.prepare(`SELECT notify_count as n FROM ops_exceptions WHERE order_id = ? AND kind = 'sla_not_accepted'`).get(orderId) as { n: number };
  assert.equal(afterShort.n, 1);
  assert.equal(second.ran, true);
  const third = await engine.runSlaTick({ now: new Date(t0.getTime() + 5 * 60_000), holder: "test-repeat" });
  const afterRepeat = sqlite.prepare(`SELECT notify_count as n FROM ops_exceptions WHERE order_id = ? AND kind = 'sla_not_accepted'`).get(orderId) as { n: number };
  assert.equal(afterRepeat.n, 2);
  assert.equal(third.notified >= 1, true);

  const alert = sqlite.prepare(`SELECT id FROM ops_exceptions WHERE order_id = ? AND kind = 'sla_not_accepted'`).get(orderId) as { id: number };
  const staff = sqlite.prepare(`SELECT id FROM staff WHERE email = 'owner@conmart.in'`).get() as { id: number };
  const ack = engine.acknowledgeSlaAlert(alert.id, staff.id, 15);
  assert.equal(ack.ok, true);
  await engine.runSlaTick({ now: new Date(t0.getTime() + 10 * 60_000), holder: "test-repeat" });
  const paused = sqlite.prepare(`SELECT notify_count as n FROM ops_exceptions WHERE id = ?`).get(alert.id) as { n: number };
  assert.equal(paused.n, 2);
  const audit = sqlite.prepare(`SELECT staff_id as staffId, action FROM audit_log WHERE action = 'sla.ack' ORDER BY id DESC LIMIT 1`).get() as {
    staffId: number;
    action: string;
  };
  assert.equal(audit.staffId, staff.id);
});

test("alerts auto-resolve when the order moves past the stage", async () => {
  const { db, engine } = await ready;
  const sqlite = db.getSqlite();
  const t0 = new Date("2026-12-25T14:00:00.000Z");
  const orderId = insertOrder(sqlite, { number: "CMSLA9", status: "placed", createdAt: isoMinutesAgo(8, t0.getTime()) });
  const opened = await engine.runSlaTick({ now: t0, holder: "test-resolve" });
  assert.equal(opened.ran, true);
  assert.equal(opened.skippedLock, false);
  assert.deepEqual(openKinds(sqlite, orderId), ["sla_not_accepted"]);
  sqlite.prepare(`UPDATE orders SET status = 'confirmed', updated_at = ? WHERE id = ?`).run(t0.toISOString(), orderId);
  sqlite.prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'confirmed', '', 'desk', ?)`).run(orderId, t0.toISOString());
  await engine.runSlaTick({ now: new Date(t0.getTime() + 60_000), holder: "test-resolve" });
  assert.equal(openKinds(sqlite, orderId).includes("sla_not_accepted"), false);
});

test("releasing the scheduler lock lets the next worker run immediately", async () => {
  const { engine } = await ready;
  const holderA = "lock-a";
  const holderB = "lock-b";
  assert.equal(engine.acquireSlaLock(holderA), true);
  engine.releaseSlaLock(holderA);
  assert.equal(engine.acquireSlaLock(holderB), true);
  engine.releaseSlaLock(holderB);
});

test("single-runner guard skips a second worker", async () => {
  const { db, engine } = await ready;
  const sqlite = db.getSqlite();
  const now = new Date("2026-12-25T15:00:00.000Z");
  sqlite.prepare(`UPDATE sla_scheduler_lock SET holder = 'other-worker', locked_until = ? WHERE id = 1`).run(new Date(Date.now() + 60_000).toISOString());
  const skipped = await engine.runSlaTick({ now, holder: "this-worker" });
  assert.equal(skipped.skippedLock, true);
  assert.equal(skipped.ran, false);
  sqlite.prepare(`UPDATE sla_scheduler_lock SET holder = '', locked_until = '' WHERE id = 1`).run();
});

test("is_test orders are skipped", async () => {
  const { db, engine } = await ready;
  const sqlite = db.getSqlite();
  const now = new Date("2026-12-25T16:00:00.000Z");
  const orderId = insertOrder(sqlite, { number: "CMSLA10", status: "placed", createdAt: isoMinutesAgo(20, now.getTime()), isTest: 1 });
  await engine.runSlaTick({ now, holder: "test-istest" });
  assert.deepEqual(openKinds(sqlite, orderId), []);
});

test("missing SMTP stays dry-run even if SLA emails are switched on", async () => {
  const { mailer, settings } = await ready;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  delete process.env.ALERT_FROM_EMAIL;
  settings.setSetting("sla_alert_emails_enabled", "true");
  mailer.clearSlaDryRunLog();
  const result = await mailer.sendSlaMail({
    to: ["dispatch@example.com"],
    cc: ["support@example.com"],
    subject: "[Conmart ALERT] dry-run",
    text: "dry-run",
    html: "<p>dry-run</p>",
  });
  assert.equal(result.mode, "dry_run");
  assert.equal(mailer.smtpConfigured(), false);
  settings.setSetting("sla_alert_emails_enabled", "false");
});

test("dry-run without SMTP does not send and digest groups many alerts", async () => {
  const { db, engine, mailer, settings } = await ready;
  const sqlite = db.getSqlite();
  mailer.clearSlaDryRunLog();
  settings.setSetting("sla_alert_emails_enabled", "false");
  settings.setSetting("sla_digest_cap", "2");
  const now = new Date("2026-12-25T17:00:00.000Z");
  insertOrder(sqlite, { number: "CMSLA11", status: "placed", createdAt: isoMinutesAgo(9, now.getTime()) });
  insertOrder(sqlite, { number: "CMSLA12", status: "placed", createdAt: isoMinutesAgo(9, now.getTime()) });
  insertOrder(sqlite, { number: "CMSLA13", status: "placed", createdAt: isoMinutesAgo(9, now.getTime()) });
  const tick = await engine.runSlaTick({ now, holder: "test-digest" });
  assert.equal(tick.mails.length, 1);
  assert.equal(tick.mails[0].mode, "dry_run");
  assert.match(tick.mails[0].subject, /live orders need attention/);
  const log = mailer.slaDryRunLog();
  assert.equal(log.length, 1);
  assert.equal(log[0].cc.includes("support@conmart.test"), true);
  settings.setSetting("sla_digest_cap", "5");
});

test("admin order payload includes slaAlerts and customer tracking does not", async () => {
  const { db, engine, handleV1 } = await ready;
  const sqlite = db.getSqlite();
  const now = new Date();
  const orderId = insertOrder(sqlite, { number: "CMSLA14", status: "placed", createdAt: isoMinutesAgo(12, now.getTime()) });
  await engine.runSlaTick({ now, holder: "test-api" });
  const login = await handleV1(
    new Request("http://127.0.0.1/api/v1/admin/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@conmart.in", password: "test-admin-password" }),
    }),
    ["admin", "auth", "login"],
  );
  const loginJson = (await login.json()) as { ok: boolean; data: { token: string } };
  assert.equal(loginJson.ok, true);
  const detail = await handleV1(
    new Request(`http://127.0.0.1/api/v1/admin/orders/${orderId}`, { headers: { authorization: `Bearer ${loginJson.data.token}` } }),
    ["admin", "orders", String(orderId)],
  );
  const detailJson = (await detail.json()) as { ok: boolean; data: { order: { slaAlerts: { rule: string }[] } } };
  assert.equal(detailJson.ok, true);
  assert.equal(detailJson.data.order.slaAlerts.some((row) => row.rule === "not_accepted"), true);

  const list = await handleV1(
    new Request("http://127.0.0.1/api/v1/admin/sla-alerts", { headers: { authorization: `Bearer ${loginJson.data.token}` } }),
    ["admin", "sla-alerts"],
  );
  const listJson = (await list.json()) as { ok: boolean; data: { alerts: { orderNumber: string }[]; email: string } };
  assert.equal(listJson.ok, true);
  assert.equal(listJson.data.email, "email not configured");
  assert.equal(listJson.data.alerts.some((row) => row.orderNumber === "CMSLA14"), true);

  const token = (sqlite.prepare(`SELECT public_token as token FROM orders WHERE id = ?`).get(orderId) as { token: string }).token;
  const track = await handleV1(new Request(`http://127.0.0.1/api/v1/orders/${orderId}/track?token=${token}`), ["orders", String(orderId), "track"]);
  const trackText = await track.text();
  assert.equal(trackText.includes("slaAlerts"), false);
  assert.equal(trackText.includes("sla_not_accepted"), false);
});

test("journal records additive SLA migration 0030", () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as {
    entries: { tag: string; idx: number }[];
  };
  assert.equal(journal.entries.some((entry) => entry.tag === "0030_sla_alerts"), true);
  assert.equal(journal.entries.some((entry) => entry.tag === "0029_customer_finance_notifications"), true);
  const sql = fs.readFileSync(path.join(process.cwd(), "drizzle/0030_sla_alerts.sql"), "utf8");
  assert.equal(/DROP\s+TABLE/i.test(sql), false);
  assert.equal(/ALTER TABLE `orders`/i.test(sql), false);
});
