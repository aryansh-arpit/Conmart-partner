/**
 * Privacy-friendly visit intent. UTM parameters, searches, category views,
 * and recently opened products stay in localStorage on this device.
 * No network call and no cookie is written here.
 */
import { prepareSearchIndex, querySearchIndex, type SearchIndexPayload, type SearchIndexProduct } from "./search-index-query";

export const INTENT_STORAGE_KEY = "cm_growth_intent_v1";

export const INTENT_LIMITS = {
  products: 12,
  searches: 8,
  categories: 8,
  maxChars: 12_000,
  field: 80,
  utm: 120,
} as const;

export type IntentStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type ViewedProduct = {
  id: number;
  slug: string;
  name: string;
  brand: string;
  categoryName: string;
  categorySlug: string;
  pricePaise: number;
  comparePaise: number | null;
  image: string | null;
  variantId: number;
  qty: number;
  listing: string;
  shadeRequired?: boolean;
  optionCount?: number;
  at: number;
};

export type IntentSnapshot = {
  v: 1;
  utm: { term: string; campaign: string; content: string; intent: string };
  searches: { q: string; at: number }[];
  categories: { slug: string; name: string; at: number }[];
  products: ViewedProduct[];
};

export type RecommendationFocus = {
  query: string;
  subtitle: string;
  source: "utm_term" | "intent" | "utm_campaign" | "utm_content" | "search" | "category";
};

const NOISE = new Set(["cpc", "ppc", "cpm", "paid", "social", "email", "sms", "display", "retargeting", "prospecting", "awareness", "fb", "ig", "google", "meta"]);

export function emptyIntent(): IntentSnapshot {
  return { v: 1, utm: { term: "", campaign: "", content: "", intent: "" }, searches: [], categories: [], products: [] };
}

export function humanizeIntentToken(raw: string): string {
  const input = raw.trim().slice(0, 160);
  if (!input) return "";
  let text = input.replace(/\+/g, " ");
  try {
    text = decodeURIComponent(text);
  } catch {
    /* keep the readable text when the value is not valid percent-encoding */
  }
  text = text.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return text.slice(0, INTENT_LIMITS.field);
}

function isNoise(query: string): boolean {
  const words = query.toLowerCase().split(" ").filter(Boolean);
  return words.length > 0 && words.every((word) => NOISE.has(word));
}

export function recommendationSubtitle(query: string): string {
  const folded = query.toLowerCase();
  if (folded.includes("modular kitchen") || folded.includes("kitchen hardware") || folded.includes("kitchen accessor")) {
    return "Modular kitchen hardware and accessories, matched to this visit";
  }
  return `Matching “${query}” from your visit`;
}

export function recommendationFocus(state: IntentSnapshot): RecommendationFocus | null {
  const candidates: { source: RecommendationFocus["source"]; raw: string }[] = [
    { source: "utm_term", raw: state.utm.term },
    { source: "intent", raw: state.utm.intent },
    { source: "utm_campaign", raw: state.utm.campaign },
    { source: "utm_content", raw: state.utm.content },
    { source: "search", raw: state.searches[0]?.q || "" },
    { source: "category", raw: state.categories[0]?.name || state.categories[0]?.slug || "" },
  ];
  for (const candidate of candidates) {
    const query = humanizeIntentToken(candidate.raw);
    if (!query || isNoise(query)) continue;
    return { query, subtitle: recommendationSubtitle(query), source: candidate.source };
  }
  return null;
}

export function recommendFromCatalog(index: SearchIndexPayload, state: IntentSnapshot, limit = 8): { focus: RecommendationFocus; products: SearchIndexProduct[] } | null {
  const focus = recommendationFocus(state);
  if (!focus) return null;
  if (!index.lookup) prepareSearchIndex(index);
  const found = querySearchIndex(index, { q: focus.query, limit });
  if (!found.products.length) return null;
  return { focus, products: found.products.slice(0, limit) };
}

function browserStore(): IntentStore | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function activeStore(store?: IntentStore | null): IntentStore | null {
  if (store) return store;
  return browserStore();
}

