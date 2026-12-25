import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { validateCheckoutFields, looksLikeRawValidation } from "../src/lib/checkout-validate";
import { checkoutText } from "../src/lib/checkout-copy";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-addr-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.SANDBOX_ORDERS = "true";
process.env.TEST_PHONE_NUMBERS = "9810000099,9810000088,9810000071,9810000072";
process.env.TEST_OTP_CODE = "424242";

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
  const body = (await verified.json()) as { data: { token: string; customer: { id: number } } };
  return body.data;
}

test("checkout validation maps raw zod pin errors to friendly field messages", () => {
  const bad = validateCheckoutFields({ name: "A", phone: "123", email: "nope", address: "short", pincode: "", payment: "cod" });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.equal(bad.fieldErrors.pincode, "Enter a valid 6-digit pincode");
  assert.equal(looksLikeRawValidation("Invalid string: must match pattern /^[1-9]\\d{5}$/"), true);
  assert.equal(JSON.stringify(bad).includes("must match pattern"), false);
  assert.equal(checkoutText("hinglish", "err_pincode"), "Sahi 6-digit pincode daalein");
  const hindi = validateCheckoutFields({ name: "Site Lead", phone: "9810000099", address: "12 Gomti Nagar site", pincode: "12", payment: "cod" }, { lang: "hi" });
  assert.equal(hindi.ok, false);
  if (!hindi.ok) assert.match(hindi.fieldErrors.pincode || "", /पिनकोड/);
});

test("guest phone lookup returns no saved customer data", async () => {
  const { sqlite, handleV1 } = await ready;
  const session = await login(handleV1, "9810000099");
  sqlite.prepare("UPDATE customers SET name = 'Secret Name', email = 'secret@example.com', gstin = '09AAAAA0000A1Z5' WHERE id = ?").run(session.customer.id);
  const created = await handleV1(
    new Request("http://127.0.0.1/api/v1/me/addresses", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Secret Name", phone: "9810000099", address: "12 Hidden Street Gomti", pincode: "226010", label: "Home" }),
    }),
    ["me", "addresses"],
  );
  assert.equal(created.status, 201);
  const { guestPrefillForPhone, checkoutPrefill } = await import("../src/lib/saved-addresses");
  assert.deepEqual(guestPrefillForPhone("9810000099"), { name: "", email: "", gstin: "", addresses: [] });
  assert.deepEqual(checkoutPrefill({ phone: "9810000099" }), { authenticated: false, profile: null, addresses: [] });
  const quote = await handleV1(
    new Request("http://127.0.0.1/api/v1/checkout/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pincode: "226010", phone: "9810000099" }) }),
    ["checkout", "quote"],
  );
  const quoteBody = (await quote.json()) as { data: { profile: unknown; addresses: unknown[] } };
  assert.equal(quoteBody.data.profile, null);
  assert.deepEqual(quoteBody.data.addresses, []);
  const me = await handleV1(new Request("http://127.0.0.1/api/v1/auth/me"), ["auth", "me"]);
  assert.equal(me.status, 401);
});

test("OTP user sees only their own addresses and profile", async () => {
  const { handleV1 } = await ready;
  const first = await login(handleV1, "9810000099");
  const second = await login(handleV1, "9810000088");
  const mine = await handleV1(new Request("http://127.0.0.1/api/v1/auth/me", { headers: { authorization: `Bearer ${first.token}` } }), ["auth", "me"]);
  const mineBody = (await mine.json()) as { data: { profile: { name: string }; addresses: { address: string }[] } };
  assert.equal(mineBody.data.profile.name, "Secret Name");
  assert.equal(mineBody.data.addresses.some((row) => row.address.includes("Hidden")), true);
  const other = await handleV1(new Request("http://127.0.0.1/api/v1/me/addresses", { headers: { authorization: `Bearer ${second.token}` } }), ["me", "addresses"]);
  const otherBody = (await other.json()) as { addresses: { address: string }[] };
  assert.equal(otherBody.addresses.some((row) => row.address.includes("Hidden")), false);
});

