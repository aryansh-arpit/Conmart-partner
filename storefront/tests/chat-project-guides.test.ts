import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { detectGuideLanguage, matchProjectGuideId, pickDiverseProjectCards, type GuideCard } from "../src/lib/chat-projects";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-chat-projects-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";
delete process.env.GEMINI_API_KEY;
delete process.env.NEXT_PUBLIC_SITE_URL;
delete process.env.APP_BASE_URL;

const ELECTRICAL = ["switch", "switch board", "socket", "plug", "mcb", "cover plate", "db", "concealed box"];
const KITCHEN_CHIPS = ["Plywood & HDHMR", "Hinges & Channels", "Kitchen Baskets & Pullouts", "Sinks & Faucets", "Kitchen Chimneys", "View all"];

function card(id: number, categoryName: string, qty: number, image: string | null = "https://cdn.example/p.webp"): GuideCard {
  return {
    id,
    slug: `p-${id}`,
    name: `${categoryName} ${id}`,
    brand: "Test",
    pricePaise: 100,
    comparePaise: null,
    categoryName,
    qty,
    image,
  };
}

function numberedStages(reply: string): string[] {
  return reply.split(/\n/).map((line) => line.trim()).filter((line) => /^\d+\.\s+\S/.test(line));
}

test("project language and guide detection stay off shade-card and product searches", () => {
  assert.equal(detectGuideLanguage("modular kitchen"), "en");
  assert.equal(detectGuideLanguage("kitchen banana hai"), "hinglish");
  assert.equal(detectGuideLanguage("kitchen me kya kya lagta hai"), "hinglish");
  assert.equal(detectGuideLanguage("किचन में क्या लगता है"), "hi");
  assert.equal(detectGuideLanguage("almirah"), "hinglish");
  assert.equal(detectGuideLanguage("seelan"), "hinglish");

  assert.equal(matchProjectGuideId("modular kitchen"), "kitchen");
  assert.equal(matchProjectGuideId("kitchen hardware"), "kitchen");
  assert.equal(matchProjectGuideId("kitchen accessories"), "kitchen");
  assert.equal(matchProjectGuideId("kitchen banana hai"), "kitchen");
  assert.equal(matchProjectGuideId("kitchen me kya kya lagta hai"), "kitchen");
  assert.equal(matchProjectGuideId("kitchen ka saman"), "kitchen");
  assert.equal(matchProjectGuideId("किचन"), "kitchen");
  assert.equal(matchProjectGuideId("kitchen chimney"), null);
  assert.equal(matchProjectGuideId("Ebco Upload Kitchen Basket"), null);
  assert.equal(matchProjectGuideId("modular"), null);
  assert.equal(matchProjectGuideId("modular switch"), null);

  assert.equal(matchProjectGuideId("wardrobe"), "wardrobe");
  assert.equal(matchProjectGuideId("almirah"), "wardrobe");
  assert.equal(matchProjectGuideId("almari"), "wardrobe");
  assert.equal(matchProjectGuideId("wardrobe banana hai"), "wardrobe");
  assert.equal(matchProjectGuideId("अलमारी"), "wardrobe");
  assert.equal(matchProjectGuideId("wardrobe rail"), null);

  assert.equal(matchProjectGuideId("bathroom"), "bathroom");
  assert.equal(matchProjectGuideId("bathroom banana hai"), "bathroom");
  assert.equal(matchProjectGuideId("bathroom renovation"), "bathroom");
  assert.equal(matchProjectGuideId("बाथरूम"), "bathroom");
  assert.equal(matchProjectGuideId("toilet"), "bathroom");
  assert.equal(matchProjectGuideId("toilet seat"), null);
  assert.equal(matchProjectGuideId("western toilet"), null);
  assert.equal(matchProjectGuideId("commode hai kya?"), null);

  assert.equal(matchProjectGuideId("room paint"), "painting");
  assert.equal(matchProjectGuideId("ghar paint"), "painting");
  assert.equal(matchProjectGuideId("wall paint"), "painting");
  assert.equal(matchProjectGuideId("painting me kya lagta hai"), "painting");
  assert.equal(matchProjectGuideId("paint karwana hai"), "painting");
  assert.equal(matchProjectGuideId("पेंटिंग"), "painting");
  assert.equal(matchProjectGuideId("yellow paint"), null);
  assert.equal(matchProjectGuideId("blue wall paint"), null);
  assert.equal(matchProjectGuideId("yellow metal primer"), null);
  assert.equal(matchProjectGuideId("I dont need primer i need paint"), null);

  assert.equal(matchProjectGuideId("floor tiles"), "tiling");
  assert.equal(matchProjectGuideId("tile lagwana hai"), "tiling");
  assert.equal(matchProjectGuideId("टाइल"), "tiling");
  assert.equal(matchProjectGuideId("tile adhesive"), null);

  assert.equal(matchProjectGuideId("waterproofing"), "waterproof");
  assert.equal(matchProjectGuideId("seelan"), "waterproof");
  assert.equal(matchProjectGuideId("terrace waterproofing"), "waterproof");
  assert.equal(matchProjectGuideId("सीलन"), "waterproof");
  assert.equal(matchProjectGuideId("waterproofing primer"), null);
  assert.equal(matchProjectGuideId("silicone sealant"), null);

  assert.equal(matchProjectGuideId("electrical wiring"), "electrical");
  assert.equal(matchProjectGuideId("house wiring"), "electrical");
  assert.equal(matchProjectGuideId("ghar ki wiring"), "electrical");
  assert.equal(matchProjectGuideId("bijli ka saman"), "electrical");
  assert.equal(matchProjectGuideId("वायरिंग"), "electrical");
  assert.equal(matchProjectGuideId("modular switch"), null);
});

