import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-checkout-errors-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
delete process.env.ACCEPT_ORDERS;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const errors = await import("../src/lib/checkout-errors");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  return { errors, handleV1 };
})();

const validOrder = {
  name: "Site Lead",
  phone: "9876543210",
  email: "",
  address: "12 Gomti Nagar site road",
  area: "",
  landmark: "",
  gstin: "",
  note: "",
  coupon: "",
  pincode: "226010",
  payment: "cod",
};

describe("checkout error mapping", { concurrency: false }, () => {
  test("maps every checkout field to friendly copy in en, hi, and hinglish", async () => {
    const { errors } = await ready;
    for (const field of errors.CHECKOUT_FIELDS) {
      assert.ok(errors.checkoutFieldMessage(field, "en"));
      assert.ok(errors.checkoutFieldMessage(field, "hi"));
      assert.ok(errors.checkoutFieldMessage(field, "hinglish"));
      assert.doesNotMatch(errors.checkoutFieldMessage(field, "en"), /must match pattern|Invalid string|\^\[/);
    }
    assert.equal(errors.checkoutFieldMessage("pincode", "en"), "Enter a valid 6-digit pincode");
    assert.equal(errors.checkoutFieldMessage("pincode", "hi"), "सही 6 अंकों का पिनकोड डालें");
    assert.equal(errors.checkoutFieldMessage("pincode", "hinglish"), "Sahi 6-digit pincode daalein");
    assert.equal(errors.checkoutFieldMessage("name", "en"), "Enter your name (at least 2 letters)");
    assert.equal(errors.checkoutFieldMessage("phone", "en"), "Enter a valid 10-digit mobile number");
    assert.equal(errors.checkoutFieldMessage("address", "en"), "Enter house/site no. and street (at least 8 characters)");
    const { localizeCheckoutPreview } = await import("../src/lib/i18n");
    assert.equal(localizeCheckoutPreview("en", "Enter a 6-digit pincode we can check."), "Enter a 6-digit pincode we can check.");
    assert.equal(localizeCheckoutPreview("hi", "Enter a 6-digit pincode we can check."), "जाँच के लिए 6 अंकों का पिनकोड डालें।");
    assert.equal(localizeCheckoutPreview("hinglish", "Enter a 6-digit pincode we can check."), "6-digit pincode daalein jise hum check kar sakein.");
  });

  test("empty and short pincode, name, phone, and address never leak zod text", async () => {
    const { errors } = await ready;
    const emptyPin = errors.validateCheckoutFields({ ...validOrder, pincode: "" }, "en", "web");
    assert.equal(emptyPin.ok, false);
    if (emptyPin.ok) return;
    assert.equal(emptyPin.fieldErrors.pincode, "Enter a valid 6-digit pincode");
    assert.doesNotMatch(JSON.stringify(emptyPin), /must match pattern|Invalid string|\^\[1-9]/);

    const shortPin = errors.validateCheckoutFields({ ...validOrder, pincode: "22601" }, "hi", "web");
    assert.equal(shortPin.ok, false);
    if (shortPin.ok) return;
    assert.equal(shortPin.fieldErrors.pincode, "सही 6 अंकों का पिनकोड डालें");

    const badName = errors.validateCheckoutFields({ ...validOrder, name: "A" }, "hinglish", "web");
    assert.equal(badName.ok, false);
    if (badName.ok) return;
    assert.equal(badName.fieldErrors.name, "Apna naam daalein (kam se kam 2 letters)");

    const badPhone = errors.validateCheckoutFields({ ...validOrder, phone: "12345" }, "en", "web");
    assert.equal(badPhone.ok, false);
    if (badPhone.ok) return;
    assert.equal(badPhone.fieldErrors.phone, "Enter a valid 10-digit mobile number");

    const badAddress = errors.validateCheckoutFields({ ...validOrder, address: "short" }, "en", "web");
    assert.equal(badAddress.ok, false);
    if (badAddress.ok) return;
    assert.equal(badAddress.fieldErrors.address, "Enter house/site no. and street (at least 8 characters)");
  });

  test("serviceable, unknown, and invalid pins take the checkout pincode path", async () => {
    const { errors } = await ready;
    const ok = errors.judgeCheckoutPin("226010", "en");
    assert.equal(ok.ok, true);
    const invalid = errors.judgeCheckoutPin("22601", "en");
    assert.equal(invalid.ok, false);
    if (invalid.ok) return;
    assert.equal(invalid.status, 400);
    assert.equal(invalid.code, "VALIDATION");
    assert.equal(invalid.fieldErrors.pincode, "Enter a valid 6-digit pincode");
    const unknown = errors.judgeCheckoutPin("560001", "hinglish");
    assert.equal(unknown.ok, false);
    if (unknown.ok) return;
    assert.equal(unknown.status, 422);
    assert.equal(unknown.code, "PIN_NOT_SERVICEABLE");
    assert.equal(unknown.fieldErrors.pincode, "Is pincode par abhi delivery nahi hai.");
    const soon = errors.judgeCheckoutPin("208001", "en");
    assert.equal(soon.ok, false);
    if (soon.ok) return;
    assert.equal(soon.code, "PIN_NOT_SERVICEABLE");
  });

  test("language prefers X-Conmart-Lang, then cookie, then English", async () => {
    const { errors } = await ready;
    assert.equal(errors.checkoutLangFromRequest(new Request("http://127.0.0.1", { headers: { "X-Conmart-Lang": "hi" } }), "hinglish"), "hi");
    assert.equal(errors.checkoutLangFromRequest(new Request("http://127.0.0.1"), "hinglish"), "hinglish");
    assert.equal(errors.checkoutLangFromRequest(new Request("http://127.0.0.1", { headers: { cookie: "cm_lang=hi" } }), null), "hi");
    assert.equal(errors.checkoutLangFromRequest(new Request("http://127.0.0.1"), null), "en");
  });

  test("api orders and quote return field errors without raw zod text", async () => {
    const { handleV1 } = await ready;
    const badQuote = await handleV1(
      new Request("http://127.0.0.1/api/v1/checkout/quote", {
        method: "POST",
        headers: { "content-type": "application/json", "X-Conmart-Lang": "en" },
        body: JSON.stringify({ pincode: "" }),
      }),
      ["checkout", "quote"],
    );
    assert.equal(badQuote.status, 400);
    const badQuoteBody = (await badQuote.json()) as { ok: boolean; code: string; fieldErrors: { pincode?: string }; error: { message: string } };
    assert.equal(badQuoteBody.ok, false);
    assert.equal(badQuoteBody.code, "VALIDATION");
    assert.equal(badQuoteBody.fieldErrors.pincode, "Enter a valid 6-digit pincode");
    assert.doesNotMatch(JSON.stringify(badQuoteBody), /must match pattern|Invalid string/);

    const closedPin = await handleV1(
      new Request("http://127.0.0.1/api/v1/checkout/quote", {
        method: "POST",
        headers: { "content-type": "application/json", "X-Conmart-Lang": "hi" },
        body: JSON.stringify({ pincode: "560001" }),
      }),
      ["checkout", "quote"],
    );
    assert.equal(closedPin.status, 422);
    const closedBody = (await closedPin.json()) as { code: string; fieldErrors: { pincode?: string } };
    assert.equal(closedBody.code, "PIN_NOT_SERVICEABLE");
    assert.equal(closedBody.fieldErrors.pincode, "इस पिनकोड पर अभी डिलीवरी नहीं है।");

    const badOrder = await handleV1(
      new Request("http://127.0.0.1/api/v1/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...validOrder, name: "A", phone: "12", address: "x", pincode: "22601", lines: [{ variantId: 1, qty: 1 }] }),
      }),
      ["orders"],
    );
    assert.equal(badOrder.status, 400);
    const badOrderBody = (await badOrder.json()) as { code: string; fieldErrors: Record<string, string>; error: { message: string } };
    assert.equal(badOrderBody.code, "VALIDATION");
    assert.equal(badOrderBody.fieldErrors.name, "Enter your name (at least 2 letters)");
    assert.equal(badOrderBody.fieldErrors.phone, "Enter a valid 10-digit mobile number");
    assert.equal(badOrderBody.fieldErrors.pincode, "Enter a valid 6-digit pincode");
    assert.doesNotMatch(JSON.stringify(badOrderBody), /must match pattern|Invalid string|\^\[1-9]/);

    const unserviceable = await handleV1(
      new Request("http://127.0.0.1/api/v1/orders", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: "cm_lang=hinglish" },
        body: JSON.stringify({ ...validOrder, pincode: "560001", lines: [{ variantId: 1, qty: 1 }] }),
      }),
      ["orders"],
    );
    assert.equal(unserviceable.status, 422);
    const unserviceableBody = (await unserviceable.json()) as { code: string; fieldErrors: { pincode?: string } };
    assert.equal(unserviceableBody.code, "PIN_NOT_SERVICEABLE");
    assert.equal(unserviceableBody.fieldErrors.pincode, "Is pincode par abhi delivery nahi hai.");
  });
});
