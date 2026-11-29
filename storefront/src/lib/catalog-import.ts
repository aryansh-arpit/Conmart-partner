import { categorySort } from "./facet-config";
import { extractFacets, normalizeBrand, normalizeSize } from "./facets";
import { lowestCustomEstimate } from "./custom-pricing";
import { rewriteLocation } from "./location-copy";
import { uniqueSlug } from "./slug";

export const CONSTRUCTION_RECORD = "Conmart catalog";
export const MAX_ORDER_QTY = 999;

export type CatalogSourceRow = {
  recordType: string;
  hyperzodId: string;
  sku: string;
  name: string;
  category: string;
  subcategory: string;
  brand: string;
  model: string;
  size: string;
  unit: string;
  price: string;
  mrp: string;
  specs: string;
  summary: string;
  stock: string;
  minQty?: string;
  maxQty?: string;
  images: string[];
  mentionsBangalore?: string;
};

export type BuiltProduct = {
  hyperzodId: string;
  sku: string;
  name: string;
  slug: string;
  summary: string;
  detailsHtml: string;
  brand: string;
  size: string;
  grade: string;
  pricePaise: number;
  comparePaise: number | null;
  inStock: boolean;
  openingQty: number;
  weightGrams: number;
  gstRateBps: number;
  searchText: string;
  images: string[];
  categoryName: string;
  subcategoryName: string;
  facets: Record<string, string[]>;
  listing: "priced";
  locationFlag: string;
};

export type BuiltCategory = {
  name: string;
  slug: string;
  parentName: string | null;
  gstRateBps: number;
  sortOrder: number;
};

export type BuiltCatalog = {
  categories: BuiltCategory[];
  products: BuiltProduct[];
  locationFlags: { sku: string; snippets: string[] }[];
  dropped: number;
};

export function isConstructionRow(row: { recordType?: string }): boolean {
  return (row.recordType || "").trim() === CONSTRUCTION_RECORD;
}

export function openingFromStock(stock: string): { qty: number; inStock: boolean } {
  const numeric = Number(String(stock || "").replace(/,/g, "").trim());
  if (Number.isFinite(numeric)) return { qty: Math.max(0, Math.round(numeric)), inStock: numeric > 0 };
  const yes = /^(yes|true|in stock|available)$/i.test(String(stock || "").trim());
  return { qty: yes ? 100 : 0, inStock: yes };
}

