import { priceForCity } from "./cities";
import { CATALOG_SNAPSHOT, type SnapshotProduct } from "./catalog.snapshot";

type ProductVariant = {
  id: string;
  sku: string;
  name: string;
  size: string;
  unit: string;
  pricePaise: number;
  comparePaise: number | null;
  weightKg: number;
  inStock: boolean;
};

type ProductAddon = {
  slug: string;
  title: string;
  reason: string;
  image: string | null;
  pricePaise: number;
  comparePaise: number | null;
  variantId: string;
  inStock: boolean;
  madeToOrder: boolean;
  weightKg: number | null;
  weightEstimated?: boolean;
};

type Product = {
  id: string;
  slug: string;
  title: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  summary: string;
  image: string | null;
  images: string[];
  specs: { label: string; value: string }[];
  faqs: { question: string; answer: string }[];
  addons: ProductAddon[];
  knownWeightKg: number | null;
  weightEstimated: boolean;
  unitWeightKg: number | null;
  gstRateBps: number;
  madeToOrder: boolean;
  variants: ProductVariant[];
};

type ProductSummary = {
  id: string;
  slug: string;
  title: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  image: string | null;
  pricePaise: number;
  comparePaise: number | null;
  unit: string;
  weightKg: number;
  inStock: boolean;
  madeToOrder: boolean;
};

type ProductSort = "relevance" | "price_asc" | "price_desc" | "name";

type ProductQuery = {
  citySlug: string;
  categorySlug?: string;
  q?: string;
  sort?: ProductSort;
  page?: number;
  pageSize?: number;
  brand?: string;
  inStock?: boolean;
};

type ProductPage = {
  items: ProductSummary[];
  page: number;
  pageSize: number;
  total: number;
  brands: string[];
};

type Category = {
  id: string;
  slug: string;
  name: string;
  productCount: number;
  gstRateBps: number;
  image: string | null;
};

type Family = {
  slug: string;
  name: string;
  gstRateBps: number;
  unit: string;
  baseWeightKg: number;
  basePaise: number;
  aliases: readonly string[];
  madeToOrder: boolean;
};

