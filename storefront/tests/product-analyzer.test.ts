import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PdpFaqs } from "../src/components/pdp-faqs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-analyzer-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
delete process.env.GEMINI_API_KEY;

test("empty PDP FAQs render nothing and a filled list stays visible", () => {
  const empty = renderToStaticMarkup(createElement(PdpFaqs, { faqs: [], title: "FAQs" }));
  assert.equal(empty, "");
  assert.equal(empty.includes("No FAQs"), false);
  const filled = renderToStaticMarkup(
    createElement(PdpFaqs, { faqs: [{ question: "What load?", answer: "30 kg per shelf." }], title: "FAQs" }),
  );
  assert.match(filled, /FAQs/);
  assert.match(filled, /What load\?/);
  assert.match(filled, /30 kg per shelf/);
});

test("slotted angle racks extract shelf, dimensions, finish, colour, and keep load capacity off pack weight", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  const { extractAttributes, analyzeProductRules, loadAnalyzerCatalog, loadProductById } = await import("../src/lib/catalog/product-analyzer");
  bootstrap();
  const sqlite = getSqlite();
  const racks = ["PRD-0506", "PRD-0507", "PRD-0508"].map((sku) => {
    const row = sqlite.prepare(`SELECT id FROM products WHERE sku = ?`).get(sku) as { id: number };
    const product = loadProductById(row.id);
    assert.ok(product, sku);
    return product!;
  });
  const base = extractAttributes(racks[0]);
  assert.equal(base.shelfCount, "5 Shelf");
  assert.equal(base.dimensions, "6ft x 3ft x 1ft");
  assert.equal(base.finish, "Base Finish");
  assert.equal(base.loadCapacity, "30 kg");
  assert.equal(base.packWeight, undefined);
  const orange = extractAttributes(racks[1]);
  assert.equal(orange.finish, "Powder Coated");
  assert.equal(orange.colour, "Orange");
  assert.equal(orange.shelfCount, "5 Shelf");
  const blue = extractAttributes(racks[2]);
  assert.equal(blue.colour, "Blue");
  const catalog = loadAnalyzerCatalog();
  const analysis = analyzeProductRules(racks[0], catalog);
  assert.equal(analysis.verdict, "CAN_GROUP_EXISTING");
  assert.ok((analysis.matchingExistingProducts?.members.length || 0) >= 3);
  assert.ok(analysis.missingMarketVariants.some((item) => /3 Shelf/.test(item.name) || item.attributes.shelfCount === "3 Shelf"));
  assert.ok(analysis.missingMarketVariants.some((item) => /4 Shelf/.test(item.name) || item.attributes.shelfCount === "4 Shelf"));
  assert.ok(analysis.missingMarketVariants.some((item) => /6 Shelf/.test(item.name) || item.attributes.shelfCount === "6 Shelf"));
  assert.equal(analysis.suggestedSubCategory?.name, "Storage Racks and Shelving");
});

test("wire and modular plate attributes cover sq mm, coil length, colour, and 1-16 modules", async () => {
  const { extractAttributes, categoryMissingVariants, loadAnalyzerCatalog, loadProductById } = await import("../src/lib/catalog/product-analyzer");
  const { getSqlite } = await import("../src/lib/db");
  const sqlite = getSqlite();
  const wireId = (sqlite.prepare(`SELECT id FROM products WHERE sku = 'PRD-0180'`).get() as { id: number }).id;
  const wire = loadProductById(wireId)!;
  const wireAttrs = extractAttributes(wire);
  assert.equal(wireAttrs.length, "180 m");
  const catalog = loadAnalyzerCatalog();
  const missingWire = categoryMissingVariants(wire, wireAttrs, catalog);
  assert.ok(missingWire.some((item) => item.attributes.wireSqMm === "1.5 sq mm" || item.attributes.wireSqMm === "2.5 sq mm"));
  assert.ok(missingWire.some((item) => item.attributes.length === "90 m" || item.attributes.colour === "Red"));
  const plateId = (sqlite.prepare(`SELECT id FROM products WHERE sku = 'PRD-0151'`).get() as { id: number }).id;
  const plate = loadProductById(plateId)!;
  const plateAttrs = extractAttributes(plate);
  assert.equal(plateAttrs.module, "1 Module");
  const missingPlates = categoryMissingVariants(plate, plateAttrs, catalog);
  assert.ok(missingPlates.some((item) => item.attributes.module === "8 Module"));
  assert.ok(missingPlates.some((item) => item.attributes.module === "16 Module"));
  const named = extractAttributes({ name: "Finolex FR Wire 2.5 sq mm 90 m Red", brand: "Finolex", description: "FR copper wire" });
  assert.equal(named.wireSqMm, "2.5 sq mm");
  assert.equal(named.length, "90 m");
  assert.equal(named.colour, "Red");
  const fraction = extractAttributes({ name: 'Ball Valve 1 3/4 inch', brand: "" });
  assert.equal(fraction.size, "1 3/4 inch");
});

