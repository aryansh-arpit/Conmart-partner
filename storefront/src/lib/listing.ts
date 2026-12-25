import type { FacetDef } from "./facet-config";
import { consistentComparePaise } from "./mrp-display";

export const PAGE_SIZE = 24;

export const SORTS = ["relevance", "price_asc", "price_desc", "newest", "discount"] as const;
export type SortKey = (typeof SORTS)[number];

export type ListingItem = {
  id: number;
  slug: string;
  name: string;
  brand: string;
  pricePaise: number;
  comparePaise: number | null;
  image: string | null;
  qty: number;
  variantId: number;
  listing: string;
  featured: boolean;
  categoryId: number;
  facets: Record<string, string[]>;
  groupId?: number | null;
  optionCount?: number;
  groupName?: string | null;
  shadePicker?: string;
  shadeRequired?: boolean;
  searchRank?: number;
};

export type ListingQuery = {
  facets: Record<string, string[]>;
  minPaise: number | null;
  maxPaise: number | null;
  inStock: boolean;
  sort: SortKey;
  page: number;
  q: string;
};

const RESERVED = new Set(["page", "sort", "min", "max", "stock", "q"]);

export function emptyQuery(): ListingQuery {
  return { facets: {}, minPaise: null, maxPaise: null, inStock: false, sort: "relevance", page: 1, q: "" };
}

function asList(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map((item) => item.trim()).filter(Boolean);
}

export function parseListingQuery(params: Record<string, string | string[] | undefined>): ListingQuery {
  const query = emptyQuery();
  const sort = Array.isArray(params.sort) ? params.sort[0] : params.sort;
  if (sort && (SORTS as readonly string[]).includes(sort)) query.sort = sort as SortKey;
  const page = Number(Array.isArray(params.page) ? params.page[0] : params.page || 1);
  query.page = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  query.inStock = (Array.isArray(params.stock) ? params.stock[0] : params.stock) === "1";
  const min = rupeesParam(params.min);
  const max = rupeesParam(params.max);
  query.minPaise = min;
  query.maxPaise = max;
  const q = Array.isArray(params.q) ? params.q[0] : params.q;
  query.q = (q || "").trim().slice(0, 80);
  for (const [key, value] of Object.entries(params)) {
    if (RESERVED.has(key)) continue;
    const list = asList(value);
    if (list.length) query.facets[key] = list;
  }
  return query;
}

function rupeesParam(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.trim()) return null;
  const amount = Number(raw.replace(/[₹,\s]/g, ""));
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 100);
}

export function matchesListing(item: ListingItem, query: ListingQuery, ignoreKey?: string): boolean {
  if (query.inStock && item.qty <= 0 && item.listing !== "custom") return false;
  if (query.minPaise != null && item.pricePaise < query.minPaise) return false;
  if (query.maxPaise != null && item.pricePaise > query.maxPaise) return false;
  for (const [key, values] of Object.entries(query.facets)) {
    if (!values.length || key === ignoreKey) continue;
    const have = new Set(item.facets[key] || []);
    if (!values.some((value) => have.has(value))) return false;
  }
  return true;
}

