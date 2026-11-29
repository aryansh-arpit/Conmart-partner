import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildCatalog, isConstructionRow, MAX_ORDER_QTY, openingFromStock, type CatalogSourceRow } from "../src/lib/catalog-import";
import { CONSTRUCTION_CATEGORIES } from "../src/lib/facet-config";
import { extractFacets, facetCoverage } from "../src/lib/facets";
import { rewriteLocation } from "../src/lib/location-copy";

const source = JSON.parse(fs.readFileSync(path.join(process.cwd(), "data/seed/catalog-source.json"), "utf8")) as { rows: CatalogSourceRow[] };

test("catalog import keeps the 667 construction rows and drops demo leftovers", () => {
  const demo = source.rows.filter((row) => !isConstructionRow(row));
  assert.equal(demo.length, 60);
  assert.ok(demo.every((row) => row.recordType.includes("Demo leftover")));
  const built = buildCatalog(source.rows);
  assert.equal(built.products.length, 667);
  assert.equal(built.dropped, 60);
  assert.equal(new Set(built.products.map((product) => product.categoryName)).size, 17);
  for (const name of CONSTRUCTION_CATEGORIES) {
    assert.ok(built.products.some((product) => product.categoryName === name), name);
  }
  assert.equal(built.products.some((product) => /burger|mascara|chocolate|krisper/i.test(product.name)), false);
  const children = built.categories.filter((category) => category.parentName);
  assert.ok(children.length >= 200, `subcategories ${children.length}`);
  assert.equal(MAX_ORDER_QTY, 999);
  assert.deepEqual(openingFromStock("40"), { qty: 40, inStock: true });
  assert.ok(source.rows.filter(isConstructionRow).every((row) => row.minQty === "1" && row.maxQty === "1"));
});

test("bangalore delivery copy becomes Lucknow and other mentions are flagged", () => {
  const obvious = rewriteLocation("60-Minute Bangalore Delivery to active zones. Bangalore Fulfilment: quick.");
  assert.match(obvious.text, /Lucknow/);
  assert.equal(/bangalore/i.test(obvious.text), false);
  const company = rewriteLocation("Made at the Bangalore facility since 1997.");
  assert.match(company.text, /Bangalore facility/);
  assert.equal(company.flags.length, 1);
});

test("every category exposes brand and price, and specific facets fill where the data has them", () => {
  const built = buildCatalog(source.rows);
  const coverage = facetCoverage(built.products.map((product) => ({ category: product.categoryName, facets: product.facets })));
  assert.equal(coverage.length, 17);
  for (const row of coverage) {
    const keys = new Map(row.facets.map((facet) => [facet.key, facet]));
    assert.equal(keys.get("brand")?.kind, "multi", row.category);
    assert.equal(keys.get("price")?.kind, "range", row.category);
    assert.equal(keys.get("in_stock")?.kind, "stock", row.category);
    const withBrand = built.products.filter((product) => product.categoryName === row.category && product.brand);
    if (withBrand.length) assert.ok((keys.get("brand")?.products || 0) > 0, row.category);
  }
  const cement = coverage.find((row) => row.category === "Cement & Binders");
  assert.ok((cement?.facets.find((facet) => facet.key === "grade")?.products || 0) > 0);
  assert.ok((cement?.facets.find((facet) => facet.key === "bag_kg")?.products || 0) > 0);
  const paint = coverage.find((row) => row.category === "Paints & Finishes");
  assert.ok((paint?.facets.find((facet) => facet.key === "paint_type")?.products || 0) > 0);
  assert.ok((paint?.facets.find((facet) => facet.key === "pack")?.products || 0) > 0);
  const electrical = coverage.find((row) => row.category === "Electrical & Lighting");
  assert.ok((electrical?.facets.find((facet) => facet.key === "sqmm")?.products || 0) > 0);
  assert.ok((electrical?.facets.find((facet) => facet.key === "length_m")?.products || 0) > 0);
  assert.ok((electrical?.facets.find((facet) => facet.key === "colour")?.products || 0) > 0);
  const general = coverage.find((row) => row.category === "General Construction Materials");
  assert.ok(general?.facets.some((facet) => facet.key === "diameter_mm"));
  assert.ok(general?.facets.some((facet) => facet.key === "steel_grade"));
  const synthetic = extractFacets({
    category: "General Construction Materials",
    subcategory: "TMT Bars",
    brand: "Tata Tiscon",
    model: "Fe550D",
    size: "12 mm",
    unit: "kg",
    name: "TMT bar Fe550D 12mm",
    specs: "Thermo mechanically treated Fe 550D",
  });
  assert.deepEqual(synthetic.diameter_mm, ["12 mm"]);
  assert.ok(synthetic.steel_grade?.includes("Fe550D"));
  assert.equal(synthetic.brand?.[0], "Tata Tiscon");
});
