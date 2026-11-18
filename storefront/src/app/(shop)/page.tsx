import Link from "next/link";
import { ProductGrid } from "@/components/shop";
import { t } from "@/lib/i18n";
import { productCards } from "@/lib/read";
import { shopContext } from "@/lib/shop-context";
import { getDb } from "@/lib/db";
import { banners } from "@/lib/db/schema";

export default async function HomePage() {
  const shop = await shopContext();
  const featured = productCards({ cityId: shop.cityId, featured: true, limit: 8 });
  const floor = featured.length ? featured : productCards({ cityId: shop.cityId, limit: 8 });
  const slides = getDb().select().from(banners).all().filter((banner) => banner.active).sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    <div className="space-y-8">
      <section className="overflow-hidden rounded-3xl bg-navy text-white">
        <div className="grid gap-6 p-5 md:grid-cols-[1.3fr_1fr] md:p-8">
          <div>
            <p className="text-sm font-semibold text-amber">{t(shop.lang, "hero_kicker")}</p>
            <h1 className="display mt-2 max-w-xl text-4xl leading-none md:text-6xl">{t(shop.lang, "hero_title")}</h1>
            <p className="mt-3 max-w-lg text-sm leading-6 text-white/80 md:text-base">{t(shop.lang, "hero_sub")}</p>
            <p className="mt-4 text-xs text-white/70">{t(shop.lang, "delivery_note")}</p>
          </div>
          <div className="grid gap-2">
            {slides.slice(0, 3).map((banner) => (
              <Link key={banner.id} href={banner.href} className="rounded-2xl bg-white/10 p-4">
                <p className="font-semibold">{banner.title}</p>
                <p className="text-sm text-white/75">{banner.subtitle}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>
      <section>
        <h2 className="display mb-3 text-3xl">{t(shop.lang, "shop_categories")}</h2>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {shop.categories.map((category) => (
            <Link key={category.id} href={`/c/${category.slug}`} className="rounded-2xl border border-line bg-white p-3">
              <p className="display text-xl leading-none text-navy">{category.name}</p>
              <p className="mt-2 text-xs text-steel">{category.count} items</p>
            </Link>
          ))}
        </div>
      </section>
      <section>
        <h2 className="display mb-3 text-3xl">{t(shop.lang, "featured")}</h2>
        <ProductGrid products={floor} lang={shop.lang} />
      </section>
    </div>
  );
}
