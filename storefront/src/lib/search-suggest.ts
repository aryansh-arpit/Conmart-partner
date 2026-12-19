import { sql, type SQL } from "drizzle-orm";
import { searchSynonymGroups } from "../data/search-synonyms";
import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";

/** Terms that must match as whole words so "tmt" does not hit "PTMT" and "tap" does not hit "tape". */
const BOUNDARY_TERMS = new Set(["tmt", "rebar", "tap", "int", "ply", "fan", "sand"]);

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

type TermPlan = { text: string; boundary: boolean };

export function expandSearchTerms(raw: string): string[] {
  return planSearchTerms(raw).map((term) => term.text);
}

function matchesAlias(query: string, alias: string): boolean {
  if (alias === query) return true;
  if (query.length < 3) return false;
  if (alias.includes(" ")) {
    return query.startsWith(alias) || (query.includes(" ") && alias.startsWith(query));
  }
  return alias.startsWith(query) || query.startsWith(alias);
}

export function planSearchTerms(raw: string): TermPlan[] {
  const query = raw.trim().toLowerCase().replace(/[%_]/g, "").slice(0, 40);
  if (!query) return [];
  const terms = new Set<string>([query]);
  if (query.length >= 2) {
    for (const group of searchSynonymGroups) {
      if (!group.aliases.some((alias) => matchesAlias(query, alias))) continue;
      for (const alias of group.aliases) terms.add(alias);
      for (const target of group.targets) terms.add(target);
    }
  }
  return [...terms].slice(0, 32).map((text) => ({ text, boundary: BOUNDARY_TERMS.has(text) }));
}

export function termHits(haystack: string, term: string, boundary: boolean): boolean {
  const text = haystack.toLowerCase();
  const needle = term.toLowerCase();
  if (!needle) return false;
  if (!boundary) return text.includes(needle);
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(text);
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

function columnMatch(columns: string[], term: TermPlan): { sql: string; params: string[] } {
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

export type SuggestPage = { limit?: number; offset?: number };

export function suggestCatalog(
  raw: string,
  citySlug = "lucknow",
  options?: SuggestPage,
): { categories: SuggestCategory[]; products: SuggestProduct[]; total: number } {
  const terms = planSearchTerms(raw);
  if (!terms.length) return { categories: [], products: [], total: 0 };
  bootstrap();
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
      )
      ORDER BY CASE WHEN p.name LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, p.name`,
    )
    .all(
      cityId,
      cityId,
      ...productParts.flatMap((part) => part.params),
      ...variantParts.flatMap((part) => part.params),
      ...categoryPartsMatch.flatMap((part) => part.params),
      `${terms[0].text}%`,
    ) as (SuggestProduct & { sku: string; summary: string; searchText: string; qty: number; variantSkus: string | null; categoryNames: string | null })[];
  const matched = rows
    .filter((row) =>
      terms.some((term) =>
        termHits(
          `${row.title} ${row.brand} ${row.sku} ${row.summary || ""} ${row.searchText} ${row.categoryName || ""} ${row.variantSkus || ""} ${row.categoryNames || ""}`,
          term.text,
          term.boundary,
        ),
      ),
    )
    .sort((a, b) => Number(b.qty > 0) - Number(a.qty > 0) || a.title.localeCompare(b.title));
  const limit = Math.max(1, options?.limit ?? 8);
  const offset = Math.max(0, options?.offset ?? 0);
  const products = matched.slice(offset, offset + limit).map(({ sku: _sku, summary: _summary, searchText: _search, qty: _qty, variantSkus: _skus, categoryNames: _cats, ...product }) => product);
  return { categories: keptCategories, products, total: matched.length };
}
