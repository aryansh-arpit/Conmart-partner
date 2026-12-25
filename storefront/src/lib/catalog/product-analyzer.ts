import { getSqlite } from "../db";

export type AnalyzerVerdict = "ALREADY_GROUPED" | "CAN_GROUP_EXISTING" | "EXPANDABLE_MISSING_VARIANTS" | "STANDALONE";
export type AnalyzerConfidence = "high" | "medium" | "review";
export type ResearchMode = "gemini" | "rules_fallback";

export type CategoryRef = { id: number; name: string };

export type AnalyzerProduct = {
  id: number;
  sku: string;
  name: string;
  brand: string;
  unit: string;
  summary: string;
  detailsHtml: string;
  categoryId: number | null;
  categoryName: string;
  subCategoryId: number | null;
  subCategoryName: string;
  facets: Record<string, string>;
  groupId: number | null;
  groupName: string | null;
  groupBrand: string;
  groupAxes: string[];
  groupOptions: Record<string, string>;
  pricePaise: number;
  qty: number;
  enabled: boolean;
};

export type AnalyzerInput = {
  id?: number | null;
  sku?: string;
  name: string;
  brand?: string;
  unit?: string;
  summary?: string;
  description?: string;
  detailsHtml?: string;
  category?: string;
  categoryName?: string;
  subCategoryName?: string;
  facets?: Record<string, string>;
};

export type ExtractedAttributes = Record<string, string>;

export type GroupMemberProposal = {
  productId: number;
  sku: string;
  name: string;
  options: Record<string, string>;
  pricePaise: number;
  qty: number;
};

export type GroupProposal = {
  action: "create" | "extend";
  groupId: number | null;
  title: string;
  brand: string;
  axes: string[];
  members: GroupMemberProposal[];
};

export type MissingMarketVariant = {
  name: string;
  attributes: Record<string, string>;
  reason: string;
};

export type AnalyzerSource = { title: string; url: string };

export type ProductAnalysis = {
  productId: number | null;
  sku: string;
  name: string;
  brand: string;
  verdict: AnalyzerVerdict;
  confidence: AnalyzerConfidence;
  reason: string;
  suggestedCategory: CategoryRef | null;
  suggestedSubCategory: CategoryRef | null;
  attributes: ExtractedAttributes;
  matchingExistingProducts: GroupProposal | null;
  missingMarketVariants: MissingMarketVariant[];
  sources: AnalyzerSource[];
  researchMode: ResearchMode;
  categoryId: number | null;
  categoryName: string;
  groupId: number | null;
};

export type CatalogScanQuery = {
  verdict?: string;
  categoryId?: number;
  confidence?: string;
  q?: string;
  limit?: number;
  offset?: number;
  productIds?: number[];
};

export type CatalogScanResult = {
  total: number;
  summary: Record<AnalyzerVerdict, number> & { total: number; needsReview: number };
  categories: { id: number; name: string; parentId: number | null }[];
  rows: ProductAnalysis[];
};

type CategoryRow = { id: number; name: string; parentId: number | null; parentName: string | null };

const COLOURS = [
  "orange",
  "blue",
  "white",
  "red",
  "black",
  "yellow",
  "green",
  "grey",
  "gray",
  "ivory",
  "brown",
  "silver",
  "gold",
  "beige",
  "pink",
  "purple",
  "cream",
];

const FINISHES: { pattern: RegExp; value: string }[] = [
  { pattern: /\bbase\s*finish\b/i, value: "Base Finish" },
  { pattern: /\bpowder\s*coated\b/i, value: "Powder Coated" },
  { pattern: /\bchrome\b/i, value: "Chrome" },
  { pattern: /\b(matt|matte)\b/i, value: "Matt" },
  { pattern: /\bglossy\b/i, value: "Glossy" },
  { pattern: /\bsatin\b/i, value: "Satin" },
  { pattern: /\bstainless steel\b|\bss\b/i, value: "SS" },
];

const AXIS_STRIP =
  /\b(\d+(?:\.\d+)?)\s*(mm|cm|inch|in|ft|feet|m|mtr|mtrs|meter|meters|kg|g|gm|ml|l|ltr|litre|w|a|mp|sq\.?\s*mm|sqmm)\b|\b\d+\s*(?:shelf|shelves|tier|tiers|layer|layers|module|modules|way|pole|poles|channel|channels|port|ports)\b|\b\d+\s*m\b|\b(?:base finish|powder coated|chrome|matt|matte|glossy|satin)\b|\b(?:orange|blue|white|red|black|yellow|green|grey|gray)\b/gi;

