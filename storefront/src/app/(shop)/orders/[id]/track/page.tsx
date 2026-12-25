import Link from "next/link";
import { OrderTrackView } from "@/components/order-track-view";
import { currentCustomer, currentStaff, readCheckoutLang } from "@/lib/auth";
import { bootstrap } from "@/lib/bootstrap";
import { t } from "@/lib/i18n";
import { trackDetailForToken } from "@/lib/order-tracking";
import { NeedHelp } from "@/components/need-help";
import { returnWindowCopy } from "@/lib/return-policy";

export const dynamic = "force-dynamic";

export default async function TrackPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; token?: string }> }) {
  bootstrap();
  const { id } = await params;
  const query = await searchParams;
  const lang = await readCheckoutLang();
  const customer = await currentCustomer();
  const staff = await currentStaff();
  const token = query.t || query.token || "";
  const detail = trackDetailForToken(Number(id), token, customer?.id ?? null, lang, Boolean(staff));
  if (!detail) {
    return (
      <div className="mx-auto max-w-lg space-y-2 overflow-x-hidden px-1">
        <h1 className="text-2xl font-semibold text-navy">{t(lang, "guest_track_title")}</h1>
        <p>{t(lang, "guest_track_missing")}</p>
        <Link href="/track" className="inline-flex h-11 items-center font-semibold text-navy">{t(lang, "track_nav")}</Link>
      </div>
    );
  }
  const poll = customer
    ? `/api/v1/me/orders/${detail.id}`
    : `/api/v1/orders/${detail.id}/status${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  return (
    <div className="space-y-3">
      <OrderTrackView initial={detail} lang={lang} pollUrl={poll} />
      <NeedHelp orderId={detail.id} token={token} policy={returnWindowCopy(lang)} lang={lang} delivered={detail.step === "delivered"} loggedIn={Boolean(customer)} />
    </div>
  );
}
