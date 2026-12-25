import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-batch4-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.SANDBOX_ORDERS = "true";
process.env.TEST_PHONE_NUMBERS = "9810000501";
process.env.TEST_OTP_CODE = "424242";

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  return { sqlite: db.getSqlite(), db: db.getDb(), schema };
})();

function fare(base: number, included: number, perKm: number, km: number) {
  return Math.floor(base + Math.max(0, km - included) * perKm + 0.5);
}

test("fare is base plus extra km, then 20 percent margin, for every mapped vehicle", async () => {
  await ready;
  const fee = await import("../src/lib/delivery-fee");
  const cases: { vehicle: "bike" | "e_rickshaw" | "loader" | "tempo" | "tractor"; km: number }[] = [
    { vehicle: "bike", km: 5 },
    { vehicle: "e_rickshaw", km: 4 },
    { vehicle: "loader", km: 3 },
    { vehicle: "tempo", km: 6 },
    { vehicle: "tractor", km: 8 },
  ];
  for (const row of cases) {
    const rate = fee.DEFAULT_VEHICLE_RATES[row.vehicle];
    const vehicleFare = fee.vehicleFarePaise(rate, row.km);
    assert.equal(vehicleFare, fare(rate.basePaise, rate.includedKm, rate.perKmPaise, row.km));
    const customer = fee.customerFeePaise({ farePaise: vehicleFare, marginBps: 2000 });
    assert.equal(customer, Math.floor(vehicleFare * 1.2 + 0.5));
  }
  assert.equal(fee.FARE_VEHICLE_LABELS.bike, "Bike");
  assert.equal(fee.FARE_VEHICLE_LABELS.e_rickshaw, "E-loader");
  assert.equal(fee.FARE_VEHICLE_LABELS.loader, "3-wheeler");
  assert.equal(fee.FARE_VEHICLE_LABELS.tempo, "Tata Ace (dala)");
  assert.equal(fee.FARE_VEHICLE_LABELS.tractor, "Pickup");
});

test("three-stop split sums to the trip fare and each stop stays at or below its checkout maximum", async () => {
  await ready;
  const { splitTripFares } = await import("../src/lib/delivery-fee");
  const split = splitTripFares({
    tripFarePaise: 12000,
    legs: [
      { orderId: 1, legKm: 2, maxPaise: 9000 },
      { orderId: 2, legKm: 3, maxPaise: 9000 },
      { orderId: 3, legKm: 5, maxPaise: 9000 },
    ],
  });
  assert.equal(split.reduce((sum, row) => sum + row.sharePaise, 0), 12000);
  for (const row of split) assert.ok(row.finalPaise <= 9000);
  const capped = splitTripFares({
    tripFarePaise: 30000,
    legs: [
      { orderId: 1, legKm: 1, maxPaise: 5000 },
      { orderId: 2, legKm: 1, maxPaise: 5000 },
      { orderId: 3, legKm: 1, maxPaise: 5000 },
    ],
  });
  for (const row of capped) assert.ok(row.finalPaise <= 5000);
});