function stripHtml(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function titleCase(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function analyzerCorpus(product: AnalyzerInput): string {
  const facets = product.facets
    ? Object.entries(product.facets)
        .map(([key, value]) => `${key} ${value}`)
        .join(" ")
    : "";
  return [
    product.name,
    product.brand,
    product.summary,
    product.description,
    stripHtml(product.detailsHtml || ""),
    product.unit,
    facets,
    product.category,
    product.categoryName,
    product.subCategoryName,
  ]
    .filter(Boolean)
    .join(" \n ");
}

function firstMatch(text: string, regex: RegExp): RegExpMatchArray | null {
  return text.match(new RegExp(regex.source, regex.flags.replace("g", "")));
}

function prettyFtDim(a: string, b: string, c?: string): string {
  return c ? `${a}ft x ${b}ft x ${c}ft` : `${a}ft x ${b}ft`;
}

function prettyInchFraction(raw: string): string {
  const match = raw.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)/);
  if (!match) return raw.replace(/["”]/g, " inch").replace(/\s+/g, " ").trim();
  const fraction = `${match[2]}/${match[3]}`;
  return match[1] ? `${match[1]} ${fraction} inch` : `${fraction} inch`;
}

function isLoadContext(text: string, around: string): boolean {
  return /\b(load capacity|per shelf|uniformly distributed|drawer|channel|runner|slide)\b/i.test(`${around} ${text}`);
}

export function extractAttributes(product: AnalyzerInput): ExtractedAttributes {
  const text = analyzerCorpus(product);
  const name = product.name || "";
  const attrs: ExtractedAttributes = {};
  const brand = (product.brand || "").trim();
  if (brand) attrs.brand = brand;

  const typeFromName = name
    .replace(/\[[^\]]*]/g, " ")
    .replace(/\bwith indicator\b/gi, " ")
    .replace(AXIS_STRIP, " ")
    .replace(/[—–\-|,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (product.subCategoryName) attrs.productType = product.subCategoryName;
  else if (typeFromName) attrs.productType = typeFromName;

  const series =
    firstMatch(text, /\bseries[:\s]+([A-Za-z0-9][A-Za-z0-9+.\- ]{1,40})/i) ||
    firstMatch(name, /\b(silver|advance|lifeline|life line(?: plus)?|maxima\+?|optima\+?|homecab|myrius nextgen|roma|tresa|deko|fireguard|flamegard)\b/i);
  if (series) attrs.series = titleCase((series[1] || series[0]).replace(/\bseries\b/i, "").trim());

  const ft3 = firstMatch(text, /(\d+(?:\.\d+)?)\s*(?:ft|feet|foot)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:ft|feet|foot)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:ft|feet|foot)/i);
  if (ft3) attrs.dimensions = prettyFtDim(ft3[1], ft3[2], ft3[3]);
  if (!attrs.dimensions) {
    const ft2 = firstMatch(text, /(\d+(?:\.\d+)?)\s*(?:ft|feet|foot)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:ft|feet|foot)/i);
    if (ft2) attrs.dimensions = prettyFtDim(ft2[1], ft2[2]);
  }
  if (!attrs.dimensions) {
    const sheet = firstMatch(text, /\b(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)(?:\s*[x×]\s*(\d+(?:\.\d+)?))?\b/);
    if (sheet && !/module/i.test(text.slice(Math.max(0, (sheet.index || 0) - 12), (sheet.index || 0) + 20))) {
      attrs.dimensions = sheet[3] ? `${sheet[1]} x ${sheet[2]} x ${sheet[3]}` : `${sheet[1]} x ${sheet[2]}`;
    }
  }

  const shelf = firstMatch(text, /(\d+)\s*(?:shelf|shelves|tier|tiers|layer|layers)\b/i) || firstMatch(text, /number of shelves[:\s]+(\d+)/i);
  if (shelf) attrs.shelfCount = `${shelf[1]} Shelf`;

  const moduleHit =
    firstMatch(name, /\b(\d+)\s*(?:module|modules)\b/i) ||
    firstMatch(text, /\b(\d+)\s*(?:module|modules)\b/i) ||
    firstMatch(name, /\b(\d+)\s*M\b/) ||
    firstMatch(product.unit || "", /\b(\d+)\s*M\b/);
  if (moduleHit) {
    const n = Number(moduleHit[1]);
    if (n >= 1 && n <= 18) attrs.module = `${n} Module`;
  }

  const way = firstMatch(text, /\b(\d+)\s*(?:way|gang)\b/i);
  if (way) attrs.way = `${way[1]} Way`;
  const poles = firstMatch(text, /\b(\d+)\s*(?:pole|poles|p)\b/i) || firstMatch(name, /\b(SP|DP|TP|FP|TPN)\b/);
  if (poles) attrs.poles = /^\d+$/.test(poles[1]) ? `${poles[1]} Pole` : poles[1].toUpperCase();
  const channels = firstMatch(text, /\b(\d+)\s*(?:channel|channels|ch)\b/i);
  if (channels) attrs.channels = `${channels[1]} Channel`;
  const ports = firstMatch(text, /\b(\d+)\s*(?:port|ports)\b/i);
  if (ports) attrs.ports = `${ports[1]} Port`;
  const resolution = firstMatch(text, /\b(\d+(?:\.\d+)?)\s*MP\b/i);
  if (resolution) attrs.resolution = `${resolution[1]} MP`;

  const wire = firstMatch(text, /(\d+(?:\.\d+)?)\s*(?:sq\.?\s*mm|sqmm|mm2|mm²)\b/i);
  if (wire) attrs.wireSqMm = `${wire[1]} sq mm`;

  const length =
    firstMatch(name, /(\d+(?:\.\d+)?)\s*(?:mtrs?|meters?|metres?|m)\b/i) ||
    firstMatch(text, /(\d+(?:\.\d+)?)\s*(?:mtrs?|meters?|metres?)\b/i) ||
    firstMatch(product.unit || "", /(\d+(?:\.\d+)?)\s*(?:m|mtr)\b/i);
  if (length && !attrs.module) attrs.length = `${length[1]} m`;
  else if (length && Number(length[1]) >= 10) attrs.length = `${length[1]} m`;

  const watt = firstMatch(text, /(\d+(?:\.\d+)?)\s*W\b/);
  if (watt) attrs.wattage = `${watt[1]} W`;
  const current = firstMatch(name, /(\d+(?:\.\d+)?)\s*A\b/) || firstMatch(text, /(\d+(?:\.\d+)?)\s*A\b/);
  if (current) attrs.current = `${current[1]} A`;
  const cct = firstMatch(text, /\b(\d{3,5})\s*K\b/) || firstMatch(text, /\b(warm white|cool white|daylight|natural white)\b/i);
  if (cct) attrs.cct = /k$/i.test(cct[0]) ? `${cct[1]}K` : titleCase(cct[1] || cct[0]);
  const thickness = firstMatch(text, /(\d+(?:\.\d+)?)\s*mm\b/i);
  if (thickness && !attrs.wireSqMm) attrs.thickness = `${thickness[1]} mm`;

  const frac = firstMatch(text, /\b(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)\s*(?:"|”|inches|inch|in)\b/i);
  if (frac) attrs.size = prettyInchFraction(frac[0]);
  if (!attrs.size) {
    const inch = firstMatch(name, /(\d+(?:\.\d+)?)\s*(?:inch|in|")\b/i);
    if (inch) attrs.size = `${inch[1]} inch`;
  }
  if (!attrs.size && !attrs.dimensions) {
    const mm = firstMatch(name, /(\d+(?:\.\d+)?)\s*mm\b/i);
    if (mm && !attrs.wireSqMm) attrs.size = `${mm[1]} mm`;
  }

  for (const finish of FINISHES) {
    if (finish.pattern.test(text)) {
      attrs.finish = finish.value;
      break;
    }
  }

  const upright = firstMatch(text, /\b(orange|blue|white|red|black|yellow|green|grey|gray)\s+uprights?\b/i);
  if (upright) attrs.colour = titleCase(upright[1] === "gray" ? "Grey" : upright[1]);
  if (!attrs.colour) {
    const colourHit = firstMatch(name, new RegExp(`\\b(${COLOURS.join("|")})\\b`, "i")) || firstMatch(text, /\bcolou?r[:\s]+([A-Za-z]+)/i);
    if (colourHit) {
      const raw = (colourHit[1] || colourHit[0]).toLowerCase();
      attrs.colour = titleCase(raw === "gray" ? "Grey" : raw);
    }
  }

  const load =
    firstMatch(text, /load capacity[:\s]+(\d+(?:\.\d+)?)\s*kg/i) ||
    firstMatch(text, /(\d+(?:\.\d+)?)\s*kg\s*(?:per shelf|load|capacity)/i);
  if (load) attrs.loadCapacity = `${load[1]} kg`;
  else if (/\b(rack|drawer|channel|runner|slide)\b/i.test(text) && firstMatch(product.unit || "", /(\d+(?:\.\d+)?)\s*kg\b/i)) {
    attrs.loadCapacity = `${firstMatch(product.unit || "", /(\d+(?:\.\d+)?)\s*kg\b/i)![1]} kg`;
  }

  const volume = firstMatch(text, /(\d+(?:\.\d+)?)\s*(ml|l|ltr|litre|litres)\b/i);
  if (volume) attrs.volume = `${volume[1]} ${/^ml$/i.test(volume[2]) ? "ml" : "L"}`;
  const packOf = firstMatch(text, /\bpack\s+of\s+(\d+)\b/i) || firstMatch(text, /\b(\d+)\s*(?:pcs|pc|pieces)\b/i);
  if (packOf) attrs.packSize = `Pack of ${packOf[1]}`;

  const weightHits = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(kg|g|gm)\b/gi)];
  for (const hit of weightHits) {
    const around = text.slice(Math.max(0, (hit.index || 0) - 28), (hit.index || 0) + hit[0].length + 28);
    if (attrs.loadCapacity && hit[0].toLowerCase().includes(attrs.loadCapacity.split(" ")[0])) continue;
    if (isLoadContext(text, around) && /kg/i.test(hit[2])) {
      if (!attrs.loadCapacity) attrs.loadCapacity = `${hit[1]} kg`;
      continue;
    }
    if (!attrs.packWeight) attrs.packWeight = `${hit[1]} ${/^g/i.test(hit[2]) ? "g" : "kg"}`;
  }

  return attrs;
}

export function familyKey(product: AnalyzerInput, attributes = extractAttributes(product)): string {
  const brand = (product.brand || attributes.brand || "").trim().toLowerCase();
  const raw = `${product.name} ${attributes.series || ""}`;
  const family = raw
    .toLowerCase()
    .replace(/\[[^\]]*]/g, " ")
    .replace(/\bwith indicator\b/g, " ")
    .replace(AXIS_STRIP, " ")
    .replace(/[^a-z0-9+]+/g, " ")
    .replace(/\b(?:x|ft|mm|inch|in)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${brand}::${family}`;
}

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, " ")
    .split(" ")
    .filter((token) => token.length > 1 && !["the", "and", "for", "with"].includes(token));
}

export function familySimilarity(a: string, b: string): number {
  const left = new Set(tokens(a.split("::")[1] || a));
  const right = new Set(tokens(b.split("::")[1] || b));
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  for (const token of left) if (right.has(token)) overlap += 1;
  return overlap / Math.max(left.size, right.size);
}

function sameBrand(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  if (!left || !right) return left === right;
  return left === right || left.includes(right) || right.includes(left);
}

function optionAxes(attributes: ExtractedAttributes): Record<string, string> {
  const skip = new Set(["brand", "productType", "series"]);
  const options: Record<string, string> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (!skip.has(key) && value) options[key] = value;
  }
  return options;
}

function differingAxes(members: { options: Record<string, string> }[]): string[] {
  const keys = new Set<string>();
  for (const member of members) for (const key of Object.keys(member.options)) keys.add(key);
  return [...keys].filter((key) => new Set(members.map((member) => member.options[key] || "")).size > 1).sort();
}

function groupTitle(product: AnalyzerProduct, attributes: ExtractedAttributes): string {
  const family = familyKey(product, attributes).split("::")[1] || product.name;
  const titled = titleCase(family);
  return product.brand ? `${product.brand} ${titled}`.trim() : titled;
}

let categoryCache: { at: number; rows: CategoryRow[] } | null = null;

function loadCategories(): CategoryRow[] {
  if (categoryCache && Date.now() - categoryCache.at < 5000) return categoryCache.rows;
  const rows = getSqlite()
    .prepare(
      `SELECT c.id, c.name, c.parent_id as parentId, p.name as parentName
       FROM categories c LEFT JOIN categories p ON p.id = c.parent_id
       ORDER BY c.name`,
    )
    .all() as CategoryRow[];
  categoryCache = { at: Date.now(), rows };
  return rows;
}

type IndexedProduct = AnalyzerProduct & {
  attributes: ExtractedAttributes;
  family: string;
  options: Record<string, string>;
};

const catalogIndex = new WeakMap<AnalyzerProduct[], IndexedProduct[]>();

function indexCatalog(catalog: AnalyzerProduct[]): IndexedProduct[] {
  const cached = catalogIndex.get(catalog);
  if (cached) return cached;
  const indexed = catalog.map((product) => {
    const attributes = extractAttributes(product);
    return { ...product, attributes, family: familyKey(product, attributes), options: optionAxes(attributes) };
  });
  catalogIndex.set(catalog, indexed);
  return indexed;
}

function indexedProduct(catalog: AnalyzerProduct[], product: AnalyzerProduct): IndexedProduct {
  return indexCatalog(catalog).find((row) => row.id === product.id && row.id) || {
    ...product,
    attributes: extractAttributes(product),
    family: familyKey(product),
    options: optionAxes(extractAttributes(product)),
  };
}

function mapCategory(categories: CategoryRow[], categoryName: string, subCategoryName: string): { category: CategoryRef | null; subCategory: CategoryRef | null } {
  const needle = `${categoryName} ${subCategoryName}`.trim().toLowerCase();
  const sub =
    categories.find((row) => row.parentId && row.name.toLowerCase() === subCategoryName.toLowerCase()) ||
    categories.find((row) => row.parentId && needle && row.name.toLowerCase().includes(subCategoryName.toLowerCase()) && subCategoryName) ||
    null;
  const parent =
    (sub?.parentId ? categories.find((row) => row.id === sub.parentId) : null) ||
    categories.find((row) => !row.parentId && row.name.toLowerCase() === categoryName.toLowerCase()) ||
    null;
  return {
    category: parent ? { id: parent.id, name: parent.name } : sub && !sub.parentId ? { id: sub.id, name: sub.name } : null,
    subCategory: sub && sub.parentId ? { id: sub.id, name: sub.name } : null,
  };
}

function suggestCategory(product: AnalyzerInput, attributes: ExtractedAttributes, categories: CategoryRow[]): { category: CategoryRef | null; subCategory: CategoryRef | null } {
  if (product.categoryName || product.subCategoryName) {
    const mapped = mapCategory(categories, product.categoryName || product.category || "", product.subCategoryName || "");
    if (mapped.category || mapped.subCategory) return mapped;
  }
  const text = analyzerCorpus(product).toLowerCase();
  const rules: { test: RegExp; category: string; sub: string }[] = [
    { test: /slotted angle|storage rack|shelving/, category: "General Construction Materials", sub: "Storage Racks and Shelving" },
    { test: /fr-lsh|low smoke/, category: "Electrical & Lighting", sub: "FR-LSH and Low Smoke Wires" },
    { test: /\bwire\b|sq mm|sqmm/, category: "Electrical & Lighting", sub: "Single Core FR Wires" },
    { test: /blank plate|mounting plate|switch plate|plate with frame/, category: "General Construction Materials", sub: "Blank Plates and Mounting Plates" },
    { test: /modular switch|\bswitch\b/, category: "Electrical & Lighting", sub: "Modular Switches" },
    { test: /drawer channel|drawer runner|telescopic/, category: "Furniture & Cabinet Hardware", sub: "Telescopic Drawer Channels" },
  ];
  for (const rule of rules) {
    if (rule.test.test(text) || rule.test.test((attributes.productType || "").toLowerCase())) {
      return mapCategory(categories, rule.category, rule.sub);
    }
  }
  return { category: null, subCategory: null };
}

function existingVariantKeys(products: AnalyzerProduct[], family: string, brand: string): Set<string> {
  const keys = new Set<string>();
  for (const product of indexCatalog(products)) {
    const attrs = product.attributes;
    if (!sameBrand(product.brand, brand) && brand) continue;
    if (familySimilarity(product.family, family) < 0.45) continue;
    keys.add(JSON.stringify(product.options));
    if (attrs.shelfCount) keys.add(`shelf:${attrs.shelfCount}`);
    if (attrs.module) keys.add(`module:${attrs.module}`);
    if (attrs.wireSqMm) keys.add(`wire:${attrs.wireSqMm}`);
    if (attrs.length) keys.add(`length:${attrs.length}`);
    if (attrs.colour) keys.add(`colour:${attrs.colour}`);
    if (attrs.finish) keys.add(`finish:${attrs.finish}`);
    if (attrs.dimensions) keys.add(`dim:${attrs.dimensions}`);
  }
  return keys;
}

export function categoryMissingVariants(product: AnalyzerInput, attributes: ExtractedAttributes, catalog: AnalyzerProduct[]): MissingMarketVariant[] {
  const text = analyzerCorpus(product).toLowerCase();
  const family = familyKey(product, attributes);
  const present = existingVariantKeys(catalog, family, product.brand || "");
  const missing: MissingMarketVariant[] = [];
  const push = (name: string, attrs: Record<string, string>, reason: string, key: string) => {
    if (present.has(key) || present.has(JSON.stringify(attrs))) return;
    missing.push({ name, attributes: attrs, reason });
  };

  if (/slotted angle|storage rack|shelving/.test(text) || attributes.shelfCount) {
    for (const shelf of ["3 Shelf", "4 Shelf", "5 Shelf", "6 Shelf"]) {
      if (shelf === attributes.shelfCount) continue;
      push(
        `${shelf} Slotted Angle Storage Rack${attributes.dimensions ? ` — ${attributes.dimensions}` : ""}${attributes.finish ? ` — ${attributes.finish}` : ""}`,
        { ...optionAxes(attributes), shelfCount: shelf },
        "Slotted angle racks in India are commonly sold in 3, 4, 5 and 6 shelf heights.",
        `shelf:${shelf}`,
      );
    }
    for (const dim of ["6ft x 3ft x 1.5ft", "6ft x 4ft x 1.5ft", "7ft x 3ft x 1ft", "7ft x 4ft x 1.5ft"]) {
      if (dim === attributes.dimensions) continue;
      push(
        `${attributes.shelfCount || "5 Shelf"} Slotted Angle Storage Rack — ${dim}`,
        { ...optionAxes(attributes), dimensions: dim },
        "Other rack footprints sold in the Indian market.",
        `dim:${dim}`,
      );
    }
    for (const finish of ["Base Finish", "Powder Coated"]) {
      if (finish === attributes.finish) continue;
      push(
        `${finish} ${attributes.shelfCount || ""} Slotted Angle Storage Rack`.replace(/\s+/g, " ").trim(),
        { ...optionAxes(attributes), finish },
        "Racks are sold in base finish and powder-coated finishes.",
        `finish:${finish}`,
      );
    }
  }

  if (/\bwire\b|sq mm|sqmm|fr wire/.test(text) || attributes.wireSqMm) {
    for (const size of ["0.75 sq mm", "1 sq mm", "1.5 sq mm", "2.5 sq mm", "4 sq mm", "6 sq mm"]) {
      if (size === attributes.wireSqMm) continue;
      push(`${product.brand || ""} FR Wire ${size}`.trim(), { ...optionAxes(attributes), wireSqMm: size }, "House wires in India are sold in standard sq mm sizes.", `wire:${size}`);
    }
    for (const length of ["90 m", "180 m", "300 m"]) {
      if (length === attributes.length) continue;
      push(`${product.brand || ""} FR Wire ${length} coil`.trim(), { ...optionAxes(attributes), length }, "Standard coil lengths for FR wires.", `length:${length}`);
    }
    for (const colour of ["Red", "Yellow", "Blue", "Black", "Green"]) {
      if (colour === attributes.colour) continue;
      push(`${product.brand || ""} FR Wire ${colour}`.trim(), { ...optionAxes(attributes), colour }, "FR wires are sold in standard insulation colours.", `colour:${colour}`);
    }
  }

  if (/plate|module/.test(text) || attributes.module) {
    for (let n = 1; n <= 16; n += 1) {
      const moduleValue = `${n} Module`;
      if (moduleValue === attributes.module) continue;
      push(
        `${product.brand || ""} ${attributes.series || ""} ${moduleValue} Plate`.replace(/\s+/g, " ").trim(),
        { ...optionAxes(attributes), module: moduleValue },
        "Modular switch plates in India are sold from 1 to 16 modules.",
        `module:${moduleValue}`,
      );
    }
  }

  return missing.slice(0, 18);
}

export function loadAnalyzerCatalog(): AnalyzerProduct[] {
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(
      `SELECT p.id, p.sku, p.name, p.brand, p.unit, p.summary, p.details_html as detailsHtml, p.enabled,
              (SELECT c.id FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = p.id ORDER BY CASE WHEN c.parent_id IS NULL THEN 1 ELSE 0 END, c.id LIMIT 1) as leafId,
              (SELECT COALESCE(SUM(i.qty), 0) FROM inventory i JOIN variants v ON v.id = i.variant_id WHERE v.product_id = p.id) as qty,
              (SELECT v.price_paise FROM variants v WHERE v.product_id = p.id ORDER BY v.id LIMIT 1) as pricePaise,
              m.group_id as groupId, g.name as groupName, g.brand as groupBrand, g.axes as groupAxes, m.options as groupOptions
       FROM products p
       LEFT JOIN product_group_members m ON m.product_id = p.id
       LEFT JOIN product_groups g ON g.id = m.group_id
       WHERE p.deleted_at IS NULL
       ORDER BY p.id`,
    )
    .all() as Array<{
    id: number;
    sku: string;
    name: string;
    brand: string;
    unit: string;
    summary: string;
    detailsHtml: string;
    enabled: number;
    leafId: number | null;
    qty: number;
    pricePaise: number | null;
    groupId: number | null;
    groupName: string | null;
    groupBrand: string | null;
    groupAxes: string | null;
    groupOptions: string | null;
  }>;
  const categories = loadCategories();
  const categoryById = new Map(categories.map((row) => [row.id, row]));
  const facetRows = sqlite.prepare(`SELECT product_id as productId, facet_key as key, facet_value as value FROM product_facets`).all() as {
    productId: number;
    key: string;
    value: string;
  }[];
  const facets = new Map<number, Record<string, string>>();
  for (const row of facetRows) {
    const current = facets.get(row.productId) || {};
    current[row.key] = current[row.key] ? `${current[row.key]} ${row.value}` : row.value;
    facets.set(row.productId, current);
  }
  return rows.map((row) => {
    const leaf = row.leafId ? categoryById.get(row.leafId) : undefined;
    const parent = leaf?.parentId ? categoryById.get(leaf.parentId) : leaf;
    return {
      id: row.id,
      sku: row.sku,
      name: row.name,
      brand: row.brand,
      unit: row.unit,
      summary: row.summary,
      detailsHtml: row.detailsHtml,
      categoryId: parent?.id || leaf?.id || null,
      categoryName: parent?.name || leaf?.name || "",
      subCategoryId: leaf?.parentId ? leaf.id : null,
      subCategoryName: leaf?.parentId ? leaf.name : "",
      facets: facets.get(row.id) || {},
      groupId: row.groupId,
      groupName: row.groupName,
      groupBrand: row.groupBrand || "",
      groupAxes: parseJson<string[]>(row.groupAxes, []),
      groupOptions: parseJson<Record<string, string>>(row.groupOptions, {}),
      pricePaise: row.pricePaise || 0,
      qty: row.qty || 0,
      enabled: Boolean(row.enabled),
    };
  });
}

function asAnalyzerProduct(input: AnalyzerInput, catalog: AnalyzerProduct[]): AnalyzerProduct {
  if (input.id) {
    const found = catalog.find((row) => row.id === input.id);
    if (found) return found;
  }
  return {
    id: input.id || 0,
    sku: input.sku || "",
    name: input.name,
    brand: input.brand || "",
    unit: input.unit || "",
    summary: input.summary || input.description || "",
    detailsHtml: input.detailsHtml || input.description || "",
    categoryId: null,
    categoryName: input.categoryName || input.category || "",
    subCategoryId: null,
    subCategoryName: input.subCategoryName || "",
    facets: input.facets || {},
    groupId: null,
    groupName: null,
    groupBrand: "",
    groupAxes: [],
    groupOptions: {},
    pricePaise: 0,
    qty: 0,
    enabled: true,
  };
}

function membersCompatible(a: ExtractedAttributes, b: ExtractedAttributes): boolean {
  const left = optionAxes(a);
  const right = optionAxes(b);
  const shared = Object.keys(left).filter((key) => right[key]);
  if (!shared.length) return Object.keys(left).length > 0 || Object.keys(right).length > 0;
  const overlap = shared.filter((key) => left[key] === right[key]).length;
  const differ = shared.filter((key) => left[key] !== right[key]).length;
  return overlap + differ > 0;
}

function findFamilyMembers(product: AnalyzerProduct, catalog: AnalyzerProduct[], attributes: ExtractedAttributes): AnalyzerProduct[] {
  const family = familyKey(product, attributes);
  return indexCatalog(catalog).filter((candidate) => {
    if (candidate.id === product.id) return true;
    if (!sameBrand(candidate.brand, product.brand)) return false;
    const score = familySimilarity(family, candidate.family);
    if (score < 0.5) return false;
    return membersCompatible(attributes, candidate.attributes);
  });
}

function findExistingGroup(product: AnalyzerProduct, catalog: AnalyzerProduct[], attributes: ExtractedAttributes): { groupId: number; members: AnalyzerProduct[] } | null {
  const family = familyKey(product, attributes);
  const grouped = indexCatalog(catalog).filter((row) => row.groupId);
  const byGroup = new Map<number, IndexedProduct[]>();
  for (const row of grouped) {
    const list = byGroup.get(row.groupId!) || [];
    list.push(row);
    byGroup.set(row.groupId!, list);
  }
  let best: { groupId: number; members: AnalyzerProduct[]; score: number } | null = null;
  for (const [groupId, members] of byGroup) {
    const sample = members[0];
    if (!sameBrand(sample.brand || sample.groupBrand, product.brand)) continue;
    const score = Math.max(
      familySimilarity(family, sample.family),
      familySimilarity(family, `${(sample.groupBrand || sample.brand).toLowerCase()}::${(sample.groupName || "").toLowerCase()}`),
    );
    if (score < 0.45) continue;
    if (!membersCompatible(attributes, sample.attributes)) continue;
    if (!best || score > best.score) best = { groupId, members, score };
  }
  return best ? { groupId: best.groupId, members: best.members } : null;
}

function proposalFrom(product: AnalyzerProduct, members: AnalyzerProduct[], groupId: number | null, attributes: ExtractedAttributes, catalog: AnalyzerProduct[]): GroupProposal {
  const parsed = members.map((member) => ({ member, options: indexedProduct(catalog, member).options }));
  const axes = differingAxes(parsed.map((row) => ({ options: row.options })));
  const usableAxes = axes.length ? axes : Object.keys(optionAxes(attributes)).slice(0, 3);
  return {
    action: groupId ? "extend" : "create",
    groupId,
    title: members.find((member) => member.groupName)?.groupName || groupTitle(product, attributes),
    brand: product.brand,
    axes: usableAxes,
    members: parsed.map(({ member, options }) => ({
      productId: member.id,
      sku: member.sku,
      name: member.name,
      options,
      pricePaise: member.pricePaise,
      qty: member.qty,
    })),
  };
}

export function analyzeProductRules(input: AnalyzerInput, catalog = loadAnalyzerCatalog()): ProductAnalysis {
  const categories = loadCategories();
  const product = asAnalyzerProduct(input, catalog);
  const attributes = extractAttributes(product);
  const suggested = suggestCategory(product, attributes, categories);
  const familyMembers = findFamilyMembers(product, catalog, attributes).filter((row) => row.id);
  const ungroupedSiblings = familyMembers.filter((row) => row.id !== product.id && !row.groupId);
  const existingGroup = product.groupId
    ? { groupId: product.groupId, members: catalog.filter((row) => row.groupId === product.groupId) }
    : findExistingGroup(product, catalog, attributes);
  const missing = categoryMissingVariants(product, attributes, catalog);
  const groupedAlready = Boolean(product.groupId);

  let verdict: AnalyzerVerdict = "STANDALONE";
  let confidence: AnalyzerConfidence = "review";
  let reason = "No close catalog siblings or market-variant template matched this SKU.";
  let matching: GroupProposal | null = null;

  if (groupedAlready && missing.length === 0) {
    verdict = "ALREADY_GROUPED";
    confidence = "high";
    reason = `Already in group “${product.groupName || product.groupId}”.`;
    matching = proposalFrom(product, existingGroup?.members || [product], product.groupId, attributes, catalog);
  } else if (groupedAlready && missing.length) {
    verdict = "EXPANDABLE_MISSING_VARIANTS";
    confidence = "medium";
    reason = `Already grouped, and ${missing.length} market variants are still missing from the catalog.`;
    matching = proposalFrom(product, existingGroup?.members || [product], product.groupId, attributes, catalog);
  } else if (existingGroup && !groupedAlready) {
    const members = [...existingGroup.members, product];
    matching = proposalFrom(product, members, existingGroup.groupId, attributes, catalog);
    verdict = "CAN_GROUP_EXISTING";
    confidence = familySimilarity(familyKey(product, attributes), indexedProduct(catalog, existingGroup.members[0]).family) >= 0.7 ? "high" : "medium";
    reason = `Can extend existing group “${existingGroup.members[0]?.groupName || existingGroup.groupId}” with this SKU.`;
  } else if (ungroupedSiblings.length) {
    const members = [product, ...ungroupedSiblings];
    matching = proposalFrom(product, members, null, attributes, catalog);
    const axes = matching.axes;
    verdict = "CAN_GROUP_EXISTING";
    confidence = axes.length && members.length >= 2 ? "high" : "medium";
    reason = `Matches ${ungroupedSiblings.length} ungrouped sibling SKU${ungroupedSiblings.length === 1 ? "" : "s"} on ${axes.join(", ") || "shared family"}.`;
  } else if (missing.length) {
    verdict = "EXPANDABLE_MISSING_VARIANTS";
    confidence = attributes.productType || attributes.shelfCount || attributes.module || attributes.wireSqMm ? "medium" : "review";
    reason = `No sibling SKU is in the catalog yet, but ${missing.length} market variants are commonly sold.`;
  }

  if (!suggested.category && !suggested.subCategory) confidence = "review";
  if (confidence === "review" && verdict === "CAN_GROUP_EXISTING") {
    reason = `${reason} Category mapping needs a review.`;
  }

  return {
    productId: product.id || null,
    sku: product.sku,
    name: product.name,
    brand: product.brand,
    verdict,
    confidence,
    reason,
    suggestedCategory: suggested.category,
    suggestedSubCategory: suggested.subCategory,
    attributes,
    matchingExistingProducts: matching,
    missingMarketVariants: missing,
    sources: [],
    researchMode: "rules_fallback",
    categoryId: product.subCategoryId || product.categoryId,
    categoryName: product.subCategoryName || product.categoryName,
    groupId: product.groupId,
  };
}

function matchesQuery(row: ProductAnalysis, query: CatalogScanQuery): boolean {
  if (query.verdict && row.verdict !== query.verdict) return false;
  if (query.confidence && row.confidence !== query.confidence) return false;
  if (query.categoryId && row.categoryId !== query.categoryId && row.suggestedCategory?.id !== query.categoryId && row.suggestedSubCategory?.id !== query.categoryId) {
    return false;
  }
  if (query.productIds?.length && (!row.productId || !query.productIds.includes(row.productId))) return false;
  if (query.q) {
    const hay = `${row.name} ${row.sku} ${row.brand} ${row.reason}`.toLowerCase();
    if (!hay.includes(query.q.toLowerCase())) return false;
  }
  return true;
}

export function searchAnalyzerProducts(q: string, limit = 20): { id: number; sku: string; name: string; brand: string }[] {
  const term = q.trim().toLowerCase();
  const catalog = loadAnalyzerCatalog().filter((product) => product.enabled || product.sku.startsWith("CM-DRAFT-"));
  const rows = term
    ? catalog.filter((product) => `${product.name} ${product.sku} ${product.brand}`.toLowerCase().includes(term))
    : catalog;
  return rows.slice(0, Math.max(1, Math.min(limit, 50))).map((product) => ({ id: product.id, sku: product.sku, name: product.name, brand: product.brand }));
}

export function scanCatalog(query: CatalogScanQuery = {}): CatalogScanResult {
  const catalog = loadAnalyzerCatalog();
  indexCatalog(catalog);
  const analyses = catalog.filter((product) => product.enabled || product.sku.startsWith("CM-DRAFT-")).map((product) => analyzeProductRules(product, catalog));
  const scoped = query.productIds?.length ? analyses.filter((row) => row.productId && query.productIds!.includes(row.productId)) : analyses;
  const summary = {
    total: scoped.length,
    needsReview: scoped.filter((row) => row.confidence === "review").length,
    ALREADY_GROUPED: scoped.filter((row) => row.verdict === "ALREADY_GROUPED").length,
    CAN_GROUP_EXISTING: scoped.filter((row) => row.verdict === "CAN_GROUP_EXISTING").length,
    EXPANDABLE_MISSING_VARIANTS: scoped.filter((row) => row.verdict === "EXPANDABLE_MISSING_VARIANTS").length,
    STANDALONE: scoped.filter((row) => row.verdict === "STANDALONE").length,
  };
  const filtered = scoped.filter((row) => matchesQuery(row, { ...query, productIds: undefined }));
  const offset = Math.max(0, query.offset || 0);
  const limit = Math.min(query.limit && query.limit > 200 ? query.limit : 200, Math.max(1, query.limit || 50));
  return {
    total: filtered.length,
    summary,
    categories: loadCategories().map((row) => ({ id: row.id, name: row.name, parentId: row.parentId })),
    rows: filtered.slice(offset, offset + limit),
  };
}

export function analysisToCsv(rows: ProductAnalysis[]): string {
  const header = ["sku", "name", "brand", "verdict", "confidence", "reason", "category", "subCategory", "attributes", "groupTitle", "missingCount"];
  const lines = [header.join(",")];
  for (const row of rows) {
    const values = [
      row.sku,
      row.name,
      row.brand,
      row.verdict,
      row.confidence,
      row.reason,
      row.suggestedCategory?.name || "",
      row.suggestedSubCategory?.name || "",
      JSON.stringify(row.attributes),
      row.matchingExistingProducts?.title || "",
      String(row.missingMarketVariants.length),
    ].map((value) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value));
    lines.push(values.join(","));
  }
  return lines.join("\n");
}

export function loadProductById(productId: number): AnalyzerProduct | null {
  return loadAnalyzerCatalog().find((row) => row.id === productId) || null;
}
