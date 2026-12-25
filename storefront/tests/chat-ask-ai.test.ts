import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { expandSearchTerms } from "../src/lib/search-synonyms";
import { chatAbsoluteImageUrl } from "../src/lib/product-image";
import { sanitizeChatReply } from "../src/lib/chat-paint";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-chat-ask-ai-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";
delete process.env.GEMINI_API_KEY;
delete process.env.NEXT_PUBLIC_SITE_URL;
delete process.env.APP_BASE_URL;

const ELECTRICAL = ["switch", "switch board", "socket", "plug", "mcb", "cover plate", "db", "concealed box"];
const KITCHEN = ["tandem box", "magic corner", "bottle pullout", "ebco", "hettich", "kitchen basket"];

type ChatProduct = {
  id: number;
  slug: string;
  title: string;
  image: string | null;
  imageUrl: string | null;
  inStock: boolean;
  qty: number;
};

function assertAbsolutePhoto(product: ChatProduct) {
  assert.equal(product.image, product.imageUrl, `${product.title} image and imageUrl should match`);
  assert.ok(product.image, `${product.title} should have a photo`);
  assert.match(product.image || "", /^https:\/\//, `${product.title} photo should be absolute HTTPS`);
}

function assertNoElectricalExpansion(terms: string[]) {
  for (const term of ELECTRICAL) {
    assert.equal(terms.includes(term), false, `did not expect electrical term ${term} in ${JSON.stringify(terms)}`);
  }
}

test("chatAbsoluteImageUrl keeps CDN https URLs and absolutizes /uploads paths", () => {
  assert.equal(
    chatAbsoluteImageUrl("https://cdn-upload.hyperzod.app/public/9055/images/demo.webp"),
    "https://cdn-upload.hyperzod.app/public/9055/images/demo.webp",
  );
  assert.equal(chatAbsoluteImageUrl("/uploads/kitchen.webp"), "https://www.conmart.in/uploads/kitchen.webp");
  assert.equal(chatAbsoluteImageUrl("uploads/kitchen.webp"), "https://www.conmart.in/uploads/kitchen.webp");
  assert.equal(chatAbsoluteImageUrl(""), null);
  assert.equal(chatAbsoluteImageUrl(null), null);
});

test("modular kitchen expands to kitchen hardware, while bare modular still matches switches", () => {
  const kitchen = expandSearchTerms("modular kitchen");
  for (const term of KITCHEN) assert.ok(kitchen.includes(term), `expected ${term} in ${JSON.stringify(kitchen)}`);
  assertNoElectricalExpansion(kitchen);

  const hardware = expandSearchTerms("kitchen hardware");
  assert.ok(hardware.includes("tandem box"));
  assertNoElectricalExpansion(hardware);

  const accessories = expandSearchTerms("kitchen accessories");
  assert.ok(accessories.includes("magic corner"));
  assertNoElectricalExpansion(accessories);

  const wardrobe = expandSearchTerms("modular wardrobe");
  assert.ok(wardrobe.includes("wardrobe rail") || wardrobe.includes("ebco"));
  assertNoElectricalExpansion(wardrobe);

  const modular = expandSearchTerms("modular");
  for (const term of ["switch", "socket", "cover plate"]) assert.ok(modular.includes(term), `bare modular should include ${term}`);

  const modularSwitch = expandSearchTerms("modular switch");
  assert.ok(modularSwitch.includes("switch"));
  assert.ok(modularSwitch.includes("socket") || modularSwitch.includes("cover plate"));
});

test("sanitizeChatReply drops a stray period line", () => {
  const cleaned = sanitizeChatReply("Custom shades are available on the Shade Card.\n.\nTap a paint and choose your shade.");
  assert.equal(cleaned.includes("\n.\n"), false);
  assert.equal(cleaned.split("\n").some((line) => line.trim() === "."), false);
  assert.match(cleaned, /Shade Card/);
});

test("Ask Conmart AI returns HTTPS product photos for modular kitchen", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { GET, POST } = await import("../src/app/api/chat/route");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();

  const web = await GET(new Request("http://127.0.0.1/api/chat?q=modular%20kitchen&city=lucknow"));
  const webBody = (await web.json()) as { ok: boolean; products: ChatProduct[]; expandedTerms: string[] };
  assert.equal(webBody.ok, true);
  assert.ok(webBody.products.length > 0, "modular kitchen should return products");
  assert.ok(webBody.products.length <= 10);
  for (const product of webBody.products) assertAbsolutePhoto(product);
  assertNoElectricalExpansion(webBody.expandedTerms);
  assert.equal(webBody.products.some((product) => /switch|socket|mcb|cover plate/i.test(product.title) && !/kitchen|cabinet|hinge|channel/i.test(product.title)), false);

  const posted = await POST(
    new Request("http://127.0.0.1/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "modular kitchen", city: "lucknow" }),
    }),
  );
  const postedBody = (await posted.json()) as { products: ChatProduct[] };
  for (const product of postedBody.products) assertAbsolutePhoto(product);

  const mobile = await handleV1(
    new Request("http://127.0.0.1/api/v1/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "modular kitchen", city: "lucknow" }),
    }),
    ["chat"],
  );
  const mobileBody = (await mobile.json()) as { ok: boolean; data: { products: ChatProduct[]; expandedTerms: string[] } };
  assert.equal(mobileBody.ok, true);
  assert.ok(mobileBody.data.products.length > 0);
  for (const product of mobileBody.data.products) {
    assertAbsolutePhoto(product);
    assert.equal(typeof product.inStock, "boolean");
    assert.equal(typeof product.qty, "number");
  }
  assertNoElectricalExpansion(mobileBody.data.expandedTerms);

  const sqlite = getSqlite();
  const sample = mobileBody.data.products[0];
  const index = await handleV1(new Request("http://127.0.0.1/api/v1/search/index?city=lucknow"), ["search", "index"]);
  const indexBody = (await index.json()) as { data: { products: { id: number; imageUrl: string | null }[] } };
  const indexed = indexBody.data.products.find((product) => product.id === sample.id);
  assert.ok(indexed?.imageUrl, "search index should already have a photo for the chat hit");
  const dbImage = sqlite
    .prepare(`SELECT COALESCE(NULLIF(thumb_url, ''), url) as image FROM product_images WHERE product_id = ? ORDER BY is_cover DESC, sort_order LIMIT 1`)
    .get(sample.id) as { image: string } | undefined;
  assert.ok(dbImage?.image);
});

