import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-batch2-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.SANDBOX_ORDERS = "true";
process.env.TEST_PHONE_NUMBERS = "9810000301,9810000302,9810000303";
process.env.TEST_OTP_CODE = "424242";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
process.env.POD_DIR = path.join(dir, "pod");
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  return { sqlite: db.getSqlite(), handleV1 };
})();

async function login(handleV1: typeof import("../src/lib/v1/router").handleV1, phone: string) {
  await handleV1(new Request("http://127.0.0.1/api/v1/auth/otp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone }) }), ["auth", "otp"]);
  const verified = await handleV1(new Request("http://127.0.0.1/api/v1/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone, code: "424242" }) }), ["auth", "verify"]);
  return ((await verified.json()) as { data: { token: string; customer: { id: number } } }).data;
}

function pricedVariant(sqlite: import("better-sqlite3").Database) {
  return sqlite
    .prepare(
      `SELECT v.id as id FROM variants v
       JOIN products p ON p.id = v.product_id
       JOIN inventory i ON i.variant_id = v.id
       WHERE p.enabled = 1 AND p.listing != 'custom' AND i.qty >= 8 AND v.price_paise >= 20000
       LIMIT 1`,
    )
    .get() as { id: number };
}

test("a cart owned by another customer is denied", async () => {
  const { handleV1, sqlite } = await ready;
  const owner = await login(handleV1, "9810000301");
  const stranger = await login(handleV1, "9810000302");
  const variant = pricedVariant(sqlite);
  const added = await handleV1(
    new Request("http://127.0.0.1/api/v1/cart/items", {
      method: "POST",
      headers: { authorization: `Bearer ${owner.token}`, "content-type": "application/json" },
      body: JSON.stringify({ variantId: variant.id, qty: 1 }),
    }),
    ["cart", "items"],
  );
  const cartId = ((await added.json()) as { data: { cartId: string } }).data.cartId;
  const stolen = await handleV1(
    new Request(`http://127.0.0.1/api/v1/cart?cartId=${cartId}`, { headers: { authorization: `Bearer ${stranger.token}` } }),
    ["cart"],
  );
  assert.equal(stolen.status, 404);
  const body = (await stolen.json()) as { error: { code: string; messages: { en: string; hi: string; hinglish: string } } };
  assert.equal(body.error.code, "CART_NOT_FOUND");
  assert.ok(body.error.messages.hi);
  assert.ok(body.error.messages.hinglish);
});

test("a guest API order is allowed by default and denied when api_guest_checkout is false", async () => {
  const { handleV1, sqlite } = await ready;
  const { getSetting, setSetting } = await import("../src/lib/settings");
  const variant = pricedVariant(sqlite);
  assert.equal(getSetting("api_guest_checkout"), "true");
  const guest = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Guest", phone: "9810000303", address: "12 Hazratganj Market Road", pincode: "226010", payment: "cod", lines: [{ variantId: variant.id, qty: 4 }] }),
    }),
    ["orders"],
  );
  assert.equal(guest.status, 201);
  setSetting("api_guest_checkout", "false");
  const denied = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Guest Two", phone: "9810000302", address: "12 Hazratganj Market Road", pincode: "226010", payment: "cod", lines: [{ variantId: variant.id, qty: 4 }] }),
    }),
    ["orders"],
  );
  assert.equal(denied.status, 401);
  const body = (await denied.json()) as { error: { code: string } };
  assert.equal(body.error.code, "LOGIN_REQUIRED");
  setSetting("api_guest_checkout", "true");
});

test("a razorpay order is refused without keys", async () => {
  const { handleV1, sqlite } = await ready;
  const session = await login(handleV1, "9810000301");
  const variant = pricedVariant(sqlite);
  const placed = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Buyer", phone: "9810000301", address: "12 Hazratganj Market Road", pincode: "226010", payment: "razorpay", lines: [{ variantId: variant.id, qty: 2 }] }),
    }),
    ["orders"],
  );
  assert.equal(placed.status, 400);
  const body = (await placed.json()) as { error: { code: string } };
  assert.equal(body.error.code, "PAYMENT_METHOD_UNAVAILABLE");
});

