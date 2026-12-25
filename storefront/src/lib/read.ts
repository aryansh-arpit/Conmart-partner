import { eq, type SQL } from "drizzle-orm";
import { bootstrap } from "./bootstrap";
import { etaLabel, etaMinutesFor } from "./eta";
import { getDb, many, one, sql } from "./db";
import { currentSearchPlan, haystackForProduct, productSearchSql, rankProductHaystack } from "./search-suggest";
import { getSearchIndexPayload } from "./search-index";
import { querySearchIndex } from "./search-index-query";
import { productMatchesPlan } from "./search-synonyms";
import { cities, pincodes } from "./db/schema";
import type { CityCharge } from "./pricing";
import { listedFacetValues, type ListingItem } from "./listing";
import { attachListingGroups, productGroupFor, type ProductGroupView } from "./product-groups";
import { productShadeView, type ProductShadeView, type ShadeCard } from "./paint-shades";
import { reservedCitySql, sellableCitySql } from "./sellable";
import { consistentComparePaise } from "./mrp-display";
import { allLucknowOpen, isLucknowPin } from "./store-ops-settings";

export type PinJudge =
  | { status: "invalid"; code: string }
  | { status: "unknown"; code: string }
  | { status: "soon"; code: string; cityName: string; citySlug: string }
  | { status: "ok"; code: string; cityId: number; cityName: string; citySlug: string; distanceKm: number; charge: CityCharge; timing: string };

export function normalizePin(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 6);
}

export function lookupPin(raw: string): PinJudge {
  bootstrap();
  const code = normalizePin(raw);
  if (!/^[1-9]\d{5}$/.test(code)) return { status: "invalid", code };
  const db = getDb();
  const pin = db.select().from(pincodes).where(eq(pincodes.code, code)).get();
  if (!pin) {
    if (allLucknowOpen() && isLucknowPin(code)) {
      const lucknow = db.select().from(cities).where(eq(cities.slug, "lucknow")).get();
      if (lucknow?.enabled) {
        return {
          status: "ok",
          code,
          cityId: lucknow.id,
          cityName: lucknow.name,
          citySlug: lucknow.slug,
          distanceKm: 0,
          timing: etaLabel(etaMinutesFor(6, null)),
          charge: {
            minOrderPaise: lucknow.minOrderPaise,
            deliveryBasePaise: lucknow.deliveryBasePaise,
            freeDeliveryAbovePaise: lucknow.freeDeliveryAbovePaise,
            perKmPaise: lucknow.perKmPaise,
            includedKm: lucknow.includedKm,
            perKgPaise: lucknow.perKgPaise,
            surgePercent: lucknow.surgePercent,
          },
        };
      }
    }
    return { status: "unknown", code };
  }
  const city = db.select().from(cities).where(eq(cities.id, pin.cityId)).get();
  if (!city) return { status: "unknown", code };
  if (!city.enabled || !pin.enabled) {
    if (allLucknowOpen() && city.slug === "lucknow" && city.enabled) {
      return {
        status: "ok",
        code,
        cityId: city.id,
        cityName: city.name,
        citySlug: city.slug,
        distanceKm: pin.distanceKm,
        timing: etaLabel(etaMinutesFor(pin.distanceKm, pin.etaMinutes)),
        charge: {
          minOrderPaise: city.minOrderPaise,
          deliveryBasePaise: city.deliveryBasePaise,
          freeDeliveryAbovePaise: city.freeDeliveryAbovePaise,
          perKmPaise: city.perKmPaise,
          includedKm: city.includedKm,
          perKgPaise: city.perKgPaise,
          surgePercent: city.surgePercent,
        },
      };
    }
    return { status: "soon", code, cityName: city.name, citySlug: city.slug };
  }
  return {
    status: "ok",
    code,
    cityId: city.id,
    cityName: city.name,
    citySlug: city.slug,
    distanceKm: pin.distanceKm,
    timing: etaLabel(etaMinutesFor(pin.distanceKm, pin.etaMinutes)),
    charge: {
      minOrderPaise: city.minOrderPaise,
      deliveryBasePaise: city.deliveryBasePaise,
      freeDeliveryAbovePaise: city.freeDeliveryAbovePaise,
      perKmPaise: city.perKmPaise,
      includedKm: city.includedKm,
      perKgPaise: city.perKgPaise,
      surgePercent: city.surgePercent,
    },
  };
}

export function lucknowId(): number {
  const city = getDb().select().from(cities).where(eq(cities.slug, "lucknow")).get();
  if (!city) throw new Error("Lucknow is not configured");
  return city.id;
}

function citySlugForId(cityId: number): string {
  const city = one<{ slug: string }>(sql`SELECT slug FROM cities WHERE id = ${cityId}`);
  return city?.slug || "lucknow";
}

export type CategoryCard = { id: number; slug: string; name: string; count: number; gstRateBps: number; imageUrl: string | null };

