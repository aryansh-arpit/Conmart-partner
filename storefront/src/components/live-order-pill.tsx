"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { t, type UiLang } from "@/lib/i18n";
import {
  livePillHref,
  liveStripDetail,
  liveStripProgress,
  liveStripStatusKey,
  liveStripTitle,
  mostUrgentLiveOrder,
} from "@/lib/live-order-rank";
import { useLiveOrders } from "@/lib/live-orders-store";

const DISMISS_KEY = "cm-live-strip-dismissed";

export function LiveOrderPill({ lang, loggedIn }: { lang: UiLang; loggedIn: boolean }) {
  const { orders } = useLiveOrders(loggedIn);
  const statusKey = liveStripStatusKey(orders);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  useEffect(() => {
    setDismissedKey(sessionStorage.getItem(DISMISS_KEY));
  }, [statusKey]);

  if (!loggedIn || !orders.length) return null;
  if (dismissedKey === statusKey) return null;

  const urgent = mostUrgentLiveOrder(orders);
  if (!urgent) return null;
  const title = liveStripTitle(lang, orders);
  const detail = liveStripDetail(urgent);
  const progress = liveStripProgress(urgent.step);
  const href = livePillHref(orders);

  return (
    <div
      className="cm-live-strip no-print fixed inset-x-3 z-[35] md:hidden"
      data-live-strip="1"
      data-live-status={statusKey}
    >
      <div className="flex items-center gap-2 rounded-2xl border border-line bg-white px-2.5 py-2 shadow-[0_8px_24px_rgba(20,32,28,.12)]">
        <Link href={href} className="flex min-w-0 flex-1 items-center gap-2.5" data-live-strip-link="1">
          <span className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-navy text-white">
            {urgent.firstItemImage ? (
              // Product photos are the same catalog URLs used on order cards.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={urgent.firstItemImage} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="text-[11px] font-extrabold">Live</span>
            )}
            <span className="cm-live-dot absolute bottom-0.5 right-0.5 ring-2 ring-white" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-extrabold leading-4 text-ink">{title}</span>
            <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] leading-4 text-steel">
              <span className="min-w-0 flex-1 truncate">{detail}</span>
              <span aria-hidden className="ml-0.5 shrink-0 text-[15px] font-bold leading-none text-navy">▸</span>
            </span>
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-[#e7eeed]" aria-hidden>
              <span className="block h-full rounded-full bg-navy" style={{ width: `${(progress / 5) * 100}%` }} />
            </span>
          </span>
        </Link>
        <button
          type="button"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-lg leading-none text-steel"
          aria-label={t(lang, "live_strip_hide")}
          data-live-strip-hide="1"
          onClick={() => {
            sessionStorage.setItem(DISMISS_KEY, statusKey);
            setDismissedKey(statusKey);
          }}
        >
          ×
        </button>
      </div>
    </div>
  );
}
