import type { Metadata } from "next";
import Link from "next/link";
import { BannerCarousel, OffersStrip } from "@/components/banners";
import { TrustAndCalculators } from "@/components/calculators";
import { GrowthShelves } from "@/components/growth-shelves";
import { HomeShelf } from "@/components/home-shelf";
import { JsonLd } from "@/components/json-ld";
import { StorefrontImage } from "@/components/storefront-image";
import { homePayload } from "@/lib/home-feed";
import { loadHomeShelves } from "@/lib/home-shelf";
import { cityProfile } from "@/lib/city-ui";
import { HOME_DESCRIPTION, HOME_TITLE, pageMetadata, websiteJsonLd } from "@/lib/seo";
import { shopContext } from "@/lib/shop-context";
import { LiveOrdersStrip } from "@/components/live-orders-strip";

export const metadata: Metadata = pageMetadata({
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  path: "/",
});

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
  const home = loadHomeShelves(shop.cityId);
  return (
    <div className="pb-[calc(4.5rem+env(safe-area-inset-bottom,0px)+16px)] md:pb-8">
      <h1 className="mt-1 text-[15px] font-extrabold leading-5 text-navy md:text-2xl">Construction Materials Delivered to Your Site in Lucknow</h1>
      <JsonLd data={websiteJsonLd()} />
      <LiveOrdersStrip lang={shop.lang} loggedIn={Boolean(shop.customer)} />
      <GrowthShelves citySlug={citySlug} cart={shop.lines.map((line) => ({ variantId: line.variantId, qty: line.qty, itemId: line.itemId }))} />
      {promos.banners.length ? (
        <section className="mt-1" data-home-hero="1">
          <BannerCarousel banners={promos.banners} />
        </section>
      ) : null}
      <OffersStrip offers={promos.offers} />
      <section id="shop-categories" className="mt-4" data-home-categories="compact">
        <div className="mb-2 flex items-end justify-between gap-3">
          <h2 className="text-lg font-extrabold md:text-xl">Shop by category</h2>
          <Link href="/categories" className="shrink-0 rounded-full border border-navy px-3 py-1 text-[13px] font-bold text-navy">All Categories →</Link>
        </div>
        <div className="cm-home-cats">
          {home.categories.map((category, index) => {
            const cover = home.covers[category.id];
            return (
              <Link key={category.id} href={`/c/${category.slug}`} className="cm-home-cat">
                <span className={`grid h-14 w-14 place-items-center overflow-hidden rounded-2xl text-xl font-extrabold md:h-16 md:w-16 ${cover ? "bg-white" : TILE[index % 4]}`}>
                  {cover ? <StorefrontImage src={cover} alt={category.name} width={96} height={96} sizes="64px" className="h-full w-full object-contain p-1" /> : category.name.slice(0, 1)}
                </span>
                <span className="mt-1 line-clamp-2 text-center text-[11.5px] font-semibold leading-4 md:text-[12.5px]">{category.name}</span>
              </Link>
            );
          })}
        </div>
      </section>
      <HomeShelf title="Top Deals & Offers" href="/categories" products={home.deals} cart={cart} priority testId="deals" />
      <HomeShelf title="Popular & Bestselling Products" href="/categories" products={home.popular} cart={cart} layout="grid" testId="popular" />
      {home.brands.length ? (
        <section className="mt-5" data-home-brands="1">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 className="text-lg font-extrabold md:text-xl">Shop by Top Brands</h2>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {home.brands.map((brand) => (
              <Link key={brand.name} href={`/search?q=${encodeURIComponent(brand.name)}`} className="shrink-0 rounded-full border border-line bg-white px-4 py-2 text-sm font-bold text-navy shadow-[0_1px_2px_rgba(20,32,28,.04)]">
                {brand.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      {home.spotlights.map((spot) => (
        <HomeShelf key={spot.slug} title={spot.title} href={spot.href} products={spot.products} cart={cart} testId={`spot-${spot.slug}`} />
      ))}
      <section className="mt-5 grid gap-3 md:grid-cols-2">
        <Link href={home.customizeHref} className="overflow-hidden rounded-[16px] bg-[linear-gradient(135deg,#0F6B68,#14302c)] p-4 text-white shadow-[0_6px_22px_rgba(20,32,28,.12)]">
          <p className="text-xs font-bold uppercase tracking-wide text-white/80">Made to measure</p>
          <h2 className="mt-1 text-xl font-extrabold">Customize Your Stuff</h2>
          <p className="mt-1 text-sm text-white/90">Custom doors, chaukhat and grills for your site. Share sizes, get a Lucknow quote.</p>
          <span className="mt-3 inline-flex rounded-full bg-amber px-3 py-1 text-sm font-bold text-navy">Start customizing →</span>
        </Link>
        <div className="rounded-[16px] border border-line bg-white p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-navy">Why Conmart</p>
          <ul className="mt-2 grid grid-cols-2 gap-2 text-[13px] font-bold text-ink">
            <li className="rounded-xl bg-[#E7F2F1] px-3 py-2">{shop.pin?.status === "ok" ? (shop.lang === "hi" ? `${shop.pin.timing.replace(/minutes?/i, "मिनट")} में डिलीवरी` : `${shop.pin.timing.replace(/minutes?/i, "min")} delivery`) : shop.lang === "hi" ? "तेज़ डिलीवरी" : "Fast delivery"}</li>
            <li className="rounded-xl bg-[#E7F2F1] px-3 py-2">100% Genuine Brands</li>
            <li className="rounded-xl bg-[#E7F2F1] px-3 py-2">GST Invoice</li>
            <li className="rounded-xl bg-[#E7F2F1] px-3 py-2">Bulk Site Rates</li>
          </ul>
        </div>
      </section>
      <TrustAndCalculators city={city} lang={shop.lang} whatsapp={shop.settings.whatsapp || ""} />
      <p className="mt-4 text-center text-sm text-steel">Genuine brands · GST invoice · Site delivery · Bulk orders welcome</p>
    </div>
  );
}
