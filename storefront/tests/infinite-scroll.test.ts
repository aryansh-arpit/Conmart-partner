import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  INFINITE_SCROLL_ROOT_MARGIN,
  MAX_LISTING_LIMIT,
  acceptFetchedPage,
  applyListingReset,
  beginListingFetch,
  dedupeById,
  listingFeedHref,
  listingParams,
  listingRequestUrl,
  mergeListingPage,
  orderedListing,
  pageWindow,
  parseListingPayload,
  searchParamsRecord,
} from "../src/lib/infinite-scroll";
import { emptyQuery, type ListingItem, type ListingQuery } from "../src/lib/listing";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-scroll-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";

function item(partial: Partial<ListingItem> & Pick<ListingItem, "id" | "name">): ListingItem {
  return {
    slug: partial.name.toLowerCase().replace(/\s+/g, "-"),
    brand: "",
    pricePaise: 10000,
    comparePaise: null,
    image: null,
    qty: 1,
    variantId: partial.id,
    listing: "priced",
    featured: false,
    categoryId: 1,
    facets: {},
    ...partial,
  };
}

function query(patch: Partial<ListingQuery> = {}): ListingQuery {
  return { ...emptyQuery(), ...patch, facets: patch.facets || {} };
}

test("pages stay disjoint, clamp limit, and stop after the last page", () => {
  const items = Array.from({ length: 55 }, (_, index) => index + 1);
  assert.deepEqual(pageWindow(items, 1, 24), { page: 1, limit: 24, pages: 3, total: 55, slice: items.slice(0, 24) });
  assert.deepEqual(pageWindow(items, 2, 24).slice, items.slice(24, 48));
  assert.deepEqual(pageWindow(items, 3, 24).slice, items.slice(48));
  const past = pageWindow(items, 4, 24);
  assert.deepEqual(past.slice, []);
  assert.equal(past.page, 4);
  assert.equal(past.pages, 3);
  assert.equal(pageWindow(items, 0, 24).page, 1);
  assert.equal(pageWindow(items, 1, 0).limit, 24);
  assert.equal(pageWindow(items, 1, 500).limit, MAX_LISTING_LIMIT);
  assert.deepEqual(pageWindow([], 2, 24), { page: 2, limit: 24, pages: 0, total: 0, slice: [] });

  let acc: { id: number }[] = [];
  let page = 1;
  let guard = 0;
  let done = false;
  const all = items.map((id) => ({ id }));
  while (!done && guard < 10) {
    const window = pageWindow(all, page, 24);
    const merged = mergeListingPage(acc, window.slice, window);
    acc = merged.items;
    done = merged.done;
    page = merged.page + 1;
    guard += 1;
  }
  assert.equal(done, true);
  assert.deepEqual(acc.map((row) => row.id), items);
  assert.equal(new Set(acc.map((row) => row.id)).size, acc.length);
});

test("dedupes by product id and a filter change drops stale rows", () => {
  const page1 = [{ id: 1 }, { id: 2 }, { id: 2 }];
  const page2 = [{ id: 2 }, { id: 3 }, { id: 4 }];
  const merged = mergeListingPage(page1, page2, { page: 2, pages: 3, total: 6 });
  assert.deepEqual(merged.items.map((row) => row.id), [1, 2, 3, 4]);
  assert.equal(merged.done, false);
  assert.deepEqual(dedupeById([{ id: 5 }, { id: 5 }], [{ id: 5 }]).map((row) => row.id), [5]);

  const stalled = mergeListingPage(merged.items, [{ id: 4 }], { page: 3, pages: 5, total: 9 });
  assert.equal(stalled.done, true);
  assert.equal(stalled.items.length, 4);

  const filled = mergeListingPage([{ id: 1 }], [{ id: 2 }], { page: 2, pages: 5, total: 2 });
  assert.equal(filled.done, true);
  const empty = mergeListingPage([{ id: 1 }], [], { page: 2, pages: 4, total: 10 });
  assert.equal(empty.done, true);
  assert.deepEqual(empty.items.map((row) => row.id), [1]);

  const filtered = [{ id: 2 }];
  const reset = applyListingReset(filtered, 1);
  assert.equal(reset.page, 1);
  assert.equal(reset.phase, "done");
  assert.deepEqual(reset.items.map((row) => row.id), [2]);
  assert.equal(reset.items.some((row) => row.id === 4), false);
  const more = applyListingReset([{ id: 8 }, { id: 8 }, { id: 9 }], 4);
  assert.deepEqual(more.items.map((row) => row.id), [8, 9]);
  assert.equal(more.phase, "idle");
});

