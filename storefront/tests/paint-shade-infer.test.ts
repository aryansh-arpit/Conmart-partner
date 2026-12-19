import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { inferPaintShadeConfig } from "../src/lib/paint-shades";
import { ShadePicker } from "../src/components/shade-picker";

function inferred(name: string, categoryNames: string[] = [], brand = "") {
  return inferPaintShadeConfig({ name, categoryNames, brand });
}

test("inferPaintShadeConfig turns on required tint for Asian Paints Colour emulsions", () => {
  for (const name of [
    "Asian Paints Tractor Emulsion — Colour",
    "Asian Paints Premium Emulsion Paints — Colour",
    "Asian Paints Royale luxury emulsion paint",
    "Asian Paints Ace — Colour",
    "Asian Paints Apex — Colour",
    "Asian Paints Apex Ultima — Colour",
    "Asian Paints Apex Ultima Protek — Colour",
  ]) {
    assert.deepEqual(inferred(name, ["Paints & Finishes"], "Asian Paints"), { shadePicker: "asian_paints_tint", shadeRequired: 1 }, name);
  }
});

test("inferPaintShadeConfig turns on enamel pickers for ready-mix enamel buckets", () => {
  assert.deepEqual(inferred("Asian Paints Apcolite Premium Glossy Enamel [Synthetic Enamels]", ["Synthetic Enamels"], "Asian Paints"), {
    shadePicker: "enamel_ready",
    shadeRequired: 1,
  });
  assert.deepEqual(inferred("Asian Paints Apcolite Premium Satin Enamel [Synthetic Enamels]", ["Synthetic Enamels"], "Asian Paints"), {
    shadePicker: "enamel_ready",
    shadeRequired: 1,
  });
  assert.deepEqual(inferred("Asian Paints Enamel 20L", ["Paints & Finishes"], "Asian Paints"), { shadePicker: "enamel_ready", shadeRequired: 1 });
  assert.deepEqual(inferred("Berger Luxol Snow White Enamel", ["Synthetic Enamels"], "Berger"), { shadePicker: "enamel_ready", shadeRequired: 0 });
});

test("inferPaintShadeConfig marks Base White and White paint buckets as optional tint", () => {
  for (const name of [
    "Asian Paints Tractor Emulsion — Base White",
    "Asian Paints Premium Emulsion Paints — Base White",
    "Asian Paints Royale luxury emulsion paint — Base White",
    "Asian Paints Ace — Base White",
    "Asian Paints Apex — Base White",
    "Asian Paints Apex Ultima — Base White",
    "Asian Paints Apex Ultima Protek — Base White",
    "Asian Paints Tractor Sparc interior emulsion paint-Base White",
    "Asian Paints Ace Sparc exterior emulsion paint - Base White",
    "Techno White 20L",
    "Asian Tractor Uno Acrylic Distemper Paint White-20kg (20 kg)",
    "White Acrylic Distemper",
  ]) {
    assert.deepEqual(inferred(name, ["Paints & Finishes"], "Asian Paints"), { shadePicker: "asian_paints_tint", shadeRequired: 0 }, name);
  }
});

test("inferPaintShadeConfig matches future tintable wall paints", () => {
  assert.deepEqual(inferred("Birla Opus Calista Neo Star Exterior Emulsion", ["Premium Exterior Emulsions"], "Birla Opus"), {
    shadePicker: "asian_paints_tint",
    shadeRequired: 1,
  });
  assert.deepEqual(inferred("Apex Duracast CrossTex", ["Premium Exterior Emulsions"], "Asian Paints"), {
    shadePicker: "asian_paints_tint",
    shadeRequired: 1,
  });
});

