import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { bootstrap } from "./bootstrap";
import { getSqlite, setCatalogWriteHook } from "./db";
import { listAllSynonymGroups } from "./search-synonym-store";
import { absoluteImageUrl } from "./site-url";
import { prepareSearchIndex, type SearchIndexCategory, type SearchIndexPayload, type SearchIndexProduct } from "./search-index-query";
import { reservedCitySql, sellableCitySql } from "./sellable";
import { consistentComparePaise } from "./mrp-display";

export type { SearchIndexCategory, SearchIndexPayload, SearchIndexProduct };
export { querySearchIndex, suggestFromIndex, planIndexQuery } from "./search-index-query";

const SEARCH_INDEX_TTL_MS = 30_000;
const SEARCH_INDEX_CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300";

type CachedIndex = {
  citySlug: string;
  builtAt: number;
  payload: SearchIndexPayload;
  body: string;
  etag: string;
};

const cache = new Map<string, CachedIndex>();

setCatalogWriteHook(() => invalidateSearchIndex());

export function invalidateSearchIndex(citySlug?: string) {
  if (citySlug) cache.delete(citySlug);
  else cache.clear();
}

export function searchIndexCacheControl() {
  return SEARCH_INDEX_CACHE_CONTROL;
}

function descendantSlugs(rows: { id: number; slug: string; parentId: number | null }[], rootId: number): string[] {
  const children = new Map<number, number[]>();
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const row of rows) {
    if (row.parentId == null) continue;
    const list = children.get(row.parentId) || [];
    list.push(row.id);
    children.set(row.parentId, list);
  }
  const seen = new Set<number>();
  const stack = [rootId];
  const slugs: string[] = [];
  while (stack.length) {
    const id = stack.pop() as number;
    if (seen.has(id)) continue;
    seen.add(id);
    const row = byId.get(id);
    if (row) slugs.push(row.slug);
    for (const child of children.get(id) || []) stack.push(child);
  }
  return slugs;
}

function splitList(raw: string | null | undefined, sep: string): string[] {
  return (raw || "")
    .split(sep)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function buildSearchIndex(citySlug: string): SearchIndexPayload | null {
  bootstrap();
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id, slug, name, enabled FROM cities WHERE slug = ?").get(citySlug) as
    | { id: number; slug: string; name: string; enabled: number }
    | undefined;
  if (!city) return null;
  const categoryRows = sqlite.prepare("SELECT id, slug, name, parent_id as parentId FROM categories WHERE enabled = 1").all() as {
    id: number;
    slug: string;
    name: string;
    parentId: number | null;
  }[];
  const categories: SearchIndexCategory[] = categoryRows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    parentId: row.parentId,
    descendantSlugs: descendantSlugs(categoryRows, row.id),
  }));
  const groupNames = new Map<number, string>();
  try {
    for (const row of sqlite.prepare("SELECT id, name FROM product_groups").all() as { id: number; name: string }[]) {
      groupNames.set(row.id, row.name);
    }
  } catch {
    // product_groups may be missing on a partially migrated database
  }
  const groupCounts = new Map<number, number>();
  try {
    for (const row of sqlite.prepare("SELECT group_id as groupId, COUNT(*) as n FROM product_group_members GROUP BY group_id").all() as { groupId: number; n: number }[]) {
      groupCounts.set(row.groupId, row.n);
    }
  } catch {
    // ignore
  }
  const rows = sqlite
    .prepare(
      `SELECT p.id, p.slug, p.name, p.brand, p.sku, p.summary, p.search_text as searchText, p.featured as featured,
        COALESCE(p.listing, 'priced') as listing,
        v.id as variantId,
        v.size as variantSize,
        COALESCE(cp.price_paise, v.price_paise) as pricePaise,
        v.compare_paise as comparePaise,
        (SELECT COALESCE(pi.thumb_url, pi.url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image,
        ${sellableCitySql("v.id", String(city.id))} as qty,
        ${reservedCitySql("v.id", String(city.id))} as reserved,
        (SELECT c.id FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = p.id AND c.enabled = 1 ORDER BY CASE WHEN c.parent_id IS NULL THEN 1 ELSE 0 END, c.id LIMIT 1) as categoryId,
        (SELECT c.name FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = p.id AND c.enabled = 1 ORDER BY CASE WHEN c.parent_id IS NULL THEN 1 ELSE 0 END, c.id LIMIT 1) as categoryName,
        (SELECT m.group_id FROM product_group_members m WHERE m.product_id = p.id) as groupId,
        COALESCE(p.shade_picker, '') as shadePicker,
        COALESCE(p.shade_required, 0) as shadeRequired,
        (SELECT GROUP_CONCAT(vsku.sku, ' ') FROM variants vsku WHERE vsku.product_id = p.id AND vsku.enabled = 1) as variantSkus,
        (SELECT GROUP_CONCAT(c2.name, ' ') FROM categories c2 JOIN product_categories pc2 ON pc2.category_id = c2.id WHERE pc2.product_id = p.id AND c2.enabled = 1) as categoryNames,
        (SELECT GROUP_CONCAT(c3.slug, ',') FROM categories c3 JOIN product_categories pc3 ON pc3.category_id = c3.id WHERE pc3.product_id = p.id AND c3.enabled = 1) as categorySlugs
      FROM products p
      JOIN variants v ON v.id = (
        SELECT v2.id FROM variants v2 WHERE v2.product_id = p.id AND v2.enabled = 1 ORDER BY v2.price_paise LIMIT 1
      )
      LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
      WHERE p.enabled = 1 AND p.deleted_at IS NULL`,
    )
    .all(city.id) as {
    id: number;
    slug: string;
    name: string;
    brand: string;
    sku: string;
    summary: string;
    searchText: string;
    featured: number;
    listing: string;
    variantId: number;
    variantSize: string | null;
    pricePaise: number;
    comparePaise: number | null;
    image: string | null;
    qty: number;
    reserved: number;
    categoryId: number | null;
    categoryName: string | null;
    groupId: number | null;
    shadePicker: string;
    shadeRequired: number;
    variantSkus: string | null;
    categoryNames: string | null;
    categorySlugs: string | null;
  }[];
  const products: SearchIndexProduct[] = rows.map((row) => {
    const groupId = Number(row.groupId) || null;
    const qty = Number(row.qty) || 0;
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      brand: row.brand || "",
      sku: row.sku || "",
      categorySlugs: splitList(row.categorySlugs, ","),
      categoryName: row.categoryName || "",
      pricePaise: Number(row.pricePaise) || 0,
      mrpPaise: consistentComparePaise(Number(row.pricePaise) || 0, row.comparePaise == null ? null : Number(row.comparePaise)),
      imageUrl: absoluteImageUrl(row.image),
      inStock: qty > 0,
      groupId,
      haystack: `${row.name || ""} ${row.brand || ""} ${row.sku || ""} ${row.summary || ""} ${row.searchText || ""} ${row.categoryName || ""} ${row.variantSkus || ""} ${row.categoryNames || ""}`.toLowerCase(),
      image: row.image,
      variantId: row.variantId,
      listing: row.listing || "priced",
      qty,
      sellable: qty,
      reserved: Number(row.reserved) || 0,
      shadeRequired: Boolean(row.shadeRequired),
      shadePicker: row.shadePicker || "",
      optionCount: groupId ? groupCounts.get(groupId) || 1 : 1,
      featured: Boolean(row.featured),
      categoryId: Number(row.categoryId) || 0,
      summary: row.summary || "",
      variantSize: row.variantSize || "",
      groupName: groupId ? groupNames.get(groupId) || null : null,
    };
  });
  return {
    city: { id: city.id, slug: city.slug, name: city.name },
    generatedAt: new Date().toISOString(),
    products,
    categories,
    synonyms: listAllSynonymGroups().map((group) => ({ id: group.id, terms: group.terms })),
  };
}

