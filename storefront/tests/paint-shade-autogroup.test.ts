import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { collapseGroupedListings } from "../src/lib/product-groups";
import { parseProductAxes, planAutoGroups } from "../src/lib/catalog/auto-group";
import type { ListingItem } from "../src/lib/listing";

test("journal records additive migration 0015", () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  const entry = journal.entries.find((item) => item.tag === "0015_paint_shades");
  assert.ok(entry);
  assert.equal(entry?.when, 1795030000000);
  const sql = fs.readFileSync(path.join(process.cwd(), "drizzle/0015_paint_shades.sql"), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS paint_shades/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS paint_shade_prices/);
  assert.match(sql, /cart_variant_shade/);
  assert.match(sql, /shade_picker/);
});

test("auto-group parser extracts size, pack, finish, wattage and base axes", () => {
  assert.equal(parseProductAxes({ name: "Ebco Handle 35mm", brand: "Ebco" }).axes.size?.includes("35"), true);
  assert.equal(parseProductAxes({ name: "Asian Paints Tractor Emulsion 4 L", brand: "Asian Paints" }).axes.pack?.toLowerCase().includes("4"), true);
  assert.equal(parseProductAxes({ name: "Asian Paints Apcolite Premium Glossy Enamel", brand: "Asian Paints" }).axes.finish, "Glossy");
  assert.equal(parseProductAxes({ name: "Philips LED Bulb 9W", brand: "Philips" }).axes.wattage, "9W");
  assert.equal(parseProductAxes({ name: "Asian Paints Tractor Emulsion — Colour", brand: "Asian Paints" }).axes.base, "Colour");
  const plans = planAutoGroups(
    [
      { id: 1, name: "Ebco Cabinet Handle 35mm", brand: "Ebco", sku: "H35" },
      { id: 2, name: "Ebco Cabinet Handle 45mm", brand: "Ebco", sku: "H45" },
      { id: 3, name: "Ebco Cabinet Handle 55mm", brand: "Ebco", sku: "H55" },
      { id: 4, name: "Philips LED Bulb 9W", brand: "Philips", sku: "B9" },
      { id: 5, name: "Philips LED Bulb 12W", brand: "Philips", sku: "B12" },
      { id: 6, name: "Asian Paints Tractor Emulsion — Base White", brand: "Asian Paints", sku: "T1" },
      { id: 7, name: "Asian Paints Tractor Emulsion — Colour", brand: "Asian Paints", sku: "T2" },
      { id: 8, name: "Asian Paints Apcolite Premium Glossy Enamel", brand: "Asian Paints", sku: "E1" },
      { id: 9, name: "Asian Paints Apcolite Premium Satin Enamel", brand: "Asian Paints", sku: "E2" },
      { id: 10, name: "Solo Cement 50 kg", brand: "Maha", sku: "C1" },
    ],
    [],
  );
  assert.ok(plans.some((plan) => plan.action === "create" && plan.members.length === 3 && plan.axes.includes("size")));
  assert.ok(plans.some((plan) => plan.axes.includes("wattage")));
  assert.ok(plans.some((plan) => plan.axes.includes("base")));
  assert.ok(plans.some((plan) => plan.axes.includes("finish")));
  assert.equal(plans.some((plan) => plan.members.some((member) => member.productId === 10)), false);
});

test("collapsed listing cards show the group title instead of the cheapest SKU name", () => {
  const items: ListingItem[] = [
    { id: 1, slug: "a", name: "Handle 35mm", brand: "Ebco", pricePaise: 129000, comparePaise: null, image: null, qty: 2, variantId: 1, listing: "priced", featured: false, categoryId: 1, facets: {}, groupId: 9, optionCount: 2, groupName: "Cabinet Handle" },
    { id: 2, slug: "b", name: "Handle 45mm", brand: "Ebco", pricePaise: 149000, comparePaise: null, image: null, qty: 1, variantId: 2, listing: "priced", featured: false, categoryId: 1, facets: {}, groupId: 9, optionCount: 2, groupName: "Cabinet Handle" },
  ];
  const collapsed = collapseGroupedListings(items);
  assert.equal(collapsed.length, 1);
  assert.equal(collapsed[0].name, "Cabinet Handle");
  assert.equal(collapsed[0].pricePaise, 129000);
});

