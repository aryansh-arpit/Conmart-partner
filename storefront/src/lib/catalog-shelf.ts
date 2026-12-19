import { isListedInCity } from "./listing";
import { collapseGroupedListings } from "./product-groups";
import { categoryAndDescendantIds, categoryNode, loadListing } from "./read";

export function loadCategoryShelf(cityId: number, slug: string) {
  const category = categoryNode(slug);
  if (!category) return null;
  const rootId = category.parentId || category.id;
  const listed = loadListing({ cityId, categoryId: rootId, includeChildren: true }).filter(isListedInCity);
  const scope = new Set(categoryAndDescendantIds(category.id));
  const items = collapseGroupedListings(listed.filter((item) => scope.has(item.categoryId)));
  return { category, rootId, listed, items };
}

export function loadSearchShelf(cityId: number, q: string) {
  const queryText = q.trim();
  if (!queryText) return [];
  return collapseGroupedListings(loadListing({ cityId, query: queryText }));
}
