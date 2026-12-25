import assert from "node:assert/strict";
import test from "node:test";
import { splitDescription } from "../src/lib/html";
import { formatInr, parseRupees } from "../src/lib/money";
import { allowedTargets, can } from "../src/lib/permissions";
import { deliveryFee, gstFromInclusive, quote } from "../src/lib/pricing";
import { parseCsv } from "../src/lib/tabular";
import { hashPassword, verifyPassword } from "../src/lib/passwords";
import { httpsRedirect, razorpaySignature, signaturesMatch } from "../src/lib/security";
import { totpCode, verifyTotp } from "../src/lib/totp";
import { normalizePhone } from "../src/lib/phone";

const city = {
  minOrderPaise: 49900,
  deliveryBasePaise: 4900,
  freeDeliveryAbovePaise: 149900,
  perKmPaise: 1000,
  includedKm: 5,
  perKgPaise: 500,
  surgePercent: 0,
};

test("percent coupon matches the partner 1.5 percent example", () => {
  const result = quote({
    lines: [{ unitPaise: 1_000_000, qty: 1, gstRateBps: 1800, weightGrams: 0 }],
    coupon: { type: "percent", value: 150, minOrderPaise: 0, maxDiscountPaise: null },
    city: { ...city, freeDeliveryAbovePaise: null },
    distanceKm: 3,
    deliveryGstBps: 0,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.discountPaise, 15000);
  assert.equal(result.deliveryPaise, 4900);
  assert.equal(result.totalPaise, 1_000_000 - 15000 + 4900);
});

test("flat coupon, delivery fee above the old threshold, min order and surge", () => {
  const below = quote({
    lines: [{ unitPaise: 10000, qty: 1, gstRateBps: 1800, weightGrams: 0 }],
    coupon: null,
    city,
    distanceKm: 3,
    deliveryGstBps: 1800,
  });
  assert.equal(below.ok, false);

  const free = quote({
    lines: [{ unitPaise: 200000, qty: 1, gstRateBps: 1800, weightGrams: 0 }],
    coupon: { type: "flat", value: 5000, minOrderPaise: 0, maxDiscountPaise: null },
    city,
    distanceKm: 3,
    deliveryGstBps: 1800,
  });
  assert.equal(free.ok, true);
  if (!free.ok) return;
  assert.equal(free.discountPaise, 5000);
  assert.equal(free.deliveryPaise, 4900);

  const surged = deliveryFee({
    subtotalPaise: 200000,
    weightGrams: 2500,
    distanceKm: 8,
    city: { ...city, surgePercent: 10 },
  });
  assert.equal(surged, Math.round((4900 + 3 * 1000 + 3 * 500) * 1.1));
});

test("gst is extracted from an inclusive price", () => {
  const tax = gstFromInclusive(11800, 1800);
  assert.equal(tax, 1800);
  assert.equal(formatInr(103000), "₹1,030");
  assert.equal(parseRupees("₹1,030.50"), 103050);
});

test("description summary is separated from the long details", () => {
  const split = splitDescription(
    '<div class="conmart-pdp-summary"><p>Brand: UltraTech OPC 53 for slabs.</p></div><details><summary>Full product details</summary><p>Use within 30 minutes of mixing.</p></details>',
  );
  assert.match(split.summary, /UltraTech/);
  assert.match(split.detailsHtml, /30 minutes/);
});

test("roles cannot skip the order flow", () => {
  assert.equal(can("owner", "cities.manage"), true);
  assert.equal(can("support", "cities.manage"), false);
  assert.deepEqual(allowedTargets("placed", "rider"), []);
  assert.deepEqual(allowedTargets("confirmed", "rider"), ["out_for_delivery"]);
  assert.ok(allowedTargets("placed", "support").includes("confirmed"));
  assert.ok(allowedTargets("placed", "store_manager").includes("cancelled"));
});

test("argon2 passwords and totp stay on the server", () => {
  const stored = hashPassword("conmart-local");
  assert.equal(stored.startsWith("$argon2id$"), true);
  assert.equal(verifyPassword("conmart-local", stored), true);
  assert.equal(verifyPassword("wrong-password", stored), false);
  const secret = "JBSWY3DPEHPK3PXP";
  const code = totpCode(secret, 1_700_000_000_000);
  assert.equal(verifyTotp(secret, code, 1_700_000_000_000), true);
  assert.equal(verifyTotp(secret, "000000", 1_700_000_000_000), false);
});

test("https redirect and razorpay signatures", () => {
  const previous = process.env.ENV;
  process.env.ENV = "production";
  assert.equal(httpsRedirect("http", "conmart.in", "/cart"), "https://conmart.in/cart");
  assert.equal(httpsRedirect("https", "conmart.in", "/cart"), null);
  process.env.ENV = previous;
  const body = "order_1|pay_1";
  const sig = razorpaySignature(body, "secret");
  assert.equal(signaturesMatch(sig, sig), true);
  assert.equal(signaturesMatch(sig, "nope"), false);
});

test("phone and csv columns", () => {
  assert.equal(normalizePhone("9876543210"), "919876543210");
  assert.equal(normalizePhone("12345"), null);
  const rows = parseCsv('sku,name,price\n"CEM-1","OPC, 53",420\n');
  assert.equal(rows[0].sku, "CEM-1");
  assert.equal(rows[0].name, "OPC, 53");
  assert.equal(rows[0].price, "420");
});