export function listCategories(): CategoryCard[] {
  bootstrap();
  return many<CategoryCard>(sql`
    SELECT c.id, c.slug, c.name, c.gst_rate_bps as gstRateBps, c.image_url as imageUrl,
      (SELECT COUNT(*) FROM product_categories pc
        JOIN products p ON p.id = pc.product_id AND p.enabled = 1 AND p.deleted_at IS NULL
        WHERE pc.category_id = c.id) as count
    FROM categories c WHERE c.enabled = 1 ORDER BY c.sort_order, c.name
  `);
}

export function categoryAndDescendantIds(categoryId: number): number[] {
  bootstrap();
  return descendantCategoryIds([categoryId]);
}

function descendantCategoryIds(roots: number[]): number[] {
  if (!roots.length) return [];
  const rows = many<{ id: number; parentId: number | null }>(sql`SELECT id, parent_id as parentId FROM categories WHERE enabled = 1`);
  const children = new Map<number, number[]>();
  for (const row of rows) {
    if (row.parentId == null) continue;
    const list = children.get(row.parentId) || [];
    list.push(row.id);
    children.set(row.parentId, list);
  }
  const seen = new Set<number>();
  const stack = [...roots];
  while (stack.length) {
    const id = stack.pop() as number;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const child of children.get(id) || []) stack.push(child);
  }
  return [...seen];
}

function idIn(ids: number[]): SQL {
  if (!ids.length) return sql`0`;
  return sql.join(ids.map((id) => sql`${id}`), sql`, `);
}

function categoryIdsForSlug(slug: string): number[] {
  const root = one<{ id: number }>(sql`SELECT id FROM categories WHERE slug = ${slug} AND enabled = 1`);
  if (!root) return [-1];
  return descendantCategoryIds([root.id]);
}

export function listRootCategories(): CategoryCard[] {
  bootstrap();
  const roots = many<Omit<CategoryCard, "count">>(sql`
    SELECT c.id, c.slug, c.name, c.gst_rate_bps as gstRateBps, c.image_url as imageUrl
    FROM categories c WHERE c.enabled = 1 AND c.parent_id IS NULL ORDER BY c.sort_order, c.name
  `);
  const links = many<{ productId: number; categoryId: number }>(sql`
    SELECT DISTINCT pc.product_id as productId, pc.category_id as categoryId
    FROM product_categories pc
    JOIN products p ON p.id = pc.product_id AND p.enabled = 1 AND p.deleted_at IS NULL
    JOIN categories c ON c.id = pc.category_id AND c.enabled = 1
  `);
  return roots.map((root) => {
    const ids = new Set(descendantCategoryIds([root.id]));
    const products = new Set(links.filter((link) => ids.has(link.categoryId)).map((link) => link.productId));
    return { ...root, count: products.size };
  });
}

export type ProductCard = {
  id: number;
  slug: string;
  name: string;
  brand: string;
  summary: string;
  pricePaise: number;
  comparePaise: number | null;
  image: string | null;
  qty: number;
  sellable?: number;
  reserved?: number;
  variantId: number;
  shadeRequired?: boolean;
  shadePicker?: string;
};

export type CatalogSort = "price_asc" | "price_desc" | "name" | "newest";

function catalogFilter(input: { cityId: number; categorySlug?: string; query?: string; featured?: boolean; brand?: string }) {
  const city = input.cityId;
  const slug = (input.categorySlug || "").trim();
  const featured = input.featured ? 1 : 0;
  const brand = (input.brand || "").trim();
  const search = productSearchSql(input.query || "");
  const categoryIds = slug ? categoryIdsForSlug(slug) : [];
  const where = sql`
    FROM products p
    JOIN variants v ON v.id = (
      SELECT v2.id FROM variants v2
      LEFT JOIN city_prices cp2 ON cp2.variant_id = v2.id AND cp2.city_id = ${city}
      WHERE v2.product_id = p.id AND v2.enabled = 1
      ORDER BY COALESCE(cp2.price_paise, v2.price_paise)
      LIMIT 1
    )
    LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ${city}
    WHERE p.enabled = 1 AND p.deleted_at IS NULL
      AND (${featured} = 0 OR p.featured = 1)
      AND (${search ?? sql`1`})
      AND (${slug ? sql`EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id IN (${idIn(categoryIds)}))` : sql`1`})
      AND (${brand} = '' OR lower(p.brand) = lower(${brand}))
  `;
  return { city, where };
}

function catalogOrder(sort?: CatalogSort) {
  if (sort === "price_asc") return sql`ORDER BY CASE WHEN qty > 0 THEN 0 ELSE 1 END, pricePaise ASC, p.name`;
  if (sort === "price_desc") return sql`ORDER BY CASE WHEN qty > 0 THEN 0 ELSE 1 END, pricePaise DESC, p.name`;
  if (sort === "name") return sql`ORDER BY CASE WHEN qty > 0 THEN 0 ELSE 1 END, p.name`;
  if (sort === "newest") return sql`ORDER BY CASE WHEN qty > 0 THEN 0 ELSE 1 END, p.id DESC`;
  return sql`ORDER BY CASE WHEN qty > 0 THEN 0 ELSE 1 END, p.featured DESC, p.name`;
}

