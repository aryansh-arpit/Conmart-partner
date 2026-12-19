import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import nextConfig from "../next.config";
import { VariantSelector } from "../src/components/pdp-variants";
import { galleryImages, nextGalleryIndex, variantGalleryIndex } from "../src/lib/pdp-gallery";
import {
  cartLineForVariant,
  findVariantForOptions,
  groupVariantAxes,
  savingsPercent,
  selectedOptionsFor,
  variantImageFor,
  variantOptions,
  visualSwatch,
  type PdpVariant,
} from "../src/lib/pdp-variants";
import {
  isUploadsImage,
  shouldUnoptimizeStorefrontImage,
  storefrontImageQuality,
  storefrontImageSrc,
} from "../src/lib/storefront-image";

const finishSize: PdpVariant[] = [
  { id: 11, name: "Black / 300mm", sku: "EBCO-BLK-300", size: "300mm", grade: "Black", pricePaise: 129000, comparePaise: 159000, qty: 8, imageUrl: "https://www.conmart.in/uploads/products/ebco-blk-300.webp" },
  { id: 12, name: "Black / 400mm", sku: "EBCO-BLK-400", size: "400mm", grade: "Black", pricePaise: 149000, comparePaise: 179000, qty: 0, imageUrl: "/uploads/products/ebco-blk-400.webp" },
  { id: 13, name: "Anodized Silver / 300mm", sku: "EBCO-SLV-300", size: "300mm", grade: "Anodized Silver", pricePaise: 139000, comparePaise: 169000, qty: 4, imageUrl: "/uploads/products/ebco-slv-300.webp" },
  { id: 14, name: "Special Finish / 500mm", sku: "EBCO-SPC-500", size: "500mm", grade: "Special Finish", pricePaise: 189000, comparePaise: 219000, qty: 2, imageUrl: "/uploads/products/ebco-spc-500.webp" },
];

test("gallery deduplicates product images, keeps cover order, and appends unique variant photos", () => {
  const images = galleryImages(
    [
      { url: "https://www.conmart.in/uploads/products/view-1.webp", thumb: "https://www.conmart.in/uploads/products/view-1.webp" },
      { url: "/uploads/products/view-2.webp", thumb: "/uploads/products/view-2.webp" },
      { url: "https://conmart.in/uploads/products/view-1.webp", thumb: null },
      { url: "/uploads/products/view-3.webp", thumb: null },
      { url: "/uploads/products/view-4.webp", thumb: null },
    ],
    ["/uploads/products/ebco-blk-300.webp", "/uploads/products/view-2.webp"],
  );
  assert.deepEqual(
    images.map((image) => image.url),
    [
      "/uploads/products/view-1.webp",
      "/uploads/products/view-2.webp",
      "/uploads/products/view-3.webp",
      "/uploads/products/view-4.webp",
      "/uploads/products/ebco-blk-300.webp",
    ],
  );
});

test("thumbnail and variant image selection move the active gallery index", () => {
  const images = galleryImages([
    { url: "/uploads/products/view-1.webp" },
    { url: "/uploads/products/view-2.webp" },
    { url: "/uploads/products/view-3.webp" },
    { url: "/uploads/products/ebco-slv-300.webp" },
  ]);
  assert.equal(nextGalleryIndex(0, images.length, 1), 1);
  assert.equal(nextGalleryIndex(0, images.length, -1), 3);
  const silver = finishSize[2];
  const matched = variantImageFor(silver, images);
  assert.equal(matched, "/uploads/products/ebco-slv-300.webp");
  assert.equal(variantGalleryIndex(images, matched), 3);
  assert.equal(variantGalleryIndex(images, "https://www.conmart.in/uploads/products/view-2.webp"), 1);
});

test("variant names parse into Finish and Size axes, and a single-axis set uses Option", () => {
  assert.deepEqual(variantOptions(finishSize[0]), { Size: "300mm", Finish: "Black" });
  const axes = groupVariantAxes(finishSize);
  assert.deepEqual(
    axes.map((axis) => axis.label),
    ["Finish", "Size"],
  );
  assert.deepEqual(axes[0].values, ["Black", "Anodized Silver", "Special Finish"]);
  assert.deepEqual(axes[1].values, ["300mm", "400mm", "500mm"]);

  const single = groupVariantAxes([
    { id: 1, name: "300mm", sku: "A", size: "", grade: "", pricePaise: 100, comparePaise: null, qty: 1 },
    { id: 2, name: "400mm", sku: "B", size: "", grade: "", pricePaise: 120, comparePaise: null, qty: 1 },
    { id: 3, name: "500mm", sku: "C", size: "", grade: "", pricePaise: 140, comparePaise: null, qty: 1 },
  ]);
  assert.equal(single.length, 1);
  assert.equal(single[0].label, "Size");

  const named = groupVariantAxes([
    { id: 1, name: "Regular Close", sku: "A", size: "", grade: "", pricePaise: 100, comparePaise: null, qty: 1 },
    { id: 2, name: "Soft Close", sku: "B", size: "", grade: "", pricePaise: 140, comparePaise: null, qty: 1 },
  ]);
  assert.equal(named[0].label, "Option");
});

