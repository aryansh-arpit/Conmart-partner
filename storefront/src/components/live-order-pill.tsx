"use client";

import Link from "next/link";
import { livePillHref, livePillLabel } from "@/lib/live-order-rank";
import { useLiveOrders } from "@/lib/live-orders-store";
import type { UiLang } from "@/lib/i18n";

export function LiveOrderPill({ lang, loggedIn }: { lang: UiLang; loggedIn: boolean }) {
  const { orders } = useLiveOrders(loggedIn);
  if (!loggedIn || !orders.length) return null;
  const label = livePillLabel(lang, orders.length);
  return (
    <Link
      href={livePillHref(orders)}
      data-live-pill="1"
      className="cm-live-pill absolute left-1/2 z-30 flex h-[18px] min-w-[44px] -translate-x-1/2 items-center justify-center gap-0.5 whitespace-nowrap rounded-t-md rounded-b-sm border border-b-0 border-white bg-white px-1.5 text-[10px] font-semibold leading-none text-navy shadow-[0_-1px_4px_rgba(20,32,28,.12)]"
      style={{ top: 0 }}
    >
      <span className="cm-live-dot" aria-hidden />
      <span>{label}</span>
    </Link>
  );
}
