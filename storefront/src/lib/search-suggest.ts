import { sql, type SQL } from "drizzle-orm";
import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";
import { getSearchIndexPayload } from "./search-index";
import { querySearchIndex } from "./search-index-query";
import { listCustomSynonymGroups } from "./search-synonym-store";
import { consistentComparePaise } from "./mrp-display";
import {
  allowsPrefixMatch,
  expandSearchTerms as expandBuiltinSearchTerms,
  needsBoundary,
  planSearchQuery,
  prefixLikePatterns,
  productMatchesPlan,
  rankSearchHit,
  termHits as synonymTermHits,
  type SearchPlan,
  type SearchTermPlan,
} from "./search-synonyms";

export type SuggestCategory = { id: number; slug: string; name: string };
export type SuggestProduct = {
  id: number;
  slug: string;
  title: string;
  brand: string;
  image: string | null;
  pricePaise: number;
  comparePaise: number | null;
  categoryName: string;
  inStock?: boolean;
  qty?: number;
  sellable?: number;
  reserved?: number;
  variantId?: number;
  shadeRequired?: boolean;
  optionCount?: number;
  listing?: string;
};

export type SearchPlanWithCustom = SearchPlan;

export function currentSearchPlan(raw: string): SearchPlan {
  return planSearchQuery(raw, listCustomSynonymGroups());
}

export function expandSearchTerms(raw: string): string[] {
  try {
    return currentSearchPlan(raw).terms.map((term) => term.text);
  } catch {
    return expandBuiltinSearchTerms(raw);
  }
}

export function planSearchTerms(raw: string): SearchTermPlan[] {
  try {
    return currentSearchPlan(raw).terms;
  } catch {
    return planSearchQuery(raw).terms;
  }
}

export function termHits(haystack: string, term: string, boundary: boolean): boolean {
  return synonymTermHits(haystack, term, boundary);
}

function boundaryPatterns(term: string): string[] {
  return [
    term,
    `${term} %`,
    `% ${term}`,
    `% ${term} %`,
    `% ${term},%`,
    `% ${term}-%`,
    `% ${term}/%`,
    `% ${term}.%`,
    `${term}-%`,
    `${term},%`,
    `${term}/%`,
  ];
}

function matchPatterns(term: SearchTermPlan): string[] {
  const patterns = term.boundary ? boundaryPatterns(term.text) : [`%${term.text}%`];
  if (allowsPrefixMatch(term.text)) patterns.push(...prefixLikePatterns(term.text));
  return [...new Set(patterns)];
}

const SEARCH_COLUMNS = ["p.name", "p.sku", "p.brand", "p.summary", "p.search_text"] as const;

function likeAny(columns: string[], patterns: string[]): SQL {
  const parts: SQL[] = [];
  for (const column of columns) {
    for (const pattern of patterns) {
      parts.push(sql`${sql.raw(column)} LIKE ${pattern} COLLATE NOCASE`);
    }
  }
  return sql`(${sql.join(parts, sql` OR `)})`;
}

/** OR of name, brand, summary, product/variant SKU, category, and search text. Null when the query is empty. */
export function productSearchSql(raw: string): SQL | null {
  const terms = planSearchTerms(raw);
  if (!terms.length) return null;
  const parts: SQL[] = [];
  for (const term of terms) {
    const patterns = matchPatterns(term);
    parts.push(likeAny([...SEARCH_COLUMNS], patterns));
    parts.push(sql`EXISTS (
      SELECT 1 FROM variants vsku
      WHERE vsku.product_id = p.id AND vsku.enabled = 1
        AND (${sql.join(patterns.map((pattern) => sql`vsku.sku LIKE ${pattern} COLLATE NOCASE`), sql` OR `)})
    )`);
    parts.push(sql`EXISTS (
      SELECT 1 FROM product_categories pcs
      JOIN categories cs ON cs.id = pcs.category_id AND cs.enabled = 1
      WHERE pcs.product_id = p.id
        AND (${sql.join(patterns.flatMap((pattern) => [sql`cs.name LIKE ${pattern} COLLATE NOCASE`, sql`cs.slug LIKE ${pattern} COLLATE NOCASE`]), sql` OR `)})
    )`);
  }
  return sql`(${sql.join(parts, sql` OR `)})`;
}

