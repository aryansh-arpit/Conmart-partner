import { getSqlite, nowIso } from "./db";
import { setStoreInventory } from "./admin-stock";
import { returnStock } from "./checkout";
import { assignRider, closePendingRiderOffers } from "./delivery";
import { syncFromCommerce } from "./order-status-sync";
import { scheduleRiderHooterStop, scheduleStaffHooterStop } from "./fcm-hooter";
import { istDay, parseRupees, startOfIstDay } from "./money";
import { opsAfterOrderCancelled } from "./ops/reservations";
import { gstFromInclusive } from "./pricing";
import { allSettings } from "./settings";
import { uniqueSlug } from "./slug";
import { importCatalogRows } from "./tabular";

export const LOW_STOCK_QTY = 5;
export const ORDER_TABS = ["all", "placed", "confirmed", "packing", "dispatched", "out_for_delivery", "delivered", "cancelled"] as const;
export type OrderTab = (typeof ORDER_TABS)[number];

export function addIstDays(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00+05:30`);
  date.setUTCDate(date.getUTCDate() + amount);
  return istDay(date);
}

function validDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(new Date(`${value}T12:00:00+05:30`).getTime());
}

export type RangePreset = "today" | "7" | "30" | "custom";

export function periodBounds(preset: string, from: string, to: string, now = new Date()) {
  const today = istDay(now);
  let startDay = today;
  let endExclusive = addIstDays(today, 1);
  let used: RangePreset = "today";
  if (preset === "7") {
    startDay = addIstDays(today, -6);
    used = "7";
  } else if (preset === "30") {
    startDay = addIstDays(today, -29);
    used = "30";
  } else if (preset === "custom" && validDay(from) && validDay(to) && from <= to) {
    startDay = from;
    endExclusive = addIstDays(to, 1);
    used = "custom";
  }
  const start = new Date(startOfIstDay(startDay));
  const end = new Date(startOfIstDay(endExclusive));
  const lengthMs = Math.max(86400000, end.getTime() - start.getTime());
  return {
    preset: used,
    from: startDay,
    to: addIstDays(endExclusive, -1),
    start,
    end,
    prevStart: new Date(start.getTime() - lengthMs),
    prevEnd: start,
  };
}

export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function adjustPaise(pricePaise: number, percent: number): number {
  if (!Number.isFinite(pricePaise) || !Number.isFinite(percent)) return 0;
  return Math.max(0, Math.round((pricePaise * (100 + percent)) / 100));
}

export function likeContains(raw: string): string {
  const cleaned = raw.trim().slice(0, 60).replace(/[\\%_]/g, (char) => `\\${char}`);
  return `%${cleaned}%`;
}

export function safeAdminPath(value: unknown): string | null {
  const raw = String(value || "");
  if (!raw.startsWith("/admin") || raw.startsWith("//") || raw.includes("\\") || raw.includes("\n")) return null;
  try {
    const url = new URL(raw, "http://local");
    if (!url.pathname.startsWith("/admin")) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

export function adminHref(path: string, current: Record<string, string | number | undefined | null>, patch: Record<string, string | number | undefined | null> = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...current, ...patch })) {
    if (value == null || value === "") continue;
    if ((value === 0 || value === "0") && key !== "city" && key !== "store") continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export type CategoryRow = { id: number; parentId: number | null; name: string; slug: string; sort: number; gst: number; enabled: number; imageUrl: string | null; description: string };
export type CategoryNode = CategoryRow & { depth: number; children: CategoryNode[] };

export function descendantIds(rows: { id: number; parentId: number | null }[], root: number): number[] {
  const children = new Map<number, number[]>();
  for (const row of rows) {
    if (!row.parentId) continue;
    const list = children.get(row.parentId) || [];
    list.push(row.id);
    children.set(row.parentId, list);
  }
  const out: number[] = [];
  const stack = [root];
  const seen = new Set<number>();
  while (stack.length) {
    const id = stack.pop();
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    for (const child of children.get(id) || []) stack.push(child);
  }
  return out;
}

export function parentCreatesCycle(rows: { id: number; parentId: number | null }[], id: number, parentId: number | null): boolean {
  if (!parentId) return false;
  if (parentId === id) return true;
  const parents = new Map(rows.map((row) => [row.id, row.parentId]));
  let cursor: number | null = parentId;
  const seen = new Set<number>();
  while (cursor) {
    if (cursor === id || seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = parents.get(cursor) ?? null;
  }
  return false;
}

export function buildCategoryTree(rows: CategoryRow[]): CategoryNode[] {
  const nodes = new Map<number, CategoryNode>();
  for (const row of rows) nodes.set(row.id, { ...row, depth: 0, children: [] });
  const roots: CategoryNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent && parent.id !== node.id) parent.children.push(node);
    else roots.push(node);
  }
  const sortNodes = (list: CategoryNode[], depth: number) => {
    list.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    for (const node of list) {
      node.depth = depth;
      sortNodes(node.children, depth + 1);
    }
  };
  sortNodes(roots, 0);
  return roots;
}

export function flattenCategoryTree(nodes: CategoryNode[]): CategoryNode[] {
  const out: CategoryNode[] = [];
  const walk = (list: CategoryNode[]) => {
    for (const node of list) {
      out.push(node);
      walk(node.children);
    }
  };
  walk(nodes);
  return out;
}

export type CatalogPreviewLine = { line: number; sku: string; name: string; action: "create" | "update" | "error"; message: string };
export type CatalogPreview = { lines: CatalogPreviewLine[]; create: number; update: number; errors: number };

export function previewCatalogRows(rows: Record<string, string>[], existingSkus: Iterable<string>): CatalogPreview {
  const seen = new Set(existingSkus);
  const lines: CatalogPreviewLine[] = [];
  let create = 0;
  let update = 0;
  let errors = 0;
  rows.forEach((row, index) => {
    const sku = (row.sku || row.product_sku || "").trim();
    const name = (row.name || row.product_name || "").trim();
    const price = parseRupees(row.price || row.price_inr || "");
    if (!name || price == null) {
      errors += 1;
      lines.push({ line: index + 2, sku, name, action: "error", message: "Name and price are required." });
      return;
    }
    const action = sku && seen.has(sku) ? "update" : "create";
    if (sku) seen.add(sku);
    if (action === "create") create += 1;
    else update += 1;
    lines.push({ line: index + 2, sku, name, action, message: action === "create" ? "Create" : "Update" });
  });
  return { lines, create, update, errors };
}

export function assertImportStore(storeId: number): { id: number; slug: string; cityId: number; name: string } | null {
  if (!Number.isInteger(storeId) || storeId <= 0) return null;
  const row = getSqlite().prepare(`SELECT id, slug, city_id as cityId, name FROM stores WHERE id = ?`).get(storeId) as
    | { id: number; slug: string; cityId: number; name: string }
    | undefined;
  return row || null;
}

export function saveImportPreview(input: { staffId: number | null; storeId: number; cityId: number; filename: string; rows: Record<string, string>[] }) {
  const store = assertImportStore(input.storeId);
  if (!store) return { ok: false as const, error: "Choose a store. Import never assumes a city." };
  const skus = (getSqlite().prepare(`SELECT sku FROM products WHERE sku != ''`).all() as { sku: string }[]).map((row) => row.sku);
  const preview = previewCatalogRows(input.rows, skus);
  const inserted = getSqlite()
    .prepare(
      `INSERT INTO admin_import_runs (staff_id, store_id, city_id, filename, status, created_count, updated_count, error_count, summary, payload, created_at)
       VALUES (?, ?, ?, ?, 'preview', ?, ?, ?, '', ?, ?)`,
    )
    .run(input.staffId, store.id, input.cityId || store.cityId, input.filename.slice(0, 180), preview.create, preview.update, preview.errors, JSON.stringify(input.rows), nowIso());
  return { ok: true as const, id: Number(inserted.lastInsertRowid), preview, store };
}

export function loadImportRun(id: number) {
  const row = getSqlite()
    .prepare(
      `SELECT id, staff_id as staffId, store_id as storeId, city_id as cityId, filename, status, payload, created_at as createdAt,
              created_count as createdCount, updated_count as updatedCount, error_count as errorCount, summary
       FROM admin_import_runs WHERE id = ?`,
    )
    .get(id) as
    | {
        id: number;
        staffId: number | null;
        storeId: number | null;
        cityId: number | null;
        filename: string;
        status: string;
        payload: string;
        createdAt: string;
        createdCount: number;
        updatedCount: number;
        errorCount: number;
        summary: string;
      }
    | undefined;
  if (!row) return null;
  let rows: Record<string, string>[] = [];
  try {
    const parsed = JSON.parse(row.payload) as unknown;
    if (Array.isArray(parsed)) rows = parsed.filter((item) => item && typeof item === "object") as Record<string, string>[];
  } catch {
    rows = [];
  }
  const skus = (getSqlite().prepare(`SELECT sku FROM products WHERE sku != ''`).all() as { sku: string }[]).map((item) => item.sku);
  const store = row.storeId ? assertImportStore(row.storeId) : null;
  return { ...row, rows, preview: previewCatalogRows(rows, skus), store };
}

export function listImportRuns() {
  return getSqlite()
    .prepare(
      `SELECT r.id, r.filename, r.status, r.created_count as createdCount, r.updated_count as updatedCount, r.error_count as errorCount,
              r.summary, r.created_at as createdAt, r.store_id as storeId, COALESCE(s.name, '') as storeName
       FROM admin_import_runs r LEFT JOIN stores s ON s.id = r.store_id
       ORDER BY r.id DESC LIMIT 20`,
    )
    .all() as {
    id: number;
    filename: string;
    status: string;
    createdCount: number;
    updatedCount: number;
    errorCount: number;
    summary: string;
    createdAt: string;
    storeId: number | null;
    storeName: string;
  }[];
}

export function commitImportRun(id: number) {
  const loaded = loadImportRun(id);
  if (!loaded) return { ok: false as const, error: "That import was not found." };
  if (loaded.status === "committed") return { ok: false as const, error: "This file was already imported." };
  if (!loaded.store) return { ok: false as const, error: "Choose a store before importing." };
  const valid = loaded.rows.filter((_, index) => loaded.preview.lines[index]?.action !== "error");
  if (!valid.length) {
    getSqlite().prepare(`UPDATE admin_import_runs SET error_count = ?, summary = ? WHERE id = ?`).run(loaded.preview.errors, "No valid rows.", id);
    return { ok: false as const, error: "Every row has an error. Nothing was imported.", preview: loaded.preview };
  }
  const result = importCatalogRows(valid, loaded.store.id);
  const summary = `Created ${result.created}, updated ${result.updated}, skipped ${loaded.preview.errors}, grouped ${result.grouped}.`;
  getSqlite()
    .prepare(`UPDATE admin_import_runs SET status = 'committed', created_count = ?, updated_count = ?, error_count = ?, summary = ? WHERE id = ?`)
    .run(result.created, result.updated, result.errors.length + loaded.preview.errors, summary, id);
  return { ok: true as const, ...result, skipped: loaded.preview.errors, store: loaded.store, productIds: result.productIds };
}

export type ProductListQuery = {
  q: string;
  categoryId: number;
  stock: string;
  enabled: string;
  images: string;
  sort: string;
  page: number;
  perPage: number;
  cityId: number;
  storeId: number;
  archived: boolean;
};

export type AdminProductRow = {
  id: number;
  name: string;
  sku: string;
  brand: string;
  enabled: number;
  variantId: number;
  price: number;
  qty: number;
  image: string | null;
  category: string | null;
};

function productOrder(sort: string): string {
  if (sort === "price_asc") return "price ASC, name COLLATE NOCASE";
  if (sort === "price_desc") return "price DESC, name COLLATE NOCASE";
  if (sort === "stock") return "qty ASC, name COLLATE NOCASE";
  if (sort === "newest") return "id DESC";
  return "name COLLATE NOCASE, id";
}

function scopedQtySql(storeId: number, cityId: number): string {
  if (storeId) return `(SELECT COALESCE(SUM(i.qty), 0) FROM inventory i WHERE i.variant_id = v.id AND i.store_id = @store)`;
  if (cityId) return `(SELECT COALESCE(SUM(i.qty), 0) FROM inventory i JOIN stores s ON s.id = i.store_id WHERE i.variant_id = v.id AND s.city_id = @city)`;
  return `(SELECT COALESCE(SUM(i.qty), 0) FROM inventory i WHERE i.variant_id = v.id)`;
}

function scopedPriceSql(cityId: number): string {
  if (!cityId) return `v.price_paise`;
  return `COALESCE((SELECT cp.price_paise FROM city_prices cp WHERE cp.variant_id = v.id AND cp.city_id = @city), v.price_paise)`;
}

export function listAdminProducts(query: ProductListQuery): { rows: AdminProductRow[]; total: number; page: number; perPage: number } {
  const perPage = query.perPage === 50 ? 50 : 25;
  const page = Math.max(1, query.page || 1);
  const sqlite = getSqlite();
  const params: Record<string, string | number> = {
    city: query.cityId || 0,
    store: query.storeId || 0,
    q: query.q.trim(),
    like: likeContains(query.q),
    low: LOW_STOCK_QTY,
    limit: perPage,
    offset: (page - 1) * perPage,
  };
  const filters = [`${query.archived ? "p.deleted_at IS NOT NULL" : "p.deleted_at IS NULL"}`];
  if (query.q.trim()) filters.push(`(p.name LIKE @like ESCAPE '\\' OR p.sku LIKE @like ESCAPE '\\' OR p.brand LIKE @like ESCAPE '\\' OR v.sku LIKE @like ESCAPE '\\')`);
  if (query.enabled === "on") filters.push("p.enabled = 1");
  if (query.enabled === "off") filters.push("p.enabled = 0");
  if (query.images === "missing") filters.push("NOT EXISTS (SELECT 1 FROM product_images pi WHERE pi.product_id = p.id)");
  if (query.categoryId) {
    const cats = sqlite.prepare(`SELECT id, parent_id as parentId FROM categories`).all() as { id: number; parentId: number | null }[];
    const ids = descendantIds(cats, query.categoryId);
    if (ids.length) {
      ids.forEach((id, index) => {
        params[`cat${index}`] = id;
      });
      filters.push(`EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id IN (${ids.map((_, index) => `@cat${index}`).join(", ")}))`);
    } else filters.push("0");
  }
  let stockSql = "1";
  if (query.stock === "out") stockSql = "qty <= 0";
  else if (query.stock === "low") stockSql = "qty > 0 AND qty <= @low";
  else if (query.stock === "in") stockSql = "qty > @low";
  const body = `
    FROM (
      SELECT p.id, p.name, p.sku, p.brand, p.enabled, v.id as variantId,
        ${scopedPriceSql(query.cityId)} as price,
        ${scopedQtySql(query.storeId, query.cityId)} as qty,
        (SELECT COALESCE(pi.thumb_url, pi.url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_cover DESC, pi.sort_order, pi.id LIMIT 1) as image,
        (SELECT c.name FROM categories c JOIN product_categories pc ON pc.category_id = c.id WHERE pc.product_id = p.id ORDER BY c.parent_id IS NULL, c.name LIMIT 1) as category
      FROM products p
      JOIN variants v ON v.id = (SELECT id FROM variants WHERE product_id = p.id ORDER BY id LIMIT 1)
      WHERE ${filters.join(" AND ")}
    ) listed
    WHERE ${stockSql}`;
  const total = (sqlite.prepare(`SELECT COUNT(*) as n ${body}`).get(params) as { n: number }).n;
  const rows = sqlite.prepare(`SELECT * ${body} ORDER BY ${productOrder(query.sort)} LIMIT @limit OFFSET @offset`).all(params) as AdminProductRow[];
  return { rows, total, page, perPage };
}

export function setProductEnabled(id: number, enabled: boolean) {
  getSqlite().prepare(`UPDATE products SET enabled = ? WHERE id = ?`).run(enabled ? 1 : 0, id);
}

export function setVariantPrice(variantId: number, cityId: number, pricePaise: number) {
  if (!Number.isInteger(pricePaise) || pricePaise < 0) throw new Error("Enter a valid price.");
  const sqlite = getSqlite();
  if (cityId > 0) {
    const existing = sqlite.prepare(`SELECT 1 as hit FROM city_prices WHERE variant_id = ? AND city_id = ?`).get(variantId, cityId);
    if (existing) sqlite.prepare(`UPDATE city_prices SET price_paise = ? WHERE variant_id = ? AND city_id = ?`).run(pricePaise, variantId, cityId);
    else sqlite.prepare(`INSERT INTO city_prices (variant_id, city_id, price_paise) VALUES (?, ?, ?)`).run(variantId, cityId, pricePaise);
    return;
  }
  sqlite.prepare(`UPDATE variants SET price_paise = ? WHERE id = ?`).run(pricePaise, variantId);
}

export function archiveProducts(ids: number[]): number {
  const sqlite = getSqlite();
  const stamp = nowIso();
  const update = sqlite.prepare(`UPDATE products SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`);
  let count = 0;
  const run = () => {
    for (const id of ids) {
      if (!Number.isInteger(id) || id <= 0) continue;
      count += update.run(stamp, id).changes;
    }
    return count;
  };
  if (sqlite.inTransaction) return run();
  return sqlite.transaction(run).immediate();
}

export function restoreProducts(ids: number[]): number {
  const sqlite = getSqlite();
  const update = sqlite.prepare(`UPDATE products SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL`);
  let count = 0;
  for (const id of ids) {
    if (!Number.isInteger(id) || id <= 0) continue;
    count += update.run(id).changes;
  }
  return count;
}

export type BulkEditInput = {
  ids: number[];
  op: string;
  gstPercent?: number;
  percent?: number;
  categoryId?: number;
  cityId?: number;
};

export function bulkEditProducts(input: BulkEditInput): { updated: number; error?: string } {
  const ids = [...new Set(input.ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (!ids.length) return { updated: 0, error: "Select at least one product." };
  const sqlite = getSqlite();
  if (input.op === "enable" || input.op === "disable") {
    const flag = input.op === "enable" ? 1 : 0;
    const update = sqlite.prepare(`UPDATE products SET enabled = ? WHERE id = ? AND deleted_at IS NULL`);
    let updated = 0;
    sqlite.transaction(() => {
      for (const id of ids) updated += update.run(flag, id).changes;
    }).immediate();
    return { updated };
  }
  if (input.op === "archive") return { updated: archiveProducts(ids) };
  if (input.op === "gst") {
    const percent = Number(input.gstPercent);
    if (!Number.isFinite(percent) || percent < 0 || percent > 40) return { updated: 0, error: "GST percent must be between 0 and 40." };
    const bps = Math.round(percent * 100);
    const update = sqlite.prepare(`UPDATE products SET gst_rate_bps = ? WHERE id = ?`);
    let updated = 0;
    sqlite.transaction(() => {
      for (const id of ids) updated += update.run(bps, id).changes;
    }).immediate();
    return { updated };
  }
  if (input.op === "category") {
    const categoryId = Number(input.categoryId);
    const category = sqlite.prepare(`SELECT id FROM categories WHERE id = ?`).get(categoryId);
    if (!category) return { updated: 0, error: "Choose a category." };
    let updated = 0;
    sqlite.transaction(() => {
      const del = sqlite.prepare(`DELETE FROM product_categories WHERE product_id = ?`);
      const ins = sqlite.prepare(`INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)`);
      for (const id of ids) {
        if (!sqlite.prepare(`SELECT id FROM products WHERE id = ?`).get(id)) continue;
        del.run(id);
        ins.run(id, categoryId);
        updated += 1;
      }
    }).immediate();
    return { updated };
  }
  if (input.op === "price") {
    const percent = Number(input.percent);
    if (!Number.isFinite(percent) || percent < -90 || percent > 500) return { updated: 0, error: "Price adjustment must be between -90% and 500%." };
    const cityId = Number(input.cityId) || 0;
    let updated = 0;
    sqlite.transaction(() => {
      for (const id of ids) {
        const variants = sqlite.prepare(`SELECT id, price_paise as price FROM variants WHERE product_id = ?`).all(id) as { id: number; price: number }[];
        if (!variants.length) continue;
        for (const variant of variants) {
          if (cityId) {
            const current = sqlite.prepare(`SELECT price_paise as price FROM city_prices WHERE variant_id = ? AND city_id = ?`).get(variant.id, cityId) as { price: number } | undefined;
            setVariantPrice(variant.id, cityId, adjustPaise(current?.price ?? variant.price, percent));
          } else {
            sqlite.prepare(`UPDATE variants SET price_paise = ? WHERE id = ?`).run(adjustPaise(variant.price, percent), variant.id);
            const cities = sqlite.prepare(`SELECT city_id as cityId, price_paise as price FROM city_prices WHERE variant_id = ?`).all(variant.id) as { cityId: number; price: number }[];
            for (const city of cities) sqlite.prepare(`UPDATE city_prices SET price_paise = ? WHERE variant_id = ? AND city_id = ?`).run(adjustPaise(city.price, percent), variant.id, city.cityId);
          }
        }
        updated += 1;
      }
    }).immediate();
    return { updated };
  }
  return { updated: 0, error: "Choose a bulk action." };
}

function uniqueCopySku(base: string, used: Set<string>): string {
  const root = (base || "SKU").replace(/\s+/g, "-").slice(0, 40) || "SKU";
  let candidate = `${root}-COPY`;
  let n = 2;
  while (used.has(candidate)) {
    candidate = `${root}-COPY-${n}`;
    n += 1;
  }
  used.add(candidate);
  return candidate;
}

export function duplicateProduct(productId: number): { id: number; sku: string } {
  const sqlite = getSqlite();
  const product = sqlite.prepare(`SELECT * FROM products WHERE id = ?`).get(productId) as Record<string, unknown> | undefined;
  if (!product) throw new Error("Product not found.");
  return sqlite.transaction(() => {
    const slugs = new Set((sqlite.prepare(`SELECT slug FROM products`).all() as { slug: string }[]).map((row) => row.slug));
    const skus = new Set(
      (sqlite.prepare(`SELECT sku FROM products WHERE sku != '' UNION SELECT sku FROM variants WHERE sku != ''`).all() as { sku: string }[]).map((row) => row.sku),
    );
    const sku = uniqueCopySku(String(product.sku || product.name || "SKU"), skus);
    const slug = uniqueSlug(`${String(product.name)} ${sku}`, slugs);
    const inserted = sqlite
      .prepare(
        `INSERT INTO products (slug, sku, name, summary, details_html, brand, unit, enabled, featured, gst_rate_bps, weight_grams, search_text, hsn, listing, custom_config, location_flag, min_order_qty, max_order_qty, shade_picker, shade_required)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        slug,
        sku,
        `${product.name} copy`,
        product.summary,
        product.details_html,
        product.brand,
        product.unit,
        product.enabled,
        0,
        product.gst_rate_bps,
        product.weight_grams,
        `${product.name} copy ${sku} ${product.brand || ""}`.toLowerCase(),
        product.hsn,
        product.listing,
        product.custom_config,
        product.location_flag,
        product.min_order_qty,
        product.max_order_qty,
        product.shade_picker || "",
        product.shade_required ? 1 : 0,
      );
    const id = Number(inserted.lastInsertRowid);
    for (const row of sqlite.prepare(`SELECT category_id as categoryId FROM product_categories WHERE product_id = ?`).all(productId) as { categoryId: number }[]) {
      sqlite.prepare(`INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)`).run(id, row.categoryId);
    }
    for (const image of sqlite.prepare(`SELECT url, thumb_url as thumb, sort_order as sortOrder, is_cover as isCover FROM product_images WHERE product_id = ? ORDER BY sort_order, id`).all(productId) as { url: string; thumb: string | null; sortOrder: number; isCover: number }[]) {
      sqlite.prepare(`INSERT INTO product_images (product_id, url, thumb_url, sort_order, is_cover) VALUES (?, ?, ?, ?, ?)`).run(id, image.url, image.thumb, image.sortOrder, image.isCover);
    }
    for (const facet of sqlite.prepare(`SELECT facet_key as key, facet_value as value FROM product_facets WHERE product_id = ?`).all(productId) as { key: string; value: string }[]) {
      sqlite.prepare(`INSERT INTO product_facets (product_id, facet_key, facet_value) VALUES (?, ?, ?)`).run(id, facet.key, facet.value);
    }
    for (const faq of sqlite.prepare(`SELECT question, answer, sort_order as sortOrder FROM faqs WHERE product_id = ?`).all(productId) as { question: string; answer: string; sortOrder: number }[]) {
      sqlite.prepare(`INSERT INTO faqs (product_id, question, answer, sort_order) VALUES (?, ?, ?, ?)`).run(id, faq.question, faq.answer, faq.sortOrder);
    }
    for (const variant of sqlite.prepare(`SELECT * FROM variants WHERE product_id = ? ORDER BY id`).all(productId) as Record<string, unknown>[]) {
      const variantSku = uniqueCopySku(String(variant.sku || sku), skus);
      const created = sqlite
        .prepare(`INSERT INTO variants (product_id, sku, name, brand, size, grade, price_paise, compare_paise, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, variantSku, variant.name, variant.brand, variant.size, variant.grade, variant.price_paise, variant.compare_paise, variant.enabled);
      const variantId = Number(created.lastInsertRowid);
      for (const price of sqlite.prepare(`SELECT city_id as cityId, price_paise as price FROM city_prices WHERE variant_id = ?`).all(variant.id) as { cityId: number; price: number }[]) {
        sqlite.prepare(`INSERT INTO city_prices (variant_id, city_id, price_paise) VALUES (?, ?, ?)`).run(variantId, price.cityId, price.price);
      }
    }
    return { id, sku };
  }).immediate();
}

export function moveProductImage(productId: number, imageId: number, direction: "up" | "down") {
  const sqlite = getSqlite();
  const images = sqlite.prepare(`SELECT id FROM product_images WHERE product_id = ? ORDER BY sort_order, id`).all(productId) as { id: number }[];
  const index = images.findIndex((image) => image.id === imageId);
  const swap = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || swap < 0 || swap >= images.length) return;
  const ordered = images.map((image) => image.id);
  const [moved] = ordered.splice(index, 1);
  ordered.splice(swap, 0, moved);
  const update = sqlite.prepare(`UPDATE product_images SET sort_order = ? WHERE id = ? AND product_id = ?`);
  ordered.forEach((id, sort) => update.run(sort, id, productId));
}

export function setCoverImage(productId: number, imageId: number) {
  const sqlite = getSqlite();
  sqlite.prepare(`UPDATE product_images SET is_cover = 0 WHERE product_id = ?`).run(productId);
  sqlite.prepare(`UPDATE product_images SET is_cover = 1 WHERE product_id = ? AND id = ?`).run(productId, imageId);
}

export function deleteProductImage(productId: number, imageId: number) {
  const sqlite = getSqlite();
  sqlite.prepare(`DELETE FROM product_images WHERE product_id = ? AND id = ?`).run(productId, imageId);
  const cover = sqlite.prepare(`SELECT id FROM product_images WHERE product_id = ? AND is_cover = 1 LIMIT 1`).get(productId);
  if (!cover) {
    const first = sqlite.prepare(`SELECT id FROM product_images WHERE product_id = ? ORDER BY sort_order, id LIMIT 1`).get(productId) as { id: number } | undefined;
    if (first) sqlite.prepare(`UPDATE product_images SET is_cover = 1 WHERE id = ?`).run(first.id);
  }
}

export function saveCategoryRecord(input: {
  id: number;
  name: string;
  slug: string;
  description: string;
  parentId: number | null;
  sortOrder: number;
  gstRateBps: number;
  enabled: boolean;
  imageUrl: string | null;
  applyGst: boolean;
}): { ok: true; id: number } | { ok: false; error: string } {
  const name = input.name.trim();
  if (!name) return { ok: false, error: "Name is required." };
  const sqlite = getSqlite();
  const rows = sqlite.prepare(`SELECT id, parent_id as parentId FROM categories`).all() as { id: number; parentId: number | null }[];
  if (input.parentId && !rows.some((row) => row.id === input.parentId)) return { ok: false, error: "That parent category does not exist." };
  if (input.id && parentCreatesCycle(rows, input.id, input.parentId)) return { ok: false, error: "A category cannot sit inside itself." };
  const slugs = new Set(rows.length ? (sqlite.prepare(`SELECT id, slug FROM categories`).all() as { id: number; slug: string }[]).filter((row) => row.id !== input.id).map((row) => row.slug) : []);
  const slug = uniqueSlug(input.slug.trim() || name, slugs);
  if (input.id) {
    const current = sqlite.prepare(`SELECT image_url as imageUrl FROM categories WHERE id = ?`).get(input.id) as { imageUrl: string | null } | undefined;
    if (!current) return { ok: false, error: "Category not found." };
    sqlite
      .prepare(`UPDATE categories SET name = ?, slug = ?, description = ?, parent_id = ?, sort_order = ?, gst_rate_bps = ?, enabled = ?, image_url = ? WHERE id = ?`)
      .run(name, slug, input.description, input.parentId, input.sortOrder, input.gstRateBps, input.enabled ? 1 : 0, input.imageUrl ?? current.imageUrl, input.id);
    if (input.applyGst) sqlite.prepare(`UPDATE products SET gst_rate_bps = ? WHERE id IN (SELECT product_id FROM product_categories WHERE category_id = ?)`).run(input.gstRateBps, input.id);
    return { ok: true, id: input.id };
  }
  const inserted = sqlite
    .prepare(`INSERT INTO categories (slug, name, description, image_url, sort_order, enabled, parent_id, gst_rate_bps) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(slug, name, input.description, input.imageUrl, input.sortOrder, input.enabled ? 1 : 0, input.parentId, input.gstRateBps);
  return { ok: true, id: Number(inserted.lastInsertRowid) };
}

export type OrderListQuery = {
  tab: string;
  q: string;
  from: string;
  to: string;
  cityId: number;
  storeId: number;
  payment: string;
  paymentStatus: string;
  page: number;
  perPage: number;
};

const TAB_SQL: Record<OrderTab, string> = {
  all: "1",
  placed: "o.status = 'placed'",
  confirmed: "o.status = 'confirmed' AND COALESCE(f.status, '') NOT IN ('picking', 'picked', 'packed')",
  packing: "(o.status IN ('packing', 'packed') OR (o.status = 'confirmed' AND COALESCE(f.status, '') IN ('picking', 'picked', 'packed')))",
  dispatched: "o.status IN ('dispatched', 'picked_up')",
  out_for_delivery: "o.status = 'out_for_delivery'",
  delivered: "o.status = 'delivered'",
  cancelled: "o.status = 'cancelled'",
};

function orderTab(value: string): OrderTab {
  return (ORDER_TABS as readonly string[]).includes(value) ? (value as OrderTab) : "all";
}

function orderFilters(query: OrderListQuery) {
  const params: Record<string, string | number> = {
    city: query.cityId || 0,
    store: query.storeId || 0,
    q: query.q.trim(),
    like: likeContains(query.q),
  };
  const filters = ["(@city = 0 OR o.city_id = @city)", "(@store = 0 OR o.store_id = @store)"];
  if (query.q.trim()) {
    filters.push(`(o.number LIKE @like ESCAPE '\\' OR o.guest_phone LIKE @like ESCAPE '\\' OR o.guest_name LIKE @like ESCAPE '\\' OR EXISTS (SELECT 1 FROM customers cu WHERE cu.id = o.customer_id AND (cu.phone LIKE @like ESCAPE '\\' OR cu.name LIKE @like ESCAPE '\\')))`);
  }
  if (validDay(query.from) && validDay(query.to) && query.from <= query.to) {
    params.start = startOfIstDay(query.from);
    params.end = startOfIstDay(addIstDays(query.to, 1));
    filters.push("o.created_at >= @start AND o.created_at < @end");
  }
  if (query.payment === "cod") filters.push("o.payment_method = 'cod'");
  if (query.payment === "online") filters.push("o.payment_method != 'cod'");
  if (["pending", "paid", "collected", "refunded", "partially_refunded", "failed"].includes(query.paymentStatus)) {
    params.pay = query.paymentStatus;
    filters.push("o.payment_status = @pay");
  }
  return { params, where: filters.join(" AND ") };
}

const ORDER_FROM = `
  FROM orders o
  JOIN cities c ON c.id = o.city_id
  LEFT JOIN stores s ON s.id = o.store_id
  LEFT JOIN riders dr ON dr.id = o.delivery_rider_id
  LEFT JOIN staff sr ON sr.id = o.rider_id
  LEFT JOIN ops_fulfilments f ON f.order_id = o.id
  LEFT JOIN customers cu ON cu.id = o.customer_id`;

export type AdminOrderRow = {
  id: number;
  number: string;
  status: string;
  total: number;
  name: string;
  phone: string;
  paymentMethod: string;
  paymentStatus: string;
  isTest: number;
  createdAt: string;
  city: string;
  store: string | null;
  rider: string;
};

export function orderCounts(query: OrderListQuery) {
  const { params, where } = orderFilters(query);
  const row = getSqlite()
    .prepare(
      `SELECT COUNT(*) as allCount,
        SUM(CASE WHEN o.status = 'placed' THEN 1 ELSE 0 END) as placed,
        SUM(CASE WHEN o.status = 'confirmed' AND COALESCE(f.status, '') NOT IN ('picking', 'picked', 'packed') THEN 1 ELSE 0 END) as confirmed,
        SUM(CASE WHEN o.status IN ('packing', 'packed') OR (o.status = 'confirmed' AND COALESCE(f.status, '') IN ('picking', 'picked', 'packed')) THEN 1 ELSE 0 END) as packing,
        SUM(CASE WHEN o.status IN ('dispatched', 'picked_up') THEN 1 ELSE 0 END) as dispatched,
        SUM(CASE WHEN o.status = 'out_for_delivery' THEN 1 ELSE 0 END) as out_for_delivery,
        SUM(CASE WHEN o.status = 'delivered' THEN 1 ELSE 0 END) as delivered,
        SUM(CASE WHEN o.status = 'cancelled' THEN 1 ELSE 0 END) as cancelled
       ${ORDER_FROM} WHERE ${where}`,
    )
    .get(params) as Record<OrderTab, number> & { allCount: number };
  return {
    all: row.allCount || 0,
    placed: row.placed || 0,
    confirmed: row.confirmed || 0,
    packing: row.packing || 0,
    dispatched: row.dispatched || 0,
    out_for_delivery: row.out_for_delivery || 0,
    delivered: row.delivered || 0,
    cancelled: row.cancelled || 0,
  };
}

const ORDER_SELECT = `SELECT o.id, o.number, o.status, o.total_paise as total, COALESCE(NULLIF(o.guest_name, ''), cu.name, '') as name,
  COALESCE(NULLIF(o.guest_phone, ''), cu.phone, '') as phone, o.payment_method as paymentMethod, o.payment_status as paymentStatus,
  o.is_test as isTest, o.created_at as createdAt, c.name as city, s.name as store, COALESCE(dr.name, sr.name, '') as rider`;

export function listAdminOrders(query: OrderListQuery) {
  const perPage = query.perPage === 50 ? 50 : 25;
  const page = Math.max(1, query.page || 1);
  const tab = orderTab(query.tab);
  const { params, where } = orderFilters(query);
  params.limit = perPage;
  params.offset = (page - 1) * perPage;
  const filtered = `${where} AND (${TAB_SQL[tab]})`;
  const total = (getSqlite().prepare(`SELECT COUNT(*) as n ${ORDER_FROM} WHERE ${filtered}`).get(params) as { n: number }).n;
  const rows = getSqlite().prepare(`${ORDER_SELECT} ${ORDER_FROM} WHERE ${filtered} ORDER BY o.id DESC LIMIT @limit OFFSET @offset`).all(params) as AdminOrderRow[];
  return { rows, total, page, perPage, tab, counts: orderCounts(query) };
}

export function exportAdminOrders(query: OrderListQuery) {
  const tab = orderTab(query.tab);
  const { params, where } = orderFilters(query);
  return getSqlite().prepare(`${ORDER_SELECT} ${ORDER_FROM} WHERE ${where} AND (${TAB_SQL[tab]}) ORDER BY o.id DESC LIMIT 10000`).all(params) as AdminOrderRow[];
}

export function globalAdminSearch(raw: string, scope: { cityId: number; storeId: number }) {
  const term = raw.trim().slice(0, 60);
  if (term.length < 2) return { products: [], orders: [], customers: [] };
  const like = likeContains(term);
  const sqlite = getSqlite();
  const products = sqlite
    .prepare(
      `SELECT p.id, p.name, p.sku, p.brand FROM products p
       WHERE p.deleted_at IS NULL AND (p.name LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\' OR p.brand LIKE ? ESCAPE '\\')
       ORDER BY p.name LIMIT 8`,
    )
    .all(like, like, like) as { id: number; name: string; sku: string; brand: string }[];
  const orders = sqlite
    .prepare(
      `SELECT o.id, o.number, o.guest_name as name, o.guest_phone as phone, o.status
       FROM orders o
       WHERE (? = 0 OR o.city_id = ?) AND (? = 0 OR o.store_id = ?)
         AND (o.number LIKE ? ESCAPE '\\' OR o.guest_phone LIKE ? ESCAPE '\\' OR o.guest_name LIKE ? ESCAPE '\\')
       ORDER BY o.id DESC LIMIT 8`,
    )
    .all(scope.cityId, scope.cityId, scope.storeId, scope.storeId, like, like, like) as { id: number; number: string; name: string; phone: string; status: string }[];
  const customers = sqlite
    .prepare(
      `SELECT id, name, phone FROM customers
       WHERE phone LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\'
       ORDER BY id DESC LIMIT 8`,
    )
    .all(like, like) as { id: number; name: string; phone: string | null }[];
  return { products, orders, customers };
}

export type ScopeMetrics = { sales: number; orders: number; aov: number; cancelled: number; customers: number; codOrders: number; codSales: number; onlineOrders: number; onlineSales: number };

function metricsBetween(start: string, end: string, cityId: number, storeId: number): ScopeMetrics {
  const sqlite = getSqlite();
  const params = { start, end, city: cityId, store: storeId };
  const scope = `(@city = 0 OR city_id = @city) AND (@store = 0 OR store_id = @store)`;
  const sales = sqlite
    .prepare(
      `SELECT COUNT(*) as orders, COALESCE(SUM(total_paise), 0) as sales,
        SUM(CASE WHEN payment_method = 'cod' THEN 1 ELSE 0 END) as codOrders,
        COALESCE(SUM(CASE WHEN payment_method = 'cod' THEN total_paise ELSE 0 END), 0) as codSales,
        SUM(CASE WHEN payment_method != 'cod' THEN 1 ELSE 0 END) as onlineOrders,
        COALESCE(SUM(CASE WHEN payment_method != 'cod' THEN total_paise ELSE 0 END), 0) as onlineSales
       FROM orders WHERE created_at >= @start AND created_at < @end AND status != 'cancelled' AND COALESCE(is_test, 0) = 0 AND ${scope}`,
    )
    .get(params) as { orders: number; sales: number; codOrders: number; codSales: number; onlineOrders: number; onlineSales: number };
  const cancelled = (sqlite.prepare(`SELECT COUNT(*) as n FROM orders WHERE created_at >= @start AND created_at < @end AND status = 'cancelled' AND COALESCE(is_test, 0) = 0 AND ${scope}`).get(params) as { n: number }).n;
  const customers = (
    sqlite
      .prepare(
        `SELECT COUNT(*) as n FROM customers cu
         WHERE cu.created_at >= @start AND cu.created_at < @end
           AND (@city = 0 OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = cu.id AND o.city_id = @city AND COALESCE(o.is_test, 0) = 0 AND (@store = 0 OR o.store_id = @store)))`,
      )
      .get(params) as { n: number }
  ).n;
  return {
    sales: sales.sales || 0,
    orders: sales.orders || 0,
    aov: sales.orders ? Math.round(sales.sales / sales.orders) : 0,
    cancelled,
    customers,
    codOrders: sales.codOrders || 0,
    codSales: sales.codSales || 0,
    onlineOrders: sales.onlineOrders || 0,
    onlineSales: sales.onlineSales || 0,
  };
}

export function loadDashboard(input: { preset: string; from: string; to: string; cityId: number; storeId: number; now?: Date }) {
  const bounds = periodBounds(input.preset, input.from, input.to, input.now);
  const current = metricsBetween(bounds.start.toISOString(), bounds.end.toISOString(), input.cityId, input.storeId);
  const previous = metricsBetween(bounds.prevStart.toISOString(), bounds.prevEnd.toISOString(), input.cityId, input.storeId);
  const sqlite = getSqlite();
  const scope = `AND (@city = 0 OR o.city_id = @city) AND (@store = 0 OR o.store_id = @store)`;
  const params = { start: bounds.start.toISOString(), end: bounds.end.toISOString(), city: input.cityId, store: input.storeId, low: LOW_STOCK_QTY };
  const openOrders = (
    sqlite
      .prepare(`SELECT COUNT(*) as n FROM orders o WHERE o.status IN ('placed', 'confirmed', 'packing', 'packed', 'dispatched', 'picked_up', 'out_for_delivery') AND COALESCE(o.is_test, 0) = 0 ${scope}`)
      .get(params) as { n: number }
  ).n;
  const stock = sqlite
    .prepare(
      `SELECT
        SUM(CASE WHEN qty <= 0 THEN 1 ELSE 0 END) as outOfStock,
        SUM(CASE WHEN qty > 0 AND qty <= @low THEN 1 ELSE 0 END) as lowStock
       FROM (
         SELECT ${scopedQtySql(input.storeId, input.cityId)} as qty
         FROM products p
         JOIN variants v ON v.id = (SELECT id FROM variants WHERE product_id = p.id ORDER BY id LIMIT 1)
         WHERE p.deleted_at IS NULL AND p.enabled = 1
       )`,
    )
    .get(params) as { outOfStock: number | null; lowStock: number | null };
  const trendRows = sqlite
    .prepare(`SELECT created_at as createdAt, total_paise as total FROM orders o WHERE o.created_at >= @start AND o.created_at < @end AND o.status != 'cancelled' AND COALESCE(o.is_test, 0) = 0 ${scope}`)
    .all(params) as { createdAt: string; total: number }[];
  const days: string[] = [];
  for (let day = bounds.from; day <= bounds.to; day = addIstDays(day, 1)) days.push(day);
  const trend = days.map((day) => {
    const matched = trendRows.filter((row) => istDay(new Date(row.createdAt)) === day);
    return { day: day.slice(5), sales: matched.reduce((sum, row) => sum + row.total, 0), orders: matched.length };
  });
  const topProducts = sqlite
    .prepare(
      `SELECT oi.name as name, SUM(oi.qty) as qty, SUM(oi.unit_paise * oi.qty) as sales
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.created_at >= @start AND o.created_at < @end AND o.status != 'cancelled' AND COALESCE(o.is_test, 0) = 0 ${scope}
       GROUP BY oi.name ORDER BY sales DESC LIMIT 8`,
    )
    .all(params) as { name: string; qty: number; sales: number }[];
  const topCategories = sqlite
    .prepare(
      `SELECT name, SUM(qty) as qty, SUM(sales) as sales FROM (
         SELECT oi.qty as qty, oi.unit_paise * oi.qty as sales,
           COALESCE((SELECT c.name FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = v.product_id ORDER BY c.parent_id IS NULL, c.name LIMIT 1), 'Uncategorised') as name
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN variants v ON v.id = oi.variant_id
         WHERE o.created_at >= @start AND o.created_at < @end AND o.status != 'cancelled' AND COALESCE(o.is_test, 0) = 0 ${scope}
       ) GROUP BY name ORDER BY sales DESC LIMIT 8`,
    )
    .all(params) as { name: string; qty: number; sales: number }[];
  const cities = sqlite
    .prepare(
      `SELECT c.name as name, COUNT(*) as orders, COALESCE(SUM(o.total_paise), 0) as sales
       FROM orders o JOIN cities c ON c.id = o.city_id
       WHERE o.created_at >= @start AND o.created_at < @end AND o.status != 'cancelled' AND COALESCE(o.is_test, 0) = 0 ${scope}
       GROUP BY c.id ORDER BY sales DESC`,
    )
    .all(params) as { name: string; orders: number; sales: number }[];
  return {
    ...bounds,
    current,
    previous,
    change: {
      sales: percentChange(current.sales, previous.sales),
      orders: percentChange(current.orders, previous.orders),
      aov: percentChange(current.aov, previous.aov),
      cancelled: percentChange(current.cancelled, previous.cancelled),
      customers: percentChange(current.customers, previous.customers),
    },
    openOrders,
    lowStock: stock.lowStock || 0,
    outOfStock: stock.outOfStock || 0,
    trend,
    topProducts,
    topCategories,
    cities,
  };
}

export function cancelOrderRecord(orderId: number, actor: string, reason: string): { ok: true; restored: boolean } | { ok: false; error: string } {
  const trimmed = reason.trim().slice(0, 300);
  if (!trimmed) return { ok: false, error: "Add a cancel reason." };
  const sqlite = getSqlite();
  try {
    const pendingRider = sqlite.prepare(`SELECT delivery_rider_id as riderId, assignment_attempt as attempt, delivery_status as deliveryStatus, status FROM orders WHERE id = ?`).get(orderId) as
      | { riderId: number | null; attempt: number; deliveryStatus: string; status: string }
      | undefined;
    const result = sqlite.transaction(() => {
      const order = sqlite.prepare(`SELECT id, status, store_id as storeId, coupon_code as couponCode, COALESCE(stock_deducted, 1) as stockDeducted FROM orders WHERE id = ?`).get(orderId) as
        | { id: number; status: string; storeId: number | null; couponCode: string | null; stockDeducted: number }
        | undefined;
      if (!order) return { ok: false as const, error: "Order not found." };
      if (order.status === "cancelled" || order.status === "delivered") return { ok: false as const, error: "That order can no longer be cancelled." };
      const fulfilment = sqlite.prepare(`SELECT status FROM ops_fulfilments WHERE order_id = ?`).get(orderId) as { status: string } | undefined;
      const dispatched = fulfilment?.status === "dispatched";
      if (!dispatched && order.storeId && order.stockDeducted) {
        const items = sqlite.prepare(`SELECT variant_id as variantId, qty FROM order_items WHERE order_id = ?`).all(orderId) as { variantId: number | null; qty: number }[];
        returnStock(order.storeId, items);
      }
      if (order.couponCode) sqlite.prepare(`UPDATE coupons SET used_count = CASE WHEN used_count > 0 THEN used_count - 1 ELSE 0 END WHERE code = ?`).run(order.couponCode);
      const now = nowIso();
      const updated = sqlite.prepare(`UPDATE orders SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ? AND status = ?`).run(trimmed, now, orderId, order.status);
      if (updated.changes !== 1) return { ok: false as const, error: "That order changed. Refresh and try again." };
      closePendingRiderOffers(orderId, now);
      try {
        const { stampTrackingExpiry } = require("./delivery") as typeof import("./delivery");
        stampTrackingExpiry(orderId);
      } catch {
        /* tracking expiry is additive */
      }
      sqlite.prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'cancelled', ?, ?, ?)`).run(orderId, trimmed, actor.slice(0, 120), now);
      try {
        const { reverseCommission } = require("./kaarigar") as typeof import("./kaarigar");
        reverseCommission(orderId, "Cancelled");
      } catch {
        /* kaarigar ledger is additive */
      }
      syncFromCommerce(orderId, { actor, note: trimmed, source: "commerce" });
      try {
        opsAfterOrderCancelled(orderId, actor);
      } catch (error) {
        console.error("ops cancel hook failed", error);
      }
      return { ok: true as const, restored: !dispatched && Boolean(order.storeId) };
    }).immediate();
    if (result.ok) {
      if (pendingRider?.riderId) {
        scheduleRiderHooterStop(orderId, pendingRider.riderId, "cancelled", pendingRider.attempt || undefined);
      }
      scheduleStaffHooterStop(orderId, "cancelled");
      try {
        const { settleCancelledOrderMoney } = require("./refunds") as typeof import("./refunds");
        settleCancelledOrderMoney(orderId, actor);
      } catch (error) {
        console.error("wallet cancel settle failed", error);
      }
    }
    return result;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not cancel." };
  }
}

export function assignDeliveryPartner(orderId: number, riderId: number, actor: string) {
  return assignRider(orderId, riderId, actor, "manual");
}

export function updateOrderAddress(orderId: number, input: { address: string; area: string; landmark: string; pincode: string }, actor: string) {
  const address = input.address.trim().slice(0, 300);
  const pincode = input.pincode.replace(/\D/g, "");
  if (!address) return { ok: false as const, error: "Address is required." };
  if (!/^[1-9]\d{5}$/.test(pincode)) return { ok: false as const, error: "Enter a 6-digit pincode." };
  const now = nowIso();
  const updated = getSqlite()
    .prepare(`UPDATE orders SET address_line = ?, area = ?, landmark = ?, pincode = ?, updated_at = ? WHERE id = ?`)
    .run(address, input.area.trim().slice(0, 120), input.landmark.trim().slice(0, 120), pincode, now, orderId);
  if (!updated.changes) return { ok: false as const, error: "Order not found." };
  getSqlite().prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'address', ?, ?, ?)`).run(orderId, "Delivery address updated", actor.slice(0, 120), now);
  return { ok: true as const };
}

export function updateOrderNote(orderId: number, note: string, actor: string) {
  const now = nowIso();
  const updated = getSqlite().prepare(`UPDATE orders SET note = ?, updated_at = ? WHERE id = ?`).run(note.trim().slice(0, 500), now, orderId);
  if (!updated.changes) return { ok: false as const, error: "Order not found." };
  getSqlite().prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'note', ?, ?, ?)`).run(orderId, "Internal note updated", actor.slice(0, 120), now);
  return { ok: true as const };
}

export function orderTimeline(orderId: number) {
  const sqlite = getSqlite();
  const commerce = sqlite.prepare(`SELECT created_at as at, status, note, actor FROM order_events WHERE order_id = ?`).all(orderId) as { at: string; status: string; note: string; actor: string }[];
  let delivery: { at: string; status: string; note: string; actor: string }[] = [];
  try {
    delivery = sqlite.prepare(`SELECT created_at as at, status, note, actor FROM delivery_events WHERE order_id = ?`).all(orderId) as { at: string; status: string; note: string; actor: string }[];
  } catch {
    delivery = [];
  }
  return [...commerce, ...delivery].sort((a, b) => a.at.localeCompare(b.at));
}

export function listDeliveryRiders(cityId: number) {
  return getSqlite()
    .prepare(`SELECT id, name, vehicle_type as vehicleType, online, COALESCE(is_test, 0) as isTest FROM riders WHERE active = 1 AND city_id = ? ORDER BY name`)
    .all(cityId) as { id: number; name: string; vehicleType: string; online: number; isTest: number }[];
}

export function ensureInvoiceNumber(orderId: number, now = new Date()): string {
  const sqlite = getSqlite();
  return sqlite.transaction(() => {
    const row = sqlite.prepare(`SELECT invoice_number as n FROM orders WHERE id = ?`).get(orderId) as { n: string | null } | undefined;
    if (!row) throw new Error("Order not found.");
    if (row.n) return row.n;
    const current = sqlite.prepare(`SELECT value FROM settings WHERE key = 'invoice_seq'`).get() as { value: string } | undefined;
    const seq = (Number(current?.value || 0) || 0) + 1;
    const year = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", year: "2-digit" }).format(now);
    const number = `CM${year}${String(seq).padStart(5, "0")}`;
    if (current) sqlite.prepare(`UPDATE settings SET value = ? WHERE key = 'invoice_seq'`).run(String(seq));
    else sqlite.prepare(`INSERT INTO settings (key, value) VALUES ('invoice_seq', ?)`).run(String(seq));
    const claimed = sqlite
      .prepare(`UPDATE orders SET invoice_number = ?, invoice_issued_at = ? WHERE id = ? AND (invoice_number IS NULL OR invoice_number = '')`)
      .run(number, now.toISOString(), orderId);
    if (claimed.changes !== 1) {
      const again = sqlite.prepare(`SELECT invoice_number as n FROM orders WHERE id = ?`).get(orderId) as { n: string };
      return again.n;
    }
    return number;
  }).immediate();
}

export function normalizeStateCode(code: string | null | undefined): string {
  const digits = String(code || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.slice(-2).padStart(2, "0");
}

export function isIntraState(sellerCode: string | null | undefined, placeCode: string | null | undefined): boolean {
  const seller = normalizeStateCode(sellerCode);
  const place = normalizeStateCode(placeCode) || seller;
  if (!seller || !place) return true;
  return seller === place;
}

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function wordsUnder100(value: number): string {
  if (value < 20) return ONES[value];
  const ten = Math.floor(value / 10);
  const one = value % 10;
  return one ? `${TENS[ten]} ${ONES[one]}` : TENS[ten];
}

function wordsUnder1000(value: number): string {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  return [hundreds ? `${ONES[hundreds]} hundred` : "", rest ? wordsUnder100(rest) : ""].filter(Boolean).join(" ");
}

function indianWords(value: number): string {
  if (value === 0) return "zero";
  const crore = Math.floor(value / 10000000);
  const lakh = Math.floor((value % 10000000) / 100000);
  const thousand = Math.floor((value % 100000) / 1000);
  const rest = value % 1000;
  return [
    crore ? `${wordsUnder1000(crore)} crore` : "",
    lakh ? `${wordsUnder100(lakh)} lakh` : "",
    thousand ? `${wordsUnder100(thousand)} thousand` : "",
    rest ? wordsUnder1000(rest) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function inrInWords(paise: number): string {
  const safe = Math.max(0, Math.round(paise));
  const rupees = Math.floor(safe / 100);
  const paisa = safe % 100;
  const title = (value: string) => value.replace(/\b\w/g, (char) => char.toUpperCase());
  let text = `Rupees ${title(indianWords(rupees))}`;
  if (paisa) text += ` And ${title(indianWords(paisa))} Paise`;
  return `${text} Only`;
}

export function gstSplitFor(inclusivePaise: number, rateBps: number, intraState: boolean) {
  const tax = gstFromInclusive(Math.max(0, inclusivePaise), Math.max(0, rateBps));
  const taxablePaise = Math.max(0, inclusivePaise) - tax;
  if (!intraState) return { taxablePaise, cgstPaise: 0, sgstPaise: 0, igstPaise: tax };
  const cgstPaise = Math.floor(tax / 2);
  return { taxablePaise, cgstPaise, sgstPaise: tax - cgstPaise, igstPaise: 0 };
}

export type InvoiceLine = {
  name: string;
  sku: string;
  hsn: string;
  qty: number;
  ratePaise: number;
  taxablePaise: number;
  gstRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
};

export function buildInvoice(input: {
  items: { name: string; sku: string; hsn: string; qty: number; unitPaise: number; gstRateBps: number }[];
  discountPaise: number;
  deliveryPaise: number;
  deliveryGstBps: number;
  intraState: boolean;
}) {
  const goods = input.items.filter((item) => item.qty > 0);
  const subtotalPaise = goods.reduce((sum, item) => sum + item.unitPaise * item.qty, 0);
  const discountPaise = Math.max(0, Math.min(input.discountPaise || 0, subtotalPaise));
  const net = subtotalPaise - discountPaise;
  let allocated = 0;
  const lines: InvoiceLine[] = goods.map((item, index) => {
    const gross = item.unitPaise * item.qty;
    const share = index === goods.length - 1 ? net - allocated : subtotalPaise ? Math.round((gross * net) / subtotalPaise) : 0;
    allocated += share;
    const tax = gstSplitFor(share, item.gstRateBps, input.intraState);
    return { name: item.name, sku: item.sku, hsn: item.hsn || "", qty: item.qty, ratePaise: item.unitPaise, gstRateBps: item.gstRateBps, totalPaise: share, ...tax };
  });
  if (input.deliveryPaise > 0) {
    const tax = gstSplitFor(input.deliveryPaise, input.deliveryGstBps, input.intraState);
    lines.push({ name: "Delivery", sku: "", hsn: "", qty: 1, ratePaise: input.deliveryPaise, gstRateBps: input.deliveryGstBps, totalPaise: input.deliveryPaise, ...tax });
  }
  const grandPaise = lines.reduce((sum, line) => sum + line.totalPaise, 0);
  return {
    lines,
    subtotalPaise,
    discountPaise,
    taxablePaise: lines.reduce((sum, line) => sum + line.taxablePaise, 0),
    cgstPaise: lines.reduce((sum, line) => sum + line.cgstPaise, 0),
    sgstPaise: lines.reduce((sum, line) => sum + line.sgstPaise, 0),
    igstPaise: lines.reduce((sum, line) => sum + line.igstPaise, 0),
    grandPaise,
    intraState: input.intraState,
    words: inrInWords(grandPaise),
  };
}

export function loadInvoice(orderId: number) {
  const sqlite = getSqlite();
  const order = sqlite
    .prepare(
      `SELECT o.id, o.number, o.invoice_number as invoiceNumber, o.invoice_issued_at as issuedAt, o.guest_name as guestName, o.guest_phone as guestPhone,
              o.gstin, o.address_line as addressLine, o.area, o.landmark, o.pincode, o.subtotal_paise as subtotalPaise, o.discount_paise as discountPaise,
              o.delivery_paise as deliveryPaise, o.total_paise as totalPaise, COALESCE(o.wallet_paid_paise, 0) as walletPaidPaise, o.created_at as createdAt, o.is_test as isTest, o.payment_method as paymentMethod,
              COALESCE(o.delivery_fee_waived_paise, 0) as deliveryFeeWaivedPaise, COALESCE(o.delivery_fee_waiver_reason, '') as deliveryFeeWaiverReason,
              o.delivery_fee_waived_at as deliveryFeeWaivedAt, COALESCE(o.delivery_fee_original_paise, o.delivery_paise) as deliveryFeeOriginalPaise,
              c.name as cityName, c.state_code as stateCode, o.store_id as storeId
       FROM orders o JOIN cities c ON c.id = o.city_id WHERE o.id = ?`,
    )
    .get(orderId) as
    | {
        id: number;
        number: string;
        invoiceNumber: string;
        issuedAt: string | null;
        guestName: string;
        guestPhone: string;
        gstin: string;
        addressLine: string;
        area: string;
        landmark: string;
        pincode: string;
        subtotalPaise: number;
        discountPaise: number;
        deliveryPaise: number;
        totalPaise: number;
        walletPaidPaise: number;
        createdAt: string;
        isTest: number;
        paymentMethod: string;
        deliveryFeeWaivedPaise: number;
        deliveryFeeWaiverReason: string;
        deliveryFeeWaivedAt: string | null;
        deliveryFeeOriginalPaise: number;
        cityName: string;
        stateCode: string | null;
        storeId: number | null;
      }
    | undefined;
  if (!order) return null;
  const items = sqlite
    .prepare(
      `SELECT oi.name, oi.sku, oi.qty, oi.unit_paise as unitPaise, oi.gst_rate_bps as gstRateBps,
              COALESCE(NULLIF(oi.hsn, ''), p.hsn, '') as hsn,
              COALESCE(oi.shade_code, '') as shadeCode, COALESCE(oi.shade_name, '') as shadeName, COALESCE(oi.shade_hex, '') as shadeHex
       FROM order_items oi
       LEFT JOIN variants v ON v.id = oi.variant_id
       LEFT JOIN products p ON p.id = v.product_id
       WHERE oi.order_id = ? ORDER BY oi.id`,
    )
    .all(orderId) as { name: string; sku: string; qty: number; unitPaise: number; gstRateBps: number; hsn: string; shadeCode: string; shadeName: string; shadeHex: string }[];
  const settings = allSettings();
  const intraState = isIntraState(settings.state_code, order.stateCode);
  const invoice = buildInvoice({
    items: items.map((item) => ({
      ...item,
      name: item.shadeCode ? `${item.name} · Shade: ${item.shadeCode} ${item.shadeName}` : item.name,
    })),
    discountPaise: order.discountPaise,
    deliveryPaise: Math.max(0, (order.deliveryFeeOriginalPaise || order.deliveryPaise) - (order.deliveryFeeWaivedPaise || 0)),
    deliveryGstBps: Number(settings.delivery_gst_bps || 1800) || 0,
    intraState,
  });
  const gstPending = !(settings.gstin || "").trim();
  return {
    order: { ...order, invoiceNumber: order.invoiceNumber || "" },
    items,
    invoice,
    settings,
    intraState,
    gstPending,
    gstPendingMessage: gstPending ? "GST invoice will be available once billing details are finalised" : "",
  };
}

function pdfEscape(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, "?").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export function textPdf(lines: string[]): Buffer {
  const source = lines.length ? lines : [""];
  const chunks: string[][] = [];
  for (let index = 0; index < source.length; index += 46) chunks.push(source.slice(index, index + 46));
  const objects = new Map<number, string>();
  objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>");
  let next = 3;
  const pageIds: number[] = [];
  for (const chunk of chunks) {
    const pageId = next++;
    const contentId = next++;
    pageIds.push(pageId);
    const commands = ["BT", "/F1 10 Tf", "14 TL", "40 800 Td"];
    chunk.forEach((line, index) => commands.push(index === 0 ? `(${pdfEscape(line)}) Tj` : `T* (${pdfEscape(line)}) Tj`));
    commands.push("ET");
    const stream = commands.join("\n");
    objects.set(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${next} 0 R >> >> >>`);
    objects.set(contentId, `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  const fontId = next;
  objects.set(fontId, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  objects.set(2, `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`);
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  const size = fontId;
  for (let id = 1; id <= size; id += 1) {
    offsets[id] = Buffer.byteLength(pdf);
    pdf += `${id} 0 obj\n${objects.get(id)}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${size + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let id = 1; id <= size; id += 1) pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${size + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}

export function invoicePdfLines(loaded: NonNullable<ReturnType<typeof loadInvoice>> | {
  order: NonNullable<ReturnType<typeof loadInvoice>>["order"];
  invoice: NonNullable<ReturnType<typeof loadInvoice>>["invoice"];
  settings: Record<string, string>;
  intraState?: boolean;
  gstPending?: boolean;
  gstPendingMessage?: string;
}, slip = false): string[] {
  const { order, invoice, settings } = loaded;
  const lines = [
    settings.legal_name || "Conmart",
    settings.address || "",
    `GSTIN ${settings.gstin || "Not set"}  ${settings.state_name || ""} (${settings.state_code || ""})`,
    loaded.gstPending && !slip ? loaded.gstPendingMessage || "" : "",
    slip ? "PACKING SLIP" : "TAX INVOICE",
    `Invoice ${order.invoiceNumber || "Not issued"}`,
    `Order ${order.number}${order.isTest ? " TEST" : ""}`,
    `Place of supply: ${order.cityName}`,
    `Bill to: ${order.guestName}`,
    `${order.addressLine}, ${order.area} ${order.landmark} ${order.pincode}`,
    `${order.guestPhone}${order.gstin ? `  GSTIN ${order.gstin}` : ""}`,
    "",
  ];
  if (slip) {
    for (const line of invoice.lines) {
      if (line.name === "Delivery") continue;
      lines.push(`${line.qty} x ${line.name}${line.sku ? ` (${line.sku})` : ""}`);
    }
    lines.push("", "Prices are not printed on the packing slip.");
    return lines;
  }
  const showTax = !loaded.gstPending && invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise > 0;
  if (showTax) lines.push(invoice.intraState ? "Tax split: CGST + SGST" : "Tax split: IGST");
  lines.push(showTax ? "Item | HSN | Qty | Rate | Taxable | CGST | SGST | IGST | Amount" : "Item | HSN | Qty | Rate | Taxable | Amount");
  for (const line of invoice.lines) {
    lines.push(
      showTax
        ? `${line.name} | ${line.hsn} | ${line.qty} | ${(line.ratePaise / 100).toFixed(2)} | ${(line.taxablePaise / 100).toFixed(2)} | ${(line.cgstPaise / 100).toFixed(2)} | ${(line.sgstPaise / 100).toFixed(2)} | ${(line.igstPaise / 100).toFixed(2)} | ${(line.totalPaise / 100).toFixed(2)}`
        : `${line.name} | ${line.hsn} | ${line.qty} | ${(line.ratePaise / 100).toFixed(2)} | ${(line.taxablePaise / 100).toFixed(2)} | ${(line.totalPaise / 100).toFixed(2)}`,
    );
  }
  lines.push("", `Taxable ${(invoice.taxablePaise / 100).toFixed(2)}`);
  if (showTax) lines.push(`CGST ${(invoice.cgstPaise / 100).toFixed(2)}  SGST ${(invoice.sgstPaise / 100).toFixed(2)}  IGST ${(invoice.igstPaise / 100).toFixed(2)}`);
  lines.push(`Grand total ${(invoice.grandPaise / 100).toFixed(2)}`);
  if ("deliveryFeeWaivedPaise" in order && order.deliveryFeeWaivedPaise) {
    lines.push(`Delivery fee waived${order.deliveryFeeWaiverReason === "late" ? " because the order is late" : ""}: original ${((order.deliveryFeeOriginalPaise || 0) / 100).toFixed(2)}, billed 0.00`);
  }
  if (order.walletPaidPaise) lines.push(`Paid from Conmart Wallet ₹${(order.walletPaidPaise / 100).toFixed(order.walletPaidPaise % 100 === 0 ? 0 : 2)}`);
  lines.push(invoice.words);
  return lines;
}

export const PHASE1_EXPORT_COLUMNS = [
  "sku",
  "variant_sku",
  "name",
  "variant_name",
  "category",
  "price",
  "compare_price",
  "summary",
  "details",
  "brand",
  "size",
  "grade",
  "image_urls",
  "in_stock",
  "qty",
  "gst_rate",
  "weight_grams",
  "faqs",
  "enabled",
  "hsn",
  "min_order_qty",
  "max_order_qty",
  "city",
  "store",
] as const;

export function catalogExportRows(input: { cityId: number; storeId: number; categoryId: number }) {
  const sqlite = getSqlite();
  const params: Record<string, number> = { city: input.cityId || 0, store: input.storeId || 0 };
  let categorySql = "1";
  if (input.categoryId) {
    const cats = sqlite.prepare(`SELECT id, parent_id as parentId FROM categories`).all() as { id: number; parentId: number | null }[];
    const ids = descendantIds(cats, input.categoryId);
    ids.forEach((id, index) => {
      params[`cat${index}`] = id;
    });
    categorySql = ids.length
      ? `EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id IN (${ids.map((_, index) => `@cat${index}`).join(", ")}))`
      : "0";
  }
  const cityName = input.cityId ? (sqlite.prepare(`SELECT name FROM cities WHERE id = ?`).get(input.cityId) as { name: string } | undefined)?.name || "" : "";
  const storeName = input.storeId ? (sqlite.prepare(`SELECT name FROM stores WHERE id = ?`).get(input.storeId) as { name: string } | undefined)?.name || "" : "";
  const rows = sqlite
    .prepare(
      `SELECT p.sku as sku, v.sku as variant_sku, p.name as name, v.name as variant_name,
        COALESCE((SELECT c.name FROM categories c JOIN product_categories pc ON pc.category_id = c.id WHERE pc.product_id = p.id ORDER BY c.parent_id IS NULL, c.name LIMIT 1), '') as category,
        printf('%.2f', ${scopedPriceSql(input.cityId)} / 100.0) as price,
        CASE WHEN v.compare_paise IS NULL THEN '' ELSE printf('%.2f', v.compare_paise / 100.0) END as compare_price,
        p.summary as summary, p.details_html as details, COALESCE(NULLIF(v.brand, ''), p.brand) as brand, v.size as size, v.grade as grade,
        COALESCE((SELECT group_concat(url, '|') FROM product_images pi WHERE pi.product_id = p.id), '') as image_urls,
        CASE WHEN ${scopedQtySql(input.storeId, input.cityId)} > 0 THEN 'true' ELSE 'false' END as in_stock,
        CAST(${scopedQtySql(input.storeId, input.cityId)} AS TEXT) as qty,
        printf('%.2f', p.gst_rate_bps / 100.0) as gst_rate,
        CAST(p.weight_grams AS TEXT) as weight_grams,
        '' as faqs,
        CASE WHEN p.enabled = 1 THEN 'true' ELSE 'false' END as enabled,
        p.hsn as hsn,
        CAST(COALESCE(p.min_order_qty, 1) AS TEXT) as min_order_qty,
        CASE WHEN p.max_order_qty IS NULL THEN '' ELSE CAST(p.max_order_qty AS TEXT) END as max_order_qty
       FROM products p
       JOIN variants v ON v.product_id = p.id
       WHERE p.deleted_at IS NULL AND ${categorySql}
       ORDER BY p.name, v.id`,
    )
    .all(params) as Record<string, string>[];
  return rows.map((row) => {
    const record: Record<string, string> = {};
    for (const key of PHASE1_EXPORT_COLUMNS) record[key] = key === "city" ? cityName : key === "store" ? storeName : String(row[key] ?? "");
    return record;
  });
}

export function minOrderQtyOf(value: number | null | undefined): number {
  return value != null && value > 0 ? value : 1;
}
