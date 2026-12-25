import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-kaarigar-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.SANDBOX_ORDERS = "true";
process.env.TEST_PHONE_NUMBERS = "9810000888";
process.env.TEST_OTP_CODE = "424242";
process.env.APP_BASE_URL = "https://shop.example.test";

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  const db = await import("../src/lib/db/index");
  const sqlite = db.getSqlite();
  sqlite
    .prepare(
      "INSERT INTO kaarigar_partners (name, phone, city_id, code, discount_bps, commission_bps, active, created_at) VALUES ('Ramesh Mistri', '919811100001', NULL, 'RAMESH', 150, 100, 1, ?)",
    )
    .run(new Date().toISOString());
  sqlite.prepare("INSERT INTO coupons (code, type, value, min_order_paise, active, used_count) VALUES ('RAMESH', 'percent', 150, 0, 1, 0)").run();
  sqlite.prepare("INSERT INTO coupons (code, type, value, min_order_paise, active, used_count) VALUES ('SAVE10', 'percent', 1000, 0, 1, 0)").run();
  return { sqlite };
})();

async function stockedVariant() {
  const { sqlite } = await ready;
  return sqlite
    .prepare(
      `SELECT v.id as id, COALESCE(cp.price_paise, v.price_paise) as price
       FROM variants v
       JOIN products p ON p.id = v.product_id
       JOIN inventory i ON i.variant_id = v.id
       LEFT JOIN city_prices cp ON cp.variant_id = v.id
       WHERE p.enabled = 1 AND p.listing != 'custom' AND i.qty >= 6 AND v.price_paise >= 20000
       LIMIT 1`,
    )
    .get() as { id: number; price: number };
}