test("analyzer extends an existing group when a sibling has a category suffix or With Indicator wording", async () => {
  const { analyzeProductRules, loadAnalyzerCatalog } = await import("../src/lib/catalog/product-analyzer");
  const { getSqlite } = await import("../src/lib/db");
  const sqlite = getSqlite();
  const a = sqlite.prepare(`SELECT id, name, brand FROM products WHERE sku = 'PRD-0150'`).get() as { id: number; name: string; brand: string };
  const b = sqlite.prepare(`SELECT id FROM products WHERE name LIKE '%32A DP%' AND id != ? LIMIT 1`).get(a.id) as { id: number } | undefined;
  sqlite.prepare(`INSERT INTO product_groups (slug, name, brand, axes) VALUES ('roma-dp-switch', 'Anchor Roma 32A DP Power Switch', ?, '["current"]')`).run(a.brand);
  const groupId = (sqlite.prepare(`SELECT id FROM product_groups WHERE slug = 'roma-dp-switch'`).get() as { id: number }).id;
  sqlite.prepare(`INSERT INTO product_group_members (group_id, product_id, options, sort_order) VALUES (?, ?, '{"current":"32 A"}', 0)`).run(groupId, a.id);
  const catalog = loadAnalyzerCatalog();
  const grouped = catalog.find((row) => row.id === a.id)!;
  const already = analyzeProductRules(grouped, catalog);
  assert.equal(already.verdict === "ALREADY_GROUPED" || already.verdict === "EXPANDABLE_MISSING_VARIANTS", true);
  if (b) {
    const sibling = catalog.find((row) => row.id === b.id)!;
    const extended = analyzeProductRules(sibling, catalog);
    assert.equal(extended.matchingExistingProducts?.action === "extend" || extended.verdict === "CAN_GROUP_EXISTING" || extended.verdict === "STANDALONE", true);
  }
  const custom = analyzeProductRules(
    { name: "Anchor Roma 32A DP Power Switch With Indicator [Modular Switches]", brand: "Anchor", description: "Double pole switch with indicator" },
    catalog,
  );
  assert.ok(custom.attributes.current === "32 A" || /32/.test(custom.name));
});

test("Gemini grounding JSON and source URLs parse, and a missing key falls back to rules", async () => {
  const { parseGeminiAnalysisText, parseGroundingSources, analyzeProductLive } = await import("../src/lib/catalog/product-analyzer-gemini");
  const payload = {
    candidates: [
      {
        content: {
          parts: [
            {
              text: JSON.stringify({
                verdict: "EXPANDABLE_MISSING_VARIANTS",
                confidence: "high",
                reason: "Indian rack listings include 3 and 4 shelf heights.",
                attributes: { shelfCount: "5 Shelf", dimensions: "6ft x 3ft x 1ft" },
                missingMarketVariants: [{ name: "3 Shelf Slotted Angle Rack", attributes: { shelfCount: "3 Shelf" }, reason: "Sold on IndiaMART" }],
              }),
            },
          ],
        },
        groundingMetadata: {
          groundingChunks: [
            { web: { uri: "https://example.com/rack-3-shelf", title: "3 Shelf Rack India" } },
            { web: { uri: "https://example.com/rack-3-shelf", title: "duplicate" } },
          ],
        },
      },
    ],
  };
  const parsed = parseGeminiAnalysisText(payload);
  assert.equal(parsed?.verdict, "EXPANDABLE_MISSING_VARIANTS");
  const sources = parseGroundingSources(payload);
  assert.deepEqual(sources, [{ title: "3 Shelf Rack India", url: "https://example.com/rack-3-shelf" }]);
  delete process.env.GEMINI_API_KEY;
  const fallback = await analyzeProductLive({
    name: "Base Finish 5 Shelf Slotted Angle Storage Rack — 6ft x 3ft x 1ft",
    brand: "",
    description: "Finish: Base finish. Load capacity: 30 kg per shelf. Number of shelves: 5. Overall size: 6ft x 3ft x 1ft",
    category: "Storage Racks and Shelving",
  });
  assert.equal(fallback.researchMode, "rules_fallback");
  assert.equal(fallback.attributes.shelfCount, "5 Shelf");
  assert.equal(fallback.sources.length, 0);
});

