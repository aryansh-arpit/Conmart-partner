import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CatalogBrowser } from "@/components/catalog-browser";
import { CategorySignals } from "@/components/commerce-events";
import { JsonLd } from "@/components/json-ld";
import { loadCategoryShelf } from "@/lib/catalog-shelf";
import { facetConfigFor, type FacetKind } from "@/lib/facet-config";
import { parseListingQuery } from "@/lib/listing";
import { cityProfile } from "@/lib/city-ui";
import { categoryAndDescendantIds, categoryChildren, categoryNode, facetDefsFor } from "@/lib/read";
import { breadcrumbJsonLd, categoryCrumbs, categorySeo, pageMetadata } from "@/lib/seo";
import { categoryActiveProductCount } from "@/lib/seo-catalog";
import { t } from "@/lib/i18n";
import { shopContext } from "@/lib/shop-context";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const category = categoryNode(slug);
  if (!category) return { title: "Category" };
  const seo = categorySeo({
    slug: category.slug,
    name: category.name,
    parentSlug: category.parentSlug,
    activeProducts: categoryActiveProductCount(category.id),
  });
  return pageMetadata({
    title: seo.title,
    description: seo.description,
    path: `/c/${category.slug}`,
    robots: seo.robots,
  });
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const shop = await shopContext();
  const query = parseListingQuery(await searchParams);
  const shelf = loadCategoryShelf(shop.cityId, slug, query.q);
  if (!shelf) notFound();
  const { category, listed, items, rootId } = shelf;
  const child = Boolean(category.parentId);
  const rootName = category.parentName || category.name;
  const siblings = categoryChildren(rootId);
  const scopeOf = (id: number) => new Set(categoryAndDescendantIds(id));
  const countIn = (id: number) => {
    const scope = scopeOf(id);
    return listed.filter((item) => scope.has(item.categoryId)).length;
  };
  const chips = [
    ...(child && category.parentSlug
      ? [{ href: `/c/${category.parentSlug}`, label: t(shop.lang, "all_of", { name: category.parentName || "" }), count: listed.length, active: false }]
      : []),
    ...siblings.map((item) => ({ href: `/c/${item.slug}`, label: item.name, count: countIn(item.id), active: item.slug === slug })),
  ];
  const stored = facetDefsFor(rootId).filter((row) => row.enabled);
  const defs = stored.length
    ? stored.map((row) => ({ key: row.key, label: row.label, kind: row.kind as FacetKind }))
    : facetConfigFor(rootName);
  const city = cityProfile(shop.pin?.status === "ok" ? shop.pin.citySlug : "lucknow");
  const cart = Object.fromEntries(shop.lines.map((line) => [line.variantId, { qty: line.qty, itemId: line.itemId }]));
  return (
    <>
    <CategorySignals slug={category.slug} name={category.name} query={query.q} />
    <JsonLd data={breadcrumbJsonLd(categoryCrumbs(category))} />
    <CatalogBrowser
      path={`/c/${slug}`}
      title={category.name}
      description={category.description || t(shop.lang, "cat_default_desc", { name: category.name, city: city.name })}
      chips={chips}
      items={items}
      defs={defs}
      query={query}
      cart={cart}
      citySlug={city.slug}
      feed={{ scope: "category", slug }}
    />
    </>
  );
}