export function productCardTotal(input: { cityId: number; categorySlug?: string; query?: string; featured?: boolean; brand?: string }): number {
  bootstrap();
  const query = (input.query || "").trim();
  if (query) return productCards({ ...input, query, limit: 100000, offset: 0 }).length;
  const { where } = catalogFilter(input);
  const row = one<{ n: number }>(sql`
    SELECT COUNT(*) as n
    ${where}
  `);
  return row?.n || 0;
}

export function productCards(input: {
  cityId: number;
  categorySlug?: string;
  query?: string;
  featured?: boolean;
  brand?: string;
  sort?: CatalogSort;
  limit: number;
  offset?: number;
}): ProductCard[] {
  bootstrap();
  const query = (input.query || "").trim();
  if (query) {
    const index = getSearchIndexPayload(citySlugForId(input.cityId));
    if (index) {
      const found = querySearchIndex(index, {
        q: query,
        category: input.categorySlug,
        brand: input.brand,
        featured: input.featured,
      });
      let hits = found.products;
      if (input.sort === "price_asc") hits = [...hits].sort((a, b) => a.pricePaise - b.pricePaise || a.name.localeCompare(b.name));
      else if (input.sort === "price_desc") hits = [...hits].sort((a, b) => b.pricePaise - a.pricePaise || a.name.localeCompare(b.name));
      else if (input.sort === "name") hits = [...hits].sort((a, b) => a.name.localeCompare(b.name));
      else if (input.sort === "newest") hits = [...hits].sort((a, b) => b.id - a.id);
      const sliced = hits.slice(input.offset || 0, (input.offset || 0) + input.limit);
      return sliced.map((product) => ({
        id: product.id,
        slug: product.slug,
        name: product.name,
        brand: product.brand,
        summary: product.summary,
        pricePaise: product.pricePaise,
        comparePaise: consistentComparePaise(product.pricePaise, product.mrpPaise),
        image: product.image,
        qty: product.qty,
        sellable: product.qty,
        reserved: product.reserved || 0,
        variantId: product.variantId,
        shadeRequired: product.shadeRequired,
        shadePicker: product.shadePicker,
      }));
    }
  }
  const { city, where } = catalogFilter(input);
  const rankQuery = Boolean(query) && !input.sort;
  const rows = many<ProductCard & { shadeRequired: number | boolean; sku: string; searchText: string }>(sql`
    SELECT p.id, p.slug, p.name, p.brand, p.summary, p.sku, p.search_text as searchText,
      v.id as variantId,
      COALESCE(cp.price_paise, v.price_paise) as pricePaise,
      v.compare_paise as comparePaise,
      (SELECT COALESCE(NULLIF(pi.thumb_url, ''), pi.url) FROM product_images pi
        WHERE pi.product_id = p.id AND TRIM(COALESCE(pi.url, '')) != '' ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image,
      ${sql.raw(sellableCitySql("v.id", String(city)))} as qty,
      ${sql.raw(sellableCitySql("v.id", String(city)))} as sellable,
      ${sql.raw(reservedCitySql("v.id", String(city)))} as reserved,
      COALESCE(p.shade_picker, '') as shadePicker,
      COALESCE(p.shade_required, 0) as shadeRequired
    ${where}
    ${rankQuery ? sql`` : catalogOrder(input.sort)}
    ${query ? sql`` : sql`LIMIT ${input.limit} OFFSET ${input.offset || 0}`}
  `).map((card) => ({
    ...card,
    comparePaise: consistentComparePaise(card.pricePaise, card.comparePaise),
    shadePicker: card.shadePicker || "",
    shadeRequired: Boolean(card.shadeRequired),
  }));
  const plan = rankQuery ? currentSearchPlan(query) : null;
  const kept = plan ? rows.filter((row) => productMatchesPlan(haystackForProduct(row), plan)) : rows;
  const ranked = rankQuery
    ? [...kept].sort((a, b) => rankProductHaystack(haystackForProduct(b), query) - rankProductHaystack(haystackForProduct(a), query) || Number(b.qty > 0) - Number(a.qty > 0) || a.name.localeCompare(b.name))
    : kept;
  const sliced = query ? ranked.slice(input.offset || 0, (input.offset || 0) + input.limit) : ranked;
  return sliced.map(({ sku: _sku, searchText: _search, ...card }) => card);
}

export function categoryBySlug(slug: string) {
  bootstrap();
  return one<{ id: number; slug: string; name: string; description: string; gstRateBps: number }>(
    sql`SELECT id, slug, name, description, gst_rate_bps as gstRateBps FROM categories WHERE slug = ${slug} AND enabled = 1`,
  );
}

