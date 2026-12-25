import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const dir = mkdtempSync(path.join(tmpdir(), "conmart-pdp-related-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";

test("relatedProducts stays complementary and finishes in milliseconds on the seeded catalog", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId, productBySlug, relatedProducts } = await import("../src/lib/read");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = lucknowId();
  const catalog = sqlite.prepare("SELECT COUNT(*) as n FROM products WHERE enabled = 1 AND deleted_at IS NULL").get() as { n: number };
  assert.ok(catalog.n >= 200, "benchmark catalog should be a realistic multi-product DB");

  const cases = [
    {
      label: "paint",
      sql: `SELECT p.id as id, p.slug as slug, p.name as name, p.brand as brand, c.name as categoryName
            FROM products p JOIN product_categories pc ON pc.product_id = p.id JOIN categories c ON c.id = pc.category_id
            WHERE p.enabled = 1 AND p.deleted_at IS NULL AND p.sku = 'PRD-0091' LIMIT 1`,
      expect: [/brush/i, /primer/i, /putty/i],
    },
    {
      label: "lights",
      sql: `SELECT p.id as id, p.slug as slug, p.name as name, p.brand as brand, c.name as categoryName
            FROM products p JOIN product_categories pc ON pc.product_id = p.id JOIN categories c ON c.id = pc.category_id
            WHERE p.enabled = 1 AND p.deleted_at IS NULL AND (p.name LIKE '%COB%' OR p.name LIKE '%LED%Light%' OR p.sku = 'PRD-0085')
            ORDER BY CASE WHEN p.sku = 'PRD-0085' THEN 0 ELSE 1 END, p.id LIMIT 1`,
      expect: [/switch|plate/i, /holder/i],
    },
    {
      label: "cement",
      sql: `SELECT p.id as id, p.slug as slug, p.name as name, p.brand as brand, c.name as categoryName
            FROM products p JOIN product_categories pc ON pc.product_id = p.id JOIN categories c ON c.id = pc.category_id
            WHERE p.enabled = 1 AND p.deleted_at IS NULL AND p.sku = 'PRD-0001' LIMIT 1`,
      expect: [/waterproof|damp|crack/i, /trowel|float/i],
    },
  ];

  for (const row of cases) {
    const productRow = sqlite.prepare(row.sql).get() as { id: number; slug: string; name: string; brand: string; categoryName: string };
    assert.ok(productRow, `${row.label} product should exist`);
    const product = productBySlug(productRow.slug, cityId);
    assert.ok(product);
    const started = process.hrtime.bigint();
    const related = relatedProducts({
      cityId,
      productId: product!.id,
      categoryName: product!.categoryName || productRow.categoryName,
      name: product!.name,
      brand: product!.brand,
    });
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(related.length >= 2, `${row.label} should return complementary items`);
    assert.equal(related.some((item) => item.id === product!.id), false);
    const haystack = related.map((item) => `${item.name} ${item.reason}`).join(" | ");
    for (const pattern of row.expect) {
      assert.match(haystack, pattern, `${row.label} related items should include ${pattern}: ${haystack}`);
    }
    assert.ok(elapsedMs < 50, `${row.label} relatedProducts took ${elapsedMs.toFixed(1)}ms`);
    const cachedStarted = process.hrtime.bigint();
    const cached = relatedProducts({
      cityId,
      productId: product!.id,
      categoryName: product!.categoryName || productRow.categoryName,
      name: product!.name,
      brand: product!.brand,
    });
    const cachedMs = Number(process.hrtime.bigint() - cachedStarted) / 1e6;
    assert.deepEqual(cached.map((item) => item.id), related.map((item) => item.id));
    assert.ok(cachedMs < 5, `${row.label} cached relatedProducts took ${cachedMs.toFixed(1)}ms`);
  }
});

test("variants(product_id) is indexed idempotently on boot", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  const { ensureAdditive } = await import("../src/lib/additive-migrate");
  bootstrap();
  const sqlite = getSqlite();
  const indexes = sqlite.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'variants'").all() as { name: string; sql: string | null }[];
  assert.equal(indexes.some((index) => index.name === "variants_product_id"), true);
  sqlite.exec("CREATE INDEX IF NOT EXISTS variants_product_id ON variants (product_id)");
  ensureAdditive(sqlite);
  const again = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'variants_product_id'").get() as { name: string } | undefined;
  assert.equal(again?.name, "variants_product_id");
});
