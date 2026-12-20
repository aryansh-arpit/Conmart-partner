/**
 * Deterministic Tap-to-Order parser. No paid speech or LLM APIs.
 * Normalizes Devanagari / Hinglish, splits multi-item speech, then matches
 * live catalog products with the same synonym expansion as search.
 */

import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";
import { absoluteImageUrl } from "./site-url";
import { currentSearchPlan, haystackForProduct } from "./search-suggest";
import { needsBoundary, productMatchesPlan, rankSearchHit, termHits } from "./search-synonyms";

export const VOICE_ORDER_TEXT_MAX = 2000;
export const VOICE_ORDER_QTY_MIN = 1;
export const VOICE_ORDER_QTY_MAX = 999;

export type VoiceOrderStatus = "matched" | "needs_shade" | "out_of_stock" | "not_found";

export type VoiceOrderMatch = {
  productId: number;
  variantId: number;
  slug: string;
  name: string;
  sku: string;
  pricePaise: number;
  mrpPaise: number | null;
  imageUrl: string | null;
  stock: number;
  shadePicker: boolean;
  shadeRequired: boolean;
};

export type VoiceOrderItem = {
  rawPhrase: string;
  cleanedQuery: string;
  quantity: number;
  unitHint: string | null;
  status: VoiceOrderStatus;
  bestMatch: VoiceOrderMatch | null;
  alternatives: VoiceOrderMatch[];
};

export type VoiceOrderSummary = {
  totalItems: number;
  matchedCount: number;
  needsShadeCount: number;
  outOfStockCount: number;
  notFoundCount: number;
};

export type VoiceOrderResult = {
  city: string;
  originalText: string;
  items: VoiceOrderItem[];
  summary: VoiceOrderSummary;
};

export type ParsedVoicePhrase = {
  rawPhrase: string;
  cleanedQuery: string;
  quantity: number;
  unitHint: string | null;
};

const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9",
};

/** Longest phrases first so multi-word brands win over single tokens. */
const DEVANAGARI_PHRASES: [string, string][] = [
  ["एशियन पेंट्स", "asian paints"],
  ["एशियन पेट्स", "asian paints"],
  ["ट्रैक्टर इमल्शन", "tractor emulsion"],
  ["ट्रैक्टर इमल्सन", "tractor emulsion"],
  ["व्हाइट सीमेंट", "white cement"],
  ["अल्ट्राटेक", "ultratech"],
  ["अल्ट्रा टेक", "ultratech"],
  ["एसीसी", "acc"],
  ["अंबुजा", "ambuja"],
  ["अम्बुजा", "ambuja"],
  ["बिरला", "birla"],
  ["सीमेंट", "cement"],
  ["सिमेंट", "cement"],
  ["पुट्टी", "putty"],
  ["पुटी", "putty"],
  ["पेंट्स", "paints"],
  ["पेंट", "paint"],
  ["सरिया", "sariya"],
  ["सरिये", "sariya"],
  ["कमोड", "commode"],
  ["कमोड्स", "commode"],
  ["टोटी", "toti"],
  ["टोंटी", "toti"],
  ["नल", "nal"],
  ["बिब कॉक", "bib cock"],
  ["बिब काक", "bib cock"],
  ["एल्बो", "elbow"],
  ["ऐल्बो", "elbow"],
  ["सीपीवीसी", "cpvc"],
  ["सी पी वी सी", "cpvc"],
  ["कब्जा", "kabja"],
  ["कब्ज़े", "kabja"],
  ["पाइप", "pipe"],
  ["तार", "taar"],
  ["स्विच", "switch"],
  ["टाइल्स", "tiles"],
  ["टाइल", "tiles"],
  ["ईंट", "brick"],
  ["ईंटें", "brick"],
  ["बालू", "sand"],
  ["बालु", "sand"],
  ["गिट्टी", "aggregate"],
  ["गिटटी", "aggregate"],
  ["सफेद", "white"],
  ["सफ़ेद", "white"],
  ["काला", "black"],
  ["बोरी", "bori"],
  ["बोरीयां", "bori"],
  ["बैग", "bag"],
  ["बाल्टी", "bucket"],
  ["बालटिन", "bucket"],
  ["पीस", "piece"],
  ["किलो", "kg"],
  ["लीटर", "litre"],
  ["बंडल", "bundle"],
  ["डिब्बा", "box"],
  ["डिब्बे", "box"],
  ["शीट", "sheet"],
  ["और", "aur"],
  ["तथा", "aur"],
  ["फिर", "phir"],
  ["चाहिए", "chahiye"],
  ["भेज दो", "bhej do"],
  ["दे दो", "de do"],
  ["प्लीज", "please"],
  ["ऑर्डर", "order"],
  ["भाईया", "bhaiya"],
  ["भैया", "bhaiya"],
  ["लगाओ", "lagao"],
  ["ऐड करो", "add karo"],
];