export type VariantView = {
  id: number;
  name: string;
  sku: string;
  brand: string;
  size: string;
  grade: string;
  pricePaise: number;
  comparePaise: number | null;
  qty: number;
  sellable?: number;
  reserved?: number;
  imageUrl: string | null;
};

export type ProductView = {
  id: number;
  slug: string;
  name: string;
  summary: string;
  detailsHtml: string;
  brand: string;
  sku: string;
  gstRateBps: number;
  hsn: string;
  weightGrams: number;
  listing: string;
  customConfig: string;
  image: string | null;
  images: { url: string; thumb: string | null }[];
  faqs: { question: string; answer: string }[];
  variants: VariantView[];
  categoryName: string | null;
  categorySlug: string | null;
  group: ProductGroupView | null;
  shadePicker: string;
  shadeRequired: boolean;
  shades: ShadeCard[];
};

export type { ProductShadeView, ShadeCard };

function matchVariantImage(
  variant: { sku: string; name: string; grade: string; size: string },
  images: { url: string; thumb: string | null }[],
): string | null {
  const sku = variant.sku.trim().toLowerCase();
  if (sku.length >= 3) {
    const bySku = images.find((image) => image.url.toLowerCase().includes(sku) || (image.thumb || "").toLowerCase().includes(sku));
    if (bySku) return bySku.url;
  }
  const tokens = [variant.grade, variant.name, variant.size]
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length >= 3 && value !== "standard");
  for (const token of tokens) {
    const slug = token.replace(/[^a-z0-9]+/g, "-");
    const hit = images.find((image) => {
      const path = `${image.url} ${image.thumb || ""}`.toLowerCase();
      return path.includes(token) || (slug.length >= 3 && path.includes(slug));
    });
    if (hit) return hit.url;
  }
  return null;
}

export function productBySlug(slug: string, cityId: number): ProductView | null {
  bootstrap();
  const product = one<Omit<ProductView, "images" | "faqs" | "variants" | "image" | "categoryName" | "categorySlug" | "group" | "shades" | "shadePicker" | "shadeRequired"> & { shadePicker: string; shadeRequired: number }>(sql`
    SELECT p.id, p.slug, p.name, p.summary, p.details_html as detailsHtml, p.brand, p.sku,
      p.gst_rate_bps as gstRateBps, p.hsn, p.weight_grams as weightGrams, COALESCE(p.listing, 'priced') as listing,
      COALESCE(p.custom_config, '') as customConfig,
      COALESCE(p.shade_picker, '') as shadePicker,
      COALESCE(p.shade_required, 0) as shadeRequired
    FROM products p WHERE p.slug = ${slug} AND p.enabled = 1 AND p.deleted_at IS NULL
  `);
  if (!product) return null;
  const images = many<{ url: string; thumb: string | null }>(sql`
    SELECT url, thumb_url as thumb FROM product_images WHERE product_id = ${product.id} AND TRIM(COALESCE(url, '')) != '' ORDER BY is_cover DESC, sort_order
  `);
  const faqs = many<{ question: string; answer: string }>(sql`
    SELECT question, answer FROM faqs WHERE product_id = ${product.id} ORDER BY sort_order
  `);
  const variants = many<Omit<VariantView, "imageUrl">>(sql`
    SELECT v.id, v.name, v.sku, v.brand, v.size, v.grade,
      COALESCE(cp.price_paise, v.price_paise) as pricePaise,
      v.compare_paise as comparePaise,
      ${sql.raw(sellableCitySql("v.id", String(cityId)))} as qty,
      ${sql.raw(sellableCitySql("v.id", String(cityId)))} as sellable,
      ${sql.raw(reservedCitySql("v.id", String(cityId)))} as reserved
    FROM variants v
    LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ${cityId}
    WHERE v.product_id = ${product.id} AND v.enabled = 1
    ORDER BY pricePaise
  `).map((variant) => ({
    ...variant,
    comparePaise: consistentComparePaise(variant.pricePaise, variant.comparePaise),
    imageUrl: matchVariantImage(variant, images),
  }));
  const category = one<{ categoryName: string; categorySlug: string }>(sql`
    SELECT c.name as categoryName, c.slug as categorySlug FROM categories c
    JOIN product_categories pc ON pc.category_id = c.id
    WHERE pc.product_id = ${product.id} ORDER BY c.sort_order LIMIT 1
  `);
  return {
    ...product,
    image: images[0]?.url || null,
    images,
    faqs,
    variants,
    categoryName: category?.categoryName || null,
    categorySlug: category?.categorySlug || null,
    group: productGroupFor(product.id, cityId),
    ...productShadeView(product.id, variants[0]?.pricePaise || 0),
  };
}

export type CartLine = {
  itemId: number;
  variantId: number;
  productId: number;
  name: string;
  slug: string;
  variantName: string;
  qty: number;
  unitPaise: number;
  gstRateBps: number;
  weightGrams: number;
  image: string | null;
  stock: number;
  sellable?: number;
  reserved?: number;
  listing: string;
  minOrderQty: number | null;
  maxOrderQty: number | null;
  shadeId: number | null;
  shadeCode: string;
  shadeName: string;
  shadeHex: string;
  shadePicker: string;
  shadeRequired: boolean;
};