test("diverse card picker spreads stages and keeps out-of-stock after in-stock", () => {
  const channels = [1, 2, 3, 4, 5].map((id) => card(id, "Telescopic Drawer Channels", 4));
  const picked = pickDiverseProjectCards([
    { pick: 2, products: channels },
    { pick: 1, products: [card(6, "Soft Close Cabinet Hinges", 3)] },
    { pick: 2, products: [card(7, "SS Kitchen Baskets", 2), card(8, "Bottle Pullouts", 2)] },
    { pick: 1, products: [card(9, "Quartz Kitchen Sinks", 2)] },
    { pick: 1, products: [card(10, "Kitchen Chimneys", 2)] },
    { pick: 1, products: [card(11, "Pullout and Pedal Waste Bins", 2)] },
    { pick: 2, products: [card(12, "BWP Marine Plywood", 5), card(13, "HDHMR Boards", 1), card(14, "General Wood Adhesives", 0)] },
  ]);
  assert.equal(picked.length, 10);
  assert.equal(picked.filter((item) => item.categoryName === "Telescopic Drawer Channels").length, 2);
  const oos = picked.find((item) => item.id === 14);
  assert.ok(oos, "out-of-stock adhesive should stay in the capped list");
  assert.equal(oos!.qty, 0);
  const firstOos = picked.findIndex((item) => item.qty <= 0);
  const lastInStock = picked.map((item) => item.qty > 0).lastIndexOf(true);
  assert.ok(lastInStock < firstOos);

  const room = pickDiverseProjectCards([
    { pick: 1, products: [card(1, "BWP Marine Plywood", 4), card(2, "BWP Marine Plywood", 0, null)] },
  ], 10);
  assert.deepEqual(room.map((item) => item.id), [1, 2]);
  assert.equal(room[1]!.image, null);

  const skipped = pickDiverseProjectCards([
    { pick: 2, products: [] },
    { pick: 1, products: [card(3, "Kitchen Chimneys", 2)] },
  ]);
  assert.deepEqual(skipped.map((item) => item.id), [3]);
});

type ChatProduct = { id: number; title: string; image: string | null; imageUrl: string | null; inStock: boolean; qty: number };
type ChatAction = { type?: string; label?: string; href?: string; query?: string; categorySlug?: string | null; total?: number };

