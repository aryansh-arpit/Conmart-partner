import type { Metadata } from "next";
import { CatalogBrowser } from "@/components/catalog-browser";
import { SearchSignals } from "@/components/commerce-events";
import { loadSearchShelf } from "@/lib/catalog-shelf";
import type { FacetDef } from "@/lib/facet-config";
import { parseListingQuery } from "@/lib/listing";
import { t } from "@/lib/i18n";
import { suggestCatalog } from "@/lib/search-suggest";
import { shopContext } from "@/lib/shop-context";

export const metadata: Metadata = { title: "Search", robots: "noindex,follow" };

function searchFacets(lang: Parameters<typeof t>[0]): FacetDef[] {
  return [
    { key: "brand", label: t(lang, "brand"), kind: "multi" },
    { key: "type", label: t(lang, "type"), kind: "multi" },
    { key: "price", label: t(lang, "price"), kind: "range" },
    { key: "in_stock", label: t(lang, "availability"), kind: "stock" },
  ];
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const raw = params.q;
  const queryText = (Array.isArray(raw) ? raw[0] : raw || "").trim();
  const shop = await shopContext();
  const citySlug = shop.pin?.status === "ok" ? shop.pin.citySlug : "lucknow";
  const items = queryText ? loadSearchShelf(shop.cityId, queryText) : [];
  const searchCategories = queryText ? suggestCatalog(queryText, citySlug, { limit: 1 }).categories : [];
  return (
    <div className="min-w-0 space-y-4" data-search-page>
      <SearchSignals query={queryText} />
      <form action="/search" className="flex gap-2 max-md:hidden">
        <input name="q" defaultValue={queryText} placeholder={t(shop.lang, "search_placeholder")} className="h-11 flex-1 rounded-xl border border-line bg-white px-3 text-base" />
        <button className="h-11 rounded-xl bg-navy px-4 text-sm font-semibold text-white">{t(shop.lang, "search_button")}</button>
      </form>
      {queryText ? (
        <CatalogBrowser
          path={`/search?q=${encodeURIComponent(queryText)}`}
          title={t(shop.lang, "nav_search")}
          chips={[]}
          searchCategories={searchCategories}
          items={items}
          defs={searchFacets(shop.lang)}
          query={parseListingQuery(params)}
          cart={Object.fromEntries(shop.lines.map((line) => [line.variantId, { qty: line.qty, itemId: line.itemId }]))}
          citySlug={citySlug}
          feed={{ scope: "search", q: queryText }}
        />
      ) : (
        <p className="text-steel">{t(shop.lang, "search_placeholder")}</p>
      )}
    </div>
  );
}