test("filter, sort, search, and city each reset the feed, and page does not", () => {
  const base = listingFeedHref({ scope: "category", slug: "cement", city: "Lucknow", query: query({ page: 4 }) });
  assert.equal(base.includes("page="), false);
  assert.equal(base.includes("limit="), false);
  assert.match(base, /scope=category/);
  assert.match(base, /slug=cement/);
  assert.match(base, /city=lucknow/);
  const sorted = listingFeedHref({ scope: "category", slug: "cement", city: "lucknow", query: query({ sort: "price_asc", page: 9 }) });
  const branded = listingFeedHref({
    scope: "category",
    slug: "cement",
    city: "lucknow",
    query: query({ facets: { brand: ["UltraTech"] }, minPaise: 1000, maxPaise: 50000, inStock: true }),
  });
  const otherCity = listingFeedHref({ scope: "category", slug: "cement", city: "kanpur", query: query() });
  const search = listingFeedHref({ scope: "search", q: "river sand", city: "lucknow", query: query() });
  const otherSearch = listingFeedHref({ scope: "search", q: "cement", city: "lucknow", query: query({ sort: "discount" }) });
  assert.notEqual(base, sorted);
  assert.notEqual(base, branded);
  assert.notEqual(base, otherCity);
  assert.notEqual(base, search);
  assert.notEqual(search, otherSearch);
  assert.match(branded, /brand=UltraTech/);
  assert.match(branded, /stock=1/);
  assert.match(branded, /min=10/);
  assert.match(search, /q=river\+sand|q=river%20sand/);
  const next = listingRequestUrl(sorted, 3, 24);
  assert.match(next, /page=3/);
  assert.match(next, /limit=24/);
  assert.match(next, /sort=price_asc/);

  const record = searchParamsRecord(new URL(listingRequestUrl(branded, 2, 10), "http://storefront.local").searchParams);
  assert.deepEqual(record.brand, "UltraTech");
  const stripped = listingParams(record);
  assert.equal(stripped.scope, undefined);
  assert.equal(stripped.slug, undefined);
  assert.equal(stripped.city, undefined);
  assert.equal(stripped.limit, undefined);
  assert.equal(stripped.page, "2");
  assert.equal(stripped.brand, "UltraTech");
});

