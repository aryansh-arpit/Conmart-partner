import { categoryAndDescendantIds, listRootCategories, loadListing, type CategoryCard } from "./read";
import { collapseGroupedListings } from "./product-groups";
import type { ListingItem } from "./listing";

export const HOME_CATEGORY_LIMIT = 8;
export const HOME_DEALS_LIMIT = 12;
export const HOME_POPULAR_LIMIT = 12;
export const HOME_SPOTLIGHT_LIMIT = 8;
export const HOME_BRAND_LIMIT = 10;

const HIDDEN_HOME_CATEGORY = /^(hot foods|snacks|electronics|clothes|beauty\s*&\s*cosmetics|drinks|services\s*&\s*charges)$/i;

const PREFERRED_BRANDS = [
  "Asian Paints",
  "Ebco",
  "Astral",
  "UltraTech",
  "Dr. Fixit",
  "Supreme",
  "Berger",
  "Birla Opus",
  "Jaquar",
  "Hettich",
  "Pidilite",
  "Fevicol",
];

export const HOME_SPOTLIGHTS = [
  { title: "Paints & Finishes", match: /paint/i },
  { title: "Hardware & Fittings", match: /hardware|fitting|cabinet|door\s*&\s*glass/i },
  { title: "Plumbing & Sanitary", match: /plumb/i },
] as const;

export type HomeShelfItem = ListingItem;

export function hasRealImage(image: string | null | undefined): boolean {
  return Boolean((image || "").trim());
}

export function isHomepageQuality(item: Pick<ListingItem, "qty" | "image" | "listing">): boolean {
  if (item.listing === "custom") return false;
  return item.qty > 0 && hasRealImage(item.image);
}

export function homepageQualityRank(item: Pick<ListingItem, "qty" | "image" | "listing">): number {
  const inStock = item.listing === "custom" || item.qty > 0;
  const imaged = hasRealImage(item.image);
  if (inStock && imaged) return 0;
  if (inStock) return 1;
  if (imaged) return 2;
  return 3;
}

export function rankHomepageProducts<T extends Pick<ListingItem, "qty" | "image" | "listing">>(items: T[]): T[] {
  return [...items].sort((a, b) => homepageQualityRank(a) - homepageQualityRank(b));
}

export function homepageShelf<T extends Pick<ListingItem, "qty" | "image" | "listing">>(items: T[], limit: number): T[] {
  return rankHomepageProducts(items).filter(isHomepageQuality).slice(0, limit);
}

export function homepageCategories(categories: CategoryCard[], limit = HOME_CATEGORY_LIMIT): CategoryCard[] {
  const visible = categories.filter((category) => !HIDDEN_HOME_CATEGORY.test(category.name.trim()) && category.slug !== "customize-your-stuff");
  const stocked = visible.filter((category) => category.count > 0);
  return (stocked.length ? stocked : visible).slice(0, limit);
}

export function collapseHomepageListings<T extends ListingItem>(items: T[]): T[] {
  const collapsed = collapseGroupedListings(items);
  if (!collapsed.some((item) => item.groupId)) return collapsed;
  const members = new Map<number, T[]>();
  for (const item of items) {
    if (!item.groupId) continue;
    const list = members.get(item.groupId) || [];
    list.push(item);
    members.set(item.groupId, list);
  }
  return collapsed.map((item) => {
    if (!item.groupId) return item;
    const group = members.get(item.groupId) || [];
    const pictured = group.find((member) => member.qty > 0 && hasRealImage(member.image)) || group.find((member) => hasRealImage(member.image));
    if (!pictured || hasRealImage(item.image)) return item;
    return { ...item, image: pictured.image, slug: item.qty > 0 ? item.slug : pictured.slug, variantId: item.qty > 0 ? item.variantId : pictured.variantId };
  });
}

function spotlightCategory(categories: CategoryCard[], spot: (typeof HOME_SPOTLIGHTS)[number]): CategoryCard | undefined {
  if (spot.title.startsWith("Hardware")) {
    return categories.find((category) => category.slug === "furniture-and-cabinet-hardware")
      || categories.find((category) => category.slug === "hand-tools-and-hardware")
      || categories.find((category) => category.slug === "door-and-glass-hardware")
      || categories.find((category) => spot.match.test(category.name));
  }
  if (spot.title.startsWith("Paints")) {
    return categories.find((category) => category.slug === "paints-and-finishes") || categories.find((category) => spot.match.test(category.name));
  }
  if (spot.title.startsWith("Plumbing")) {
    return categories.find((category) => category.slug === "plumbing-and-sanitary") || categories.find((category) => spot.match.test(category.name));
  }
  return categories.find((category) => spot.match.test(category.name));
}