test("inferPaintShadeConfig excludes primers, putty, waterproofing, wood finishes, and tools", () => {
  const excluded = [
    ["Asian Paints TruCare Interior wall primer coat — Water Thinnable", ["Interior Primers"]],
    ["Asian Paints TruCare White Wood Primer [Metal & Wood Primers]", ["Metal and Wood Primers"]],
    ["Birla White WallCare Putty (30 kg bag)", ["Wall Putty"]],
    ["Asian Paints TruCare Wall Putty (40 kg bag)", ["Wall Putty"]],
    ["Asian Paints SmartCare Damp Proof Advanced [Acrylic Damp Proof Coatings]", ["Acrylic Damp Proof Coatings"]],
    ["Asian Paints SmartCare Damp Sheath Exterior Advanced Waterproofing Primer (20L)", ["Waterproofing Primers"]],
    ["Asian Paints Smartcare Crackseal [Crack Fill Compounds]", ["Crack Fill Compounds"]],
    ["Asian Paints SmartCare Hydroloc waterproof coating compound (1L)", ["Acrylic Damp Proof Coatings"]],
    ["Asian Paints SmartCare Dampblock 2K waterproof coating compound (3KG)", ["Cementitious Waterproof Coatings"]],
    ["Asian Paints WoodTech Melamyne Glossy [Wood Polish & PU Coatings]", ["Wood Polish and PU Coatings"]],
    ["Asian Paints WoodTech PU Interior Glossy [Wood Polish & PU Coatings]", ["Wood Polish and PU Coatings"]],
    ["Asian Paints WoodTech PU Interior Sealer [Wood Polish & PU Coatings]", ["Wood Polish and PU Coatings"]],
    ["Asian Paints WOODTECH General Purpose Thinner (Turpentile Oil) [Wood Polish & PU Coatings]", ["Wood Polish and PU Coatings"]],
    ["Dongcheng DQU160B Electric Paint Mixer (800W — 160mm", ["Power Tools"]],
    ["Asian Paints TruCare Brush [Paint Brushes]", ["Paint Brushes"]],
    ["Asian Paints TruCare Roller [Paint Rollers & Refills]", ["Paint Rollers and Refills"]],
    ["Dongcheng DCZE125 Cordless Marble Cutter 20V (Brushless — 125mm", ["Angle Grinders and Cutters"]],
    ["Asian Paints TruStar Sanding Paper [Sandpaper & Abrasives]", ["Sandpaper and Abrasives"]],
    ["Asian Paints Trugrip Super Masking Tape ( Abro Tape ) — 3/4''", ["Masking Tapes"]],
    ["Asian Paints Paint Tray [Painting Accessories]", ["Painting Accessories"]],
  ] as const;
  for (const [name, cats] of excluded) {
    assert.deepEqual(inferred(name, [...cats], "Asian Paints"), { shadePicker: null, shadeRequired: 0 }, name);
  }
});

test("inferPaintShadeConfig preserves an explicit admin shade_picker override", () => {
  assert.deepEqual(
    inferPaintShadeConfig({
      name: "Asian Paints TruCare Interior wall primer coat",
      categoryNames: ["Interior Primers"],
      brand: "Asian Paints",
      shadePicker: "asian_paints_tint",
      shadeRequired: 0,
    }),
    { shadePicker: "asian_paints_tint", shadeRequired: 0 },
  );
  assert.deepEqual(
    inferPaintShadeConfig({
      name: "Asian Paints Tractor Emulsion — Base White",
      shadePicker: "enamel_ready",
      shadeRequired: 1,
    }),
    { shadePicker: "enamel_ready", shadeRequired: 1 },
  );
  assert.deepEqual(
    inferPaintShadeConfig({
      name: "Custom enamel",
      shadePicker: "enamel_ready",
    }),
    { shadePicker: "enamel_ready", shadeRequired: 1 },
  );
});

test("optional shade picker tells shoppers White is the default and still offers Select Shade", () => {
  const html = renderToString(
    createElement(ShadePicker, {
      catalog: "asian_paints_tint",
      required: false,
      selected: null,
      shades: [{ id: 1, shadeCode: "0763", shadeName: "Absolute White", hex: "#FFFFFF", family: "Whites", popular: true, pricePaise: 1000, comparePaise: null, available: true }],
      onSelect: () => undefined,
      onClear: () => undefined,
    }),
  );
  assert.match(html, /Select Shade/);
  assert.match(html, /Default: White \(optional\)/);
  assert.match(html, /data-shade-required="0"/);
  const required = renderToString(
    createElement(ShadePicker, {
      catalog: "asian_paints_tint",
      required: true,
      selected: null,
      shades: [],
      onSelect: () => undefined,
    }),
  );
  assert.match(required, /Select a shade first/);
  assert.equal(/Default: White \(optional\)/.test(required), false);
});
