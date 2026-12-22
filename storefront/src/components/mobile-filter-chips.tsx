"use client";

import Link from "next/link";
import { ChipScroller } from "@/components/chip-scroller";
import { useLang } from "@/components/language";
import { listingHref, toggleFacetHref, type ListingQuery, type SortKey } from "@/lib/listing";
import type { MessageKey } from "@/lib/i18n";

const SORTS: { key: SortKey; label: MessageKey }[] = [
  { key: "relevance", label: "sort_relevance" },
  { key: "price_asc", label: "sort_price_low" },
  { key: "price_desc", label: "sort_price_high" },
  { key: "newest", label: "sort_newest" },
  { key: "discount", label: "sort_discount" },
];

export function MobileFilterChips({
  path,
  query,
  counts,
}: {
  path: string;
  query: ListingQuery;
  counts: Record<string, { value: string; count: number }[]>;
}) {
  const { t } = useLang();
  const brands = (counts.brand || []).slice(0, 6);
  const visual = [...(counts.finish || []), ...(counts.colour || []), ...(counts.color || []), ...(counts.size || [])].slice(0, 6);
  const visualKey = counts.finish?.length ? "finish" : counts.colour?.length ? "colour" : counts.color?.length ? "color" : "size";
  return (
    <div className="md:hidden" data-mobile-filters>
      <ChipScroller>
        <a href="#catalog-filters" className="shrink-0 rounded-full border border-navy bg-white px-3 py-2 text-sm font-semibold text-navy">
          {t("nav_filter")}
        </a>
        <details className="relative shrink-0">
          <summary className="cursor-pointer list-none rounded-full border border-line bg-white px-3 py-2 text-sm font-semibold text-navy">{t("sort")}</summary>
          <div className="absolute z-20 mt-1 min-w-[180px] rounded-xl border border-line bg-white p-2 shadow-lg">
            {SORTS.map((sort) => (
              <Link key={sort.key} href={listingHref(path, query, { sort: sort.key, page: 1 })} className={`block rounded-lg px-2 py-2 text-sm ${query.sort === sort.key ? "bg-navy text-white" : ""}`}>
                {t(sort.label)}
              </Link>
            ))}
          </div>
        </details>
        {brands.map((row) => {
          const active = (query.facets.brand || []).includes(row.value);
          return (
            <Link key={`brand-${row.value}`} href={toggleFacetHref(path, query, "brand", row.value)} className={`shrink-0 rounded-full border px-3 py-2 text-sm font-semibold ${active ? "border-navy bg-navy text-white" : "border-line bg-white text-navy"}`}>
              {row.value}
            </Link>
          );
        })}
        {visual.map((row) => {
          const active = (query.facets[visualKey] || []).includes(row.value);
          return (
            <Link key={`${visualKey}-${row.value}`} href={toggleFacetHref(path, query, visualKey, row.value)} className={`shrink-0 rounded-full border px-3 py-2 text-sm font-semibold ${active ? "border-navy bg-navy text-white" : "border-line bg-white text-navy"}`}>
              {row.value}
            </Link>
          );
        })}
      </ChipScroller>
    </div>
  );
}
