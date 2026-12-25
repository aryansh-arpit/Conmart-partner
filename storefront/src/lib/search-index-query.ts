import {
  categoryMatchesPlan,
  planSearchQueryFromGroups,
  allowsPrefixMatch,
  productCoarseHits,
  productMatchesPlan,
  rankSearchHit,
  searchTokens,
  type SearchPlan,
  type SearchSynonymGroup,
} from "./search-synonyms";

export type SearchIndexProduct = {
  id: number;
  slug: string;
  name: string;
  brand: string;
  sku: string;
  categorySlugs: string[];
  categoryName: string;
  pricePaise: number;
  mrpPaise: number | null;
  imageUrl: string | null;
  inStock: boolean;
  groupId: number | null;
  haystack: string;
  tokens?: string[];
  tokenSet?: Set<string>;
  image: string | null;
  variantId: number;
  listing: string;
  qty: number;
  sellable?: number;
  reserved?: number;
  shadeRequired: boolean;
  shadePicker: string;
  optionCount: number;
  featured: boolean;
  categoryId: number;
  summary: string;
  variantSize: string;
  groupName: string | null;
};

export type SearchIndexCategory = {
  id: number;
  slug: string;
  name: string;
  parentId: number | null;
  descendantSlugs: string[];
};

export type SearchIndexLookup = {
  byToken: Map<string, number[]>;
  vocab: string[];
};

export type SearchIndexPayload = {
  city: { id: number; slug: string; name: string };
  generatedAt: string;
  products: SearchIndexProduct[];
  categories: SearchIndexCategory[];
  synonyms: SearchSynonymGroup[];
  lookup?: SearchIndexLookup;
};

export type SearchIndexHit = SearchIndexProduct & { rank: number };

export type SearchIndexQuery = {
  q: string;
  category?: string;
  brand?: string;
  featured?: boolean;
  limit?: number;
  offset?: number;
};

function categoryScope(index: SearchIndexPayload, slug: string): Set<string> | null {
  const category = index.categories.find((row) => row.slug === slug);
  if (!category) return null;
  return new Set(category.descendantSlugs.length ? category.descendantSlugs : [category.slug]);
}

export function planIndexQuery(index: SearchIndexPayload, raw: string): SearchPlan {
  return planSearchQueryFromGroups(raw, index.synonyms);
}

export function prepareSearchIndex(index: SearchIndexPayload): SearchIndexPayload {
  const byToken = new Map<string, number[]>();
  index.products.forEach((product, position) => {
    if (!product.tokens) product.tokens = searchTokens(product.haystack);
    if (!product.tokenSet) product.tokenSet = new Set(product.tokens);
    for (const token of product.tokenSet) {
      const list = byToken.get(token) || [];
      list.push(position);
      byToken.set(token, list);
    }
  });
  index.lookup = { byToken, vocab: [...byToken.keys()].sort() };
  for (const category of index.categories) {
    (category as SearchIndexCategory & { haystack?: string }).haystack = `${category.name} ${category.slug}`.toLowerCase();
  }
  return index;
}

function prefixVocab(vocab: string[], prefix: string): string[] {
  let lo = 0;
  let hi = vocab.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (vocab[mid] < prefix) lo = mid + 1;
    else hi = mid;
  }
  const out: string[] = [];
  for (let i = lo; i < vocab.length && vocab[i].startsWith(prefix); i += 1) out.push(vocab[i]);
  return out;
}

function candidateIndexes(index: SearchIndexPayload, prepared: ReturnType<typeof candidatePlan>): number[] | null {
  if (!index.lookup) return null;
  const seen = new Set<number>();
  const add = (token: string) => {
    for (const position of index.lookup!.byToken.get(token) || []) seen.add(position);
  };
  for (const term of prepared.exact) add(term);
  for (const prefix of prepared.prefixes) {
    for (const token of prefixVocab(index.lookup.vocab, prefix)) add(token);
  }
  for (const phrase of prepared.phrases) {
    const first = phrase.split(" ")[0] || "";
    for (const position of index.lookup.byToken.get(first) || []) {
      if (index.products[position].haystack.includes(phrase)) seen.add(position);
    }
  }
  return [...seen];
}

function candidatePlan(plan: SearchPlan) {
  const phrases: string[] = [];
  const exact = new Set<string>();
  const prefixes: string[] = [];
  for (const term of plan.terms) {
    if (term.text.includes(" ")) phrases.push(term.text);
    else {
      exact.add(term.text);
      if (allowsPrefixMatch(term.text)) prefixes.push(term.text);
    }
  }
  return { phrases, exact, prefixes };
}

export function productInCategory(product: SearchIndexProduct, scope: Set<string> | null): boolean {
  if (!scope) return true;
  return product.categorySlugs.some((slug) => scope.has(slug));
}

export function querySearchIndex(index: SearchIndexPayload, input: SearchIndexQuery): {
  plan: SearchPlan;
  products: SearchIndexHit[];
  categories: SearchIndexCategory[];
  unknownCategory: boolean;
  total: number;
} {
  const plan = planIndexQuery(index, input.q);
  const categorySlug = (input.category || "").trim().toLowerCase();
  const scope = categorySlug ? categoryScope(index, categorySlug) : null;
  if (categorySlug && !scope) {
    return { plan, products: [], categories: [], unknownCategory: true, total: 0 };
  }
  if (!plan.terms.length) {
    return { plan, products: [], categories: [], unknownCategory: false, total: 0 };
  }
  const brand = (input.brand || "").trim().toLowerCase();
  const prepared = candidatePlan(plan);
  if (!index.lookup) prepareSearchIndex(index);
  const positions = candidateIndexes(index, prepared);
  const pool = positions ? positions.map((position) => index.products[position]) : index.products;
  const matched = pool
    .filter((product) => {
      if (input.featured && !product.featured) return false;
      if (brand && product.brand.toLowerCase() !== brand) return false;
      if (!productInCategory(product, scope)) return false;
      return productCoarseHits(product.haystack, plan) && productMatchesPlan(product.haystack, plan);
    })
    .map((product) => ({ ...product, rank: rankSearchHit(product.haystack, plan) }))
    .sort((a, b) => Number(b.inStock) - Number(a.inStock) || b.rank - a.rank || a.name.localeCompare(b.name));
  const categories = index.categories
    .filter((category) => {
      if (scope && !scope.has(category.slug) && category.slug !== categorySlug) return false;
      return categoryMatchesPlan((category as SearchIndexCategory & { haystack?: string }).haystack || `${category.name} ${category.slug}`, plan);
    })
    .sort((a, b) => Number(a.parentId != null) - Number(b.parentId != null) || a.name.localeCompare(b.name))
    .slice(0, 3);
  const limit = input.limit == null ? matched.length : Math.max(1, input.limit);
  const offset = Math.max(0, input.offset || 0);
  return {
    plan,
    products: matched.slice(offset, offset + limit),
    categories,
    unknownCategory: false,
    total: matched.length,
  };
}

export function suggestFromIndex(index: SearchIndexPayload, raw: string, options?: { limit?: number; offset?: number; category?: string }) {
  return querySearchIndex(index, {
    q: raw,
    category: options?.category,
    limit: options?.limit ?? 8,
    offset: options?.offset ?? 0,
  });
}