test("quote creation stores an unguessable token and live 1.5% prices", async () => {
  const { sqlite } = await ready;
  const { findActivePartnerByCode, createQuote, publicQuote } = await import("../src/lib/kaarigar");
  const partner = findActivePartnerByCode("RAMESH");
  assert.ok(partner);
  const variant = await stockedVariant();
  const created = createQuote({
    partner: partner!,
    items: [{ variantId: variant.id, qty: 2 }],
    customerName: "Site owner",
    customerPhone: "9822233344",
    siteNote: "Gomti Nagar site",
    pincode: "226010",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.match(created.quote.token, /^[a-f0-9]{32}$/);
  assert.equal(created.quote.sharePath, `/q/${created.quote.token}`);
  const expectedDiscount = Math.round((variant.price * 2 * 150) / 10000);
  assert.equal(created.quote.subtotalPaise, variant.price * 2);
  assert.equal(created.quote.discountPaise, expectedDiscount);
  const opened = publicQuote(created.quote.token);
  assert.equal(opened?.status, "opened");
  const row = sqlite.prepare("SELECT status FROM kaarigar_quotes WHERE token = ?").get(created.quote.token) as { status: string };
  assert.equal(row.status, "opened");
});

test("quote attribution applies 1.5% on item subtotal and does not stack with a better coupon", async () => {
  await ready;
  const { findActivePartnerByCode, createQuote, setCartAttribution } = await import("../src/lib/kaarigar");
  const { prepareCheckout } = await import("../src/lib/checkout");
  const { getDb } = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const partner = findActivePartnerByCode("RAMESH")!;
  const variant = await stockedVariant();
  const created = createQuote({ partner, items: [{ variantId: variant.id, qty: 2 }], pincode: "226010" });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const db = getDb();
  db.insert(schema.carts).values({ id: "cart-k", updatedAt: new Date().toISOString() }).run();
  db.insert(schema.cartItems).values({ cartId: "cart-k", variantId: variant.id, qty: 2 }).run();
  setCartAttribution("cart-k", { code: "RAMESH", quoteToken: created.quote.token });
  const attributed = prepareCheckout({ cartId: "cart-k", pinRaw: "226010", couponCode: "", quoteToken: created.quote.token });
  assert.equal(attributed.ok, true);
  if (!attributed.ok) return;
  const kaarigarOff = Math.round((variant.price * 2 * 150) / 10000);
  assert.equal(attributed.quote.discountPaise, kaarigarOff);
  assert.equal(attributed.discountPick.kaarigarDiscountPaise, kaarigarOff);
  assert.equal(attributed.quote.deliveryPaise > 0, true);
  assert.equal(attributed.quote.totalPaise, attributed.quote.subtotalPaise - kaarigarOff + attributed.quote.deliveryPaise);
  const stacked = prepareCheckout({ cartId: "cart-k", pinRaw: "226010", couponCode: "SAVE10", quoteToken: created.quote.token });
  assert.equal(stacked.ok, true);
  if (!stacked.ok) return;
  const couponOff = Math.round((variant.price * 2 * 1000) / 10000);
  assert.equal(couponOff > kaarigarOff, true);
  assert.equal(stacked.quote.discountPaise, couponOff);
  assert.equal(stacked.discountPick.applied, "coupon");
  assert.equal(stacked.discountPick.kaarigarDiscountPaise, 0);
  assert.equal(stacked.attribution?.partner.code, "RAMESH");
});

test("checkout stores attribution, pending commission, skips self and test orders, then approves and reverses", async () => {
  const { sqlite } = await ready;
  const { findActivePartnerByCode, createQuote } = await import("../src/lib/kaarigar");
  const { createApiOrder } = await import("../src/lib/api-orders");
  const { approveCommissionOnDelivery, reverseCommission } = await import("../src/lib/kaarigar");
  const partner = findActivePartnerByCode("RAMESH")!;
  const variant = await stockedVariant();
  const created = createQuote({ partner, items: [{ variantId: variant.id, qty: 2 }], pincode: "226010" });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const placed = await createApiOrder({
    name: "Quote Buyer",
    phone: "9822200001",
    address: "12 Hazratganj Market Road",
    pincode: "226010",
    payment: "cod",
    quoteToken: created.quote.token,
    lines: [{ variantId: variant.id, qty: 2 }],
  });
  assert.equal(placed.ok, true, placed.ok ? "" : placed.error);
  if (!placed.ok) return;
  const kaarigarOff = Math.round((variant.price * 2 * 150) / 10000);
  assert.equal(placed.kaarigarDiscountPaise, kaarigarOff);
  assert.deepEqual(placed.kaarigar, { name: "Ramesh Mistri", code: "RAMESH" });
  const order = sqlite.prepare("SELECT kaarigar_code as code, kaarigar_quote_id as quoteId, discount_paise as discount, delivery_paise as delivery FROM orders WHERE id = ?").get(placed.orderId) as {
    code: string;
    quoteId: number;
    discount: number;
    delivery: number;
  };
  assert.equal(order.code, "RAMESH");
  assert.equal(order.discount, kaarigarOff);
  assert.ok(order.delivery > 0);
  const pending = sqlite.prepare("SELECT status, amount_paise as amount FROM kaarigar_ledger WHERE order_id = ? AND kind = 'commission'").get(placed.orderId) as { status: string; amount: number };
  const expectedCommission = Math.round(((variant.price * 2 - kaarigarOff) * 100) / 10000);
  assert.equal(pending.status, "pending");
  assert.equal(pending.amount, expectedCommission);

  sqlite.prepare("UPDATE orders SET status = 'delivered' WHERE id = ?").run(placed.orderId);
  approveCommissionOnDelivery(placed.orderId);
  const approved = sqlite.prepare("SELECT status, amount_paise as amount FROM kaarigar_ledger WHERE order_id = ? AND kind = 'commission'").get(placed.orderId) as { status: string; amount: number };
  assert.equal(approved.status, "approved");
  reverseCommission(placed.orderId, "Returned");
  const reversed = sqlite.prepare("SELECT status, amount_paise as amount FROM kaarigar_ledger WHERE order_id = ? AND kind = 'commission'").get(placed.orderId) as { status: string; amount: number };
  assert.equal(reversed.status, "reversed");
  assert.equal(reversed.amount, 0);

  const self = await createApiOrder({
    name: "Ramesh Mistri",
    phone: "9811100001",
    address: "12 Hazratganj Market Road",
    pincode: "226010",
    payment: "cod",
    kaarigarCode: "RAMESH",
    lines: [{ variantId: variant.id, qty: 2 }],
  });
  assert.equal(self.ok, true, self.ok ? "" : self.error);
  if (!self.ok) return;
  const selfLedger = sqlite.prepare("SELECT id FROM kaarigar_ledger WHERE order_id = ? AND kind = 'commission'").get(self.orderId);
  assert.equal(selfLedger, undefined);

  const testOrder = await createApiOrder({
    name: "Test Buyer",
    phone: "9810000888",
    address: "12 Hazratganj Market Road",
    pincode: "226010",
    payment: "cod",
    kaarigarCode: "RAMESH",
    lines: [{ variantId: variant.id, qty: 2 }],
  });
  assert.equal(testOrder.ok, true, testOrder.ok ? "" : testOrder.error);
  if (!testOrder.ok) return;
  const testFlag = sqlite.prepare("SELECT is_test as isTest FROM orders WHERE id = ?").get(testOrder.orderId) as { isTest: number };
  assert.equal(testFlag.isTest, 1);
  const testLedger = sqlite.prepare("SELECT id FROM kaarigar_ledger WHERE order_id = ? AND kind = 'commission'").get(testOrder.orderId);
  assert.equal(testLedger, undefined);
});

test("API contract covers quote fetch, cart load, referral, checkout attribution, and ledger", async () => {
  await ready;
  const { handleV1 } = await import("../src/lib/v1/router");
  const { requestCustomerOtp, verifyCustomerOtp } = await import("../src/lib/customer-api");
  const { findActivePartnerByCode, createQuote } = await import("../src/lib/kaarigar");
  const partner = findActivePartnerByCode("RAMESH")!;
  const variant = await stockedVariant();
  const created = createQuote({ partner, items: [{ variantId: variant.id, qty: 2 }], pincode: "226010" });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const publicQuote = await handleV1(new Request(`http://local/api/v1/quotes/${created.quote.token}`), ["quotes", created.quote.token]);
  const publicBody = await publicQuote.json();
  assert.equal(publicBody.ok, true);
  assert.equal(publicBody.data.quote.kaarigar.code, "RAMESH");
  assert.equal(typeof publicBody.data.quote.discountPaise, "number");

  const cartLoad = await handleV1(
    new Request(`http://local/api/v1/quotes/${created.quote.token}/cart`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pincode: "226010" }),
    }),
    ["quotes", created.quote.token, "cart"],
  );
  const cartBody = await cartLoad.json();
  assert.equal(cartBody.ok, true);
  assert.equal(cartBody.data.kaarigarCode, "RAMESH");
  assert.equal(cartBody.data.quoteToken, created.quote.token);

  const otp = requestCustomerOtp("9811100001");
  assert.equal(otp.ok, true);
  const verified = verifyCustomerOtp("9811100001", otp.ok && otp.devCode ? otp.devCode : "");
  assert.equal(verified.ok, true);
  if (!verified.ok) return;
  const auth = { authorization: `Bearer ${verified.token}`, "content-type": "application/json" };

  const me = await handleV1(new Request("http://local/api/v1/kaarigar/me", { headers: auth }), ["kaarigar", "me"]);
  const meBody = await me.json();
  assert.equal(meBody.ok, true);
  assert.equal(meBody.data.partner.code, "RAMESH");

  const listed = await handleV1(new Request("http://local/api/v1/kaarigar/quotes", { headers: auth }), ["kaarigar", "quotes"]);
  const listedBody = await listed.json();
  assert.equal(listedBody.ok, true);
  assert.ok(listedBody.data.quotes.length >= 1);

  const ledger = await handleV1(new Request("http://local/api/v1/kaarigar/ledger", { headers: auth }), ["kaarigar", "ledger"]);
  const ledgerBody = await ledger.json();
  assert.equal(ledgerBody.ok, true);
  assert.equal(typeof ledgerBody.data.totals.pendingPaise, "number");
  assert.equal(typeof ledgerBody.data.totals.approvedPaise, "number");
  assert.equal(typeof ledgerBody.data.totals.paidPaise, "number");

  const quotePrice = await handleV1(
    new Request("http://local/api/v1/checkout/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cartId: cartBody.data.cartId, pincode: "226010", quoteToken: created.quote.token }),
    }),
    ["checkout", "quote"],
  );
  const quotePriceBody = await quotePrice.json();
  assert.equal(quotePriceBody.ok, true, JSON.stringify(quotePriceBody));
  assert.equal(quotePriceBody.data.kaarigar?.code, "RAMESH", JSON.stringify(quotePriceBody.data));
  assert.ok(quotePriceBody.data.kaarigarDiscountPaise > 0);

  const referral = await handleV1(new Request("http://local/api/v1/k/RAMESH?pincode=226010"), ["k", "RAMESH"]);
  const referralBody = await referral.json();
  assert.equal(referralBody.ok, true);
  assert.equal(referralBody.data.kaarigar.code, "RAMESH");
});