export function cartLines(cartId: string, cityId: number): CartLine[] {
  return many<CartLine & { shadeRequired: number | boolean }>(sql`
    SELECT ci.id as itemId, ci.variant_id as variantId, ci.qty, p.id as productId, p.name, p.slug,
      v.name as variantName, p.gst_rate_bps as gstRateBps, p.weight_grams as weightGrams,
      COALESCE(p.listing, 'priced') as listing,
      p.min_order_qty as minOrderQty, p.max_order_qty as maxOrderQty,
      COALESCE(
        (SELECT psp.price_paise FROM paint_shade_prices psp WHERE psp.product_id = p.id AND psp.shade_id = ci.shade_id AND psp.available = 1),
        cp.price_paise,
        v.price_paise
      ) as unitPaise,
      (SELECT COALESCE(NULLIF(pi.thumb_url, ''), pi.url) FROM product_images pi WHERE pi.product_id = p.id AND TRIM(COALESCE(pi.url, '')) != '' ORDER BY pi.is_cover DESC LIMIT 1) as image,
      ${sql.raw(sellableCitySql("v.id", String(cityId)))} as stock,
      ${sql.raw(sellableCitySql("v.id", String(cityId)))} as sellable,
      ${sql.raw(reservedCitySql("v.id", String(cityId)))} as reserved,
      ci.shade_id as shadeId, COALESCE(ci.shade_code, '') as shadeCode, COALESCE(ci.shade_name, '') as shadeName, COALESCE(ci.shade_hex, '') as shadeHex,
      COALESCE(p.shade_picker, '') as shadePicker, COALESCE(p.shade_required, 0) as shadeRequired
    FROM cart_items ci
    JOIN carts c ON c.id = ci.cart_id
    JOIN variants v ON v.id = ci.variant_id
    JOIN products p ON p.id = v.product_id
    LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ${cityId}
    WHERE ci.cart_id = ${cartId} AND p.enabled = 1 AND p.deleted_at IS NULL AND v.enabled = 1
  `).map((line) => ({ ...line, shadePicker: line.shadePicker || "", shadeRequired: Boolean(line.shadeRequired) }));
}

export type ChildCategory = { id: number; slug: string; name: string };

export function categoryChildren(parentId: number): ChildCategory[] {
  return many<ChildCategory>(sql`
    SELECT c.id, c.slug, c.name
    FROM categories c WHERE c.parent_id = ${parentId} AND c.enabled = 1 ORDER BY c.name
  `);
}

export function categoryNode(slug: string) {
  bootstrap();
  return one<{ id: number; slug: string; name: string; description: string; parentId: number | null; parentSlug: string | null; parentName: string | null }>(sql`
    SELECT c.id, c.slug, c.name, c.description, c.parent_id as parentId, p.slug as parentSlug, p.name as parentName
    FROM categories c LEFT JOIN categories p ON p.id = c.parent_id
    WHERE c.slug = ${slug} AND c.enabled = 1
  `);
}

type ListingRow = Omit<ListingItem, "facets"> & { variantSize: string; sku?: string; summary?: string; searchText?: string; categoryNames?: string | null };