const DEVANAGARI_NUMBERS: [string, string][] = [
  ["पच्चीस", "25"],
  ["पचास", "50"],
  ["पाँच", "5"],
  ["पांच", "5"],
  ["एक", "1"],
  ["दो", "2"],
  ["तीन", "3"],
  ["चार", "4"],
  ["छह", "6"],
  ["छे", "6"],
  ["सात", "7"],
  ["आठ", "8"],
  ["नौ", "9"],
  ["दस", "10"],
  ["बीस", "20"],
  ["सौ", "100"],
];

const ROMAN_NUMBERS: [string, string][] = [
  ["hundred", "100"],
  ["twenty", "20"],
  ["thirty", "30"],
  ["fifty", "50"],
  ["pachaas", "50"],
  ["pachas", "50"],
  ["pachees", "25"],
  ["pandrah", "15"],
  ["gyarah", "11"],
  ["paanch", "5"],
  ["chaar", "4"],
  ["three", "3"],
  ["chalis", "40"],
  ["barah", "12"],
  ["seven", "7"],
  ["eight", "8"],
  ["aath", "8"],
  ["four", "4"],
  ["five", "5"],
  ["panch", "5"],
  ["teen", "3"],
  ["saat", "7"],
  ["nine", "9"],
  ["chhe", "6"],
  ["bees", "20"],
  ["tees", "30"],
  ["char", "4"],
  ["two", "2"],
  ["one", "1"],
  ["ten", "10"],
  ["six", "6"],
  ["nau", "9"],
  ["das", "10"],
  ["sau", "100"],
  ["che", "6"],
  ["ek", "1"],
  ["do", "2"],
];

const FILLER_PHRASES = [
  "bhej do",
  "de do",
  "hai kya",
  "add karo",
  "order karo",
  "de dena",
  "bhej dena",
];

const FILLER_WORDS = new Set([
  "chahiye",
  "please",
  "pls",
  "order",
  "bhaiya",
  "bhai",
  "lagao",
  "karo",
  "dena",
  "hai",
  "hain",
  "kya",
  "mujhe",
  "mera",
  "zara",
  "jaldi",
]);

/** Generic catalog nouns that should not drive a match on their own. */
const VOICE_GENERIC_WORDS = new Set(["product", "products", "item", "items", "cheez", "saman", "samaan", "chiz"]);

const HINGE_QUERY = /\b(kabja|kabza|hinge|hinges)\b/;
const HINGE_TOOL_QUERY = /\b(jig|template|drill|tool|bit|cutter)\b/;
const HINGE_TOOL_LISTING = /\b(jig|template|drill|cutter|bit|tool)\b/;
const TAP_QUERY = /\b(toti|tonti|tap|nal)\b/;
const TAP_SHOWER_QUERY = /\b(health faucet|hand shower|jet spray)\b/;
const TAP_LISTING = /\b(bib cock|pillar cock|sink cock|angle cock|angle valve|basin tap|wall mixer|water tap|taps?)\b/;
const TAP_SHOWER_LISTING = /\b(hand shower|health faucet|jet spray)\b/;
const ELBOW_QUERY = /\b(elbow|elbo)\b/;
const ELBOW_LISTING = /\b(elbow|elbo|bend)\b/;
const CPVC_QUERY = /\bcpvc\b/;
const CPVC_LISTING = /\bcpvc\b/;
const BIB_COCK_QUERY = /\bbib cock\b/;
const BIB_COCK_LISTING = /\bbib cock\b/;

const UNIT_ALIASES: Record<string, string> = {
  bori: "bori",
  bora: "bori",
  borea: "bori",
  bag: "bag",
  bags: "bag",
  bucket: "bucket",
  buckets: "bucket",
  balti: "bucket",
  balty: "bucket",
  piece: "piece",
  pieces: "piece",
  pcs: "piece",
  pc: "piece",
  nag: "piece",
  kg: "kg",
  kilo: "kg",
  kilos: "kg",
  litre: "litre",
  liter: "litre",
  litres: "litre",
  liters: "litre",
  ltr: "litre",
  l: "litre",
  bundle: "bundle",
  bundles: "bundle",
  coil: "bundle",
  coils: "bundle",
  box: "box",
  boxes: "box",
  dibba: "box",
  sheet: "sheet",
  sheets: "sheet",
  tin: "tin",
  tins: "tin",
  packet: "packet",
  packets: "packet",
};