function assertHttps(product: ChatProduct) {
  assert.equal(product.image, product.imageUrl);
  assert.match(product.image || "", /^https:\/\//);
}

test("modular kitchen guide is staged, diverse, and chip-ready in English, Hinglish, and Hindi", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { answerChatQuestion, answerChatQuestionLive } = await import("../src/lib/chat-search");
  const { getSqlite } = await import("../src/lib/db");
  const { invalidateSearchIndex } = await import("../src/lib/search-index");
  const { GET, POST } = await import("../src/app/api/chat/route");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();
  const sqlite = getSqlite();

  function namesFor(ids: number[]): string[] {
    return ids.map((id) => {
      const row = sqlite.prepare(
        `SELECT c.name as name FROM product_categories pc JOIN categories c ON c.id = pc.category_id
         WHERE pc.product_id = ? ORDER BY CASE WHEN c.parent_id IS NULL THEN 1 ELSE 0 END, c.id LIMIT 1`,
      ).get(id) as { name: string } | undefined;
      return (row?.name || "").toLowerCase();
    });
  }

  const english = answerChatQuestion("modular kitchen", { citySlug: "lucknow" });
  assert.equal(numberedStages(english.reply).length, 6);
  assert.match(english.reply, /Carcass \/ Boards & Adhesive/);
  assert.match(english.reply, /Shutters & Profiles/);
  assert.match(english.reply, /Core Hardware/);
  assert.match(english.reply, /Kitchen Accessories/);
  assert.match(english.reply, /Sink & Plumbing/);
  assert.match(english.reply, /Appliances, Lighting & Finishing/);
  assert.match(english.reply, /BWP\/BWR plywood/);
  assert.match(english.reply, /Conmart carries:/);
  assert.equal(english.reply.split(/\n/).some((line) => line.trim() === "."), false);
  assert.ok(english.products.length > 0);
  assert.ok(english.products.length <= 10);
  for (const product of english.products) assertHttps(product);
  for (const term of ELECTRICAL) assert.equal(english.expandedTerms.includes(term), false, term);
  assert.equal(english.products.some((product) => /switch|socket|mcb|cover plate/i.test(product.title) && !/kitchen|cabinet|hinge|channel/i.test(product.title)), false);
  const labels = english.actions.map((action) => action.label);
  for (const label of KITCHEN_CHIPS) assert.ok(labels.includes(label), label);
  const viewAll = english.actions.find((action) => action.type === "view_all");
  assert.ok(viewAll);
  assert.equal(viewAll!.label, "View all");
  assert.equal(typeof viewAll!.href, "string");
  assert.equal(typeof viewAll!.query, "string");
  assert.equal("categorySlug" in viewAll!, true);
  assert.equal(typeof viewAll!.total, "number");
  assert.ok((viewAll!.total || 0) > english.products.length);
  for (const action of english.actions.filter((item) => item.type === "prompt")) {
    assert.equal(typeof action.query, "string");
    assert.ok(action.query);
  }
  const names = namesFor(english.products.map((product) => product.id));
  const has = (pattern: RegExp) => names.some((name) => pattern.test(name));
  assert.ok(has(/plywood|hdhmr|wood adhesive|mdf/), names.join(" | "));
  assert.ok(has(/telescopic|tandem/));
  assert.ok(has(/hinge|lift-up|lift up/));
  assert.ok(has(/kitchen basket|bottle pullout|magic corner|pantry|larder/));
  assert.ok(has(/waste bin|skirting/));
  assert.ok(has(/sink|faucet/));
  assert.ok(has(/chimney/));
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
  for (const [name, count] of counts) assert.ok(count <= 2, `${name} x${count}`);
  const firstOos = english.products.findIndex((product) => !product.inStock);
  const lastInStock = english.products.map((product) => product.inStock).lastIndexOf(true);
  if (firstOos >= 0 && lastInStock >= 0) assert.ok(lastInStock < firstOos);

  const hinglish = answerChatQuestion("modular kitchen me kya kya lagta hai", { citySlug: "lucknow" });
  assert.equal(numberedStages(hinglish.reply).length, 6);
  assert.match(hinglish.reply, /Conmart pe abhi yeh hai/);
  assert.match(hinglish.reply, /Carcass/);
  assert.ok(hinglish.products.length >= 6);
  assert.ok(hinglish.actions.some((action) => action.type === "prompt" && action.label === "Kitchen Chimneys"));

  const hindi = answerChatQuestion("किचन में क्या क्या लगता है", { citySlug: "lucknow" });
  assert.equal(numberedStages(hindi.reply).length, 6);
  assert.match(hindi.reply, /कारकस/);
  assert.match(hindi.reply, /सिंक/);
  assert.match(hindi.reply, /Conmart पर अभी ये है/);
  assert.ok(hindi.products.length >= 6);

  const plywood = answerChatQuestion("Plywood & HDHMR", { citySlug: "lucknow" });
  assert.equal(numberedStages(plywood.reply).length < 6, true);
  assert.match(plywood.reply, /Plywood & HDHMR|Carcass/);
  assert.doesNotMatch(plywood.reply, /Kitchen Chimneys|2\. Shutters/);
  const plywoodNames = namesFor(plywood.products.map((product) => product.id));
  assert.ok(plywoodNames.some((name) => /plywood|hdhmr|wood adhesive|mdf/.test(name)));
  assert.equal(plywoodNames.some((name) => /chimney|kitchen basket|telescopic/.test(name)), false);

  const cityId = (sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number }).id;
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 LIMIT 1").get(cityId) as { id: number };
  const bwp = sqlite.prepare("SELECT id FROM categories WHERE name = 'BWP Marine Plywood'").get() as { id: number };
  assert.ok(bwp, "seed should include BWP Marine Plywood");
  const inserted = sqlite.prepare(
    `INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing)
     VALUES ('chat-guide-oos-ply', 'CHAT-GUIDE-OOS', 'Chatguide OOS Marine Ply', 'bwp', '', 'Century', 'pc', 1, 0, 1800, 0, 'chatguide oos marine ply bwp', '', 'priced')`,
  ).run();
  const oosId = Number(inserted.lastInsertRowid);
  const variant = sqlite.prepare(
    `INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, enabled) VALUES (?, 'CHAT-GUIDE-OOS', 'Standard', 'Century', '', '', 250000, 1)`,
  ).run(oosId);
  sqlite.prepare(`INSERT INTO inventory (variant_id, store_id, qty, in_stock) VALUES (?, ?, 0, 0)`).run(Number(variant.lastInsertRowid), store.id);
  sqlite.prepare(`INSERT INTO product_images (product_id, url, sort_order, is_cover) VALUES (?, ?, 0, 1)`).run(
    oosId,
    "https://cdn-upload.hyperzod.app/public/9055/images/chat-guide-oos.webp",
  );
  sqlite.prepare(`INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)`).run(oosId, bwp.id);
  invalidateSearchIndex();

  const withOos = answerChatQuestion("modular kitchen", { citySlug: "lucknow" });
  const oosProduct = withOos.products.find((product) => product.id === oosId);
  assert.ok(oosProduct, "qty 0 kitchen board should remain visible");
  assert.equal(oosProduct!.inStock, false);
  assert.equal(oosProduct!.qty, 0);
  assertHttps(oosProduct!);
  assert.ok(withOos.products.findIndex((product) => product.inStock) < withOos.products.findIndex((product) => product.id === oosId));
  assert.equal(withOos.products.filter((product) => product.inStock).length + withOos.products.filter((product) => !product.inStock).length, withOos.products.length);

  const web = await GET(new Request("http://127.0.0.1/api/chat?q=modular%20kitchen&city=lucknow"));
  const webBody = (await web.json()) as { ok: boolean; reply: string; products: ChatProduct[]; actions: ChatAction[]; expandedTerms: string[] };
  assert.equal(webBody.ok, true);
  assert.equal(numberedStages(webBody.reply).length, 6);
  assert.ok(webBody.actions.some((action) => action.type === "prompt" && action.query === "Plywood & HDHMR"));
  assert.ok(webBody.actions.some((action) => action.type === "view_all" && action.href && action.categorySlug === null));
  for (const product of webBody.products) assertHttps(product);

  const posted = await POST(new Request("http://127.0.0.1/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ q: "kitchen me kya lagta hai", city: "lucknow" }),
  }));
  const postedBody = (await posted.json()) as { reply: string; products: ChatProduct[]; actions: ChatAction[] };
  assert.match(postedBody.reply, /Conmart pe abhi yeh hai/);
  assert.ok(postedBody.actions.some((action) => action.type === "prompt"));
  assert.ok(postedBody.products.length <= 10);

  const mobile = await handleV1(new Request("http://127.0.0.1/api/v1/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ q: "modular kitchen", city: "lucknow" }),
  }), ["chat"]);
  const mobileBody = (await mobile.json()) as { ok: boolean; data: { products: ChatProduct[]; actions: ChatAction[]; reply: string } };
  assert.equal(mobileBody.ok, true);
  assert.equal(numberedStages(mobileBody.data.reply).length, 6);
  assert.ok(mobileBody.data.actions.some((action) => action.type === "view_all" && typeof action.total === "number"));
  for (const product of mobileBody.data.products) {
    assertHttps(product);
    assert.equal(typeof product.inStock, "boolean");
    assert.equal(typeof product.qty, "number");
  }

  const projects: { q: string; stages: number; chip: string; reply: RegExp }[] = [
    { q: "wardrobe banana hai", stages: 5, chip: "Wardrobe Rails", reply: /Conmart pe abhi yeh hai/ },
    { q: "अलमारी", stages: 5, chip: "Wardrobe Rails", reply: /अलमारी|कारकस/ },
    { q: "bathroom renovation", stages: 5, chip: "WCs & Basins", reply: /Bathroom and sanitary/ },
    { q: "बाथरूम", stages: 5, chip: "Faucets & Showers", reply: /बाथरूम/ },
    { q: "room paint", stages: 4, chip: "Wall Putty", reply: /Shade Card/ },
    { q: "painting me kya lagta hai", stages: 4, chip: "Interior Emulsion", reply: /Conmart pe abhi yeh hai/ },
    { q: "पेंटिंग", stages: 4, chip: "Brushes & Rollers", reply: /पेंटिंग|पुट्टी|स्टेज/ },
    { q: "floor tiles", stages: 4, chip: "Tile Adhesive", reply: /Floor and wall tiling/ },
    { q: "tile lagwana hai", stages: 4, chip: "Epoxy Grout", reply: /Conmart pe abhi yeh hai/ },
    { q: "टाइल", stages: 4, chip: "Tile Spacers", reply: /टाइल/ },
    { q: "waterproofing", stages: 4, chip: "Damp Proof Coating", reply: /Waterproofing, stage by stage/ },
    { q: "seelan", stages: 4, chip: "Crack Fill", reply: /seelan/ },
    { q: "वाटरप्रूफिंग", stages: 4, chip: "Silicone Sealant", reply: /वाटरप्रूफिंग/ },
    { q: "electrical wiring", stages: 5, chip: "House Wire", reply: /Electrical wiring, stage by stage/ },
    { q: "ghar ki wiring", stages: 5, chip: "MCB & DB", reply: /Conmart pe abhi yeh hai/ },
    { q: "वायरिंग", stages: 5, chip: "Switches & Sockets", reply: /वायरिंग/ },
  ];
  for (const project of projects) {
    const result = answerChatQuestion(project.q, { citySlug: "lucknow" });
    assert.equal(numberedStages(result.reply).length, project.stages, project.q);
    assert.match(result.reply, project.reply, project.q);
    assert.ok(result.actions.some((action) => action.label === project.chip && action.type === "prompt"), project.q);
    assert.ok(result.products.length > 0, project.q);
    assert.ok(result.products.length <= 10, project.q);
    for (const product of result.products) assertHttps(product);
    const stockOrder = result.products.findIndex((product) => !product.inStock);
    const lastStocked = result.products.map((product) => product.inStock).lastIndexOf(true);
    if (stockOrder >= 0 && lastStocked >= 0) assert.ok(lastStocked < stockOrder, project.q);
  }

  const room = answerChatQuestion("wall paint", { citySlug: "lucknow" });
  assert.match(room.reply, /Surface prep/);
  assert.ok(room.products.filter((product) => /primer/i.test(product.title)).length <= 2);

  const yellow = answerChatQuestion("yellow paint", { citySlug: "lucknow" });
  assert.match(yellow.reply, /shade card/i);
  assert.equal(numberedStages(yellow.reply).length, 0);
  assert.equal(yellow.products.some((product) => /primer/i.test(product.title)), false);

  const primer = answerChatQuestion("yellow metal primer", { citySlug: "lucknow" });
  assert.equal(/stage by stage/i.test(primer.reply), false);
  assert.ok(primer.products.some((product) => /yellow metal primer/i.test(product.title)));

  const follow = answerChatQuestion("I dont need primer i need paint", {
    citySlug: "lucknow",
    history: [
      { role: "user", text: "yellow paint" },
      { role: "assistant", text: "We have Asian Paints TruCare Yellow Metal Primer available." },
    ],
  });
  assert.equal(follow.products.some((product) => /primer/i.test(product.title)), false);
  assert.equal(follow.reply.split(/\n/).some((line) => line.trim() === "."), false);
  assert.match(follow.reply, /shade card/i);
  assert.equal(numberedStages(follow.reply).length, 0);

  const wiring = answerChatQuestion("electrical wiring", { citySlug: "lucknow" });
  const wireNames = namesFor(wiring.products.map((product) => product.id));
  assert.ok(wireNames.some((name) => /wire|cable/.test(name)));
  const kitchenOnly = answerChatQuestion("modular kitchen", { citySlug: "lucknow" });
  const kitchenNames = namesFor(kitchenOnly.products.map((product) => product.id));
  assert.equal(kitchenNames.some((name) => /modular switch|socket|mcb|distribution board/.test(name)), false);

  process.env.GEMINI_API_KEY = "test-gemini-key";
  const originalFetch = globalThis.fetch;
  const staged = [
    "1. Carcass / Boards & Adhesive",
    "Boards and adhesive from the live list.",
    "2. Shutters & Profiles",
    "Shutters.",
    "3. Core Hardware",
    "Hinges and channels.",
    "4. Kitchen Accessories",
    "Baskets.",
    "5. Sink & Plumbing",
    "Sink and faucet.",
    "6. Appliances, Lighting & Finishing",
    "Chimney and lights.",
  ].join("\n");
  globalThis.fetch = (async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: staged }] } }],
  }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
  try {
    const live = await answerChatQuestionLive("modular kitchen", { citySlug: "lucknow" });
    assert.equal(numberedStages(live.reply).length, 6);
    assert.match(live.reply, /Carcass \/ Boards & Adhesive/);
    assert.ok(live.products.length >= 6);
    assert.ok(live.actions.some((action) => action.type === "prompt" && action.label === "Hinges & Channels"));
    const oosLive = live.products.find((product) => product.id === oosId);
    assert.ok(oosLive);
    assert.equal(oosLive!.inStock, false);
  } finally {
    globalThis.fetch = originalFetch;
  }

  globalThis.fetch = (async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: "Sure, here are a few kitchen items." }] } }],
  }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
  try {
    const fallback = await answerChatQuestionLive("modular kitchen", { citySlug: "lucknow" });
    assert.equal(numberedStages(fallback.reply).length, 6);
    assert.match(fallback.reply, /Conmart carries:/);
    assert.ok(fallback.actions.some((action) => action.type === "view_all"));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.GEMINI_API_KEY;
  }
});