export function listingItems(input: { cityId: number; categoryId?: number; includeChildren?: boolean; query?: string }): ListingRow[] {
  bootstrap();
  const city = input.cityId;
  const categoryId = input.categoryId || 0;
  const scoped = !categoryId ? [] : input.includeChildren ? descendantCategoryIds([categoryId]) : [categoryId];
  const query = (input.query || "").trim();
  if (query) {
    const index = getSearchIndexPayload(citySlugForId(city));
    if (index) {
      const categorySlug = categoryId
        ? (one<{ slug: string }>(sql`SELECT slug FROM categories WHERE id = ${categoryId} AND enabled = 1`)?.slug || "")
        : "";
      if (categoryId && !categorySlug) return [];
      const found = querySearchIndex(index, { q: query, category: categorySlug || undefined });
      const scope = categoryId && !input.includeChildren ? new Set(scoped) : null;
      return found.products
        .filter((product) => !scope || scope.has(product.categoryId) || product.categorySlugs.some((slug) => {
          const category = index.categories.find((row) => row.slug === slug);
          return category ? scope.has(category.id) : false;
        }))
        .map((product) => ({
          id: product.id,
          slug: product.slug,
          name: product.name,
          brand: product.brand,
          pricePaise: product.pricePaise,
          comparePaise: consistentComparePaise(product.pricePaise, product.mrpPaise),
          image: product.image,
          qty: product.qty,
          variantId: product.variantId,
          listing: product.listing,
          featured: product.featured,
          categoryId: product.categoryId,
          groupId: product.groupId,
          optionCount: product.optionCount,
          groupName: product.groupName,
          shadePicker: product.shadePicker,
          shadeRequired: product.shadeRequired,
          searchRank: product.rank,
          variantSize: product.variantSize,
          sku: product.sku,
          summary: product.summary,
        }));
    }
  }
  const search = productSearchSql(query);
  const inScope = () => (categoryId ? sql`c.id IN (${idIn(scoped)})` : sql`1`);
  const rows = many<ListingRow>(sql`
    SELECT p.id, p.slug, p.name, p.brand, p.sku, p.summary, p.search_text as searchText, p.featured as featured,
      COALESCE(p.listing, 'priced') as listing,
      v.id as variantId,
      v.size as variantSize,
      COALESCE(cp.price_paise, v.price_paise) as pricePaise,
      v.compare_paise as comparePaise,
      (SELECT COALESCE(NULLIF(pi.thumb_url, ''), pi.url) FROM product_images pi
        WHERE pi.product_id = p.id AND TRIM(COALESCE(pi.url, '')) != '' ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image,
      ${sql.raw(sellableCitySql("v.id", String(city)))} as qty,
      (SELECT c.id FROM product_categories pc
        JOIN categories c ON c.id = pc.category_id
        WHERE pc.product_id = p.id AND c.enabled = 1
          AND (${categoryId} = 0 OR ${inScope()})
        ORDER BY CASE WHEN c.parent_id IS NULL THEN 1 ELSE 0 END, c.id
        LIMIT 1) as categoryId,
      (SELECT m.group_id FROM product_group_members m WHERE m.product_id = p.id) as groupId,
      COALESCE(p.shade_picker, '') as shadePicker,
      COALESCE(p.shade_required, 0) as shadeRequired,
      (SELECT GROUP_CONCAT(c2.name, ' ') FROM categories c2 JOIN product_categories pc2 ON pc2.category_id = c2.id WHERE pc2.product_id = p.id AND c2.enabled = 1) as categoryNames
    FROM products p
    JOIN variants v ON v.id = (
      SELECT v2.id FROM variants v2 WHERE v2.product_id = p.id AND v2.enabled = 1 ORDER BY v2.price_paise LIMIT 1
    )
    LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ${city}
    WHERE p.enabled = 1 AND p.deleted_at IS NULL
      AND (${search ?? sql`1`})
      AND (${categoryId} = 0 OR EXISTS (
        SELECT 1 FROM product_categories pc
        JOIN categories c ON c.id = pc.category_id
        WHERE pc.product_id = p.id AND ${inScope()}
      ))
    ORDER BY CASE WHEN (
      ${sql.raw(sellableCitySql("v.id", String(city)))}
    ) > 0 THEN 0 ELSE 1 END, p.name
  `);
  if (!query) return rows;
  const plan = currentSearchPlan(query);
  return rows
    .filter((row) => productMatchesPlan(haystackForProduct(row), plan))
    .map((row) => ({ ...row, searchRank: rankProductHaystack(haystackForProduct(row), query) }))
    .sort((a, b) => (b.searchRank || 0) - (a.searchRank || 0) || Number(b.qty > 0) - Number(a.qty > 0) || a.name.localeCompare(b.name));
}

export function facetsFor(productIds: number[]): Map<number, Record<string, string[]>> {
  const map = new Map<number, Record<string, string[]>>();
  if (!productIds.length) return map;
  const rows = many<{ productId: number; facetKey: string; facetValue: string }>(sql`
    SELECT product_id as productId, facet_key as facetKey, facet_value as facetValue FROM product_facets
  `);
  const wanted = new Set(productIds);
  for (const row of rows) {
    if (!wanted.has(row.productId)) continue;
    const bag = map.get(row.productId) || {};
    const list = bag[row.facetKey] || [];
    list.push(row.facetValue);
    bag[row.facetKey] = list;
    map.set(row.productId, bag);
  }
  return map;
}

export function facetDefsFor(categoryId: number) {
  return many<{ key: string; label: string; kind: string; enabled: number }>(sql`
    SELECT facet_key as key, label, kind, enabled FROM facet_defs
    WHERE category_id = ${categoryId} ORDER BY sort_order, facet_key
  `);
}

export function loadListing(input: { cityId: number; categoryId?: number; includeChildren?: boolean; query?: string }): ListingItem[] {
  const rows = listingItems(input);
  const facets = facetsFor(rows.map((row) => row.id));
  return attachListingGroups(rows.map((row) => {
    const { variantSize, sku: _sku, summary: _summary, searchText: _search, categoryNames: _cats, ...item } = row;
    return {
      ...item,
      featured: Boolean(row.featured),
      categoryId: Number(row.categoryId) || 0,
      groupId: Number(row.groupId) || null,
      shadePicker: row.shadePicker || "",
      shadeRequired: Boolean(row.shadeRequired),
      comparePaise: consistentComparePaise(row.pricePaise, row.comparePaise),
      facets: listedFacetValues(facets.get(row.id) || {}, { size: variantSize, name: row.name }),
    };
  }));
}

