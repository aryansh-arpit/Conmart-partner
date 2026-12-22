/** Ranking for homepage Recommended for You and Recently Viewed shelves. */

export const GROWTH_SHELF_LIMIT = 8;

export type GrowthShelfItem = {
  qty?: number | null;
  image?: string | null;
  listing?: string | null;
};

export function hasGrowthShelfPhoto(image: string | null | undefined): boolean {
  return Boolean((image || "").trim());
}

export function growthShelfInStock(item: GrowthShelfItem): boolean {
  if (item.listing === "custom") return true;
  return Number(item.qty ?? 0) > 0;
}

/** 0 in-stock with photo, 1 in-stock without photo, 2 out-of-stock with photo, 3 out-of-stock without photo. */
export function growthShelfRank(item: GrowthShelfItem): number {
  const stock = growthShelfInStock(item) ? 0 : 2;
  const photo = hasGrowthShelfPhoto(item.image) ? 0 : 1;
  return stock + photo;
}

/** Stable rank: in-stock first, then a real photo, keeping the original order inside each group. */
export function rankGrowthShelfItems<T extends GrowthShelfItem>(items: T[]): T[] {
  return items
    .map((item, index) => ({ item, index, rank: growthShelfRank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((row) => row.item);
}

/** Rank the full list first, then cut to the display limit so photo products are not dropped for blank cards. */
export function takeGrowthShelfItems<T extends GrowthShelfItem>(items: T[], limit = GROWTH_SHELF_LIMIT): T[] {
  const capped = Math.max(0, Math.floor(limit));
  return rankGrowthShelfItems(items).slice(0, capped);
}
