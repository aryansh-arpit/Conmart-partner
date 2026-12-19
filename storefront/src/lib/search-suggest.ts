import { sql, type SQL } from "drizzle-orm";
import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";
import { listCustomSynonymGroups } from "./search-synonym-store";
import {
  expandSearchTerms as expandBuiltinSearchTerms,
  needsBoundary,
  planSearchQuery,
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

function columnMatch(columns: string[], term: SearchTermPlan): { sql: string; params: string[] } {
  const parts: string[] = [];
  const params: string[] = [];
  const patterns = term.boundary ? boundaryPatterns(term.text) : [`%${term.text}%`];
  for (const column of columns) {
    for (const pattern of patterns) {
      parts.push(`${column} LIKE ? COLLATE NOCASE`);
      params.push(pattern);
    }
  }
  return { sql: parts.join(" OR "), params };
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
    const patterns = term.boundary ? boundaryPatterns(term.text) : [`%${term.text}%`];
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

export type SuggestPage = { limit?: number; offset?: number };

export function suggestCatalog(
  raw: string,
  citySlug = "lucknow",
  options?: SuggestPage,
): { categories: SuggestCategory[]; products: SuggestProduct[]; total: number; expandedTerms: string[]; cleanedQuery: string } {
  bootstrap();
  const plan = currentSearchPlan(raw);
  const terms = plan.terms;
  if (!terms.length) return { categories: [], products: [], total: 0, expandedTerms: [], cleanedQuery: "" };
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = ?").get(citySlug) as { id: number } | undefined;
  const fallback = sqlite.prepare("SELECT id FROM cities WHERE enabled = 1 ORDER BY name LIMIT 1").get() as { id: number } | undefined;
  const cityId = city?.id || fallback?.id || 0;
  const categoryParts = terms.map((term) => columnMatch(["name", "slug"], term));
  const categories = sqlite
    .prepare(
      `SELECT id, slug, name FROM categories WHERE enabled = 1 AND (${categoryParts.map((part) => `(${part.sql})`).join(" OR ")})
       ORDER BY parent_id IS NOT NULL, name LIMIT 12`,
    )
    .all(...categoryParts.flatMap((part) => part.params)) as SuggestCategory[];
  const keptCategories = categories
    .filter((row) => terms.some((term) => termHits(`${row.name} ${row.slug}`, term.text, term.boundary)))
    .slice(0, 3);
  const productParts = terms.map((term) => columnMatch(["p.name", "p.brand", "p.sku", "p.summary", "p.search_text"], term));
  const variantParts = terms.map((term) => columnMatch(["vsku.sku"], term));
  const categoryPartsMatch = terms.map((term) => columnMatch(["cs.name", "cs.slug"], term));
  const rows = sqlite
    .prepare(
      `SELECT p.id, p.slug, p.name as title, p.brand, p.sku, p.summary, p.search_text as searchText,
        COALESCE(cp.price_paise, v.price_paise) as pricePaise,
        v.compare_paise as comparePaise,
        (SELECT COALESCE(pi.thumb_url, pi.url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image,
        (SELECT c.name FROM categories c JOIN product_categories pc ON pc.category_id = c.id WHERE pc.product_id = p.id ORDER BY c.parent_id IS NOT NULL, c.sort_order LIMIT 1) as categoryName,
        (SELECT COALESCE(SUM(inv.qty), 0) FROM inventory inv JOIN stores s ON s.id = inv.store_id WHERE inv.variant_id = v.id AND s.city_id = ? AND s.enabled = 1 AND inv.in_stock = 1) as qty,
        (SELECT GROUP_CONCAT(vsku.sku, ' ') FROM variants vsku WHERE vsku.product_id = p.id AND vsku.enabled = 1) as variantSkus,
        (SELECT GROUP_CONCAT(c2.name, ' ') FROM categories c2 JOIN product_categories pc2 ON pc2.category_id = c2.id WHERE pc2.product_id = p.id AND c2.enabled = 1) as categoryNames
      FROM products p
      JOIN variants v ON v.id = (
        SELECT v2.id FROM variants v2 WHERE v2.product_id = p.id AND v2.enabled = 1 ORDER BY v2.price_paise LIMIT 1
      )
      LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
      WHERE p.enabled = 1 AND p.deleted_at IS NULL AND (
        (${productParts.map((part) => `(${part.sql})`).join(" OR ")})
        OR EXISTS (SELECT 1 FROM variants vsku WHERE vsku.product_id = p.id AND vsku.enabled = 1 AND (${variantParts.map((part) => `(${part.sql})`).join(" OR ")}))
        OR EXISTS (SELECT 1 FROM product_categories pcs JOIN categories cs ON cs.id = pcs.category_id AND cs.enabled = 1 WHERE pcs.product_id = p.id AND (${categoryPartsMatch.map((part) => `(${part.sql})`).join(" OR ")}))
      )`,
    )
    .all(
      cityId,
      cityId,
      ...productParts.flatMap((part) => part.params),
      ...variantParts.flatMap((part) => part.params),
      ...categoryPartsMatch.flatMap((part) => part.params),
    ) as (SuggestProduct & { sku: string; summary: string; searchText: string; qty: number; variantSkus: string | null; categoryNames: string | null })[];
  const matched = rows
    .filter((row) => productMatchesPlan(haystackForProduct(row), plan))
    .map((row) => ({ row, rank: rankSearchHit(haystackForProduct(row), plan) }))
    .sort((a, b) => b.rank - a.rank || Number(b.row.qty > 0) - Number(a.row.qty > 0) || a.row.title.localeCompare(b.row.title));
  const limit = Math.max(1, options?.limit ?? 8);
  const offset = Math.max(0, options?.offset ?? 0);
  const products = matched.slice(offset, offset + limit).map(({ row }) => {
    const { sku: _sku, summary: _summary, searchText: _search, qty: _qty, variantSkus: _skus, categoryNames: _cats, ...product } = row;
    return product;
  });
  return {
    categories: keptCategories,
    products,
    total: matched.length,
    expandedTerms: terms.map((term) => term.text),
    cleanedQuery: plan.cleaned,
  };
}

export { needsBoundary };