test("engine off keeps the flat city fee, godown empty cannot turn the engine on, and old orders stay unchanged", async () => {
  const ctx = await ready;
  const { prepareCheckout } = await import("../src/lib/checkout");
  const { setDeliveryFeeEngineEnabled, deliveryFeeEngineOn, saveCityFeeSettings } = await import("../src/lib/delivery-fee");
  const city = ctx.sqlite.prepare("SELECT id, delivery_base_paise as base FROM cities WHERE slug = 'lucknow'").get() as { id: number; base: number };
  assert.equal(city.base, 4900);
  const blocked = setDeliveryFeeEngineEnabled(true, city.id);
  assert.equal(blocked.ok, false);
  assert.equal(deliveryFeeEngineOn(city.id), false);
  const variant = ctx.sqlite
    .prepare(
      `SELECT v.id as id, v.price_paise as price FROM variants v JOIN products p ON p.id = v.product_id
       JOIN inventory i ON i.variant_id = v.id
       WHERE p.enabled = 1 AND p.listing != 'custom' AND i.qty >= 10 AND v.price_paise >= 20000
       ORDER BY v.price_paise DESC LIMIT 1`,
    )
    .get() as { id: number; price: number };
  ctx.db.insert(ctx.schema.carts).values({ id: "cart-flat", updatedAt: new Date().toISOString() }).run();
  ctx.db.insert(ctx.schema.cartItems).values({ cartId: "cart-flat", variantId: variant.id, qty: Math.max(2, Math.ceil(50000 / variant.price)) }).run();
  const prepared = prepareCheckout({ cartId: "cart-flat", pinRaw: "226010", couponCode: "" });
  assert.equal(prepared.ok, true, prepared.ok ? "" : prepared.error);
  if (!prepared.ok) return;
  assert.equal(prepared.quote.deliveryPaise, 4900);
  assert.equal(prepared.deliveryFee.engineEnabled, false);
  const now = new Date().toISOString();
  const inserted = ctx.sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, created_at, updated_at)
       VALUES ('CM-OLD', 'old-tok', ?, '12 Site Road', '226010', 'delivered', 'cod', 'paid', 10000, 0, 4900, 0, 14900, ?, ?)`,
    )
    .run(city.id, now, now);
  saveCityFeeSettings({ cityId: city.id, godownLat: "26.85", godownLon: "80.95" });
  const on = setDeliveryFeeEngineEnabled(true, city.id);
  assert.equal(on.ok, true);
  const old = ctx.sqlite.prepare("SELECT delivery_paise as delivery, total_paise as total FROM orders WHERE id = ?").get(Number(inserted.lastInsertRowid)) as { delivery: number; total: number };
  assert.equal(old.delivery, 4900);
  assert.equal(old.total, 14900);
  setDeliveryFeeEngineEnabled(false, city.id);
});

test("bike is chosen for one 50 kg bag, oversize is refused only when the engine is on, and batched COD due drops", async () => {
  const ctx = await ready;
  const fee = await import("../src/lib/delivery-fee");
  const { vehicleForLoadKg } = await import("../src/lib/fleet");
  const { recordCodCollection } = await import("../src/lib/cod-collection");
  assert.equal(vehicleForLoadKg(50, null, 1), "bike");
  const city = ctx.sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  fee.saveCityFeeSettings({ cityId: city.id, godownLat: "26.85", godownLon: "80.95" });
  const chosen = fee.chooseVehicleForLoad(50, city.id, 1);
  assert.equal(chosen.vehicle, "bike");
  const cement = ctx.sqlite.prepare("SELECT id FROM products WHERE name LIKE '%ement%' AND listing != 'custom' LIMIT 1").get() as { id: number } | undefined;
  const productId = cement?.id || Number(ctx.db.insert(ctx.schema.products).values({ slug: `bag-${Date.now()}`, name: "OPC Cement", sku: "BAG50", weightGrams: 50000, enabled: true }).run().lastInsertRowid);
  let variant = ctx.sqlite.prepare("SELECT id FROM variants WHERE product_id = ? LIMIT 1").get(productId) as { id: number } | undefined;
  if (!variant) {
    const variantId = Number(ctx.db.insert(ctx.schema.variants).values({ productId, sku: "BAG50", name: "50kg", pricePaise: 38000, enabled: true }).run().lastInsertRowid);
    variant = { id: variantId };
  }
  const store = ctx.sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 LIMIT 1").get(city.id) as { id: number };
  ctx.sqlite.prepare("INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 400, 1) ON CONFLICT(variant_id, store_id) DO UPDATE SET qty = 400, in_stock = 1").run(variant.id, store.id);
  const { prepareCheckout } = await import("../src/lib/checkout");
  ctx.db.insert(ctx.schema.carts).values({ id: "cart-over", updatedAt: new Date().toISOString() }).run();
  ctx.db.insert(ctx.schema.cartItems).values({ cartId: "cart-over", variantId: variant.id, qty: 200 }).run();
  const off = prepareCheckout({ cartId: "cart-over", pinRaw: "226010", couponCode: "" });
  assert.equal(off.ok, true);
  fee.setDeliveryFeeEngineEnabled(true, city.id);
  const refused = prepareCheckout({ cartId: "cart-over", pinRaw: "226010", couponCode: "" });
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.code, "LOAD_NOT_SERVICEABLE");

  const now = new Date().toISOString();
  const mk = (number: string, lat: number, lon: number, quoted: number) => {
    const row = ctx.sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, drop_lat, drop_lon, load_grams, vehicle_class, delivery_fee_quoted_paise, delivery_fee_final_paise, delivery_fee_adjustment_paise, created_at, updated_at)
         VALUES (?, ?, ?, ?, '12 Site Road', '226010', 'packed', 'cod', 'pending', 20000, 0, ?, 0, ?, ?, ?, 50000, 'bike', ?, ?, 0, ?, ?)`,
      )
      .run(number, `${number}-tok`, city.id, store.id, quoted, 20000 + quoted, lat, lon, quoted, quoted, now, now);
    const orderId = Number(row.lastInsertRowid);
    ctx.sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, gst_rate_bps, weight_grams) VALUES (?, ?, 'OPC Cement', 'BAG', 1, 20000, 1800, 50000)").run(orderId, variant.id);
    return orderId;
  };
  const quoted = 8400;
  const a = mk("CM-T1", 26.86, 80.96, quoted);
  const b = mk("CM-T2", 26.87, 80.97, quoted);
  const c = mk("CM-T3", 26.88, 80.98, quoted);
  const created = fee.createTrip({ cityId: city.id, orderIds: [a, b, c], actor: "test" });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const before = ctx.sqlite.prepare("SELECT total_paise as total FROM orders WHERE id = ?").get(a) as { total: number };
  const done = await fee.finalizeTrip(created.tripId, "test");
  assert.equal(done.ok, true);
  const after = ctx.sqlite.prepare("SELECT total_paise as total, delivery_fee_final_paise as finalFee, delivery_fee_adjustment_paise as adj, delivery_paise as delivery FROM orders WHERE id = ?").get(a) as {
    total: number;
    finalFee: number;
    adj: number;
    delivery: number;
  };
  assert.ok(after.adj >= 0);
  assert.equal(after.total, before.total - after.adj);
  assert.equal(after.delivery, after.finalFee);
  assert.ok(after.finalFee <= quoted);
  recordCodCollection({ orderId: a, riderId: 1, collectedPaise: after.total, expectedPaise: after.total, actor: "rider" });
  const collected = ctx.sqlite.prepare("SELECT total_paise as total FROM orders WHERE id = ?").get(a) as { total: number };
  assert.equal(collected.total, after.total);

  const paid = mk("CM-T4", 26.861, 80.961, quoted);
  const paid2 = mk("CM-T5", 26.871, 80.971, quoted);
  ctx.sqlite.prepare("UPDATE orders SET payment_status = 'collected', cod_collected_paise = total_paise WHERE id = ?").run(paid);
  const trip2 = fee.createTrip({ cityId: city.id, orderIds: [paid, paid2], actor: "test" });
  assert.equal(trip2.ok, true);
  if (!trip2.ok) return;
  const collectedBefore = ctx.sqlite.prepare("SELECT total_paise as total, cod_collected_paise as collected FROM orders WHERE id = ?").get(paid) as { total: number; collected: number };
  await fee.finalizeTrip(trip2.tripId, "test");
  const refund = ctx.sqlite.prepare("SELECT amount_paise as amount FROM order_refunds WHERE order_id = ?").get(paid) as { amount: number } | undefined;
  const paidAfter = ctx.sqlite.prepare("SELECT total_paise as total FROM orders WHERE id = ?").get(paid) as { total: number };
  if (collectedBefore.collected > paidAfter.total) {
    assert.ok(refund);
    assert.equal(refund?.amount, collectedBefore.collected - paidAfter.total);
  }
  fee.setDeliveryFeeEngineEnabled(false, city.id);
});