test("in-stock and price filters change the ordered page, and duplicate fetches are refused", () => {
  const rows = [
    item({ id: 1, name: "Cheap out", pricePaise: 100, qty: 0, facets: { brand: ["A"] } }),
    item({ id: 2, name: "Mid", pricePaise: 300, qty: 2, facets: { brand: ["B"] }, featured: true }),
    item({ id: 3, name: "Dear", pricePaise: 200, qty: 4, facets: { brand: ["A"] } }),
  ];
  const stocked = orderedListing(rows, query({ inStock: true, facets: { brand: ["A"] } }));
  assert.deepEqual(stocked.map((row) => row.id), [3]);
  const priced = orderedListing(rows, query({ sort: "price_asc", maxPaise: 250 }));
  assert.deepEqual(priced.map((row) => row.id), [1, 3]);
  const first = pageWindow(orderedListing(rows, query({ sort: "price_desc" })), 1, 1);
  const second = pageWindow(orderedListing(rows, query({ sort: "price_desc" })), 2, 1);
  assert.notEqual(first.slice[0].id, second.slice[0].id);
  assert.deepEqual(first.slice.map((row) => row.pricePaise), [300]);

  assert.equal(beginListingFetch({ inFlight: false, phase: "idle" }), true);
  assert.equal(beginListingFetch({ inFlight: true, phase: "idle" }), false);
  assert.equal(beginListingFetch({ inFlight: false, phase: "loading" }), false);
  assert.equal(beginListingFetch({ inFlight: false, phase: "done" }), false);
  assert.equal(beginListingFetch({ inFlight: false, phase: "error" }), true);
  assert.equal(acceptFetchedPage({ requestedPage: 2, receivedPage: 2, generation: 1, activeGeneration: 1 }), true);
  assert.equal(acceptFetchedPage({ requestedPage: 2, receivedPage: 2, generation: 1, activeGeneration: 2 }), false);
  assert.equal(acceptFetchedPage({ requestedPage: 3, receivedPage: 2, generation: 4, activeGeneration: 4 }), false);
  assert.equal(parseListingPayload({ ok: false, error: "not_found" }), null);
  assert.equal(parseListingPayload({ ok: true, page: 1, limit: 24, pages: 1, total: 0, products: [] })?.products.length, 0);
  assert.equal(INFINITE_SCROLL_ROOT_MARGIN.startsWith("600px"), true);
});

