import Link from "next/link";
import { CategoryLiveCount } from "@/components/category-live-count";
import { CategoryLiveResults } from "@/components/category-live-results";
import { CategoryLiveSearch } from "@/components/category-live-search";
import { ChipScroller } from "@/components/chip-scroller";
import { InfiniteProductGrid } from "@/components/infinite-product-grid";
import { MobileFilterChips } from "@/components/mobile-filter-chips";
import { SearchCategoryChips, type SearchCategoryChip } from "@/components/search-category-chips";
import type { FacetDef } from "@/lib/facet-config";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { listingFeedHref, orderedListing, pageWindow, toListingCard } from "@/lib/infinite-scroll";
import {
  facetCounts,
  listingHref,
  PAGE_SIZE,
  toggleFacetHref,
  visibleFacetDefs,
  type ListingItem,
  type ListingQuery,
  type SortKey,
} from "@/lib/listing";
import { shopContext } from "@/lib/shop-context";

const SORT_KEYS: { key: SortKey; label: MessageKey }[] = [
  { key: "relevance", label: "sort_relevance" },
  { key: "price_asc", label: "sort_price_low" },
  { key: "price_desc", label: "sort_price_high" },
  { key: "newest", label: "sort_newest" },
  { key: "discount", label: "sort_discount" },
];

const FACET_LABELS: Record<string, MessageKey> = {
  Brand: "brand",
  Type: "type",
  Price: "price",
  Availability: "availability",
  Grade: "facet_grade",
  "Bag size": "facet_bag",
  Diameter: "facet_diameter",
  "Steel grade": "facet_steel_grade",
  Size: "facet_size",
  Colour: "facet_colour",
  Finish: "facet_finish",
  "Pack size": "facet_pack",
  Thickness: "facet_thickness",
  Model: "facet_model",
  "Size (sq mm)": "facet_sqmm",
  Length: "facet_length",
  Current: "facet_amp",
};

function facetLabel(lang: Lang, label: string) {
  const key = FACET_LABELS[label];
  return key ? t(lang, key) : label;
}

