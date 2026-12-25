import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { collapseGroupedListings } from "../src/lib/product-groups";
import { hasStructuredDetails, parseDetails } from "../src/lib/pdp-details";
import { matchesListing, parseListingQuery, sortListing, type ListingItem } from "../src/lib/listing";

test("journal records additive migration 0014 at 1795029000000", () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  const entry = journal.entries.find((item) => item.tag === "0014_pdp_product_groups");
  assert.ok(entry);
  assert.equal(entry?.when, 1795029000000);
  const sql = fs.readFileSync(path.join(process.cwd(), "drizzle/0014_pdp_product_groups.sql"), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS product_groups/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS product_group_members/);
  assert.equal(/DROP\s+TABLE/i.test(sql), false);
});

test("parseDetails extracts highlights, specifications, and features from details_html", () => {
  const parsed = parseDetails(`
    <p>Solid cabinet handle for shutters.</p>
    <h3>Specifications</h3>
    <ul>
      <li><strong>Brand:</strong> Ebco</li>
      <li><strong>Finish:</strong> Black</li>
      <li><strong>Size:</strong> 300mm</li>
    </ul>
    <h3>Features</h3>
    <ul><li>Soft grip</li><li>Corrosion resistant</li></ul>
  `);
  assert.equal(parsed.intro.includes("Solid cabinet handle"), true);
  assert.deepEqual(parsed.specs[0], { label: "Brand", value: "Ebco" });
  assert.equal(parsed.features.includes("Soft grip"), true);
  assert.equal(hasStructuredDetails(parsed), true);
  assert.equal(hasStructuredDetails(parseDetails("<p>Older product copy only.</p>")), false);
});

test("grouped listing cards collapse to one From-price family card", () => {
  const items: ListingItem[] = [
    { id: 1, slug: "a", name: "Handle 300", brand: "Ebco", pricePaise: 129000, comparePaise: null, image: null, qty: 2, variantId: 1, listing: "priced", featured: false, categoryId: 1, facets: {}, groupId: 9, optionCount: 2 },
    { id: 2, slug: "b", name: "Handle 400", brand: "Ebco", pricePaise: 149000, comparePaise: null, image: null, qty: 1, variantId: 2, listing: "priced", featured: false, categoryId: 1, facets: {}, groupId: 9, optionCount: 2 },
    { id: 3, slug: "c", name: "Standalone hinge", brand: "Ebco", pricePaise: 80000, comparePaise: null, image: null, qty: 4, variantId: 3, listing: "priced", featured: false, categoryId: 1, facets: {} },
  ];
  const collapsed = collapseGroupedListings(items);
  assert.equal(collapsed.length, 2);
  assert.equal(collapsed[0].pricePaise, 129000);
  assert.equal(collapsed[0].optionCount, 2);
  assert.equal(collapsed[1].id, 3);
});

test("qty 0 active products stay in category and search listings after in-stock items unless In stock only is selected", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "conmart-oos-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId, loadListing } = await import("../src/lib/read");
  const { loadCategoryShelf, loadSearchShelf } = await import("../src/lib/catalog-shelf");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = lucknowId();
  const category = sqlite.prepare("SELECT id, slug FROM categories WHERE enabled = 1 AND parent_id IS NOT NULL ORDER BY id LIMIT 1").get() as { id: number; slug: string };
  const rows = sqlite
    .prepare(
      `SELECT p.id as id, p.slug as slug, v.id as variantId FROM products p
       JOIN variants v ON v.product_id = p.id
       JOIN product_categories pc ON pc.product_id = p.id
       WHERE pc.category_id = ? AND p.enabled = 1
       ORDER BY p.id LIMIT 2`,
    )
    .all(category.id) as { id: number; slug: string; variantId: number }[];
  assert.equal(rows.length, 2);
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? LIMIT 1").get(cityId) as { id: number };
  sqlite.prepare("UPDATE products SET name = 'Visible In Stock Cement', search_text = 'visible stock cement ooscheck', brand = 'OosBrand' WHERE id = ?").run(rows[0].id);
  sqlite.prepare("UPDATE products SET name = 'Visible Zero Stock Cement', search_text = 'visible stock cement ooscheck', brand = 'OosBrand' WHERE id = ?").run(rows[1].id);
  sqlite.prepare("UPDATE inventory SET qty = 9, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(rows[0].variantId, store.id);
  sqlite.prepare("UPDATE inventory SET qty = 0, in_stock = 0 WHERE variant_id = ? AND store_id = ?").run(rows[1].variantId, store.id);

  const categoryItems = loadCategoryShelf(cityId, category.slug)?.items || [];
  const searchItems = loadSearchShelf(cityId, "ooscheck");
  assert.equal(categoryItems.some((item) => item.id === rows[1].id && item.qty === 0), true);
  assert.equal(searchItems.some((item) => item.id === rows[1].id && item.qty === 0), true);
  const searchOrder = sortListing(searchItems, "relevance");
  const inStockIndex = searchOrder.findIndex((item) => item.id === rows[0].id);
  const oosIndex = searchOrder.findIndex((item) => item.id === rows[1].id);
  assert.ok(inStockIndex >= 0 && oosIndex >= 0 && inStockIndex < oosIndex);

  const listed = loadListing({ cityId, categoryId: category.id, includeChildren: true });
  const stockOnly = listed.filter((item) => matchesListing(item, parseListingQuery({ stock: "1" })));
  assert.equal(stockOnly.some((item) => item.id === rows[1].id), false);
  assert.equal(stockOnly.some((item) => item.id === rows[0].id), true);
});
