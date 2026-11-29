import Link from "next/link";
import Image from "next/image";
import { addToCartForm } from "@/lib/actions/store";
import type { FacetDef } from "@/lib/facet-config";
import {
  facetCounts,
  listingHref,
  PAGE_SIZE,
  paginate,
  sortListing,
  toggleFacetHref,
  visibleFacetDefs,
  type ListingItem,
  type ListingQuery,
  type SortKey,
} from "@/lib/listing";
import { formatInr } from "@/lib/money";

const SORT_LABELS: { key: SortKey; label: string }[] = [
  { key: "relevance", label: "Relevance" },
  { key: "price_asc", label: "Price: low to high" },
  { key: "price_desc", label: "Price: high to low" },
  { key: "newest", label: "Newest" },
  { key: "discount", label: "Discount" },
];

export function CatalogBrowser({
  path,
  title,
  description,
  chips,
  items,
  defs,
  query,
}: {
  path: string;
  title: string;
  description?: string;
  chips: { href: string; label: string; count: number; active: boolean }[];
  items: ListingItem[];
  defs: FacetDef[];
  query: ListingQuery;
}) {
  const matched = items.filter((item) => {
    if (query.inStock && item.qty <= 0 && item.listing !== "custom") return false;
    if (query.minPaise != null && item.pricePaise < query.minPaise) return false;
    if (query.maxPaise != null && item.pricePaise > query.maxPaise) return false;
    return Object.entries(query.facets).every(([key, values]) => {
      if (!values.length) return true;
      const have = new Set(item.facets[key] || []);
      return values.some((value) => have.has(value));
    });
  });
  const counts = facetCounts(items, query, defs.filter((def) => def.kind === "multi").map((def) => def.key));
  const visible = visibleFacetDefs(defs, counts);
  const ordered = sortListing(matched, query.sort);
  const page = paginate(ordered, query.page, PAGE_SIZE);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="display text-4xl text-navy">{title}</h1>
        {description ? <p className="mt-1 text-sm text-steel">{description}</p> : null}
        <p className="mt-1 text-xs text-steel">{matched.length} products</p>
      </div>
      {chips.length ? (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {chips.map((chip) => (
            <Link key={chip.href} href={chip.href} className={`shrink-0 rounded-full border px-3 py-2 text-sm font-semibold ${chip.active ? "border-navy bg-navy text-white" : "border-line bg-white text-navy"}`}>
              {chip.label}
              <span className="ml-1 text-xs opacity-70">{chip.count}</span>
            </Link>
          ))}
        </div>
      ) : null}
      <div className="md:grid md:grid-cols-[220px_1fr] md:gap-5">
        <FilterPanel path={path} query={query} defs={visible} counts={counts} className="hidden md:block" />
        <div className="space-y-3">
          <details className="rounded-2xl border border-line bg-white md:hidden">
            <summary className="cursor-pointer px-3 py-3 text-sm font-semibold">Filters and sort</summary>
            <div className="border-t border-line p-3">
              <FilterPanel path={path} query={query} defs={visible} counts={counts} />
            </div>
          </details>
          <div className="hidden flex-wrap gap-2 md:flex">
            {SORT_LABELS.map((sort) => (
              <Link key={sort.key} href={listingHref(path, query, { sort: sort.key, page: 1 })} className={`rounded-full px-3 py-1 text-xs font-semibold ${query.sort === sort.key ? "bg-navy text-white" : "bg-white text-navy"}`}>
                {sort.label}
              </Link>
            ))}
          </div>
          {page.slice.length ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              {page.slice.map((product, index) => (
                <CatalogCard key={product.id} product={product} priority={index < 2 && page.page === 1} />
              ))}
            </div>
          ) : (
            <p className="text-steel">Nothing matches these filters.</p>
          )}
          {page.pages > 1 ? (
            <nav className="flex flex-wrap gap-2" aria-label="Pagination">
              {Array.from({ length: page.pages }, (_, index) => index + 1).slice(0, 12).map((number) => (
                <Link key={number} href={listingHref(path, query, { page: number })} className={`grid h-11 w-11 place-items-center rounded-xl border text-sm font-semibold ${number === page.page ? "border-navy bg-navy text-white" : "border-line bg-white"}`}>
                  {number}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function FilterPanel({
  path,
  query,
  defs,
  counts,
  className,
}: {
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
                In stock
              </Link>
            );
          }
          if (def.kind === "range") {
            return (
              <form key={def.key} action={path} className="space-y-2">
                <HiddenQuery query={query} />
                <p className="text-sm font-semibold">{def.label}</p>
                <div className="flex gap-2">
                  <input name="min" inputMode="numeric" placeholder="Min ₹" defaultValue={query.minPaise != null ? String(query.minPaise / 100) : ""} className="h-11 w-full rounded-lg border border-line px-2 text-base" />
                  <input name="max" inputMode="numeric" placeholder="Max ₹" defaultValue={query.maxPaise != null ? String(query.maxPaise / 100) : ""} className="h-11 w-full rounded-lg border border-line px-2 text-base" />
                </div>
                <button className="h-10 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Apply</button>
              </form>
            );
          }
          const rows = (counts[def.key] || []).slice(0, 24);
          if (!rows.length) return null;
          const selected = new Set(query.facets[def.key] || []);
          return (
            <div key={def.key}>
              <p className="mb-1 text-sm font-semibold">{def.label}</p>
              <ul className="max-h-52 space-y-1 overflow-auto">
                {rows.map((row) => (
                  <li key={row.value}>
                    <Link href={toggleFacetHref(path, query, def.key, row.value)} className="flex items-center justify-between gap-2 text-sm">
                      <span className={selected.has(row.value) ? "font-semibold text-navy" : ""}>{row.value}</span>
                      <span className="text-xs text-steel">{row.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <Link href={path} className="inline-block text-sm font-semibold text-navy">Clear filters</Link>
        <div className="flex flex-col gap-1 md:hidden">
          {SORT_LABELS.map((sort) => (
            <Link key={sort.key} href={listingHref(path, query, { sort: sort.key, page: 1 })} className="text-sm">
              {query.sort === sort.key ? "• " : ""}{sort.label}
            </Link>
          ))}
        </div>
      </div>
    </aside>
  );
}

function HiddenQuery({ query }: { query: ListingQuery }) {
  return (
    <>
      {query.sort !== "relevance" ? <input type="hidden" name="sort" value={query.sort} /> : null}
      {query.inStock ? <input type="hidden" name="stock" value="1" /> : null}
      {Object.entries(query.facets).flatMap(([key, values]) => values.map((value) => <input key={`${key}:${value}`} type="hidden" name={key} value={value} />))}
    </>
  );
}

function CatalogCard({ product, priority }: { product: ListingItem; priority: boolean }) {
  const custom = product.listing === "custom";
  const discount = product.comparePaise && product.comparePaise > product.pricePaise ? Math.round((1 - product.pricePaise / product.comparePaise) * 100) : 0;
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white">
      <Link href={`/p/${product.slug}`} className="block bg-paper">
        {product.image ? (
          <Image src={product.image} alt={product.name} width={480} height={480} sizes="(max-width: 768px) 50vw, 33vw" priority={priority} className="aspect-square w-full object-cover" />
        ) : (
          <div className="grid aspect-square place-items-center text-3xl text-navy/30 display">C</div>
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <Link href={`/p/${product.slug}`} className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{product.name}</Link>
        <p className="text-base font-semibold">{custom ? `From ${formatInr(product.pricePaise)}` : formatInr(product.pricePaise)}</p>
        {discount > 0 && product.comparePaise ? <p className="-mt-1 text-xs text-steel line-through">{formatInr(product.comparePaise)} · {discount}% off</p> : null}
        <p className={`text-xs ${custom || product.qty > 0 ? "text-ok" : "text-bad"}`}>{custom ? "Made to order" : product.qty > 0 ? "In stock" : "Out of stock"}</p>
        {!custom && product.qty > 0 ? (
          <form action={addToCartForm} className="mt-auto">
            <input type="hidden" name="variantId" value={product.variantId} />
            <button className="h-11 w-full rounded-xl bg-navy text-sm font-semibold text-white">Add to cart</button>
          </form>
        ) : null}
      </div>
    </article>
  );
}
