import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

function source(rel: string) {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

test("mobile search pins below 768px and leaves desktop header markup in place", () => {
  const chrome = source("src/components/shop-chrome.tsx");
  const live = source("src/components/live-search.tsx");
  const category = source("src/components/category-live-search.tsx");
  const css = source("src/app/globals.css");
  const searchPage = source("src/app/(shop)/search/page.tsx");
  const catalog = source("src/components/catalog-browser.tsx");

  assert.match(chrome, /MobileSearchProvider/);
  assert.match(chrome, /data-mobile-search=\{mobileMode\}/);
  assert.match(chrome, /cm-header-row/);
  assert.match(chrome, /cm-header-search/);
  assert.match(chrome, /hidden min-w-0 flex-1 md:block"><LiveSearch citySlug=\{city.slug\}/);
  assert.match(chrome, /md:hidden"><LiveSearch compact/);

  assert.match(live, /aria-label=\{searchPage \? "Back" : "Close search"\}/);
  assert.match(live, /aria-label="Clear search"/);
  assert.match(live, /data-mobile-search-results="global"/);
  assert.match(live, /data-mobile-search-cards="1"/);
  assert.match(live, /keepSearchFocus/);
  assert.match(live, /listingCardsFromIndex/);
  assert.match(live, /\/api\/search\/suggest/);

  assert.match(category, /aria-label="Exit category search"/);
  assert.match(category, /aria-label="Clear search"/);
  assert.match(category, /keepSearchFocus/);
  assert.match(category, /conmart:category-q/);
  assert.match(category, /listingCardsFromIndex/);

  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /data-mobile-search="global"/);
  assert.match(css, /data-mobile-search="category"/);
  assert.match(css, /safe-area-inset-top/);
  assert.match(css, /cm-category-search-pin/);

  assert.match(searchPage, /data-search-page/);
  assert.match(searchPage, /max-md:hidden/);
  assert.match(catalog, /data-catalog-heading/);
  assert.match(catalog, /data-category-chips/);
});

test("instant search APIs stay wired for index, suggest, and chat", () => {
  const indexRoute = source("src/lib/v1/router.ts");
  const chat = source("src/app/api/chat/route.ts");
  assert.match(indexRoute, /search\/index|\"index\"/);
  assert.match(source("src/lib/search-index-client.ts"), /\/api\/v1\/search\/index/);
  assert.match(source("src/lib/search-suggest.ts"), /suggestCatalog|querySearchIndex/);
  assert.equal(fs.existsSync(path.join(process.cwd(), "src/app/api/chat/route.ts")), true);
  assert.match(chat, /export async function POST/);
});