function rupeesToPaise(raw: string): number {
  const amount = Number(String(raw || "").replace(/[₹,\s]/g, ""));
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return Math.round(amount * 100);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function weightFrom(size: string): number {
  const match = size.match(/(\d+(?:\.\d+)?)\s*kg\b/i);
  if (!match) return 0;
  const kg = Number(match[1]);
  if (!Number.isFinite(kg) || kg <= 0 || kg > 200) return 0;
  return Math.round(kg * 1000);
}

function gstFor(category: string): number {
  return category === "Cement & Binders" ? 2800 : 1800;
}

export function buildCatalog(rows: CatalogSourceRow[]): BuiltCatalog {
  const kept = rows.filter((row) => isConstructionRow(row) && row.name.trim() && row.category.trim());
  const slugs = new Set<string>();
  const categories = new Map<string, BuiltCategory>();
  const flags: BuiltCatalog["locationFlags"] = [];
  const products: BuiltProduct[] = [];

  function ensureCategory(name: string, parentName: string | null) {
    const key = parentName ? `${parentName}::${name}` : name;
    const existing = categories.get(key);
    if (existing) return existing;
    const parent = parentName ? ensureCategory(parentName, null) : null;
    const base = parent ? `${parent.slug}--${name}` : name;
    const created: BuiltCategory = {
      name,
      slug: uniqueSlug(base, slugs),
      parentName,
      gstRateBps: gstFor(parentName || name),
      sortOrder: parent ? 0 : categorySort(name),
    };
    categories.set(key, created);
    return created;
  }

  for (const row of kept) {
    ensureCategory(row.category, null);
    if (row.subcategory.trim()) ensureCategory(row.subcategory.trim(), row.category);
    const summaryRewrite = rewriteLocation(row.summary || "");
    const specsRewrite = rewriteLocation(row.specs || "");
    const snippets = [...summaryRewrite.flags, ...specsRewrite.flags];
    if (snippets.length) flags.push({ sku: row.sku, snippets });
    const facets = extractFacets({
      category: row.category,
      subcategory: row.subcategory,
      brand: row.brand,
      model: row.model,
      size: row.size,
      unit: row.unit,
      name: row.name,
      specs: specsRewrite.text,
    });
    const brand = normalizeBrand(row.brand);
    const size = normalizeSize(row.size);
    const grade = (facets.grade || facets.steel_grade || [])[0] || "";
    const pricePaise = rupeesToPaise(row.price);
    const mrp = rupeesToPaise(row.mrp);
    const stock = openingFromStock(row.stock);
    const summary = summaryRewrite.text.replace(/\s+/g, " ").trim();
    const details = [summary, specsRewrite.text.trim()].filter(Boolean).map((part) => `<p>${escapeHtml(part)}</p>`).join("");
    products.push({
      hyperzodId: row.hyperzodId || row.sku || row.name,
      sku: row.sku,
      name: row.name.trim(),
      slug: uniqueSlug(row.sku ? `${row.name}-${row.sku}` : row.name, slugs),
      summary: summary.slice(0, 420),
      detailsHtml: details,
      brand,
      size,
      grade,
      pricePaise,
      comparePaise: mrp > pricePaise ? mrp : null,
      inStock: stock.inStock,
      openingQty: stock.qty,
      weightGrams: weightFrom(row.size),
      gstRateBps: gstFor(row.category),
      searchText: [row.name, brand, row.sku, row.category, row.subcategory, row.model, size].join(" ").toLowerCase(),
      images: (row.images || []).filter((url) => url.startsWith("https://")),
      categoryName: row.category,
      subcategoryName: row.subcategory.trim(),
      facets,
      listing: "priced",
      locationFlag: snippets[0] || "",
    });
  }

  return {
    categories: [...categories.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    products,
    locationFlags: flags,
    dropped: rows.length - kept.length,
  };
}

export type CustomRate = { code: string; label: string; ratePaise: number; note: string };
export type CustomSize = { code: string; label: string; widthFt: number; heightFt: number };
export type CustomConfig = {
  measure: "frame3" | "area" | "length" | "flat";
  formulaEnabled: boolean;
  confirmed: boolean;
  internalNote: string;
  rates: CustomRate[];
  sizes: CustomSize[];
};

export type CustomSourceProduct = {
  sku: string;
  name: string;
  summary: string;
  measure: CustomConfig["measure"];
  formulaEnabled: boolean;
  confirmed: boolean;
  internalNote: string;
  rates: { code: string; label: string; rateRupees: number; note: string }[];
  sizes: CustomSize[];
};

export type BuiltCustom = {
  sku: string;
  name: string;
  slug: string;
  summary: string;
  config: CustomConfig;
  minPaise: number;
};

export function buildCustomCatalog(products: CustomSourceProduct[], usedSlugs: Set<string>): BuiltCustom[] {
  return products.map((product) => {
    const rates = product.rates.map((rate) => ({
      code: rate.code,
      label: rate.label,
      ratePaise: Math.round(Number(rate.rateRupees) * 100),
      note: rate.note,
    }));
    const measure = product.measure;
    const config: CustomConfig = {
      measure,
      formulaEnabled: product.formulaEnabled !== false,
      confirmed: Boolean(product.confirmed),
      internalNote: product.internalNote,
      rates,
      sizes: product.sizes || [],
    };
    return {
      sku: product.sku,
      name: product.name,
      slug: uniqueSlug(product.name, usedSlugs),
      summary: product.summary,
      config,
      minPaise: lowestCustomEstimate({
        enabled: config.formulaEnabled,
        measure,
        rates,
        sizes: config.sizes,
      }),
    };
  });
}
