import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("checkout recomputes price, coupon, stock and pincode ETA from the database", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getDb } = await import("../src/lib/db/index");
  const { prepareCheckout } = await import("../src/lib/checkout");
  const { lookupPin } = await import("../src/lib/read");
  const { quote } = await import("../src/lib/pricing");
  const schema = await import("../src/lib/db/schema");
  bootstrap();
  const near = lookupPin("226010");
  assert.equal(near.status, "ok");
  if (near.status !== "ok") return;
  assert.equal(near.timing, "45 minutes");
  const mid = lookupPin("226021");
  assert.equal(mid.status, "ok");
  if (mid.status !== "ok") return;
  assert.equal(mid.timing, "60 minutes");
  assert.equal(lookupPin("208001").status, "soon");
  assert.equal(lookupPin("560001").status, "unknown");

  const db = getDb();
  const pricedIds = new Set(
    db.select().from(schema.products).all().filter((row) => row.listing !== "custom").map((row) => row.id),
  );
  const variant = db
    .select()
    .from(schema.variants)
    .all()
    .find((row) => pricedIds.has(row.productId) && row.pricePaise >= 30000 && row.pricePaise <= 80000);
  assert.ok(variant);
  if (!variant) return;
  db.insert(schema.carts).values({ id: "cart-test", updatedAt: new Date().toISOString() }).run();
  db.insert(schema.cartItems).values({ cartId: "cart-test", variantId: variant.id, qty: 2 }).run();
  const prepared = prepareCheckout({ cartId: "cart-test", pinRaw: "226010", couponCode: "YUSUF50" });
  assert.equal(prepared.ok, true);
  if (!prepared.ok) return;
  assert.equal(prepared.lines[0].unitPaise, variant.pricePaise);
  assert.equal(prepared.coupon?.code, "YUSUF50");
  const priced = quote({
    lines: prepared.lines.map((line) => ({
      unitPaise: line.unitPaise,
      qty: line.qty,
      gstRateBps: line.gstRateBps,
      weightGrams: line.weightGrams,
    })),
    coupon: prepared.coupon?.spec || null,
    city: prepared.pin.charge,
    distanceKm: prepared.pin.distanceKm,
    deliveryGstBps: 1800,
  });
  assert.equal(priced.ok, true);
  if (!priced.ok) return;
  assert.equal(prepared.quote.totalPaise, priced.totalPaise);
  assert.equal(prepared.quote.discountPaise, Math.round((variant.pricePaise * 2 * 150) / 10000));
  assert.equal(prepared.quote.subtotalPaise, variant.pricePaise * 2);
  const { suggestCatalog } = await import("../src/lib/search-suggest");
  const cement = suggestCatalog("siment", "lucknow");
  assert.ok(cement.products.some((product) => /cement/i.test(product.title)) || cement.categories.some((category) => /cement/i.test(category.name)));
  const asian = suggestCatalog("asian", "lucknow");
  assert.ok(asian.products.some((product) => /asian/i.test(`${product.title} ${product.brand}`)));
  assert.ok(asian.products[0].pricePaise > 0);
});