export async function CatalogBrowser({
  path,
  title,
  description,
  chips,
  searchCategories = [],
  items,
  defs,
  query,
  cart = {},
  citySlug,
  feed,
}: {
  path: string;
  title: string;
  description?: string;
  chips: { href: string; label: string; count: number; active: boolean }[];
  searchCategories?: SearchCategoryChip[];
  items: ListingItem[];
  defs: FacetDef[];
  query: ListingQuery;
  cart?: Record<number, { qty: number; itemId: number }>;
  citySlug: string;
  feed: { scope: "category"; slug: string } | { scope: "search"; q: string };
}) {
  const shop = await shopContext();
  const lang = shop.lang;
  const counts = facetCounts(items, query, defs.filter((def) => def.kind === "multi").map((def) => def.key));
  const visible = visibleFacetDefs(defs, counts);
  const ordered = orderedListing(items, query);
  const first = pageWindow(ordered, 1, PAGE_SIZE);
  const cards = first.slice.map((product) => toListingCard(product, cart));
  const feedHref = listingFeedHref({
    scope: feed.scope,
    slug: feed.scope === "category" ? feed.slug : undefined,
    q: feed.scope === "search" ? feed.q : undefined,
    city: citySlug,
    query,
  });
  return (
    <div className="min-w-0 space-y-4" data-catalog-browser={feed.scope}>
      <div className="scroll-mt-32" data-catalog-heading>
        <h1 className="display scroll-mt-32 text-3xl leading-snug text-navy md:text-4xl">{title}</h1>
        {description ? <p className="mt-1 max-w-3xl text-sm leading-5 text-steel">{description}</p> : null}
        {feed.scope === "category" ? <CategoryLiveCount initial={ordered.length} /> : <p className="mt-1 text-xs text-steel">{t(lang, "products_count", { n: ordered.length })}</p>}
      </div>
      {feed.scope === "category" ? (
        <CategoryLiveSearch path={path} query={query} citySlug={citySlug} categorySlug={feed.slug} categoryName={title} />
      ) : null}
      {chips.length ? (
        <div data-category-chips>
          <ChipScroller>
            {chips.map((chip) => (
              <Link key={chip.href} href={chip.href} className={`shrink-0 rounded-full border px-3 py-2 text-sm font-semibold ${chip.active ? "border-navy bg-navy text-white" : "border-line bg-white text-navy"}`}>
                {chip.label}
                <span className="ml-2 text-xs tabular-nums opacity-70">{chip.count}</span>
              </Link>
            ))}
          </ChipScroller>
        </div>
      ) : null}
      {feed.scope === "search" && searchCategories.length ? (
        <div className="md:hidden" data-search-page-categories>
          <SearchCategoryChips categories={searchCategories} />
        </div>
      ) : null}
      <div className="cm-catalog">
        <FilterPanel lang={lang} path={path} query={query} defs={visible} counts={counts} className="hidden md:block" />
        <div className="cm-catalog-main space-y-3">
          <MobileFilterChips path={path} query={query} counts={counts} />
          <details id="catalog-filters" className="rounded-2xl border border-line bg-white md:hidden">
            <summary className="cursor-pointer px-3 py-3 text-sm font-semibold">{t(lang, "filters_sort")}</summary>
            <div className="border-t border-line p-3">
              <FilterPanel lang={lang} path={path} query={query} defs={visible} counts={counts} />
            </div>
          </details>
          <div className="hidden flex-wrap gap-2 md:flex">
            {SORT_KEYS.map((sort) => (
              <Link key={sort.key} href={listingHref(path, query, { sort: sort.key, page: 1 })} className={`rounded-full px-3 py-1 text-xs font-semibold ${query.sort === sort.key ? "bg-navy text-white" : "bg-white text-navy"}`}>
                {t(lang, sort.label)}
              </Link>
            ))}
          </div>
          {feed.scope === "category" ? (
            <CategoryLiveResults slug={feed.slug} citySlug={citySlug} query={query} initialProducts={cards} initialTotal={first.total} />
          ) : cards.length ? (
            <InfiniteProductGrid key={feedHref} initialProducts={cards} total={first.total} feedHref={feedHref} />
          ) : (
            <p className="text-steel">{t(lang, "nothing_filters")}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function FilterPanel({
  lang,
  path,
  query,
  defs,
  counts,
  className,
}: {
  lang: Lang;
  path: string;
  query: ListingQuery;
  defs: FacetDef[];
  counts: Record<string, { value: string; count: number }[]>;
  className?: string;
}) {
  return (
    <aside className={className || "space-y-4"}>
      <div className="space-y-4">
        {defs.map((def) => {
          if (def.kind === "stock") {
            const href = listingHref(path, query, { inStock: !query.inStock, page: 1 });
            return (
              <Link key={def.key} href={href} className="flex items-center gap-2 text-sm font-semibold">
                <span className={`grid h-5 w-5 place-items-center rounded border ${query.inStock ? "border-navy bg-navy text-white" : "border-line"}`}>{query.inStock ? "✓" : ""}</span>
                {t(lang, "in_stock")}
              </Link>
            );
          }
          if (def.kind === "range") {
            return (
              <form key={def.key} action={path} className="space-y-2">
                <HiddenQuery query={query} path={path} />
                <p className="text-sm font-semibold">{facetLabel(lang, def.label)}</p>
                <div className="flex gap-2">
                  <input name="min" inputMode="numeric" placeholder={t(lang, "min_rs")} defaultValue={query.minPaise != null ? String(query.minPaise / 100) : ""} className="h-11 w-full rounded-lg border border-line px-2 text-base" />
                  <input name="max" inputMode="numeric" placeholder={t(lang, "max_rs")} defaultValue={query.maxPaise != null ? String(query.maxPaise / 100) : ""} className="h-11 w-full rounded-lg border border-line px-2 text-base" />
                </div>
                <button className="h-10 rounded-lg bg-navy px-3 text-sm font-semibold text-white">{t(lang, "apply")}</button>
              </form>
            );
          }
          const rows = (counts[def.key] || []).slice(0, 24);
          if (!rows.length) return null;
          const selected = new Set(query.facets[def.key] || []);
          return (
            <div key={def.key}>
              <p className="mb-1 text-sm font-semibold">{facetLabel(lang, def.label)}</p>
              <ul className="max-h-52 space-y-1 overflow-auto">
                {rows.map((row) => (
                  <li key={row.value}>
                    <Link href={toggleFacetHref(path, query, def.key, row.value)} className="flex items-baseline justify-between gap-4 py-0.5 text-sm">
                      <span className={`min-w-0 ${selected.has(row.value) ? "font-semibold text-navy" : ""}`}>{row.value}</span>
                      <span className="shrink-0 pl-3 text-xs tabular-nums text-steel">{row.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <Link href={listingHref(path, query, { facets: {}, minPaise: null, maxPaise: null, inStock: false, page: 1 })} className="inline-block text-sm font-semibold text-navy">{t(lang, "clear_filters")}</Link>
        <div className="flex flex-col gap-1 md:hidden">
          {SORT_KEYS.map((sort) => (
            <Link key={sort.key} href={listingHref(path, query, { sort: sort.key, page: 1 })} className="text-sm">
              {query.sort === sort.key ? "• " : ""}{t(lang, sort.label)}
            </Link>
          ))}
        </div>
      </div>
    </aside>
  );
}

function HiddenQuery({ query, path }: { query: ListingQuery; path: string }) {
  return (
    <>
      {query.q && !path.includes("q=") ? <input type="hidden" name="q" value={query.q} /> : null}
      {query.sort !== "relevance" ? <input type="hidden" name="sort" value={query.sort} /> : null}
      {query.inStock ? <input type="hidden" name="stock" value="1" /> : null}
      {Object.entries(query.facets).flatMap(([key, values]) => values.map((value) => <input key={`${key}:${value}`} type="hidden" name={key} value={value} />))}
    </>
  );
}
