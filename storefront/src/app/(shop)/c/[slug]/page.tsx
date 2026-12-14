import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CatalogBrowser } from "@/components/catalog-browser";
import { facetConfigFor, type FacetKind } from "@/lib/facet-config";
import { countByCategory, isListedInCity, parseListingQuery } from "@/lib/listing";
import { cityProfile } from "@/lib/city-ui";
import { categoryChildren, categoryNode, facetDefsFor, loadListing } from "@/lib/read";
import { shopContext } from "@/lib/shop-context";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const category = categoryNode(slug);
  if (!category) return { title: "Category" };
  return {
    title: category.name,
    description: `Buy ${category.name} from Conmart. Delivery time depends on your pincode.`,
  };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const category = categoryNode(slug);
  if (!category) notFound();
  const shop = await shopContext();
  const child = Boolean(category.parentId);
  const rootId = category.parentId || category.id;
  const rootName = category.parentName || category.name;
  const siblings = categoryChildren(rootId);
  const listed = loadListing({ cityId: shop.cityId, categoryId: rootId, includeChildren: true }).filter(isListedInCity);
  const counts = countByCategory(listed);
  const items = child ? listed.filter((item) => item.categoryId === category.id) : listed;
  const chips = [
    ...(child && category.parentSlug
      ? [{ href: `/c/${category.parentSlug}`, label: `All ${category.parentName}`, count: listed.length, active: false }]
      : []),
    ...siblings.map((item) => ({ href: `/c/${item.slug}`, label: item.name, count: counts.get(item.id) || 0, active: item.slug === slug })),
  ];
  const stored = facetDefsFor(rootId).filter((row) => row.enabled);
  const defs = stored.length
    ? stored.map((row) => ({ key: row.key, label: row.label, kind: row.kind as FacetKind }))
    : facetConfigFor(rootName);
  const city = cityProfile(shop.pin?.status === "ok" ? shop.pin.citySlug : "lucknow");
  const cart = Object.fromEntries(shop.lines.map((line) => [line.variantId, { qty: line.qty, itemId: line.itemId }]));
  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] px-4 py-4 md:px-8 md:py-6">
      <CatalogBrowser
        path={`/c/${slug}`}
        title={category.name}
        description={category.description || `${category.name} for ${city.name} sites. Open a type, then filter by brand, size and price.`}
        chips={chips}
        items={items}
        defs={defs}
        query={parseListingQuery(await searchParams)}
        cart={cart}
      />
    </div>
  );
}
