import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { gzipSync } from "node:zlib";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-search-index-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { handleV1 } = await import("../src/lib/v1/router");
  return { sqlite: db.getSqlite(), handleV1 };
})();

type IndexBody = {
  ok: boolean;
  data: {
    city: { id: number; slug: string; name: string };
    generatedAt: string;
    products: {
      id: number;
      slug: string;
      name: string;
      brand: string;
      sku: string;
      categorySlugs: string[];
      categoryName: string;
      pricePaise: number;
      mrpPaise: number | null;
      imageUrl: string | null;
      inStock: boolean;
      groupId: number | null;
      haystack: string;
    }[];
    categories: { id: number; slug: string; name: string; parentId: number | null; descendantSlugs: string[] }[];
    synonyms: { id: string; terms: string[] }[];
  };
};

describe("api v1 search index", { concurrency: false }, () => {
  test("returns compact multi-city index with ETag, 304, Cache-Control, and CORS", async () => {
    const { sqlite, handleV1 } = await ready;

    const omitted = await handleV1(new Request("http://127.0.0.1/api/v1/search/index"), ["search", "index"]);
    assert.equal(omitted.status, 200);
    const omittedBody = (await omitted.json()) as IndexBody;
    assert.equal(omittedBody.ok, true);
    assert.equal(omittedBody.data.city.slug, "lucknow");

    sqlite.prepare("UPDATE cities SET enabled = 1 WHERE slug = 'kanpur'").run();

    const lucknow = await handleV1(new Request("http://127.0.0.1/api/v1/search/index?city=lucknow"), ["search", "index"]);
    assert.equal(lucknow.status, 200);
    assert.equal(lucknow.headers.get("cache-control"), "public, max-age=60, stale-while-revalidate=300");
    const etag = lucknow.headers.get("etag");
    assert.ok(etag);
    const body = (await lucknow.json()) as IndexBody;
    assert.equal(body.data.city.slug, "lucknow");
    assert.ok(body.data.products.length > 100);
    const sample = body.data.products[0];
    for (const key of ["id", "slug", "name", "brand", "sku", "categorySlugs", "pricePaise", "mrpPaise", "imageUrl", "inStock", "groupId"]) {
      assert.ok(key in sample, key);
    }
    assert.ok(Array.isArray(sample.categorySlugs));
    const plywood = body.data.categories.find((category) => category.slug === "plywood-and-boards");
    assert.ok(plywood);
    assert.ok(plywood!.descendantSlugs.includes("plywood-and-boards"));
    assert.ok(plywood!.descendantSlugs.length > 1);
    assert.ok(body.data.synonyms.some((group) => group.terms.includes("toti")));
    assert.ok(body.data.synonyms.some((group) => group.terms.includes("commode")));
    assert.ok(body.data.synonyms.some((group) => group.terms.includes("kabja")));

    const raw = JSON.stringify({ ok: true, data: body.data });
    assert.ok(raw.length > 1000);
    assert.ok(gzipSync(raw).length < raw.length);

    const notModified = await handleV1(
      new Request("http://127.0.0.1/api/v1/search/index?city=lucknow", { headers: { "if-none-match": etag || "" } }),
      ["search", "index"],
    );
    assert.equal(notModified.status, 304);
    assert.equal(notModified.headers.get("etag"), etag);

    const kanpur = await handleV1(new Request("http://127.0.0.1/api/v1/search/index?city=kanpur"), ["search", "index"]);
    assert.equal(kanpur.status, 200);
    const kanpurBody = (await kanpur.json()) as IndexBody;
    assert.equal(kanpurBody.data.city.slug, "kanpur");
    assert.equal(kanpurBody.data.products.length, body.data.products.length);

    const unknown = await handleV1(new Request("http://127.0.0.1/api/v1/search/index?city=not-a-city"), ["search", "index"]);
    assert.equal(unknown.status, 404);

    const cors = await handleV1(
      new Request("http://127.0.0.1/api/v1/search/index?city=lucknow", { headers: { origin: "https://conmart-customer-app.onrender.com" } }),
      ["search", "index"],
    );
    assert.equal(cors.headers.get("access-control-allow-origin"), "https://conmart-customer-app.onrender.com");
    assert.match(cors.headers.get("access-control-expose-headers") || "", /ETag/i);
  });

  test("invalidates the cached index after a catalog write", async () => {
    const { sqlite, handleV1 } = await ready;
    const first = await handleV1(new Request("http://127.0.0.1/api/v1/search/index?city=lucknow"), ["search", "index"]);
    const firstEtag = first.headers.get("etag");
    const firstBody = (await first.json()) as IndexBody;
    const product = firstBody.data.products.find((row) => /action tesa/i.test(row.name));
    assert.ok(product);
    sqlite.prepare("UPDATE products SET name = ? WHERE id = ?").run(`${product!.name} CacheBust`, product!.id);
    const second = await handleV1(new Request("http://127.0.0.1/api/v1/search/index?city=lucknow"), ["search", "index"]);
    const secondBody = (await second.json()) as IndexBody;
    assert.notEqual(second.headers.get("etag"), firstEtag);
    assert.ok(secondBody.data.products.some((row) => row.id === product!.id && /CacheBust/.test(row.name)));
    sqlite.prepare("UPDATE products SET name = ? WHERE id = ?").run(product!.name, product!.id);
  });

  test("Action te returns Action Tesa products and zero Tees/Templates categories", async () => {
    const { handleV1 } = await ready;
    const suggest = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=Action%20te&city=lucknow"), ["search", "suggest"]);
    const suggestBody = (await suggest.json()) as { data: { categories: { name: string }[]; products: { title: string; brand: string }[] } };
    assert.ok(suggestBody.data.products.length > 0);
    assert.ok(suggestBody.data.products.every((product) => /action tesa/i.test(`${product.title} ${product.brand}`)));
    assert.equal(suggestBody.data.categories.length, 0);
    assert.equal(suggestBody.data.categories.some((category) => /tees|templates/i.test(category.name)), false);

    const search = await handleV1(new Request("http://127.0.0.1/api/v1/search?q=Action%20te&city=lucknow"), ["search"]);
    const searchBody = (await search.json()) as { data: { categories: { name: string }[]; products: { title: string }[] } };
    assert.equal(searchBody.data.categories.some((category) => /tees|templates/i.test(category.name)), false);
    assert.ok(searchBody.data.products.some((product) => /action tesa/i.test(product.title)));

    const toti = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=toti&city=lucknow"), ["search", "suggest"]);
    const totiBody = (await toti.json()) as { data: { categories: { name: string }[]; products: { title: string }[] } };
    assert.equal(totiBody.data.categories.some((category) => /tapes/i.test(category.name)), false);
    assert.ok(totiBody.data.products.some((product) => /tap|faucet|cock|mixer|shower/i.test(product.title)));
  });

  test("in-stock products rank ahead of out-of-stock matches that stay visible", async () => {
    const { sqlite, handleV1 } = await ready;
    const rows = sqlite
      .prepare(
        `SELECT p.id, v.id as variantId FROM products p
         JOIN variants v ON v.product_id = p.id AND v.enabled = 1
         WHERE p.enabled = 1 AND p.deleted_at IS NULL AND p.name LIKE '%Action Tesa%'
         ORDER BY p.id LIMIT 2`,
      )
      .all() as { id: number; variantId: number }[];
    assert.equal(rows.length, 2);
    const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = (SELECT id FROM cities WHERE slug = 'lucknow') LIMIT 1").get() as { id: number };
    sqlite.prepare("UPDATE inventory SET qty = 0, in_stock = 0 WHERE variant_id = ? AND store_id = ?").run(rows[0].variantId, store.id);
    sqlite.prepare("UPDATE inventory SET qty = 8, in_stock = 1 WHERE variant_id = ? AND store_id = ?").run(rows[1].variantId, store.id);

    const suggest = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=Action%20Tesa&city=lucknow&limit=20"), ["search", "suggest"]);
    const body = (await suggest.json()) as { data: { products: { id: number; inStock?: boolean; qty?: number }[] } };
    const ids = body.data.products.map((product) => product.id);
    assert.ok(ids.includes(rows[0].id), "out-of-stock Action Tesa stays visible");
    assert.ok(ids.includes(rows[1].id));
    assert.ok(ids.indexOf(rows[1].id) < ids.indexOf(rows[0].id), "in-stock match ranks ahead of qty=0");

    const index = await handleV1(new Request("http://127.0.0.1/api/v1/search/index?city=lucknow"), ["search", "index"]);
    const indexBody = (await index.json()) as IndexBody;
    const oos = indexBody.data.products.find((product) => product.id === rows[0].id);
    const stocked = indexBody.data.products.find((product) => product.id === rows[1].id);
    assert.equal(oos?.inStock, false);
    assert.equal(stocked?.inStock, true);
  });

  test("openapi documents GET /search/index", async () => {
    const { handleV1 } = await ready;
    const spec = await handleV1(new Request("http://127.0.0.1/api/v1/openapi.json"), ["openapi.json"]);
    const specBody = (await spec.json()) as { paths: Record<string, { get?: { summary?: string; parameters?: { name: string }[] } }> };
    const route = specBody.paths["/search/index"]?.get;
    assert.ok(route, "openapi should include /search/index");
    assert.match(route?.summary || "", /search index/i);
    assert.ok((route?.parameters || []).some((param) => param.name === "city"));
  });

  test("cached server search answers under 15ms after warmup", async () => {
    const { handleV1 } = await ready;
    await handleV1(new Request("http://127.0.0.1/api/v1/search/index?city=lucknow"), ["search", "index"]);
    const samples: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const t0 = performance.now();
      const response = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=Action%20te&city=lucknow"), ["search", "suggest"]);
      samples.push(performance.now() - t0);
      assert.equal(response.status, 200);
    }
    samples.sort((a, b) => a - b);
    assert.ok(samples[3] < 15, `suggest p50 ${samples[3].toFixed(2)}ms should be under 15ms`);
  });
});
