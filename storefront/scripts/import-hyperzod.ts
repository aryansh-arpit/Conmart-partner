import fs from "node:fs";
import path from "node:path";
import { labeledValue, splitDescription } from "../src/lib/html";
import { slugify, uniqueSlug } from "../src/lib/slug";
import { rupeesToPaise } from "../src/lib/money";
import type { CatalogFile } from "../src/lib/catalog-types";

const TENANT = process.env.HYPERZOD_TENANT || "conmart.hyperzod.me";
const BASE = (process.env.HYPERZOD_API_BASE || "https://api.hyperzod.app").replace(/\/$/, "");

const GST_BY_CATEGORY: Record<string, number> = {
  "Cement & Binders": 2800,
};

type Translation = { key: string; locale: string; value: string };
type HzCategory = {
  id?: string;
  _id?: string;
  name?: string;
  sort_order?: number;
  status?: boolean;
  language_translation?: Translation[];
};
type HzImage = { file_url?: string; thumb_url?: string; is_cover?: boolean };
type HzProduct = {
  _id?: string;
  id?: string;
  sku?: string;
  name?: string;
  status?: boolean;
  is_featured?: boolean;
  in_stock?: boolean;
  product_inventory?: number;
  product_category?: string[];
  product_tags?: string[];
  product_images?: HzImage[];
  product_pricing?: { price_sell?: number; price_sell_compare?: number | null };
  language_translation?: Translation[];
  merchant_id?: string;
};

function translated(rows: Translation[] | undefined, key: string): string {
  const row = (rows || []).find((item) => item.key === key && item.value);
  return row?.value?.trim() || "";
}

function openingQty(inStock: boolean, inventory: number): number {
  if (!inStock) return 0;
  if (inventory > 1) return inventory;
  return 100;
}

async function getJson<T>(pathname: string): Promise<T> {
  const response = await fetch(`${BASE}${pathname}`, {
    headers: { accept: "application/json", "x-tenant": TENANT },
  });
  if (!response.ok) throw new Error(`${pathname} returned ${response.status}`);
  return (await response.json()) as T;
}

function sizeFromTags(tags: string[]): string {
  return (
    tags.find((tag) => /\d/.test(tag) && /(kg|g|mm|cm|ltr|litre|liter|\bl\b|ml|bag|pcs|inch|ft|sq)/i.test(tag)) ||
    ""
  );
}

function gradeFromTags(tags: string[]): string {
  return tags.find((tag) => /(grade|opc|ppc|fe\s?\d+)/i.test(tag)) || "";
}

async function main() {
  const first = await getJson<{
    data: { data: HzProduct[]; last_page: number; total: number };
  }>("/store/v1/catalog/products?page=1&per_page=100");
  const products: HzProduct[] = [...first.data.data];
  const last = first.data.last_page;
  for (let page = 2; page <= last; page += 1) {
    const next = await getJson<{ data: { data: HzProduct[] } }>(
      `/store/v1/catalog/products?page=${page}&per_page=100`,
    );
    products.push(...next.data.data);
  }
  const merchantId = products.find((product) => product.merchant_id)?.merchant_id;
  if (!merchantId) throw new Error("Hyperzod products did not include a merchant id");
  const categoryPayload = await getJson<{ data: HzCategory[] }>(
    `/store/v1/catalog/productCategories?merchant_id=${merchantId}`,
  );
  const usedSlugs = new Set<string>();
  const categories = (categoryPayload.data || [])
    .filter((category) => category.status !== false)
    .map((category) => {
      const name = category.name || translated(category.language_translation, "name") || "Category";
      return {
        hyperzodId: category._id || category.id || name,
        name,
        slug: uniqueSlug(name, usedSlugs),
        sortOrder: category.sort_order || 0,
        gstRateBps: GST_BY_CATEGORY[name] ?? 1800,
      };
    });
  const categoryGst = new Map(categories.map((category) => [category.hyperzodId, category.gstRateBps]));
  const categoryNames = new Map(categories.map((category) => [category.hyperzodId, category.name]));
  const productSlugs = new Set<string>();
  let faqCount = 0;
  const normalized = products
    .map((product) => {
      const name = product.name || translated(product.language_translation, "name");
      if (!name) return null;
      const rawHtml = translated(product.language_translation, "description");
      const split = splitDescription(rawHtml);
      if (split.faqs.length) faqCount += 1;
      const tags = product.product_tags || [];
      const summaryText = split.summary;
      const brand = labeledValue(summaryText, "Brand") || labeledValue(stripLite(rawHtml), "Brand");
      const sku = product.sku || "";
      const slug = uniqueSlug(sku ? `${name}-${sku}` : name, productSlugs);
      const images = (product.product_images || [])
        .filter((image) => image.file_url)
        .map((image, index) => ({
          url: image.file_url as string,
          thumbUrl: image.thumb_url || null,
          isCover: Boolean(image.is_cover) || index === 0,
        }));
      const price = product.product_pricing?.price_sell ?? 0;
      const compare = product.product_pricing?.price_sell_compare;
      const categoryIds = product.product_category || [];
      const gstRateBps = categoryIds.map((id) => categoryGst.get(id)).find((rate) => rate && rate !== 1800) || 1800;
      const inStock = product.in_stock !== false && product.status !== false;
      return {
        hyperzodId: product._id || product.id || slug,
        sku,
        name,
        slug,
        summary: summaryText,
        detailsHtml: split.detailsHtml || rawHtml,
        brand,
        size: sizeFromTags(tags),
        grade: gradeFromTags(tags),
        tags,
        pricePaise: rupeesToPaise(price),
        comparePaise: compare && compare > price ? rupeesToPaise(compare) : null,
        inStock,
        openingQty: openingQty(inStock, Number(product.product_inventory || 0)),
        featured: Boolean(product.is_featured),
        enabled: product.status !== false,
        categoryIds,
        images,
        faqs: split.faqs,
        gstRateBps,
        weightGrams: 0,
        searchText: [name, brand, sku, ...tags, ...categoryIds.map((id) => categoryNames.get(id) || "")]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      };
    })
    .filter((product): product is NonNullable<typeof product> => Boolean(product));

  const file: CatalogFile = {
    fetchedAt: new Date().toISOString(),
    source: `${BASE}/store/v1/catalog/products`,
    tenant: TENANT,
    categories,
    products: normalized,
  };
  const out = path.join(process.cwd(), "data", "catalog.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(file));
  console.log(
    `Wrote ${normalized.length} products and ${categories.length} categories to ${out} (${fs.statSync(out).size} bytes). FAQ products: ${faqCount}. API total: ${first.data.total}.`,
  );
}

function stripLite(html: string): string {
  return html.replace(/<[^>]+>/g, " ");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
