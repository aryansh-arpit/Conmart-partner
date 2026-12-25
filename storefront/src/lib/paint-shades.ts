import { getSqlite } from "./db";
import {
  ENAMEL_NAME_HINTS,
  ENAMEL_SKUS,
  STARTER_SHADES,
  TINT_NAME_HINTS,
  TINT_SKUS,
  inferPaintShadeConfig,
  type InferPaintShadeInput,
  type ShadeCatalog,
} from "./paint-shade-data";

export { inferPaintShadeConfig, type InferPaintShadeInput, type InferredPaintShadeConfig } from "./paint-shade-data";

export type ShadeChoice = {
  shadeId: number | null;
  shadeCode: string;
  shadeName: string;
  shadeHex: string;
};

export type ShadeCard = {
  id: number;
  shadeCode: string;
  shadeName: string;
  hex: string;
  family: string;
  popular: boolean;
  pricePaise: number;
  comparePaise: number | null;
  available: boolean;
};

export type ProductShadeView = {
  shadePicker: string;
  shadeRequired: boolean;
  shades: ShadeCard[];
};

const EMPTY: ShadeChoice = { shadeId: null, shadeCode: "", shadeName: "", shadeHex: "" };

function tableReady(): boolean {
  try {
    return Boolean(getSqlite().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'paint_shades'").get());
  } catch {
    return false;
  }
}

function columnReady(table: string, column: string): boolean {
  try {
    const rows = getSqlite().pragma(`table_info(${table})`) as { name: string }[];
    return rows.some((row) => row.name === column);
  } catch {
    return false;
  }
}

export function shadeLabel(code: string, name: string): string {
  const text = `${code} ${name}`.trim();
  return text ? `Shade: ${text}` : "";
}

export function normalizeShadeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

/** Idempotent starter shades plus Colour / enamel product flags. Safe on every boot. */
export function ensurePaintCatalog(): void {
  const sqlite = getSqlite();
  if (!tableReady() || !columnReady("products", "shade_picker")) return;
  const insert = sqlite.prepare(`
    INSERT INTO paint_shades (brand, catalog, shade_code, shade_name, hex, family, popular, enabled)
    VALUES ('Asian Paints', ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(brand, catalog, shade_code) DO UPDATE SET
      shade_name = excluded.shade_name,
      hex = excluded.hex,
      family = excluded.family,
      popular = excluded.popular,
      enabled = 1
  `);
  const tx = sqlite.transaction(() => {
    for (const shade of STARTER_SHADES) {
      insert.run(shade.catalog, shade.shadeCode, shade.shadeName, shade.hex, shade.family, shade.popular ? 1 : 0);
    }
    enableBySku(TINT_SKUS, "asian_paints_tint");
    enableBySku(ENAMEL_SKUS, "enamel_ready");
    enableByName(TINT_NAME_HINTS, "asian_paints_tint");
    enableByName(ENAMEL_NAME_HINTS, "enamel_ready");
    inferEmptyShadePickers();
  });
  tx();
}

function productCategoryNames(productId: number): string[] {
  return (
    getSqlite()
      .prepare(
        `SELECT c.name as name FROM categories c
         JOIN product_categories pc ON pc.category_id = c.id
         WHERE pc.product_id = ?`,
      )
      .all(productId) as { name: string }[]
  ).map((row) => row.name);
}

function inferEmptyShadePickers(): void {
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(`SELECT id, name, brand, shade_picker as shadePicker FROM products WHERE deleted_at IS NULL AND (shade_picker IS NULL OR shade_picker = '')`)
    .all() as { id: number; name: string; brand: string; shadePicker: string }[];
  const update = sqlite.prepare(`UPDATE products SET shade_picker = ?, shade_required = ? WHERE id = ? AND (shade_picker IS NULL OR shade_picker = '')`);
  for (const row of rows) {
    const inferred = inferPaintShadeConfig({
      name: row.name,
      brand: row.brand,
      categoryNames: productCategoryNames(row.id),
    });
    if (inferred.shadePicker) update.run(inferred.shadePicker, inferred.shadeRequired, row.id);
  }
}

/** Apply explicit shade columns or infer them when shade_picker is omitted. */
export function syncProductPaintShade(
  productId: number,
  explicit: { shadePicker?: string | null; shadeRequired?: InferPaintShadeInput["shadeRequired"]; preserveExisting?: boolean } = {},
): void {
  if (!columnReady("products", "shade_picker")) return;
  const sqlite = getSqlite();
  const row = sqlite
    .prepare(`SELECT name, brand, shade_picker as shadePicker, shade_required as shadeRequired FROM products WHERE id = ?`)
    .get(productId) as { name: string; brand: string; shadePicker: string; shadeRequired: number } | undefined;
  if (!row) return;
  const explicitPicker = String(explicit.shadePicker || "").trim();
  if (!explicitPicker && explicit.preserveExisting !== false && row.shadePicker) return;
  const inferred = inferPaintShadeConfig({
    name: row.name,
    brand: row.brand,
    categoryNames: productCategoryNames(productId),
    shadePicker: explicitPicker || undefined,
    shadeRequired: explicitPicker ? (explicit.shadeRequired ?? row.shadeRequired) : explicit.shadeRequired,
  });
  sqlite.prepare(`UPDATE products SET shade_picker = ?, shade_required = ? WHERE id = ?`).run(inferred.shadePicker || "", inferred.shadeRequired, productId);
}

function enableBySku(skus: readonly string[], picker: ShadeCatalog) {
  const sqlite = getSqlite();
  const find = sqlite.prepare(`
    SELECT p.id as id FROM products p
    LEFT JOIN variants v ON v.product_id = p.id
    WHERE p.sku = ? OR v.sku = ?
    LIMIT 1
  `);
  const update = sqlite.prepare(`UPDATE products SET shade_picker = ?, shade_required = 1 WHERE id = ?`);
  for (const sku of skus) {
    const row = find.get(sku, sku) as { id: number } | undefined;
    if (row) update.run(picker, row.id);
  }
}

function enableByName(hints: string[], picker: ShadeCatalog) {
  const sqlite = getSqlite();
  const update = sqlite.prepare(`UPDATE products SET shade_picker = ?, shade_required = 1 WHERE id = ? AND (shade_picker = '' OR shade_picker = ?)`);
  for (const hint of hints) {
    const rows = sqlite.prepare(`SELECT id, name FROM products WHERE name LIKE ? AND deleted_at IS NULL`).all(`%${hint}%`) as { id: number; name: string }[];
    for (const row of rows) {
      if (/base white/i.test(row.name)) continue;
      update.run(picker, row.id, picker);
    }
  }
}

export function productShadeMeta(productId: number): { shadePicker: string; shadeRequired: boolean } {
  if (!columnReady("products", "shade_picker")) return { shadePicker: "", shadeRequired: false };
  const row = getSqlite()
    .prepare(`SELECT shade_picker as shadePicker, shade_required as shadeRequired FROM products WHERE id = ?`)
    .get(productId) as { shadePicker: string; shadeRequired: number } | undefined;
  return { shadePicker: row?.shadePicker || "", shadeRequired: Boolean(row?.shadeRequired) };
}

export function listShadesForProduct(productId: number, fallbackPricePaise: number): ShadeCard[] {
  if (!tableReady()) return [];
  const meta = productShadeMeta(productId);
  if (!meta.shadePicker) return [];
  const rows = getSqlite()
    .prepare(
      `SELECT s.id, s.shade_code as shadeCode, s.shade_name as shadeName, s.hex, s.family, s.popular,
              psp.price_paise as pricePaise, psp.compare_paise as comparePaise, psp.available as available
       FROM paint_shades s
       LEFT JOIN paint_shade_prices psp ON psp.shade_id = s.id AND psp.product_id = ?
       WHERE s.catalog = ? AND s.enabled = 1
       ORDER BY s.popular DESC, s.family, s.shade_name`,
    )
    .all(productId, meta.shadePicker) as {
    id: number;
    shadeCode: string;
    shadeName: string;
    hex: string;
    family: string;
    popular: number;
    pricePaise: number | null;
    comparePaise: number | null;
    available: number | null;
  }[];
  return rows.map((row) => ({
    id: row.id,
    shadeCode: row.shadeCode,
    shadeName: row.shadeName,
    hex: row.hex,
    family: row.family,
    popular: Boolean(row.popular),
    pricePaise: row.pricePaise ?? fallbackPricePaise,
    comparePaise: row.comparePaise,
    available: row.available == null ? true : Boolean(row.available),
  }));
}

export function productShadeView(productId: number, fallbackPricePaise: number): ProductShadeView {
  const meta = productShadeMeta(productId);
  return {
    shadePicker: meta.shadePicker,
    shadeRequired: meta.shadeRequired,
    shades: meta.shadePicker ? listShadesForProduct(productId, fallbackPricePaise) : [],
  };
}

export function resolveShadeChoice(input: {
  productId: number;
  shadeId?: number | null;
  shadeCode?: string | null;
  shadeName?: string | null;
  shadeHex?: string | null;
}): { ok: true; shade: ShadeChoice; unitPaise?: number; comparePaise?: number | null } | { ok: false; error: string } {
  const meta = productShadeMeta(input.productId);
  if (!meta.shadePicker) return { ok: true, shade: EMPTY };
  const sqlite = getSqlite();
  const code = normalizeShadeCode(input.shadeCode || "");
  let row:
    | { id: number; shadeCode: string; shadeName: string; hex: string; catalog: string }
    | undefined;
  if (input.shadeId) {
    row = sqlite
      .prepare(`SELECT id, shade_code as shadeCode, shade_name as shadeName, hex, catalog FROM paint_shades WHERE id = ? AND enabled = 1`)
      .get(input.shadeId) as typeof row;
  }
  if (!row && code) {
    row = sqlite
      .prepare(
        `SELECT id, shade_code as shadeCode, shade_name as shadeName, hex, catalog FROM paint_shades
         WHERE catalog = ? AND enabled = 1 AND UPPER(REPLACE(shade_code, ' ', '')) = ?`,
      )
      .get(meta.shadePicker, code) as typeof row;
  }
  if (row && row.catalog !== meta.shadePicker) return { ok: false, error: "That shade is not available for this paint." };
  if (row) {
    const price = sqlite
      .prepare(`SELECT price_paise as pricePaise, compare_paise as comparePaise, available FROM paint_shade_prices WHERE product_id = ? AND shade_id = ?`)
      .get(input.productId, row.id) as { pricePaise: number; comparePaise: number | null; available: number } | undefined;
    if (price && !price.available) return { ok: false, error: "That shade is currently unavailable." };
    return {
      ok: true,
      shade: { shadeId: row.id, shadeCode: row.shadeCode, shadeName: row.shadeName, shadeHex: row.hex },
      unitPaise: price?.pricePaise,
      comparePaise: price?.comparePaise,
    };
  }
  if (code) {
    const name = (input.shadeName || "").trim() || code;
    const hex = (input.shadeHex || "").trim();
    return { ok: true, shade: { shadeId: null, shadeCode: code, shadeName: name, shadeHex: hex } };
  }
  if (meta.shadeRequired) return { ok: false, error: "Select a shade first" };
  return { ok: true, shade: EMPTY };
}

export function shadeUnitPaise(productId: number, shadeId: number | null | undefined, fallback: number): number {
  if (!shadeId || !tableReady()) return fallback;
  const row = getSqlite()
    .prepare(`SELECT price_paise as pricePaise, available FROM paint_shade_prices WHERE product_id = ? AND shade_id = ?`)
    .get(productId, shadeId) as { pricePaise: number; available: number } | undefined;
  if (!row || !row.available) return fallback;
  return row.pricePaise;
}