function clip(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function trimProduct(product: ViewedProduct): ViewedProduct {
  return {
    id: Number(product.id) || 0,
    slug: clip(product.slug, INTENT_LIMITS.field),
    name: clip(product.name, 140),
    brand: clip(product.brand, INTENT_LIMITS.field),
    categoryName: clip(product.categoryName, INTENT_LIMITS.field),
    categorySlug: clip(product.categorySlug, INTENT_LIMITS.field),
    pricePaise: Number(product.pricePaise) || 0,
    comparePaise: product.comparePaise == null ? null : Number(product.comparePaise) || 0,
    image: product.image ? clip(product.image, 400) : null,
    variantId: Number(product.variantId) || 0,
    qty: Number(product.qty) || 0,
    listing: clip(product.listing, 24) || "priced",
    shadeRequired: Boolean(product.shadeRequired),
    optionCount: Number(product.optionCount) || 1,
    at: Number(product.at) || Date.now(),
  };
}

export function boundIntent(state: IntentSnapshot): IntentSnapshot {
  const next: IntentSnapshot = {
    v: 1,
    utm: {
      term: clip(state.utm.term, INTENT_LIMITS.utm),
      campaign: clip(state.utm.campaign, INTENT_LIMITS.utm),
      content: clip(state.utm.content, INTENT_LIMITS.utm),
      intent: clip(state.utm.intent, INTENT_LIMITS.utm),
    },
    searches: state.searches.slice(0, INTENT_LIMITS.searches).map((row) => ({ q: clip(row.q, INTENT_LIMITS.field), at: Number(row.at) || 0 })),
    categories: state.categories.slice(0, INTENT_LIMITS.categories).map((row) => ({
      slug: clip(row.slug, INTENT_LIMITS.field),
      name: clip(row.name, INTENT_LIMITS.field),
      at: Number(row.at) || 0,
    })),
    products: state.products.slice(0, INTENT_LIMITS.products).map(trimProduct).filter((product) => product.id > 0 && product.slug),
  };
  while (JSON.stringify(next).length > INTENT_LIMITS.maxChars && (next.products.length || next.searches.length || next.categories.length)) {
    if (next.products.length > 1) next.products.pop();
    else if (next.searches.length) next.searches.pop();
    else if (next.categories.length) next.categories.pop();
    else next.products.pop();
  }
  return next;
}

export function parseIntent(raw: string | null): IntentSnapshot {
  if (!raw) return emptyIntent();
  try {
    const parsed = JSON.parse(raw) as Partial<IntentSnapshot>;
    if (!parsed || typeof parsed !== "object") return emptyIntent();
    return boundIntent({
      v: 1,
      utm: {
        term: parsed.utm?.term || "",
        campaign: parsed.utm?.campaign || "",
        content: parsed.utm?.content || "",
        intent: parsed.utm?.intent || "",
      },
      searches: Array.isArray(parsed.searches) ? parsed.searches : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      products: Array.isArray(parsed.products) ? parsed.products : [],
    });
  } catch {
    return emptyIntent();
  }
}

export function readIntent(store?: IntentStore | null): IntentSnapshot {
  const target = activeStore(store);
  if (!target) return emptyIntent();
  try {
    return parseIntent(target.getItem(INTENT_STORAGE_KEY));
  } catch {
    return emptyIntent();
  }
}

export function writeIntent(state: IntentSnapshot, store?: IntentStore | null) {
  const target = activeStore(store);
  if (!target) return;
  try {
    target.setItem(INTENT_STORAGE_KEY, JSON.stringify(boundIntent(state)));
  } catch {
    /* private mode or a full quota: the visit still works without memory */
  }
}

export function updateIntent(change: (state: IntentSnapshot) => IntentSnapshot, store?: IntentStore | null): IntentSnapshot {
  const next = boundIntent(change(readIntent(store)));
  writeIntent(next, store);
  return next;
}

export function captureLandingIntent(search: string, store?: IntentStore | null): IntentSnapshot {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const incoming = {
    term: (params.get("utm_term") || "").trim(),
    campaign: (params.get("utm_campaign") || "").trim(),
    content: (params.get("utm_content") || "").trim(),
    intent: (params.get("intent") || "").trim(),
  };
  if (!incoming.term && !incoming.campaign && !incoming.content && !incoming.intent) return readIntent(store);
  return updateIntent((state) => ({
    ...state,
    utm: {
      term: incoming.term || state.utm.term,
      campaign: incoming.campaign || state.utm.campaign,
      content: incoming.content || state.utm.content,
      intent: incoming.intent || state.utm.intent,
    },
  }), store);
}

export function recordSearch(query: string, store?: IntentStore | null, at = Date.now()): IntentSnapshot {
  const q = query.trim().slice(0, INTENT_LIMITS.field);
  if (q.length < 2) return readIntent(store);
  return updateIntent((state) => ({
    ...state,
    searches: [{ q, at }, ...state.searches.filter((row) => row.q.toLowerCase() !== q.toLowerCase())],
  }), store);
}

export function recordCategoryView(input: { slug: string; name: string }, store?: IntentStore | null, at = Date.now()): IntentSnapshot {
  const slug = input.slug.trim().slice(0, INTENT_LIMITS.field);
  if (!slug) return readIntent(store);
  const name = input.name.trim().slice(0, INTENT_LIMITS.field) || slug;
  return updateIntent((state) => ({
    ...state,
    categories: [{ slug, name, at }, ...state.categories.filter((row) => row.slug !== slug)],
  }), store);
}

export function recordProductView(product: Omit<ViewedProduct, "at"> & { at?: number }, store?: IntentStore | null): IntentSnapshot {
  if (!product.id || !product.slug) return readIntent(store);
  const next = trimProduct({ ...product, at: product.at || Date.now() });
  return updateIntent((state) => ({
    ...state,
    products: [next, ...state.products.filter((row) => row.id !== next.id)],
  }), store);
}
