import assert from "node:assert/strict";
import test from "node:test";
import { IMAGE_CREDITS, LICENCE_URLS, commonsFileLabel } from "../src/lib/image-credits";
import { absoluteSiteUrl } from "../src/lib/site-url";

test("image credits name each Wikimedia file and licence", () => {
  assert.equal(IMAGE_CREDITS.length, 20);
  const pages = new Set(IMAGE_CREDITS.map((row) => row.filePage));
  assert.equal(pages.size, 20);
  for (const row of IMAGE_CREDITS) {
    assert.match(row.filePage, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.ok(row.usedFor.length > 0);
    assert.ok(row.author.length > 0);
    assert.match(LICENCE_URLS[row.licence], /^https:\/\/creativecommons\.org\/licenses\/by\/[234]\.0$/);
  }
  assert.equal(commonsFileLabel("https://commons.wikimedia.org/wiki/File:Caulking.jpg"), "Caulking.jpg");
  assert.equal(
    commonsFileLabel("https://commons.wikimedia.org/wiki/File:Ta%C5%9Bma_uszczelniaj%C4%85ca_teflonowa_-_DSC05192_v2.jpg"),
    "Taśma uszczelniająca teflonowa - DSC05192 v2.jpg",
  );
});

test("product image URLs become absolute against the site base", () => {
  assert.equal(absoluteSiteUrl("https://cdn-upload.hyperzod.app/a.webp"), "https://cdn-upload.hyperzod.app/a.webp");
  assert.equal(absoluteSiteUrl("http://cdn.example/a.jpg"), "http://cdn.example/a.jpg");
  assert.equal(absoluteSiteUrl("/images/cat.webp", "https://conmart.in"), "https://conmart.in/images/cat.webp");
  assert.equal(absoluteSiteUrl("/images/cat.webp", "https://staging.example/"), "https://staging.example/images/cat.webp");
  assert.equal(absoluteSiteUrl("images/cat.webp", "https://conmart.in"), "https://conmart.in/images/cat.webp");
  assert.equal(absoluteSiteUrl("//cdn.example/a.webp"), "https://cdn.example/a.webp");
  assert.equal(absoluteSiteUrl("  "), "  ");
});