export function haystackForProduct(row: {
  title?: string;
  name?: string;
  brand?: string;
  sku?: string;
  summary?: string | null;
  searchText?: string | null;
  categoryName?: string | null;
  variantSkus?: string | null;
  categoryNames?: string | null;
}): string {
  return `${row.title || row.name || ""} ${row.brand || ""} ${row.sku || ""} ${row.summary || ""} ${row.searchText || ""} ${row.categoryName || ""} ${row.variantSkus || ""} ${row.categoryNames || ""}`;
}

export function rankProductHaystack(haystack: string, raw: string): number {
  return rankSearchHit(haystack, currentSearchPlan(raw));
}

export type SuggestPage = { limit?: number; offset?: number; category?: string };

export const SUGGEST_DEFAULT_LIMIT = 8;
export const SUGGEST_MAX_LIMIT = 20;

export function clampSuggestLimit(raw: unknown, fallback = SUGGEST_DEFAULT_LIMIT): number {
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(SUGGEST_MAX_LIMIT, Math.floor(value));
}

export function cleanCategorySlug(raw: string | null | undefined): string {
  return (raw || "").replace(/[^a-z0-9-]/gi, "").slice(0, 80).toLowerCase();
}

function resolveCitySlug(citySlug: string): string {
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT slug FROM cities WHERE slug = ?").get(citySlug) as { slug: string } | undefined;
  if (city) return city.slug;
  const fallback = sqlite.prepare("SELECT slug FROM cities WHERE enabled = 1 ORDER BY name LIMIT 1").get() as { slug: string } | undefined;
  return fallback?.slug || citySlug || "lucknow";
}

export function suggestCatalog(
  raw: string,
  citySlug = "lucknow",
  options?: SuggestPage,
): { categories: SuggestCategory[]; products: SuggestProduct[]; total: number; expandedTerms: string[]; cleanedQuery: string; category: string | null; unknownCategory: boolean } {
  bootstrap();
  const categorySlug = cleanCategorySlug(options?.category);
  const empty = { categories: [] as SuggestCategory[], products: [] as SuggestProduct[], total: 0, expandedTerms: [] as string[], cleanedQuery: "", category: categorySlug || null, unknownCategory: false };
  const resolvedCity = resolveCitySlug(citySlug);
  const index = getSearchIndexPayload(resolvedCity);
  if (!index) return empty;
  const found = querySearchIndex(index, {
    q: raw,
    category: categorySlug || undefined,
    limit: Math.max(1, options?.limit ?? 8),
    offset: Math.max(0, options?.offset ?? 0),
  });
  if (found.unknownCategory) return { ...empty, unknownCategory: true };
  if (!found.plan.terms.length) return { ...empty, cleanedQuery: found.plan.cleaned };
  return {
    categories: found.categories.map((category) => ({ id: category.id, slug: category.slug, name: category.name })),
    products: found.products.map((product) => ({
      id: product.id,
      slug: product.slug,
      title: product.name,
      brand: product.brand,
      image: product.image,
      pricePaise: product.pricePaise,
      comparePaise: consistentComparePaise(product.pricePaise, product.mrpPaise),
      categoryName: product.categoryName,
      inStock: product.inStock,
      qty: product.qty,
      sellable: product.qty,
      reserved: product.reserved || 0,
      variantId: product.variantId,
      shadeRequired: product.shadeRequired,
      optionCount: product.optionCount,
      listing: product.listing,
    })),
    total: found.total,
    expandedTerms: found.plan.terms.map((term) => term.text),
    cleanedQuery: found.plan.cleaned,
    category: categorySlug || null,
    unknownCategory: false,
  };
}

export { needsBoundary, productMatchesPlan };
