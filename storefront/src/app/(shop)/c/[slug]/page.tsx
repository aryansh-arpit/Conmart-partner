import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductGrid } from "@/components/shop";
import { categoryBySlug, productCards } from "@/lib/read";
import { shopContext } from "@/lib/shop-context";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const category = categoryBySlug(slug);
  if (!category) return { title: "Category" };
  return {
    title: category.name,
    description: `Buy ${category.name} from Conmart. About 60-minute delivery in serviceable Lucknow pincodes.`,
  };
}

export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const category = categoryBySlug(slug);
  if (!category) notFound();
  const shop = await shopContext();
  const products = productCards({ cityId: shop.cityId, categorySlug: slug, limit: 48 });
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl text-navy">{category.name}</h1>
      {category.description ? <p className="text-steel">{category.description}</p> : null}
      <ProductGrid products={products} lang={shop.lang} />
    </div>
  );
}