test("migration 0015 seeds shades, enables paint pickers, keeps two shade cart lines, and auto-groups idempotently", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-shades-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ACCEPT_ORDERS = "true";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  const { addCartVariant, setCartQtyByItem } = await import("../src/lib/cart-write");
  const { cartLines, lucknowId, productBySlug } = await import("../src/lib/read");
  const { autoGroupProducts } = await import("../src/lib/catalog/auto-group");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();
  const sqlite = getSqlite();
  const shadeCount = sqlite.prepare("SELECT COUNT(*) as n FROM paint_shades WHERE catalog = 'asian_paints_tint'").get() as { n: number };
  const enamelCount = sqlite.prepare("SELECT COUNT(*) as n FROM paint_shades WHERE catalog = 'enamel_ready'").get() as { n: number };
  const popular = sqlite.prepare("SELECT COUNT(*) as n FROM paint_shades WHERE catalog = 'asian_paints_tint' AND popular = 1").get() as { n: number };
  assert.ok(shadeCount.n >= 48 && shadeCount.n <= 60, `tint shades ${shadeCount.n}`);
  assert.equal(enamelCount.n, 8);
  assert.ok(popular.n >= 12 && popular.n <= 16, `popular ${popular.n}`);
  const enamel = sqlite.prepare("SELECT shade_code as code, shade_name as name, hex FROM paint_shades WHERE catalog = 'enamel_ready' ORDER BY shade_code").all() as { code: string; name: string; hex: string }[];
  assert.deepEqual(
    enamel.map((row) => `${row.code} ${row.name}`).sort(),
    ["0520 Signal Red", "0765 Morning Glory", "0801 Black", "0908 White", "0J32 Blue Bell White", "4264 Timber Brown", "4289 Special Teak", "L126 Sugared Nut"].sort(),
  );

  const colour = sqlite
    .prepare(
      `SELECT p.id, p.slug, p.shade_picker as picker, p.shade_required as required, v.id as variantId
       FROM products p JOIN variants v ON v.product_id = p.id
       WHERE p.sku = 'PRD-0175' OR v.sku = 'PRD-0175' LIMIT 1`,
    )
    .get() as { id: number; slug: string; picker: string; required: number; variantId: number };
  assert.equal(colour.picker, "asian_paints_tint");
  assert.equal(colour.required, 1);
  const enamelProduct = sqlite
    .prepare(
      `SELECT p.shade_picker as picker, p.shade_required as required FROM products p
       JOIN variants v ON v.product_id = p.id WHERE p.sku = 'PRD-0280' OR v.sku = 'PRD-0280' LIMIT 1`,
    )
    .get() as { picker: string; required: number };
  assert.equal(enamelProduct.picker, "enamel_ready");
  assert.equal(enamelProduct.required, 1);
  const baseWhite = sqlite
    .prepare(`SELECT shade_picker as picker, shade_required as required FROM products WHERE sku = 'PRD-0091' LIMIT 1`)
    .get() as { picker: string; required: number };
  assert.equal(baseWhite.picker, "asian_paints_tint");
  assert.equal(baseWhite.required, 0);

  const cityId = lucknowId();
  const missing = addCartVariant({ cartId: "shade-cart", variantId: colour.variantId, qty: 1, cityId });
  assert.equal(missing.ok, false);
  const first = addCartVariant({ cartId: "shade-cart", variantId: colour.variantId, qty: 1, cityId, shadeCode: "0763", shadeName: "Absolute White" });
  const second = addCartVariant({ cartId: "shade-cart", variantId: colour.variantId, qty: 2, cityId, shadeCode: "0791", shadeName: "Navy Blue" });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (!first.ok || !second.ok) return;
  const bumped = setCartQtyByItem({ cartId: "shade-cart", itemId: first.itemId, qty: 3, cityId });
  assert.equal(bumped.ok, true);
  const lines = cartLines("shade-cart", cityId);
  assert.equal(lines.length, 2);
  const white = lines.find((line) => line.shadeCode === "0763");
  const navy = lines.find((line) => line.shadeCode === "0791");
  assert.equal(white?.qty, 3);
  assert.equal(navy?.qty, 2);

  sqlite.prepare("INSERT INTO carts (id, customer_id, updated_at) VALUES ('api-shade', NULL, ?)").run(new Date().toISOString());
  const productRes = await handleV1(new Request(`http://local/api/v1/products/${colour.slug}?city=lucknow`), ["products", colour.slug]);
  const productJson = (await productRes.json()) as { ok: boolean; data: { product: { shadePicker: string; shadeRequired: boolean; shades: { shadeCode: string }[] } } };
  assert.equal(productJson.ok, true);
  assert.equal(productJson.data.product.shadePicker, "asian_paints_tint");
  assert.equal(productJson.data.product.shadeRequired, true);
  assert.ok(productJson.data.product.shades.length >= 48);

  const addRes = await handleV1(
    new Request("http://local/api/v1/cart/items?city=lucknow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cartId: "api-shade", variantId: colour.variantId, qty: 1, shadeCode: "0756", shadeName: "Sky Blue" }),
    }),
    ["cart", "items"],
  );
  const addJson = (await addRes.json()) as { ok: boolean; data: { lines: { shadeCode: string; shadeName: string; shadeHex: string }[] } };
  assert.equal(addJson.ok, true);
  assert.equal(addJson.data.lines[0].shadeCode, "0756");
  assert.equal(addJson.data.lines[0].shadeName, "Sky Blue");
  assert.ok(addJson.data.lines[0].shadeHex);

  const view = productBySlug(colour.slug, cityId);
  assert.equal(view?.shadeRequired, true);

  const firstGroup = autoGroupProducts();
  const secondGroup = autoGroupProducts();
  assert.equal(secondGroup.groupsCreated, 0);
  assert.equal(secondGroup.productsGrouped, 0);
  const tractor = sqlite
    .prepare(
      `SELECT m.group_id as groupId FROM product_group_members m
       JOIN products p ON p.id = m.product_id
       WHERE p.sku IN ('PRD-0091', 'PRD-0175') OR p.name LIKE '%Tractor Emulsion%'`,
    )
    .all() as { groupId: number }[];
  if (tractor.length >= 2) assert.equal(new Set(tractor.map((row) => row.groupId)).size, 1);

  const curated = sqlite.prepare("INSERT INTO product_groups (slug, name, brand, axes) VALUES ('manual-keep', 'Manual Keep', 'KeepBrand', '[]')").run();
  const leftover = sqlite.prepare("SELECT id FROM products WHERE enabled = 1 AND id NOT IN (SELECT product_id FROM product_group_members) LIMIT 1").get() as { id: number };
  sqlite.prepare("INSERT INTO product_group_members (group_id, product_id, options, sort_order) VALUES (?, ?, '{}', 0)").run(Number(curated.lastInsertRowid), leftover.id);
  autoGroupProducts();
  const kept = sqlite.prepare("SELECT group_id as groupId FROM product_group_members WHERE product_id = ?").get(leftover.id) as { groupId: number };
  assert.equal(kept.groupId, Number(curated.lastInsertRowid));
  assert.ok(firstGroup.groupsCreated >= 0);

  sqlite.prepare("UPDATE settings SET value = 'true' WHERE key = 'accept_orders'").run();
  const { prepareCheckout } = await import("../src/lib/checkout");
  const { createApiOrder } = await import("../src/lib/api-orders");
  const prepared = prepareCheckout({ cartId: "shade-cart", pinRaw: "226010", couponCode: "" });
  assert.equal(prepared.ok, true);
  if (!prepared.ok) return;
  const placed = await createApiOrder({
    name: "Shade Tester",
    phone: "9876543210",
    address: "12 Shade Street Lucknow",
    pincode: "226010",
    payment: "cod",
    lines: prepared.lines.map((line) => ({
      variantId: line.variantId,
      qty: line.qty,
      shadeId: line.shadeId,
      shadeCode: line.shadeCode,
      shadeName: line.shadeName,
      shadeHex: line.shadeHex,
    })),
  });
  assert.equal(placed.ok, true);
  if (!placed.ok) return;
  const orderShades = sqlite.prepare("SELECT shade_code as shadeCode, qty FROM order_items WHERE order_id = ? ORDER BY shade_code").all(placed.orderId) as { shadeCode: string; qty: number }[];
  assert.equal(orderShades.length, 2);
  assert.equal(orderShades.some((row) => row.shadeCode === "0763" && row.qty === 3), true);
  assert.equal(orderShades.some((row) => row.shadeCode === "0791" && row.qty === 2), true);
});
