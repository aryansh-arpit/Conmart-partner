import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-gaps-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
delete process.env.ACCEPT_ORDERS;
delete process.env.SANDBOX_ORDERS;
delete process.env.TEST_PHONE_NUMBERS;
delete process.env.TEST_OTP_CODE;
delete process.env.NEXT_PUBLIC_SITE_URL;
delete process.env.APP_BASE_URL;
delete process.env.CUSTOMER_OTP_DISPATCH;
delete process.env.MSG91_AUTHKEY;
delete process.env.MSG91_AUTH_KEY;
delete process.env.MSG91_OTP_TEMPLATE_ID;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { handleV1 } = await import("../src/lib/v1/router");
  return { sqlite: db.getSqlite(), handleV1 };
})();

describe("api v1 gaps", { concurrency: false }, () => {
test("parent categories include every descendant, with paging and totals", async () => {
  const { sqlite, handleV1 } = await ready;
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const products = sqlite
    .prepare("SELECT p.id FROM products p JOIN variants v ON v.product_id = p.id AND v.enabled = 1 WHERE p.enabled = 1 ORDER BY p.id LIMIT 2")
    .all() as { id: number }[];
  assert.equal(products.length, 2);
  const insertCategory = sqlite.prepare("INSERT INTO categories (slug, name, parent_id) VALUES (?, ?, ?)");
  const parent = Number(insertCategory.run("gap-parent", "Gap Parent", null).lastInsertRowid);
  const child = Number(insertCategory.run("gap-child", "Gap Child", parent).lastInsertRowid);
  const grand = Number(insertCategory.run("gap-grand", "Gap Grand", child).lastInsertRowid);
  const link = sqlite.prepare("INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)");
  for (const product of products) link.run(product.id, grand);
  const direct = sqlite.prepare("SELECT COUNT(*) as n FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE c.slug = 'gap-parent'").get() as { n: number };
  assert.equal(direct.n, 0);

  const catalog = await handleV1(new Request("http://127.0.0.1/api/v1/catalog?city=lucknow&category=gap-parent&limit=1&offset=0"), ["catalog"]);
  const catalogBody = (await catalog.json()) as { ok: boolean; data: { total: number; products: { id: number }[] } };
  assert.equal(catalogBody.ok, true);
  assert.equal(catalogBody.data.total, 2);
  assert.equal(catalogBody.data.products.length, 1);
  const next = await handleV1(new Request("http://127.0.0.1/api/v1/catalog?city=lucknow&category=gap-parent&limit=1&offset=1"), ["catalog"]);
  const nextBody = (await next.json()) as { data: { products: { id: number }[] } };
  assert.notEqual(nextBody.data.products[0].id, catalogBody.data.products[0].id);

  const category = await handleV1(new Request("http://127.0.0.1/api/v1/categories/gap-parent?city=lucknow&limit=1&offset=0"), ["categories", "gap-parent"]);
  const categoryBody = (await category.json()) as { ok: boolean; data: { total: number; products: { id: number }[] } };
  assert.equal(categoryBody.ok, true);
  assert.equal(categoryBody.data.total, 2);
  assert.equal(categoryBody.data.products.length, 1);
  const childApi = await handleV1(new Request("http://127.0.0.1/api/v1/categories/gap-child?city=lucknow"), ["categories", "gap-child"]);
  const childBody = (await childApi.json()) as { data: { total: number } };
  assert.equal(childBody.data.total, 2);

  const { loadListing } = await import("../src/lib/read");
  const onParent = loadListing({ cityId: city.id, categoryId: parent, includeChildren: true }).map((row) => row.id);
  assert.ok(onParent.includes(products[0].id));
  const onlyChild = loadListing({ cityId: city.id, categoryId: child, includeChildren: false }).map((row) => row.id);
  assert.equal(onlyChild.includes(products[0].id), false);
  const childTree = loadListing({ cityId: city.id, categoryId: child, includeChildren: true }).map((row) => row.id);
  assert.ok(childTree.includes(products[0].id));
});

test("search pages with a total and typeahead stays at 8", async () => {
  const { handleV1 } = await ready;
  const first = await handleV1(new Request("http://127.0.0.1/api/v1/search?city=lucknow&q=a"), ["search"]);
  const firstBody = (await first.json()) as { ok: boolean; data: { products: { id: number; imageUrl: string | null }[]; total: number; page: number; limit: number } };
  assert.equal(firstBody.ok, true);
  assert.equal(firstBody.data.page, 1);
  assert.equal(firstBody.data.limit, 20);
  assert.ok(firstBody.data.total >= firstBody.data.products.length);
  assert.ok(firstBody.data.products.length <= 20);
  assert.ok(firstBody.data.total > 20);
  const second = await handleV1(new Request("http://127.0.0.1/api/v1/search?city=lucknow&q=a&page=2"), ["search"]);
  const secondBody = (await second.json()) as { data: { products: { id: number }[]; page: number } };
  assert.equal(secondBody.data.page, 2);
  assert.notEqual(secondBody.data.products[0].id, firstBody.data.products[0].id);
  const capped = await handleV1(new Request("http://127.0.0.1/api/v1/search?city=lucknow&q=a&limit=99"), ["search"]);
  const cappedBody = (await capped.json()) as { data: { limit: number; products: unknown[] } };
  assert.equal(cappedBody.data.limit, 50);
  assert.ok(cappedBody.data.products.length <= 50);

  const { suggestCatalog } = await import("../src/lib/search-suggest");
  const hinted = suggestCatalog("a", "lucknow");
  assert.equal(hinted.products.length, 8);
  assert.ok(hinted.total > 8);
  const { GET } = await import("../src/app/api/search/suggest/route");
  const route = await GET(new Request("http://127.0.0.1/api/search/suggest?q=a&city=lucknow"));
  const routeBody = (await route.json()) as { products: unknown[] };
  assert.equal(routeBody.products.length, 8);

  const { getSqlite } = await import("../src/lib/db/index");
  const sqlite = getSqlite();
  const sample = sqlite.prepare("SELECT id FROM products WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };
  sqlite.prepare("UPDATE products SET name = name || ' TMT bar', search_text = COALESCE(search_text, '') || ' TMT steel bar rebar' WHERE id = ?").run(sample.id);
  const hindi = await handleV1(new Request("http://127.0.0.1/api/v1/search?city=lucknow&q=sariya&limit=50"), ["search"]);
  const hindiBody = (await hindi.json()) as { data: { products: { id: number; title: string }[]; total: number } };
  assert.ok(hindiBody.data.products.some((product) => product.id === sample.id));
  assert.equal(suggestCatalog("ptmt", "lucknow").products.some((product) => product.id === sample.id), false);
  const { loadListing } = await import("../src/lib/read");
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const web = loadListing({ cityId: city.id, query: "balu" });
  sqlite.prepare("UPDATE products SET name = name || ' river sand' WHERE id = ?").run(sample.id);
  const sand = loadListing({ cityId: city.id, query: "balu" });
  assert.ok(sand.some((product) => product.id === sample.id));
  assert.equal(web.some((product) => product.id === sample.id), false);
});

test("v1 image URLs are absolute and missing images are null", async () => {
  const { sqlite, handleV1 } = await ready;
  const rows = sqlite.prepare("SELECT id, slug FROM products WHERE enabled = 1 ORDER BY id LIMIT 2").all() as { id: number; slug: string }[];
  sqlite.prepare("DELETE FROM product_images WHERE product_id = ?").run(rows[0].id);
  sqlite.prepare("INSERT INTO product_images (product_id, url, thumb_url, is_cover, sort_order) VALUES (?, '/uploads/products/cement.jpg', '/thumbs/cement.jpg', 1, 0)").run(rows[0].id);
  sqlite.prepare("DELETE FROM product_images WHERE product_id = ?").run(rows[1].id);
  const pictured = await handleV1(new Request(`http://127.0.0.1/api/v1/products/${rows[0].slug}?city=lucknow`), ["products", rows[0].slug]);
  const picturedBody = (await pictured.json()) as { data: { product: { image: string | null; imageUrl: string | null; images: { url: string; thumb: string | null; imageUrl: string | null }[] } } };
  assert.equal(picturedBody.data.product.imageUrl, "https://www.conmart.in/uploads/products/cement.jpg");
  assert.equal(picturedBody.data.product.image, picturedBody.data.product.imageUrl);
  assert.equal(picturedBody.data.product.images[0].url, picturedBody.data.product.imageUrl);
  assert.equal(picturedBody.data.product.images[0].thumb, "https://www.conmart.in/thumbs/cement.jpg");
  assert.equal(picturedBody.data.product.images[0].imageUrl, picturedBody.data.product.imageUrl);
  const bare = await handleV1(new Request(`http://127.0.0.1/api/v1/products/${rows[1].slug}?city=lucknow`), ["products", rows[1].slug]);
  const bareBody = (await bare.json()) as { data: { product: { image: string | null; imageUrl: string | null } } };
  assert.equal(bareBody.data.product.imageUrl, null);
  assert.equal(bareBody.data.product.image, null);

  process.env.NEXT_PUBLIC_SITE_URL = "https://shop.example.test";
  const prefixed = await handleV1(new Request(`http://127.0.0.1/api/v1/products/${rows[0].slug}?city=lucknow`), ["products", rows[0].slug]);
  const prefixedBody = (await prefixed.json()) as { data: { product: { imageUrl: string | null } } };
  assert.equal(prefixedBody.data.product.imageUrl, "https://shop.example.test/uploads/products/cement.jpg");
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

test("health reports the database and shares v1 CORS", async () => {
  const { sqlite, handleV1 } = await ready;
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  const sandbox = journal.entries.find((entry) => entry.tag === "0009_sandbox");
  assert.ok(sandbox);
  assert.equal(sandbox?.when, 1795024000000);
  assert.ok((sandbox?.when || 0) > 1795023000000);
  const columns = new Set((sqlite.pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  assert.equal(columns.has("is_test"), true);
  const riderColumns = new Set((sqlite.pragma("table_info(riders)") as { name: string }[]).map((row) => row.name));
  assert.equal(riderColumns.has("is_test"), true);

  const health = await handleV1(new Request("http://127.0.0.1/api/v1/health", { headers: { origin: "https://conmart-customer-app.onrender.com" } }), ["health"]);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("access-control-allow-origin"), "https://conmart-customer-app.onrender.com");
  const body = (await health.json()) as { ok: boolean; data: { status: string; time: string; version: string; buildId: string; db: string } };
  assert.equal(body.ok, true);
  assert.equal(body.data.status, "ok");
  assert.equal(body.data.db, "ok");
  assert.equal(body.data.version, "0.1.0");
  assert.ok(body.data.buildId);
  assert.ok(!Number.isNaN(Date.parse(body.data.time)));
  const spec = await handleV1(new Request("http://127.0.0.1/api/v1/openapi.json"), ["openapi.json"]);
  const specBody = (await spec.json()) as { paths: Record<string, { get?: { summary?: string } }> };
  assert.match(specBody.paths["/health"].get?.summary || "", /buildId/);
  assert.match(specBody.paths["/search"].get?.summary || "", /limit/);
  assert.match(specBody.paths["/categories/{slug}"].get?.summary || "", /descendant/);
});

test("test phones use a fixed OTP and never send SMS", async () => {
  const { handleV1 } = await ready;
  process.env.TEST_PHONE_NUMBERS = "9810000011, 9000000099";
  process.env.TEST_OTP_CODE = "424242";
  process.env.CUSTOMER_OTP_DISPATCH = "true";
  process.env.MSG91_AUTHKEY = "test-key";
  process.env.MSG91_OTP_TEMPLATE_ID = "template";
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response("no", { status: 500 });
  }) as typeof fetch;
  try {
    const otp = await handleV1(
      new Request("http://127.0.0.1/api/v1/auth/otp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9810000011" }) }),
      ["auth", "otp"],
    );
    const otpBody = (await otp.json()) as { ok: boolean; data?: { devCode?: string }; error?: { message: string } };
    assert.equal(otpBody.ok, true, otpBody.error?.message);
    assert.equal(otpBody.data?.devCode, undefined);
    assert.equal(calls.length, 0);
    const verified = await handleV1(
      new Request("http://127.0.0.1/api/v1/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9810000011", code: "424242" }) }),
      ["auth", "verify"],
    );
    const session = (await verified.json()) as { ok: boolean; error?: { message: string } };
    assert.equal(session.ok, true, session.error?.message);
    const stranger = await handleV1(
      new Request("http://127.0.0.1/api/v1/auth/otp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9822222222" }) }),
      ["auth", "otp"],
    );
    assert.equal(stranger.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.ok(calls.some((url) => url.includes("msg91.com")));
  } finally {
    globalThis.fetch = original;
  }

  const { issueCustomerOtp, verifyCustomerOtp } = await import("../src/lib/otp");
  let sent = false;
  const web = await issueCustomerOtp({
    phoneRaw: "9000000099",
    ip: "10.9.9.9",
    env: { ...process.env, OTP_DEV_MODE: "false", ENV: "production", MSG91_AUTH_KEY: "test-key", MSG91_OTP_TEMPLATE_ID: "template", TEST_PHONE_NUMBERS: "9000000099", TEST_OTP_CODE: "424242" },
    fetchImpl: async () => {
      sent = true;
      throw new Error("sms");
    },
  });
  assert.equal(web.ok, true);
  assert.equal("devCode" in web ? web.devCode : undefined, undefined);
  assert.equal(sent, false);
  const checked = verifyCustomerOtp({ phoneRaw: "9000000099", code: "424242" });
  assert.equal(checked.ok, true);
});

