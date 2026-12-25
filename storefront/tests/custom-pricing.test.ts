import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildCustomCatalog, type CustomSourceProduct } from "../src/lib/catalog-import";
import { customPrice } from "../src/lib/custom-pricing";
import { etaLabel, etaMinutesFor } from "../src/lib/eta";
import { visibleFacetDefs } from "../src/lib/listing";

test("custom formula uses running feet, area, addons, and stays quote-only without a rate", () => {
  const frame = customPrice({
    enabled: true,
    measure: "frame3",
    ratePaise: 89000,
    widthFt: 2.5,
    heightFt: 7,
    lengthFt: 0,
    addonsPaise: 0,
  });
  assert.equal(frame.ok, true);
  if (!frame.ok) return;
  assert.equal(frame.measureQty, 16.5);
  assert.equal(frame.totalPaise, 1_468_500);

  const withSill = customPrice({
    enabled: true,
    measure: "frame4",
    ratePaise: 89000,
    widthFt: 2.5,
    heightFt: 7,
    lengthFt: 0,
    addonsPaise: 5000,
  });
  assert.equal(withSill.ok, true);
  if (!withSill.ok) return;
  assert.equal(withSill.measureQty, 19);
  assert.equal(withSill.totalPaise, 19 * 89000 + 5000);

  const door = customPrice({ enabled: true, measure: "area", ratePaise: 9500, widthFt: 3, heightFt: 7, lengthFt: 0, addonsPaise: 0 });
  assert.equal(door.ok, true);
  if (!door.ok) return;
  assert.equal(door.totalPaise, 21 * 9500);

  const off = customPrice({ enabled: false, measure: "area", ratePaise: 9500, widthFt: 3, heightFt: 7, lengthFt: 0, addonsPaise: 0 });
  assert.equal(off.ok, false);
  const missing = customPrice({ enabled: true, measure: "area", ratePaise: 0, widthFt: 3, heightFt: 7, lengthFt: 0, addonsPaise: 0 });
  assert.equal(missing.ok, false);
});

test("default custom rates from the workbook are loaded and not invented", () => {
  const file = JSON.parse(fs.readFileSync(path.join(process.cwd(), "data/seed/custom-source.json"), "utf8")) as { products: CustomSourceProduct[] };
  assert.equal(file.products.length, 13);
  const built = buildCustomCatalog(file.products, new Set());
  const teak = built.find((product) => product.sku === "CUST-WOOD-CHAUKHAT");
  assert.ok(teak);
  assert.equal(teak?.config.rates.find((rate) => rate.label.startsWith("Teak"))?.ratePaise, 89000);
  assert.equal(teak?.config.confirmed, false);
  assert.match(teak?.config.internalNote || "", /Arpit must confirm/);
  assert.ok((teak?.minPaise || 0) > 0);
  const booking = built.find((product) => product.sku === "CUST-FABRICATION");
  assert.equal(booking?.config.measure, "flat");
  assert.equal(booking?.minPaise, 50000);
});

test("pincode ETA follows distance and an admin override", () => {
  assert.equal(etaMinutesFor(3, null), 45);
  assert.equal(etaMinutesFor(8, null), 60);
  assert.equal(etaMinutesFor(14, null), 90);
  assert.equal(etaMinutesFor(20, null), 120);
  assert.equal(etaMinutesFor(8, 30), 30);
  assert.equal(etaLabel(45), "45 minutes");
  assert.equal(etaLabel(60), "60 minutes");
  assert.equal(etaLabel(90), "90 minutes");
  assert.equal(etaLabel(120), "2 hours");
});

test("facets with no values stay hidden", () => {
  const visible = visibleFacetDefs(
    [
      { key: "brand", label: "Brand", kind: "multi" },
      { key: "diameter_mm", label: "Diameter", kind: "multi" },
      { key: "price", label: "Price", kind: "range" },
      { key: "in_stock", label: "Availability", kind: "stock" },
    ],
    { brand: [{ value: "Maha", count: 2 }], diameter_mm: [] },
  );
  assert.deepEqual(visible.map((facet) => facet.key), ["brand", "price", "in_stock"]);
});
