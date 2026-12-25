import { isListedInCity } from "./listing";
import { collapseGroupedListings } from "./product-groups";
import { categoryAndDescendantIds, categoryNode, loadListing } from "./read";

export function loadCategoryShelf(cityId: number, slug: string, query = "") {
  const category = categoryNode(slug);
  if (!category) return null;
  const rootId = category.parentId || category.id;
  const listed = loadListing({ cityId, categoryId: rootId, includeChildren: true }).filter(isListedInCity);
  const scope = new Set(categoryAndDescendantIds(category.id));
  const scoped = listed.filter((item) => scope.has(item.categoryId));
  const q = query.trim();
  const matched = q ? loadListing({ cityId, categoryId: category.id, includeChildren: true, query: q }).filter(isListedInCity) : scoped;
  const items = collapseGroupedListings(matched.filter((item) => scope.has(item.categoryId)));
  return { category, rootId, listed, items };
}

export function loadSearchShelf(cityId: number, q: string) {
  const queryText = q.trim();
  if (!queryText) return [];
  return collapseGroupedListings(loadListing({ cityId, query: queryText }));
}
