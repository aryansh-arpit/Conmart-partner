import Link from "next/link";
import { BannerCarousel, OffersStrip } from "@/components/banners";
import { homePayload } from "@/lib/home-feed";
import { TrustAndCalculators } from "@/components/calculators";
import { DeliveryPill } from "@/components/shop-chrome";
import { ProductCard } from "@/components/product-card";
import { cityProfile } from "@/lib/city-ui";
import { collapseGroupedListings } from "@/lib/product-groups";
import { loadListing, productCards } from "@/lib/read";
import { shopContext } from "@/lib/shop-context";

const TILE = [
  "bg-[linear-gradient(145deg,#FFF3EF,#FBE2DA)] text-[#B8422B]",
  "bg-[linear-gradient(145deg,#EAF4F3,#D3E8E6)] text-[#0F6B68]",
  "bg-[linear-gradient(145deg,#F3F1EA,#E6E1D2)] text-[#6E5B3C]",
  "bg-[linear-gradient(145deg,#EEF0F6,#DCE0EC)] text-[#3C4A6E]",
];

export default async function HomePage() {
  const shop = await shopContext();
  const citySlug = shop.pin && (shop.pin.status === "ok" || shop.pin.status === "soon") ? shop.pin.citySlug : "lucknow";
  const promos = homePayload(citySlug, "web", false);
  const city = cityProfile(shop.pin?.status === "ok" ? shop.pin.citySlug : "lucknow");
  const cart = new Map(shop.lines.map((line) => [line.variantId, { qty: line.qty, itemId: line.itemId }]));
  const recommended = productCards({ cityId: shop.cityId, limit: 12 });
  const sections = shop.categories.map((category) => ({
    category,
    products: collapseGroupedListings(loadListing({ cityId: shop.cityId, categoryId: category.id, includeChildren: true })).slice(0, 12),
  }));
  return (
    <div className="pb-8">
      <section className="cm-card px-4 py-3">
        <h1 className="text-lg font-extrabold md:text-xl">{city.storeTitle}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-steel">
          <DeliveryPill city={city} />
          {city.addressLine}
        </p>
      </section>
      <div className={promos.banners.length ? "mt-3 grid items-start gap-3 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]" : "mt-3"}>
        <section id="shop-categories" className="cm-card p-4">
          <h2 className="text-xl font-extrabold">Shop by category</h2>
          <p className="text-sm text-steel">Explore the materials that shape your next project.</p>
          <div className="mt-3 grid grid-cols-4 gap-2 md:grid-cols-2">
            {shop.categories.map((category, index) => (
              <Link key={category.id} href={`/c/${category.slug}`} className="rounded-[14px] border border-line bg-white p-2 md:flex md:items-center md:gap-3 md:p-3">
                <span className={`grid aspect-square w-full place-items-center rounded-2xl text-2xl font-extrabold md:h-[72px] md:w-[72px] md:shrink-0 ${TILE[index % 4]}`}>{category.name.slice(0, 1)}</span>
                <span className="mt-1 block text-center text-[12px] font-semibold leading-4 md:mt-0 md:text-left md:text-sm">
                  {category.name}
                  <span className="mt-1 hidden text-xs font-semibold text-coral-dk md:block">Shop now →</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
        {promos.banners.length ? <BannerCarousel banners={promos.banners} /> : null}
      </div>
      <OffersStrip offers={promos.offers} />
      <TrustAndCalculators city={city} lang={shop.lang} whatsapp={shop.settings.whatsapp || ""} />
      <section className="mt-6">
        <h2 className="text-xl font-extrabold">Recommended Products</h2>
        <div className="cm-product-grid mt-3">
          {recommended.map((product, index) => (
            <ProductCard key={product.id} {...product} priority={index < 2} cartQty={cart.get(product.variantId)?.qty || 0} itemId={cart.get(product.variantId)?.itemId} />
          ))}
        </div>
      </section>
      <nav className="sticky top-[108px] z-20 mt-6 flex gap-2 overflow-x-auto border-b border-line bg-paper py-2 md:top-[73px]">
        {shop.categories.map((category) => (
          <a key={category.id} href={`#cat-${category.slug}`} className="shrink-0 rounded-full border border-line bg-white px-3.5 py-1.5 text-[13.5px] font-semibold text-[#3B3F3C]">{category.name}</a>
        ))}
      </nav>
      {sections.map(({ category, products }) => (
        <section key={category.id} id={`cat-${category.slug}`} className="mt-5 scroll-mt-28">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 className="text-lg font-extrabold md:text-xl">{category.name}</h2>
            <Link href={`/c/${category.slug}`} className="text-sm font-bold text-coral-dk">View all</Link>
          </div>
          <div className="cm-product-grid">
            {products.map((product) => (
              <ProductCard key={product.id} {...product} cartQty={cart.get(product.variantId)?.qty || 0} itemId={cart.get(product.variantId)?.itemId} />
            ))}
          </div>
        </section>
      ))}
      <section className="mt-10 grid gap-4 md:grid-cols-[1.4fr_.8fr] md:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-navy">Conmart · {city.name}</p>
          <h2 className="mt-1 text-4xl font-extrabold tracking-tight">Materials, considered.</h2>
          <p className="mt-2 max-w-md text-steel">Thoughtfully sourced construction essentials, delivered to your site across {city.name}.</p>
          <Link href="/#shop-categories" className="mt-4 inline-flex h-11 items-center rounded-lg bg-[#8B5E3C] px-4 font-bold text-white">Explore materials</Link>
        </div>
        <aside className="rounded-[14px] bg-[#E7F2F1] p-5">
          <p className="text-xs font-bold text-navy">THE CONMART EDIT</p>
          <p className="mt-2 text-2xl font-extrabold leading-tight">Reliable brands.<br />Clear choices.<br />Right to site.</p>
        </aside>
      </section>
      <p className="mt-4 text-center text-sm text-steel">Genuine brands · GST invoice · Site delivery · Bulk orders welcome</p>
    </div>
  );
}
