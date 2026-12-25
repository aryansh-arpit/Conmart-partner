import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-batch5-"));
const dbFile = path.join(dir, "store.db");
process.env.DATABASE_URL = `file:${dbFile}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.SANDBOX_ORDERS = "true";
process.env.TEST_PHONE_NUMBERS = "9810000601";
process.env.TEST_OTP_CODE = "424242";

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  return { sqlite: db.getSqlite() };
})();

test("first visit defaults, denied GPS copy, and unserved Lucknow PIN is not blocked", async () => {
  const { sqlite } = await ready;
  const { lookupPin } = await import("../src/lib/read");
  const { getSetting } = await import("../src/lib/settings");
  const { DELIVERY_ACROSS_LUCKNOW, hoursEnforced, cutoffText } = await import("../src/lib/store-ops-settings");
  assert.equal(getSetting("served_pin_enforcement"), "all_lucknow");
  assert.equal(hoursEnforced(), false);
  assert.equal(cutoffText(), "");
  assert.equal(DELIVERY_ACROSS_LUCKNOW, "Delivery across Lucknow, anywhere");
  const sheet = fs.readFileSync(path.join(process.cwd(), "src/components/location-sheet.tsx"), "utf8");
  assert.match(sheet, /Location access was denied/);
  assert.match(sheet, /deliveryAcrossCopy/);
  const unserved = lookupPin("226099");
  assert.equal(unserved.status, "ok");
  const listed = sqlite.prepare("SELECT code FROM pincodes WHERE code = '226099'").get();
  assert.equal(listed, undefined);
  assert.equal(lookupPin("110001").status, "unknown");
});

test("placeholder image, srcset, and group price ignore out-of-stock members", async () => {
  const { sqlite } = await ready;
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const cheap = sqlite.prepare(`INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing) VALUES ('batch5-cheap', 'B5-CHEAP', 'Batch5 Cheap', '', '', 'Test', '', 1, 0, 1800, 0, 'batch5 cheap', '1111', 'priced')`).run();
  const dear = sqlite.prepare(`INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing) VALUES ('batch5-dear', 'B5-DEAR', 'Batch5 Dear', '', '', 'Test', '', 1, 0, 1800, 0, 'batch5 dear', '1111', 'priced')`).run();
  const cheapId = Number(cheap.lastInsertRowid);
  const dearId = Number(dear.lastInsertRowid);
  const cheapVar = Number(sqlite.prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, 'B5-CHEAP', 'Standard', 'Test', '', '', 1000, 1)`).run(cheapId).lastInsertRowid);
  const dearVar = Number(sqlite.prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, 'B5-DEAR', 'Standard', 'Test', '', '', 5000, 1)`).run(dearId).lastInsertRowid);
  sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 0, 1)`).run(cheapVar, store.id);
  sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 4, 1)`).run(dearVar, store.id);
  const groupId = Number(sqlite.prepare(`INSERT INTO product_groups (slug, name, brand, axes) VALUES ('batch5-group', 'Batch5 Group', 'Test', '[]')`).run().lastInsertRowid);
  sqlite.prepare(`INSERT INTO product_group_members (group_id, product_id, options, sort_order) VALUES (?, ?, '{}', 0)`).run(groupId, cheapId);
  sqlite.prepare(`INSERT INTO product_group_members (group_id, product_id, options, sort_order) VALUES (?, ?, '{}', 1)`).run(groupId, dearId);
  const { collapseGroupedListings } = await import("../src/lib/product-groups");
  const collapsed = collapseGroupedListings([
    { id: cheapId, slug: "batch5-cheap", name: "Batch5 Cheap", brand: "Test", pricePaise: 1000, comparePaise: null, image: null, qty: 0, variantId: cheapVar, groupId, groupName: "Batch5 Group" },
    { id: dearId, slug: "batch5-dear", name: "Batch5 Dear", brand: "Test", pricePaise: 5000, comparePaise: null, image: null, qty: 4, variantId: dearVar, groupId, groupName: "Batch5 Group" },
  ] as never);
  assert.equal(collapsed[0]?.pricePaise, 5000);
  const { imageContract, imageSrcSet } = await import("../src/lib/image-renditions");
  const missing = imageContract(null);
  assert.equal(missing.imagePlaceholder, true);
  assert.ok(missing.imageRenditions["160"]);
  assert.ok(missing.imageRenditions["320"]);
  assert.ok(missing.imageRenditions["640"]);
  assert.ok(missing.imageRenditions["960"]);
  assert.match(imageSrcSet(null), /160w/);
  const card = fs.readFileSync(path.join(process.cwd(), "src/components/product-card.tsx"), "utf8");
  assert.match(card, /srcSet=/);
  assert.match(card, /PLACEHOLDER_PATH/);
  const gallery = fs.readFileSync(path.join(process.cwd(), "src/components/product-gallery.tsx"), "utf8");
  assert.match(gallery, /srcSet=/);
  const { handleV1 } = await import("../src/lib/v1/router");
  const catalog = await handleV1(new Request("http://127.0.0.1/api/v1/catalog?city=lucknow&limit=1"), ["catalog"]);
  const body = (await catalog.json()) as { data: { products: { imagePlaceholder: boolean; imageRenditions: Record<string, string> }[] } };
  assert.equal(typeof body.data.products[0]?.imagePlaceholder, "boolean");
  assert.ok(body.data.products[0]?.imageRenditions["960"]);
});

test("invoice view does not allocate a number and new orders snapshot sku hsn gst discount", async () => {
  const { sqlite } = await ready;
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const product = sqlite.prepare(`INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing) VALUES ('batch5-inv', 'B5-INV', 'Batch5 Invoice Cement', '', '', 'Test', 'bag', 1, 0, 2800, 0, 'batch5 invoice cement', '2523', 'priced')`).run();
  const productId = Number(product.lastInsertRowid);
  const variantId = Number(sqlite.prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, 'B5-INV', 'Standard', 'Test', '', '', 50000, 1)`).run(productId).lastInsertRowid);
  sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 5, 1)`).run(variantId, store.id);
  const { createApiOrder } = await import("../src/lib/api-orders");
  const placed = await createApiOrder({
    name: "Invoice Buyer",
    phone: "9876502601",
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    lines: [{ variantId, qty: 1 }],
  });
  assert.equal(placed.ok, true, placed.ok ? "" : placed.error);
  if (!placed.ok) return;
  const line = sqlite.prepare("SELECT sku, hsn, gst_rate_bps as gst, discount_paise as discount FROM order_items WHERE order_id = ?").get(placed.orderId) as { sku: string; hsn: string; gst: number; discount: number };
  assert.equal(line.sku, "B5-INV");
  assert.equal(line.hsn, "2523");
  assert.equal(line.gst, 2800);
  const before = sqlite.prepare("SELECT invoice_number as n FROM orders WHERE id = ?").get(placed.orderId) as { n: string | null };
  const seqBefore = sqlite.prepare("SELECT value FROM settings WHERE key = 'invoice_seq'").get() as { value: string } | undefined;
  const { loadInvoice } = await import("../src/lib/admin-phase1");
  const viewed = loadInvoice(placed.orderId);
  assert.ok(viewed);
  const after = sqlite.prepare("SELECT invoice_number as n FROM orders WHERE id = ?").get(placed.orderId) as { n: string | null };
  const seqAfter = sqlite.prepare("SELECT value FROM settings WHERE key = 'invoice_seq'").get() as { value: string } | undefined;
  assert.equal(after.n, before.n);
  assert.equal(seqAfter?.value, seqBefore?.value);
  assert.match(viewed?.gstPendingMessage || "", /GST invoice will be available once billing details are finalised/);
  const notes = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'credit_notes'").get();
  assert.ok(notes);
});

test("reports write nothing", async () => {
  const { sqlite } = await ready;
  const before = sqlite.prepare("SELECT COUNT(*) as n FROM orders").get() as { n: number };
  const settingsBefore = sqlite.prepare("SELECT COUNT(*) as n FROM settings").get() as { n: number };
  const { financeReport, dailyReconciliation } = await import("../src/lib/finance-reports");
  const report = financeReport({ from: "2026-01-01", to: "2026-12-31" });
  dailyReconciliation("2026-12-25");
  assert.equal(typeof report.orderedGmvPaise, "number");
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM orders").get() as { n: number }).n, before.n);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM settings").get() as { n: number }).n, settingsBefore.n);
});

test("purchase event fires once per accepted order", async () => {
  await ready;
  const { sqlite } = await ready;
  const order = sqlite.prepare("SELECT id FROM orders ORDER BY id DESC LIMIT 1").get() as { id: number };
  const { claimPurchaseEvent } = await import("../src/lib/purchase-event");
  sqlite.prepare("UPDATE orders SET purchase_event_at = NULL WHERE id = ?").run(order.id);
  assert.equal(claimPurchaseEvent(order.id), true);
  assert.equal(claimPurchaseEvent(order.id), false);
});

test("notification outbox dedupes and retries with a fake sender", async () => {
  await ready;
  const { enqueueNotification, processNotificationOutbox } = await import("../src/lib/notification-outbox");
  const first = enqueueNotification({ eventKey: "test:dedupe:email", channel: "email", destination: "a@example.com", body: "hello" });
  const second = enqueueNotification({ eventKey: "test:dedupe:email", channel: "email", destination: "a@example.com", body: "hello" });
  assert.equal(first.inserted, true);
  assert.equal(second.inserted, false);
  let calls = 0;
  const failed = await processNotificationOutbox(async () => {
    calls += 1;
    return { ok: false, error: "fake fail" };
  });
  assert.ok(failed.retried >= 1);
  const { getSqlite } = await import("../src/lib/db/index");
  getSqlite().prepare("UPDATE notification_outbox SET next_attempt_at = ? WHERE event_key = ?").run(new Date(0).toISOString(), "test:dedupe:email");
  const ok = await processNotificationOutbox(async () => {
    calls += 1;
    return { ok: true };
  });
  assert.ok(ok.sent >= 1);
  assert.ok(calls >= 2);
  const sms = enqueueNotification({ eventKey: "test:sms", channel: "sms", body: "no sms" });
  assert.equal(sms.inserted, true);
  const skipped = await processNotificationOutbox(async () => ({ ok: true }));
  assert.ok(skipped.skipped >= 1);
});

test("payout duplicate is rejected and support case is created without a phone", async () => {
  const { sqlite } = await ready;
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  sqlite.prepare("INSERT INTO riders (name, phone, pin_hash, city_id, vehicle_type, max_load_kg, online, active, base_rate_paise, created_at) VALUES ('Ledger Rider', '9000000601', 'x', ?, 'bike', 30, 1, 1, 4000, ?)").run(city.id, new Date().toISOString());
  const riderId = (sqlite.prepare("SELECT id FROM riders WHERE phone = '9000000601'").get() as { id: number }).id;
  sqlite.prepare("INSERT INTO orders (number, public_token, city_id, delivery_rider_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, created_at, updated_at) VALUES ('CM-LEDGER', 'tok-ledger', ?, ?, '12 Site Road', '226010', 'delivered', 'cod', 'paid', 50000, 0, 0, 0, 50000, ?, ?)").run(city.id, riderId, new Date().toISOString(), new Date().toISOString());
  const { recordRiderPayout, riderLedger } = await import("../src/lib/rider-ledger");
  const ledger = riderLedger(riderId);
  assert.ok(ledger.totals.duePaise >= 1000);
  const first = recordRiderPayout({ riderId, amountPaise: 1000, actor: "test", idempotencyKey: "pay-1" });
  assert.equal(first.ok, true);
  const dup = recordRiderPayout({ riderId, amountPaise: 1000, actor: "test", idempotencyKey: "pay-1" });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.code, "PAYOUT_DUPLICATE");
  const order = sqlite.prepare("SELECT id, public_token as token FROM orders WHERE number = 'CM-LEDGER'").get() as { id: number; token: string };
  const { handleV1 } = await import("../src/lib/v1/router");
  const created = await handleV1(
    new Request(`http://127.0.0.1/api/v1/orders/${order.id}/support?token=${order.token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "The bag arrived torn.", token: order.token }),
    }),
    ["orders", String(order.id), "support"],
  );
  const json = (await created.json()) as { ok: boolean; data?: { case: { channel: string; messages: { body: string }[] } }; error?: { messages?: { en: string } } };
  assert.equal(created.status, 201, JSON.stringify(json));
  assert.equal(json.data?.case.channel, "email");
  assert.equal(/\d{10}/.test(JSON.stringify(json)), false);
});