test("selecting a variant updates price, MRP, SKU, stock, variantId, and cart qty", () => {
  const axes = groupVariantAxes(finishSize);
  const start = selectedOptionsFor(finishSize[0], axes);
  const silver = findVariantForOptions(finishSize, { ...start, Finish: "Anodized Silver" }, finishSize[0].id);
  assert.ok(silver);
  assert.equal(silver?.id, 13);
  assert.equal(silver?.sku, "EBCO-SLV-300");
  assert.equal(silver?.pricePaise, 139000);
  assert.equal(silver?.comparePaise, 169000);
  assert.equal(silver?.qty, 4);
  assert.equal(savingsPercent(silver!.pricePaise, silver!.comparePaise), 18);

  const lines = [
    { variantId: 11, itemId: 90, qty: 2 },
    { variantId: 13, itemId: 91, qty: 5 },
  ];
  assert.deepEqual(cartLineForVariant(lines, silver!.id), { variantId: 13, itemId: 91, qty: 5 });
  assert.equal(cartLineForVariant(lines, 12), undefined);
});

test("visual swatches cover paint colors, hardware finishes, and light-tone lighting", () => {
  assert.deepEqual(visualSwatch("Yellow", "color"), { kind: "color", color: "#F5C518", border: undefined });
  assert.equal(visualSwatch("Ivory", "color").kind, "color");
  const chrome = visualSwatch("Chrome", "finish");
  assert.equal(chrome.kind, "finish");
  const silver = visualSwatch("Anodized Silver", "finish");
  assert.equal(silver.kind, "finish");
  const special = visualSwatch("Special Finish", "finish");
  assert.equal(special.kind, "finish");
  const warm = visualSwatch("Warm White", "light");
  assert.equal(warm.kind, "light");
  const kelvin = visualSwatch("4000K", "light");
  assert.equal(kelvin.kind, "light");
  const cool = visualSwatch("Cool White / 6500K", "light");
  assert.equal(cool.kind, "light");
  const photo = visualSwatch("Black", "finish", "https://www.conmart.in/uploads/products/ebco-blk-300.webp");
  assert.deepEqual(photo, { kind: "image", src: "/uploads/products/ebco-blk-300.webp" });
});