test("Ask Conmart AI describes the live fee and never states a phone number", async () => {
  await ready;
  const { answerChatQuestion, chatSystemPrompt } = await import("../src/lib/chat-search");
  const { setDeliveryFeeEngineEnabled, saveCityFeeSettings } = await import("../src/lib/delivery-fee");
  const { getSqlite } = await import("../src/lib/db/index");
  setDeliveryFeeEngineEnabled(false);
  const off = answerChatQuestion("what is the delivery charge", { citySlug: "lucknow", lang: "en" });
  assert.match(off.reply, /flat delivery fee of ₹49/i);
  assert.equal(/\d{10}/.test(off.reply), false);
  const city = getSqlite().prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  saveCityFeeSettings({ cityId: city.id, godownLat: "26.85", godownLon: "80.95" });
  setDeliveryFeeEngineEnabled(true, city.id);
  const prompt = chatSystemPrompt("lucknow");
  assert.match(prompt, /distance and the vehicle/i);
  assert.match(prompt, /maximum/i);
  const on = answerChatQuestion("how much is the delivery fee", { citySlug: "lucknow", lang: "en" });
  assert.match(on.reply, /maximum/i);
  assert.match(on.reply, /nearby orders/i);
  assert.equal(/\d{10}/.test(on.reply + prompt), false);
  setDeliveryFeeEngineEnabled(false, city.id);
});