test("address CRUD requires auth and hides another customer's id", async () => {
  const { handleV1 } = await ready;
  const unauth = await handleV1(new Request("http://127.0.0.1/api/v1/me/addresses"), ["me", "addresses"]);
  assert.equal(unauth.status, 401);
  const owner = await login(handleV1, "9810000099");
  const stranger = await login(handleV1, "9810000088");
  const listed = await handleV1(new Request("http://127.0.0.1/api/v1/me/addresses", { headers: { authorization: `Bearer ${owner.token}` } }), ["me", "addresses"]);
  const listedBody = (await listed.json()) as { addresses: { id: number }[]; max: number };
  assert.equal(listedBody.max, 10);
  const id = listedBody.addresses[0]?.id;
  assert.ok(id);
  const stolen = await handleV1(new Request(`http://127.0.0.1/api/v1/me/addresses/${id}`, { method: "PATCH", headers: { authorization: `Bearer ${stranger.token}`, "content-type": "application/json" }, body: JSON.stringify({ landmark: "Gate" }) }), ["me", "addresses", String(id)]);
  assert.equal(stolen.status, 404);
  const patched = await handleV1(new Request(`http://127.0.0.1/api/v1/me/addresses/${id}`, { method: "PATCH", headers: { authorization: `Bearer ${owner.token}`, "content-type": "application/json" }, body: JSON.stringify({ landmark: "Near park" }) }), ["me", "addresses", String(id)]);
  assert.equal(patched.status, 200);
  const invalid = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", {
      method: "POST",
      headers: { authorization: `Bearer ${owner.token}`, "content-type": "application/json", "x-conmart-lang": "hinglish" },
      body: JSON.stringify({ name: "S", phone: "9810000099", address: "short", pincode: "", payment: "cod", lines: [{ variantId: 1, qty: 1 }] }),
    }),
    ["orders"],
  );
  assert.equal(invalid.status, 400);
  const invalidBody = (await invalid.json()) as { code: string; fieldErrors: { pincode?: string }; error: string };
  assert.equal(invalidBody.code, "VALIDATION");
  assert.equal(invalidBody.fieldErrors.pincode, "Sahi 6-digit pincode daalein");
  assert.equal(String(invalidBody.error).includes("must match pattern"), false);
  const closedPin = await handleV1(
    new Request("http://127.0.0.1/api/v1/checkout/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pincode: "208001" }) }),
    ["checkout", "quote"],
  );
  assert.equal(closedPin.status, 422);
  const closedBody = (await closedPin.json()) as { code: string; fieldErrors: { pincode: string } };
  assert.equal(closedBody.code, "PIN_NOT_SERVICEABLE");
});

test("nearest pincode uses stored centres and a missing cart pin is not a raw validation error", async () => {
  await ready;
  const { nearestPincode } = await import("../src/lib/nearest-pin");
  const found = nearestPincode(26.8566, 80.9762);
  assert.ok(found);
  assert.equal(found?.pincode, "226010");
  assert.equal(found?.pin.status, "ok");
  assert.equal(checkoutText("hinglish", "delivery_pending"), "Delivery charge: pincode chunne par dikhega");
  const { localizedTiming, displayAddressLabel, storedAddressLabel } = await import("../src/lib/checkout-copy");
  assert.equal(localizedTiming("hi", "45 minutes"), "45 मिनट");
  assert.equal(localizedTiming("hinglish", "45 minutes"), "45 min");
  assert.equal(displayAddressLabel("hi", "Home"), "घर");
  assert.equal(displayAddressLabel("hi", "Work"), "काम");
  assert.equal(storedAddressLabel("घर"), "Home");
  assert.equal(checkoutText("hinglish", "err_pincode"), "Sahi 6-digit pincode daalein");
  const cors = await (await import("../src/lib/v1/router")).handleV1(
    new Request("http://127.0.0.1/api/v1/health", { method: "OPTIONS", headers: { origin: "https://conmart-customer-app.onrender.com" } }),
    ["health"],
  );
  assert.match(cors.headers.get("access-control-allow-headers") || "", /X-Conmart-Lang/);
});

test("Lucknow locations resolve to serviceable 226 pincodes, not a far city", async () => {
  const { sqlite } = await ready;
  const { nearestPincode } = await import("../src/lib/nearest-pin");
  const points = [
    ["Hazratganj", 26.85, 80.94],
    ["Gomti Nagar", 26.85, 81.0],
    ["Aliganj", 26.89, 80.94],
  ] as const;
  for (const [name, lat, lon] of points) {
    const found = nearestPincode(lat, lon);
    assert.ok(found, name);
    assert.match(found?.pincode || "", /^226\d{3}$/, name);
    assert.equal(found?.citySlug, "lucknow", name);
    assert.equal(found?.pin.status, "ok", name);
  }
  assert.equal(nearestPincode(28.6139, 77.209), null);
});