const RELATED: { test: RegExp; picks: { q: string; reason: string }[] }[] = [
  { test: /tile|adhesive|grout/i, picks: [
    { q: "trowel", reason: "To comb the adhesive into even lines" },
    { q: "spacer", reason: "To keep even gaps between tiles" },
    { q: "grout", reason: "To fill the joints after the tiles are set" },
  ] },
  { test: /cement|binder/i, picks: [
    { q: "waterproof", reason: "To protect the work from damp" },
    { q: "trowel", reason: "For placing and finishing the mix" },
  ] },
  { test: /paint|primer|putty|emulsion/i, picks: [
    { q: "brush", reason: "To lay the coat evenly" },
    { q: "primer", reason: "To seal the surface before the finish" },
    { q: "putty", reason: "To smooth the wall before painting" },
  ] },
  { test: /hinge|drawer|channel|slide|runner|handle|lock|closer|kitchen accessor|cabinet hardware|furniture/i, picks: [
    { q: "hinge", reason: "A matching hinge for the same cabinet or door" },
    { q: "handle", reason: "A handle or knob that finishes the shutter" },
    { q: "screw", reason: "Screws that fix the fitting to the board" },
    { q: "channel", reason: "A drawer channel that pairs with this fitting" },
  ] },
  { test: /wire|switch|mcb|electrical|light|led|cob/i, picks: [
    { q: "switch", reason: "To finish the point" },
    { q: "holder", reason: "A holder or accessory for the same lighting point" },
  ] },
  { test: /plywood|board|mdf/i, picks: [
    { q: "fevicol", reason: "To bond the boards" },
    { q: "screw", reason: "To fix the board to the frame" },
  ] },
  { test: /plumb|pipe|cpvc|tap|basin|sanitary|faucet|valve/i, picks: [
    { q: "cpvc", reason: "To complete the pipe run" },
    { q: "valve", reason: "A valve or fitting for the same line" },
  ] },
];

const RELATED_LIMIT = 5;
const relatedCache = new Map<string, (ProductCard & { reason: string })[]>();

function relatedLike(term: string): string {
  return `%${term.replace(/[%_]/g, "").trim()}%`;
}

function relatedCardSelect(cityId: number) {
  return sql`
    SELECT p.id, p.slug, p.name, p.brand, p.summary,
      v.id as variantId,
      COALESCE(cp.price_paise, v.price_paise) as pricePaise,
      v.compare_paise as comparePaise,
      (SELECT COALESCE(NULLIF(pi.thumb_url, ''), pi.url) FROM product_images pi
        WHERE pi.product_id = p.id AND TRIM(COALESCE(pi.url, '')) != '' ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image,
      ${sql.raw(sellableCitySql("v.id", String(cityId)))} as qty,
      COALESCE(p.shade_picker, '') as shadePicker,
      COALESCE(p.shade_required, 0) as shadeRequired
    FROM products p
    JOIN variants v ON v.id = (
      SELECT v2.id FROM variants v2
      LEFT JOIN city_prices cp2 ON cp2.variant_id = v2.id AND cp2.city_id = ${cityId}
      WHERE v2.product_id = p.id AND v2.enabled = 1
      ORDER BY COALESCE(cp2.price_paise, v2.price_paise)
      LIMIT 1
    )
    LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ${cityId}
    WHERE p.enabled = 1 AND p.deleted_at IS NULL
  `;
}

function relatedCategoryIds(productId: number): { categoryIds: number[]; parentIds: number[] } {
  const rows = many<{ id: number; parentId: number | null }>(sql`
    SELECT c.id, c.parent_id as parentId
    FROM product_categories pc
    JOIN categories c ON c.id = pc.category_id AND c.enabled = 1
    WHERE pc.product_id = ${productId}
  `);
  const categoryIds = [...new Set(rows.map((row) => row.id))];
  const parentIds = [...new Set(rows.map((row) => row.parentId).filter((id): id is number => Boolean(id)))];
  return { categoryIds, parentIds };
}

function relatedFromIds(input: { cityId: number; productId: number; seen: Set<number>; categoryIds?: number[]; brand?: string; limit: number }): ProductCard[] {
  if (input.limit <= 0) return [];
  const categoryClause = input.categoryIds?.length
    ? sql`AND EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id IN (${idIn(input.categoryIds)}))`
    : sql``;
  const brand = (input.brand || "").trim();
  const brandClause = brand ? sql`AND lower(p.brand) = lower(${brand})` : sql``;
  const excluded = [...input.seen];
  return many<ProductCard>(sql`
    ${relatedCardSelect(input.cityId)}
      AND p.id NOT IN (${idIn(excluded.length ? excluded : [-1])})
      ${categoryClause}
      ${brandClause}
    ORDER BY CASE WHEN (
      ${sql.raw(sellableCitySql("v.id", String(input.cityId)))}
    ) > 0 THEN 0 ELSE 1 END,
    CASE WHEN EXISTS (SELECT 1 FROM product_images pi WHERE pi.product_id = p.id AND TRIM(COALESCE(pi.url, '')) != '') THEN 0 ELSE 1 END,
    p.name
    LIMIT ${input.limit}
  `).map(sanitizeProductCard);
}