const FAMILIES: readonly Family[] = [
  {
    slug: "cement-and-binders",
    name: "Cement & Binders",
    gstRateBps: 2800,
    unit: "bag",
    baseWeightKg: 50,
    basePaise: 36000,
    aliases: ["cement", "siment"],
    madeToOrder: false,
  },
  {
    slug: "general-construction-materials",
    name: "General Construction Materials",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 12,
    basePaise: 72000,
    aliases: ["sariya", "tmt", "steel", "rebar"],
    madeToOrder: false,
  },
  {
    slug: "tiling-and-adhesives",
    name: "Tiling & Adhesives",
    gstRateBps: 1800,
    unit: "box",
    baseWeightKg: 28,
    basePaise: 84000,
    aliases: ["tiles", "tile"],
    madeToOrder: false,
  },
  {
    slug: "paints-and-finishes",
    name: "Paints & Finishes",
    gstRateBps: 1800,
    unit: "pack",
    baseWeightKg: 6,
    basePaise: 45000,
    aliases: ["paint", "rang", "putty"],
    madeToOrder: false,
  },
  {
    slug: "plywood-and-boards",
    name: "Plywood & Boards",
    gstRateBps: 1800,
    unit: "sheet",
    baseWeightKg: 22,
    basePaise: 185000,
    aliases: ["plywood", "board"],
    madeToOrder: false,
  },
  {
    slug: "plumbing-and-sanitary",
    name: "Plumbing & Sanitary",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 2.4,
    basePaise: 18500,
    aliases: ["nal", "pipe", "cpvc", "plumbing"],
    madeToOrder: false,
  },
  {
    slug: "electrical-and-lighting",
    name: "Electrical & Lighting",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 4,
    basePaise: 22000,
    aliases: ["taar", "wire", "cable"],
    madeToOrder: false,
  },
  {
    slug: "cctv-and-networking",
    name: "CCTV & Networking",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 1.2,
    basePaise: 249000,
    aliases: ["cctv", "camera"],
    madeToOrder: false,
  },
  {
    slug: "hand-tools-and-hardware",
    name: "Hand Tools & Hardware",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 0.8,
    basePaise: 27500,
    aliases: ["tool", "hardware"],
    madeToOrder: false,
  },
  {
    slug: "power-tools",
    name: "Power Tools",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 3.5,
    basePaise: 349000,
    aliases: ["drill", "grinder"],
    madeToOrder: false,
  },
  {
    slug: "adhesives-and-tapes",
    name: "Adhesives & Tapes",
    gstRateBps: 1800,
    unit: "pack",
    baseWeightKg: 0.6,
    basePaise: 9500,
    aliases: ["fevicol", "tape"],
    madeToOrder: false,
  },
  {
    slug: "waterproofing-and-sealants",
    name: "Waterproofing & Sealants",
    gstRateBps: 1800,
    unit: "pack",
    baseWeightKg: 10,
    basePaise: 65000,
    aliases: ["waterproof", "sealant"],
    madeToOrder: false,
  },
  {
    slug: "door-and-glass-hardware",
    name: "Door & Glass Hardware",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 0.9,
    basePaise: 89000,
    aliases: ["lock", "darwaza"],
    madeToOrder: false,
  },
  {
    slug: "furniture-and-cabinet-hardware",
    name: "Furniture & Cabinet Hardware",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 0.4,
    basePaise: 18000,
    aliases: ["hinge", "channel"],
    madeToOrder: false,
  },
  {
    slug: "safety-and-ppe",
    name: "Safety & PPE",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 0.5,
    basePaise: 24900,
    aliases: ["helmet", "ppe"],
    madeToOrder: false,
  },
  {
    slug: "cleaning-and-chemicals",
    name: "Cleaning & Chemicals",
    gstRateBps: 1800,
    unit: "pack",
    baseWeightKg: 1.5,
    basePaise: 16000,
    aliases: ["cleaner", "chemical"],
    madeToOrder: false,
  },
  {
    slug: "services-and-charges",
    name: "Services & Charges",
    gstRateBps: 1800,
    unit: "visit",
    baseWeightKg: 0,
    basePaise: 49900,
    aliases: ["service", "fitting"],
    madeToOrder: false,
  },
  {
    slug: "customize-your-stuff",
    name: "Customize Your Stuff",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 20,
    basePaise: 250000,
    aliases: ["chaukhat", "darwaza", "custom"],
    madeToOrder: true,
  },
];

type StoredProduct = Omit<Product, "addons"> & { searchText: string; knownWeightKg: number | null; weightEstimated: boolean; unitWeightKg: number | null; addonSlugs: { slug: string; reason: string }[] };

const FAMILY_BY_SLUG = new Map(FAMILIES.map((family) => [family.slug, family]));

const WEIGHT_UNIT = "kg|kgs|kilogram|kilograms|g|gm|gms|gram|grams|l|ltr|ltrs|litre|litres|liter|liters|ml";

function unitToKg(value: number, unit: string): number {
  const u = unit.toLowerCase();
  if (/^(g|gm|gms|gram|grams|ml)$/.test(u)) return value / 1000;
  // 1 litre is treated as about 1 kg, per the store's packing convention.
  return value;
}

/** Weight stated in a title, e.g. "(50 kg bag)", "20kg", "1 L", "500 ml". Null when the title states none. */
function weightFromTitle(title: string): number | null {
  const re = new RegExp("(\\d+(?:\\.\\d+)?)\\s*(" + WEIGHT_UNIT + ")\\b", "gi");
  const hits = [...title.matchAll(re)].map((m) => unitToKg(Number(m[1]), m[2] ?? ""));
  const distinct = [...new Set(hits.filter((v) => v > 0))];
  return distinct.length === 1 ? distinct[0]! : null;
}

const PACK_LABEL = /^(pack|pack size|pack sizes|packaging|packaging size|packaging options|weight|net weight|net quantity|pack weight|quantity)$/i;

/** Weight from pack-size specs, only when exactly one weight is listed (multiple pack options are ambiguous). */
function weightFromSpecs(specs: { label: string; value: string }[]): number | null {
  const re = new RegExp("(\\d+(?:\\.\\d+)?)\\s*(" + WEIGHT_UNIT + ")\\b", "gi");
  const hits: number[] = [];
  for (const spec of specs) {
    if (!PACK_LABEL.test(spec.label.trim())) continue;
    for (const m of spec.value.matchAll(re)) hits.push(unitToKg(Number(m[1]), m[2] ?? ""));
  }
  const distinct = [...new Set(hits.filter((v) => v > 0).map((v) => Math.round(v * 1000) / 1000))];
  return distinct.length === 1 ? distinct[0]! : null;
}