function discountPct(item: Pick<ListingItem, "pricePaise" | "comparePaise">): number {
  if (!item.comparePaise || item.comparePaise <= item.pricePaise) return 0;
  return Math.round((1 - item.pricePaise / item.comparePaise) * 100);
}

function diverseTake<T extends { categoryId: number }>(items: T[], limit: number): T[] {
  const queues = new Map<number, T[]>();
  for (const item of items) {
    const list = queues.get(item.categoryId) || [];
    list.push(item);
    queues.set(item.categoryId, list);
  }
  const buckets = [...queues.values()];
  const out: T[] = [];
  while (out.length < limit && buckets.some((bucket) => bucket.length)) {
    for (const bucket of buckets) {
      const next = bucket.shift();
      if (next) out.push(next);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export type HomeBrand = { name: string; count: number };

export function homeBrands(items: ListingItem[], limit = HOME_BRAND_LIMIT): HomeBrand[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!isHomepageQuality(item)) continue;
    const name = item.brand.trim();
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const preferred = PREFERRED_BRANDS
    .map((name) => {
      const hit = [...counts.entries()].find(([brand]) => brand.toLowerCase() === name.toLowerCase());
      return hit ? { name: hit[0], count: hit[1] } : null;
    })
    .filter((row): row is HomeBrand => Boolean(row));
  const seen = new Set(preferred.map((row) => row.name.toLowerCase()));
  const rest = [...counts.entries()]
    .filter(([name]) => !seen.has(name.toLowerCase()))
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return [...preferred, ...rest].slice(0, limit);
}

export type HomeSpotlight = {
  title: string;
  slug: string;
  href: string;
  products: HomeShelfItem[];
};

export type HomeShelves = {
  deals: HomeShelfItem[];
  popular: HomeShelfItem[];
  brands: HomeBrand[];
  spotlights: HomeSpotlight[];
  categories: CategoryCard[];
  covers: Record<number, string>;
  customizeHref: string;
};

export function loadHomeShelves(cityId: number): HomeShelves {
  const categories = listRootCategories();
  const collapsed = collapseHomepageListings(loadListing({ cityId }));
  const quality = collapsed.filter(isHomepageQuality);
  const deals = diverseTake(
    quality
      .filter((item) => discountPct(item) > 0)
      .sort((a, b) => discountPct(b) - discountPct(a) || a.pricePaise - b.pricePaise),
    HOME_DEALS_LIMIT,
  );
  const dealIds = new Set(deals.map((item) => item.id));
  const popularPool = quality.filter((item) => !dealIds.has(item.id));
  const popular = diverseTake(popularPool.length >= 6 ? popularPool : quality, HOME_POPULAR_LIMIT);
  const used = new Set([...dealIds, ...popular.map((item) => item.id)]);
  const spotlights: HomeSpotlight[] = [];
  for (const spot of HOME_SPOTLIGHTS) {
    const category = spotlightCategory(categories, spot);
    if (!category) continue;
    const scope = new Set(categoryAndDescendantIds(category.id));
    const products = homepageShelf(
      collapsed.filter((item) => scope.has(item.categoryId) && !used.has(item.id)),
      HOME_SPOTLIGHT_LIMIT,
    );
    const filled = products.length >= 4 ? products : homepageShelf(collapsed.filter((item) => scope.has(item.categoryId)), HOME_SPOTLIGHT_LIMIT);
    if (!filled.length) continue;
    for (const item of filled) used.add(item.id);
    spotlights.push({ title: spot.title, slug: category.slug, href: `/c/${category.slug}`, products: filled });
  }
  const customize = categories.find((category) => category.slug === "customize-your-stuff" || /customize/i.test(category.name));
  const covers: Record<number, string> = {};
  for (const category of categories) {
    if (category.imageUrl) {
      covers[category.id] = category.imageUrl;
      continue;
    }
    const scope = new Set(categoryAndDescendantIds(category.id));
    const pictured = quality.find((item) => scope.has(item.categoryId) && item.image);
    if (pictured?.image) covers[category.id] = pictured.image;
  }
  return {
    deals: deals.length ? deals : homepageShelf(quality, HOME_DEALS_LIMIT),
    popular,
    brands: homeBrands(collapsed),
    spotlights,
    categories: homepageCategories(categories),
    covers,
    customizeHref: customize ? `/c/${customize.slug}` : "/customize",
  };
}