function relatedByTerm(input: { cityId: number; term: string; seen: Set<number>; limit: number }): ProductCard[] {
  const term = input.term.trim();
  if (!term || input.limit <= 0) return [];
  const like = relatedLike(term);
  const excluded = [...input.seen];
  return many<ProductCard>(sql`
    ${relatedCardSelect(input.cityId)}
      AND p.id NOT IN (${idIn(excluded.length ? excluded : [-1])})
      AND (
        p.name LIKE ${like} COLLATE NOCASE
        OR p.sku LIKE ${like} COLLATE NOCASE
        OR p.brand LIKE ${like} COLLATE NOCASE
        OR p.summary LIKE ${like} COLLATE NOCASE
        OR p.search_text LIKE ${like} COLLATE NOCASE
        OR EXISTS (
          SELECT 1 FROM product_categories pc
          JOIN categories c ON c.id = pc.category_id AND c.enabled = 1
          WHERE pc.product_id = p.id
            AND (c.name LIKE ${like} COLLATE NOCASE OR c.slug LIKE ${like} COLLATE NOCASE)
        )
      )
    ORDER BY CASE WHEN p.name LIKE ${like} COLLATE NOCASE THEN 0 ELSE 1 END,
    CASE WHEN (
      ${sql.raw(sellableCitySql("v.id", String(input.cityId)))}
    ) > 0 THEN 0 ELSE 1 END,
    CASE WHEN EXISTS (SELECT 1 FROM product_images pi WHERE pi.product_id = p.id AND TRIM(COALESCE(pi.url, '')) != '') THEN 0 ELSE 1 END,
    p.name
    LIMIT ${input.limit}
  `).map(sanitizeProductCard);
}

function sanitizeProductCard(card: ProductCard & { shadeRequired?: number | boolean; shadePicker?: string }): ProductCard {
  return {
    ...card,
    comparePaise: consistentComparePaise(card.pricePaise, card.comparePaise),
    shadePicker: card.shadePicker || "",
    shadeRequired: Boolean(card.shadeRequired),
  };
}

export function relatedProducts(input: { cityId: number; productId: number; categoryName: string; name: string; brand?: string }) {
  bootstrap();
  const cacheKey = `${input.cityId}:${input.productId}`;
  const cached = relatedCache.get(cacheKey);
  if (cached) return cached;
  const haystack = `${input.categoryName} ${input.name}`;
  const rule = RELATED.find((row) => row.test.test(haystack));
  const seen = new Set<number>([input.productId]);
  const cards: (ProductCard & { reason: string })[] = [];
  const push = (card: ProductCard, reason: string) => {
    if (seen.has(card.id) || cards.length >= RELATED_LIMIT) return;
    seen.add(card.id);
    cards.push({ ...card, reason });
  };
  if (rule) {
    for (const pick of rule.picks) {
      const matches = relatedByTerm({ cityId: input.cityId, term: pick.q, seen, limit: 8 }).filter((card) => card.qty > 0 && !seen.has(card.id));
      const match = matches.find((card) => card.id !== input.productId);
      if (!match) continue;
      push(match, pick.reason);
      if (cards.length >= RELATED_LIMIT) {
        relatedCache.set(cacheKey, cards);
        return cards;
      }
    }
  }
  const { categoryIds, parentIds } = relatedCategoryIds(input.productId);
  const fill = (rows: ProductCard[], reason: string) => {
    for (const row of rows) {
      push(row, reason);
      if (cards.length >= RELATED_LIMIT) return;
    }
  };
  if (cards.length < RELATED_LIMIT && categoryIds.length) {
    fill(relatedFromIds({ cityId: input.cityId, productId: input.productId, seen, categoryIds, limit: RELATED_LIMIT }), "More from this category");
  }
  if (cards.length < RELATED_LIMIT && parentIds.length) {
    const siblingIds = descendantCategoryIds(parentIds);
    fill(relatedFromIds({ cityId: input.cityId, productId: input.productId, seen, categoryIds: siblingIds, limit: RELATED_LIMIT }), "More from this range");
  }
  if (cards.length < RELATED_LIMIT && (input.brand || "").trim()) {
    fill(relatedFromIds({ cityId: input.cityId, productId: input.productId, seen, brand: input.brand, limit: RELATED_LIMIT }), "More from this brand");
  }
  relatedCache.set(cacheKey, cards);
  return cards;
}

export function cartCount(cartId: string | null): number {
  if (!cartId) return 0;
  const row = one<{ n: number }>(sql`SELECT COALESCE(SUM(qty), 0) as n FROM cart_items WHERE cart_id = ${cartId}`);
  return row?.n || 0;
}