test("empty profile name save and first order finish without hanging", async () => {
  const { handleV1, sqlite } = await ready;
  const session = await login(handleV1, "9810000071");
  sqlite.prepare("UPDATE customers SET name = '' WHERE id = ?").run(session.customer.id);
  const started = Date.now();
  const patched = await handleV1(
    new Request("http://127.0.0.1/api/v1/me/profile", {
      method: "PATCH",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "First Buyer" }),
    }),
    ["me", "profile"],
  );
  assert.equal(patched.status, 200);
  const patchedBody = (await patched.json()) as { profile: { name: string } };
  assert.equal(patchedBody.profile.name, "First Buyer");
  sqlite.prepare("UPDATE customers SET name = '' WHERE id = ?").run(session.customer.id);
  const ordered = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        name: "First Buyer",
        phone: "9810000071",
        address: "12 Hazratganj Market Road",
        pincode: "226001",
        payment: "cod",
        lines: [{ variantId: 1, qty: 2 }],
      }),
    }),
    ["orders"],
  );
  assert.equal(ordered.status, 201);
  const me = await handleV1(new Request("http://127.0.0.1/api/v1/auth/me", { headers: { authorization: `Bearer ${session.token}` } }), ["auth", "me"]);
  const meBody = (await me.json()) as { data: { profile: { name: string } } };
  assert.equal(meBody.data.profile.name, "First Buyer");
  assert.ok(Date.now() - started < 5000);
});

test("saved addresses dedupe on normalised line and pincode, and backfill merges duplicates", async () => {
  const { handleV1, sqlite } = await ready;
  const session = await login(handleV1, "9810000099");
  const first = await handleV1(
    new Request("http://127.0.0.1/api/v1/me/addresses", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Secret Name", phone: "9810000099", address: "12 Gomti Nagar site road", area: "Lucknow", landmark: "Near park", pincode: "226010", label: "Home" }),
    }),
    ["me", "addresses"],
  );
  const second = await handleV1(
    new Request("http://127.0.0.1/api/v1/me/addresses", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Secret Name", phone: "9810000099", address: "12, Gomti  Nagar site road.", area: "Gomti Nagar", landmark: "Near park", pincode: "226010", label: "Home" }),
    }),
    ["me", "addresses"],
  );
  const delhiFirst = await handleV1(
    new Request("http://127.0.0.1/api/v1/me/addresses", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Secret Name", phone: "9810000099", address: "14 Connaught Place Block A", pincode: "110001", label: "Other" }),
    }),
    ["me", "addresses"],
  );
  const delhiAgain = await handleV1(
    new Request("http://127.0.0.1/api/v1/me/addresses", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Secret Name", phone: "9810000099", address: "14, Connaught  Place Block A.", pincode: "110001", label: "Other" }),
    }),
    ["me", "addresses"],
  );
  assert.equal(delhiFirst.status, 201);
  assert.equal(delhiAgain.status, 201);
  assert.equal(second.status, 201);
  const listed = await handleV1(new Request("http://127.0.0.1/api/v1/me/addresses", { headers: { authorization: `Bearer ${session.token}` } }), ["me", "addresses"]);
  const body = (await listed.json()) as { addresses: { address: string; pincode: string }[] };
  const same = body.addresses.filter((row) => row.pincode === "226010" && /gomti nagar site road/i.test(row.address.replace(/[^a-z0-9]+/gi, " ")));
  assert.equal(same.length, 1);
  assert.equal(body.addresses.filter((row) => row.pincode === "110001").length, 1);
  const listedFull = await handleV1(new Request("http://127.0.0.1/api/v1/me/addresses", { headers: { authorization: `Bearer ${session.token}` } }), ["me", "addresses"]);
  const listedFullBody = (await listedFull.json()) as { addresses: { pincode: string; isDefault: boolean; serviceable: boolean }[] };
  const delhi = listedFullBody.addresses.find((row) => row.pincode === "110001");
  const serviceableDefault = listedFullBody.addresses.find((row) => row.isDefault);
  assert.equal(delhi?.isDefault, false);
  assert.equal(serviceableDefault?.serviceable, true);
  assert.equal(first.status, 201);
  const { normalizeAddressKey } = await import("../src/lib/saved-addresses");
  assert.equal(normalizeAddressKey("12, Gomti  Nagar site road.", "226010"), normalizeAddressKey("12 Gomti Nagar site road", "226010"));
  sqlite.prepare("INSERT INTO customer_addresses (customer_id, label, name, phone, line, area, pincode, landmark, city_id, city, is_default, created_at, updated_at) VALUES (?, 'Home', 'Secret Name', '919810000099', '12 Gomti Nagar site road', 'Lucknow', '226010', 'Near park', 1, 'Lucknow', 0, ?, ?)").run(session.customer.id, new Date().toISOString(), new Date().toISOString());
  const { mergeDuplicateAddresses, backfillSavedAddresses } = await import("../src/lib/additive-migrate");
  mergeDuplicateAddresses(sqlite);
  backfillSavedAddresses(sqlite);
  mergeDuplicateAddresses(sqlite);
  const left = sqlite.prepare("SELECT line FROM customer_addresses WHERE customer_id = ? AND pincode = '226010'").all(session.customer.id) as { line: string }[];
  const matched = left.filter((row) => normalizeAddressKey(row.line, "226010") === normalizeAddressKey("12 Gomti Nagar site road", "226010"));
  assert.equal(matched.length, 1);
});