test("storefront grids scroll instead of paging, and the listing API keeps page and limit", async () => {
  const browser = fs.readFileSync(path.join(process.cwd(), "src/components/catalog-browser.tsx"), "utf8");
  const grid = fs.readFileSync(path.join(process.cwd(), "src/components/infinite-product-grid.tsx"), "utf8");
  assert.equal(browser.includes("Pagination"), false);
  assert.equal(browser.includes("InfiniteProductGrid"), true);
  assert.match(browser, /initialProducts=\{cards\}/);
  assert.match(grid, /IntersectionObserver/);
  assert.match(grid, /INFINITE_SCROLL_ROOT_MARGIN/);
  assert.match(grid, /t\("retry"\)/);

  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { listingFromSearchParams } = await import("../src/lib/listing-api");
  const { loadCategoryShelf, loadSearchShelf } = await import("../src/lib/catalog-shelf");
  const { getSqlite } = await import("../src/lib/db");
  const sqlite = getSqlite();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const kanpur = sqlite.prepare("SELECT id FROM cities WHERE slug = 'kanpur'").get() as { id: number };
  const roots = sqlite.prepare("SELECT slug FROM categories WHERE parent_id IS NULL AND enabled = 1 ORDER BY slug").all() as { slug: string }[];
  let slug = "";
  let total = 0;
  for (const root of roots) {
    const shelf = loadCategoryShelf(lucknow.id, root.slug);
    const count = shelf?.items.length || 0;
    if (count > total) {
      total = count;
      slug = root.slug;
    }
  }
  assert.ok(total > 24, `expected a category with more than one page, saw ${total}`);

  const firstUrl = new URLSearchParams({ scope: "category", slug, city: "lucknow", page: "1", limit: "24" });
  const first = listingFromSearchParams(firstUrl, kanpur.id);
  assert.equal(first.status, 200);
  if (first.status !== 200) return;
  assert.equal(first.body.page, 1);
  assert.equal(first.body.limit, 24);
  assert.equal(first.body.total, total);
  assert.equal(first.body.products.length, 24);
  assert.equal(first.body.pages, Math.ceil(total / 24));

  const shelf = loadCategoryShelf(lucknow.id, slug);
  assert.ok(shelf);
  const same = pageWindow(orderedListing(shelf.items, emptyQuery()), 1, 24);
  assert.deepEqual(first.body.products.map((product) => product.id), same.slice.map((product) => product.id));

  const second = listingFromSearchParams(new URLSearchParams({ scope: "category", slug, city: "lucknow", page: "2", limit: "24" }), lucknow.id);
  assert.equal(second.status, 200);
  if (second.status !== 200) return;
  const seen = new Set(first.body.products.map((product) => product.id));
  assert.equal(second.body.products.some((product) => seen.has(product.id)), false);
  assert.ok(second.body.products.length > 0);

  const lastPage = first.body.pages;
  const last = listingFromSearchParams(new URLSearchParams({ scope: "category", slug, city: "lucknow", page: String(lastPage), limit: "24" }), lucknow.id);
  const after = listingFromSearchParams(new URLSearchParams({ scope: "category", slug, city: "lucknow", page: String(lastPage + 1), limit: "24" }), lucknow.id);
  assert.equal(last.status, 200);
  assert.equal(after.status, 200);
  if (last.status !== 200 || after.status !== 200) return;
  assert.ok(last.body.products.length > 0);
  assert.equal(after.body.products.length, 0);
  const finished = mergeListingPage(last.body.products, after.body.products, after.body);
  assert.equal(finished.done, true);

  const capped = listingFromSearchParams(new URLSearchParams({ scope: "category", slug, city: "lucknow", limit: "1000" }), lucknow.id);
  assert.equal(capped.status, 200);
  if (capped.status !== 200) return;
  assert.equal(capped.body.limit, MAX_LISTING_LIMIT);
  assert.ok(capped.body.products.length <= MAX_LISTING_LIMIT);

  const prices = shelf.items.map((row) => row.pricePaise).sort((a, b) => a - b);
  const mid = prices[Math.floor(prices.length / 2)];
  const priced = listingFromSearchParams(new URLSearchParams({
    scope: "category",
    slug,
    city: "lucknow",
    max: String(mid / 100),
    limit: "24",
  }), lucknow.id);
  assert.equal(priced.status, 200);
  if (priced.status !== 200) return;
  const expectedMax = shelf.items.filter((row) => row.pricePaise <= mid).length;
  assert.equal(priced.body.total, expectedMax);
  assert.ok(priced.body.total < total);
  assert.ok(priced.body.products.every((product) => product.pricePaise <= mid));

  const ascending = listingFromSearchParams(new URLSearchParams({ scope: "category", slug, city: "lucknow", sort: "price_asc", limit: "24" }), lucknow.id);
  assert.equal(ascending.status, 200);
  if (ascending.status !== 200) return;
  const ascendingPrices = ascending.body.products.map((product) => product.pricePaise);
  assert.deepEqual(ascendingPrices, [...ascendingPrices].sort((a, b) => a - b));

  const brands = new Map<string, number>();
  for (const row of shelf.items) {
    for (const brand of new Set(row.facets.brand || [])) brands.set(brand, (brands.get(brand) || 0) + 1);
  }
  const narrow = [...brands.entries()].find(([, count]) => count > 0 && count < shelf.items.length);
  assert.ok(narrow, "expected a brand facet that does not match every product");
  if (!narrow) return;
  const [brand, brandCount] = narrow;
  const branded = listingFromSearchParams(new URLSearchParams({ scope: "category", slug, city: "lucknow", brand, limit: "24", page: "1" }), lucknow.id);
  assert.equal(branded.status, 200);
  if (branded.status !== 200) return;
  assert.equal(branded.body.total, brandCount);
  const reset = applyListingReset(branded.body.products, branded.body.total);
  const resetIds = new Set(reset.items.map((product) => product.id));
  assert.equal(reset.page, 1);
  assert.equal(reset.items.length, branded.body.products.length);
  for (const product of second.body.products) {
    if (!resetIds.has(product.id)) assert.equal(reset.items.some((row) => row.id === product.id), false);
  }

  const otherCity = listingFromSearchParams(new URLSearchParams({ scope: "category", slug, city: "kanpur", limit: "24" }), lucknow.id);
  assert.equal(otherCity.status, 200);
  if (otherCity.status !== 200) return;
  assert.equal(otherCity.body.total, first.body.total);
  assert.ok(otherCity.body.products.some((product) => product.qty === 0));

  const variantId = first.body.products[0].variantId;
  const withCart = listingFromSearchParams(firstUrl, lucknow.id, { [variantId]: { qty: 3, itemId: 77 } });
  assert.equal(withCart.status, 200);
  if (withCart.status !== 200) return;
  const line = withCart.body.products.find((product) => product.variantId === variantId);
  assert.equal(line?.cartQty, 3);
  assert.equal(line?.itemId, 77);

  const found = loadSearchShelf(lucknow.id, "a");
  assert.ok(found.length > 24);
  const search = listingFromSearchParams(new URLSearchParams({ scope: "search", q: "a", city: "lucknow", page: "2", limit: "10" }), lucknow.id);
  assert.equal(search.status, 200);
  if (search.status !== 200) return;
  assert.equal(search.body.page, 2);
  assert.equal(search.body.limit, 10);
  assert.equal(search.body.products.length, 10);
  assert.equal(search.body.total, found.length);
  const stockedTotal = found.filter((row) => row.qty > 0 || row.listing === "custom").length;
  const stocked = listingFromSearchParams(new URLSearchParams({ scope: "search", q: "a", city: "lucknow", stock: "1", limit: "10" }), lucknow.id);
  assert.equal(stocked.status, 200);
  if (stocked.status !== 200) return;
  assert.equal(stocked.body.total, stockedTotal);

  const child = sqlite.prepare(
    "SELECT child.slug as child, parent.slug as parent FROM categories child JOIN categories parent ON parent.id = child.parent_id WHERE child.enabled = 1 AND parent.enabled = 1 LIMIT 1",
  ).get() as { child: string; parent: string } | undefined;
  assert.ok(child);
  if (!child) return;
  const parentShelf = loadCategoryShelf(lucknow.id, child.parent);
  const childShelf = loadCategoryShelf(lucknow.id, child.child);
  assert.ok(parentShelf && childShelf);
  if (!parentShelf || !childShelf) return;
  const parentIds = new Set(parentShelf.items.map((row) => row.id));
  assert.ok(childShelf.items.every((row) => parentIds.has(row.id)));
  assert.ok(childShelf.items.length <= parentShelf.items.length);
  const childApi = listingFromSearchParams(new URLSearchParams({ scope: "category", slug: child.child, city: "lucknow", limit: "5" }), lucknow.id);
  assert.equal(childApi.status, 200);
  if (childApi.status !== 200) return;
  assert.equal(childApi.body.total, childShelf.items.length);

  assert.equal(listingFromSearchParams(new URLSearchParams({ scope: "category", slug: "missing-slug", city: "lucknow" }), lucknow.id).status, 404);
  assert.equal(listingFromSearchParams(new URLSearchParams({ scope: "nope", city: "lucknow" }), lucknow.id).status, 400);
  const unknown = listingFromSearchParams(new URLSearchParams({ scope: "search", q: "a", city: "atlantis" }), lucknow.id);
  assert.equal(unknown.status, 404);
  if (unknown.status === 404) assert.equal(unknown.body.error, "city");

  const { handleV1 } = await import("../src/lib/v1/router");
  const v1Search = await handleV1(new Request("http://127.0.0.1/api/v1/search?city=lucknow&q=a&page=2&limit=10"), ["search"]);
  const v1SearchBody = await v1Search.json() as { ok: boolean; data: { page: number; limit: number; products: { id: number }[] } };
  assert.equal(v1SearchBody.ok, true);
  assert.equal(v1SearchBody.data.page, 2);
  assert.equal(v1SearchBody.data.limit, 10);
  assert.equal(v1SearchBody.data.products.length, 10);
  const v1Catalog = await handleV1(new Request("http://127.0.0.1/api/v1/catalog?city=lucknow&limit=2&offset=2"), ["catalog"]);
  const v1CatalogBody = await v1Catalog.json() as { ok: boolean; data: { products: { id: number }[]; total: number } };
  assert.equal(v1CatalogBody.ok, true);
  assert.equal(v1CatalogBody.data.products.length, 2);
  assert.ok(v1CatalogBody.data.total > 2);
});
