import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  expandSearchTerms,
  planSearchQuery,
  rankSearchHit,
  stripFillerWords,
  termHits,
} from "../src/lib/search-synonyms";

const dir = mkdtempSync(path.join(tmpdir(), "conmart-search-synonyms-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";

function assertIncludesAll(haystack: string[], needles: string[]) {
  for (const needle of needles) {
    assert.ok(haystack.includes(needle), `expected ${JSON.stringify(haystack)} to include ${needle}`);
  }
}

test("Hinglish and phrase queries expand to catalog terms", () => {
  assertIncludesAll(expandSearchTerms("commode"), ["wc", "ewc", "water closet", "toilet bowl", "closet"]);
  assert.equal(expandSearchTerms("commode").includes("pot"), false);
  assert.equal(expandSearchTerms("commode hai kya?").includes("pot"), false);
  assertIncludesAll(expandSearchTerms("commode hai kya?"), ["commode", "wc", "ewc", "water closet"]);
  assert.equal(stripFillerWords("commode hai kya?"), "commode");
  assertIncludesAll(expandSearchTerms("english seat"), ["wc", "water closet", "western toilet"]);
  assertIncludesAll(expandSearchTerms("desi seat"), ["orissa pan", "squatting pan", "indian toilet"]);
  assertIncludesAll(expandSearchTerms("sariya"), ["tmt", "steel bar", "fe500"]);
  assertIncludesAll(expandSearchTerms("toti"), ["bib cock", "faucet", "tap"]);
  assertIncludesAll(expandSearchTerms("kabja"), ["hinge"]);
  assertIncludesAll(expandSearchTerms("kundi"), ["tower bolt", "aldrop"]);
  assertIncludesAll(expandSearchTerms("tala"), ["lock", "mortise"]);
  assertIncludesAll(expandSearchTerms("bijli taar"), ["wire", "house wire", "copper wire"]);
  assertIncludesAll(expandSearchTerms("rang balti"), ["paint", "emulsion"]);
  assertIncludesAll(expandSearchTerms("batti"), ["led", "bulb", "light"]);
  assertIncludesAll(expandSearchTerms("switch board"), ["modular", "socket", "cover plate"]);
  assertIncludesAll(expandSearchTerms("modular kitchen"), ["tandem box", "magic corner", "ebco", "hettich"]);
  assert.equal(expandSearchTerms("modular kitchen").includes("socket"), false);
  assert.equal(expandSearchTerms("modular kitchen").includes("cover plate"), false);
  assertIncludesAll(expandSearchTerms("modular"), ["switch", "socket", "cover plate"]);
  const desi = planSearchQuery("desi seat");
  assert.equal(desi.cleaned, "desi seat");
  assert.equal(desi.synonymTerms.includes("orissa pan"), true);
  assert.equal(expandSearchTerms("desi seat").includes("wc"), false);
});

test("exact matches rank above synonym matches and short tokens stay on word boundaries", () => {
  const plan = planSearchQuery("commode");
  const exact = rankSearchHit("Commode cleaning brush", plan);
  const synonym = rankSearchHit("Jaquar Wall Hung WC", plan);
  assert.ok(exact > synonym, "a product named commode should outrank a WC synonym hit");
  const wcPlan = planSearchQuery("wc");
  assert.ok(rankSearchHit("Jaquar Wall Hung WC", wcPlan) > rankSearchHit("One Piece Closet", wcPlan));
  assert.equal(termHits("Newcomer paint brush", "wc", true), false);
  assert.equal(termHits("Jaquar Wall Hung WC", "wc", true), true);
  assert.equal(termHits("showcase closet rail", "wc", true), false);
});

test("website, mobile API, and support chat find catalog products for Lucknow trade names", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId, loadListing } = await import("../src/lib/read");
  const { loadSearchShelf } = await import("../src/lib/catalog-shelf");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { searchProductsForChat, answerChatQuestion, CHAT_SYSTEM_PROMPT } = await import("../src/lib/chat-search");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = lucknowId();
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 LIMIT 1").get(cityId) as { id: number };
  const category = sqlite.prepare("SELECT id FROM categories WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number };

  function addProduct(sku: string, name: string, brand: string, searchText: string) {
    const slug = sku.toLowerCase();
    const product = sqlite
      .prepare(
        `INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing)
         VALUES (?, ?, ?, ?, '', ?, 'pc', 1, 0, 1800, 0, ?, '', 'priced')`,
      )
      .run(slug, sku, name, name, brand, searchText);
    const productId = Number(product.lastInsertRowid);
    const variant = sqlite
      .prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, ?, 'Standard', ?, '', '', 199900, 1)`)
      .run(productId, sku, brand);
    sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 8, 1)`).run(Number(variant.lastInsertRowid), store.id);
    sqlite.prepare(`INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)`).run(productId, category.id);
    return productId;
  }

  const wcId = addProduct("SYN-WC-1", "Jaquar Wall Hung WC", "Jaquar", "jaquar wall hung wc ewc water closet");
  const closetId = addProduct("SYN-WC-2", "Kohler One Piece Closet", "Kohler", "kohler one piece closet toilet bowl");
  const exactCommodeId = addProduct("SYN-WC-3", "Commode Cleaning Brush", "Local", "commode cleaning brush");
  const decoyId = addProduct("SYN-WC-4", "Newcomer Paint Brush", "Local", "newcomer paint brush");
  const potLifeId = addProduct("SYN-WC-5", "Araldite Standard Epoxy Adhesive", "Araldite", "araldite epoxy adhesive pot life 90 minutes");
  const tapId = addProduct("SYN-TAP-1", "Jaquar Bib Cock", "Jaquar", "jaquar bib cock faucet");
  const hingeId = addProduct("SYN-HNG-1", "Ebco Soft Close Hinge", "Ebco", "ebco soft close hinge");
  const panId = addProduct("SYN-PAN-1", "CERA Orissa Pan 20 inch", "CERA", "cera orissa pan squatting pan");
  const wireId = addProduct("SYN-WIR-1", "Polycab House Wire 1.5 sq mm", "Polycab", "polycab house wire copper wire frls");
  const tmtId = addProduct("SYN-TMT-1", "Kamdhenu Fe 500D TMT Bar 12mm", "Kamdhenu", "kamdhenu fe 500d tmt bar steel bar");

  const webCommode = loadListing({ cityId, query: "commode" }).map((row) => row.id);
  assert.ok(webCommode.includes(wcId), "website search for commode should find the WC");
  assert.ok(webCommode.includes(closetId), "website search for commode should find the closet");
  assert.equal(webCommode.includes(decoyId), false);
  assert.equal(webCommode.includes(potLifeId), false, "commode must not match listings that only mention pot life");
  assert.ok(webCommode.indexOf(exactCommodeId) < webCommode.indexOf(wcId), "exact commode match should rank above synonym WC");

  const shelf = loadSearchShelf(cityId, "commode hai kya?").map((row) => row.id);
  assert.ok(shelf.includes(wcId));

  const conversational = loadListing({ cityId, query: "commode hai kya?" }).map((row) => row.id);
  assert.ok(conversational.includes(wcId));

  assert.ok(loadListing({ cityId, query: "toti" }).some((row) => row.id === tapId));
  assert.ok(loadListing({ cityId, query: "kabja" }).some((row) => row.id === hingeId));
  assert.ok(loadListing({ cityId, query: "desi seat" }).some((row) => row.id === panId));
  assert.ok(loadListing({ cityId, query: "sariya" }).some((row) => row.id === tmtId));
  assert.ok(loadListing({ cityId, query: "bijli taar" }).some((row) => row.id === wireId));

  const wcHits = loadListing({ cityId, query: "wc" });
  assert.ok(wcHits.some((row) => row.id === wcId));
  assert.equal(wcHits.some((row) => row.id === decoyId), false, "wc must not match Newcomer as a substring");
  const wcRank = wcHits.find((row) => row.id === wcId)?.searchRank || 0;
  const closetRank = wcHits.find((row) => row.id === closetId)?.searchRank || 0;
  assert.ok(wcRank > closetRank, "a product named WC should rank above a closet synonym hit");

  async function apiIds(q: string) {
    const response = await handleV1(new Request(`http://127.0.0.1/api/v1/search?city=lucknow&q=${encodeURIComponent(q)}&limit=50`), ["search"]);
    const body = (await response.json()) as { ok: boolean; data: { products: { id: number }[]; expandedTerms?: string[]; cleanedQuery?: string } };
    assert.equal(body.ok, true);
    return body.data;
  }

  const apiCommode = await apiIds("commode");
  assert.ok(apiCommode.products.some((product) => product.id === wcId));
  assert.ok((apiCommode.expandedTerms || []).includes("water closet"));
  assert.equal(apiCommode.cleanedQuery, "commode");
  assert.ok((await apiIds("commode hai kya?")).products.some((product) => product.id === wcId));
  assert.ok((await apiIds("toti")).products.some((product) => product.id === tapId));
  assert.ok((await apiIds("kabja")).products.some((product) => product.id === hingeId));
  assert.ok((await apiIds("desi seat")).products.some((product) => product.id === panId));
  assert.ok((await apiIds("sariya")).products.some((product) => product.id === tmtId));

  const chat = searchProductsForChat("commode hai kya?", "lucknow", 10);
  assert.ok(chat.products.some((product) => product.id === wcId));
  assert.match(chat.reply, /available/i);
  assert.equal(/unavailable/i.test(chat.reply), false);
  assert.ok(chat.expandedTerms.includes("wc"));
  const answered = answerChatQuestion("commode hai kya?", { citySlug: "lucknow" });
  assert.ok(answered.products.some((product) => product.id === wcId));
  assert.match(CHAT_SYSTEM_PROMPT, /commode/i);
  assert.match(CHAT_SYSTEM_PROMPT, /water closet/i);
  assert.match(CHAT_SYSTEM_PROMPT, /kabja/i);
  assert.match(CHAT_SYSTEM_PROMPT, /sariya/i);

  const { GET } = await import("../src/app/api/chat/route");
  const chatRoute = await GET(new Request("http://127.0.0.1/api/chat?q=commode%20hai%20kya%3F&city=lucknow"));
  const chatBody = (await chatRoute.json()) as { ok: boolean; products: { id: number }[]; reply: string };
  assert.equal(chatBody.ok, true);
  assert.ok(chatBody.products.some((product) => product.id === wcId));
});

