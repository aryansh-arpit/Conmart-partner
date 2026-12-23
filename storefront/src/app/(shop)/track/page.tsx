import type { Metadata } from "next";
import { GuestTrackForm } from "@/components/guest-track-form";
import { LiveOrdersStrip } from "@/components/live-orders-strip";
import { readCheckoutLang } from "@/lib/auth";
import { shopContext } from "@/lib/shop-context";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: "noindex,follow", title: "Track Order · Conmart" };

export default async function TrackLookupPage() {
  const shop = await shopContext();
  const lang = await readCheckoutLang();
  return (
    <div className="space-y-4 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px)+16px)] md:pb-8">
      {shop.customer ? <LiveOrdersStrip lang={lang} loggedIn /> : null}
      <GuestTrackForm lang={lang} />
      {shop.customer ? <p className="mx-auto max-w-lg text-sm text-steel">{t(lang, "live_orders_hint")}</p> : null}
    </div>
  );
}
