import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";

const SYNONYMS: Record<string, string[]> = {
  sariya: ["tmt", "steel", "rebar"],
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

export function expandSearchTerms(raw: string): string[] {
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
  return [...terms].slice(0, 8);
}

export function suggestCatalog(raw: string, citySlug = "lucknow"): { categories: SuggestCategory[]; products: SuggestProduct[] } {
  const terms = expandSearchTerms(raw);
  if (!terms.length) return { categories: [], products: [] };
  bootstrap();
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = ?").get(citySlug) as { id: number } | undefined;
  const fallback = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number } | undefined;
  const cityId = city?.id || fallback?.id || 1;
  const likes = terms.map((term) => `%${term}%`);
  const categoryWhere = likes.map(() => "(name LIKE ? COLLATE NOCASE OR slug LIKE ? COLLATE NOCASE)").join(" OR ");
  const categories = sqlite
    .prepare(
      `SELECT id, slug, name FROM categories WHERE enabled = 1 AND (${categoryWhere})
       ORDER BY parent_id IS NOT NULL, name LIMIT 3`,
    )
    .all(...likes.flatMap((like) => [like, like])) as SuggestCategory[];
  const productWhere = likes
    .map(() => "(p.name LIKE ? COLLATE NOCASE OR p.brand LIKE ? COLLATE NOCASE OR p.sku LIKE ? COLLATE NOCASE OR p.search_text LIKE ? COLLATE NOCASE)")
    .join(" OR ");
  const productParams = likes.flatMap((like) => [like, like, like, like]);
  const products = sqlite
    .prepare(
      `SELECT p.id, p.slug, p.name as title, p.brand,
        COALESCE(cp.price_paise, v.price_paise) as pricePaise,
        v.compare_paise as comparePaise,
        (SELECT COALESCE(pi.thumb_url, pi.url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image,
        (SELECT c.name FROM categories c JOIN product_categories pc ON pc.category_id = c.id WHERE pc.product_id = p.id ORDER BY c.parent_id IS NOT NULL, c.sort_order LIMIT 1) as categoryName
      FROM products p
      JOIN variants v ON v.id = (
        SELECT v2.id FROM variants v2 WHERE v2.product_id = p.id AND v2.enabled = 1 ORDER BY v2.price_paise LIMIT 1
      )
      LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
      WHERE p.enabled = 1 AND (${productWhere})
      ORDER BY CASE WHEN p.name LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, p.name
      LIMIT 8`,
    )
    .all(cityId, ...productParams, `${terms[0]}%`) as SuggestProduct[];
  return { categories, products };
}