test("Ask Conmart AI uses live photo, help, delivery, and GST invoice copy and never states a phone number", async () => {
  await ready;
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const photo = answerChatQuestion("some products have no photo", { citySlug: "lucknow", lang: "en" });
  assert.match(photo.reply, /Some products may not have a photo yet; the details and price are correct/);
  const help = answerChatQuestion("I need help with an order", { citySlug: "lucknow", lang: "en" });
  assert.match(help.reply, /For help with an order, open the order and tap Need help/);
  const delivery = answerChatQuestion("do you deliver anywhere in Lucknow", { citySlug: "lucknow", lang: "en" });
  assert.match(delivery.reply, /Delivery across Lucknow, anywhere/);
  const invoice = answerChatQuestion("where is my GST invoice", { citySlug: "lucknow", lang: "en" });
  assert.match(invoice.reply, /GST invoice will be available once billing details are finalised/);
  assert.equal(/\d{10}/.test(photo.reply + help.reply + delivery.reply + invoice.reply), false);
});

function runWorker(env: NodeJS.ProcessEnv): Promise<{ ok: boolean; error: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "tests/last-unit-worker.ts"], {
      cwd: process.cwd(),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      err += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(err || out || `worker exit ${code}`));
      else resolve(JSON.parse(out) as { ok: boolean; error: string });
    });
  });
}