test("relative upload photos become https://www.conmart.in URLs in chat", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = (sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number }).id;
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 LIMIT 1").get(cityId) as { id: number };
  const inserted = sqlite
    .prepare(
      `INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing)
       VALUES ('chat-upload-basket', 'CHAT-UPL-1', 'Ebco Upload Kitchen Basket', 'modular kitchen basket', '', 'Ebco', 'pc', 1, 0, 1800, 0, 'ebco upload kitchen basket modular kitchen', '', 'priced')`,
    )
    .run();
  const productId = Number(inserted.lastInsertRowid);
  const variant = sqlite
    .prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, 'CHAT-UPL-1', 'Standard', 'Ebco', '', '', 129900, 1)`)
    .run(productId);
  sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 4, 1)`).run(Number(variant.lastInsertRowid), store.id);
  sqlite.prepare(`INSERT INTO product_images (product_id, url, sort_order, is_cover) VALUES (?, '/uploads/kitchen-basket.webp', 0, 1)`).run(productId);

  const mobile = await handleV1(
    new Request("http://127.0.0.1/api/v1/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "Ebco Upload Kitchen Basket", city: "lucknow" }),
    }),
    ["chat"],
  );
  const body = (await mobile.json()) as { data: { products: ChatProduct[] } };
  const hit = body.data.products.find((product) => product.id === productId);
  assert.ok(hit, "uploaded kitchen basket should be returned");
  assert.equal(hit!.image, "https://www.conmart.in/uploads/kitchen-basket.webp");
  assert.equal(hit!.imageUrl, "https://www.conmart.in/uploads/kitchen-basket.webp");
});

test("out-of-stock chat products stay visible, rank after in-stock, and cap at 10", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { GET } = await import("../src/app/api/chat/route");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = (sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number }).id;
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 LIMIT 1").get(cityId) as { id: number };

  function addChatProduct(sku: string, name: string, qty: number) {
    const inserted = sqlite
      .prepare(
        `INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing)
         VALUES (?, ?, ?, ?, '', 'Ebco', 'pc', 1, 0, 1800, 0, ?, '', 'priced')`,
      )
      .run(sku.toLowerCase(), sku, name, name, `${name} chatstocktoken modular kitchen`);
    const productId = Number(inserted.lastInsertRowid);
    const variant = sqlite
      .prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, ?, 'Standard', 'Ebco', '', '', 159900, 1)`)
      .run(productId, sku);
    sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, ?, ?)`).run(Number(variant.lastInsertRowid), store.id, qty, qty > 0 ? 1 : 0);
    sqlite
      .prepare(`INSERT INTO product_images (product_id, url, sort_order, is_cover) VALUES (?, ?, 0, 1)`)
      .run(productId, `https://cdn-upload.hyperzod.app/public/9055/images/${sku.toLowerCase()}.webp`);
    return productId;
  }

  const stockedId = addChatProduct("CHAT-STK-1", "Chatstocktoken Tandem Box In Stock", 6);
  const oosId = addChatProduct("CHAT-STK-0", "Chatstocktoken Tandem Box Empty", 0);

  const web = await GET(new Request("http://127.0.0.1/api/chat?q=chatstocktoken&city=lucknow"));
  const webBody = (await web.json()) as { products: ChatProduct[]; actions: { label: string }[] };
  const stocked = webBody.products.find((product) => product.id === stockedId);
  const oos = webBody.products.find((product) => product.id === oosId);
  assert.ok(stocked, "in-stock chatstocktoken product should appear");
  assert.ok(oos, "qty=0 product should still appear in Ask Conmart AI");
  assert.equal(stocked!.inStock, true);
  assert.equal(oos!.inStock, false);
  assert.equal(oos!.qty, 0);
  assert.ok(webBody.products.findIndex((product) => product.id === stockedId) < webBody.products.findIndex((product) => product.id === oosId));
  assertAbsolutePhoto(oos!);

  const kitchen = await GET(new Request("http://127.0.0.1/api/chat?q=modular%20kitchen&city=lucknow"));
  const kitchenBody = (await kitchen.json()) as { products: ChatProduct[]; actions: { label: string }[] };
  assert.ok(kitchenBody.products.length > 0);
  assert.ok(kitchenBody.products.length <= 10);
  assert.equal(kitchenBody.products.every((product) => typeof product.inStock === "boolean" && typeof product.qty === "number"), true);
  const firstOos = kitchenBody.products.findIndex((product) => !product.inStock);
  const lastInStock = kitchenBody.products.map((product) => product.inStock).lastIndexOf(true);
  if (firstOos >= 0 && lastInStock >= 0) assert.ok(lastInStock < firstOos);
  if (kitchenBody.products.length === 10) {
    assert.ok(kitchenBody.actions.some((action) => /view all/i.test(action.label)));
  }

  const mobile = await handleV1(
    new Request("http://127.0.0.1/api/v1/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "chatstocktoken", city: "lucknow" }),
    }),
    ["chat"],
  );
  const mobileBody = (await mobile.json()) as { data: { products: ChatProduct[]; actions: { type: string; label: string; total: number }[] } };
  const mobileOos = mobileBody.data.products.find((product) => product.id === oosId);
  const mobileStocked = mobileBody.data.products.find((product) => product.id === stockedId);
  assert.ok(mobileOos);
  assert.ok(mobileStocked);
  assert.equal(mobileOos!.inStock, false);
  assert.equal(mobileOos!.qty, 0);
  assert.ok(mobileBody.data.products.findIndex((product) => product.id === stockedId) < mobileBody.data.products.findIndex((product) => product.id === oosId));
  assert.ok(mobileBody.data.products.length <= 10);
});

