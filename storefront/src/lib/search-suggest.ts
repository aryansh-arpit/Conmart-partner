import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";

const SYNONYMS: Record<string, string[]> = {
  sariya: ["tmt", "rebar"],
  siment: ["cement"],
  cement: ["cement"],
  chaukhat: ["chaukhat", "frame"],
  darwaza: ["door"],
  putty: ["putty"],
  taar: ["wire", "cable"],
  wire: ["wire", "cable"],
  nal: ["pipe", "cpvc", "plumbing"],
  pipe: ["pipe", "cpvc"],
  rang: ["paint", "emulsion"],
  paint: ["paint", "emulsion"],
};

/** Terms that must match as whole words so "tmt" does not hit "PTMT". */
const BOUNDARY_TERMS = new Set(["tmt", "rebar"]);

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

export function planSearchTerms(raw: string): TermPlan[] {
  const query = raw.trim().toLowerCase().replace(/[%_]/g, "").slice(0, 40);
  if (!query) return [];
  const terms = new Set<string>([query]);
  if (query.length >= 2) {
    for (const [key, values] of Object.entries(SYNONYMS)) {
      if (key.startsWith(query) || query.startsWith(key)) {
        terms.add(key);
        for (const value of values) terms.add(value);
      }
    }
  }
  return [...terms].slice(0, 8).map((text) => ({ text, boundary: BOUNDARY_TERMS.has(text) }));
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

export function suggestCatalog(raw: string, citySlug = "lucknow"): { categories: SuggestCategory[]; products: SuggestProduct[] } {
  const terms = planSearchTerms(raw);
  if (!terms.length) return { categories: [], products: [] };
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
  const productParts = terms.map((term) => columnMatch(["p.name", "p.brand", "p.sku", "p.search_text"], term));
  const rows = sqlite
    .prepare(
      `SELECT p.id, p.slug, p.name as title, p.brand, p.sku, p.search_text as searchText,
        COALESCE(cp.price_paise, v.price_paise) as pricePaise,
        v.compare_paise as comparePaise,
        (SELECT COALESCE(pi.thumb_url, pi.url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image,
        (SELECT c.name FROM categories c JOIN product_categories pc ON pc.category_id = c.id WHERE pc.product_id = p.id ORDER BY c.parent_id IS NOT NULL, c.sort_order LIMIT 1) as categoryName
      FROM products p
      JOIN variants v ON v.id = (
        SELECT v2.id FROM variants v2 WHERE v2.product_id = p.id AND v2.enabled = 1 ORDER BY v2.price_paise LIMIT 1
      )
      LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
      WHERE p.enabled = 1 AND (${productParts.map((part) => `(${part.sql})`).join(" OR ")})
      ORDER BY CASE WHEN p.name LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, p.name
      LIMIT 40`,
    )
    .all(cityId, ...productParts.flatMap((part) => part.params), `${terms[0].text}%`) as (SuggestProduct & { sku: string; searchText: string })[];
  const products = rows
    .filter((row) => terms.some((term) => termHits(`${row.title} ${row.brand} ${row.sku} ${row.searchText} ${row.categoryName || ""}`, term.text, term.boundary)))
    .slice(0, 8)
    .map(({ sku: _sku, searchText: _search, ...product }) => product);
  return { categories: keptCategories, products };
}
