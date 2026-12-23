import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

function source(rel: string) {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

test("pincode bar and header use an inline SVG pin instead of missing glyphs", () => {
  const chrome = source("src/components/shop-chrome.tsx");
  const live = source("src/components/live-search.tsx");

  assert.equal(chrome.includes("⌖"), false);
  assert.equal(chrome.includes("📍"), false);
  assert.equal(chrome.includes("☰"), false);
  assert.match(chrome, /function LocationPinIcon/);
  assert.match(chrome, /aria-hidden/);
  assert.match(chrome, /stroke-current/);
  assert.match(chrome, /<LocationPinIcon \/>/);
  assert.match(chrome, /<LocationPinIcon size=\{14\} \/>/);
  assert.match(chrome, /<MenuIcon \/>/);

  assert.equal(live.includes("☰"), false);
  assert.equal(live.includes("⌕"), false);
  assert.match(live, /function SearchIcon/);
  assert.match(live, /function FilterIcon/);
});
