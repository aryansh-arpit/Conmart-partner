import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-parity-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.SANDBOX_ORDERS = "true";
process.env.TEST_PHONE_NUMBERS = "9810000201";
process.env.TEST_OTP_CODE = "424242";

test("web checkout and API order apply the same coupon total", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getDb, getSqlite } = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const { prepareCheckout } = await import("../src/lib/checkout");
  const { createApiOrder } = await import("../src/lib/api-orders");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  const db = getDb();
  const sqlite = getSqlite();
  const variant = sqlite
    .prepare(
      `SELECT v.id as id, COALESCE(v.price_paise, 0) as price FROM variants v
       JOIN products p ON p.id = v.product_id
       JOIN inventory i ON i.variant_id = v.id
       WHERE p.enabled = 1 AND p.listing != 'custom' AND i.qty >= 4 AND v.price_paise >= 30000
       LIMIT 1`,
    )
    .get() as { id: number; price: number };
  db.insert(schema.carts).values({ id: "cart-parity", updatedAt: new Date().toISOString() }).run();
  db.insert(schema.cartItems).values({ cartId: "cart-parity", variantId: variant.id, qty: 2 }).run();
  const web = prepareCheckout({ cartId: "cart-parity", pinRaw: "226010", couponCode: "YUSUF50" });
  assert.equal(web.ok, true);
  if (!web.ok) return;
  const api = await createApiOrder({
    name: "Parity Buyer",
    phone: "9810000201",
    address: "12 Hazratganj Market Road",
    pincode: "226010",
    payment: "cod",
    coupon: "YUSUF50",
    lines: [{ variantId: variant.id, qty: 2 }],
  });
  assert.equal(api.ok, true, api.ok ? "" : api.error);
  if (!api.ok) return;
  assert.equal(api.totalPaise, web.quote.totalPaise);
  const stored = sqlite.prepare("SELECT discount_paise as discount, coupon_code as coupon, delivery_paise as delivery FROM orders WHERE id = ?").get(api.orderId) as {
    discount: number;
    coupon: string;
    delivery: number;
  };
  assert.equal(stored.coupon, "YUSUF50");
  assert.equal(stored.discount, web.quote.discountPaise);
  assert.equal(stored.delivery, web.quote.deliveryPaise);
  assert.ok(stored.delivery > 0);
});
