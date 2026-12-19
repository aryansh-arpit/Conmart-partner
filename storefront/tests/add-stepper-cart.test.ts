import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductCard } from "../src/components/product-card";

test("add-stepper minus is not disabled just because itemId is missing", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "src/components/add-stepper.tsx"), "utf8");
  assert.equal(source.includes("disabled={pending || !itemId}"), false);
  assert.equal(source.includes("if (!itemId) return"), false);
  assert.match(source, /decrementCartByVariant/);
  assert.match(source, /setCurrentItemId/);
  assert.match(source, /setQty\(previousQty\)/);
});

test("out of stock listing cards render a disabled Out of Stock button instead of ADD", () => {
  const html = renderToStaticMarkup(
    createElement(ProductCard, {
      slug: "oos-hinge",
      name: "OOS hinge",
      pricePaise: 14600,
      comparePaise: 23400,
      image: null,
      variantId: 9,
      listing: "priced",
      qty: 0,
      cartQty: 0,
    }),
  );
  assert.match(html, /Out of Stock/);
  assert.match(html, /disabled/);
  assert.equal(html.includes(">Add<") || html.includes(">ADD<"), false);
  assert.match(html, /data-out-of-stock="1"/);
});

test("addToCart returns itemId and minus works immediately after ADD through 0-1-2-1-0", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "conmart-stepper-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId } = await import("../src/lib/read");
  const { getSqlite } = await import("../src/lib/db");
  const { addCartVariant, decrementCartByVariant, setCartQtyByVariant } = await import("../src/lib/cart-write");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = lucknowId();
  const row = sqlite
    .prepare(
      `SELECT v.id as variantId FROM variants v
       JOIN products p ON p.id = v.product_id
       JOIN inventory inv ON inv.variant_id = v.id
       JOIN stores s ON s.id = inv.store_id
       WHERE p.enabled = 1 AND v.enabled = 1 AND s.city_id = ? AND inv.qty >= 2
       LIMIT 1`,
    )
    .get(cityId) as { variantId: number };
  const cartId = "stepper-cart";
  const added = addCartVariant({ cartId, variantId: row.variantId, qty: 1, cityId });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  assert.ok(added.itemId > 0);
  assert.equal(added.qty, 1);

  const plus = addCartVariant({ cartId, variantId: row.variantId, qty: 1, cityId });
  assert.equal(plus.ok, true);
  if (!plus.ok) return;
  assert.equal(plus.itemId, added.itemId);
  assert.equal(plus.qty, 2);

  const minus = decrementCartByVariant({ cartId, variantId: row.variantId, cityId });
  assert.equal(minus.ok, true);
  if (!minus.ok) return;
  assert.equal(minus.qty, 1);

  const cleared = setCartQtyByVariant({ cartId, variantId: row.variantId, qty: 0, cityId });
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  assert.equal(cleared.qty, 0);
  const leftover = sqlite.prepare("SELECT qty FROM cart_items WHERE cart_id = ? AND variant_id = ?").get(cartId, row.variantId);
  assert.equal(leftover, undefined);

  sqlite.prepare("UPDATE inventory SET qty = 0, in_stock = 0 WHERE variant_id = ?").run(row.variantId);
  const blocked = addCartVariant({ cartId, variantId: row.variantId, qty: 1, cityId });
  assert.equal(blocked.ok, false);
  if (blocked.ok) return;
  assert.match(blocked.error, /Out of stock/i);
});
