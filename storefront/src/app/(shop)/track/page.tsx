import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GuestTrackForm } from "@/components/guest-track-form";
import { LoggedInTrackBoard } from "@/components/logged-in-track-board";
import { TrackLoginCta } from "@/components/track-login-cta";
import { readCheckoutLang } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { listActiveOrders, listRecentDeliveredOrders, TRACK_POLL_SECONDS, trackHomePlan } from "@/lib/order-tracking";
import { shopContext } from "@/lib/shop-context";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: "noindex,follow", title: "Track Order · Conmart" };

export default async function TrackLookupPage() {
  const shop = await shopContext();
  const lang = await readCheckoutLang();
  const live = shop.customer ? listActiveOrders(shop.customer.id, lang) : [];
  const plan = trackHomePlan(Boolean(shop.customer), live.length);
  if (plan === "redirect" && live[0]) redirect(live[0].trackPath);
  const delivered = shop.customer && plan === "empty" ? listRecentDeliveredOrders(shop.customer.id, lang, 3) : [];
  return (
    <div className="space-y-4 pb-[calc(8.5rem+env(safe-area-inset-bottom,0px)+16px)] md:pb-8">
      {plan === "guest" ? (
        <div className="mx-auto max-w-lg space-y-4" data-track-home="guest">
          <div>
            <h1 className="text-2xl font-semibold text-navy">{t(lang, "guest_track_title")}</h1>
            <p className="mt-1 text-sm text-steel">{t(lang, "track_guest_hint")}</p>
          </div>
          <TrackLoginCta lang={lang} />
          <GuestTrackForm lang={lang} secondary />
        </div>
      ) : (
        <LoggedInTrackBoard lang={lang} initialLive={live} initialDelivered={delivered} pollSeconds={TRACK_POLL_SECONDS} />
      )}
    </div>
  );
}