export function facetCounts(items: ListingItem[], query: ListingQuery, keys: string[]): Record<string, { value: string; count: number }[]> {
  const out: Record<string, { value: string; count: number }[]> = {};
  for (const key of keys) {
    const pool = items.filter((item) => matchesListing(item, query, key));
    const map = new Map<string, number>();
    for (const item of pool) {
      const seen = new Set<string>();
      for (const value of item.facets[key] || []) {
        if (seen.has(value)) continue;
        seen.add(value);
        map.set(value, (map.get(value) || 0) + 1);
      }
    }
    out[key] = [...map.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  }
  return out;
}

const ONE_PER_PRODUCT = new Set(["pack", "bag_kg", "size", "length_m", "thickness_mm", "diameter_mm", "sqmm"]);

function compact(value: string): string {
  return value.replace(/\s+/g, "").trim().toLowerCase();
}

function mentions(haystack: string, value: string): boolean {
  const needle = compact(value);
  const text = compact(haystack);
  if (!needle || !text) return false;
  let from = 0;
  while (from <= text.length - needle.length) {
    const index = text.indexOf(needle, from);
    if (index < 0) return false;
    const before = index === 0 ? "" : text[index - 1];
    const after = text[index + needle.length] || "";
    if ((!before || !/[0-9.]/.test(before)) && (!after || !/[0-9.]/.test(after))) return true;
    from = index + 1;
  }
  return false;
}

export function listedFacetValues(facets: Record<string, string[]>, hints: { size?: string; name?: string } = {}): Record<string, string[]> {
  const sizeHint = (hints.size || "").replace(/\s+/g, " ").trim();
  const nameHint = hints.name || "";
  const out: Record<string, string[]> = {};
  for (const [key, raw] of Object.entries(facets)) {
    const values = [...new Set(raw.map((value) => value.trim()).filter(Boolean))];
    if (!values.length) continue;
    if (!ONE_PER_PRODUCT.has(key) || values.length === 1) {
      out[key] = values;
      continue;
    }
    const bySize = sizeHint ? values.find((value) => compact(value) === compact(sizeHint) || mentions(sizeHint, value)) : undefined;
    const byName = values
      .slice()
      .sort((a, b) => b.length - a.length || a.localeCompare(b))
      .find((value) => mentions(nameHint, value));
    out[key] = [bySize || byName || values.slice().sort((a, b) => a.localeCompare(b))[0]];
  }
  return out;
}

export function isListedInCity(item: { qty: number; listing: string }): boolean {
  void item;
  return true;
}

export function countByCategory(items: { id: number; categoryId: number }[]): Map<number, number> {
  const groups = new Map<number, Set<number>>();
  for (const item of items) {
    const ids = groups.get(item.categoryId) || new Set<number>();
    ids.add(item.id);
    groups.set(item.categoryId, ids);
  }
  return new Map([...groups].map(([categoryId, ids]) => [categoryId, ids.size]));
}

export function visibleFacetDefs(defs: FacetDef[], counts: Record<string, { value: string; count: number }[]>): FacetDef[] {
  return defs.filter((def) => {
    if (!def.kind || def.kind === "range" || def.kind === "stock") return true;
    return (counts[def.key] || []).some((row) => row.count > 0);
  });
}

function discountRatio(item: ListingItem): number {
  const compare = consistentComparePaise(item.pricePaise, item.comparePaise);
  if (!compare || compare <= item.pricePaise) return 0;
  return (compare - item.pricePaise) / compare;
}

export function sortListing(items: ListingItem[], sort: SortKey): ListingItem[] {
  const copy = [...items];
  copy.sort((a, b) => {
    if (sort === "price_asc") return a.pricePaise - b.pricePaise || a.name.localeCompare(b.name);
    if (sort === "price_desc") return b.pricePaise - a.pricePaise || a.name.localeCompare(b.name);
    if (sort === "newest") return b.id - a.id;
    if (sort === "discount") return discountRatio(b) - discountRatio(a) || a.pricePaise - b.pricePaise;
    const stock = Number(b.qty > 0 || b.listing === "custom") - Number(a.qty > 0 || a.listing === "custom");
    if (stock) return stock;
    const rank = (b.searchRank || 0) - (a.searchRank || 0);
    if (rank) return rank;
    return Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name);
  });
  return copy;
}

export function paginate<T>(items: T[], page: number, size = PAGE_SIZE): { page: number; pages: number; slice: T[] } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(1, page), pages);
  const start = (current - 1) * size;
  return { page: current, pages, slice: items.slice(start, start + size) };
}

export function listingHref(path: string, query: ListingQuery, patch?: Partial<ListingQuery> & { facets?: Record<string, string[]> }): string {
  const next: ListingQuery = {
    facets: patch?.facets || query.facets,
    minPaise: patch && "minPaise" in patch ? patch.minPaise ?? null : query.minPaise,
    maxPaise: patch && "maxPaise" in patch ? patch.maxPaise ?? null : query.maxPaise,
    inStock: patch && "inStock" in patch ? Boolean(patch.inStock) : query.inStock,
    sort: patch?.sort || query.sort,
    page: patch?.page || 1,
    q: patch && "q" in patch ? String(patch.q || "").trim() : query.q,
  };
  const params = new URLSearchParams();
  const pathHasQ = path.includes("?") && new URLSearchParams(path.slice(path.indexOf("?") + 1)).has("q");
  if (next.q && !pathHasQ) params.set("q", next.q);
  if (next.sort !== "relevance") params.set("sort", next.sort);
  if (next.page > 1) params.set("page", String(next.page));
  if (next.inStock) params.set("stock", "1");
  if (next.minPaise != null) params.set("min", String(next.minPaise / 100));
  if (next.maxPaise != null) params.set("max", String(next.maxPaise / 100));
  for (const [key, values] of Object.entries(next.facets)) {
    for (const value of values) params.append(key, value);
  }
  const text = params.toString();
  if (!text) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${text}`;
}

export function toggleFacetHref(path: string, query: ListingQuery, key: string, value: string): string {
  const current = query.facets[key] || [];
  const nextValues = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  const facets = { ...query.facets };
  if (nextValues.length) facets[key] = nextValues;
  else delete facets[key];
  return listingHref(path, query, { facets, page: 1 });
}