test("a store manager of store B cannot open store A's order", async () => {
  const { sqlite } = await ready;
  const { assertOrderScope } = await import("../src/lib/order-scope");
  const stores = sqlite.prepare("SELECT id FROM stores ORDER BY id LIMIT 2").all() as { id: number }[];
  assert.ok(stores.length >= 1);
  const storeA = stores[0].id;
  const storeB = stores[1]?.id || storeA + 99;
  sqlite.prepare("INSERT INTO orders (number, public_token, city_id, store_id, address_line, pincode, status, payment_method, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, created_at, updated_at) VALUES ('CM-SCOPE', 'scope-tok', 1, ?, '12 Site Road', '226010', 'placed', 'cod', 10000, 0, 4900, 0, 14900, ?, ?)").run(storeA, new Date().toISOString(), new Date().toISOString());
  const order = sqlite.prepare("SELECT id, store_id as storeId FROM orders WHERE number = 'CM-SCOPE'").get() as { id: number; storeId: number };
  assert.equal(assertOrderScope({ storeId: storeB, role: "store_manager" }, order).ok, false);
  assert.equal(assertOrderScope({ storeId: storeA, role: "store_manager" }, order).ok, true);
  assert.equal(assertOrderScope({ storeId: null, role: "owner" }, order).ok, true);
});

test("tracking after delivery has no location or phone", async () => {
  const { handleV1, sqlite } = await ready;
  const session = await login(handleV1, "9810000301");
  const variant = pricedVariant(sqlite);
  const placed = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Buyer", phone: "9810000301", address: "12 Hazratganj Market Road", pincode: "226010", payment: "cod", lines: [{ variantId: variant.id, qty: 2 }] }),
    }),
    ["orders"],
  );
  const placedBody = (await placed.json()) as { data: { orderId: number; token: string } };
  const rider = sqlite.prepare("SELECT id FROM riders ORDER BY id LIMIT 1").get() as { id: number };
  sqlite.prepare("UPDATE riders SET last_lat = 26.85, last_lon = 80.95, last_ping_at = ?, phone = '919800000099' WHERE id = ?").run(new Date().toISOString(), rider.id);
  sqlite.prepare("UPDATE orders SET status = 'delivered', delivery_status = 'DELIVERED', delivery_rider_id = ?, delivered_at = ? WHERE id = ?").run(rider.id, new Date().toISOString(), placedBody.data.orderId);
  const track = await handleV1(new Request(`http://127.0.0.1/api/v1/orders/${placedBody.data.orderId}/track?token=${placedBody.data.token}`), ["orders", String(placedBody.data.orderId), "track"]);
  const body = (await track.json()) as { data: { locationVisible: boolean; location: unknown; riderLocation: unknown; rider: { phone: string | null } | null } };
  assert.equal(body.data.locationVisible, false);
  assert.equal(body.data.location, null);
  assert.equal(body.data.riderLocation, null);
  assert.equal(body.data.rider?.phone ?? null, null);
});

test("a foreign-city slot is rejected", async () => {
  const { sqlite } = await ready;
  const { resolveSlotFee } = await import("../src/lib/phase23-read");
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const other = sqlite.prepare("SELECT id FROM cities WHERE slug != 'lucknow' ORDER BY id LIMIT 1").get() as { id: number };
  const slot = sqlite.prepare("INSERT INTO delivery_slots (city_id, name, start_time, end_time, fee_paise, enabled, sort_order) VALUES (?, 'Other morning', '00:00', '23:59', 500, 1, 0)").run(other.id);
  const rejected = resolveSlotFee(Number(slot.lastInsertRowid), lucknow.id, new Date().toISOString().slice(0, 10));
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.equal(rejected.code, "SLOT_INVALID");
});

