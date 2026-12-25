import Link from "next/link";
import { AnalyticsRoot } from "@/components/analytics";
import { CartErrorToast } from "@/components/cart-error-toast";
import { IntentCapture } from "@/components/commerce-events";
import { ShopChrome, type PinSummary } from "@/components/shop-chrome";
import { analyticsIdsFromEnv } from "@/lib/analytics";
import { cityProfile } from "@/lib/city-ui";
import { shopContext } from "@/lib/shop-context";
import { maintenanceState } from "@/lib/phase23-read";

export const dynamic = "force-dynamic";

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const maintenance = maintenanceState();
  if (maintenance.on) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-4 py-10">
        <p className="display text-4xl text-navy">Conmart</p>
        <h1 className="mt-2 text-2xl font-extrabold">We'll be back soon</h1>
        <p className="mt-3 text-sm leading-6">{maintenance.message}</p>
      </main>
    );
  }
  const shop = await shopContext();
  const slug = shop.pin?.status === "ok" ? shop.pin.citySlug : "lucknow";
  const city = cityProfile(slug);
  const pin: PinSummary = shop.pin
    ? { code: shop.pin.code, status: shop.pin.status, cityName: shop.pin.status === "invalid" || shop.pin.status === "unknown" ? city.name : shop.pin.cityName, timing: shop.pin.status === "ok" ? shop.pin.timing : "" }
    : null;
  const analyticsIds = analyticsIdsFromEnv();
  return (
    <>
    <ShopChrome
      city={city}
      pin={pin}
      count={shop.count}
      loggedIn={Boolean(shop.customer)}
      lang={shop.lang}
      categories={shop.categories.map((category) => ({ slug: category.slug, name: category.name }))}
      footer={
        <footer className="cm-foot border-t border-line text-sm text-steel">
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
              <Link href="/policies/about">About</Link>
              <Link href="/policies/contact">Contact</Link>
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
    <IntentCapture />
    <CartErrorToast />
    <AnalyticsRoot ids={analyticsIds} />
    </>
  );
}
