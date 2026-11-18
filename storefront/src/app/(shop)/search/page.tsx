import type { Metadata } from "next";
import { ProductGrid } from "@/components/shop";
import { t } from "@/lib/i18n";
import { productCards } from "@/lib/read";
import { shopContext } from "@/lib/shop-context";

export const metadata: Metadata = { title: "Search", robots: { index: false } };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const shop = await shopContext();
  const query = q.trim();
  const products = query ? productCards({ cityId: shop.cityId, query, limit: 48 }) : [];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">{t(shop.lang, "nav_search")}</h1>
      <form action="/search" className="flex gap-2">
        <input name="q" defaultValue={query} placeholder={t(shop.lang, "search_placeholder")} className="h-11 flex-1 rounded-xl border border-line bg-white px-3 text-base" />
        <button className="h-11 rounded-xl bg-navy px-4 text-sm font-semibold text-white">{t(shop.lang, "search_button")}</button>
      </form>
      {query ? <ProductGrid products={products} lang={shop.lang} /> : <p className="text-steel">{t(shop.lang, "search_placeholder")}</p>}
    </div>
  );
}