test("sandbox orders are marked, excluded, and delivered by a test rider", async () => {
  const { sqlite, handleV1 } = await ready;
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "false");
  setSetting("api_guest_checkout", "true");
  delete process.env.SANDBOX_ORDERS;
  process.env.TEST_PHONE_NUMBERS = "9810000011";
  process.env.TEST_OTP_CODE = "424242";
  const city = sqlite.prepare("SELECT id, min_order_paise as min FROM cities WHERE slug = 'lucknow'").get() as { id: number; min: number };
  const variant = sqlite
    .prepare(
      `SELECT v.id as id, COALESCE(cp.price_paise, v.price_paise) as price, p.weight_grams as grams,
              (SELECT COALESCE(SUM(i.qty), 0) FROM inventory i JOIN stores s ON s.id = i.store_id
                WHERE i.variant_id = v.id AND s.city_id = ? AND s.enabled = 1 AND i.in_stock = 1) as qty
       FROM variants v
       JOIN products p ON p.id = v.product_id AND p.enabled = 1 AND COALESCE(p.listing, 'priced') != 'custom'
       LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
       WHERE v.enabled = 1 AND price > 0
       ORDER BY grams ASC, price DESC
       LIMIT 1`,
    )
    .get(city.id, city.id) as { id: number; price: number; grams: number; qty: number };
  assert.ok(variant.qty > 0);
  const qty = Math.min(variant.qty, Math.max(1, Math.ceil(city.min / variant.price)));
  const orderBody = { name: "Site Lead", phone: "9810000011", address: "12 Gomti Nagar site road", pincode: "226010", payment: "cod", lines: [{ variantId: variant.id, qty }] };
  const blocked = await handleV1(new Request("http://127.0.0.1/api/v1/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(orderBody) }), ["orders"]);
  assert.equal(blocked.status, 403);
  process.env.SANDBOX_ORDERS = "true";
  const liveBlocked = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...orderBody, phone: "9822222222" }) }),
    ["orders"],
  );
  assert.equal(liveBlocked.status, 403);
  const placed = await handleV1(new Request("http://127.0.0.1/api/v1/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(orderBody) }), ["orders"]);
  const placedBody = (await placed.json()) as { ok: boolean; data?: { orderId: number; number: string }; error?: { code: string; message: string } };
  assert.equal(placedBody.ok, true, placedBody.error?.message);
  const orderId = placedBody.data?.orderId || 0;
  const flag = sqlite.prepare("SELECT is_test as isTest FROM orders WHERE id = ?").get(orderId) as { isTest: number };
  assert.equal(flag.isTest, 1);
  const counted = sqlite.prepare("SELECT COUNT(*) as n FROM orders WHERE id = ? AND COALESCE(is_test, 0) = 0").get(orderId) as { n: number };
  assert.equal(counted.n, 0);

  const { notifyOrder } = await import("../src/lib/notify");
  await notifyOrder(orderId);
  const outbox = sqlite.prepare("SELECT COUNT(*) as n FROM outbox WHERE body LIKE ?").get(`%${placedBody.data?.number}%`) as { n: number };
  assert.equal(outbox.n, 0);
  const { deliverOrderStatusPush } = await import("../src/lib/push");
  sqlite.prepare("UPDATE orders SET status = 'confirmed' WHERE id = ?").run(orderId);
  const pushes = await deliverOrderStatusPush(orderId, "confirmed");
  assert.equal(pushes.length, 0);
  sqlite.prepare("UPDATE orders SET status = 'placed' WHERE id = ?").run(orderId);

  const warehouse = sqlite.prepare("SELECT lat, lon FROM warehouses WHERE code = 'LKO-GOMTI'").get() as { lat: number; lon: number };
  const riders = sqlite.prepare("SELECT id FROM riders WHERE city_id = ? ORDER BY id LIMIT 2").all(city.id) as { id: number }[];
  assert.equal(riders.length, 2);
  sqlite.prepare("UPDATE riders SET online = 0").run();
  sqlite.prepare("UPDATE riders SET is_test = 1, online = 1, active = 1, vehicle_type = 'tractor', max_load_kg = 20000, city_id = ?, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(city.id, warehouse.lat + 0.2, warehouse.lon, new Date().toISOString(), riders[0].id);
  sqlite.prepare("UPDATE riders SET is_test = 0, online = 1, active = 1, vehicle_type = 'tractor', max_load_kg = 20000, city_id = ?, last_lat = ?, last_lon = ?, last_ping_at = ? WHERE id = ?").run(city.id, warehouse.lat, warehouse.lon, new Date().toISOString(), riders[1].id);
  const { offerNextRider, assignRider, transitionDelivery, completePod } = await import("../src/lib/delivery");
  const offered = offerNextRider(orderId, "sandbox");
  assert.equal(offered.ok, true, offered.ok ? "" : offered.error);
  if (!offered.ok) return;
  assert.equal(offered.riderId, riders[0].id);
  const refused = assignRider(orderId, riders[1].id, "sandbox", "manual");
  assert.equal(refused.ok, false);
  assert.equal(transitionDelivery(orderId, riders[0].id, "ACCEPTED", { actor: "sandbox" }).ok, true);
  assert.equal(transitionDelivery(orderId, riders[0].id, "AT_WAREHOUSE", { actor: "sandbox" }).ok, true);
  const { handoverForPickup } = await import("./handover-helper");
  await handoverForPickup(orderId, riders[0].id);
  assert.equal(transitionDelivery(orderId, riders[0].id, "PICKED_UP", { actor: "sandbox" }).ok, true);
  assert.equal(transitionDelivery(orderId, riders[0].id, "OUT_FOR_DELIVERY", { actor: "sandbox" }).ok, true);
  const { revealPodOtp } = await import("../src/lib/pod-security");
  const otp = { otp: revealPodOtp(orderId) };
  const sharp = (await import("sharp")).default;
  const podJpeg = await sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 30, g: 90, b: 40 } } }).jpeg().toBuffer();
  const delivered = await completePod({
    orderId,
    riderId: riders[0].id,
    otp: otp.otp,
    recipient: "Test site",
    note: "",
    photo: { bytes: podJpeg, contentType: "image/jpeg", filename: "pod.jpg" },
    actor: "sandbox",
  });
  assert.equal(delivered.ok, true, delivered.ok ? "" : delivered.error);
  const done = sqlite.prepare("SELECT delivery_status as status FROM orders WHERE id = ?").get(orderId) as { status: string };
  assert.equal(done.status, "DELIVERED");

  setSetting("accept_orders", "true");
  sqlite.prepare("UPDATE inventory SET qty = qty + ? WHERE variant_id = ?").run(qty, variant.id);
  const live = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...orderBody, phone: "9822222222" }),
    }),
    ["orders"],
  );
  const liveBody = (await live.json()) as { ok: boolean; data?: { orderId: number }; error?: { message: string } };
  assert.equal(liveBody.ok, true, liveBody.error?.message);
  const liveFlag = sqlite.prepare("SELECT is_test as isTest FROM orders WHERE id = ?").get(liveBody.data?.orderId) as { isTest: number };
  assert.equal(liveFlag.isTest, 0);
  const liveOffer = offerNextRider(liveBody.data?.orderId || 0, "live");
  assert.equal(liveOffer.ok, true, liveOffer.ok ? "" : liveOffer.error);
  if (liveOffer.ok) assert.equal(liveOffer.riderId, riders[1].id);
  setSetting("accept_orders", "false");
  setSetting("api_guest_checkout", "false");
});
});
