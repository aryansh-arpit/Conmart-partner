import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { findGroupMember, groupSiblingHrefs, type ProductGroupView } from "../src/lib/product-group-view";

const paintGroup: ProductGroupView = {
  id: 1,
  slug: "tractor-emulsion",
  name: "Asian Paints Tractor Emulsion",
  brand: "Asian Paints",
  axes: ["Base"],
  members: [
    { productId: 91, slug: "asian-paints-tractor-emulsion-base-white-prd-0091", name: "Base White", options: { Base: "Base White" }, swatchHex: "#f4f1ea", sortOrder: 0, pricePaise: 45000, comparePaise: 52000, qty: 12, image: null },
    { productId: 92, slug: "asian-paints-tractor-emulsion-colour-prd-0175", name: "Colour", options: { Base: "Colour" }, swatchHex: "#c45c26", sortOrder: 1, pricePaise: 49000, comparePaise: 56000, qty: 8, image: null },
  ],
};

test("sibling option routes are the other grouped PDP slugs", () => {
  assert.deepEqual(groupSiblingHrefs(paintGroup, 91), ["/p/asian-paints-tractor-emulsion-colour-prd-0175"]);
  const colour = findGroupMember(paintGroup, { Base: "Colour" }, 91);
  assert.equal(colour?.slug, "asian-paints-tractor-emulsion-colour-prd-0175");
});

test("variant selector source prefetches sibling PDPs and marks option taps pending", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "src/components/variant-selector.tsx"), "utf8");
  assert.match(source, /useTransition/);
  assert.match(source, /router\.prefetch/);
  assert.match(source, /groupSiblingHrefs/);
  assert.match(source, /data-option-pending/);
  assert.match(source, /t\("updating"\)/);
  assert.match(source, /startTransition/);
  assert.match(source, /router\.push\(`\/p\/\$\{match\.slug\}`\)/);
});

test("paint shade picker markup stays available beside grouped options", async () => {
  const { ShadePicker } = await import("../src/components/shade-picker");
  const html = renderToStaticMarkup(
    createElement(ShadePicker, {
      catalog: "asian_paints_tint",
      shades: [{ id: 1, shadeCode: "0756", shadeName: "Sky Blue", hex: "#87ceeb", family: "Blue", popular: true, pricePaise: 49000, comparePaise: null, available: true }],
      selected: null,
      required: false,
      onSelect: () => undefined,
      onClear: () => undefined,
    }),
  );
  assert.match(html, /Sky Blue|0756|shade/i);
});
