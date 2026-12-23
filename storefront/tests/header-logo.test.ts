import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

function source(rel: string) {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

test("header logos skip the Next image optimizer and keep layout size", () => {
  const chrome = source("src/components/shop-chrome.tsx");
  assert.equal(chrome.includes('from "next/image"'), false);
  assert.equal(chrome.includes("/_next/image"), false);
  assert.match(chrome, /<img src="\/images\/logo-desktop\.webp" alt="Conmart" width=\{138\} height=\{44\} fetchPriority="high"/);
  assert.match(chrome, /<img src="\/images\/logo-mobile\.webp" alt="Conmart" width=\{176\} height=\{56\} fetchPriority="high"/);
  assert.match(chrome, /h-10 w-\[88px\] overflow-hidden md:hidden/);
});

test("no remaining next/image tags point at local /images assets", () => {
  const roots = ["src/components", "src/app"];
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(tsx|ts|jsx|js)$/.test(entry.name)) continue;
      const text = fs.readFileSync(full, "utf8");
      if (!text.includes("next/image") && !text.includes("<Image")) continue;
      if (/src=["'{]\/images\//.test(text) || /src=\{["']\/images\//.test(text)) hits.push(path.relative(process.cwd(), full));
    }
  };
  for (const root of roots) walk(path.join(process.cwd(), root));
  assert.deepEqual(hits, []);
});

test("hero carousel keeps swipe handlers for phones", () => {
  const banners = source("src/components/banners.tsx");
  assert.match(banners, /onPointerDown/);
  assert.match(banners, /onPointerUp/);
  assert.match(banners, /Previous banner/);
  assert.match(banners, /hidden h-8 w-8/);
  assert.match(banners, /md:grid/);
});
