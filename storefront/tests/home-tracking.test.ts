import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("home feed, rider offers, catalog gaps, and tracking payload", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-home-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  process.env.UPLOAD_DIR = path.join(dir, "uploads");
  delete process.env.ACCEPT_ORDERS;
  delete process.env.OPS_PHOTO_DIR;
  delete process.env.S3_BUCKET;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;

  const eta = await import("../src/lib/travel-eta");
  assert.equal(eta.travelMinutes(10, "bike"), 44);
  assert.equal(eta.travelMinutes(0, "tractor"), 20);
  const slow = eta.parseEtaConfig(JSON.stringify({ speeds: { bike: 10 }, loading: { bike: 1 } }));
  assert.equal(eta.travelMinutes(10, "bike", slow), 79);

  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db/index");
  const sqlite = getSqlite();
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  const when = Object.fromEntries(journal.entries.map((entry) => [entry.tag, entry.when]));
  assert.ok(when["0007_banners_offers"] > 1795021000000);
  assert.ok(when["0008_rider_tracking"] > when["0007_banners_offers"]);
  assert.equal(sqlite.prepare("SELECT name FROM sqlite_master WHERE name = 'rider_offers'").get() != null, true);
  assert.equal(sqlite.prepare("SELECT COUNT(*) as n FROM pragma_table_info('banners') WHERE name = 'platform'").get() != null, true);

  const { homePayload } = await import("../src/lib/home-feed");
  sqlite.prepare("UPDATE banners SET active = 0").run();
  sqlite.prepare("UPDATE coupons SET show_on_home = 0").run();
  assert.deepEqual(homePayload("lucknow", "app", true), { banners: [], offers: [] });

  const now = new Date();
  const past = new Date(now.getTime() - 60_000).toISOString();
  const future = new Date(now.getTime() + 86_400_000).toISOString();
  sqlite.prepare(
    `INSERT INTO banners (title, subtitle, image_url, href, cta_label, sort_order, active, platform, city_slugs, starts_at, ends_at)
     VALUES ('Lucknow cement', 'Site delivery', '/uploads/banners/a.jpg', '/c/cement-and-binders', 'Shop cement', 1, 1, 'both', '', ?, ?)`,
  ).run(past, future);
  sqlite.prepare(
    `INSERT INTO banners (title, subtitle, image_url, href, cta_label, sort_order, active, platform, city_slugs, starts_at, ends_at)
     VALUES ('App only', '', '/b.jpg', '/', 'Open', 2, 1, 'app', 'kanpur', NULL, NULL)`,
  ).run();
  sqlite.prepare(
    `INSERT INTO banners (title, subtitle, image_url, href, cta_label, sort_order, active, platform, city_slugs, starts_at, ends_at)
     VALUES ('Web only', '', '/w.jpg', '/', 'Web', 3, 1, 'web', '', NULL, NULL)`,
  ).run();
  sqlite.prepare("UPDATE coupons SET show_on_home = 1, display_title = 'Partner 1.5%', description = 'Kaarigar Partner', city_slugs = '' WHERE code = 'YUSUF50'").run();
  const appHome = homePayload("lucknow", "app", true);
  assert.equal(appHome.banners.some((banner) => banner.title === "Lucknow cement"), true);
  assert.equal(appHome.banners.some((banner) => banner.title === "App only"), false);
  assert.equal(appHome.banners.some((banner) => banner.title === "Web only"), false);
  assert.match(appHome.banners[0].imageUrl, /^https:\/\//);
  assert.equal(appHome.banners[0].ctaLabel, "Shop cement");
  assert.equal(appHome.banners[0].ctaLink, "/c/cement-and-binders");
  assert.equal(appHome.offers.length, 1);
  assert.equal(appHome.offers[0].code, "YUSUF50");
  assert.equal(appHome.offers[0].discountType, "percent");
  assert.equal(appHome.offers[0].value, 150);
  const webHome = homePayload("lucknow", "web", false);
  assert.equal(webHome.banners.some((banner) => banner.title === "Web only"), true);
  assert.equal(webHome.banners.some((banner) => banner.title === "App only"), false);
  const kanpur = homePayload("kanpur", "app", true);
  assert.equal(kanpur.banners.some((banner) => banner.title === "App only"), true);

  const { handleV1 } = await import("../src/lib/v1/router");
  const homeRes = await handleV1(new Request("http://127.0.0.1/api/v1/home?city=lucknow", { headers: { origin: "https://conmart-customer-app.onrender.com" } }), ["home"]);
  assert.equal(homeRes.headers.get("cache-control"), "public, max-age=60");
  assert.equal(homeRes.headers.get("access-control-allow-origin"), "https://conmart-customer-app.onrender.com");
  const homeBody = await homeRes.json() as { ok: boolean; data: { banners: { title: string }[]; offers: { code: string }[] } };
  assert.equal(homeBody.ok, true);
  assert.equal(homeBody.data.offers[0].code, "YUSUF50");
  const preflight = await handleV1(new Request("http://127.0.0.1/api/v1/home", { method: "OPTIONS", headers: { origin: "https://conmart-rider-app.onrender.com" } }), ["home"]);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://conmart-rider-app.onrender.com");
  const stranger = await handleV1(new Request("http://127.0.0.1/api/v1/cities", { headers: { origin: "https://example.com" } }), ["cities"]);
  assert.equal(stranger.headers.get("access-control-allow-origin"), null);
  for (const origin of [
    "https://deis8f1g07zz0.cloudfront.net",
    "https://d1hb39ccivk32e.cloudfront.net",
  ]) {
    const allowed = await handleV1(new Request("http://127.0.0.1/api/v1/cities", { headers: { origin } }), ["cities"]);
    assert.equal(allowed.headers.get("access-control-allow-origin"), origin);
    const cloudfrontPreflight = await handleV1(new Request("http://127.0.0.1/api/v1/cities", { method: "OPTIONS", headers: { origin } }), ["cities"]);
    assert.equal(cloudfrontPreflight.status, 204);
    assert.equal(cloudfrontPreflight.headers.get("access-control-allow-origin"), origin);
  }

  const catalog = await handleV1(new Request("http://127.0.0.1/api/v1/catalog?city=lucknow&brand=Maha&sort=price_asc&limit=5"), ["catalog"]);
  const catalogBody = await catalog.json() as { ok: boolean; data: { total: number; products: { brand: string; pricePaise: number; slug: string }[] } };
  assert.equal(catalogBody.ok, true);
  assert.ok(catalogBody.data.total >= catalogBody.data.products.length);
  assert.ok(catalogBody.data.products.length > 0);
  assert.ok(catalogBody.data.products.every((product) => product.brand.toLowerCase() === "maha"));
  const prices = catalogBody.data.products.map((product) => product.pricePaise);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  const detail = await handleV1(new Request(`http://127.0.0.1/api/v1/products/${catalogBody.data.products[0].slug}?city=lucknow`), ["products", catalogBody.data.products[0].slug]);
  const detailBody = await detail.json() as { data: { product: { weightGrams: number } } };
  assert.equal(typeof detailBody.data.product.weightGrams, "number");

  const soon = await handleV1(new Request("http://127.0.0.1/api/v1/pincode/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pincode: "208001" }) }), ["pincode", "check"]);
  const soonBody = await soon.json() as { data: { status: string; citySlug: string } };
  assert.equal(soonBody.data.status, "soon");
  assert.equal(soonBody.data.citySlug, "kanpur");

  const variant = sqlite.prepare("SELECT v.id as id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.enabled = 1 AND p.listing != 'custom' ORDER BY v.id LIMIT 1").get() as { id: number };
  const added = await handleV1(new Request("http://127.0.0.1/api/v1/cart/items", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ variantId: variant.id, qty: 1, city: "kanpur" }) }), ["cart", "items"]);
  const addedBody = await added.json() as { ok: boolean; error?: { message: string }; data: { cartId: string } };
  assert.equal(addedBody.ok, true, addedBody.error?.message || JSON.stringify(addedBody));
  const closedCart = await handleV1(new Request(`http://127.0.0.1/api/v1/cart?city=kanpur&cartId=${addedBody.data.cartId}`), ["cart"]);
  const closedBody = await closedCart.json() as { data: { lines: unknown[]; city: { slug: string } } };
  assert.equal(closedBody.data.city.slug, "kanpur");
  assert.ok(closedBody.data.lines.length > 0);

  const custom = sqlite.prepare("SELECT slug FROM products WHERE listing = 'custom' AND enabled = 1 LIMIT 1").get() as { slug: string } | undefined;
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "false");
  if (custom) {
    const quote = await handleV1(new Request("http://127.0.0.1/api/v1/custom/order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: custom.slug, intent: "quote", name: "Site Lead", phone: "9876543210", address: "12 Gomti Nagar site", pincode: "226010", width: 3, height: 7 }),
    }), ["custom", "order"]);
    const quoteBody = await quote.json() as { ok: boolean; error?: { code: string } };
    assert.equal(quoteBody.ok, true, JSON.stringify(quoteBody.error));
  }
  const requestRes = await handleV1(new Request("http://127.0.0.1/api/v1/custom/request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ city: "kanpur", text: "Need 200 red bricks and a door frame tomorrow morning", name: "Ravi" }),
  }), ["custom", "request"]);
  assert.equal(requestRes.status, 201);
  setSetting("accept_orders", "true");

  const otp = await handleV1(new Request("http://127.0.0.1/api/v1/auth/otp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9811111111" }) }), ["auth", "otp"]);
  const otpBody = await otp.json() as { ok: boolean; data?: { devCode?: string }; error?: { message: string } };
  assert.equal(otpBody.ok, true, otpBody.error?.message || JSON.stringify(otpBody));
  const devCode = otpBody.data?.devCode || "";
  const verified = await handleV1(new Request("http://127.0.0.1/api/v1/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9811111111", code: devCode }) }), ["auth", "verify"]);
  const session = await verified.json() as { data: { token: string; customer: { id: number } } };
  const loggedOut = await handleV1(new Request("http://127.0.0.1/api/v1/auth/logout", { method: "POST", headers: { authorization: `Bearer ${session.data.token}` } }), ["auth", "logout"]);
  assert.equal(loggedOut.status, 200);
  const me = await handleV1(new Request("http://127.0.0.1/api/v1/auth/me", { headers: { authorization: `Bearer ${session.data.token}` } }), ["auth", "me"]);
  assert.equal(me.status, 401);

  const bike = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000001'").get() as { id: number };
  const rickshaw = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  const loader = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000002'").get() as { id: number };
  const gomti = sqlite.prepare("SELECT lat, lon FROM warehouses WHERE code = 'LKO-GOMTI'").get() as { lat: number; lon: number };
  sqlite.prepare("UPDATE riders SET online = 1, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(gomti.lat + 0.2, gomti.lon, new Date().toISOString(), bike.id);
  sqlite.prepare("UPDATE riders SET online = 1, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(gomti.lat, gomti.lon, new Date().toISOString(), rickshaw.id);
  sqlite.prepare("UPDATE riders SET online = 1, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(gomti.lat + 0.5, gomti.lon, new Date().toISOString(), loader.id);
  const { offerNextRider, rejectRiderOffer, transitionDelivery, recordRiderLocation } = await import("../src/lib/delivery");
  const { getDb, nowIso } = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const inserted = getDb().insert(schema.orders).values({
    number: "CM-NEAR",
    publicToken: "near-token",
    customerId: session.data.customer.id,
    cityId: lucknow.id,
    addressLine: "12 Gomti Nagar site road",
    pincode: "226010",
    paymentMethod: "cod",
    subtotalPaise: 40000,
    totalPaise: 40000,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }).run();
  const orderId = Number(inserted.lastInsertRowid);
  getDb().insert(schema.orderItems).values({ orderId, name: "Door hinge", qty: 2, unitPaise: 20000, weightGrams: 200 }).run();
  const first = offerNextRider(orderId, "test");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.riderId, rickshaw.id);
  const offer = sqlite.prepare("SELECT offer_expires_at as expires, assignment_mode as mode, assignment_distance_km as km FROM orders WHERE id = ?").get(orderId) as { expires: string; mode: string; km: number };
  assert.equal(offer.mode, "auto");
  assert.ok(Date.parse(offer.expires) - Date.now() > 30_000);
  assert.ok(offer.km < 1);

  const riderLogin = await handleV1(new Request("http://127.0.0.1/api/v1/rider/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9000000004", pin: "2468" }) }), ["rider", "auth"]);
  const riderSession = await riderLogin.json() as { ok: boolean; data?: { token: string; rider: { cityName: string } }; error?: { message: string } };
  assert.equal(riderSession.ok, true, riderSession.error?.message);
  assert.equal(riderSession.data?.rider.cityName, "Lucknow");
  const job = await handleV1(new Request(`http://127.0.0.1/api/v1/rider/orders/${orderId}`, { headers: { authorization: `Bearer ${riderSession.data?.token}` } }), ["rider", "orders", String(orderId)]);
  const jobBody = await job.json() as { data: { order: { offerExpiresAt: string; pickup: { lat: number }; drop: { lat: number } } } };
  assert.ok(jobBody.data.order.offerExpiresAt);
  assert.equal(typeof jobBody.data.order.pickup.lat, "number");
  assert.equal(typeof jobBody.data.order.drop.lat, "number");

  assert.equal(transitionDelivery(orderId, rickshaw.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(transitionDelivery(orderId, rickshaw.id, "AT_WAREHOUSE", { actor: "test" }).ok, true);
  const { handoverForPickup } = await import("./handover-helper");
  await handoverForPickup(orderId, rickshaw.id);
  const picked = await handleV1(new Request(`http://127.0.0.1/api/v1/rider/orders/${orderId}/status`, {
    method: "POST",
    headers: { authorization: `Bearer ${riderSession.data?.token}`, "content-type": "application/json" },
    body: JSON.stringify({ status: "PICKED_UP", photoBase64: Buffer.from("pickup-photo").toString("base64"), contentType: "image/jpeg" }),
  }), ["rider", "orders", String(orderId), "status"]);
  assert.equal(picked.status, 200);
  const photo = sqlite.prepare("SELECT pickup_photo_url as url FROM orders WHERE id = ?").get(orderId) as { url: string };
  assert.match(photo.url, /^\/uploads\/pickup\//);
  const ping = recordRiderLocation(rickshaw.id, { lat: gomti.lat, lon: gomti.lon + 0.01, source: "gps" });
  assert.equal(ping.ok, true);
  if (ping.ok) assert.equal(typeof ping.etaMinutes, "number");

  const reassigned = getDb().insert(schema.orders).values({
    number: "CM-NEXT",
    publicToken: "next-token",
    customerId: session.data.customer.id,
    cityId: lucknow.id,
    addressLine: "4 Alambagh site road",
    pincode: "226010",
    paymentMethod: "cod",
    subtotalPaise: 20000,
    totalPaise: 20000,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }).run();
  const nextId = Number(reassigned.lastInsertRowid);
  getDb().insert(schema.orderItems).values({ orderId: nextId, name: "Door hinge", qty: 1, unitPaise: 20000, weightGrams: 100 }).run();
  sqlite.prepare("UPDATE riders SET online = 0 WHERE id = ?").run(rickshaw.id);
  const offered = offerNextRider(nextId, "confirm");
  assert.equal(offered.ok, true);
  if (!offered.ok) return;
  assert.notEqual(offered.riderId, rickshaw.id);
  const rejected = rejectRiderOffer(nextId, offered.riderId, "rejected");
  assert.equal(rejected.ok, true);
  const after = sqlite.prepare("SELECT delivery_rider_id as riderId, delivery_status as status FROM orders WHERE id = ?").get(nextId) as { riderId: number | null; status: string };
  assert.notEqual(after.riderId, offered.riderId);
  const timeline = sqlite.prepare("SELECT status FROM delivery_events WHERE order_id = ? ORDER BY id").all(nextId) as { status: string }[];
  assert.ok(timeline.some((event) => event.status === "OFFER_REJECTED"));

  sqlite.prepare("UPDATE orders SET delivery_status = 'ASSIGNED', assignment_mode = 'auto', offer_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), nextId);
  const { listRiderJobs } = await import("../src/lib/delivery");
  listRiderJobs(bike.id);
  const swept = sqlite.prepare("SELECT delivery_status as status, delivery_rider_id as riderId FROM orders WHERE id = ?").get(nextId) as { status: string; riderId: number | null };
  assert.notEqual(swept.status, "ASSIGNED");

  const track = await handleV1(new Request(`http://127.0.0.1/api/v1/orders/${orderId}/track?token=near-token`), ["orders", String(orderId), "track"]);
  const trackBody = await track.json() as { data: { citySlug: string; warehouse: { code: string }; drop: { approximate: boolean; lat: number }; rider: { id: number }; assignment: { mode: string }; deliveryOtp?: string; etaToDropMinutes?: number } };
  assert.equal(trackBody.data.citySlug, "lucknow");
  assert.equal(trackBody.data.warehouse.code, "LKO-GOMTI");
  assert.equal(typeof trackBody.data.drop.lat, "number");
  assert.equal(trackBody.data.rider.id, rickshaw.id);
  assert.equal(trackBody.data.assignment.mode, "auto");
  assert.equal(trackBody.data.deliveryOtp, undefined);
  assert.equal(transitionDelivery(orderId, rickshaw.id, "OUT_FOR_DELIVERY", { actor: "test" }).ok, true);
  const hidden = await handleV1(new Request(`http://127.0.0.1/api/v1/orders/${orderId}/track?token=near-token`), ["orders", String(orderId), "track"]);
  const hiddenBody = await hidden.json() as { data: { deliveryOtp?: string; etaToDropMinutes?: number } };
  assert.equal(hiddenBody.data.deliveryOtp, undefined);
  assert.equal(typeof hiddenBody.data.etaToDropMinutes, "number");
  const freshOtp = await handleV1(new Request("http://127.0.0.1/api/v1/auth/otp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9811111111" }) }), ["auth", "otp"]);
  const freshCode = await freshOtp.json() as { data: { devCode: string } };
  const freshSession = await handleV1(new Request("http://127.0.0.1/api/v1/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9811111111", code: freshCode.data.devCode }) }), ["auth", "verify"]);
  const fresh = await freshSession.json() as { data: { token: string } };
  const owned = await handleV1(new Request(`http://127.0.0.1/api/v1/orders/${orderId}/track?token=near-token`, { headers: { authorization: `Bearer ${fresh.data.token}` } }), ["orders", String(orderId), "track"]);
  const ownedBody = await owned.json() as { data: { deliveryOtp?: string } };
  assert.equal(ownedBody.data.deliveryOtp?.length, 4);

  const explicit = await handleV1(new Request("http://127.0.0.1/api/v1/orders", {
    method: "POST",
    headers: { authorization: `Bearer ${fresh.data.token}`, "content-type": "application/json" },
    body: JSON.stringify({ name: "Site Lead", phone: "9811111111", address: "12 Gomti Nagar site", pincode: "226010", dropLat: 26.85, dropLon: 80.97, lines: [{ variantId: variant.id, qty: 20 }], payment: "cod" }),
  }), ["orders"]);
  const explicitBody = await explicit.json() as { ok: boolean; data?: { orderId: number }; error?: { message: string } };
  assert.equal(explicitBody.ok, true, explicitBody.error?.message);
  const drop = sqlite.prepare("SELECT drop_approximate as approx FROM orders WHERE id = ?").get(explicitBody.data?.orderId) as { approx: number };
  assert.equal(drop.approx, 0);
  sqlite.prepare("UPDATE customers SET khata_limit_paise = 5000000, khata_balance_paise = 0 WHERE id = ?").run(session.data.customer.id);
  const khataVariant = sqlite.prepare(
    `SELECT v.id as id FROM variants v
     JOIN products p ON p.id = v.product_id
     JOIN inventory i ON i.variant_id = v.id
     WHERE p.enabled = 1 AND p.listing != 'custom' AND i.qty >= 2 AND COALESCE(v.price_paise, 0) >= 30000
     LIMIT 1`,
  ).get() as { id: number };
  const khata = await handleV1(new Request("http://127.0.0.1/api/v1/orders", {
    method: "POST",
    headers: { authorization: `Bearer ${fresh.data.token}`, "content-type": "application/json" },
    body: JSON.stringify({ name: "Site Lead", phone: "9811111111", address: "12 Gomti Nagar site", pincode: "226010", payment: "khata", lines: [{ variantId: khataVariant.id, qty: 2 }] }),
  }), ["orders"]);
  const khataBody = await khata.json() as { ok: boolean; data?: { paymentMethod: string; paymentStatus: string }; error?: { message: string } };
  assert.equal(khataBody.ok, true, khataBody.error?.message);
  assert.equal(khataBody.data?.paymentMethod, "khata");
  assert.equal(khataBody.data?.paymentStatus, "credit");
  const upi = await handleV1(new Request("http://127.0.0.1/api/v1/orders", {
    method: "POST",
    headers: { authorization: `Bearer ${fresh.data.token}`, "content-type": "application/json" },
    body: JSON.stringify({ name: "Site Lead", phone: "9811111111", address: "12 Gomti Nagar site", pincode: "226010", payment: "upi", lines: [{ variantId: khataVariant.id, qty: 2 }] }),
  }), ["orders"]);
  const upiBody = await upi.json() as { ok: boolean; data?: { paymentMethod: string; razorpay: null }; error?: { message: string } };
  assert.equal(upiBody.ok, false);
  assert.equal((upiBody as { error?: { code?: string } }).error?.code, "PAYMENT_METHOD_UNAVAILABLE");

  const riderOut = await handleV1(new Request("http://127.0.0.1/api/v1/rider/logout", { method: "POST", headers: { authorization: `Bearer ${riderSession.data?.token}` } }), ["rider", "logout"]);
  assert.equal(riderOut.status, 200);
  const gone = await handleV1(new Request("http://127.0.0.1/api/v1/rider/me", { headers: { authorization: `Bearer ${riderSession.data?.token}` } }), ["rider", "me"]);
  assert.equal(gone.status, 401);
});
