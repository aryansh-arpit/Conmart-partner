import Link from "next/link";
import { OrderThumb } from "@/components/order-thumb";
import { formatInr } from "@/lib/money";
import { t, type UiLang } from "@/lib/i18n";
import type { LiveOrderCard } from "@/lib/order-tracking";

const CUSTOMER_STEPS = ["placed", "confirmed", "packed", "out_for_delivery", "delivered"] as const;

function itemTitle(lang: UiLang, order: LiveOrderCard): string {
  const name = order.firstItemName || order.itemsSummary || order.number;
  if (order.moreCount > 0) return `${name} ${t(lang, "more_items", { count: order.moreCount })}`;
  return name;
}

export function TrackOrderCard({ order, lang }: { order: LiveOrderCard; lang: UiLang }) {
  const currentIndex = order.step === "cancelled" ? -1 : CUSTOMER_STEPS.indexOf(order.step);
  return (
    <article className="rounded-2xl border border-line bg-white p-3 shadow-[0_1px_2px_rgba(20,32,28,.04)]" data-track-card={order.number}>
      <Link href={order.trackPath} className="block">
        <div className="flex gap-3">
          <OrderThumb src={order.firstItemImage} alt={order.firstItemName || order.number} size={64} />
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-semibold text-navy">{itemTitle(lang, order)}</p>
            <p className="mt-0.5 text-xs text-steel">{t(lang, "order_id")}: {order.number}</p>
            <p className="mt-1 text-sm font-semibold text-navy">{order.statusLabel}</p>
            {order.etaText ? <p className="mt-0.5 text-sm text-ink">{order.etaText}</p> : null}
          </div>
          <p className="shrink-0 text-sm font-semibold text-navy">{formatInr(order.totalPaise)}</p>
        </div>
        <ol className="mt-3 flex items-center gap-1" aria-label={order.statusLabel} data-track-steps="5">
          {CUSTOMER_STEPS.map((key, index) => {
            const reached = currentIndex >= 0 && index <= currentIndex;
            const current = key === order.step;
            return (
              <li key={key} className="flex min-w-0 flex-1 items-center gap-1">
                <span className={`h-1.5 w-full rounded-full ${current ? "bg-coral" : reached ? "bg-navy" : "bg-line"}`} />
              </li>
            );
          })}
        </ol>
      </Link>
      {order.rider?.name ? (
        <div className="mt-3 flex items-center justify-between gap-3" data-rider-card="1">
          <p className="min-w-0 truncate text-sm text-navy">
            <span className="font-semibold">{t(lang, "rider_label")}</span> {order.rider.name}
          </p>
          {order.rider.call && order.rider.phone ? (
            <a
              href={`tel:${order.rider.phone}`}
              className="inline-flex h-11 shrink-0 items-center rounded-xl bg-navy px-3 text-sm font-semibold text-white"
            >
              {t(lang, "call_rider")}
            </a>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