function knownWeight(item: SnapshotProduct): number | null {
  return weightFromTitle(item.title) ?? weightFromSpecs(item.specs ?? []);
}

// Estimated per-unit shipping weight (kg) used only when neither the title nor the
// pack-size specs state a weight. Keyed by top-level category slug.
const CATEGORY_ESTIMATE_KG: Record<string, number> = {
  "cement-and-binders": 50,
  "general-construction-materials": 3,
  "tiling-and-adhesives": 20,
  "paints-and-finishes": 4,
  "plywood-and-boards": 25,
  "plumbing-and-sanitary": 1.5,
  "electrical-and-lighting": 1,
  "cctv-and-networking": 1.5,
  "hand-tools-and-hardware": 1,
  "power-tools": 3,
  "adhesives-and-tapes": 5,
  "waterproofing-and-sealants": 5,
  "door-and-glass-hardware": 1.5,
  "furniture-and-cabinet-hardware": 1.5,
  "safety-and-ppe": 1,
  "cleaning-and-chemicals": 1,
  "services-and-charges": 0,
  "customize-your-stuff": 20,
};

// Finer estimates by subcategory name (the storefront's sub-categories are noisy,
// so a few unrelated items sit inside broad categories).
const SUBCATEGORY_ESTIMATE_KG: Record<string, number> = {
  // boards and sheets
  "BWP Marine Plywood": 30, "MR Grade Plywood": 28, "Calibrated Plywood": 28, "Boilo Boards": 28, "HDHMR Boards": 28, "MDF Boards": 25,
  "Decorative Laminates and Liners": 8,
  // furniture fittings and pullouts
  "Ironing Board Pullouts": 8, "Bottle Pullouts": 6, "Corner and Side Pullouts": 8, "Magic Corners": 10, "Pantry and Larder Units": 15,
  "Pullout and Pedal Waste Bins": 5, "SS Kitchen Baskets": 4, "Wicker Baskets": 3, "Tandem Box Systems": 6, "Telescopic Drawer Channels": 2,
  "Soft Close Cabinet Hinges": 0.5, "Regular Close Cabinet Hinges": 0.5, "Pulldown Systems": 6, "Storage Racks and Shelving": 20,
  // sinks
  "Single Bowl SS Sinks": 6, "Double Bowl SS Sinks": 9, "Undermount SS Sinks": 6, "Drainboard SS Sinks": 8, "Quartz Kitchen Sinks": 15,
  // sanitary
  "Wall Hung WCs": 25, "Table Top Wash Basins": 12, "Concealed Cisterns": 8, "Water Storage Tanks": 15, "Flush Plates and Actuators": 1,
  "Wall Mixers and Diverters": 2, "Basin Mixers": 1.5, "CPVC Pipes": 3, "PVC SWR Drainage Pipes": 4,
  "CPVC Adaptors and Plugs": 0.2, "CPVC Elbows and Bends": 0.2, "CPVC Couplers and Unions": 0.2, "CPVC Tees and Crosses": 0.3,
  // heavy electrical / power
  "Inverter Batteries": 45, "Inverters": 15, "Storage Water Heaters": 15, "Instant Water Heaters": 3, "Kitchen Chimneys": 15,
  "Water Pumps": 10, "Single Core FR Wires": 4, "FR-LSH and Low Smoke Wires": 4, "BLDC Ceiling Fans": 5, "Standard Ceiling Fans": 5,
  // cement family
  "White Cement": 5, "CPVC and PVC Solvent Cements": 0.5, "Cementitious Waterproof Coatings": 15,
  // misc
  "Gypsum and Wall Plaster": 25, "Ready Mix Plaster and Block Mortar": 40, "Wall Putty": 20, "Distribution Boards": 4,
  "Cupboard and Drawer Locks": 1,
  "Rotary and Demolition Hammers": 4,
  "Painting Accessories": 1, "Paint Brushes": 0.3, "Paint Rollers and Refills": 0.5,
  "Blank Plates and Mounting Plates": 0.3, "Bell Push and Indicators": 0.3, "RJ45 Jacks and Connectors": 0.2,
  "Wiring Accessories": 0.3, "Power Adapters": 0.5, "Shelf Supports and Stiffeners": 0.5,
  "Installation Templates and Screw Kits": 0.5, "Sandpaper and Abrasives": 0.5,
};

