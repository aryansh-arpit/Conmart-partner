import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-hooter-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "hooter-test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
delete process.env.PUSH_ENABLED;
delete process.env.ACCEPT_ORDERS;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const alerts = await import("../src/lib/order-alerts");
  const hooter = await import("../src/lib/hooter-state");
  const session = await import("../src/lib/ops/session");
  const passwords = await import("../src/lib/passwords");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { issueAdminToken } = await import("../src/lib/admin-api-auth");
  const delivery = await import("../src/lib/delivery");
  return { db, alerts, hooter, session, passwords, handleV1, issueAdminToken, delivery };
})();

function wavStats(file: string) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.toString("ascii", 0, 4), "RIFF");
  assert.equal(buf.readUInt16LE(22), 1, "mono");
  assert.equal(buf.readUInt16LE(34), 16, "16-bit");
  const rate = buf.readUInt32LE(24);
  const dataSize = buf.readUInt32LE(40);
  const samples = dataSize / 2;
  let peak = 0;
  let sumSq = 0;
  let zc = 0;
  let prev = 0;
  for (let i = 0; i < samples; i += 1) {
    const v = buf.readInt16LE(44 + i * 2) / 32767;
    peak = Math.max(peak, Math.abs(v));
    sumSq += v * v;
    if (i > 0 && ((prev >= 0 && v < 0) || (prev < 0 && v >= 0))) zc += 1;
    prev = v;
  }
  const first = buf.readInt16LE(44);
  const last = buf.readInt16LE(44 + dataSize - 2);
  return {
    bytes: buf.length,
    seconds: samples / rate,
    peak,
    rms: Math.sqrt(sumSq / samples),
    zcr: zc / samples,
    seam: Math.abs(first - last),
  };
}

test("generated hooters are original loopable PCM and the rider file is louder and sharper", () => {
  const warehouse = wavStats(path.join(process.cwd(), "public/sounds/hooter_order.wav"));
  const rider = wavStats(path.join(process.cwd(), "public/sounds/hooter_rider.wav"));
  assert.ok(warehouse.bytes < 300_000 && rider.bytes < 300_000);
  assert.ok(warehouse.seconds > 1.5 && warehouse.seconds < 30);
  assert.ok(rider.seconds > 1.5 && rider.seconds < 30);
  assert.ok(warehouse.seam <= 2);
  assert.ok(rider.seam <= 2);
  assert.ok(rider.peak > 0.9);
  assert.ok(rider.rms > warehouse.rms);
  assert.ok(rider.zcr > warehouse.zcr * 1.15);
});

test("recent waiting orders ring on open, older ones stay silent, one tab holds the lock", async () => {
  const { hooter } = await ready;
  const now = Date.parse("2026-12-22T12:00:00.000Z");
  const first = hooter.applyAlertPoll(
    hooter.emptyHooterMemory(),
    [
      { id: 4, active: true, createdAt: "2026-12-22T11:20:00.000Z" },
      { id: 5, active: true, createdAt: "2026-12-22T11:55:00.000Z" },
    ],
    { now },
  );
  assert.equal(first.play, true);
  assert.deepEqual(first.ringIds, [5]);
  assert.deepEqual(first.bannerIds, [4, 5]);
  const next = hooter.applyAlertPoll(
    first.memory,
    [
      { id: 4, active: true, createdAt: "2026-12-22T11:20:00.000Z" },
      { id: 5, active: true, createdAt: "2026-12-22T11:55:00.000Z" },
      { id: 9, active: true, createdAt: "2026-12-22T11:59:00.000Z" },
    ],
    { now },
  );
  assert.equal(next.play, true);
  assert.deepEqual(next.freshIds, [9]);
  const silenced = hooter.silenceAlerts(next.memory, [5, 9]);
  const again = hooter.applyAlertPoll(
    silenced,
    [
      { id: 5, active: true, createdAt: "2026-12-22T11:55:00.000Z" },
      { id: 9, active: true, createdAt: "2026-12-22T11:59:00.000Z" },
    ],
    { now },
  );
  assert.equal(again.play, false);
  const riderOpen = hooter.applyAlertPoll(
    hooter.emptyHooterMemory(),
    [{ id: 12, active: true, createdAt: "2026-12-22T10:00:00.000Z" }],
    { now, rider: true },
  );
  assert.equal(riderOpen.play, true);
  const tick = 1_000;
  const a = hooter.claimSoundTab(null, "tab-a", tick);
  assert.equal(a.leader, true);
  const b = hooter.claimSoundTab(a.lock, "tab-b", tick + 10);
  assert.equal(b.leader, false);
  const later = hooter.claimSoundTab(a.lock, "tab-b", tick + 5000);
  assert.equal(later.leader, true);
  assert.equal(hooter.nextPollDelay(0, 4000), 4000);
  assert.ok(hooter.nextPollDelay(3, 4000) > 4000);
});