test("visual variant selector renders finish swatches, size chips, and selected labels", () => {
  const axes = groupVariantAxes(finishSize);
  const html = renderToStaticMarkup(
    createElement(VariantSelector, {
      axes,
      variants: finishSize,
      selected: selectedOptionsFor(finishSize[0], axes),
      onSelect: () => undefined,
    }),
  );
  assert.match(html, /Finish:/);
  assert.match(html, /Black/);
  assert.match(html, /Anodized Silver/);
  assert.match(html, /Special Finish/);
  assert.match(html, /Size:/);
  assert.match(html, /300mm/);
  assert.match(html, /data-swatch="image"/);
  assert.match(html, /data-out-of-stock="1"/);
  const finishOnly = finishSize.map((variant) => ({ ...variant, imageUrl: null }));
  const finishHtml = renderToStaticMarkup(
    createElement(VariantSelector, {
      axes: groupVariantAxes(finishOnly),
      variants: finishOnly,
      selected: selectedOptionsFor(finishOnly[0], groupVariantAxes(finishOnly)),
      onSelect: () => undefined,
    }),
  );
  assert.match(finishHtml, /data-swatch="finish"/);
  assert.match(finishHtml, /Anodized Silver/);
  assert.match(finishHtml, /Special Finish/);
  assert.match(html, /data-pdp-variants="Finish,Size"/);

  const colorAxes = groupVariantAxes([
    { id: 1, name: "Yellow", sku: "P1", size: "", grade: "Yellow", pricePaise: 100, comparePaise: null, qty: 2 },
    { id: 2, name: "Ivory", sku: "P2", size: "", grade: "Ivory", pricePaise: 100, comparePaise: null, qty: 2 },
  ]);
  const colorHtml = renderToStaticMarkup(
    createElement(VariantSelector, {
      axes: colorAxes,
      variants: [
        { id: 1, name: "Yellow", sku: "P1", size: "", grade: "Yellow", pricePaise: 100, comparePaise: null, qty: 2 },
        { id: 2, name: "Ivory", sku: "P2", size: "", grade: "Ivory", pricePaise: 100, comparePaise: null, qty: 2 },
      ],
      selected: { Finish: "Yellow", Color: "Yellow", Option: "Yellow" },
      onSelect: () => undefined,
    }),
  );
  assert.match(colorHtml, /data-swatch="(color|finish)"/);

  const lightHtml = renderToStaticMarkup(
    createElement(VariantSelector, {
      axes: groupVariantAxes([
        { id: 1, name: "Warm White", sku: "L1", size: "", grade: "", pricePaise: 100, comparePaise: null, qty: 2 },
        { id: 2, name: "Neutral White", sku: "L2", size: "", grade: "", pricePaise: 110, comparePaise: null, qty: 2 },
        { id: 3, name: "Cool White", sku: "L3", size: "", grade: "", pricePaise: 120, comparePaise: null, qty: 2 },
      ]),
      variants: [
        { id: 1, name: "Warm White", sku: "L1", size: "", grade: "", pricePaise: 100, comparePaise: null, qty: 2 },
        { id: 2, name: "Neutral White", sku: "L2", size: "", grade: "", pricePaise: 110, comparePaise: null, qty: 2 },
        { id: 3, name: "Cool White", sku: "L3", size: "", grade: "", pricePaise: 120, comparePaise: null, qty: 2 },
      ],
      selected: { "Light tone": "Warm White", Option: "Warm White" },
      onSelect: () => undefined,
    }),
  );
  assert.match(lightHtml, /Light tone:/);
  assert.match(lightHtml, /data-swatch="light"/);
  assert.match(lightHtml, /Warm White/);
  assert.match(lightHtml, /Cool White/);
});

test("uploads image URLs normalize and skip a second Next.js encode", async () => {
  assert.equal(storefrontImageSrc("https://www.conmart.in/uploads/products/sku.webp"), "/uploads/products/sku.webp");
  assert.equal(storefrontImageSrc("https://conmart.in/uploads/products/sku.webp"), "/uploads/products/sku.webp");
  assert.equal(storefrontImageSrc("/uploads/products/sku.webp"), "/uploads/products/sku.webp");
  assert.equal(isUploadsImage("https://www.conmart.in/uploads/products/sku.webp"), true);
  assert.equal(shouldUnoptimizeStorefrontImage("/uploads/products/sku.webp"), true);
  assert.equal(shouldUnoptimizeStorefrontImage("https://www.conmart.in/uploads/products/sku.webp"), true);
  assert.equal(storefrontImageQuality("/uploads/products/sku.webp"), undefined);
  assert.equal(storefrontImageQuality("https://cdn-upload.hyperzod.app/public/9055/images/demo.webp"), 95);

  const patterns = nextConfig.images?.remotePatterns || [];
  const serialized = JSON.stringify(patterns);
  assert.match(serialized, /www\.conmart\.in/);
  assert.match(serialized, /"hostname":"conmart\.in"/);
  assert.match(serialized, /\/uploads\/\*\*/);
  assert.match(serialized, /cdn-upload\.hyperzod\.app/);
  assert.deepEqual(nextConfig.images?.qualities, [75, 95]);
});

test("enabled catalog products keep every product.images row for the PDP gallery", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "conmart-pdp-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId, productBySlug } = await import("../src/lib/read");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  const row = sqlite
    .prepare(
      `SELECT p.slug as slug, COUNT(pi.id) as n
       FROM products p JOIN product_images pi ON pi.product_id = p.id
       WHERE p.enabled = 1 AND p.deleted_at IS NULL
       GROUP BY p.id HAVING n >= 4 ORDER BY p.id LIMIT 1`,
    )
    .get() as { slug: string; n: number } | undefined;
  assert.ok(row, "seed catalog should include a product with 4 images");
  const product = productBySlug(row!.slug, lucknowId());
  assert.ok(product);
  assert.equal(product!.images.length, row!.n);
  const gallery = galleryImages(product!.images);
  assert.equal(gallery.length, product!.images.length);
  assert.equal(gallery[0].url.startsWith("http") || gallery[0].url.startsWith("/"), true);
});