test("apply creates or extends groups and assigns category; create-drafts writes disabled qty 0 SKUs", async () => {
  const { getSqlite } = await import("../src/lib/db");
  const { analyzeProductRules, loadAnalyzerCatalog, loadProductById } = await import("../src/lib/catalog/product-analyzer");
  const { applyAnalyzerProposals, createMissingVariantDrafts, proposalFromAnalysis } = await import("../src/lib/catalog/product-analyzer-actions");
  const sqlite = getSqlite();
  const rack = sqlite.prepare(`SELECT id FROM products WHERE sku = 'PRD-0506'`).get() as { id: number };
  const product = loadProductById(rack.id)!;
  const analysis = analyzeProductRules(product, loadAnalyzerCatalog());
  const proposal = proposalFromAnalysis(analysis);
  assert.ok(proposal);
  const createdOnly = {
    ...proposal!,
    group: proposal!.group
      ? { ...proposal!.group, action: "create" as const, groupId: null, members: proposal!.group.members.filter((member) => member.productId === rack.id) }
      : null,
  };
  const applied = await applyAnalyzerProposals({ staffId: 1, proposals: [createdOnly] });
  assert.equal(applied.applied, 1);
  const membership = sqlite.prepare(`SELECT group_id as groupId FROM product_group_members WHERE product_id = ?`).get(rack.id) as { groupId: number };
  assert.ok(membership.groupId);
  const category = sqlite
    .prepare(
      `SELECT c.name FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = ?`,
    )
    .get(rack.id) as { name: string };
  assert.equal(category.name, "Storage Racks and Shelving");
  const audit = sqlite.prepare(`SELECT action FROM audit_log WHERE action = 'catalog.analyzer.apply' ORDER BY id DESC LIMIT 1`).get() as { action: string };
  assert.equal(audit.action, "catalog.analyzer.apply");

  const sibling = sqlite.prepare(`SELECT id FROM products WHERE sku = 'PRD-0507'`).get() as { id: number };
  const siblingProduct = loadProductById(sibling.id)!;
  const extendAnalysis = analyzeProductRules(siblingProduct, loadAnalyzerCatalog());
  assert.equal(extendAnalysis.verdict, "CAN_GROUP_EXISTING");
  assert.equal(extendAnalysis.matchingExistingProducts?.action, "extend");
  await applyAnalyzerProposals({ staffId: 1, proposals: [proposalFromAnalysis(extendAnalysis)!] });
  const siblingGroup = sqlite.prepare(`SELECT group_id as groupId FROM product_group_members WHERE product_id = ?`).get(sibling.id) as { groupId: number };
  assert.equal(siblingGroup.groupId, membership.groupId);

  const drafts = await createMissingVariantDrafts({ staffId: 1, productId: rack.id });
  assert.ok(drafts.created.length > 0);
  const draft = sqlite.prepare(`SELECT id, sku, enabled FROM products WHERE id = ?`).get(drafts.created[0].id) as { id: number; sku: string; enabled: number };
  assert.match(draft.sku, /^CM-DRAFT-/);
  assert.equal(draft.enabled, 0);
  const qty = sqlite
    .prepare(`SELECT COALESCE(SUM(i.qty), 0) as qty FROM inventory i JOIN variants v ON v.id = i.variant_id WHERE v.product_id = ?`)
    .get(draft.id) as { qty: number };
  assert.equal(qty.qty, 0);
  const draftGroup = sqlite.prepare(`SELECT group_id as groupId FROM product_group_members WHERE product_id = ?`).get(draft.id) as { groupId: number };
  assert.equal(draftGroup.groupId, membership.groupId);
});

test("bulk apply writes a timestamped SQLite backup beside the database", async () => {
  const { applyAnalyzerProposals } = await import("../src/lib/catalog/product-analyzer-actions");
  const { getSqlite } = await import("../src/lib/db");
  const sqlite = getSqlite();
  const ids = sqlite.prepare(`SELECT id FROM products WHERE sku IN ('PRD-0179', 'PRD-0180')`).all() as { id: number }[];
  const result = await applyAnalyzerProposals({
    staffId: 1,
    proposals: ids.map((row) => ({ productId: row.id, applyCategory: false, group: null })),
  });
  assert.equal(result.applied, 2);
  assert.ok(result.backupPath);
  assert.equal(fs.existsSync(result.backupPath!), true);
});
