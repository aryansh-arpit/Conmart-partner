import { AnalyticsRoot } from "@/components/analytics";
import { IntentCapture } from "@/components/commerce-events";
import { HtmlLang, LanguageProvider } from "@/components/language";
import { ShopChrome, type PinSummary } from "@/components/shop-chrome";
import { ShopFooter } from "@/components/shop-footer";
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
        <h1 className="mt-2 text-2xl font-semibold">We'll be back soon</h1>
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
    <LanguageProvider lang={shop.lang} scope="shop">
    <HtmlLang lang={shop.lang} />
    <ShopChrome
      city={city}
      pin={pin}
      count={shop.count}
      loggedIn={Boolean(shop.customer)}
      categories={shop.categories.map((category) => ({ slug: category.slug, name: category.name }))}
      footer={<ShopFooter phone={shop.settings.phone} cityName={city.name} year={new Date().getFullYear()} />}
    >
      {children}
    </ShopChrome>
    <IntentCapture />
    <AnalyticsRoot ids={analyticsIds} />
    </LanguageProvider>
  );
}
