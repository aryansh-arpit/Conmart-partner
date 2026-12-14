import type { Metadata } from "next";
import { CatalogBrowser } from "@/components/catalog-browser";
import type { FacetDef } from "@/lib/facet-config";
import { parseListingQuery } from "@/lib/listing";
import { t } from "@/lib/i18n";
import { loadListing } from "@/lib/read";
import { shopContext } from "@/lib/shop-context";

export const metadata: Metadata = { title: "Search", robots: { index: false } };

const SEARCH_FACETS: FacetDef[] = [
  { key: "brand", label: "Brand", kind: "multi" },
  { key: "type", label: "Type", kind: "multi" },
  { key: "price", label: "Price", kind: "range" },
  { key: "in_stock", label: "Availability", kind: "stock" },
];

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const raw = params.q;
  const queryText = (Array.isArray(raw) ? raw[0] : raw || "").trim();
  const shop = await shopContext();
  const items = queryText ? loadListing({ cityId: shop.cityId, query: queryText }) : [];
  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-4 px-4 py-4 md:px-8 md:py-6">
      <form action="/search" className="flex gap-2">
        <input name="q" defaultValue={queryText} placeholder={t(shop.lang, "search_placeholder")} className="h-11 flex-1 rounded-xl border border-line bg-white px-3 text-base" />
        <button className="h-11 rounded-xl bg-navy px-4 text-sm font-semibold text-white">{t(shop.lang, "search_button")}</button>
      </form>
      {queryText ? (
        <CatalogBrowser
          path={`/search?q=${encodeURIComponent(queryText)}`}
          title={t(shop.lang, "nav_search")}
          chips={[]}
          items={items}
          defs={SEARCH_FACETS}
          query={parseListingQuery(params)}
          cart={Object.fromEntries(shop.lines.map((line) => [line.variantId, { qty: line.qty, itemId: line.itemId }]))}
        />
      ) : (
        <p className="text-steel">{t(shop.lang, "search_placeholder")}</p>
      )}
    </div>
  );
}
