import { bootstrap } from "./bootstrap";
import { loadCategoryShelf, loadSearchShelf } from "./catalog-shelf";
import { getSqlite } from "./db";
import {
  clampLimit,
  listingParams,
  orderedListing,
  pageWindow,
  searchParamsRecord,
  toListingCard,
  type ListingCard,
} from "./infinite-scroll";
import { parseListingQuery } from "./listing";

export type ListingApiResult =
  | {
      status: 200;
      body: { ok: true; page: number; limit: number; pages: number; total: number; products: ListingCard[] };
    }
  | { status: 400 | 404; body: { ok: false; error: string } };

type CartMap = Record<number, { qty: number; itemId: number }>;

function single(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] || "";
  return value || "";
}

export function resolveListingCity(raw: string | null | undefined, fallbackId: number):
  | { ok: true; id: number; slug: string }
  | { ok: false; status: 404; error: string } {
  const sqlite = getSqlite();
  const slug = (raw || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40).toLowerCase();
  if (!slug) {
    const city = sqlite.prepare("SELECT id, slug FROM cities WHERE id = ?").get(fallbackId) as { id: number; slug: string } | undefined;
    if (!city) return { ok: false, status: 404, error: "city" };
    return { ok: true, id: city.id, slug: city.slug };
  }
  const city = sqlite.prepare("SELECT id, slug FROM cities WHERE slug = ?").get(slug) as { id: number; slug: string } | undefined;
  if (!city) return { ok: false, status: 404, error: "city" };
  return { ok: true, id: city.id, slug: city.slug };
}

export function buildListingResponse(input: {
  cityId: number;
  params: Record<string, string | string[] | undefined>;
  cart?: CartMap;
}): ListingApiResult {
  const scope = single(input.params.scope);
  if (scope !== "category" && scope !== "search") {
    return { status: 400, body: { ok: false, error: "bad_scope" } };
  }
  const query = parseListingQuery(listingParams(input.params));
  const limit = clampLimit(single(input.params.limit));
  const items = scope === "search"
    ? loadSearchShelf(input.cityId, single(input.params.q))
    : loadCategoryShelf(input.cityId, single(input.params.slug), single(input.params.q))?.items;
  if (!items) return { status: 404, body: { ok: false, error: "not_found" } };
  const window = pageWindow(orderedListing(items, query), query.page, limit);
  return {
    status: 200,
    body: {
      ok: true,
      page: window.page,
      limit: window.limit,
      pages: window.pages,
      total: window.total,
      products: window.slice.map((item) => toListingCard(item, input.cart)),
    },
  };
}

export function listingFromSearchParams(params: URLSearchParams, fallbackCityId: number, cart: CartMap = {}): ListingApiResult {
  bootstrap();
  const city = resolveListingCity(params.get("city"), fallbackCityId);
  if (!city.ok) return { status: city.status, body: { ok: false, error: city.error } };
  return buildListingResponse({ cityId: city.id, params: searchParamsRecord(params), cart });
}
