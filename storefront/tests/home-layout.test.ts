import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  HOME_CATEGORY_LIMIT,
  homepageCategories,
  homepageShelf,
  isHomepageQuality,
  loadHomeShelves,
  rankHomepageProducts,
} from "../src/lib/home-shelf";
import type { ListingItem } from "../src/lib/listing";
import type { CategoryCard } from "../src/lib/read";

function item(partial: Partial<ListingItem> & Pick<ListingItem, "id" | "name">): ListingItem {
  return {
    slug: partial.name.toLowerCase().replace(/\s+/g, "-"),
    brand: "Test",
    pricePaise: 10000,
    comparePaise: null,
    image: "/uploads/p.jpg",
    qty: 4,
    variantId: partial.id,
    listing: "priced",
    featured: false,
    categoryId: 1,
    facets: {},
    ...partial,
  };
}

function category(partial: Partial<CategoryCard> & Pick<CategoryCard, "id" | "name" | "slug">): CategoryCard {
  return { count: 8, gstRateBps: 1800, imageUrl: null, ...partial };
}

test("homepage ranking puts in-stock imaged products ahead of OOS and blank cards", () => {
  const ranked = rankHomepageProducts([
    item({ id: 1, name: "Blank OOS", image: null, qty: 0 }),
    item({ id: 2, name: "OOS photo", image: "/uploads/oos.jpg", qty: 0 }),
    item({ id: 3, name: "In stock blank", image: null, qty: 5 }),
    item({ id: 4, name: "Hero SKU", image: "/uploads/hero.jpg", qty: 9 }),
  ]);
  assert.equal(ranked[0].name, "Hero SKU");
  assert.equal(isHomepageQuality(ranked[0]), true);
  const shelf = homepageShelf(ranked, 8);
  assert.deepEqual(shelf.map((row) => row.name), ["Hero SKU"]);
  assert.equal(shelf.every((row) => row.qty > 0 && Boolean(row.image)), true);
});

test("homepage category strip is capped and skips the 18-item wall", () => {
  const roots = Array.from({ length: 18 }, (_, index) => category({
    id: index + 1,
    name: index === 17 ? "Customize Your Stuff" : `Category ${index + 1}`,
    slug: index === 17 ? "customize-your-stuff" : `category-${index + 1}`,
  }));
  const strip = homepageCategories(roots);
  assert.equal(strip.length, HOME_CATEGORY_LIMIT);
  assert.equal(strip.length < 18, true);
  assert.equal(strip.some((row) => row.slug === "customize-your-stuff"), false);
  const page = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/page.tsx"), "utf8");
  assert.match(page, /All Categories →/);
  assert.match(page, /href="\/categories"/);
  assert.match(page, /data-home-categories="compact"/);
  assert.equal(page.includes("shop.categories.map"), false);
  assert.match(page, /Top Deals & Offers/);
  assert.match(page, /Popular & Bestselling Products/);
  assert.match(page, /Shop by Top Brands/);
});

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("no port"));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

async function waitFor(url: string, tries = 80): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i += 1) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status >= 400) return response;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw last instanceof Error ? last : new Error(`Timed out waiting for ${url}`);
}

test("homepage shelves from the live catalog stay in-stock and imaged", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-home-shelf-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "true";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { lucknowId } = await import("../src/lib/read");
  bootstrap();
  const shelves = loadHomeShelves(lucknowId());
  assert.equal(shelves.categories.length <= HOME_CATEGORY_LIMIT, true);
  assert.equal(shelves.categories.length < 18, true);
  const rows = [...shelves.deals, ...shelves.popular, ...shelves.spotlights.flatMap((spot) => spot.products)];
  assert.ok(rows.length > 0);
  assert.equal(rows.every((row) => row.qty > 0 && Boolean(row.image)), true);
  assert.equal(shelves.deals.every((row) => row.qty > 0 && Boolean(row.image)), true);
});

test("homepage renders HTTP 200 with a compact category strip", { timeout: 120_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-home-http-"));
  const port = await freePort();
  const env = {
    ...process.env,
    DATABASE_URL: `file:${path.join(dir, "store.db")}`,
    ENV: "development",
    ADMIN_PASSWORD: "test-admin-password",
    ADMIN_EMAIL: "owner@conmart.in",
    SECRET_KEY: "test-secret",
    OTP_DEV_MODE: "true",
    PORT: String(port),
  };
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const child: ChildProcess = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: process.cwd(),
    env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let output = "";
  child.stdout?.on("data", (chunk) => { output += String(chunk); });
  child.stderr?.on("data", (chunk) => { output += String(chunk); });
  const stop = () => {
    if (!child.pid) return;
    try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
    child.stdout?.destroy();
    child.stderr?.destroy();
  };
  try {
    const home = await waitFor(`http://127.0.0.1:${port}/`);
    assert.equal(home.status, 200, output.slice(-2000));
    const html = await home.text();
    assert.match(html, /All Categories/);
    assert.match(html, /data-home-categories="compact"/);
    assert.match(html, /Top Deals/);
    assert.match(html, /href="\/categories"/);
    const categorySection = html.split('data-home-categories="compact"')[1]?.split("data-home-shelf")[0] || "";
    const categoryLinks = [...categorySection.matchAll(/href="\/c\//g)];
    assert.ok(categoryLinks.length > 0);
    assert.ok(categoryLinks.length <= HOME_CATEGORY_LIMIT, `homepage showed ${categoryLinks.length} category tiles`);
    const deals = html.split('data-home-shelf="deals"')[1]?.split("data-home-shelf")[0] || html;
    const firstCards = [...deals.matchAll(/data-out-of-stock="([01])"/g)].slice(0, 4).map((match) => match[1]);
    assert.ok(firstCards.length > 0);
    assert.equal(firstCards.every((flag) => flag === "0"), true);
    assert.equal(deals.includes(">C</div>"), false);
    const categories = await fetch(`http://127.0.0.1:${port}/categories`);
    assert.equal(categories.status, 200);
    const customize = await fetch(`http://127.0.0.1:${port}/customize`, { redirect: "manual" });
    assert.ok([307, 308, 302, 303].includes(customize.status) || customize.status === 200);
  } finally {
    stop();
  }
});