test("Kaarigar discount applies before wallet pays the remaining due, and cancel reverses commission", async () => {
  const { sqlite } = await ready;
  const { findActivePartnerByCode } = await import("../src/lib/kaarigar");
  const { createApiOrder } = await import("../src/lib/api-orders");
  const { postWalletEntry, walletBalancePaise } = await import("../src/lib/wallet");
  const { cancelOrderRecord } = await import("../src/lib/admin-phase1");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("wallet_enabled", "true");
  const partner = findActivePartnerByCode("RAMESH")!;
  const variant = await stockedVariant();
  const phone = "9822200099";
  sqlite.prepare("INSERT INTO customers (phone, email, name, gstin, created_at) VALUES (?, '', 'Wallet Kaarigar Buyer', '', ?)").run(`91${phone}`, new Date().toISOString());
  const customerId = (sqlite.prepare("SELECT id FROM customers WHERE phone = ?").get(`91${phone}`) as { id: number }).id;
  const credited = postWalletEntry({
    customerId,
    type: "credit",
    amountPaise: 20000,
    reason: "admin_adjust",
    note: "seed wallet",
    idempotencyKey: "kaarigar-wallet-seed",
  });
  assert.equal(credited.ok, true);
  const placed = await createApiOrder({
    customerId,
    name: "Wallet Kaarigar Buyer",
    phone,
    address: "12 Hazratganj Market Road",
    pincode: "226010",
    payment: "cod",
    kaarigarCode: partner.code,
    useWallet: true,
    lines: [{ variantId: variant.id, qty: 2 }],
  });
  assert.equal(placed.ok, true, placed.ok ? "" : placed.error);
  if (!placed.ok) return;
  const kaarigarOff = Math.round((variant.price * 2 * 150) / 10000);
  assert.equal(placed.kaarigarDiscountPaise, kaarigarOff);
  const order = sqlite.prepare("SELECT total_paise as total, discount_paise as discount, wallet_paid_paise as walletPaid, delivery_paise as delivery FROM orders WHERE id = ?").get(placed.orderId) as {
    total: number;
    discount: number;
    walletPaid: number;
    delivery: number;
  };
  assert.equal(order.discount, kaarigarOff);
  assert.equal(order.total, variant.price * 2 - kaarigarOff + order.delivery);
  assert.equal(placed.duePaise, Math.max(0, order.total - placed.walletPaidPaise));
  assert.ok(placed.walletPaidPaise > 0);
  assert.equal(placed.walletPaidPaise, Math.min(20000, order.total));
  assert.equal(walletBalancePaise(customerId), 20000 - placed.walletPaidPaise);
  const pending = sqlite.prepare("SELECT status, amount_paise as amount FROM kaarigar_ledger WHERE order_id = ? AND kind = 'commission'").get(placed.orderId) as { status: string; amount: number };
  assert.equal(pending.status, "pending");
  const cancelled = cancelOrderRecord(placed.orderId, "owner", "Customer cancelled");
  assert.equal(cancelled.ok, true);
  const reversed = sqlite.prepare("SELECT status, amount_paise as amount FROM kaarigar_ledger WHERE order_id = ? AND kind = 'commission'").get(placed.orderId) as { status: string; amount: number };
  assert.equal(reversed.status, "reversed");
  assert.equal(reversed.amount, 0);
});

test("Ask Conmart explains the Kaarigar link program from live percents and does not share a phone", async () => {
  await ready;
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const reply = answerChatQuestion("How does the kaarigar link work?", { lang: "en" });
  assert.match(reply.reply, /1\.5%/);
  assert.match(reply.reply, /\/kaarigar/);
  assert.doesNotMatch(reply.reply, /\+91|8417900834|phone/i);
});
