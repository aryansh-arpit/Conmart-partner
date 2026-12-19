import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("Base White shade_required=0 products keep optional picker, cart lines, API payloads, and import inference", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-optional-shades-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ACCEPT_ORDERS = "true";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  const { addCartVariant } = await import("../src/lib/cart-write");
  const { cartLines, lucknowId, productBySlug } = await import("../src/lib/read");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { importCatalogRows } = await import("../src/lib/tabular");
  const { prepareCheckout } = await import("../src/lib/checkout");
  bootstrap();
  const sqlite = getSqlite();

  const white = sqlite
    .prepare(
      `SELECT p.id, p.slug, p.shade_picker as picker, p.shade_required as required, v.id as variantId
       FROM products p JOIN variants v ON v.product_id = p.id
       WHERE p.sku = 'PRD-0091' OR v.sku = 'PRD-0091' LIMIT 1`,
    )
    .get() as { id: number; slug: string; picker: string; required: number; variantId: number };
  assert.equal(white.picker, "asian_paints_tint");
  assert.equal(white.required, 0);

  const colour = sqlite
    .prepare(
      `SELECT p.shade_picker as picker, p.shade_required as required FROM products p
       JOIN variants v ON v.product_id = p.id WHERE p.sku = 'PRD-0175' OR v.sku = 'PRD-0175' LIMIT 1`,
    )
    .get() as { picker: string; required: number };
  assert.equal(colour.picker, "asian_paints_tint");
  assert.equal(colour.required, 1);

  const primer = sqlite.prepare(`SELECT shade_picker as picker, shade_required as required FROM products WHERE sku = 'PRD-0013'`).get() as { picker: string; required: number };
  assert.equal(primer.picker, "");
  assert.equal(primer.required, 0);

  const view = productBySlug(white.slug, lucknowId());
  assert.equal(view?.shadePicker, "asian_paints_tint");
  assert.equal(view?.shadeRequired, false);
  assert.ok((view?.shades.length || 0) >= 48);

  const productRes = await handleV1(new Request(`http://local/api/v1/products/${white.slug}?city=lucknow`), ["products", white.slug]);
  const productJson = (await productRes.json()) as {
    ok: boolean;
    data: { product: { shadePicker: string; shadeRequired: boolean; shades: { shadeCode: string }[] } };
  };
  assert.equal(productJson.ok, true);
  assert.equal(productJson.data.product.shadePicker, "asian_paints_tint");
  assert.equal(productJson.data.product.shadeRequired, false);
  assert.ok(productJson.data.product.shades.length >= 48);

  const cityId = lucknowId();
  const plain = addCartVariant({ cartId: "white-cart", variantId: white.variantId, qty: 1, cityId });
  assert.equal(plain.ok, true);
  const tinted = addCartVariant({ cartId: "white-cart", variantId: white.variantId, qty: 2, cityId, shadeCode: "0756", shadeName: "Sky Blue" });
  assert.equal(tinted.ok, true);
  const navy = addCartVariant({ cartId: "white-cart", variantId: white.variantId, qty: 1, cityId, shadeCode: "0791", shadeName: "Navy Blue" });
  assert.equal(navy.ok, true);
  const lines = cartLines("white-cart", cityId);
  assert.equal(lines.length, 3);
  assert.equal(lines.some((line) => line.shadeCode === "" && line.qty === 1), true);
  assert.equal(lines.some((line) => line.shadeCode === "0756" && line.qty === 2), true);
  assert.equal(lines.some((line) => line.shadeCode === "0791" && line.qty === 1), true);
  assert.equal(lines.every((line) => line.shadeRequired === false), true);

  sqlite.prepare("INSERT INTO carts (id, customer_id, updated_at) VALUES ('api-white', NULL, ?)").run(new Date().toISOString());
  const addPlain = await handleV1(
    new Request("http://local/api/v1/cart/items?city=lucknow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cartId: "api-white", variantId: white.variantId, qty: 1 }),
    }),
    ["cart", "items"],
  );
  const addPlainJson = (await addPlain.json()) as { ok: boolean; data: { lines: { shadeCode: string }[] } };
  assert.equal(addPlainJson.ok, true);
  assert.equal(addPlainJson.data.lines[0].shadeCode, "");

  const addTint = await handleV1(
    new Request("http://local/api/v1/cart/items?city=lucknow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cartId: "api-white", variantId: white.variantId, qty: 1, shadeCode: "0763", shadeName: "Absolute White" }),
    }),
    ["cart", "items"],
  );
  const addTintJson = (await addTint.json()) as { ok: boolean; data: { lines: { shadeCode: string }[] } };
  assert.equal(addTintJson.ok, true);
  assert.equal(addTintJson.data.lines.length, 2);

  sqlite.prepare("UPDATE settings SET value = 'true' WHERE key = 'accept_orders'").run();
  const quoted = prepareCheckout({ cartId: "white-cart", pinRaw: "226010", couponCode: "" });
  assert.equal(quoted.ok, true);

  const storeId = (sqlite.prepare("SELECT id FROM stores WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { id: number }).id;
  const imported = importCatalogRows(
    [
      { sku: "INF-TINT-1", name: "Birla Opus Calista Neo Star Exterior Emulsion", category: "Paints & Finishes", brand: "Birla Opus", price: "4200" },
      { sku: "INF-WHITE-1", name: "Techno White 20L", category: "Paints & Finishes", brand: "Asian Paints", price: "3100" },
      { sku: "INF-ENAMEL-1", name: "Berger Luxol Snow White Enamel", category: "Paints & Finishes", brand: "Berger", price: "1800" },
      { sku: "INF-PRIMER-1", name: "Asian Paints TruCare Interior wall primer coat", category: "Paints & Finishes", brand: "Asian Paints", price: "900" },
      { sku: "INF-OVERRIDE-1", name: "Asian Paints TruCare Interior wall primer coat Override", category: "Paints & Finishes", brand: "Asian Paints", price: "910", shade_picker: "enamel_ready", shade_required: "0" },
    ],
    storeId,
  );
  assert.equal(imported.errors.length, 0);
  const tintedImport = sqlite.prepare("SELECT shade_picker as picker, shade_required as required FROM products WHERE sku = 'INF-TINT-1'").get() as { picker: string; required: number };
  const whiteImport = sqlite.prepare("SELECT shade_picker as picker, shade_required as required FROM products WHERE sku = 'INF-WHITE-1'").get() as { picker: string; required: number };
  const enamelImport = sqlite.prepare("SELECT shade_picker as picker, shade_required as required FROM products WHERE sku = 'INF-ENAMEL-1'").get() as { picker: string; required: number };
  const primerImport = sqlite.prepare("SELECT shade_picker as picker, shade_required as required FROM products WHERE sku = 'INF-PRIMER-1'").get() as { picker: string; required: number };
  const overrideImport = sqlite.prepare("SELECT shade_picker as picker, shade_required as required FROM products WHERE sku = 'INF-OVERRIDE-1'").get() as { picker: string; required: number };
  assert.deepEqual(tintedImport, { picker: "asian_paints_tint", required: 1 });
  assert.deepEqual(whiteImport, { picker: "asian_paints_tint", required: 0 });
  assert.deepEqual(enamelImport, { picker: "enamel_ready", required: 0 });
  assert.deepEqual(primerImport, { picker: "", required: 0 });
  assert.deepEqual(overrideImport, { picker: "enamel_ready", required: 0 });

  sqlite.prepare("UPDATE products SET shade_picker = 'enamel_ready', shade_required = 1 WHERE sku = 'INF-WHITE-1'").run();
  importCatalogRows([{ sku: "INF-WHITE-1", name: "Techno White 20L", category: "Paints & Finishes", brand: "Asian Paints", price: "3200" }], storeId);
  const preserved = sqlite.prepare("SELECT shade_picker as picker, shade_required as required FROM products WHERE sku = 'INF-WHITE-1'").get() as { picker: string; required: number };
  assert.deepEqual(preserved, { picker: "enamel_ready", required: 1 });
});
