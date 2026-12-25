import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-offer-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");

async function boot() {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db/index");
  return { dir, sqlite: getSqlite() };
}

function insertOrder(sqlite: ReturnType<typeof import("../src/lib/db/index").getSqlite>, cityId: number, number: string) {
  const now = new Date().toISOString();
  const inserted = sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, created_at, updated_at)
       VALUES (?, ?, 'Site', '9811111111', ?, '12 Gomti Nagar site road', '226010', 'confirmed', 'cod', 'pending', 20000, 0, 0, 0, 20000, ?, ?)`,
    )
    .run(number, `${number}-token`, cityId, now, now);
  const orderId = Number(inserted.lastInsertRowid);
  sqlite.prepare("INSERT INTO order_items (order_id, name, sku, qty, unit_paise, gst_rate_bps, weight_grams) VALUES (?, 'Door hinge', '', 1, 20000, 1800, 200)").run(orderId);
  return orderId;
}

function onlineRiders(sqlite: ReturnType<typeof import("../src/lib/db/index").getSqlite>) {
  sqlite.prepare("DELETE FROM auto_dispatch_rules").run();
  sqlite.prepare("UPDATE orders SET delivery_rider_id = NULL, delivery_status = '', offer_expires_at = NULL").run();
  sqlite.prepare("UPDATE rider_offers SET outcome = 'reassigned', resolved_at = ? WHERE outcome = 'pending'").run(new Date().toISOString());
  const gomti = sqlite.prepare("SELECT id, lat, lon FROM warehouses WHERE code = 'LKO-GOMTI'").get() as { id: number; lat: number; lon: number };
  const bike = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const rickshaw = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  const loader = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000002'").get() as { id: number };
  sqlite.prepare("UPDATE riders SET online = 1, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(gomti.lat + 0.01, gomti.lon, new Date().toISOString(), rickshaw.id);
  sqlite.prepare("UPDATE riders SET online = 1, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(gomti.lat + 0.2, gomti.lon, new Date().toISOString(), bike.id);
  sqlite.prepare("UPDATE riders SET online = 1, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(gomti.lat + 0.4, gomti.lon, new Date().toISOString(), loader.id);
  sqlite.prepare("UPDATE riders SET online = 0 WHERE id NOT IN (?, ?, ?)").run(rickshaw.id, bike.id, loader.id);
  return { gomti, bike: bike.id, rickshaw: rickshaw.id, loader: loader.id };
}

test("timer starts once, skips overlapping ticks, and stays off in the test runtime by default", async () => {
  await boot();
  const sweep = await import("../src/lib/offer-sweep");
  sweep.stopOfferSweepTimer();
  assert.equal(sweep.startOfferSweepTimer(), false);
  assert.equal(sweep.offerSweepTimerStarted(), false);
  assert.equal(sweep.startOfferSweepTimer({ force: true, intervalMs: 60_000 }), true);
  assert.equal(sweep.startOfferSweepTimer({ force: true, intervalMs: 60_000 }), false);
  assert.equal(sweep.offerSweepTimerStarted(), true);
  sweep.stopOfferSweepTimer();
});

test("offer times out with no traffic and the timer alone moves it to the next rider", async () => {
  const { sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const riders = onlineRiders(sqlite);
  const { offerNextRider } = await import("../src/lib/delivery");
  const sweep = await import("../src/lib/offer-sweep");
  const orderId = insertOrder(sqlite, lucknow.id, "CM-TIMER");
  const first = offerNextRider(orderId, "test");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), orderId);
  sweep.stopOfferSweepTimer();
  assert.equal(sweep.startOfferSweepTimer({ force: true, intervalMs: 200 }), true);
  const deadline = Date.now() + 3000;
  let moved = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as status FROM orders WHERE id = ?").get(orderId) as { riderId: number | null; status: string };
  while (Date.now() < deadline && moved.riderId === first.riderId) {
    await sleep(50);
    moved = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as status FROM orders WHERE id = ?").get(orderId) as { riderId: number | null; status: string };
  }
  sweep.stopOfferSweepTimer();
  assert.equal(moved.status, "ASSIGNED");
  assert.notEqual(moved.riderId, first.riderId);
  assert.ok([riders.bike, riders.rickshaw, riders.loader].includes(moved.riderId || 0));
  const timeout = sqlite.prepare("SELECT outcome FROM rider_offers WHERE order_id = ? AND rider_id = ?").get(orderId, first.riderId) as { outcome: string };
  assert.equal(timeout.outcome, "timeout");
});

test("reject moves the offer to the next rider and skips the rider who rejected", async () => {
  const { sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  onlineRiders(sqlite);
  const { offerNextRider, rejectRiderOffer } = await import("../src/lib/delivery");
  const orderId = insertOrder(sqlite, lucknow.id, "CM-REJECT");
  const first = offerNextRider(orderId, "test");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(rejectRiderOffer(orderId, first.riderId, "rejected").ok, true);
  const after = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as status FROM orders WHERE id = ?").get(orderId) as { riderId: number | null; status: string };
  assert.equal(after.status, "ASSIGNED");
  assert.notEqual(after.riderId, first.riderId);
});

test("no rider left leaves the order unassigned", async () => {
  const { sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const riders = onlineRiders(sqlite);
  sqlite.prepare("UPDATE riders SET online = 0 WHERE id != ?").run(riders.rickshaw);
  const { offerNextRider, rejectRiderOffer } = await import("../src/lib/delivery");
  const orderId = insertOrder(sqlite, lucknow.id, "CM-NONE");
  const first = offerNextRider(orderId, "test");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(rejectRiderOffer(orderId, first.riderId, "rejected").ok, true);
  const after = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as status FROM orders WHERE id = ?").get(orderId) as { riderId: number | null; status: string };
  assert.equal(after.riderId, null);
  assert.equal(after.status, "");
});

test("accept just before expiry wins and is never swept", async () => {
  const { sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  onlineRiders(sqlite);
  const { offerNextRider, transitionDelivery, sweepExpiredOffers } = await import("../src/lib/delivery");
  const orderId = insertOrder(sqlite, lucknow.id, "CM-ACCEPT");
  const first = offerNextRider(orderId, "test");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() + 20_000).toISOString(), orderId);
  assert.equal(transitionDelivery(orderId, first.riderId, "ACCEPTED", { actor: "test" }).ok, true);
  sweepExpiredOffers(new Date(Date.now() + 60_000).toISOString());
  const after = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as status FROM orders WHERE id = ?").get(orderId) as { riderId: number | null; status: string };
  assert.equal(after.status, "ACCEPTED");
  assert.equal(after.riderId, first.riderId);
});

test("accept after expiry fails cleanly", async () => {
  const { sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  onlineRiders(sqlite);
  const { offerNextRider, transitionDelivery } = await import("../src/lib/delivery");
  const orderId = insertOrder(sqlite, lucknow.id, "CM-LATE");
  const first = offerNextRider(orderId, "test");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), orderId);
  const late = transitionDelivery(orderId, first.riderId, "ACCEPTED", { actor: "test" });
  assert.equal(late.ok, false);
  if (late.ok) return;
  assert.match(late.error, /expired|no longer|not assigned|not available/i);
  const after = sqlite.prepare("SELECT delivery_status as status FROM orders WHERE id = ?").get(orderId) as { status: string };
  assert.notEqual(after.status, "ACCEPTED");
});

test("two concurrent sweeps create one next offer", async () => {
  const { dir, sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  onlineRiders(sqlite);
  const { offerNextRider } = await import("../src/lib/delivery");
  const orderId = insertOrder(sqlite, lucknow.id, "CM-RACE");
  const first = offerNextRider(orderId, "test");
  assert.equal(first.ok, true);
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), orderId);

  const goFile = path.join(dir, "sweep-go");
  const startWorker = () => {
    const child = spawn(process.execPath, ["--import", "tsx", path.join(process.cwd(), "tests/sweep-worker.ts"), goFile], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: `file:${path.join(dir, "store.db")}`, ENV: "development" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let err = "";
    let out = "";
    child.stderr.on("data", (chunk) => {
      err += String(chunk);
    });
    child.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    const done = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(err || out || "sweep worker timed out"));
      }, 15_000);
      child.on("exit", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(err || out || `sweep worker exited ${code}`));
      });
    });
    const ready = async () => {
      const started = Date.now();
      while (!out.includes("ready") && Date.now() - started < 10_000) await sleep(20);
      if (!out.includes("ready")) throw new Error(err || "sweep worker did not become ready");
    };
    return { child, ready, done };
  };
  const workers = [startWorker(), startWorker()];
  try {
    await Promise.all(workers.map((item) => item.ready()));
    fs.writeFileSync(goFile, "go");
    await Promise.all(workers.map((item) => item.done));
  } finally {
    for (const item of workers) {
      if (!item.child.killed) item.child.kill();
    }
  }
  const pending = sqlite.prepare("SELECT COUNT(*) as n FROM rider_offers WHERE order_id = ? AND outcome = 'pending'").get(orderId) as { n: number };
  const timeouts = sqlite.prepare("SELECT COUNT(*) as n FROM rider_offers WHERE order_id = ? AND outcome = 'timeout'").get(orderId) as { n: number };
  const after = sqlite.prepare("SELECT delivery_status as status, delivery_rider_id as riderId FROM orders WHERE id = ?").get(orderId) as { status: string; riderId: number | null };
  assert.equal(timeouts.n, 1);
  assert.equal(pending.n, 1);
  assert.equal(after.status, "ASSIGNED");
  assert.ok(after.riderId);
});

test("restart with an already-expired offer is picked up by the boot tick", async () => {
  const { sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  onlineRiders(sqlite);
  const { offerNextRider } = await import("../src/lib/delivery");
  const sweep = await import("../src/lib/offer-sweep");
  const orderId = insertOrder(sqlite, lucknow.id, "CM-RESTART");
  const first = offerNextRider(orderId, "test");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 5000).toISOString(), orderId);
  sweep.stopOfferSweepTimer();
  sweep.startOfferSweepTimer({ force: true, intervalMs: 60_000 });
  const after = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as status FROM orders WHERE id = ?").get(orderId) as { riderId: number | null; status: string };
  sweep.stopOfferSweepTimer();
  assert.equal(after.status, "ASSIGNED");
  assert.notEqual(after.riderId, first.riderId);
});

test("enabled auto-dispatch rule is respected on re-offer for radius, max active, and timeout", async () => {
  const { sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const riders = onlineRiders(sqlite);
  const { saveAutoRule, runAutoDispatch } = await import("../src/lib/phase23-data");
  const { sweepExpiredOffers } = await import("../src/lib/delivery");
  saveAutoRule({
    cityId: lucknow.id,
    storeId: 0,
    enabled: true,
    triggerStatus: "confirmed",
    maxRadiusKm: 8,
    maxActiveOrders: 1,
    matchVehicle: true,
    assignmentMode: "send_request",
    proofPickup: false,
    proofDelivery: false,
    restrictPickup: false,
    requestTimeoutSec: 20,
  });
  sqlite.prepare("UPDATE riders SET last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(riders.gomti.lat + 0.005, riders.gomti.lon, new Date().toISOString(), riders.rickshaw);
  sqlite.prepare("UPDATE riders SET last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(riders.gomti.lat + 0.03, riders.gomti.lon, new Date().toISOString(), riders.bike);
  sqlite.prepare("UPDATE riders SET last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(riders.gomti.lat + 1.5, riders.gomti.lon, new Date().toISOString(), riders.loader);
  const busyOrder = insertOrder(sqlite, lucknow.id, "CM-BUSY");
  sqlite
    .prepare("UPDATE orders SET delivery_rider_id = ?, delivery_status = 'ACCEPTED', assignment_mode = 'manual' WHERE id = ?")
    .run(riders.bike, busyOrder);

  const orderId = insertOrder(sqlite, lucknow.id, "CM-RULE");
  const first = runAutoDispatch(orderId, "test");
  assert.equal(first.ok, true, first.detail);
  const offered = sqlite.prepare("SELECT delivery_rider_id as riderId, offer_expires_at as expires FROM orders WHERE id = ?").get(orderId) as { riderId: number; expires: string };
  assert.equal(offered.riderId, riders.rickshaw);
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), orderId);
  sweepExpiredOffers();
  const after = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as status, offer_expires_at as expires, assignment_mode as mode FROM orders WHERE id = ?").get(orderId) as {
    riderId: number | null;
    status: string;
    expires: string | null;
    mode: string;
  };
  assert.equal(after.status, "");
  assert.equal(after.riderId, null);

  sqlite.prepare("UPDATE orders SET delivery_rider_id = NULL, delivery_status = '' WHERE id = ?").run(busyOrder);
  const retryId = insertOrder(sqlite, lucknow.id, "CM-RULE2");
  const retryFirst = runAutoDispatch(retryId, "test");
  assert.equal(retryFirst.ok, true, retryFirst.detail);
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), retryId);
  const before = Date.now();
  sweepExpiredOffers();
  const next = sqlite.prepare("SELECT delivery_rider_id as riderId, offer_expires_at as expires, assignment_mode as mode FROM orders WHERE id = ?").get(retryId) as {
    riderId: number | null;
    expires: string | null;
    mode: string;
  };
  assert.equal(next.riderId, riders.bike);
  assert.equal(next.mode, "auto");
  assert.ok(next.expires);
  const wait = Date.parse(next.expires || "") - before;
  assert.ok(wait > 15_000 && wait < 30_000, `expected ~20s timeout, got ${wait}`);
});

test("disabled auto-dispatch rule keeps nearest-rider re-offer behaviour", async () => {
  const { sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const riders = onlineRiders(sqlite);
  const { saveAutoRule } = await import("../src/lib/phase23-data");
  const { offerNextRider, sweepExpiredOffers } = await import("../src/lib/delivery");
  saveAutoRule({
    cityId: lucknow.id,
    storeId: 0,
    enabled: false,
    triggerStatus: "confirmed",
    maxRadiusKm: 0.001,
    maxActiveOrders: 1,
    matchVehicle: true,
    assignmentMode: "send_request",
    proofPickup: false,
    proofDelivery: false,
    restrictPickup: false,
    requestTimeoutSec: 20,
  });
  const orderId = insertOrder(sqlite, lucknow.id, "CM-OFF");
  const first = offerNextRider(orderId, "confirm");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  const before = Date.now();
  sqlite.prepare("UPDATE orders SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), orderId);
  sweepExpiredOffers();
  const after = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as status, offer_expires_at as expires FROM orders WHERE id = ?").get(orderId) as {
    riderId: number | null;
    status: string;
    expires: string | null;
  };
  assert.equal(after.status, "ASSIGNED");
  assert.notEqual(after.riderId, first.riderId);
  assert.ok(after.riderId === riders.bike || after.riderId === riders.loader);
  const wait = Date.parse(after.expires || "") - before;
  assert.ok(wait > 35_000 && wait < 55_000, `disabled rule should keep the 45s offer, got ${wait}`);
});

test("expired task offers are reset by the same sweep tick", async () => {
  const { sqlite } = await boot();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const riders = onlineRiders(sqlite);
  const { createDeliveryTask, assignTask } = await import("../src/lib/phase23-data");
  const sweep = await import("../src/lib/offer-sweep");
  const created = createDeliveryTask({
    cityId: lucknow.id,
    storeId: null,
    warehouseId: null,
    pickupAddress: "Godown pickup road",
    pickupContact: "Desk",
    pickupPhone: "9811111111",
    dropAddress: "Site drop road",
    dropContact: "Site",
    dropPhone: "9822222222",
    items: "cement",
    qty: 1,
    valuePaise: 10000,
    instructions: "",
    loadKg: 10,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(assignTask(created.id, riders.rickshaw, "send_request").ok, true);
  sqlite.prepare("UPDATE delivery_tasks SET offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), created.id);
  sweep.runOfferSweepTick();
  const task = sqlite.prepare("SELECT status, rider_id as riderId FROM delivery_tasks WHERE id = ?").get(created.id) as { status: string; riderId: number | null };
  assert.equal(task.status, "created");
  assert.equal(task.riderId, null);
});
