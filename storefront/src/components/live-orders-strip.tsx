"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { OrderThumb } from "@/components/order-thumb";
import { t, type UiLang } from "@/lib/i18n";
import { liveOrderTitle, liveOrdersBarLabel, type LiveOrderLite } from "@/lib/live-order-rank";
import { useLiveOrders } from "@/lib/live-orders-store";

const STEPS = ["placed", "confirmed", "packed", "out_for_delivery", "delivered"] as const;

function CompactLiveCard({ order, lang }: { order: LiveOrderLite; lang: UiLang }) {
  const currentIndex = STEPS.indexOf(order.step as (typeof STEPS)[number]);
  return (
    <article className="rounded-2xl border border-line bg-white p-2.5" data-live-order-card={order.number}>
      <div className="flex items-center gap-2.5">
        <OrderThumb src={order.firstItemImage} alt={order.firstItemName || order.number} size={44} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-navy">{liveOrderTitle(lang, order)}</p>
          <p className="truncate text-xs text-steel">{t(lang, "order_id")}: {order.number}</p>
          <p className="truncate text-xs text-steel">{order.statusLabel}{order.etaText ? ` · ${order.etaText}` : ""}</p>
        </div>
        <Link href={order.trackPath} className="inline-flex h-11 shrink-0 items-center rounded-xl bg-coral px-3 text-sm font-semibold text-white">
          {t(lang, "track_button")}
        </Link>
      </div>
      <ol className="mt-2 flex items-center gap-1" aria-label={order.statusLabel} data-track-steps="5">
        {STEPS.map((key, index) => {
          const reached = currentIndex >= 0 && index <= currentIndex;
          const current = key === order.step;
          return (
            <li key={key} className="min-w-0 flex-1">
              <span className={`block h-1.5 rounded-full ${current ? "bg-coral" : reached ? "bg-navy" : "bg-line"}`} />
            </li>
          );
        })}
      </ol>
    </article>
  );
}

export function LiveOrdersStrip({ lang, loggedIn }: { lang: UiLang; loggedIn: boolean }) {
  const { orders } = useLiveOrders(loggedIn);
  const [open, setOpen] = useState(false);
  const panelId = useId();

  if (!loggedIn || !orders.length) return null;

  const label = liveOrdersBarLabel(lang, orders);

  return (
    <section className="mt-3" data-live-orders="1" data-live-orders-open={open ? "1" : "0"}>
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-2 rounded-2xl border border-line bg-white px-3 py-2 text-left shadow-[0_1px_2px_rgba(20,32,28,.04)]"
        aria-expanded={open}
        aria-controls={panelId}
        data-live-orders-toggle="1"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="min-w-0 flex-1 text-sm font-semibold leading-5 text-navy">{label}</span>
        <span aria-hidden className={`shrink-0 text-base leading-none text-navy transition-transform duration-200 ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      <div
        id={panelId}
        className={`grid transition-[grid-template-rows] duration-200 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="overflow-hidden">
          <div className="mt-2 space-y-2" hidden={!open}>
            {orders.map((order) => <CompactLiveCard key={order.id} order={order} lang={lang} />)}
          </div>
        </div>
      </div>
    </section>
  );
}
