import Link from "next/link";
import { ShopChrome, type PinSummary } from "@/components/shop-chrome";
import { cityProfile } from "@/lib/city-ui";
import { shopContext } from "@/lib/shop-context";

export const dynamic = "force-dynamic";

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const shop = await shopContext();
  const slug = shop.pin?.status === "ok" ? shop.pin.citySlug : "lucknow";
  const city = cityProfile(slug);
  const pin: PinSummary = shop.pin
    ? { code: shop.pin.code, status: shop.pin.status, cityName: shop.pin.status === "invalid" || shop.pin.status === "unknown" ? city.name : shop.pin.cityName, timing: shop.pin.status === "ok" ? shop.pin.timing : "" }
    : null;
  return (
    <ShopChrome
      city={city}
      pin={pin}
      count={shop.count}
      loggedIn={Boolean(shop.customer)}
      categories={shop.categories.map((category) => ({ slug: category.slug, name: category.name }))}
      footer={
        <footer className="mx-auto mt-8 max-w-[1440px] border-t border-line px-4 py-8 text-sm text-steel">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-lg font-extrabold text-ink">Conmart</p>
              <p>Genuine brands · GST invoice · Site delivery</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/policies/privacy">Privacy</Link>
              <Link href="/policies/terms">Terms</Link>
              <Link href="/policies/refunds">Refunds</Link>
              <Link href="/policies/shipping">Delivery</Link>
              <Link href="/image-credits">Image credits</Link>
              <a href={`tel:${shop.settings.phone}`}>Contact</a>
            </div>
          </div>
          <p className="mt-4 border-t border-line pt-3">© {new Date().getFullYear()} Conmart — Material, considered. {city.name}.</p>
        </footer>
      }
    >
      {children}
    </ShopChrome>
  );
}