const SIZE_SPEC = /^\d+(?:\.\d+)?(?:mm|cm|mtr|m|inch|in|ft|kg|g|l|ltr|litre|liter|ml|w|watt|a|amp|sqft|sft|sqmm)$/i;
const SIZE_UNITS = new Set(["mm", "cm", "m", "mtr", "inch", "in", "ft", "g", "ml", "w", "watt", "amp", "sqft", "sft", "sqmm"]);
const SPLITTERS = /\s*(?:,|;|\n|\baur\b|\band\b|\bplus\b|\bphir\b|\+|\/)\s*/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replacePhrases(text: string, pairs: [string, string][]): string {
  const ordered = [...pairs].sort((a, b) => b[0].length - a[0].length);
  let next = text;
  for (const [from, to] of ordered) {
    next = next.split(from).join(` ${to} `);
  }
  return next;
}

function replaceWordNumbers(text: string, pairs: [string, string][]): string {
  const ordered = [...pairs].sort((a, b) => b[0].length - a[0].length);
  let next = ` ${text} `;
  for (const [from, to] of ordered) {
    const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(from)}(?=[^a-z0-9]|$)`, "gi");
    next = next.replace(pattern, `$1${to}`);
  }
  return next.replace(/\s+/g, " ").trim();
}

export function normalizeVoiceText(raw: string): string {
  let text = String(raw || "");
  text = text.replace(/[०-९]/g, (digit) => DEVANAGARI_DIGITS[digit] || digit);
  text = replacePhrases(text, DEVANAGARI_PHRASES);
  text = replacePhrases(text, DEVANAGARI_NUMBERS);
  text = text.toLowerCase();
  text = text.replace(/[^\p{L}\p{N}+.\s/-]/gu, " ");
  text = text.replace(/\s+/g, " ").trim();
  for (const phrase of FILLER_PHRASES) {
    text = text.replace(new RegExp(`\\b${escapeRegExp(phrase)}\\b`, "gi"), " ");
  }
  text = replaceWordNumbers(text, ROMAN_NUMBERS);
  const tokens = text
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token && !FILLER_WORDS.has(token));
  return tokens.join(" ").replace(/\s+/g, " ").trim();
}

function isSizeSpec(token: string): boolean {
  return SIZE_SPEC.test(token);
}

function unitHintOf(token: string): string | null {
  return UNIT_ALIASES[token.toLowerCase()] || null;
}

function isQuantityToken(token: string): boolean {
  return /^\d+$/.test(token);
}

function splitOnQuantityBoundaries(phrase: string): string[] {
  const tokens = phrase.split(" ").filter(Boolean);
  if (tokens.length < 3) return [phrase];
  const chunks: string[][] = [[]];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const current = chunks[chunks.length - 1];
    const seenProduct = current.some((part) => !isQuantityToken(part) && !unitHintOf(part) && part !== "x");
    const next = tokens[i + 1] || "";
    const afterUnit = tokens[i + 2] || "";
    const sizeFollows = SIZE_UNITS.has(next);
    const startsNewItem =
      seenProduct &&
      isQuantityToken(token) &&
      !isSizeSpec(token) &&
      !sizeFollows &&
      ((unitHintOf(next) && Boolean(afterUnit) && !isQuantityToken(afterUnit)) ||
        (!unitHintOf(next) && Boolean(next) && !isSizeSpec(next) && !isQuantityToken(next)));
    if (startsNewItem && current.length) chunks.push([]);
    chunks[chunks.length - 1].push(token);
  }
  return chunks.map((chunk) => chunk.join(" ")).filter(Boolean);
}

export function splitVoiceItems(normalized: string): string[] {
  const text = normalized.trim();
  if (!text) return [];
  const rough = text
    .split(SPLITTERS)
    .map((part) => part.trim())
    .filter(Boolean);
  const items: string[] = [];
  for (const part of rough) items.push(...splitOnQuantityBoundaries(part));
  return items;
}

function clampQty(value: number): number {
  if (!Number.isFinite(value)) return VOICE_ORDER_QTY_MIN;
  return Math.min(VOICE_ORDER_QTY_MAX, Math.max(VOICE_ORDER_QTY_MIN, Math.floor(value)));
}

export function parseVoicePhrase(rawPhrase: string): ParsedVoicePhrase {
  const tokens = rawPhrase.split(" ").filter(Boolean);
  let quantity = 1;
  let unitHint: string | null = null;
  const kept: string[] = [];

  const takeUnit = (token: string | undefined) => {
    if (!token) return false;
    const hint = unitHintOf(token);
    if (!hint) return false;
    unitHint = hint;
    return true;
  };

  let index = 0;
  if (tokens[0] && isQuantityToken(tokens[0]) && !isSizeSpec(tokens[0]) && !SIZE_UNITS.has(tokens[1] || "")) {
    quantity = clampQty(Number(tokens[0]));
    index = 1;
    if (takeUnit(tokens[1])) index = 2;
  }

  const rest = tokens.slice(index);
  if (!unitHint && rest.length >= 2 && rest[rest.length - 2] === "x" && isQuantityToken(rest[rest.length - 1])) {
    quantity = clampQty(Number(rest[rest.length - 1]));
    rest.splice(-2, 2);
  } else if (rest.length >= 2 && isQuantityToken(rest[rest.length - 2]) && unitHintOf(rest[rest.length - 1])) {
    quantity = clampQty(Number(rest[rest.length - 2]));
    unitHint = unitHintOf(rest[rest.length - 1]);
    rest.splice(-2, 2);
  } else if (rest.length >= 1 && isQuantityToken(rest[rest.length - 1]) && rest.length > 1 && !SIZE_UNITS.has(rest[rest.length - 2] || "")) {
    quantity = clampQty(Number(rest[rest.length - 1]));
    rest.pop();
  } else if (quantity === 1 && rest.length >= 2 && rest[0] === "x" && isQuantityToken(rest[1])) {
    quantity = clampQty(Number(rest[1]));
    rest.splice(0, 2);
  }

  for (const token of rest) {
    if (unitHintOf(token) && !isSizeSpec(token)) {
      if (!unitHint) unitHint = unitHintOf(token);
      continue;
    }
    kept.push(token);
  }

  const cleanedQuery = kept.join(" ").replace(/\s+/g, " ").trim();
  return {
    rawPhrase,
    cleanedQuery: cleanedQuery || rawPhrase,
    quantity,
    unitHint,
  };
}

export function parseVoiceOrderText(raw: string): ParsedVoicePhrase[] {
  const normalized = normalizeVoiceText(raw);
  return splitVoiceItems(normalized).map((phrase) => parseVoicePhrase(phrase));
}

type CatalogHit = VoiceOrderMatch & { rank: number; nameScore: number; haystack: string };

function stripVoiceGenericWords(query: string): string {
  return query
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token && !VOICE_GENERIC_WORDS.has(token.toLowerCase()))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function unknownCatalogTokens(query: string): string[] {
  return query
    .split(" ")
    .map((token) => token.trim().toLowerCase())
    .filter((token) => {
      if (!token || token.length < 3 || /^\d/.test(token) || VOICE_GENERIC_WORDS.has(token)) return false;
      return currentSearchPlan(token).synonymTerms.length === 0;
    });
}

function voiceIntentScore(query: string, name: string, haystack: string): number {
  const q = query.toLowerCase();
  const hay = `${name} ${haystack}`.toLowerCase();
  let score = 0;
  if (HINGE_QUERY.test(q) && !HINGE_TOOL_QUERY.test(q)) {
    if (HINGE_TOOL_LISTING.test(hay)) score -= 500;
    else if (/\bhinges?\b/.test(hay)) score += 80;
  }
  if (TAP_QUERY.test(q) && !TAP_SHOWER_QUERY.test(q)) {
    if (/\b(bib cock|pillar cock|sink cock|angle cock|angle valve|basin tap)\b/.test(hay)) score += 300;
    else if (TAP_LISTING.test(hay)) score += 180;
    if (TAP_SHOWER_LISTING.test(hay)) score -= 320;
  }
  if (BIB_COCK_QUERY.test(q) && BIB_COCK_LISTING.test(hay)) score += 240;
  if (ELBOW_QUERY.test(q) && ELBOW_LISTING.test(hay)) score += 220;
  if (CPVC_QUERY.test(q) && CPVC_LISTING.test(hay)) score += 180;
  if (CPVC_QUERY.test(q) && !ELBOW_QUERY.test(q) && !/\b(tee|valve|bend)\b/.test(q)) {
    if (/\bpipe\b/.test(name.toLowerCase())) score += 220;
    if (/\b(elbow|bend)\b/.test(name.toLowerCase())) score -= 80;
  }
  return score;
}

function nameOverlapScore(name: string, brand: string, query: string): number {
  const hay = `${brand} ${name}`.toLowerCase();
  const cleaned = query.trim().toLowerCase();
  if (!cleaned) return 0;
  let score = 0;
  if (hay.includes(cleaned)) score += 220;
  const tokens = cleaned.split(" ").filter((token) => token.length >= 2);
  for (const token of tokens) {
    if (hay.includes(token)) score += 45;
  }
  if (tokens.length && tokens.every((token) => hay.includes(token))) score += 80;
  if (cleaned === "cement" && hay.includes("white cement")) score -= 60;
  if (cleaned.includes("ppc") && hay.includes("ppc")) score += 40;
  if (cleaned.includes("opc") && hay.includes("opc")) score += 40;
  return score;
}

function cityIdForSlug(slug: string): { id: number; slug: string } | null {
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id, slug FROM cities WHERE slug = ? AND enabled = 1").get(slug) as
    | { id: number; slug: string }
    | undefined;
  if (city) return city;
  const fallback = sqlite.prepare("SELECT id, slug FROM cities WHERE enabled = 1 ORDER BY name LIMIT 1").get() as
    | { id: number; slug: string }
    | undefined;
  return fallback || null;
}

function searchVoiceCatalog(query: string, cityId: number): CatalogHit[] {
  const cleanedQuery = stripVoiceGenericWords(query);
  if (!cleanedQuery) return [];
  const plan = currentSearchPlan(cleanedQuery);
  if (!plan.terms.length) return [];
  const unknownTokens = unknownCatalogTokens(cleanedQuery);
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(
      `SELECT p.id as productId, p.slug, p.name, p.brand, p.sku as productSku, p.summary, p.search_text as searchText,
              v.id as variantId, v.sku as variantSku,
              COALESCE(cp.price_paise, v.price_paise) as pricePaise,
              v.compare_paise as mrpPaise,
              (SELECT COALESCE(pi.thumb_url, pi.url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image,
              (SELECT COALESCE(SUM(inv.qty), 0) FROM inventory inv JOIN stores s ON s.id = inv.store_id
                WHERE inv.variant_id = v.id AND s.city_id = ? AND s.enabled = 1 AND inv.in_stock = 1) as stock,
              COALESCE(p.shade_picker, '') as shadePicker,
              COALESCE(p.shade_required, 0) as shadeRequired,
              (SELECT GROUP_CONCAT(vsku.sku, ' ') FROM variants vsku WHERE vsku.product_id = p.id AND vsku.enabled = 1) as variantSkus,
              (SELECT GROUP_CONCAT(c2.name, ' ') FROM categories c2 JOIN product_categories pc2 ON pc2.category_id = c2.id WHERE pc2.product_id = p.id AND c2.enabled = 1) as categoryNames
       FROM products p
       JOIN variants v ON v.id = (
         SELECT v2.id FROM variants v2 WHERE v2.product_id = p.id AND v2.enabled = 1 ORDER BY v2.price_paise LIMIT 1
       )
       LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
       WHERE p.enabled = 1 AND p.deleted_at IS NULL`,
    )
    .all(cityId, cityId) as {
    productId: number;
    slug: string;
    name: string;
    brand: string;
    productSku: string;
    summary: string;
    searchText: string;
    variantId: number;
    variantSku: string;
    pricePaise: number;
    mrpPaise: number | null;
    image: string | null;
    stock: number;
    shadePicker: string;
    shadeRequired: number;
    variantSkus: string | null;
    categoryNames: string | null;
  }[];

  return rows
    .map((row) => {
      const haystack = haystackForProduct({
        name: row.name,
        brand: row.brand,
        sku: `${row.productSku} ${row.variantSku}`,
        summary: row.summary,
        searchText: row.searchText,
        variantSkus: row.variantSkus,
        categoryNames: row.categoryNames,
      });
      return {
        row,
        haystack,
        rank: rankSearchHit(haystack, plan),
        nameScore: nameOverlapScore(row.name, row.brand, cleanedQuery) + voiceIntentScore(cleanedQuery, row.name, haystack),
      };
    })
    .filter(({ haystack }) => productMatchesPlan(haystack, plan))
    .filter(({ haystack }) => unknownTokens.every((token) => termHits(haystack, token, needsBoundary(token))))
    .sort(
      (a, b) =>
        b.nameScore - a.nameScore ||
        b.rank - a.rank ||
        Number(b.row.stock > 0) - Number(a.row.stock > 0) ||
        Number(b.row.stock || 0) - Number(a.row.stock || 0) ||
        a.row.name.localeCompare(b.row.name),
    )
    .map(({ row, haystack, rank, nameScore }) => ({
      productId: row.productId,
      variantId: row.variantId,
      slug: row.slug,
      name: row.name,
      sku: row.variantSku || row.productSku,
      pricePaise: row.pricePaise,
      mrpPaise: row.mrpPaise,
      imageUrl: absoluteImageUrl(row.image),
      stock: Number(row.stock || 0),
      shadePicker: Boolean(row.shadePicker),
      shadeRequired: Boolean(row.shadeRequired),
      rank,
      nameScore,
      haystack,
    }));
}

function publicMatch(hit: CatalogHit): VoiceOrderMatch {
  const { rank: _rank, nameScore: _nameScore, haystack: _haystack, ...match } = hit;
  return match;
}

function statusFor(match: VoiceOrderMatch | null): VoiceOrderStatus {
  if (!match) return "not_found";
  if (match.stock <= 0) return "out_of_stock";
  if (match.shadeRequired) return "needs_shade";
  return "matched";
}

function preferInStock(hits: CatalogHit[]): CatalogHit[] {
  const inStock = hits.filter((hit) => hit.stock > 0);
  const out = hits.filter((hit) => hit.stock <= 0);
  return inStock.length ? [...inStock, ...out] : hits;
}

function preferVoiceIntent(query: string, hits: CatalogHit[]): CatalogHit[] {
  const cleaned = stripVoiceGenericWords(query);
  if (!cleaned || hits.length < 2) return hits;
  return [...hits].sort(
    (a, b) =>
      voiceIntentScore(cleaned, b.name, b.haystack) - voiceIntentScore(cleaned, a.name, a.haystack) ||
      b.nameScore - a.nameScore ||
      b.rank - a.rank ||
      Number(b.stock > 0) - Number(a.stock > 0) ||
      b.stock - a.stock ||
      a.name.localeCompare(b.name),
  );
}

export function matchVoicePhrase(parsed: ParsedVoicePhrase, cityId: number): VoiceOrderItem {
  const hits = preferVoiceIntent(parsed.cleanedQuery, preferInStock(searchVoiceCatalog(parsed.cleanedQuery, cityId)));
  const best = hits[0] ? publicMatch(hits[0]) : null;
  const alternatives = hits.slice(1, 4).map(publicMatch);
  return {
    rawPhrase: parsed.rawPhrase,
    cleanedQuery: parsed.cleanedQuery,
    quantity: parsed.quantity,
    unitHint: parsed.unitHint,
    status: statusFor(best),
    bestMatch: best,
    alternatives,
  };
}

export function summarizeVoiceItems(items: VoiceOrderItem[]): VoiceOrderSummary {
  return {
    totalItems: items.length,
    matchedCount: items.filter((item) => item.status === "matched").length,
    needsShadeCount: items.filter((item) => item.status === "needs_shade").length,
    outOfStockCount: items.filter((item) => item.status === "out_of_stock").length,
    notFoundCount: items.filter((item) => item.status === "not_found").length,
  };
}

export function parseAndMatchVoiceOrder(text: string, citySlug = "lucknow"): VoiceOrderResult {
  bootstrap();
  const city = cityIdForSlug(citySlug);
  const originalText = text;
  if (!city) {
    return {
      city: citySlug,
      originalText,
      items: [],
      summary: summarizeVoiceItems([]),
    };
  }
  const items = parseVoiceOrderText(text).map((phrase) => matchVoicePhrase(phrase, city.id));
  return {
    city: city.slug,
    originalText,
    items,
    summary: summarizeVoiceItems(items),
  };
}

export function validateVoiceOrderText(value: unknown): { ok: true; text: string } | { ok: false; error: string } {
  if (typeof value !== "string") return { ok: false, error: "text must be a non-empty string." };
  const text = value.trim();
  if (!text) return { ok: false, error: "text must be a non-empty string." };
  if (text.length > VOICE_ORDER_TEXT_MAX) return { ok: false, error: `text must be at most ${VOICE_ORDER_TEXT_MAX} characters.` };
  return { ok: true, text };
}