test("staff alerts stay inside city and warehouse scope and hide phone and address", async () => {
  const { db, alerts, passwords, handleV1, issueAdminToken, session } = await ready;
  const sqlite = db.getSqlite();
  const stamp = db.nowIso();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const kanpur = sqlite.prepare("SELECT id FROM cities WHERE slug = 'kanpur'").get() as { id: number };
  const lkoStore = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const knpStoreId = Number(
    sqlite.prepare("INSERT INTO stores (city_id, name, slug, enabled) VALUES (?, 'Kanpur Dark', 'knp-hooter', 1)").run(kanpur.id).lastInsertRowid,
  );
  const lkoWh = Number(
    sqlite
      .prepare("INSERT INTO ops_warehouses (city_id, code, name, address, active, store_id, stock_sync) VALUES (?, 'LKO-HOOT', 'LKO', '', 1, ?, 0)")
      .run(lucknow.id, lkoStore.id).lastInsertRowid,
  );
  sqlite
    .prepare("INSERT INTO ops_warehouses (city_id, code, name, address, active, store_id, stock_sync) VALUES (?, 'KNP-HOOT', 'KNP', '', 1, ?, 0)")
    .run(kanpur.id, knpStoreId);
  const variant = sqlite.prepare("SELECT id FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };

  function insertOrder(number: string, cityId: number, storeId: number, testOrder = 0) {
    const id = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, is_test, created_at, updated_at)
           VALUES (?, ?, 'Asha', '919811100000', ?, ?, 'Site 12, Secret Road', '226001', 'placed', 'cod', 'pending', 10000, 10000, ?, ?, ?)`,
        )
        .run(number, `tok-${number}`, cityId, storeId, testOrder, stamp, stamp).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise) VALUES (?, ?, 'Cement', 'CEM', 3, 10000)").run(id, variant.id);
    return id;
  }

  const oldId = insertOrder("CM-OLD-LKO", lucknow.id, lkoStore.id);
  const boot = alerts.listStaffAlerts(alerts.staffAlertScopeForStore(lkoStore.id, true), null);
  assert.equal(boot.bootstrap, true);
  assert.ok(boot.alerts.some((row) => row.id === oldId && row.active && row.orderNumber === "CM-OLD-LKO"));
  assert.equal(JSON.stringify(boot).includes("919811100000"), false);
  assert.equal(JSON.stringify(boot).includes("Secret Road"), false);
  assert.ok(boot.serverTime);
  assert.ok(boot.cursor.sinceId >= oldId);

  const knpId = insertOrder("CM-NEW-KNP", kanpur.id, knpStoreId);
  const lkoNew = insertOrder("CM-NEW-LKO", lucknow.id, lkoStore.id, 1);
  const scoped = alerts.listStaffAlerts(alerts.staffAlertScopeForStore(lkoStore.id, true), boot.cursor);
  assert.equal(scoped.alerts.some((row) => row.id === knpId), false);
  const fresh = scoped.alerts.find((row) => row.id === lkoNew);
  assert.ok(fresh);
  assert.equal(fresh?.isTest, true);
  assert.equal(fresh?.city, "Lucknow");
  assert.equal(fresh?.itemCount, 3);
  assert.equal(fresh?.active, true);

  const opsScope = alerts.staffAlertScopeForWarehouse(lkoWh);
  const opsBoot = alerts.listStaffAlerts(opsScope, null);
  assert.equal(opsBoot.alerts.some((row) => row.orderNumber === "CM-NEW-KNP"), false);
  assert.ok(opsBoot.alerts.some((row) => row.id === lkoNew));

  sqlite.prepare("UPDATE orders SET status = 'confirmed', updated_at = ? WHERE id = ?").run(db.nowIso(), lkoNew);
  const afterAccept = alerts.listStaffAlerts(alerts.staffAlertScopeForStore(lkoStore.id, true), scoped.cursor);
  const handled = afterAccept.alerts.find((row) => row.id === lkoNew);
  assert.equal(handled?.active, true);
  assert.equal(handled?.kind, "unassigned");

  const managerId = Number(
    sqlite
      .prepare(
        `INSERT INTO staff (name, email, phone, password_hash, role, store_id, active, commission_paise, created_at)
         VALUES ('LKO Lead', 'lko-hooter@conmart.test', '919800011100', ?, 'store_manager', ?, 1, 0, ?)`,
      )
      .run(passwords.hashPassword("store-pass-1"), lkoStore.id, stamp).lastInsertRowid,
  );
  const token = issueAdminToken(managerId);
  const unauth = await handleV1(new Request("http://127.0.0.1/api/v1/admin/alerts"), ["admin", "alerts"]);
  assert.equal(unauth.status, 401);
  const mobile = await handleV1(
    new Request("http://127.0.0.1/api/v1/admin/alerts?sinceId=0", { headers: { authorization: `Bearer ${token}` } }),
    ["admin", "alerts"],
  );
  assert.equal(mobile.status, 200);
  assert.match(mobile.headers.get("cache-control") || "", /no-store/);
  const body = (await mobile.json()) as { ok: boolean; data: { alerts: { orderNumber: string; city: string }[]; serverTime: string; cursor: { sinceId: number } } };
  assert.equal(body.ok, true);
  assert.ok(body.data.serverTime);
  assert.equal(body.data.alerts.some((row) => row.orderNumber === "CM-NEW-KNP"), false);
  assert.equal(JSON.stringify(body).includes("919811100000"), false);

  const staffId = Number(
    sqlite
      .prepare(
        `INSERT INTO ops_staff (code, name, role, pin_hash, active, failed_attempts, created_at) VALUES ('HT01', 'Hooter', 'picker', ?, 1, 0, ?)`,
      )
      .run(passwords.hashPassword("1111"), stamp).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO ops_staff_warehouses (staff_id, warehouse_id) VALUES (?, ?)").run(staffId, lkoWh);
  const opsToken = session.issueOpsSession(staffId, lkoWh, 50_000);
  const peeked = session.peekOpsSession(opsToken, 51_000);
  assert.equal(peeked?.warehouseId, lkoWh);
  const seen = sqlite.prepare("SELECT last_seen_at as seen FROM ops_sessions WHERE id = ?").get(opsToken) as { seen: string };
  assert.equal(seen.seen, new Date(50_000).toISOString());
  session.loadOpsSession(opsToken, 52_000);
  const touched = sqlite.prepare("SELECT last_seen_at as seen FROM ops_sessions WHERE id = ?").get(opsToken) as { seen: string };
  assert.equal(touched.seen, new Date(52_000).toISOString());
});

test("rider hooter stops on accept, expiry and reassignment", async () => {
  const { db, alerts, delivery } = await ready;
  const sqlite = db.getSqlite();
  const stamp = db.nowIso();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const other = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  sqlite.prepare("UPDATE riders SET online = 1, active = 1 WHERE id IN (?, ?)").run(rider.id, other.id);
  const variant = sqlite.prepare("SELECT id FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };

  function place(number: string) {
    const id = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
           VALUES (?, ?, 'Asha', '919811100000', ?, ?, 'Site', '226001', 'confirmed', 'cod', 'pending', 10000, 10000, ?, ?)`,
        )
        .run(number, `tok-${number}`, lucknow.id, store.id, stamp, stamp).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, weight_grams) VALUES (?, ?, 'Tape', 'TAPE', 1, 10000, 400)").run(id, variant.id);
    return id;
  }

  const boot = alerts.listRiderAlerts(rider.id, null);
  assert.equal(boot.bootstrap, true);
  assert.equal(boot.alerts.filter((row) => row.active).length, 0);

  const acceptId = place("CM-RIDER-ACC");
  assert.equal(delivery.assignRider(acceptId, rider.id, "test", "auto").ok, true);
  const assigned = alerts.listRiderAlerts(rider.id, boot.cursor);
  const live = assigned.alerts.find((row) => row.id === acceptId);
  assert.equal(live?.active, true);
  assert.equal(JSON.stringify(assigned).includes("919811100000"), false);
  assert.equal(delivery.transitionDelivery(acceptId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  const accepted = alerts.listRiderAlerts(rider.id, assigned.cursor);
  assert.equal(accepted.alerts.find((row) => row.id === acceptId)?.active, false);

  const expireId = place("CM-RIDER-EXP");
  assert.equal(delivery.assignRider(expireId, rider.id, "test", "auto", { offerMs: 1 }).ok, true);
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), expireId);
  delivery.sweepExpiredOffers();
  const expired = alerts.listRiderAlerts(rider.id, assigned.cursor);
  assert.equal(expired.alerts.find((row) => row.id === expireId)?.active ?? false, false);

  const moveId = place("CM-RIDER-MOV");
  assert.equal(delivery.assignRider(moveId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.assignRider(moveId, other.id, "test", "manual").ok, true);
  const moved = alerts.listRiderAlerts(rider.id, assigned.cursor);
  assert.equal(moved.alerts.find((row) => row.id === moveId)?.active ?? false, false);
  const otherLive = alerts.listRiderAlerts(other.id, null);
  assert.equal(otherLive.alerts.find((row) => row.id === moveId)?.active, true);
});

