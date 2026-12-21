import { clampSuggestLimit, cleanCategorySlug, suggestCatalog } from "./search-suggest";

export type SuggestQuery = {
  q: string;
  city: string;
  category: string;
  limit: number;
};

export function readSuggestQuery(url: URL, defaultCity = "lucknow"): SuggestQuery {
  const q = url.searchParams.get("q") || "";
  const city = (url.searchParams.get("city") || defaultCity).replace(/[^a-z0-9-]/gi, "").slice(0, 40).toLowerCase() || defaultCity;
  const category = cleanCategorySlug(url.searchParams.get("category"));
  const limit = clampSuggestLimit(url.searchParams.get("limit"));
  return { q, city, category, limit };
}

export function runSuggestQuery(input: SuggestQuery) {
  return suggestCatalog(input.q, input.city, { limit: input.limit, offset: 0, category: input.category || undefined });
}
