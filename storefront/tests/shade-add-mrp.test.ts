import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductCard } from "../src/components/product-card";
import { cardNeedsChoice } from "../src/lib/card-choice";
import { consistentComparePaise, discountPercent } from "../src/lib/mrp-display";
import { savingsPercent } from "../src/lib/pdp-variants";

test("inconsistent pack MRP is hidden and a normal discount still shows", () => {
  assert.equal(consistentComparePaise(55800, 1026800), null);
  assert.equal(discountPercent(55800, 1026800), 0);
  assert.equal(savingsPercent(55800, 1026800), 0);
  assert.equal(consistentComparePaise(54500, 70000), 70000);
  assert.equal(discountPercent(54500, 70000), 22);
  assert.equal(discountPercent(12500, 91000), 86);
});

test("Colour paints and grouped cards need a choice instead of quick ADD", () => {
  assert.equal(cardNeedsChoice({ name: "Asian Paints Apex Ultima — Colour", brand: "Asian Paints" }), true);
  assert.equal(cardNeedsChoice({ name: "Asian Paints Apex Ultima — Base White", brand: "Asian Paints", shadeRequired: false }), false);
  assert.equal(cardNeedsChoice({ optionCount: 2, name: "Asian Paints Apex Ultima" }), true);
  const colour = renderToStaticMarkup(
    createElement(ProductCard, {
      slug: "asian-paints-apex-ultima-colour-prd-0191",
      name: "Asian Paints Apex Ultima — Colour",
      brand: "Asian Paints",
      pricePaise: 55800,
      comparePaise: 1026800,
      image: null,
      variantId: 191,
      listing: "priced",
      qty: 35,
      cartQty: 0,
    }),
  );
  assert.match(colour, />View</);
  assert.equal(colour.includes(">Add<"), false);
  assert.equal(colour.includes("95% OFF"), false);
  assert.equal(colour.includes("10,268"), false);
  const white = renderToStaticMarkup(
    createElement(ProductCard, {
      slug: "asian-paints-apex-ultima-base-white-prd-0188",
      name: "Asian Paints Apex Ultima — Base White",
      brand: "Asian Paints",
      pricePaise: 54500,
      comparePaise: 70000,
      image: null,
      variantId: 188,
      listing: "priced",
      qty: 3,
      cartQty: 0,
    }),
  );
  assert.match(white, />Add</);
  assert.match(white, /22% OFF/);
});

test("Apex Ultima Colour cannot be added without a shade, related cards carry shadeRequired, and home deals ignore fake MRP", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-shade-add-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  const { addCartVariant } = await import("../src/lib/cart-write");
  const { lucknowId, productBySlug, relatedProducts } = await import("../src/lib/read");
  const { loadHomeShelves } = await import("../src/lib/home-shelf");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = lucknowId();
  const colour = sqlite
    .prepare(
      `SELECT p.id, p.slug, v.id as variantId FROM products p JOIN variants v ON v.product_id = p.id
       WHERE p.sku = 'PRD-0191' OR v.sku = 'PRD-0191' LIMIT 1`,
    )
    .get() as { id: number; slug: string; variantId: number };
  const denied = addCartVariant({ cartId: "shade-miss", variantId: colour.variantId, qty: 1, cityId });
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.error, "Select a shade first");
  const added = addCartVariant({
    cartId: "shade-ok",
    variantId: colour.variantId,
    qty: 1,
    cityId,
    shadeCode: "0791",
    shadeName: "Navy Blue",
  });
  assert.equal(added.ok, true);

  const view = productBySlug(colour.slug, cityId);
  assert.equal(view?.shadeRequired, true);
  assert.equal(view?.variants[0]?.pricePaise, 55800);
  assert.equal(view?.variants[0]?.comparePaise, null);

  const related = relatedProducts({
    cityId,
    productId: colour.id,
    categoryName: "Premium Exterior Emulsions",
    name: "Asian Paints Apex Ultima — Colour",
    brand: "Asian Paints",
  });
  const colourRelated = related.find((card) => /Colour|Royale luxury emulsion paint$/.test(card.name));
  if (colourRelated) assert.equal(colourRelated.shadeRequired, true);

  const home = loadHomeShelves(cityId);
  assert.equal(home.deals.some((item) => item.name === "Asian Paints Apex Ultima — Colour" && discountPercent(item.pricePaise, item.comparePaise) >= 90), false);
  const colourDeal = [...home.deals, ...home.popular, ...home.spotlights.flatMap((spot) => spot.products)].find(
    (item) => item.name === "Asian Paints Apex Ultima — Colour",
  );
  if (colourDeal) {
    assert.equal(colourDeal.comparePaise, null);
    assert.equal(colourDeal.shadeRequired, true);
  }

  const productRes = await handleV1(new Request(`http://local/api/v1/products/${colour.slug}?city=lucknow`), ["products", colour.slug]);
  const productJson = (await productRes.json()) as {
    ok: boolean;
    data: { product: { shadeRequired: boolean; variants: { comparePaise: number | null; pricePaise: number }[] } };
  };
  assert.equal(productJson.ok, true);
  assert.equal(productJson.data.product.shadeRequired, true);
  assert.equal(productJson.data.product.variants[0]?.comparePaise, null);

  sqlite.prepare("INSERT INTO carts (id, customer_id, updated_at) VALUES ('api-colour', NULL, ?)").run(new Date().toISOString());
  const addRes = await handleV1(
    new Request("http://local/api/v1/cart/items?city=lucknow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cartId: "api-colour", variantId: colour.variantId, qty: 1 }),
    }),
    ["cart", "items"],
  );
  assert.equal(addRes.status, 400);
  const addJson = (await addRes.json()) as { ok: boolean; error?: { message?: string } | string };
  assert.equal(addJson.ok, false);
  const message = typeof addJson.error === "string" ? addJson.error : addJson.error?.message || "";
  assert.match(message, /shade/i);

  const stepper = fs.readFileSync(path.join(process.cwd(), "src/components/add-stepper.tsx"), "utf8");
  assert.match(stepper, /reportCartError/);
});
