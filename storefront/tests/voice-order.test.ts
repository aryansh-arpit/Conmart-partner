import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  normalizeVoiceText,
  parseVoiceOrderText,
  parseVoicePhrase,
  splitVoiceItems,
} from "../src/lib/voice-order";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-voice-order-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";

test("Hinglish multi-item notes split on aur and keep quantities", () => {
  const items = parseVoiceOrderText("50 bori cement aur 2 commode");
  assert.equal(items.length, 2);
  assert.equal(items[0].quantity, 50);
  assert.equal(items[0].unitHint, "bori");
  assert.match(items[0].cleanedQuery, /cement/);
  assert.equal(items[1].quantity, 2);
  assert.match(items[1].cleanedQuery, /commode/);
});

test("Hindi Devanagari notes transliterate and parse", () => {
  const normalized = normalizeVoiceText("50 बोरी सीमेंट और 2 कमोड");
  assert.match(normalized, /50/);
  assert.match(normalized, /bori/);
  assert.match(normalized, /cement/);
  assert.match(normalized, /commode/);
  const items = parseVoiceOrderText("50 बोरी सीमेंट और 2 कमोड");
  assert.equal(items.length, 2);
  assert.equal(items[0].quantity, 50);
  assert.equal(items[0].unitHint, "bori");
  assert.equal(items[1].quantity, 2);
  assert.match(items[1].cleanedQuery, /commode/);
});

test("number words and unit hints parse without splitting size specs", () => {
  assert.equal(parseVoicePhrase(normalizeVoiceText("ek commode")).quantity, 1);
  assert.equal(parseVoicePhrase(normalizeVoiceText("do toti")).quantity, 2);
  assert.equal(parseVoicePhrase(normalizeVoiceText("paanch bori cement")).quantity, 5);
  assert.equal(parseVoicePhrase(normalizeVoiceText("das kabja")).quantity, 10);
  assert.equal(parseVoicePhrase(normalizeVoiceText("pachaas bori cement")).quantity, 50);
  assert.equal(parseVoiceOrderText("दो कमोड")[0].quantity, 2);
  assert.equal(parseVoiceOrderText("दस तोटी")[0].quantity, 10);
  assert.equal(parseVoicePhrase(normalizeVoiceText("2 bucket tractor emulsion")).unitHint, "bucket");
  assert.equal(parseVoicePhrase(normalizeVoiceText("4 piece hinge")).unitHint, "piece");

  const sized = splitVoiceItems(normalizeVoiceText("sariya 12mm aur paint 20L aur cement 50 kg aur pipe 9 inch"));
  assert.equal(sized.length, 4);
  assert.ok(sized.some((phrase) => phrase.includes("12mm")));
  assert.ok(sized.some((phrase) => /20l/i.test(phrase)));
  assert.ok(sized.some((phrase) => /50 kg/.test(phrase)));
  assert.ok(sized.some((phrase) => /9 inch/.test(phrase)));

  const boundary = parseVoiceOrderText("2 commode 50 bori cement");
  assert.equal(boundary.length, 2);
  assert.equal(boundary[0].quantity, 2);
  assert.equal(boundary[1].quantity, 50);
});

