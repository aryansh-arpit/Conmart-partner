import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-suggest-v1-"));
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
  const { handleV1 } = await import("../src/lib/v1/router");
  return { handleV1 };
})();

type SuggestBody = {
  ok: boolean;
  data: {
    city: { slug: string };
    query: string;
    category: string | null;
    categories: { id: number; slug: string; name: string }[];
    products: {
      id: number;
      slug: string;
      title: string;
      brand: string;
      image: string | null;
      imageUrl: string | null;
      pricePaise: number;
      comparePaise: number | null;
      categoryName: string;
    }[];
    total: number;
    limit: number;
    cleanedQuery: string;
    expandedTerms: string[];
  };
};

describe("api v1 search suggest", { concurrency: false }, () => {
  test("global partial prefix and Hinglish synonym queries return ranked products", async () => {
    const { handleV1 } = await ready;
    const prefix = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=Action%20te&city=lucknow"), ["search", "suggest"]);
    assert.equal(prefix.status, 200);
    assert.equal(prefix.headers.get("access-control-allow-origin"), null);
    const prefixBody = (await prefix.json()) as SuggestBody;
    assert.equal(prefixBody.ok, true);
    assert.equal(prefixBody.data.city.slug, "lucknow");
    assert.equal(prefixBody.data.query, "Action te");
    assert.equal(prefixBody.data.category, null);
    assert.equal(prefixBody.data.limit, 8);
    assert.ok(prefixBody.data.products.length > 0);
    assert.ok(prefixBody.data.products.every((product) => /action tesa/i.test(`${product.title} ${product.brand}`)));
    assert.ok(prefixBody.data.products[0].title.toLowerCase().includes("action tesa"));
    assert.equal(typeof prefixBody.data.products[0].pricePaise, "number");
    assert.ok("imageUrl" in prefixBody.data.products[0]);

    const hinglish = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=toti&city=lucknow"), ["search", "suggest"]);
    const hinglishBody = (await hinglish.json()) as SuggestBody;
    assert.equal(hinglishBody.ok, true);
    assert.ok(hinglishBody.data.expandedTerms.includes("tap") || hinglishBody.data.expandedTerms.includes("faucet"));
    assert.ok(hinglishBody.data.products.some((product) => /tap|faucet|cock|mixer|shower/i.test(`${product.title} ${product.categoryName}`)));

    const comm = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=comm&city=lucknow&limit=8"), ["search", "suggest"]);
    const commBody = (await comm.json()) as SuggestBody;
    assert.ok(commBody.data.products.some((product) => /wc|closet|commode/i.test(product.title)));
  });

  test("category filter scopes parent descendants and leaf categories", async () => {
    const { handleV1 } = await ready;
    const parent = await handleV1(
      new Request("http://127.0.0.1/api/v1/search/suggest?q=Action%20te&city=lucknow&category=plywood-and-boards"),
      ["search", "suggest"],
    );
    const parentBody = (await parent.json()) as SuggestBody;
    assert.equal(parentBody.ok, true);
    assert.equal(parentBody.data.category, "plywood-and-boards");
    assert.ok(parentBody.data.products.length >= 2);
    assert.ok(parentBody.data.products.every((product) => /action tesa/i.test(product.title)));
    const parentCats = new Set(parentBody.data.products.map((product) => product.categoryName));
    assert.ok(parentCats.size >= 2, "parent plywood category should include products from child subcategories");

    const leaf = await handleV1(
      new Request("http://127.0.0.1/api/v1/search/suggest?q=Action%20te&city=lucknow&category=plywood-and-boards-hdhmr-boards"),
      ["search", "suggest"],
    );
    const leafBody = (await leaf.json()) as SuggestBody;
    assert.equal(leafBody.ok, true);
    assert.equal(leafBody.data.category, "plywood-and-boards-hdhmr-boards");
    assert.ok(leafBody.data.products.length >= 1);
    assert.ok(leafBody.data.products.every((product) => /hdhmr/i.test(`${product.title} ${product.categoryName}`)));
    assert.equal(leafBody.data.products.some((product) => /mdf|boilo/i.test(product.title)), false);

    const missing = await handleV1(
      new Request("http://127.0.0.1/api/v1/search/suggest?q=ply&city=lucknow&category=not-a-category"),
      ["search", "suggest"],
    );
    assert.equal(missing.status, 404);

    const { GET } = await import("../src/app/api/search/suggest/route");
    const web = await GET(new Request("http://127.0.0.1/api/search/suggest?q=Action%20te&city=lucknow&category=plywood-and-boards"));
    const webBody = (await web.json()) as { products: { title: string }[]; category: string | null };
    assert.equal(webBody.category, "plywood-and-boards");
    assert.ok(webBody.products.every((product) => /action tesa/i.test(product.title)));
  });

  test("empty and short q stay bounded and CORS matches other v1 routes", async () => {
    const { handleV1 } = await ready;
    const empty = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?city=lucknow"), ["search", "suggest"]);
    const emptyBody = (await empty.json()) as SuggestBody;
    assert.equal(empty.status, 200);
    assert.equal(emptyBody.ok, true);
    assert.deepEqual(emptyBody.data.products, []);
    assert.deepEqual(emptyBody.data.categories, []);
    assert.equal(emptyBody.data.total, 0);
    assert.equal(emptyBody.data.cleanedQuery, "");

    const blank = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=%20%20&city=lucknow"), ["search", "suggest"]);
    const blankBody = (await blank.json()) as SuggestBody;
    assert.equal(blankBody.data.total, 0);
    assert.equal(blankBody.data.products.length, 0);

    const short = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=a&city=lucknow&limit=99"), ["search", "suggest"]);
    const shortBody = (await short.json()) as SuggestBody;
    assert.equal(shortBody.ok, true);
    assert.equal(shortBody.data.limit, 20);
    assert.ok(shortBody.data.products.length <= 20);

    const cors = await handleV1(
      new Request("http://127.0.0.1/api/v1/search/suggest?q=ply&city=lucknow", { headers: { origin: "https://conmart-customer-app.onrender.com" } }),
      ["search", "suggest"],
    );
    assert.equal(cors.headers.get("access-control-allow-origin"), "https://conmart-customer-app.onrender.com");

    const unknownCity = await handleV1(new Request("http://127.0.0.1/api/v1/search/suggest?q=ply&city=not-a-city"), ["search", "suggest"]);
    assert.equal(unknownCity.status, 404);
  });

  test("openapi documents GET /search/suggest", async () => {
    const { handleV1 } = await ready;
    const spec = await handleV1(new Request("http://127.0.0.1/api/v1/openapi.json"), ["openapi.json"]);
    const specBody = (await spec.json()) as {
      paths: Record<string, { get?: { summary?: string; parameters?: { name: string }[]; responses?: { "200"?: { content?: { "application/json"?: { schema?: { properties?: { data?: { properties?: Record<string, unknown> } } } } } } } } }>;
    };
    const route = specBody.paths["/search/suggest"]?.get;
    assert.ok(route, "openapi should include /search/suggest");
    const names = (route?.parameters || []).map((param) => param.name);
    for (const name of ["q", "city", "category", "limit"]) assert.ok(names.includes(name), name);
    assert.match(route?.summary || "", /category/);
    assert.ok(route?.responses?.["200"]?.content?.["application/json"]?.schema?.properties?.data?.properties?.products);
    assert.ok(route?.responses?.["200"]?.content?.["application/json"]?.schema?.properties?.data?.properties?.cleanedQuery);
  });
});
