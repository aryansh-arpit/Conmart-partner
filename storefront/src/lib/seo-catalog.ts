import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";
import {
  activeProductCounts,
  assignProductTitles,
  buildSitemap,
  parseTimestamp,
  type ProductTitleInput,
  type SitemapCategoryInput,
  type SitemapEntry,
  type SitemapPolicyInput,
  type SitemapProductInput,
} from "./seo";

export type ProductSeoRow = ProductTitleInput & {
  id: number;
  categorySlug: string | null;
  parentName: string | null;
  parentSlug: string | null;
  updatedAt: string | null;
};

type ColumnInfo = { name: string };

function timestampColumn(table: "products" | "categories"): "updated_at" | "created_at" | null {
  const rows = getSqlite().pragma(`table_info(${table})`) as ColumnInfo[];
  const names = new Set(rows.map((row) => row.name));
  if (names.has("updated_at")) return "updated_at";
  if (names.has("created_at")) return "created_at";
  return null;
}

function latestStamp(values: Array<string | null | undefined>): string | undefined {
  let best: { raw: string; time: number } | undefined;
  for (const value of values) {
    const date = parseTimestamp(value);
    if (!date || !value) continue;
    const time = date.getTime();
    if (!best || time > best.time) best = { raw: value.trim(), time };
  }
  return best?.raw;
}

export function categoryActiveCountMap(): Map<number, number> {
  bootstrap();
  const sqlite = getSqlite();
  const categories = sqlite.prepare("SELECT id, parent_id as parentId FROM categories WHERE enabled = 1").all() as {
    id: number;
    parentId: number | null;
  }[];
  const links = sqlite
    .prepare(
      `SELECT DISTINCT pc.product_id as productId, pc.category_id as categoryId
       FROM product_categories pc
       JOIN products p ON p.id = pc.product_id AND p.enabled = 1 AND p.deleted_at IS NULL
       JOIN categories c ON c.id = pc.category_id AND c.enabled = 1`,
    )
    .all() as { productId: number; categoryId: number }[];
  return activeProductCounts(categories, links);
}

export function categoryActiveProductCount(categoryId: number): number {
  return categoryActiveCountMap().get(categoryId) || 0;
}

export function productSeoRows(): ProductSeoRow[] {
  bootstrap();
  const sqlite = getSqlite();
  const stamp = timestampColumn("products");
  const stampSql = stamp ? `, p.${stamp} as updatedAt` : ", NULL as updatedAt";
  return sqlite
    .prepare(
      `SELECT p.id, p.slug, p.name, p.sku, p.brand, p.summary${stampSql},
        c.name as categoryName, c.slug as categorySlug,
        parent.name as parentName, parent.slug as parentSlug,
        v.size as size, v.grade as grade, v.name as variantName
      FROM products p
      LEFT JOIN categories c ON c.id = (
        SELECT c2.id FROM categories c2
        JOIN product_categories pc ON pc.category_id = c2.id
        WHERE pc.product_id = p.id AND c2.enabled = 1
        ORDER BY (c2.parent_id IS NOT NULL) DESC, c2.sort_order, c2.id
        LIMIT 1
      )
      LEFT JOIN categories parent ON parent.id = c.parent_id
      LEFT JOIN variants v ON v.id = (
        SELECT v2.id FROM variants v2
        WHERE v2.product_id = p.id AND v2.enabled = 1
        ORDER BY v2.id
        LIMIT 1
      )
      WHERE p.enabled = 1 AND p.deleted_at IS NULL`,
    )
    .all() as ProductSeoRow[];
}

export function productSeoIndex(): { rows: ProductSeoRow[]; bySlug: Map<string, ProductSeoRow>; titles: Map<string, string> } {
  const rows = productSeoRows();
  return { rows, bySlug: new Map(rows.map((row) => [row.slug, row])), titles: assignProductTitles(rows) };
}

export function loadSitemapEntries(): SitemapEntry[] {
  bootstrap();
  const sqlite = getSqlite();
  const productStamp = timestampColumn("products");
  const categoryStamp = timestampColumn("categories");
  const products = sqlite
    .prepare(
      `SELECT slug${productStamp ? `, ${productStamp} as updatedAt` : ", NULL as updatedAt"}
       FROM products WHERE enabled = 1 AND deleted_at IS NULL`,
    )
    .all() as SitemapProductInput[];
  const categories = sqlite
    .prepare(
      `SELECT id, slug, parent_id as parentId${categoryStamp ? `, ${categoryStamp} as updatedAt` : ", NULL as updatedAt"}
       FROM categories WHERE enabled = 1`,
    )
    .all() as { id: number; slug: string; parentId: number | null; updatedAt: string | null }[];
  const links = sqlite
    .prepare(
      `SELECT DISTINCT pc.product_id as productId, pc.category_id as categoryId
       FROM product_categories pc
       JOIN products p ON p.id = pc.product_id AND p.enabled = 1 AND p.deleted_at IS NULL
       JOIN categories c ON c.id = pc.category_id AND c.enabled = 1`,
    )
    .all() as { productId: number; categoryId: number }[];
  const counts = activeProductCounts(
    categories.map((category) => ({ id: category.id, parentId: category.parentId })),
    links,
  );
  let policies: SitemapPolicyInput[] = [];
  const cms = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'cms_pages'").get() as { name: string } | undefined;
  if (cms) {
    policies = sqlite.prepare("SELECT slug, updated_at as updatedAt FROM cms_pages").all() as SitemapPolicyInput[];
  }
  const categoryInputs: SitemapCategoryInput[] = categories.map((category) => ({
    slug: category.slug,
    activeProducts: counts.get(category.id) || 0,
    updatedAt: category.updatedAt,
  }));
  const stamps = [
    ...products.map((product) => product.updatedAt),
    ...categoryInputs.map((category) => category.updatedAt),
    ...policies.map((policy) => policy.updatedAt),
  ];
  const homepageUpdatedAt = latestStamp(stamps);
  const categoriesUpdatedAt = latestStamp(categoryInputs.map((category) => category.updatedAt));
  return buildSitemap({
    categories: categoryInputs,
    products,
    policies,
    homepageUpdatedAt,
    categoriesUpdatedAt,
  });
}