test("openapi ChatAction schema lists prompt, category, and view_all", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();
  const response = await handleV1(new Request("http://127.0.0.1/api/v1/openapi.json"), ["openapi.json"]);
  const spec = (await response.json()) as {
    components: { schemas: { ChatAction: { properties: { type: { enum: string[] } }; required: string[] } } };
    paths: { "/chat": { get: { summary: string }; post: { summary: string } } };
  };
  assert.deepEqual(spec.components.schemas.ChatAction.properties.type.enum, ["prompt", "category", "view_all", "select_order", "confirm_cancel", "decline_cancel", "need_help", "select_return_item", "set_return_qty", "select_return_reason", "confirm_return", "decline_return", "select_cancel_reason", "keep_late_order", "cancel_late_order", "skip_cancel_comment"]);
  assert.deepEqual(spec.components.schemas.ChatAction.required, ["type", "label"]);
  assert.match(spec.paths["/chat"].get.summary, /ChatAction/);
  assert.match(spec.paths["/chat"].post.summary, /Plywood & HDHMR/);
  const ui = fs.readFileSync(path.join(process.cwd(), "src/components/shop-chrome.tsx"), "utf8");
  assert.match(ui, /data-chat-action="prompt"/);
  assert.match(ui, /action\.query \|\| action\.label/);
  assert.match(ui, /\/c\/\$\{action\.categorySlug\}/);
});
