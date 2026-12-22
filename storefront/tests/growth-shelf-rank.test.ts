import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  GROWTH_SHELF_LIMIT,
  growthShelfRank,
  rankGrowthShelfItems,
  takeGrowthShelfItems,
} from "../src/lib/growth-shelf";

type Row = { id: number; name: string; qty: number; image: string | null; listing?: string };

function row(partial: Row): Row {
  return partial;
}

test("growth shelf ranking puts in-stock first, then real photos, without hiding anyone", () => {
  const ranked = rankGrowthShelfItems([
    row({ id: 1, name: "OOS blank", qty: 0, image: null }),
    row({ id: 2, name: "In stock blank", qty: 4, image: "" }),
    row({ id: 3, name: "OOS photo", qty: 0, image: "/uploads/oos.jpg" }),
    row({ id: 4, name: "In stock photo", qty: 5, image: "/uploads/hero.jpg" }),
    row({ id: 5, name: "Custom photo", qty: 0, image: "/uploads/custom.jpg", listing: "custom" }),
  ]);
  assert.deepEqual(ranked.map((item) => item.name), [
    "In stock photo",
    "Custom photo",
    "In stock blank",
    "OOS photo",
    "OOS blank",
  ]);
  assert.equal(ranked.length, 5);
  assert.equal(growthShelfRank(ranked[0]), 0);
  assert.equal(growthShelfRank(ranked[2]), 1);
  assert.equal(growthShelfRank(ranked[3]), 2);
  assert.equal(growthShelfRank(ranked[4]), 3);
});

test("recently viewed ranking keeps most-recent-first order inside each stock and photo group", () => {
  const recent = [
    row({ id: 10, name: "Newest photo", qty: 2, image: "/a.jpg" }),
    row({ id: 9, name: "Newest blank", qty: 2, image: null }),
    row({ id: 8, name: "Older photo", qty: 3, image: "/b.jpg" }),
    row({ id: 7, name: "OOS photo newer", qty: 0, image: "/c.jpg" }),
    row({ id: 6, name: "Older blank", qty: 1, image: null }),
    row({ id: 5, name: "OOS photo older", qty: 0, image: "/d.jpg" }),
    row({ id: 4, name: "OOS blank", qty: 0, image: null }),
  ];
  assert.deepEqual(rankGrowthShelfItems(recent).map((item) => item.name), [
    "Newest photo",
    "Older photo",
    "Newest blank",
    "Older blank",
    "OOS photo newer",
    "OOS photo older",
    "OOS blank",
  ]);
});

test("growth shelf ranking happens before the display limit so photo products are not cut", () => {
  const items = [
    ...Array.from({ length: 8 }, (_, index) => row({
      id: index + 1,
      name: `Blank ${index + 1}`,
      qty: 3,
      image: null,
    })),
    row({ id: 99, name: "Late photo", qty: 4, image: "/uploads/late.jpg" }),
    row({ id: 100, name: "OOS photo", qty: 0, image: "/uploads/oos.jpg" }),
  ];
  const cutFirst = items.slice(0, GROWTH_SHELF_LIMIT);
  assert.equal(cutFirst.some((item) => item.name === "Late photo"), false);
  const shown = takeGrowthShelfItems(items, GROWTH_SHELF_LIMIT);
  assert.equal(shown.length, GROWTH_SHELF_LIMIT);
  assert.equal(shown[0].name, "Late photo");
  assert.equal(shown.some((item) => item.name === "Late photo"), true);
  assert.equal(shown.some((item) => item.name === "OOS photo"), false);
  assert.equal(shown.filter((item) => !item.image).length, 7);
});

test("growth shelves rank before slicing and stay a single scrolling row", () => {
  const shelves = fs.readFileSync(path.join(process.cwd(), "src/components/growth-shelves.tsx"), "utf8");
  const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  assert.match(shelves, /takeGrowthShelfItems\(listingCardsFromIndex/);
  assert.match(shelves, /takeGrowthShelfItems\(snapshot\.products/);
  assert.equal(shelves.includes("snapshot.products.slice(0, 8)"), false);
  assert.match(shelves, /Scroll \$\{label\} left/);
  assert.match(shelves, /Scroll \$\{label\} right/);
  assert.match(css, /\.cm-growth-shelf \{[\s\S]*flex-wrap: nowrap/);
  assert.match(css, /\.cm-growth-shelf \{[\s\S]*overflow-x: auto/);
  assert.equal(/\.cm-growth-shelf \{\s*grid-template-columns/.test(css), false);
  const home = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/page.tsx"), "utf8");
  assert.match(home, /<h1 className="mt-1 text-\[15px\] font-extrabold leading-5 text-navy md:text-2xl">Construction Materials Delivered to Your Site in Lucknow<\/h1>/);
});

test("out-of-stock compact shelf cards hide the discount badge so it cannot overlap Out of Stock", () => {
  const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  const card = fs.readFileSync(path.join(process.cwd(), "src/components/product-card.tsx"), "utf8");
  assert.match(css, /\.cm-growth-shelf \[data-out-of-stock="1"\] \[data-product-photo\] > span\.left-0\.top-0 \{\s*display: none;/);
  assert.match(card, /\{discount\}% OFF/);
  assert.match(card, /Out of Stock/);
  assert.match(card, /absolute left-0 top-0/);
  assert.match(card, /absolute right-0 top-0/);
});
