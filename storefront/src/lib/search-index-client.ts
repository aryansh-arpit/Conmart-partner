import { prepareSearchIndex, querySearchIndex, type SearchIndexPayload, type SearchIndexProduct } from "./search-index-query";
import type { ListingCard } from "./infinite-scroll";
import type { SuggestCategory, SuggestProduct } from "./search-suggest";

type IndexEnvelope = { ok: boolean; data?: SearchIndexPayload };

const memory = new Map<string, SearchIndexPayload>();
const inflight = new Map<string, Promise<SearchIndexPayload | null>>();
const listeners = new Map<string, Set<(index: SearchIndexPayload | null) => void>>();

function notify(city: string, index: SearchIndexPayload | null) {
  for (const listener of listeners.get(city) || []) listener(index);
}

export function subscribeSearchIndex(city: string, listener: (index: SearchIndexPayload | null) => void) {
  const set = listeners.get(city) || new Set();
  set.add(listener);
  listeners.set(city, set);
  return () => {
    set.delete(listener);
  };
}

export function peekSearchIndex(city: string): SearchIndexPayload | null {
  return memory.get(city) || null;
}

export function preloadSearchIndex(city: string): Promise<SearchIndexPayload | null> {
  const slug = (city || "lucknow").trim().toLowerCase() || "lucknow";
  const cached = memory.get(slug);
  if (cached) return Promise.resolve(cached);
  const pending = inflight.get(slug);
  if (pending) return pending;
  const request = fetch(`/api/v1/search/index?city=${encodeURIComponent(slug)}`, { headers: { accept: "application/json" } })
    .then(async (response) => {
      if (response.status === 304) return memory.get(slug) || null;
      if (!response.ok) return null;
      const body = (await response.json()) as IndexEnvelope;
      if (!body.ok || !body.data) return null;
      const prepared = prepareSearchIndex(body.data);
      memory.set(slug, prepared);
      notify(slug, prepared);
      return prepared;
    })
    .catch(() => null)
    .finally(() => {
      inflight.delete(slug);
    });
  inflight.set(slug, request);
  return request;
}

export function suggestFromClientIndex(
  index: SearchIndexPayload,
  q: string,
  options?: { category?: string; limit?: number },
): { categories: SuggestCategory[]; products: SuggestProduct[] } {
  const found = querySearchIndex(index, { q, category: options?.category, limit: options?.limit ?? 8 });
  return {
    categories: found.categories.map((category) => ({ id: category.id, slug: category.slug, name: category.name })),
    products: found.products.map((product) => ({
      id: product.id,
      slug: product.slug,
      title: product.name,
      brand: product.brand,
      image: product.image,
      pricePaise: product.pricePaise,
      comparePaise: product.mrpPaise,
      categoryName: product.categoryName,
      inStock: product.inStock,
      qty: product.qty,
      variantId: product.variantId,
      shadeRequired: product.shadeRequired,
      optionCount: product.optionCount,
      listing: product.listing,
    })),
  };
}

function collapseIndexProducts(products: SearchIndexProduct[]): SearchIndexProduct[] {
  const grouped = new Map<number, SearchIndexProduct[]>();
  for (const product of products) {
    if (!product.groupId) continue;
    const list = grouped.get(product.groupId) || [];
    list.push(product);
    grouped.set(product.groupId, list);
  }
  const seen = new Set<number>();
  const collapsed: SearchIndexProduct[] = [];
  for (const product of products) {
    if (!product.groupId) {
      collapsed.push(product);
      continue;
    }
    if (seen.has(product.groupId)) continue;
    seen.add(product.groupId);
    const members = grouped.get(product.groupId) || [product];
    const priced = [...members].sort((a, b) => Number(b.qty > 0) - Number(a.qty > 0) || a.pricePaise - b.pricePaise);
    const pick = priced[0];
    const available = members.filter((member) => member.qty > 0);
    const pool = available.length ? available : members;
    const pricedMember = [...pool].sort((a, b) => a.pricePaise - b.pricePaise)[0] || pick;
    collapsed.push({
      ...pick,
      name: pick.groupName || pick.name,
      pricePaise: pricedMember.pricePaise,
      mrpPaise: pricedMember.mrpPaise,
      qty: members.some((member) => member.qty > 0) ? Math.max(...members.map((member) => member.qty)) : 0,
      inStock: members.some((member) => member.inStock),
      optionCount: members.length,
      groupId: product.groupId,
    });
  }
  return collapsed;
}

export function listingCardsFromIndex(
  index: SearchIndexPayload,
  q: string,
  category: string,
  cart: Record<number, { qty: number; itemId: number }> = {},
): { products: ListingCard[]; total: number } {
  const found = querySearchIndex(index, { q, category });
  const collapsed = collapseIndexProducts(found.products);
  const ranked = [...collapsed.filter((product) => product.inStock), ...collapsed.filter((product) => !product.inStock)];
  const products = ranked.map((product) => {
    const line = cart[product.variantId];
    return {
      id: product.id,
      slug: product.slug,
      name: product.name,
      pricePaise: product.pricePaise,
      comparePaise: product.mrpPaise,
      image: product.image,
      variantId: product.variantId,
      listing: product.listing,
      qty: product.qty,
      optionCount: product.optionCount,
      shadeRequired: product.shadeRequired,
      cartQty: line?.qty || 0,
      ...(line ? { itemId: line.itemId } : {}),
    };
  });
  return { products, total: products.length };
}

export function categoryListingFromIndex(
  index: SearchIndexPayload,
  category: string,
  cart: Record<number, { qty: number; itemId: number }> = {},
): { products: ListingCard[]; total: number } {
  const scope = index.categories.find((row) => row.slug === category);
  const slugs = new Set(scope?.descendantSlugs || [category]);
  const matched = index.products.filter((product) => product.categorySlugs.some((slug) => slugs.has(slug)));
  const collapsed = collapseIndexProducts(matched);
  const ranked = [...collapsed].sort((a, b) => Number(b.inStock) - Number(a.inStock) || a.name.localeCompare(b.name));
  const products = ranked.map((product) => {
    const line = cart[product.variantId];
    return {
      id: product.id,
      slug: product.slug,
      name: product.groupName && product.groupId ? product.groupName : product.name,
      pricePaise: product.pricePaise,
      comparePaise: product.mrpPaise,
      image: product.image,
      variantId: product.variantId,
      listing: product.listing,
      qty: product.qty,
      optionCount: product.optionCount,
      shadeRequired: product.shadeRequired,
      cartQty: line?.qty || 0,
      ...(line ? { itemId: line.itemId } : {}),
    };
  });
  return { products, total: products.length };
}