test("saved address migration backfill is idempotent", async () => {
  const { sqlite } = await ready;
  const { ensureAdditive, backfillSavedAddresses } = await import("../src/lib/additive-migrate");
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, email, name, gstin, created_at) VALUES ('919800000001', '', 'Backfill', '', ?)").run(new Date().toISOString()).lastInsertRowid);
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  sqlite.prepare(
    `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, area, pincode, landmark, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
     VALUES ('CM-BF1', 'tok-bf', ?, 'Backfill', '919800000001', ?, '44 Backfill Road Site', 'Gomti', '226010', 'Park', 'placed', 'cod', 'pending', 10000, 10000, ?, ?)`,
  ).run(customerId, city.id, new Date().toISOString(), new Date().toISOString());
  backfillSavedAddresses(sqlite);
  backfillSavedAddresses(sqlite);
  ensureAdditive(sqlite);
  const rows = sqlite.prepare("SELECT line, is_default as isDefault FROM customer_addresses WHERE customer_id = ?").all(customerId) as { line: string; isDefault: number }[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].line, "44 Backfill Road Site");
  assert.equal(rows[0].isDefault, 1);
});

test("deleted addresses stay deleted after boot backfill", async () => {
  const { handleV1, sqlite } = await ready;
  const session = await login(handleV1, "9810000072");
  const created = await handleV1(
    new Request("http://127.0.0.1/api/v1/me/addresses", {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Delete Me", phone: "9810000072", address: "19 Deleted Address Road", pincode: "226010", label: "Home" }),
    }),
    ["me", "addresses"],
  );
  const createdBody = (await created.json()) as { address: { id: number } };
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  sqlite.prepare(
    `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, area, pincode, landmark, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
     VALUES ('CM-DEL1', 'tok-del', ?, 'Delete Me', '919810000072', ?, '19 Deleted Address Road', 'Gomti', '226010', '', 'placed', 'cod', 'pending', 10000, 10000, ?, ?)`,
  ).run(session.customer.id, city.id, new Date().toISOString(), new Date().toISOString());
  const removed = await handleV1(
    new Request(`http://127.0.0.1/api/v1/me/addresses/${createdBody.address.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${session.token}` },
    }),
    ["me", "addresses", String(createdBody.address.id)],
  );
  assert.equal(removed.status, 200);
  const { ensureAdditive, backfillSavedAddresses } = await import("../src/lib/additive-migrate");
  backfillSavedAddresses(sqlite);
  ensureAdditive(sqlite);
  backfillSavedAddresses(sqlite);
  const listed = await handleV1(new Request("http://127.0.0.1/api/v1/me/addresses", { headers: { authorization: `Bearer ${session.token}` } }), ["me", "addresses"]);
  const listedBody = (await listed.json()) as { addresses: { address: string }[] };
  assert.equal(listedBody.addresses.some((row) => row.address.includes("Deleted Address")), false);
});