test("voice order matches synonyms, flags stock and shade, and skips pot-life decoys", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId } = await import("../src/lib/read");
  const { getSqlite } = await import("../src/lib/db");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { parseAndMatchVoiceOrder } = await import("../src/lib/voice-order");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = lucknowId();
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 LIMIT 1").get(cityId) as { id: number };
  const category = sqlite.prepare("SELECT id FROM categories WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };

  function addProduct(sku: string, name: string, brand: string, searchText: string, stock: number) {
    const slug = sku.toLowerCase();
    const product = sqlite
      .prepare(
        `INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing)
         VALUES (?, ?, ?, ?, '', ?, 'pc', 1, 0, 1800, 0, ?, '', 'priced')`,
      )
      .run(slug, sku, name, name, brand, searchText);
    const productId = Number(product.lastInsertRowid);
    const variant = sqlite
      .prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, compare_paise, enabled) VALUES (?, ?, 'Standard', ?, '', '', 199900, 219900, 1)`)
      .run(productId, sku, brand);
    sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, ?, ?)`).run(
      Number(variant.lastInsertRowid),
      store.id,
      stock,
      stock > 0 ? 1 : 0,
    );
    sqlite.prepare(`INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)`).run(productId, category.id);
    return productId;
  }

  const wcId = addProduct("VO-WC-1", "Voice Wall Hung WC", "Jaquar", "voice wall hung wc ewc water closet", 12);
  addProduct("VO-POT-1", "Araldite Standard Epoxy Adhesive", "Araldite", "araldite epoxy adhesive pot life 90 minutes", 20);
  const tapId = addProduct("VO-TAP-1", "Voice Bib Cock", "Jaquar", "voice bib cock faucet tap", 8);
  const hingeId = addProduct("VO-HNG-1", "Voice Soft Close Hinge", "Ebco", "voice soft close hinge", 15);
  addProduct("VO-OOS-1", "Voice Only Out Of Stock Widget", "Local", "voiceonly outofstock widget", 0);

  const hinglish = parseAndMatchVoiceOrder("50 bori cement aur 2 commode", "lucknow");
  assert.equal(hinglish.items.length, 2);
  assert.equal(hinglish.items[0].quantity, 50);
  assert.equal(hinglish.items[1].quantity, 2);
  assert.match(hinglish.items[0].bestMatch?.name || "", /cement/i);
  assert.equal(/putty/i.test(hinglish.items[0].bestMatch?.name || ""), false);
  assert.ok(hinglish.items[1].bestMatch, "commode should match a WC");
  assert.notEqual(hinglish.items[1].bestMatch?.name.toLowerCase().includes("araldite"), true);
  assert.notEqual(hinglish.items[1].bestMatch?.name.toLowerCase().includes("pot life"), true);
  const commodeHay = `${hinglish.items[1].bestMatch?.name} ${hinglish.items[1].alternatives.map((row) => row.name).join(" ")}`.toLowerCase();
  assert.equal(commodeHay.includes("pot life"), false);
  assert.ok(
    hinglish.items[1].bestMatch?.productId === wcId ||
      /wc|closet|water closet|commode/i.test(hinglish.items[1].bestMatch?.name || ""),
  );

  const hindi = parseAndMatchVoiceOrder("2 कमोड", "lucknow");
  assert.equal(hindi.items[0].quantity, 2);
  assert.ok(hindi.items[0].bestMatch);
  assert.equal(/pot life/i.test(hindi.items[0].bestMatch?.name || ""), false);

  const toti = parseAndMatchVoiceOrder("2 toti", "lucknow");
  assert.ok(toti.items[0].bestMatch);
  assert.ok(
    toti.items[0].bestMatch?.productId === tapId ||
      /bib cock|faucet|tap|cock/i.test(`${toti.items[0].bestMatch?.name} ${toti.items[0].alternatives.map((row) => row.name).join(" ")}`),
  );

  const kabja = parseAndMatchVoiceOrder("10 kabja", "lucknow");
  assert.equal(kabja.items[0].quantity, 10);
  assert.ok(kabja.items[0].bestMatch);
  assert.ok(
    kabja.items[0].bestMatch?.productId === hingeId ||
      /hinge/i.test(`${kabja.items[0].bestMatch?.name} ${kabja.items[0].alternatives.map((row) => row.name).join(" ")}`),
  );

  const missing = parseAndMatchVoiceOrder("xyzzyqqq zzzyyyxxx qqqzzz", "lucknow");
  assert.equal(missing.items[0].status, "not_found");
  assert.equal(missing.items[0].bestMatch, null);
  assert.equal(missing.summary.notFoundCount, 1);

  const oos = parseAndMatchVoiceOrder("1 voiceonly outofstock widget", "lucknow");
  assert.equal(oos.items[0].status, "out_of_stock");
  assert.ok(oos.items[0].bestMatch);
  assert.equal(oos.items[0].bestMatch?.stock, 0);

  const colour = parseAndMatchVoiceOrder("2 bucket tractor emulsion colour", "lucknow");
  const colourItem = colour.items[0];
  assert.ok(colourItem.bestMatch, "tractor emulsion colour should match a paint");
  if (colourItem.bestMatch?.shadeRequired) {
    assert.equal(colourItem.status, "needs_shade");
  }

  const white = parseAndMatchVoiceOrder("2 bucket tractor emulsion white", "lucknow");
  assert.ok(white.items[0].bestMatch);
  if (white.items[0].bestMatch && !white.items[0].bestMatch.shadeRequired) {
    assert.equal(white.items[0].status, "matched");
  }

  const seededWhite = sqlite
    .prepare(`SELECT p.shade_required as required FROM products p WHERE p.sku = 'PRD-0091' LIMIT 1`)
    .get() as { required: number } | undefined;
  const seededColour = sqlite
    .prepare(`SELECT p.shade_required as required FROM products p WHERE p.sku = 'PRD-0175' LIMIT 1`)
    .get() as { required: number } | undefined;
  if (seededColour) {
    const required = parseAndMatchVoiceOrder("Asian Paints Tractor Emulsion Colour", "lucknow");
    assert.equal(required.items[0].bestMatch?.shadeRequired, true);
    assert.equal(required.items[0].status, required.items[0].bestMatch && required.items[0].bestMatch.stock > 0 ? "needs_shade" : "out_of_stock");
  }
  if (seededWhite) {
    const optional = parseAndMatchVoiceOrder("Asian Paints Tractor Emulsion Base White", "lucknow");
    assert.equal(optional.items[0].bestMatch?.shadeRequired, false);
    assert.equal(optional.items[0].bestMatch?.shadePicker, true);
    assert.equal(optional.items[0].status, optional.items[0].bestMatch && optional.items[0].bestMatch.stock > 0 ? "matched" : "out_of_stock");
  }

  const api = await handleV1(
    new Request("http://127.0.0.1/api/v1/voice-order/parse", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "50 bori UltraTech PPC cement, 2 bucket Asian Paints Tractor Emulsion white, aur 2 commode", city: "lucknow" }),
    }),
    ["voice-order", "parse"],
  );
  const body = (await api.json()) as {
    ok: boolean;
    data: { city: string; items: { quantity: number; status: string; bestMatch: { productId: number } | null }[]; summary: { totalItems: number } };
  };
  assert.equal(body.ok, true);
  assert.equal(body.data.city, "lucknow");
  assert.equal(body.data.summary.totalItems, 3);
  assert.equal(body.data.items[0].quantity, 50);
  assert.equal(body.data.items[2].quantity, 2);

  const empty = await handleV1(
    new Request("http://127.0.0.1/api/v1/voice-order/parse", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "   " }),
    }),
    ["voice-order", "parse"],
  );
  assert.equal(empty.status, 400);

  const openapi = await handleV1(new Request("http://127.0.0.1/api/v1/openapi.json"), ["openapi.json"]);
  const spec = (await openapi.json()) as { paths: Record<string, unknown> };
  assert.ok(spec.paths["/voice-order/parse"]);
});

