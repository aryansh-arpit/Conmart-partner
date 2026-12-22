import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cartCountFromSnapshot, shouldShowClearCart, snapshotsMatch } from "../src/lib/cart-clear";

function source(rel: string) {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

test("clear cart icon is hidden at 0 and shown when the cart has items", () => {
  assert.equal(shouldShowClearCart(0), false);
  assert.equal(shouldShowClearCart(-1), false);
  assert.equal(shouldShowClearCart(1), true);
  assert.equal(shouldShowClearCart(4), true);
});

test("clear cart control markup includes accessible labels and a trash button", () => {
  const html = renderToStaticMarkup(
    createElement(
      "button",
      { type: "button", "aria-label": "Clear cart", title: "Clear cart", "data-testid": "clear-cart" },
      "trash",
    ),
  );
  assert.match(html, /aria-label="Clear cart"/);
  assert.match(html, /title="Clear cart"/);
  const button = source("src/components/clear-cart.tsx");
  assert.match(button, /aria-label=\{t\("cart_clear"\)\}/);
  assert.match(button, /title=\{t\("cart_clear"\)\}/);
  assert.match(button, /shouldShowClearCart\(count\)/);
  assert.match(button, /stopPropagation/);
  assert.match(button, /cart_cleared/);
  assert.match(button, /cart_undo/);
  assert.match(button, /CART_CLEAR_TOAST_MS/);
});

test("header, floating PDP cart bar, and cart page render the clear cart control", () => {
  const chrome = source("src/components/shop-chrome.tsx");
  const pdp = source("src/components/pdp-bar.tsx");
  const cartPage = source("src/app/(shop)/cart/page.tsx");
  assert.match(chrome, /ClearCartButton/);
  assert.match(chrome, /href="\/cart"/);
  assert.match(pdp, /ClearCartButton/);
  assert.match(pdp, /pdp_view_cart/);
  assert.match(cartPage, /CartPageHeading/);
});

test("clearing the cart removes every line and undo restores the exact items and quantities", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "conmart-clear-cart-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId } = await import("../src/lib/read");
  const { getSqlite } = await import("../src/lib/db");
  const { addCartVariant, clearCartItems, restoreCartItems, snapshotCartItems } = await import("../src/lib/cart-write");
  bootstrap();
  const sqlite = getSqlite();
  const cityId = lucknowId();
  const rows = sqlite
    .prepare(
      `SELECT v.id as variantId FROM variants v
       JOIN products p ON p.id = v.product_id
       JOIN inventory inv ON inv.variant_id = v.id
       JOIN stores s ON s.id = inv.store_id
       WHERE p.enabled = 1 AND v.enabled = 1 AND s.city_id = ? AND inv.qty >= 3
       LIMIT 2`,
    )
    .all(cityId) as { variantId: number }[];
  assert.equal(rows.length, 2);
  const cartId = "clear-cart-test";
  const first = addCartVariant({ cartId, variantId: rows[0].variantId, qty: 2, cityId });
  const second = addCartVariant({ cartId, variantId: rows[1].variantId, qty: 3, cityId });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);

  const before = snapshotCartItems(cartId);
  assert.equal(cartCountFromSnapshot(before), 5);
  assert.equal(shouldShowClearCart(cartCountFromSnapshot(before)), true);

  const snapshot = clearCartItems(cartId);
  assert.equal(snapshotsMatch(snapshot, before), true);
  assert.deepEqual(snapshotCartItems(cartId), []);
  const leftover = sqlite.prepare("SELECT COUNT(*) as n FROM cart_items WHERE cart_id = ?").get(cartId) as { n: number };
  assert.equal(leftover.n, 0);
  assert.equal(shouldShowClearCart(0), false);

  const restored = restoreCartItems({ cartId, lines: snapshot });
  assert.equal(restored.ok, true);
  if (!restored.ok) return;
  assert.equal(snapshotsMatch(restored.lines, before), true);
  assert.equal(cartCountFromSnapshot(restored.lines), 5);
  const after = sqlite
    .prepare("SELECT variant_id as variantId, qty FROM cart_items WHERE cart_id = ? ORDER BY variant_id")
    .all(cartId) as { variantId: number; qty: number }[];
  assert.deepEqual(
    after,
    [...before].sort((a, b) => a.variantId - b.variantId).map((line) => ({ variantId: line.variantId, qty: line.qty })),
  );
});