test("custom admin synonyms make a new local term searchable immediately", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId, loadListing } = await import("../src/lib/read");
  const { upsertCustomSynonymGroup, deleteCustomSynonymGroup, listCustomSynonymGroups } = await import("../src/lib/search-synonym-store");
  const { getSqlite } = await import("../src/lib/db");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = lucknowId();
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 LIMIT 1").get(cityId) as { id: number };
  const product = sqlite
    .prepare(
      `INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing)
       VALUES ('syn-custom-widget', 'SYN-CUSTOM-1', 'Site Layout Widget', 'layout', '', 'Local', 'pc', 1, 0, 1800, 0, 'site layout widget', '', 'priced')`,
    )
    .run();
  const productId = Number(product.lastInsertRowid);
  const variant = sqlite
    .prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, 'SYN-CUSTOM-1', 'Standard', 'Local', '', '', 49900, 1)`)
    .run(productId);
  sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 3, 1)`).run(Number(variant.lastInsertRowid), store.id);

  assert.equal(loadListing({ cityId, query: "naksha yantra" }).some((row) => row.id === productId), false);
  const saved = upsertCustomSynonymGroup({ id: "custom-naksha", terms: ["naksha yantra", "site layout widget"] });
  assert.ok(saved.some((group) => group.id === "custom-naksha"));
  assert.ok(listCustomSynonymGroups().some((group) => group.terms.includes("naksha yantra")));
  assert.ok(loadListing({ cityId, query: "naksha yantra" }).some((row) => row.id === productId));
  const api = await handleV1(new Request("http://127.0.0.1/api/v1/search?city=lucknow&q=naksha%20yantra&limit=50"), ["search"]);
  const apiBody = (await api.json()) as { data: { products: { id: number }[] } };
  assert.ok(apiBody.data.products.some((row) => row.id === productId));

  upsertCustomSynonymGroup({ id: "custom-naksha", terms: ["naksha yantra", "site layout widget", "drawing tool"] });
  assert.ok(listCustomSynonymGroups().find((group) => group.id === "custom-naksha")?.terms.includes("drawing tool"));

  deleteCustomSynonymGroup("custom-naksha");
  assert.equal(listCustomSynonymGroups().some((group) => group.id === "custom-naksha"), false);
  assert.equal(loadListing({ cityId, query: "naksha yantra" }).some((row) => row.id === productId), false);
});
