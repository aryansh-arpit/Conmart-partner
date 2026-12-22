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
import { t } from "@/lib/i18n";
import { shopContext } from "@/lib/shop-context";

export const metadata: Metadata = pageMetadata({
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  path: "/",
});

function spotlightTitle(lang: Parameters<typeof t>[0], title: string) {
  if (title === "Paints & Finishes") return t(lang, "home_spot_paints");
  if (title === "Hardware & Fittings") return t(lang, "home_spot_hardware");
  if (title === "Plumbing & Sanitary") return t(lang, "home_spot_plumbing");
  return title;
}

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
    <div className="pb-8">
      <h1 className="mt-1 text-[15px] font-semibold leading-5 text-navy md:text-2xl">{t(shop.lang, "home_h1")}</h1>
      <JsonLd data={websiteJsonLd()} />
      <GrowthShelves citySlug={citySlug} cart={shop.lines.map((line) => ({ variantId: line.variantId, qty: line.qty, itemId: line.itemId }))} />
      {promos.banners.length ? (
        <section className="mt-1" data-home-hero="1">
          <BannerCarousel banners={promos.banners} />
        </section>
      ) : null}
      <OffersStrip offers={promos.offers} />
      <section id="shop-categories" className="mt-4" data-home-categories="compact">
        <div className="mb-2 flex items-end justify-between gap-3">
          <h2 className="text-lg font-semibold md:text-xl">{t(shop.lang, "shop_categories")}</h2>
          <Link href="/categories" className="shrink-0 rounded-full border border-navy px-3 py-1 text-[13px] font-medium text-navy">{t(shop.lang, "all_categories")}</Link>
        </div>
        <div className="cm-home-cats">
          {home.categories.map((category, index) => {
            const cover = home.covers[category.id];
            return (
              <Link key={category.id} href={`/c/${category.slug}`} className="cm-home-cat">
                <span className={`grid h-14 w-14 place-items-center overflow-hidden rounded-2xl text-xl font-semibold md:h-16 md:w-16 ${cover ? "bg-white" : TILE[index % 4]}`}>
                  {cover ? <StorefrontImage src={cover} alt={category.name} width={96} height={96} sizes="64px" className="h-full w-full object-contain p-1" /> : category.name.slice(0, 1)}
                </span>
                <span className="mt-1 line-clamp-2 text-center text-[11.5px] font-semibold leading-4 md:text-[12.5px]">{category.name}</span>
              </Link>
            );
          })}
        </div>
      </section>
      <HomeShelf title={t(shop.lang, "home_deals")} href="/categories" products={home.deals} cart={cart} priority testId="deals" />
      <HomeShelf title={t(shop.lang, "home_popular")} href="/categories" products={home.popular} cart={cart} layout="grid" testId="popular" />
      {home.brands.length ? (
        <section className="mt-5" data-home-brands="1">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 className="text-lg font-semibold md:text-xl">{t(shop.lang, "home_brands")}</h2>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {home.brands.map((brand) => (
              <Link key={brand.name} href={`/search?q=${encodeURIComponent(brand.name)}`} className="shrink-0 rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-navy shadow-[0_1px_2px_rgba(20,32,28,.04)]">
                {brand.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      {home.spotlights.map((spot) => (
        <HomeShelf key={spot.slug} title={spotlightTitle(shop.lang, spot.title)} href={spot.href} products={spot.products} cart={cart} testId={`spot-${spot.slug}`} />
      ))}
      <section className="mt-5 grid gap-3 md:grid-cols-2">
        <Link href={home.customizeHref} className="overflow-hidden rounded-[16px] bg-[linear-gradient(135deg,#0F6B68,#14302c)] p-4 text-white shadow-[0_6px_22px_rgba(20,32,28,.12)]">
          <p className="text-xs font-medium uppercase tracking-wide text-white/80">{t(shop.lang, "home_made")}</p>
          <h2 className="mt-1 text-xl font-semibold">{t(shop.lang, "home_customize")}</h2>
          <p className="mt-1 text-sm text-white/90">{t(shop.lang, "home_customize_sub")}</p>
          <span className="mt-3 inline-flex rounded-full bg-amber px-3 py-1 text-sm font-medium text-navy">{t(shop.lang, "home_customize_cta")}</span>
        </Link>
        <div className="rounded-[16px] border border-line bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-navy">{t(shop.lang, "home_why")}</p>
          <ul className="mt-2 grid grid-cols-2 gap-2 text-[13px] font-medium text-ink">
            <li className="rounded-xl bg-[#E7F2F1] px-3 py-2">{t(shop.lang, "home_why_delivery")}</li>
            <li className="rounded-xl bg-[#E7F2F1] px-3 py-2">{t(shop.lang, "home_why_brands")}</li>
            <li className="rounded-xl bg-[#E7F2F1] px-3 py-2">{t(shop.lang, "home_why_gst")}</li>
            <li className="rounded-xl bg-[#E7F2F1] px-3 py-2">{t(shop.lang, "home_why_bulk")}</li>
          </ul>
        </div>
      </section>
      <TrustAndCalculators city={city} lang={shop.lang} whatsapp={shop.settings.whatsapp || ""} />
      <p className="mt-4 text-center text-sm text-steel">{t(shop.lang, "home_trust_line")}</p>
    </div>
  );
}