test("Shade Card follow-up reply has no stray period line", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const { POST } = await import("../src/app/api/chat/route");
  bootstrap();
  const result = answerChatQuestion("I dont need primer i need paint", {
    citySlug: "lucknow",
    history: [
      { role: "user", text: "yellow paint" },
      { role: "assistant", text: "We have Asian Paints TruCare Yellow Metal Primer available." },
    ],
  });
  assert.equal(result.reply.split(/\r?\n/).some((line) => line.trim() === "."), false);
  assert.equal(/\n\s*\.\s*\n/.test(result.reply), false);
  assert.match(result.reply, /shade card/i);

  const posted = await POST(
    new Request("http://127.0.0.1/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        messages: [
          { role: "user", text: "yellow paint" },
          { role: "assistant", text: "primer" },
          { role: "user", text: "I dont need primer i need paint" },
        ],
        city: "lucknow",
      }),
    }),
  );
  const body = (await posted.json()) as { reply: string };
  assert.equal(body.reply.split(/\r?\n/).some((line) => line.trim() === "."), false);
});

test("Ask Conmart AI answers COD, OTP lock, private photos, double tap, and refund cap from live limits", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { answerChatQuestion, chatSystemPrompt } = await import("../src/lib/chat-search");
  const { POD_OTP_MAX_ATTEMPTS, podOtpLockMinutes } = await import("../src/lib/pod-otp-limits");
  bootstrap();
  const prompt = chatSystemPrompt("lucknow");
  assert.match(prompt, new RegExp(String(POD_OTP_MAX_ATTEMPTS)));
  assert.match(prompt, new RegExp(String(podOtpLockMinutes())));
  assert.match(prompt, /never more than what was paid/i);
  assert.match(prompt, /3 din ke andar exchange; damage 12 ghante ke andar report karein/);

  const otp = answerChatQuestion("delivery otp", { citySlug: "lucknow", lang: "en" });
  assert.match(otp.reply, new RegExp(String(POD_OTP_MAX_ATTEMPTS)));
  assert.match(otp.reply, new RegExp(`${podOtpLockMinutes()} minutes`));

  const otpHi = answerChatQuestion("डिलीवरी ओटीपी", { citySlug: "lucknow", lang: "hi" });
  assert.match(otpHi.reply, /ओटीपी|OTP/);

  const cod = answerChatQuestion("cash on delivery", { citySlug: "lucknow", lang: "hinglish" });
  assert.match(cod.reply, /cash on delivery/i);
  const codHinglish = answerChatQuestion("cod pe rider ko cash dena hai", { citySlug: "lucknow", lang: "en" });
  assert.match(codHinglish.reply, /rider/i);

  const photo = answerChatQuestion("delivery photo", { citySlug: "lucknow", lang: "en" });
  assert.match(photo.reply, /private/i);

  const tap = answerChatQuestion("double tap place order", { citySlug: "lucknow", lang: "en" });
  assert.match(tap.reply, /two orders/i);

  const refund = answerChatQuestion("refund", { citySlug: "lucknow", lang: "en" });
  assert.match(refund.reply, /log in/i);
});

