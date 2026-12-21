import {
  matchesListing,
  PAGE_SIZE,
  sortListing,
  listingHref,
  type ListingItem,
  type ListingQuery,
} from "./listing";

export const INFINITE_SCROLL_ROOT_MARGIN = "600px 0px";
export const MAX_LISTING_LIMIT = 100;

const TRANSPORT_KEYS = new Set(["scope", "slug", "city", "limit"]);

export type ListingCard = {
  id: number;
  slug: string;
  name: string;
  pricePaise: number;
  comparePaise: number | null;
  image: string | null;
  variantId: number;
  listing: string;
  qty: number;
  optionCount?: number;
  shadeRequired?: boolean;
  cartQty: number;
  itemId?: number;
};

export type ListingPhase = "idle" | "loading" | "error" | "done";

export function cleanCitySlug(raw: string | null | undefined): string {
  return (raw || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40).toLowerCase();
}

export function clampLimit(raw: number | string | null | undefined, fallback = PAGE_SIZE, max = MAX_LISTING_LIMIT): number {
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(max, Math.floor(value));
}

export function orderedListing(items: ListingItem[], query: ListingQuery): ListingItem[] {
  return sortListing(
    items.filter((item) => matchesListing(item, query)),
    query.sort,
  );
}

export function pageWindow<T>(items: T[], page: number, limit: number): {
  page: number;
  limit: number;
  pages: number;
  total: number;
  slice: T[];
} {
  const size = clampLimit(limit);
  const total = items.length;
  const pages = total === 0 ? 0 : Math.ceil(total / size);
  const requested = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  if (total === 0 || requested > pages) {
    return { page: requested, limit: size, pages, total, slice: [] };
  }
  const start = (requested - 1) * size;
  return { page: requested, limit: size, pages, total, slice: items.slice(start, start + size) };
}

export function dedupeById<T extends { id: number }>(current: T[], incoming: T[]): T[] {
  const seen = new Set<number>();
  const next: T[] = [];
  for (const item of [...current, ...incoming]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    next.push(item);
  }
  return next;
}

export function mergeListingPage<T extends { id: number }>(
  current: T[],
  incoming: T[],
  meta: { page: number; pages: number; total: number },
): { items: T[]; page: number; done: boolean } {
  const base = dedupeById(current, []);
  const items = dedupeById(base, incoming);
  const added = items.length - base.length;
  const done = incoming.length === 0 || added === 0 || meta.page >= meta.pages || items.length >= meta.total;
  return { items, page: meta.page, done };
}

export function applyListingReset<T extends { id: number }>(pageItems: T[], total: number): {
  items: T[];
  page: number;
  phase: "idle" | "done";
} {
  const items = dedupeById([], pageItems);
  return { items, page: 1, phase: items.length >= total ? "done" : "idle" };
}

export function beginListingFetch(input: { inFlight: boolean; phase: ListingPhase }): boolean {
  if (input.inFlight || input.phase === "loading" || input.phase === "done") return false;
  return true;
}

export function acceptFetchedPage(input: {
  requestedPage: number;
  receivedPage: number;
  generation: number;
  activeGeneration: number;
}): boolean {
  return input.generation === input.activeGeneration && input.receivedPage === input.requestedPage;
}

export function toListingCard(
  item: ListingItem,
  cart: Record<number, { qty: number; itemId: number }> = {},
): ListingCard {
  const line = cart[item.variantId];
  return {
    id: item.id,
    slug: item.slug,
    name: item.name,
    pricePaise: item.pricePaise,
    comparePaise: item.comparePaise,
    image: item.image,
    variantId: item.variantId,
    listing: item.listing,
    qty: item.qty,
    optionCount: item.optionCount,
    shadeRequired: item.shadeRequired,
    cartQty: line?.qty || 0,
    ...(line ? { itemId: line.itemId } : {}),
  };
}

export function listingFeedHref(input: {
  scope: "category" | "search";
  slug?: string;
  q?: string;
  city: string;
  query: ListingQuery;
}): string {
  const href = listingHref("/api/listing", { ...input.query, page: 1 }, { page: 1 });
  const url = new URL(href, "http://storefront.local");
  url.searchParams.set("scope", input.scope);
  url.searchParams.set("city", cleanCitySlug(input.city) || "lucknow");
  if (input.scope === "category") {
    url.searchParams.set("slug", input.slug || "");
    if (input.query.q) url.searchParams.set("q", input.query.q);
    else if (input.q) url.searchParams.set("q", input.q);
  } else url.searchParams.set("q", input.q || "");
  url.searchParams.delete("page");
  url.searchParams.delete("limit");
  const text = url.searchParams.toString();
  return text ? `${url.pathname}?${text}` : url.pathname;
}

export function listingRequestUrl(feedHref: string, page: number, limit = PAGE_SIZE): string {
  const url = new URL(feedHref, "http://storefront.local");
  url.searchParams.set("page", String(page));
  url.searchParams.set("limit", String(limit));
  return `${url.pathname}${url.search}`;
}

export function searchParamsRecord(params: URLSearchParams): Record<string, string | string[]> {
  const grouped = new Map<string, string[]>();
  for (const [key, value] of params.entries()) {
    const list = grouped.get(key) || [];
    list.push(value);
    grouped.set(key, list);
  }
  const record: Record<string, string | string[]> = {};
  for (const [key, values] of grouped) record[key] = values.length === 1 ? values[0] : values;
  return record;
}

export function listingParams(
  record: Record<string, string | string[] | undefined>,
): Record<string, string | string[] | undefined> {
  const next: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(record)) {
    if (TRANSPORT_KEYS.has(key)) continue;
    next[key] = value;
  }
  return next;
}

function isListingCard(value: unknown): value is ListingCard {
  if (!value || typeof value !== "object") return false;
  const card = value as Record<string, unknown>;
  return typeof card.id === "number"
    && typeof card.slug === "string"
    && typeof card.name === "string"
    && typeof card.pricePaise === "number"
    && (card.comparePaise === null || typeof card.comparePaise === "number")
    && (card.image === null || typeof card.image === "string")
    && typeof card.variantId === "number"
    && typeof card.listing === "string"
    && (card.qty === undefined || typeof card.qty === "number")
    && typeof card.cartQty === "number"
    && (card.itemId === undefined || card.itemId === null || typeof card.itemId === "number");
}

export function parseListingPayload(value: unknown): {
  ok: true;
  page: number;
  limit: number;
  pages: number;
  total: number;
  products: ListingCard[];
} | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  if (body.ok !== true) return null;
  if (typeof body.page !== "number" || typeof body.limit !== "number" || typeof body.pages !== "number" || typeof body.total !== "number") return null;
  if (!Array.isArray(body.products) || !body.products.every(isListingCard)) return null;
  return {
    ok: true,
    page: body.page,
    limit: body.limit,
    pages: body.pages,
    total: body.total,
    products: body.products.map((product) => {
      const card = product as ListingCard;
      return {
        id: card.id,
        slug: card.slug,
        name: card.name,
        pricePaise: card.pricePaise,
        comparePaise: card.comparePaise,
        image: card.image,
        variantId: card.variantId,
        listing: card.listing,
        qty: typeof card.qty === "number" ? card.qty : 1,
        optionCount: typeof card.optionCount === "number" ? card.optionCount : undefined,
        cartQty: card.cartQty,
        ...(typeof card.itemId === "number" ? { itemId: card.itemId } : {}),
      };
    }),
  };
}