test("GET /api/v1/rider/alerts accepts the rider bearer token and matches the cookie payload", async () => {
  const { db, handleV1 } = await ready;
  const sqlite = db.getSqlite();
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const expires = new Date(Date.now() + 86400000).toISOString();
  sqlite.prepare("INSERT INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-alert-bearer', ?, ?, ?)").run(rider.id, expires, db.nowIso());
  const denied = await handleV1(new Request("http://127.0.0.1/api/v1/rider/alerts"), ["rider", "alerts"]);
  assert.equal(denied.status, 401);
  const response = await handleV1(
    new Request("http://127.0.0.1/api/v1/rider/alerts", { headers: { authorization: "Bearer rider-alert-bearer" } }),
    ["rider", "alerts"],
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") || "", /no-store/);
  const body = (await response.json()) as { ok: boolean; data: { serverTime: string; cursor: { sinceId: number }; bootstrap: boolean; alerts: unknown[] } };
  assert.equal(body.ok, true);
  assert.equal(body.data.bootstrap, true);
  assert.ok(body.data.serverTime);
  assert.equal(typeof body.data.cursor.sinceId, "number");
  assert.equal(JSON.stringify(body).includes("919811100000"), false);
});

test("alert polls use indexes instead of scanning the orders table", async () => {
  const { db, alerts } = await ready;
  const sqlite = db.getSqlite();
  const stamp = db.nowIso();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const insert = sqlite.prepare(
    `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
     VALUES (?, ?, 'Asha', '919811100000', ?, ?, 'Site', '226001', 'delivered', 'cod', 'pending', 10000, 10000, ?, ?)`,
  );
  const fill = sqlite.transaction(() => {
    for (let i = 0; i < 250; i += 1) insert.run(`CM-SCAN-${i}`, `scan-${i}`, lucknow.id, store.id, stamp, stamp);
  });
  fill();
  sqlite.exec("ANALYZE");
  const scope = alerts.staffAlertScopeForStore(store.id, true);
  const plans = [
    alerts.staffAlertQuerySql(scope, "active"),
    alerts.staffAlertQuerySql(scope, "fresh"),
    alerts.riderAlertQuerySql("assigned"),
  ].map((sql) => {
    const bound = sql.replaceAll("@store", String(store.id)).replaceAll("@sinceId", "0").replaceAll("?", "1");
    return (sqlite.prepare(`EXPLAIN QUERY PLAN ${bound}`).all() as { detail: string }[]).map((row) => row.detail).join(" | ");
  });
  for (const plan of plans) {
    console.log(plan);
    assert.equal(/SCAN (TABLE )?orders\b/i.test(plan) && !/USING INDEX/i.test(plan), false, plan);
    assert.match(plan, /USING INDEX|USING INTEGER PRIMARY KEY/i);
  }
  assert.match(plans[0], /orders_store_status_id|orders_status/);
  assert.match(plans[2], /orders_rider_delivery/);
});

test("order list refreshes when the active alert set changes, including the first order", async () => {
  const { hooter } = await ready;
  assert.equal(hooter.shouldRefreshActiveAlerts(null, ""), false);
  assert.equal(hooter.shouldRefreshActiveAlerts(null, "7"), true);
  assert.equal(hooter.shouldRefreshActiveAlerts("", "7"), true);
  assert.equal(hooter.shouldRefreshActiveAlerts("7", "7"), false);
  assert.equal(hooter.shouldRefreshActiveAlerts("7", ""), true);
  assert.equal(hooter.shouldRefreshActiveAlerts("4,9", hooter.activeAlertKey([9, 4])), false);
  assert.equal(hooter.shouldRefreshActiveAlerts("4", hooter.activeAlertKey([4, 9])), true);
});

test("cancelled rider jobs stop ringing, refuse steps, and stay off the next offer", async () => {
  const { db, alerts, delivery, handleV1 } = await ready;
  const phase = await import("../src/lib/admin-phase1");
  const sqlite = db.getSqlite();
  const stamp = db.nowIso();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const other = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  sqlite.prepare("UPDATE riders SET online = 1, active = 1 WHERE id IN (?, ?)").run(rider.id, other.id);
  const variant = sqlite.prepare("SELECT id FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };

  function place(number: string) {
    const id = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
           VALUES (?, ?, 'Asha', '919811100000', ?, ?, 'Site', '226001', 'confirmed', 'cod', 'pending', 10000, 10000, ?, ?)`,
        )
        .run(number, `tok-${number}`, lucknow.id, store.id, stamp, stamp).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, weight_grams) VALUES (?, ?, 'Tape', 'TAPE', 1, 10000, 400)").run(id, variant.id);
    return id;
  }

  const boot = alerts.listRiderAlerts(rider.id, null);

  const manualId = place("CM-CAN-MAN");
  assert.equal(delivery.assignRider(manualId, rider.id, "test", "manual").ok, true);
  const ringing = alerts.listRiderAlerts(rider.id, boot.cursor);
  assert.equal(ringing.alerts.find((row) => row.id === manualId)?.active, true);
  const cancelledManual = phase.cancelOrderRecord(manualId, "owner@conmart.in", "Customer changed the site");
  assert.equal(cancelledManual.ok, true);
  const afterManual = alerts.listRiderAlerts(rider.id, ringing.cursor);
  const stopped = afterManual.alerts.find((row) => row.id === manualId);
  assert.equal(stopped?.active, false);
  const cursorSql = alerts.riderAlertQuerySql("changed");
  assert.match(cursorSql, /updated_at >=/);
  const changedRows = sqlite.prepare(cursorSql).all(rider.id, ringing.cursor.sinceId, ringing.cursor.since) as { id: number; orderStatus: string }[];
  assert.equal(changedRows.some((row) => row.id === manualId && row.orderStatus === "cancelled"), true);
  const acceptCancelled = delivery.transitionDelivery(manualId, rider.id, "ACCEPTED", { actor: "test" });
  assert.equal(acceptCancelled.ok, false);
  if (!acceptCancelled.ok) assert.equal(acceptCancelled.error, "This order was cancelled.");
  assert.equal(delivery.listRiderJobs(rider.id).some((job) => job.id === manualId), false);
  assert.equal(delivery.riderJob(rider.id, manualId), null);
  assert.equal((sqlite.prepare("SELECT outcome FROM rider_offers WHERE order_id = ? AND outcome = 'pending'").get(manualId) as { outcome: string } | undefined), undefined);

  const expires = new Date(Date.now() + 86400000).toISOString();
  sqlite.prepare("INSERT INTO rider_sessions (id, rider_id, expires_at, created_at) VALUES ('rider-alert-cancel', ?, ?, ?)").run(rider.id, expires, db.nowIso());
  const bearer = await handleV1(
    new Request(`http://127.0.0.1/api/v1/rider/alerts?sinceId=${ringing.cursor.sinceId}&since=${encodeURIComponent(ringing.cursor.since)}`, {
      headers: { authorization: "Bearer rider-alert-cancel" },
    }),
    ["rider", "alerts"],
  );
  const bearerBody = (await bearer.json()) as { data: { alerts: { id: number; active: boolean }[] } };
  assert.equal(bearerBody.data.alerts.find((row) => row.id === manualId)?.active, false);

  const autoId = place("CM-CAN-AUTO");
  assert.equal(delivery.assignRider(autoId, rider.id, "test", "auto").ok, true);
  const autoLive = alerts.listRiderAlerts(rider.id, afterManual.cursor);
  assert.equal(autoLive.alerts.find((row) => row.id === autoId)?.active, true);
  assert.equal(phase.cancelOrderRecord(autoId, "owner@conmart.in", "Site closed").ok, true);
  const afterAuto = alerts.listRiderAlerts(rider.id, autoLive.cursor);
  assert.equal(afterAuto.alerts.find((row) => row.id === autoId)?.active, false);
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), autoId);
  delivery.sweepExpiredOffers();
  const autoRow = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as deliveryStatus, status FROM orders WHERE id = ?").get(autoId) as {
    riderId: number | null;
    deliveryStatus: string;
    status: string;
  };
  assert.equal(autoRow.status, "cancelled");
  assert.equal(autoRow.riderId, rider.id);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM rider_offers WHERE order_id = ? AND rider_id = ?").get(autoId, other.id) as { n: number }).n, 0);
  assert.equal(alerts.listRiderAlerts(other.id, null).alerts.some((row) => row.id === autoId && row.active), false);

  const laterId = place("CM-CAN-STEP");
  assert.equal(delivery.assignRider(laterId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(laterId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(phase.cancelOrderRecord(laterId, "owner@conmart.in", "Hold the goods").ok, true);
  for (const step of ["AT_WAREHOUSE", "PICKED_UP", "OUT_FOR_DELIVERY", "FAILED"] as const) {
    const refused = delivery.transitionDelivery(laterId, rider.id, step, { actor: "test", reason: "Customer unavailable" });
    assert.equal(refused.ok, false);
    if (!refused.ok) assert.equal(refused.error, "This order was cancelled.");
  }
  const kept = delivery.listRiderJobs(rider.id).find((job) => job.id === laterId);
  assert.equal(kept?.cancelled, true);
  assert.equal(kept?.deliveryStatus, "CANCELLED");
  assert.equal(delivery.riderJob(rider.id, laterId)?.cancelled, true);

  const pickedId = place("CM-CAN-PICK");
  assert.equal(delivery.assignRider(pickedId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(pickedId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(pickedId, rider.id, "AT_WAREHOUSE", { actor: "test" }).ok, true);
  const { handoverForPickup } = await import("./handover-helper");
  await handoverForPickup(pickedId, rider.id);
  assert.equal(delivery.transitionDelivery(pickedId, rider.id, "PICKED_UP", { actor: "test" }).ok, true);
  assert.equal(phase.cancelOrderRecord(pickedId, "owner@conmart.in", "Customer refused").ok, true);
  const picked = delivery.listRiderJobs(rider.id).find((job) => job.id === pickedId);
  assert.equal(picked?.cancelled, true);
  assert.equal(picked?.deliveryStatus, "CANCELLED");
  const drop = delivery.transitionDelivery(pickedId, rider.id, "OUT_FOR_DELIVERY", { actor: "test" });
  assert.equal(drop.ok, false);
  if (!drop.ok) assert.equal(drop.error, "This order was cancelled.");

  const podId = place("CM-CAN-POD");
  assert.equal(delivery.assignRider(podId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(podId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(podId, rider.id, "AT_WAREHOUSE", { actor: "test" }).ok, true);
  await handoverForPickup(podId, rider.id);
  assert.equal(delivery.transitionDelivery(podId, rider.id, "PICKED_UP", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(podId, rider.id, "OUT_FOR_DELIVERY", { actor: "test" }).ok, true);
  const { revealPodOtp } = await import("../src/lib/pod-security");
  const otp = revealPodOtp(podId);
  assert.equal(phase.cancelOrderRecord(podId, "owner@conmart.in", "Stop the drop").ok, true);
  const pod = await delivery.completePod({
    orderId: podId,
    riderId: rider.id,
    otp,
    recipient: "Ramesh",
    note: "",
    photo: { bytes: Buffer.from("photo"), contentType: "image/jpeg", filename: "pod.jpg" },
    actor: "test",
  });
  assert.equal(pod.ok, false);
  if (!pod.ok) assert.equal(pod.error, "This order was cancelled.");
});

test("rendered rider jobs show the cancelled text after accept and cancel", async () => {
  const { db, delivery } = await ready;
  const phase = await import("../src/lib/admin-phase1");
  const { RiderAssignedJobs } = await import("../src/components/rider-jobs");
  const { HOOTER_TEXT } = await import("../src/lib/hooter-text");
  const sqlite = db.getSqlite();
  const stamp = db.nowIso();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const variant = sqlite.prepare("SELECT id FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };
  const page = fs.readFileSync(path.join(process.cwd(), "src/app/rider/page.tsx"), "utf8");
  assert.equal(page.includes('from "@/components/order-hooter"'), true);
  assert.equal(page.includes("HOOTER_TEXT"), false);
  assert.match(page, /RiderAssignedJobs/);
  const orderId = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
         VALUES ('CM-CAN-SHOW', 'tok-can-show', 'Asha', '919811100000', ?, ?, 'Site', '226001', 'confirmed', 'cod', 'pending', 10000, 10000, ?, ?)`,
      )
      .run(lucknow.id, store.id, stamp, stamp).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, weight_grams) VALUES (?, ?, 'Tape', 'TAPE', 1, 10000, 400)").run(orderId, variant.id);
  assert.equal(delivery.assignRider(orderId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(phase.cancelOrderRecord(orderId, "owner@conmart.in", "Customer changed the site").ok, true);
  const jobs = delivery.listRiderJobs(rider.id).filter((job) => job.id === orderId);
  const html = renderToStaticMarkup(createElement(RiderAssignedJobs, { jobs }));
  assert.match(html, /CM-CAN-SHOW/);
  assert.match(html, new RegExp(HOOTER_TEXT.cancelled));
  assert.equal(html.includes(">Accept<"), false);
  assert.equal(html.includes("At warehouse"), false);
  assert.equal(html.includes("Mark failed"), false);
  assert.equal(HOOTER_TEXT.cancelled, "Order cancel ho gaya");
});

test("a rider whose orders were cancelled gets the next offer, a live job still blocks", async () => {
  const { db, delivery } = await ready;
  const phase = await import("../src/lib/admin-phase1");
  const dispatch = await import("../src/lib/phase23-data");
  const sqlite = db.getSqlite();
  const stamp = db.nowIso();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const other = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  const loader = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000002'").get() as { id: number };
  const variant = sqlite.prepare("SELECT id FROM variants WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };
  const warehouse = sqlite.prepare("SELECT lat, lon FROM warehouses WHERE code = 'LKO-GOMTI'").get() as { lat: number; lon: number };

  function place(number: string) {
    const id = Number(
      sqlite
        .prepare(
          `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
           VALUES (?, ?, 'Asha', '919811100000', ?, ?, 'Site', '226001', 'confirmed', 'cod', 'pending', 10000, 10000, ?, ?)`,
        )
        .run(number, `tok-${number}`, lucknow.id, store.id, stamp, stamp).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, weight_grams) VALUES (?, ?, 'Tape', 'TAPE', 1, 10000, 400)").run(id, variant.id);
    return id;
  }

  function onlyRiderOnline() {
    sqlite.prepare("DELETE FROM auto_dispatch_rules").run();
    sqlite.prepare("UPDATE orders SET delivery_rider_id = NULL, delivery_status = '', offer_expires_at = NULL").run();
    sqlite.prepare("UPDATE rider_offers SET outcome = 'reassigned', resolved_at = ? WHERE outcome = 'pending'").run(stamp);
    sqlite.prepare("UPDATE riders SET online = 0").run();
    sqlite.prepare("UPDATE riders SET online = 1, active = 1, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(warehouse.lat, warehouse.lon, new Date().toISOString(), rider.id);
  }

  function enableRule() {
    dispatch.saveAutoRule({
      cityId: lucknow.id,
      storeId: 0,
      enabled: true,
      triggerStatus: "confirmed",
      maxRadiusKm: 50,
      maxActiveOrders: 1,
      matchVehicle: true,
      assignmentMode: "direct_assign",
      proofPickup: false,
      proofDelivery: false,
      restrictPickup: false,
      requestTimeoutSec: 45,
    });
  }

  onlyRiderOnline();
  const cancelledId = place("CM-FREE-CAN");
  assert.equal(delivery.assignRider(cancelledId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(cancelledId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(phase.cancelOrderRecord(cancelledId, "owner@conmart.in", "Free the rider").ok, true);
  assert.equal(delivery.listRiderJobs(rider.id).some((job) => job.id === cancelledId && job.cancelled), true);

  const openId = place("CM-FREE-NEXT");
  const next = delivery.autoAssignRider(openId, "test");
  assert.equal(next.ok, true, "error" in next ? next.error : "");
  if (next.ok) assert.equal(next.riderId, rider.id);

  onlyRiderOnline();
  const cancelledRuleId = place("CM-RULE-CAN");
  assert.equal(delivery.assignRider(cancelledRuleId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(cancelledRuleId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(phase.cancelOrderRecord(cancelledRuleId, "owner@conmart.in", "Free the rider").ok, true);
  enableRule();
  const ruleOpenId = place("CM-RULE-NEXT");
  const ruled = dispatch.runAutoDispatch(ruleOpenId, "test");
  assert.equal(ruled.ok, true, ruled.detail);
  const ruledRow = sqlite.prepare("SELECT delivery_rider_id as riderId FROM orders WHERE id = ?").get(ruleOpenId) as { riderId: number | null };
  assert.equal(ruledRow.riderId, rider.id);

  sqlite.prepare("DELETE FROM auto_dispatch_rules").run();
  sqlite.prepare("UPDATE orders SET delivery_rider_id = NULL, delivery_status = '', offer_expires_at = NULL WHERE id IN (?, ?)").run(openId, ruleOpenId);
  sqlite.prepare("UPDATE riders SET online = 1, active = 1, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id IN (?, ?)").run(warehouse.lat, warehouse.lon, new Date().toISOString(), rider.id, other.id);
  sqlite.prepare("UPDATE riders SET online = 0 WHERE id = ?").run(loader.id);
  const liveId = place("CM-BUSY-LIVE");
  assert.equal(delivery.assignRider(liveId, rider.id, "test", "manual").ok, true);
  assert.equal(delivery.transitionDelivery(liveId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  const busyOpen = place("CM-BUSY-NEXT");
  const busyOffer = delivery.autoAssignRider(busyOpen, "test");
  assert.equal(busyOffer.ok, true, "error" in busyOffer ? busyOffer.error : "");
  if (busyOffer.ok) assert.equal(busyOffer.riderId, other.id);
});