test("Tap-to-Order stays hidden unless NEXT_PUBLIC_ENABLE_VOICE_ORDER is 1", () => {
  const chrome = fs.readFileSync(path.join(process.cwd(), "src/components/shop-chrome.tsx"), "utf8");
  assert.match(chrome, /const VOICE_ORDER_ENABLED = process\.env\.NEXT_PUBLIC_ENABLE_VOICE_ORDER === "1"/);
  assert.match(chrome, /VOICE_ORDER_ENABLED \? <div className="hidden md:block"><VoiceOrderTrigger/);
  assert.match(chrome, /VOICE_ORDER_ENABLED \? <VoiceOrderSheet/);
  assert.match(chrome, /\["\/", "Home"\]/);
  assert.match(chrome, /\["\/categories", "Categories"\]/);
  assert.match(chrome, /\["\/cart", "Cart"\]/);
  assert.equal(process.env.NEXT_PUBLIC_ENABLE_VOICE_ORDER === "1", false);
});

test("Permissions-Policy allows same-origin microphone access", () => {
  const nextConfig = fs.readFileSync(path.join(process.cwd(), "next.config.ts"), "utf8");
  const proxy = fs.readFileSync(path.join(process.cwd(), "src/proxy.ts"), "utf8");
  for (const source of [nextConfig, proxy]) {
    assert.match(source, /microphone=\(self\)/);
    assert.equal(source.includes("microphone=()"), false);
    assert.match(source, /camera=\(self\)/);
    assert.match(source, /geolocation=\(self\)/);
  }
});

test("voice parser rejects generic nonsense and ranks hinges and taps ahead of accessories", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { parseAndMatchVoiceOrder } = await import("../src/lib/voice-order");
  bootstrap();

  const nonsense = parseAndMatchVoiceOrder("xyzabc product", "lucknow");
  assert.equal(nonsense.items[0].status, "not_found");
  assert.equal(nonsense.items[0].bestMatch, null);
  assert.deepEqual(nonsense.items[0].alternatives, []);

  const kabja = parseAndMatchVoiceOrder("10 kabja", "lucknow");
  assert.equal(kabja.items[0].quantity, 10);
  assert.ok(kabja.items[0].bestMatch, "kabja should match a hinge");
  assert.match(kabja.items[0].bestMatch?.name || "", /hinge/i);
  assert.equal(/jig|template|drill|cutter|\bbit\b/i.test(kabja.items[0].bestMatch?.name || ""), false);

  const toti = parseAndMatchVoiceOrder("2 toti", "lucknow");
  assert.equal(toti.items[0].quantity, 2);
  assert.ok(toti.items[0].bestMatch, "toti should match a tap");
  const totiName = toti.items[0].bestMatch?.name || "";
  assert.match(totiName, /bib cock|pillar cock|sink cock|angle cock|angle valve|basin tap|wall mixer|water tap|\btap\b/i);
  assert.equal(/hand shower|health faucet|jet spray/i.test(totiName), false);
});