function etagFor(body: string): string {
  return `"${createHash("sha1").update(body).digest("hex")}"`;
}

export function getCachedSearchIndex(citySlug: string): CachedIndex | null {
  const cached = cache.get(citySlug);
  if (cached && Date.now() - cached.builtAt < SEARCH_INDEX_TTL_MS) return cached;
  const payload = buildSearchIndex(citySlug);
  if (!payload) {
    cache.delete(citySlug);
    return null;
  }
  prepareSearchIndex(payload);
  const body = JSON.stringify({
    ok: true,
    data: {
      city: payload.city,
      generatedAt: payload.generatedAt,
      products: payload.products.map(({ tokens: _tokens, tokenSet: _tokenSet, ...product }) => product),
      categories: payload.categories.map(({ haystack: _haystack, ...category }: SearchIndexCategory & { haystack?: string }) => category),
      synonyms: payload.synonyms,
    },
  });
  const next = { citySlug, builtAt: Date.now(), payload, body, etag: etagFor(body) };
  cache.set(citySlug, next);
  return next;
}

export function getSearchIndexPayload(citySlug: string): SearchIndexPayload | null {
  return getCachedSearchIndex(citySlug)?.payload || null;
}

function noneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  const trimmed = header.trim();
  if (trimmed === "*") return true;
  return trimmed.split(",").some((part) => {
    const value = part.trim();
    return value === etag || value === `W/${etag}` || `W/${value}` === etag;
  });
}

export function searchIndexHttpResponse(request: Request, citySlug: string): Response {
  const cached = getCachedSearchIndex(citySlug);
  if (!cached) {
    return NextResponse.json({ ok: false, error: { code: "city", message: "That city is not in the directory." } }, { status: 404 });
  }
  const headers = {
    ETag: cached.etag,
    "Cache-Control": SEARCH_INDEX_CACHE_CONTROL,
  };
  if (noneMatch(request.headers.get("if-none-match"), cached.etag)) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(cached.body, {
    status: 200,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