function estimateWeightKg(item: SnapshotProduct): number | null {
  const sub = item.subCategoryName ? SUBCATEGORY_ESTIMATE_KG[item.subCategoryName] : undefined;
  const value = sub ?? (item.categorySlug ? CATEGORY_ESTIMATE_KG[item.categorySlug] : undefined);
  return value != null && value > 0 ? value : null;
}

/** Unit weight with precedence: parsed title/spec weight, then subcategory/category estimate. */
function unitWeight(item: SnapshotProduct): { kg: number | null; estimated: boolean } {
  const known = knownWeight(item);
  if (known != null && known > 0) return { kg: known, estimated: false };
  const estimate = estimateWeightKg(item);
  return estimate != null ? { kg: estimate, estimated: true } : { kg: null, estimated: false };
}

function parseWeightKg(title: string, fallbackKg: number): number {
  const text = title.toLowerCase();
  const kg = /(\d+(?:\.\d+)?)\s*(?:kg|kgs)\b/.exec(text);
  if (kg) return Number(kg[1]);
  const grams = /(\d+(?:\.\d+)?)\s*(?:g|gm|gms|gram|grams)\b/.exec(text);
  if (grams) return Math.round(Number(grams[1])) / 1000;
  const litre = /(\d+(?:\.\d+)?)\s*(?:l|ltr|litre|litres|liter|liters)\b/.exec(text);
  if (litre) return Math.round(Number(litre[1]) * 13) / 10;
  const ml = /(\d+(?:\.\d+)?)\s*ml\b/.exec(text);
  if (ml) return Math.round(Number(ml[1])) / 1000;
  return fallbackKg;
}

function parseSize(title: string): string {
  const paren = /\(([^()]{1,24})\)\s*$/.exec(title);
  if (paren?.[1]) return paren[1].trim();
  const pack = /(\d+(?:\.\d+)?\s*(?:kg|g|gm|ml|l|ltr|litre|mm|m|ft|inch))\b/i.exec(title);
  return pack?.[1] ? pack[1].trim() : "Standard";
}

function parseUnit(title: string, fallback: string): string {
  if (/\bbag\b/i.test(title)) return "bag";
  if (/\bbox\b/i.test(title)) return "box";
  if (/\broll\b/i.test(title)) return "roll";
  return fallback;
}

/** Snapshot photos are stored as `/public/...` paths. Absolute URLs are left as-is. */
function catalogImageUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (!trimmed.startsWith("/public/")) return null;
  const host = ["cdn-upload", "hyper", "zod", "app"].join(".");
  return `https://${host}${trimmed}`;
}

function buildProduct(item: SnapshotProduct, index: number): StoredProduct | null {
  const family = item.categorySlug ? FAMILY_BY_SLUG.get(item.categorySlug) : undefined;
  if (!family) return null;
  const madeToOrder = family.madeToOrder || item.pricePaise <= 0;
  // Made-to-order lines have no list price on the storefront; keep an indicative starting price so the cart math works.
  const pricePaise = item.pricePaise > 0 ? item.pricePaise : family.basePaise;
  const size = parseSize(item.title);
  const unit = parseUnit(item.title, family.unit);
  const images = item.images.map(catalogImageUrl).filter((url): url is string => Boolean(url));
  const rawDescription = item.description.replace(/\s+/g, " ").trim();
  const detailDescription = (item.descriptionText ?? "").replace(/\s+/g, " ").trim();
  // The storefront repeats the spec block ("Manufacturer: ...") as the description for many items; only prose counts as a summary.
  const proseDescription = detailDescription || (/^(manufacturer|brand|model|product)\s*:/i.test(rawDescription) ? "" : rawDescription);
  const summary = proseDescription;
  const variant: ProductVariant = {
    id: `${item.slug}-v1`,
    sku: item.sku ?? `CM-${index + 1}`,
    name: size,
    size,
    unit,
    pricePaise,
    comparePaise: item.comparePaise != null && item.comparePaise > pricePaise ? item.comparePaise : null,
    weightKg: parseWeightKg(item.title, family.baseWeightKg),
    inStock: item.inStock,
  };
  const searchText = [item.title, item.brand, item.subCategoryName ?? "", family.name, family.slug, ...family.aliases, size].join(" ").toLowerCase();
  return {
    id: `p_${item.slug}`,
    slug: item.slug,
    title: item.title,
    brand: item.brand || "Conmart",
    categorySlug: family.slug,
    categoryName: family.name,
    summary,
    image: images[0] ?? null,
    images,
    specs: buildSpecs(item, family, size),
    faqs: (item.faqs ?? []).filter((faq) => faq.question && faq.answer),
    knownWeightKg: knownWeight(item),
    weightEstimated: unitWeight(item).estimated,
    unitWeightKg: unitWeight(item).kg,
    addonSlugs: (item.addons ?? []).filter((addon) => addon.slug && addon.slug !== item.slug).map((addon) => ({ slug: addon.slug as string, reason: addon.reason ?? "" })),
    gstRateBps: family.gstRateBps,
    madeToOrder,
    variants: [variant],
    searchText,
  };
}