test("a rider cannot raise their own capacity", async () => {
  const { handleV1, sqlite } = await ready;
  const rider = sqlite.prepare("SELECT id, phone, max_load_kg as maxLoadKg FROM riders ORDER BY id LIMIT 1").get() as { id: number; phone: string; maxLoadKg: number };
  const { loginRider } = await import("../src/lib/rider-auth");
  sqlite.prepare("UPDATE riders SET pin_hash = ? WHERE id = ?").run((await import("../src/lib/rider-auth")).hashPin("1234"), rider.id);
  const session = loginRider(rider.phone, "1234");
  assert.equal(session.ok, true);
  if (!session.ok) return;
  const saved = await handleV1(
    new Request("http://127.0.0.1/api/v1/rider/availability", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ online: true, maxLoadKg: 9000, vehicleType: "tractor", cityId: 1 }),
    }),
    ["rider", "availability"],
  );
  assert.equal(saved.status, 200);
  const after = sqlite.prepare("SELECT max_load_kg as maxLoadKg, vehicle_type as vehicleType FROM riders WHERE id = ?").get(rider.id) as { maxLoadKg: number; vehicleType: string };
  assert.equal(after.maxLoadKg, rider.maxLoadKg);
});

test("a cart above 1499 still gets a delivery fee", async () => {
  const { sqlite } = await ready;
  const { getDb } = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const { prepareCheckout } = await import("../src/lib/checkout");
  const variant = sqlite
    .prepare(
      `SELECT v.id as id, v.price_paise as price FROM variants v
       JOIN products p ON p.id = v.product_id
       JOIN inventory i ON i.variant_id = v.id
       WHERE p.enabled = 1 AND p.listing != 'custom' AND i.qty >= 10 AND v.price_paise >= 20000
       ORDER BY v.price_paise DESC LIMIT 1`,
    )
    .get() as { id: number; price: number };
  const qty = Math.max(2, Math.ceil(150000 / variant.price));
  getDb().insert(schema.carts).values({ id: "cart-fee", updatedAt: new Date().toISOString() }).run();
  getDb().insert(schema.cartItems).values({ cartId: "cart-fee", variantId: variant.id, qty }).run();
  const prepared = prepareCheckout({ cartId: "cart-fee", pinRaw: "226010", couponCode: "" });
  assert.equal(prepared.ok, true);
  if (!prepared.ok) return;
  assert.ok(prepared.quote.subtotalPaise >= 149900);
  assert.ok(prepared.quote.deliveryPaise > 0);
});

test("Ask Conmart AI never claims free delivery and reads live payment and timing copy", async () => {
  await ready;
  const { answerChatQuestion, chatSystemPrompt } = await import("../src/lib/chat-search");
  const prompt = chatSystemPrompt("lucknow");
  assert.match(prompt, /Payment is cash on delivery for now/);
  assert.match(prompt, /live location is shown only while your order is on the way/);
  assert.equal(/free delivery/i.test(prompt), false);
  assert.equal(/60–90|60-90/.test(prompt), false);
  const pay = answerChatQuestion("how can I pay", { citySlug: "lucknow", lang: "en" });
  assert.match(pay.reply, /cash on delivery for now/i);
  assert.equal(/free delivery/i.test(pay.reply), false);
  const loc = answerChatQuestion("where is the rider live location", { citySlug: "lucknow", lang: "en" });
  assert.match(loc.reply, /only while your order is on the way/i);
  const fee = answerChatQuestion("is delivery free above 1499", { citySlug: "lucknow", lang: "en" });
  assert.match(fee.reply, /no free-delivery threshold/i);
  const hi = answerChatQuestion("पेमेंट कैसे करें", { citySlug: "lucknow", lang: "hi" });
  assert.match(hi.reply, /कैश ऑन डिलीवरी/);
});

test("layout uses local fonts and built copy has no 20 km or 60-90", async () => {
  const layout = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
  assert.match(layout, /next\/font\/local/);
  assert.equal(layout.includes("next/font/google"), false);
  assert.equal(fs.existsSync(path.join(process.cwd(), "src/app/fonts/Inter-Variable.ttf")), true);
  assert.equal(fs.existsSync(path.join(process.cwd(), "src/app/fonts/NotoSansDevanagari-Variable.ttf")), true);
  const { handleV1 } = await ready;
  const config = await handleV1(new Request("http://127.0.0.1/api/v1/config"), ["config"]);
  const configBody = JSON.stringify(await config.json());
  assert.equal(/20\s*km|60–90|60-90/.test(configBody), false);
  const cities = await handleV1(new Request("http://127.0.0.1/api/v1/cities"), ["cities"]);
  const citiesBody = JSON.stringify(await cities.json());
  assert.equal(/20\s*km|60–90|60-90/.test(citiesBody), false);
});
