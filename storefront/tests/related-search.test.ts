import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const dir = mkdtempSync(path.join(tmpdir(), "conmart-related-search-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";

test("hardware related products stay in the same range and never fall back to 3M Mirror Mount Tape", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId, productBySlug, relatedProducts } = await import("../src/lib/read");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  const hinge = sqlite
    .prepare(
      `SELECT p.id as id, p.slug as slug, p.name as name, p.brand as brand, c.name as categoryName
       FROM products p
       JOIN product_categories pc ON pc.product_id = p.id
       JOIN categories c ON c.id = pc.category_id
       WHERE p.enabled = 1 AND p.deleted_at IS NULL AND (p.name LIKE '%Hinge%' OR p.name LIKE '%Drawer Channel%' OR p.name LIKE '%Telescopic%')
       ORDER BY CASE WHEN p.brand = 'Ebco' THEN 0 ELSE 1 END, p.id LIMIT 1`,
    )
    .get() as { id: number; slug: string; name: string; brand: string; categoryName: string } | undefined;
  assert.ok(hinge, "catalog should include an Ebco hinge or drawer fitting");
  const product = productBySlug(hinge!.slug, lucknowId());
  assert.ok(product);
  const related = relatedProducts({
    cityId: lucknowId(),
    productId: product!.id,
    categoryName: product!.categoryName || hinge!.categoryName,
    name: product!.name,
    brand: product!.brand,
  });
  assert.ok(related.length >= 4, "hardware PDP should fill at least 4 related items");
  assert.equal(related.some((item) => item.id === product!.id), false);
  assert.equal(
    related.some((item) => /3m mirror mount tape/i.test(item.name)),
    false,
    "hardware fittings must not fall back to 3M Mirror Mount Tape",
  );
  const relatedIds = related.map((item) => item.id);
  const categoryHits = sqlite
    .prepare(
      `SELECT COUNT(*) as n FROM product_categories pc
       WHERE pc.product_id IN (${relatedIds.join(",") || "0"})
         AND pc.category_id IN (SELECT category_id FROM product_categories WHERE product_id = ?)`,
    )
    .get(product!.id) as { n: number };
  const brandHits = related.filter((item) => item.brand && item.brand === product!.brand).length;
  const complementary = related.filter((item) => /hinge|handle|screw|channel|drawer|slide|lock/i.test(`${item.name} ${item.reason}`)).length;
  assert.ok(categoryHits.n > 0 || brandHits > 0 || complementary > 0, "related items should be same-category, same-brand, or complementary hardware");
});

test("searching ebco matches brand Ebco even when the name omits Ebco, with in-stock first", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId, loadListing } = await import("../src/lib/read");
  const { suggestCatalog } = await import("../src/lib/search-suggest");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = lucknowId();
  const rows = sqlite
    .prepare(
      `SELECT p.id as id, v.id as variantId FROM products p
       JOIN variants v ON v.product_id = p.id AND v.enabled = 1
       WHERE p.enabled = 1 AND p.deleted_at IS NULL AND lower(p.name) NOT LIKE '%ebco%' AND lower(p.name) NOT LIKE '%hinge%'
       ORDER BY p.id LIMIT 2`,
    )
    .all() as { id: number; variantId: number }[];
  assert.equal(rows.length, 2);
  sqlite.prepare("UPDATE products SET brand = 'Ebco', name = 'Soft Close Cabinet Fitting', summary = 'Cabinet hardware', search_text = 'cabinet fitting hardware', sku = 'EBCO-BRAND-IN' WHERE id = ?").run(rows[0].id);
  sqlite.prepare("UPDATE products SET brand = 'Ebco', name = 'Telescopic Channel Fitting', summary = 'Drawer hardware', search_text = 'drawer fitting hardware', sku = 'EBCO-BRAND-OUT' WHERE id = ?").run(rows[1].id);
  sqlite.prepare("UPDATE variants SET sku = 'EBCO-BRAND-IN' WHERE id = ?").run(rows[0].variantId);
  sqlite.prepare("UPDATE variants SET sku = 'EBCO-BRAND-OUT' WHERE id = ?").run(rows[1].variantId);
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? AND enabled = 1 LIMIT 1").get(cityId) as { id: number };
  sqlite.prepare("UPDATE inventory SET qty = 12, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(rows[0].variantId, store.id);
  sqlite.prepare("UPDATE inventory SET qty = 0, in_stock = 0 WHERE variant_id = ? AND store_id = ?").run(rows[1].variantId, store.id);

  const listed = loadListing({ cityId, query: "ebco" });
  const brandOnly = listed.filter((item) => item.id === rows[0].id || item.id === rows[1].id);
  assert.equal(brandOnly.length, 2, "brand search must return Ebco products whose names omit Ebco");
  assert.equal(listed.some((item) => item.id === rows[1].id && item.qty === 0), true, "qty 0 active products stay visible in search");
  const firstBrand = listed.findIndex((item) => item.id === rows[0].id);
  const secondBrand = listed.findIndex((item) => item.id === rows[1].id);
  assert.ok(firstBrand >= 0 && secondBrand >= 0);
  assert.ok(firstBrand < secondBrand, "in-stock brand matches should rank before out-of-stock matches");

  const suggested = suggestCatalog("ebco", "lucknow", { limit: 200 });
  assert.equal(suggested.products.some((item) => item.id === rows[0].id), true);
  assert.equal(suggested.products.some((item) => item.id === rows[1].id), true);
});
