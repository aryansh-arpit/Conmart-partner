import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

function source(rel: string) {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

test("mobile search results use a compact horizontal Categories chip row", () => {
  const chips = source("src/components/search-category-chips.tsx");
  const live = source("src/components/live-search.tsx");
  const catalog = source("src/components/catalog-browser.tsx");
  const category = source("src/components/category-live-search.tsx");
  const searchPage = source("src/app/(shop)/search/page.tsx");
  const css = source("src/app/globals.css");

  assert.match(chips, /data-search-category-chips="1"/);
  assert.match(chips, /overflow-x-auto/);
  assert.match(chips, /whitespace-nowrap/);
  assert.match(chips, /scrollbar-width:none/);
  assert.match(chips, /h-\[34px\]/);
  assert.match(chips, /aria-label="Categories"/);

  assert.match(live, /SearchCategoryChips/);
  assert.match(live, /data-mobile-search-cards="1"/);
  assert.match(catalog, /data-search-page-categories/);
  assert.match(catalog, /SearchCategoryChips/);
  assert.match(category, /data-category-search-chips/);
  assert.match(searchPage, /suggestCatalog/);
  assert.match(searchPage, /searchCategories/);

  assert.match(css, /\[data-search-category-chips\]/);
  assert.match(css, /scrollbar-width: none/);
  assert.match(css, /height: 36px/);
});

test("mobile search product cards stay compact without changing desktop cards", () => {
  const card = source("src/components/product-card.tsx");
  const css = source("src/app/globals.css");
  const home = source("src/components/home-shelf.tsx");
  const results = source("src/components/category-live-results.tsx");

  assert.match(card, /aspect-square w-full object-contain/);
  assert.match(card, /data-product-photo="1"/);
  assert.match(card, /data-product-title="1"/);
  assert.match(home, /cm-product-grid/);
  assert.doesNotMatch(home, /data-mobile-search-cards/);
  assert.match(results, /data-category-search-results=\{q \? "1" : undefined\}/);

  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /height: 110px/);
  assert.match(css, /\[data-mobile-search-cards="1"\] \[data-product-photo\] img/);
  assert.match(css, /\[data-search-page\] \[data-product-photo\] img/);
  assert.match(css, /\[data-category-search-results="1"\] \[data-product-photo\] img/);
  assert.match(css, /@media \(min-width: 768px\)/);
});

test("instant search wiring stays in place for overlay, index, suggest, and chat", () => {
  const live = source("src/components/live-search.tsx");
  assert.match(live, /listingCardsFromIndex/);
  assert.match(live, /suggestFromClientIndex/);
  assert.match(live, /\/api\/search\/suggest/);
  assert.match(source("src/lib/search-index-client.ts"), /\/api\/v1\/search\/index/);
  assert.match(source("src/lib/v1/router.ts"), /search\/index|\"index\"/);
  assert.equal(fs.existsSync(path.join(process.cwd(), "src/app/api/chat/route.ts")), true);
});