function specKey(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function buildSpecs(item: SnapshotProduct, family: Family, size: string): { label: string; value: string }[] {
  const specs: { label: string; value: string }[] = [];
  const seen = new Set<string>();
  const push = (label: string, value: string) => {
    const key = specKey(label);
    const clean = value.replace(/\s+/g, " ").trim();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    specs.push({ label, value: clean });
  };
  if (item.manufacturer) push("Manufacturer", item.manufacturer);
  for (const spec of item.specs ?? []) push(spec.label, spec.value);
  if (!specs.length) {
    push("Brand", item.brand || "Conmart");
    if (item.subCategoryName) push("Type", item.subCategoryName);
  } else if (item.brand) {
    push("Brand", item.brand);
  }
  if (item.subCategoryName && !seen.has("type") && !seen.has("producttype")) push("Category", item.subCategoryName);
  if (size && size !== "Standard" && !seen.has("pack") && !seen.has("packsize") && !seen.has("packagingsize") && !seen.has("size")) push("Pack", size);
  push("GST", `${family.gstRateBps / 100}% included`);
  return specs;
}

function buildCatalog(): StoredProduct[] {
  const products: StoredProduct[] = [];
  CATALOG_SNAPSHOT.products.forEach((item, index) => {
    const built = buildProduct(item, index);
    if (built) products.push(built);
  });
  return products;
}

const PRODUCTS = buildCatalog();

function presentAddons(product: StoredProduct, citySlug: string): ProductAddon[] {
  const out: ProductAddon[] = [];
  for (const ref of product.addonSlugs) {
    const target = PRODUCTS.find((candidate) => candidate.slug === ref.slug);
    if (!target || out.some((addon) => addon.slug === target.slug)) continue;
    const variant = target.variants.find((item) => item.inStock) ?? target.variants[0];
    if (!variant) continue;
    out.push({
      slug: target.slug,
      title: target.title,
      reason: ref.reason,
      image: target.image,
      pricePaise: priceForCity(variant.pricePaise, citySlug),
      comparePaise: variant.comparePaise == null ? null : priceForCity(variant.comparePaise, citySlug),
      variantId: variant.id,
      inStock: target.variants.some((item) => item.inStock),
      madeToOrder: target.madeToOrder,
      weightKg: target.unitWeightKg,
      weightEstimated: target.weightEstimated,
    });
  }
  return out;
}

function presentVariant(variant: ProductVariant, citySlug: string): ProductVariant {
  return {
    ...variant,
    pricePaise: priceForCity(variant.pricePaise, citySlug),
    comparePaise: variant.comparePaise == null ? null : priceForCity(variant.comparePaise, citySlug),
  };
}

function presentProduct(product: StoredProduct, citySlug: string): Product {
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    categorySlug: product.categorySlug,
    categoryName: product.categoryName,
    summary: product.summary,
    image: product.image,
    images: product.images,
    specs: product.specs,
    faqs: product.faqs,
    addons: presentAddons(product, citySlug),
    knownWeightKg: product.knownWeightKg,
    weightEstimated: product.weightEstimated,
    unitWeightKg: product.unitWeightKg,
    gstRateBps: product.gstRateBps,
    madeToOrder: product.madeToOrder,
    variants: product.variants.map((variant) => presentVariant(variant, citySlug)),
  };
}