test("two simultaneous orders for the last unit: only one succeeds on a DB copy", async () => {
  const { sqlite } = await ready;
  sqlite.pragma("wal_checkpoint(TRUNCATE)");
  const copy = path.join(dir, "race.db");
  for (const file of [copy, `${copy}-wal`, `${copy}-shm`]) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  fs.copyFileSync(dbFile, copy);
  const copyDb = (await import("better-sqlite3")).default(copy);
  const lucknow = copyDb.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = copyDb.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const product = copyDb.prepare(`INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing) VALUES ('batch5-last', 'B5-LAST', 'Batch5 Last Unit', '', '', 'Test', '', 1, 0, 1800, 0, 'batch5 last unit', '', 'priced')`).run();
  const variantId = Number(copyDb.prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, 'B5-LAST', 'Standard', 'Test', '', '', 50000, 1)`).run(Number(product.lastInsertRowid)).lastInsertRowid);
  copyDb.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 1, 1)`).run(variantId, store.id);
  copyDb.prepare("UPDATE settings SET value = 'true' WHERE key = 'accept_orders'").run();
  copyDb.pragma("busy_timeout = 15000");
  const { seedPincodeCentres } = await import("../src/lib/drop-point");
  seedPincodeCentres(copyDb);
  copyDb.pragma("wal_checkpoint(TRUNCATE)");
  copyDb.close();
  const goFile = path.join(dir, "race.go");
  const readyA = path.join(dir, "race-a.ready");
  const readyB = path.join(dir, "race-b.ready");
  for (const file of [goFile, readyA, readyB]) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  const envBase = { ...process.env, DATABASE_URL: `file:${copy}`, ENV: "development", ADMIN_PASSWORD: "test-admin-password", SECRET_KEY: "test-secret", VARIANT_ID: String(variantId), GO_FILE: goFile };
  const workerA = runWorker({ ...envBase, PHONE: "9876502611", READY_FILE: readyA });
  const startedA = Date.now();
  while (!fs.existsSync(readyA)) {
    if (Date.now() - startedA > 20000) throw new Error("Worker A did not finish startup seeding.");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const workerB = runWorker({ ...envBase, PHONE: "9876502612", READY_FILE: readyB });
  const startedB = Date.now();
  while (!fs.existsSync(readyB)) {
    if (Date.now() - startedB > 20000) throw new Error("Worker B did not finish startup seeding.");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  fs.writeFileSync(goFile, "1");
  const [a, b] = await Promise.all([workerA, workerB]);
  const wins = [a, b].filter((row) => row.ok).length;
  assert.equal(wins, 1, JSON.stringify({ a, b }));
});
