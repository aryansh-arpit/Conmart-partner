import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-admin-api-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "admin-mobile-api-test";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
delete process.env.STOREFRONT_ADMIN_PASSWORD;
delete process.env.ACCEPT_ORDERS;
delete process.env.SHOW_DEMO_CREDENTIALS;

const ORIGIN = "https://d2w8sgex5qm66v.cloudfront.net";

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { hashPassword } = await import("../src/lib/passwords");
  const { nowIso } = await import("../src/lib/db/index");
  const sqlite = db.getSqlite();
  sqlite
    .prepare(
      `INSERT INTO staff (name, email, phone, password_hash, role, active, commission_paise, created_at)
       VALUES ('Desk Lead', 'desk@conmart.test', '919876543210', ?, 'support', 1, 0, ?)`,
    )
    .run(hashPassword("desk-pass-1"), nowIso());
  return { sqlite, handleV1 };
})();

type Envelope<T> = { ok: boolean; data: T; error?: { code: string; message: string } };

function setNodeEnv(value: string | undefined) {
  if (value === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
  else (process.env as Record<string, string | undefined>).NODE_ENV = value;
}

async function call(
  method: string,
  pathName: string,
  options: { token?: string; body?: unknown; origin?: string } = {},
) {
  const { handleV1 } = await ready;
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.origin) headers.origin = options.origin;
  const [pathname, search = ""] = pathName.split("?");
  const response = await handleV1(
    new Request(`http://127.0.0.1/api/v1/${pathname}${search ? `?${search}` : ""}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    pathname.split("/").filter(Boolean),
  );
  const json = (await response.json()) as Envelope<Record<string, unknown>>;
  return { response, json };
}

test("journal records migration 0013 at 1795028000000", () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  const entry = journal.entries.find((item) => item.tag === "0013_admin_mobile_api");
  assert.ok(entry);
  assert.equal(entry?.when, 1795028000000);
  const whens = journal.entries.map((item) => item.when);
  assert.ok(whens.every((value, index) => index === 0 || value >= whens[index - 1]));
  const sql = fs.readFileSync(path.join(process.cwd(), "drizzle/0013_admin_mobile_api.sql"), "utf8");
  assert.equal(/DROP\s+TABLE/i.test(sql), false);
  assert.equal(/UPDATE\s+cms_pages/i.test(sql), false);
});

test("admin mobile CORS preflight allows the Conmart admin CloudFront origin", async () => {
  const { handleV1 } = await ready;
  const preflight = await handleV1(
    new Request("http://127.0.0.1/api/v1/admin/dashboard", { method: "OPTIONS", headers: { origin: ORIGIN, "access-control-request-method": "GET" } }),
    ["admin", "dashboard"],
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(preflight.headers.get("access-control-allow-methods"), "GET, POST, PATCH, DELETE, OPTIONS");
  assert.equal(preflight.headers.get("access-control-allow-headers"), "Content-Type, Authorization, If-None-Match, X-Conmart-Lang");
  const denied = await handleV1(
    new Request("http://127.0.0.1/api/v1/admin/orders", { method: "OPTIONS", headers: { origin: "https://example.com" } }),
    ["admin", "orders"],
  );
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
});

test("bearer login, me, revocation, and admin read/write round-trips", async () => {
  const { sqlite } = await ready;
  const missing = await call("GET", "admin/auth/me");
  assert.equal(missing.response.status, 401);
  assert.equal(missing.json.ok, false);
  assert.equal(missing.json.error?.code, "unauthorized");

  const bad = await call("POST", "admin/auth/login", { body: { identifier: "nobody@conmart.test", password: "nope" } });
  assert.equal(bad.response.status, 401);

  const login = await call("POST", "admin/auth/login", {
    origin: ORIGIN,
    body: { identifier: "owner@conmart.in", password: "test-admin-password" },
  });
  assert.equal(login.response.status, 200);
  assert.equal(login.response.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(login.json.ok, true);
  const token = String((login.json.data as { token: string }).token);
  const admin = (login.json.data as { admin: { id: number; email: string; role: string; permissions: string[] } }).admin;
  assert.equal(admin.email, "owner@conmart.in");
  assert.equal(admin.role, "owner");
  assert.ok(admin.permissions.includes("*"));

  const byEmail = await call("POST", "admin/auth/login", { body: { email: "owner@conmart.in", password: "test-admin-password" } });
  assert.equal(byEmail.json.ok, true);
  const byUsername = await call("POST", "admin/auth/login", { body: { username: "Desk Lead", password: "desk-pass-1" } });
  assert.equal(byUsername.response.status, 200);
  assert.equal((byUsername.json.data as { admin: { role: string } }).admin.role, "support");
  const supportToken = String((byUsername.json.data as { token: string }).token);

  const { hashPassword } = await import("../src/lib/passwords");
  const owner = sqlite.prepare("SELECT id, password_hash as passwordHash FROM staff WHERE email = 'owner@conmart.in'").get() as { id: number; passwordHash: string };
  sqlite.prepare("UPDATE staff SET password_hash = ? WHERE id = ?").run(hashPassword("stored-hash-only"), owner.id);
  process.env.STOREFRONT_ADMIN_PASSWORD = "mobile-owner-secret";
  const byEnv = await call("POST", "admin/auth/login", { body: { identifier: "owner@conmart.in", password: "mobile-owner-secret" } });
  assert.equal(byEnv.response.status, 200, byEnv.json.error?.message);
  sqlite.prepare("UPDATE staff SET password_hash = ? WHERE id = ?").run(owner.passwordHash, owner.id);
  delete process.env.STOREFRONT_ADMIN_PASSWORD;

  const me = await call("GET", "admin/auth/me", { token });
  assert.equal(me.response.status, 200);
  assert.equal((me.json.data as { admin: { id: number } }).admin.id, admin.id);

  const kanpur = sqlite.prepare("SELECT id, slug, name FROM cities WHERE slug = 'kanpur'").get() as { id: number; slug: string; name: string };
  const kanpurStore = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(kanpur.id) as { id: number };
  const variant = sqlite.prepare("SELECT v.id as variantId, v.product_id as productId FROM variants v JOIN products p ON p.id = v.product_id WHERE p.deleted_at IS NULL ORDER BY v.id LIMIT 1").get() as {
    variantId: number;
    productId: number;
  };
  const category = sqlite.prepare("SELECT id, name FROM categories ORDER BY id LIMIT 1").get() as { id: number; name: string };
  const stamp = new Date().toISOString();
  sqlite.prepare("INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 4, 1) ON CONFLICT(variant_id, store_id) DO UPDATE SET qty = 4").run(variant.variantId, kanpurStore.id);
  const cancelId = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, is_test, created_at, updated_at)
         VALUES ('CM-MOB-CANCEL', 'tok-cancel', 'Kanpur Lead', '919800000001', ?, ?, '1 Civil Lines', '208001', 'placed', 'cod', 'pending', 20000, 0, 0, 0, 20000, 0, ?, ?)`,
      )
      .run(kanpur.id, kanpurStore.id, stamp, stamp).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, gst_rate_bps, weight_grams) VALUES (?, ?, 'Test Cement', 'CEM-MOB', 2, 10000, 1800, 500)").run(cancelId, variant.variantId);
  sqlite.prepare("UPDATE orders SET stock_deducted = 1 WHERE id = ?").run(cancelId);
  const assignId = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, is_test, created_at, updated_at)
         VALUES ('CM-MOB-ASSIGN', 'tok-assign', 'Kanpur Site', '919800000002', ?, ?, '2 Civil Lines', '208001', 'placed', 'cod', 'pending', 15000, 0, 0, 0, 15000, 0, ?, ?)`,
      )
      .run(kanpur.id, kanpurStore.id, stamp, stamp).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, sku, qty, unit_paise, gst_rate_bps, weight_grams) VALUES (?, ?, 'Test Sand', 'SAND-MOB', 1, 15000, 1800, 200)").run(assignId, variant.variantId);

  const dash = await call("GET", "admin/dashboard?city=kanpur", { token, origin: ORIGIN });
  assert.equal(dash.response.status, 200);
  assert.equal(dash.response.headers.get("access-control-allow-origin"), ORIGIN);
  const dashData = dash.json.data as { city: { slug: string }; acceptOrders: boolean; kpis: { pending: number; revenuePaise: number; orders: number; aovPaise: number; delivered: number }; catalog: { products: number }; recentOrders: { number: string }[] };
  assert.equal(dashData.city.slug, "kanpur");
  assert.equal(typeof dashData.acceptOrders, "boolean");
  assert.ok(dashData.kpis.pending >= 2);
  assert.ok(dashData.kpis.revenuePaise >= 35000);
  assert.ok(dashData.kpis.orders >= 2);
  assert.ok(dashData.kpis.aovPaise > 0);
  assert.equal(typeof dashData.kpis.delivered, "number");
  assert.ok(dashData.catalog.products > 0);
  assert.ok(dashData.recentOrders.some((order) => order.number === "CM-MOB-CANCEL"));
  const lucknow = await call("GET", "admin/dashboard?city=lucknow", { token });
  assert.equal((lucknow.json.data as { recentOrders: { number: string }[] }).recentOrders.some((order) => order.number === "CM-MOB-CANCEL"), false);

  const report = await call("GET", "admin/reports?city=kanpur&range=7d", { token });
  assert.equal(report.response.status, 200);
  const reportData = report.json.data as { range: string; totals: { salesPaise: number; orders: number }; daily: unknown[]; topProducts: unknown[]; gst: { byHsn: unknown[] } };
  assert.equal(reportData.range, "7d");
  assert.ok(reportData.totals.salesPaise >= 35000);
  assert.ok(reportData.totals.orders >= 2);
  assert.ok(Array.isArray(reportData.daily));
  assert.ok(Array.isArray(reportData.topProducts));
  assert.ok(Array.isArray(reportData.gst.byHsn));
  const month = await call("GET", "admin/reports?city=kanpur&range=30d", { token });
  assert.equal(month.response.status, 200);
  const supportReport = await call("GET", "admin/reports?city=kanpur&range=7d", { token: supportToken });
  assert.equal(supportReport.response.status, 403);

  const listed = await call("GET", "admin/orders?city=kanpur&status=placed&q=CM-MOB&page=1&limit=10", { token });
  assert.equal(listed.response.status, 200);
  const listData = listed.json.data as { total: number; orders: { id: number; number: string; customerName: string; paymentMethod: string; riderName: string }[] };
  assert.ok(listData.total >= 2);
  assert.ok(listData.orders.every((order) => order.number.startsWith("CM-MOB")));
  assert.equal(listData.orders.find((order) => order.id === cancelId)?.customerName, "Kanpur Lead");

  const detail = await call("GET", `admin/orders/${assignId}`, { token });
  assert.equal(detail.response.status, 200);
  const detailData = detail.json.data as { order: { addressLine: string; items: { sku: string }[]; history: unknown[]; invoiceNumber: string | null; rider: null } };
  assert.equal(detailData.order.addressLine, "2 Civil Lines");
  assert.equal(detailData.order.items[0].sku, "SAND-MOB");
  assert.ok(Array.isArray(detailData.order.history));
  assert.equal(detailData.order.rider, null);

  const confirmed = await call("PATCH", `admin/orders/${assignId}/status`, { token, body: { status: "confirmed", note: "Ready" } });
  assert.equal(confirmed.response.status, 200);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(assignId) as { status: string }).status, "confirmed");

  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000003'").get() as { id: number };
  const assigned = await call("POST", `admin/orders/${assignId}/assign`, { token, body: { riderId: rider.id } });
  assert.equal(assigned.response.status, 200, assigned.json.error?.message);
  assert.equal((sqlite.prepare("SELECT delivery_rider_id as riderId FROM orders WHERE id = ?").get(assignId) as { riderId: number }).riderId, rider.id);
  const cleared = await call("POST", `admin/orders/${assignId}/assign`, { token, body: { riderId: null } });
  assert.equal(cleared.response.status, 200, cleared.json.error?.message);
  assert.equal((sqlite.prepare("SELECT delivery_rider_id as riderId FROM orders WHERE id = ?").get(assignId) as { riderId: number | null }).riderId, null);
  const reassigned = await call("POST", `admin/orders/${assignId}/assign`, { token, body: { riderId: rider.id } });
  assert.equal(reassigned.response.status, 200);

  const cancelled = await call("PATCH", `admin/orders/${cancelId}/status`, { token, body: { status: "cancelled", reason: "Customer changed the site" } });
  assert.equal(cancelled.response.status, 200);
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.variantId, kanpurStore.id) as { qty: number }).qty, 6);
  const again = await call("PATCH", `admin/orders/${cancelId}/status`, { token, body: { status: "cancelled", reason: "again" } });
  assert.equal(again.response.status, 409);
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.variantId, kanpurStore.id) as { qty: number }).qty, 6);

  const yard = await call("POST", "admin/warehouses", { token, body: { city: "gorakhpur", name: "Gorakhpur Yard", code: "GKP-YARD", address: "Station Road" } });
  assert.equal(yard.response.status, 201, yard.json.error?.message);
  const yardData = yard.json.data as { storeId: number; opsWarehouseId: number; city: { slug: string } };
  assert.equal(yardData.city.slug, "gorakhpur");
  const linked = sqlite.prepare("SELECT store_id as storeId FROM ops_warehouses WHERE id = ?").get(yardData.opsWarehouseId) as { storeId: number };
  assert.equal(linked.storeId, yardData.storeId);
  const bin = sqlite.prepare("SELECT id FROM ops_locations WHERE warehouse_id = ? AND kind = 'bin'").get(yardData.opsWarehouseId) as { id: number };
  assert.ok(bin.id);

  const patched = await call("PATCH", `admin/products/${variant.productId}?city=gorakhpur`, {
    token,
    body: { storeId: yardData.storeId, title: "Mobile Cement", price: 250, mrp: 280, weightGrams: 5000, gstRate: 12, categoryId: category.id, imageUrl: "/uploads/mobile-cement.jpg", stockQty: 11 },
  });
  assert.equal(patched.response.status, 200, patched.json.error?.message);
  const productRow = sqlite.prepare("SELECT name, gst_rate_bps as gst, weight_grams as weight FROM products WHERE id = ?").get(variant.productId) as { name: string; gst: number; weight: number };
  assert.equal(productRow.name, "Mobile Cement");
  assert.equal(productRow.gst, 1200);
  assert.equal(productRow.weight, 5000);
  assert.equal((sqlite.prepare("SELECT price_paise as price, compare_paise as mrp FROM variants WHERE id = ?").get(variant.variantId) as { price: number; mrp: number }).price, 25000);
  assert.equal((sqlite.prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.variantId, yardData.storeId) as { qty: number }).qty, 11);
  const movement = sqlite.prepare("SELECT reason, qty_delta as delta, after_qty as afterQty FROM ops_stock_movements WHERE variant_id = ? AND reason = 'admin_adjust' ORDER BY id DESC LIMIT 1").get(variant.variantId) as {
    reason: string;
    delta: number;
    afterQty: number;
  };
  assert.equal(movement.reason, "admin_adjust");
  assert.equal(movement.delta, 11);
  assert.equal(movement.afterQty, 11);
  const cityPrice = sqlite.prepare("SELECT price_paise as price FROM city_prices WHERE variant_id = ? AND city_id = ?").get(variant.variantId, (sqlite.prepare("SELECT id FROM cities WHERE slug = 'gorakhpur'").get() as { id: number }).id) as { price: number };
  assert.equal(cityPrice.price, 25000);

  const categoryPatch = await call("PATCH", `admin/categories/${category.id}`, { token, body: { name: category.name, sortOrder: 42, gstRate: 5, description: "Mobile category" } });
  assert.equal(categoryPatch.response.status, 200, categoryPatch.json.error?.message);
  const categoryRow = sqlite.prepare("SELECT sort_order as sortOrder, gst_rate_bps as gst, description FROM categories WHERE id = ?").get(category.id) as { sortOrder: number; gst: number; description: string };
  assert.equal(categoryRow.sortOrder, 42);
  assert.equal(categoryRow.gst, 500);
  assert.equal(categoryRow.description, "Mobile category");

  const riders = await call("GET", "admin/riders?city=kanpur", { token });
  assert.equal(riders.response.status, 200);
  const riderRows = (riders.json.data as { riders: { id: number; vehicleType: string; assignedCount: number; codBalancePaise: number; active: boolean }[] }).riders;
  assert.ok(riderRows.some((row) => row.id === rider.id && row.vehicleType === "tempo"));
  assert.equal(typeof riderRows[0].assignedCount, "number");
  assert.equal(typeof riderRows[0].codBalancePaise, "number");

  const createdRider = await call("POST", "admin/riders", { token, body: { name: "Mobile Rider", phone: "9876501234", city: "kanpur", vehicleType: "bike", pin: "1357" } });
  assert.equal(createdRider.response.status, 201, createdRider.json.error?.message);
  const newRiderId = (createdRider.json.data as { rider: { id: number; citySlug: string } }).rider.id;
  assert.equal((createdRider.json.data as { rider: { citySlug: string } }).rider.citySlug, "kanpur");
  const riderUpdate = await call("PATCH", `admin/riders/${newRiderId}`, { token, body: { active: false } });
  assert.equal(riderUpdate.response.status, 200);
  assert.equal((sqlite.prepare("SELECT active FROM riders WHERE id = ?").get(newRiderId) as { active: number }).active, 0);
  const pin = await call("POST", `admin/riders/${newRiderId}/pin`, { token, body: { pin: "8642" } });
  assert.equal(pin.response.status, 200);
  const { loginRider } = await import("../src/lib/rider-auth");
  sqlite.prepare("UPDATE riders SET active = 1 WHERE id = ?").run(newRiderId);
  const signedIn = loginRider("9876501234", "8642");
  assert.equal(signedIn.ok, true);
  const oldPin = loginRider("9876501234", "1357");
  assert.equal(oldPin.ok, false);

  const rules = await call("GET", "admin/auto-dispatch?city=kanpur", { token });
  assert.equal(rules.response.status, 200);
  const rulesData = rules.json.data as { city: { slug: string }; fleetSummary: { online: number }; tasks: unknown[] };
  assert.equal(rulesData.city.slug, "kanpur");
  assert.equal(typeof rulesData.fleetSummary.online, "number");
  assert.ok(Array.isArray(rulesData.tasks));
  const savedRule = await call("PATCH", "admin/auto-dispatch?city=kanpur", {
    token,
    body: { enabled: true, trigger: "confirmed", radius: 12, maxActive: 4, vehicleMatch: true, mode: "direct_assign", timeout: 60, proofPickup: true, proofDelivery: false },
  });
  assert.equal(savedRule.response.status, 200, savedRule.json.error?.message);
  const rule = savedRule.json.data as { rule: { enabled: number; maxRadiusKm: number; maxActiveOrders: number; proofPickup: number } };
  assert.equal(rule.rule.enabled, 1);
  assert.equal(rule.rule.maxRadiusKm, 12);
  assert.equal(rule.rule.maxActiveOrders, 4);
  assert.equal(rule.rule.proofPickup, 1);

  const partner = await call("POST", "admin/kaarigar", { token, body: { name: "Mobile Partner", phone: "9898989898", city: "kanpur", code: "MOBILE1", discountPercent: 10, commissionPercent: 4 } });
  assert.equal(partner.response.status, 201, partner.json.error?.message);
  const partners = await call("GET", "admin/kaarigar?q=MOBILE1&status=active", { token });
  const foundPartner = (partners.json.data as { partners: { id: number; code: string; totalOrders: number; pendingPaise: number; discountBps: number }[] }).partners.find((row) => row.code === "MOBILE1");
  assert.ok(foundPartner);
  assert.equal(foundPartner?.discountBps, 1000);
  assert.equal(foundPartner?.totalOrders, 0);
  const paid = await call("PATCH", `admin/kaarigar/${foundPartner?.id}`, { token, body: { status: "inactive", payoutPaise: 5000, note: "Week payout" } });
  assert.equal(paid.response.status, 200, paid.json.error?.message);
  const ledger = sqlite.prepare("SELECT kind, amount_paise as amount FROM kaarigar_ledger WHERE partner_id = ? AND kind = 'payout'").get(foundPartner?.id) as { kind: string; amount: number };
  assert.equal(ledger.amount, 5000);
  assert.equal((sqlite.prepare("SELECT active FROM kaarigar_partners WHERE id = ?").get(foundPartner?.id) as { active: number }).active, 0);

  const cms = await call("GET", "admin/cms", { token });
  assert.equal(cms.response.status, 200);
  assert.ok((cms.json.data as { pages: { slug: string }[] }).pages.some((page) => page.slug === "privacy"));
  const cmsWrite = await call("PATCH", "admin/cms/about", { token, body: { title: "About Conmart", content: "Materials for the site.", published: true } });
  assert.equal(cmsWrite.response.status, 200, cmsWrite.json.error?.message);
  const cmsId = (cmsWrite.json.data as { page: { id: number } }).page.id;
  const cmsRename = await call("PATCH", `admin/cms/${cmsId}`, { token, body: { title: "About the yard", published: false } });
  assert.equal(cmsRename.response.status, 200);
  const cmsRow = sqlite.prepare("SELECT title, published FROM cms_pages WHERE rowid = ?").get(cmsId) as { title: string; published: number };
  assert.equal(cmsRow.title, "About the yard");
  assert.equal(cmsRow.published, 0);

  const banner = await call("POST", "admin/banners", { token, body: { title: "Kanpur hero", subtitle: "Site delivery", imageUrl: "/uploads/hero.jpg", linkUrl: "/c/cement", sortOrder: 3, city: "kanpur", active: true } });
  assert.equal(banner.response.status, 201, banner.json.error?.message);
  const bannerId = (banner.json.data as { banner: { id: number; citySlug: string } }).banner.id;
  assert.equal((banner.json.data as { banner: { citySlug: string } }).banner.citySlug, "kanpur");
  const bannerPatch = await call("PATCH", `admin/banners/${bannerId}`, { token, body: { title: "Kanpur promo", active: false } });
  assert.equal(bannerPatch.response.status, 200);
  assert.equal((sqlite.prepare("SELECT title, active FROM banners WHERE id = ?").get(bannerId) as { title: string; active: number }).title, "Kanpur promo");
  const banners = await call("GET", "admin/banners", { token });
  assert.ok((banners.json.data as { banners: { id: number }[] }).banners.some((row) => row.id === bannerId));

  const settingsWrite = await call("PATCH", "admin/settings", {
    token,
    body: { acceptOrders: true, maintenanceMode: false, maintenanceMessage: "", payments: { city: "kanpur", cod: true, razorpay: false }, delivery: { city: "kanpur", deliveryBasePaise: 5900 } },
  });
  assert.equal(settingsWrite.response.status, 200, settingsWrite.json.error?.message);
  const settingsData = settingsWrite.json.data as { acceptOrders: boolean; payments: { slug: string; razorpay: boolean; cod: boolean }[]; delivery: { slug: string; deliveryBasePaise: number }[] };
  assert.equal(settingsData.acceptOrders, true);
  assert.equal(settingsData.payments.find((row) => row.slug === "kanpur")?.razorpay, false);
  assert.equal(settingsData.payments.find((row) => row.slug === "kanpur")?.cod, true);
  assert.equal(settingsData.delivery.find((row) => row.slug === "kanpur")?.deliveryBasePaise, 5900);
  const settingsRead = await call("GET", "admin/settings", { token });
  assert.equal(settingsRead.response.status, 200);
  assert.equal((settingsRead.json.data as { acceptOrders: boolean }).acceptOrders, true);
  const forbidden = await call("PATCH", "admin/settings", { token: supportToken, body: { acceptOrders: false } });
  assert.equal(forbidden.response.status, 403);

  const warehouses = await call("GET", "admin/warehouses", { token });
  assert.equal(warehouses.response.status, 200);
  const warehouseData = warehouses.json.data as { cities: { slug: string }[]; stores: { id: number }[]; opsWarehouses: { id: number; storeId: number }[] };
  assert.ok(warehouseData.cities.some((city) => city.slug === "gorakhpur"));
  assert.ok(warehouseData.opsWarehouses.some((row) => row.id === yardData.opsWarehouseId && row.storeId === yardData.storeId));
  assert.ok(warehouseData.stores.some((store) => store.id === yardData.storeId));

  const loggedOut = await call("POST", "admin/auth/logout", { token });
  assert.equal(loggedOut.response.status, 200);
  assert.equal((loggedOut.json.data as { loggedOut: boolean }).loggedOut, true);
  const after = await call("GET", "admin/auth/me", { token });
  assert.equal(after.response.status, 401);
  const session = sqlite.prepare("SELECT id FROM staff_sessions WHERE id = ?").get(token);
  assert.equal(session, undefined);
});

test("rider page hides demo phones, shared PIN, and dev OTP in production", async () => {
  const page = fs.readFileSync(path.join(process.cwd(), "src/app/rider/page.tsx"), "utf8");
  assert.equal(page.includes("9000000001"), false);
  assert.equal(page.includes("PIN 2468"), false);
  assert.equal(page.includes("Create a dev code"), false);
  assert.match(page, /showDemoCredentials\(\)/);

  const previousNode = process.env.NODE_ENV;
  const previousShow = process.env.SHOW_DEMO_CREDENTIALS;
  const { RiderDemoCredentials } = await import("../src/components/rider-demo");
  const { showDemoCredentials } = await import("../src/lib/demo-credentials");
  try {
    setNodeEnv("production");
    process.env.SHOW_DEMO_CREDENTIALS = "1";
    assert.equal(showDemoCredentials(), false);
    const productionHtml = renderToString(createElement(RiderDemoCredentials));
    assert.equal(productionHtml.includes("9000000001"), false);
    assert.equal(productionHtml.includes("9000000002"), false);
    assert.equal(productionHtml.includes("PIN 2468"), false);
    assert.equal(productionHtml.includes("Create a dev code"), false);

    setNodeEnv("development");
    delete process.env.SHOW_DEMO_CREDENTIALS;
    assert.equal(showDemoCredentials(), false);
    const hiddenHtml = renderToString(createElement(RiderDemoCredentials));
    assert.equal(hiddenHtml.includes("Create a dev code"), false);

    process.env.SHOW_DEMO_CREDENTIALS = "1";
    assert.equal(showDemoCredentials(), true);
    const shownHtml = renderToString(createElement(RiderDemoCredentials));
    assert.match(shownHtml, /9000000001/);
    assert.match(shownHtml, /PIN 2468/);
    assert.match(shownHtml, /Create a dev code/);
  } finally {
    setNodeEnv(previousNode);
    if (previousShow === undefined) delete process.env.SHOW_DEMO_CREDENTIALS;
    else process.env.SHOW_DEMO_CREDENTIALS = previousShow;
  }
});