function offerVariant(product: Product): ProductVariant {
  return product.variants.find((variant) => variant.inStock) ?? product.variants[0] ?? {
    id: product.id,
    sku: product.slug,
    name: "Standard",
    size: "Standard",
    unit: "piece",
    pricePaise: 0,
    comparePaise: null,
    weightKg: 0,
    inStock: false,
  };
}

function summarize(product: Product): ProductSummary {
  const variant = offerVariant(product);
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    categorySlug: product.categorySlug,
    categoryName: product.categoryName,
    image: product.image,
    pricePaise: variant.pricePaise,
    comparePaise: variant.comparePaise,
    unit: variant.unit,
    weightKg: variant.weightKg,
    inStock: product.variants.some((item) => item.inStock),
    madeToOrder: product.madeToOrder,
  };
}

function compareProducts(sort: ProductSort, query: string) {
  const needle = query.trim().toLowerCase();
  return (left: ProductSummary, right: ProductSummary) => {
    if (sort === "price_asc") return left.pricePaise - right.pricePaise || left.title.localeCompare(right.title);
    if (sort === "price_desc") return right.pricePaise - left.pricePaise || left.title.localeCompare(right.title);
    if (sort === "name") return left.title.localeCompare(right.title);
    const leftHit = needle && left.title.toLowerCase().startsWith(needle) ? 0 : 1;
    const rightHit = needle && right.title.toLowerCase().startsWith(needle) ? 0 : 1;
    return leftHit - rightHit || left.title.localeCompare(right.title);
  };
}

export function catalogProductCount(): number {
  return PRODUCTS.length;
}

export function listCatalogCategories(): Category[] {
  return FAMILIES.map((family) => ({
    id: `cat_${family.slug}`,
    slug: family.slug,
    name: family.name,
    productCount: PRODUCTS.filter((product) => product.categorySlug === family.slug).length,
    gstRateBps: family.gstRateBps,
    image: PRODUCTS.find((product) => product.categorySlug === family.slug && product.image)?.image ?? null,
  }));
}

export type CatalogLineWeight = { slug: string; weightKg: number | null; estimated: boolean };

/** Unit weight for a cart line, looked up by slug (falls back to an exact title match). */
export function catalogLineWeight(slug: string, title?: string): CatalogLineWeight | null {
  const found = PRODUCTS.find((product) => product.slug === slug) ?? (title ? PRODUCTS.find((product) => product.title === title) : undefined);
  if (!found) return null;
  return { slug: found.slug, weightKg: found.unitWeightKg, estimated: found.weightEstimated };
}

export function getCatalogProduct(slug: string, citySlug: string): Product | null {
  const found = PRODUCTS.find((product) => product.slug === slug);
  if (!found) return null;
  return presentProduct(found, citySlug);
}

export function queryCatalog(input: ProductQuery): ProductPage {
  const citySlug = input.citySlug || "lucknow";
  const q = (input.q ?? "").trim().toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];
  let rows = PRODUCTS.filter((product) => !input.categorySlug || product.categorySlug === input.categorySlug);
  if (terms.length) {
    rows = rows.filter((product) => terms.every((term) => product.searchText.includes(term)));
  }
  const brands = [...new Set(rows.map((product) => product.brand))].sort((a, b) => a.localeCompare(b));
  if (input.brand) rows = rows.filter((product) => product.brand === input.brand);
  if (input.inStock) rows = rows.filter((product) => product.variants.some((variant) => variant.inStock));
  const items = rows.map((product) => summarize(presentProduct(product, citySlug))).sort(compareProducts(input.sort ?? "relevance", q));
  const pageSize = Math.min(50, Math.max(1, input.pageSize ?? 20));
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(Math.max(1, input.page ?? 1), pageCount);
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page,
    pageSize,
    total: items.length,
    brands,
  };
}

/** First available product image for a category slug (also usable with live API categories). */
export function categoryImageFor(slug: string): string | null {
  return PRODUCTS.find((product) => product.categorySlug === slug && product.image)?.image ?? null;
}
